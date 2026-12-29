import time
import asyncio
import json
import logging
import pathlib
import random
import uuid
from datetime import datetime
from typing import Any

from langfuse import get_client, observe, propagate_attributes

from app.observability import span
from pptx import presentation

from app.config import settings
from app.services.presentation import agent, docparser, template
from app.messaging.consumer import RetryAfter
from app.services.presentation.job import FenceLost, JobCancelled, JobDetail, JobManager, error_fields
from app.utils.storage import Storage


class PresentationService:

    def __init__(self, storage: Storage, jobs: JobManager, do_transform: bool, max_auto_retries: int, max_planner_tasks: int, max_designer_tasks: int, max_finalizer_tasks: int):
        self.storage = storage
        self.jobs = jobs
        self.do_transform = do_transform
        self.max_auto_retries = max_auto_retries
        self.planner_sem = asyncio.Semaphore(max_planner_tasks)
        self.designer_sem = asyncio.Semaphore(max_designer_tasks)
        self.finalizer_sem = asyncio.Semaphore(max_finalizer_tasks)
        self.logger = logging.getLogger(__name__)


    async def run_job(self, job_id: uuid.UUID):
        first = True
        while job := await self.jobs.get(job_id):
            if job.cancel_requested:
                await self.jobs.delete(job)
                return
            if job.status == "complete" or (job.status == "error" and not first):
                return
            first = False
            self.logger.info("Processing job %s - %s", job.id, job.status)
            try:
                try:
                    await self._run_job(job)
                except (JobCancelled, FenceLost):
                    raise
                except Exception as e:
                    self.logger.exception("Job raised exception - %s", job.id)
                    error = self._error_metadata(job, f"Unexpected error: {str(e)}", str(e))
                    attempt = error["metadata.error.attempt"]
                    exhausted = attempt > self.max_auto_retries
                    await self.jobs.update(job.id, {**error, "metadata.error.attempting_recovery": not exhausted})
                    if exhausted:
                        return
                    raise RetryAfter(error["metadata.error.next_attempt"] - time.time())
            except JobCancelled:
                await self.jobs.delete(job)
                return


    async def _process_checkpoint(self, job: JobDetail, event: agent.ShikshaCheckpointEvent, metadata_dir: str, prs: presentation.Presentation | None, out_path: str):
        updates = {}
        if event.metadata is not None:
            updates["metadata." + metadata_dir] = event.metadata
        if event.message is not None:
            updates["message"] = event.message

        kwargs: dict[str, Any] = {}
        if updates: kwargs["fields_set"] = updates
        if event.reason == "op": kwargs["fields_unset"] = ["metadata.error"]
        if len(kwargs) > 0: await self.jobs.update(job.id, **kwargs)

        if prs:
            await docparser.save_pptx(self.storage, prs, out_path)


    def _error_metadata(self, job: JobDetail, message: str, error_message: str):
        attempt = job.metadata.get("error", {}).get("attempt", 0) + 1
        base, cap = (30, 480) if "rate limit" in error_message.lower() else (5, 60)  # Azure quota resets per minute
        delay = min(cap, base * 2 ** (attempt - 1)) + random.uniform(0, base)
        return error_fields(message, error_message, attempt, time.time() + delay, True)


    async def _run_job(self, job: JobDetail):
        attempt = job.metadata.get("error", {}).get("attempt", 0)
        with span("presentation.job", user_id=job.user_id, **{"shiksha.job.id": str(job.id), "shiksha.job.status": job.status, "shiksha.job.attempt": attempt}):
            await self._run_job_traced(job)


    async def _run_job_traced(self, job: JobDetail):
        langfuse = get_client()
        trace_id = langfuse.create_trace_id(seed=f"presentation:{job.id}")
        with langfuse.start_as_current_observation(as_type="span", name=job.status, input=job, trace_context={"trace_id": trace_id}):
            with propagate_attributes(trace_name="Shiksha-Presentation", user_id=job.user_id, session_id=f"pres-{job.id}", metadata={"tags": ",".join(job.tags)}):
                await self._actually_run_job(job)


    async def _actually_run_job(self, job: JobDetail):
        if job.status == "init":
            await self.jobs.update(job.id, {"status": "extracting_figures", "message": "Extracting figures from textbook"})
        elif job.status == "extracting_figures":
            await self.jobs.update(job.id, {"message": "Reading textbook and extracting figures"})
            stem = pathlib.Path(job.textbook_file).stem
            async with self.planner_sem, self.storage.read(self.storage.path("uploads", job.textbook_file)) as f:
                figures = await docparser.read_figures(self.storage, f, self.storage.path("out", stem, "figures"))
                await self.jobs.update(job.id, {"metadata.analysis": {
                    "extraction_time": datetime.now().isoformat(),
                    "figures": list(map(lambda x: x.model_dump(), figures)),
                }})
                if self.do_transform and ("transform_path" not in job.metadata or (job.metadata["transform_path"] is not None and not await self.storage.exists(self.storage.path("out", stem, job.metadata["transform_path"])))):
                    await self.jobs.update(job.id, {"message": "Simplifying document"})
                    # we are deliberately storing transformation in out/stem/stem instead of out/stem/jobid - if we had
                    # computed transformation for this document during another job, we can skip recomputing for this job.
                    transform_path = await docparser.transform(self.storage, f, job.textbook_mime, self.storage.path("out", stem, stem))
                    await self.jobs.update(job.id, {"metadata.transform_path": transform_path})
            await self.jobs.update(job.id, {"status": "planning_structure"})
        elif job.status == "planning_structure":
            await self.jobs.update(job.id, {"message": "Creating presentation outline"})
            stem = pathlib.Path(job.textbook_file).stem
            out_path = self.storage.path("out", stem, f"{job.id}.pptx")
            metadata = job.metadata.get("plan", {})
            if not isinstance(metadata, dict):
                metadata = {}
            if transform_path := job.metadata.get("transform_path", None):
                source_path = self.storage.path("out", stem, transform_path)
                source_mime = "text/markdown"
            else:
                source_path = self.storage.path("uploads", job.textbook_file)
                source_mime = job.textbook_mime
            async with self.planner_sem, self.storage.read(source_path) as f:
                figures = await docparser.read_figures(self.storage, f, self.storage.path("out", stem, "figures"))
                async for event in agent.plan(source_path, source_mime, f, figures, job.slides, metadata, job.instruction):
                    if isinstance(event, agent.ShikshaCheckpointEvent):
                        await self._process_checkpoint(job, event, "plan", None, out_path)
                    else:
                        await self.jobs.log(job.id, "event", json.loads(event.model_dump_json()))
            await self.jobs.update(job.id, {"status": "creating_slides"})
        elif job.status == "creating_slides":
            await self.jobs.update(job.id, {"message": "Executing presentation outline"})
            stem = pathlib.Path(job.textbook_file).stem
            out_path = self.storage.path("out", stem, f"{job.id}.pptx")
            if not await self.storage.exists(out_path):
                prs = template.Templates.new_presentation()
                await docparser.save_pptx(self.storage, prs, out_path)
            else:
                async with self.storage.read(out_path) as f:
                    prs = await docparser.load_pptx(f.name)

            outline = agent.PresentationOutline.model_validate(job.metadata["plan"]["outline"])
            metadata = job.metadata.get("design", {})
            if not isinstance(metadata, dict):
                metadata = {}

            if transform_path := job.metadata.get("transform_path", None):
                source_path = self.storage.path("out", stem, transform_path)
            else:
                source_path = self.storage.path("uploads", job.textbook_file)

            figures_dir = self.storage.path("out", stem, "figures")
            async with self.designer_sem, self.storage.read(source_path) as f:
                saved = len(metadata.get("slides_completed", []))
                async for event in agent.design(self.storage, prs, f, figures_dir, outline, metadata, job.instruction):
                    if isinstance(event, agent.ShikshaCheckpointEvent):
                        built = len(metadata.get("slides_completed", []))  # grows only after a slide is complete
                        await self._process_checkpoint(job, event, "design", prs if built != saved else None, out_path)
                        saved = built
                    else:
                        await self.jobs.log(job.id, "event", json.loads(event.model_dump_json()))

            await docparser.save_pptx(self.storage, prs, out_path)
            failed_slides = metadata.get("failed_slides", [])
            slides_created = metadata.get("slides_created", 0)
            if len(failed_slides) > 0:
                await self.jobs.update(job.id, {"status": "adding_media", "message": f"Slides created ({slides_created} total, {len(failed_slides)} with warnings). Enriching content"})
            else:
                await self.jobs.update(job.id, {"status": "adding_media", "message": f"All {slides_created} slides created successfully. Enriching content"})
        elif job.status == "adding_media":
            await self.jobs.update(job.id, {"message": "Adding media"})
            stem = pathlib.Path(job.textbook_file).stem
            out_path = self.storage.path("out", stem, f"{job.id}.pptx")
            async with self.finalizer_sem:
                async with self.storage.read(out_path) as f:
                    prs = await docparser.load_pptx(f.name)

                metadata = job.metadata.get("finalize", {})
                if not isinstance(metadata, dict):
                    metadata = {}

                async for event in agent.finalize(prs, metadata):
                    if isinstance(event, agent.ShikshaCheckpointEvent):
                        await self._process_checkpoint(job, event, "finalize", prs, out_path)
                    else:
                        await self.jobs.log(job.id, "event", json.loads(event.model_dump_json()))
                await docparser.save_pptx(self.storage, prs, out_path)
            await self.jobs.update(job.id, {"status": "quality_check"})
        elif job.status == "quality_check":
            stem = pathlib.Path(job.textbook_file).stem
            out_path = self.storage.path("out", stem, f"{job.id}.pptx")
            async with self.storage.read(out_path) as f:
                prs = await docparser.load_pptx(f.name)

                quality_score = 1.0
                quality_issues = []

                # check 1: minimum slide count
                if len(prs.slides) < 3:
                    quality_score -= 0.3
                    quality_issues.append("Presentation has very few slides")

                # check 2: slide creation success
                design_metadata = job.metadata.get("design", {})
                if isinstance(design_metadata, dict):
                    slides_created = design_metadata.get("slides_created", 0)
                    failed_slides = design_metadata.get("failed_slides", [])

                    if slides_created > 0:
                        quality_score = min(1.0, quality_score + 0.1)

                    if len(failed_slides) > 0:
                        quality_score -= 0.1 * len(failed_slides)
                        quality_issues.append(f"{len(failed_slides)} slide(s) had creation issues")

                # check 3: video integration
                finalize_metadata = job.metadata.get("finalize", {})
                if isinstance(finalize_metadata, dict):
                    videos_added = len(finalize_metadata.get("relevant_videos", []))
                    if videos_added > 0:
                        quality_score = min(1.0, quality_score + 0.1)
                    else:
                        quality_issues.append("No educational videos added")

                # Check 4: Content enrichment
                if isinstance(design_metadata, dict):
                    retry_count = design_metadata.get("retry_count", 0)
                    if retry_count > 2:
                        quality_score -= 0.05
                        quality_issues.append("Multiple retries required during creation")

                # Ensure score stays in valid range
                quality_score = max(0.0, min(1.0, quality_score))

                await self.jobs.update(job.id, {
                    "status": "complete",
                    "message": f"Presentation complete! Quality score: {int(quality_score * 100)}%",
                    "metadata.quality": {
                        "score": quality_score,
                        "issues": quality_issues,
                        "total_slides": len(prs.slides),
                        "completion_time": datetime.now().isoformat()
                    }
                })
        elif job.status == "error":
            if "error" in job.metadata:
                if job.metadata["error"]["attempt"] > self.max_auto_retries:
                    self.logger.warning(f"No longer attempting automatic recovery for job {job.id} ({job.metadata['error']['attempt']} attempts)")
                    if job.metadata["error"]["attempting_recovery"]:
                        await self.jobs.update(job.id, {"metadata.error.attempting_recovery": False})
                    return

            await self.jobs.update(job.id, {"status": "init", "message": "Retrying after error - attempting recovery"})


def new_default():
    storage = Storage(settings.pres_storage_filesystem, settings.pres_storage_root, settings.pres_storage_options)
    jobs = JobManager(settings.pres_mongodb_url)
    return PresentationService(
        storage,
        jobs,
        settings.pres_do_transform,
        settings.pres_max_auto_retries,
        settings.pres_max_tasks_planner,
        settings.pres_max_tasks_designer,
        settings.pres_max_tasks_finalizer,
    )
