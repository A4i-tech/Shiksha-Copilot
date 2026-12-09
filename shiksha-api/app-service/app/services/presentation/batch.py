"""Generate presentation decks outside the API, then move them into production.

    python -m app.services.presentation.batch generate --lessons ids.txt --out ./batch
    python -m app.services.presentation.batch backfill --out ./batch

Generation runs the normal pipeline against a local directory and the
`presentation_batch_jobs` collection. The production `presentation_jobs`
collection and blob store change only at backfill.
"""

import argparse
import asyncio
import hashlib
import json
import logging
import os
import pathlib
import time
import uuid
from datetime import date, datetime
from typing import Any

from bson import ObjectId
from pymongo import AsyncMongoClient

from app.config import settings
from app.messaging.consumer import RetryAfter
from app.models.presentation import SYSTEM_USER_ID
from app.services.presentation.job import JobManager, lease_owner
from app.services.presentation.service import PresentationService
from app.utils.storage import Storage

BATCH_COLLECTION = "presentation_batch_jobs"
LESSON_SLIDES = 16
TAG_PREFIX = "lesson-plan-"
INTERNAL_FIELDS = {"_id", "lease_owner", "lease_expires_at", "enqueued", "enqueued_at", "cancel_requested", "crashes"}


class BatchJobs(JobManager):
    """JobManager on its own collections, so a running batch job never shows in the app."""

    def __init__(self, mongo_uri: str):
        super().__init__(mongo_uri)
        self.collection = self.db[BATCH_COLLECTION]
        self.log_collection = self.db["presentation_batch_job_logs"]


def _extra_db(url: str | None, primary_url: str) -> tuple[Any, AsyncMongoClient | None]:
    """A second database when the URL differs from the main one."""
    if not url or url == primary_url:
        return None, None
    client = AsyncMongoClient(url, tz_aware=True)
    return client.get_database(), client


def _done(source, lesson_id: str) -> Any:
    return source["presentation_jobs"].count_documents({"tags": TAG_PREFIX + lesson_id, "status": "complete"}, limit=1)


async def _made_here(jobs: BatchJobs, lesson_id: str) -> bool:
    """A deck already made in the local batch state, before any push."""
    return await jobs.collection.count_documents({"tags": TAG_PREFIX + lesson_id, "status": "complete"}, limit=1) > 0


def _plain(value: Any) -> Any:
    """Match JSON.stringify: ids and dates become strings."""
    if isinstance(value, ObjectId):
        return str(value)
    if isinstance(value, (datetime, date)):
        return value.isoformat()
    if isinstance(value, dict):
        return {k: _plain(v) for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return [_plain(v) for v in value]
    return value


def _payload(lesson: dict) -> bytes:
    """The same body the Node start route sends as the textbook upload."""
    body = json.dumps(_plain(lesson), ensure_ascii=False, separators=(",", ":"))
    return b"Lesson plan content:\n" + body.encode()


def _shipped(doc: dict) -> dict:
    out = {k: v for k, v in doc.items() if k not in INTERNAL_FIELDS}
    out["status"] = "complete"
    return out


def _lesson_id(doc: dict) -> str | None:
    return next((t[len(TAG_PREFIX):] for t in doc.get("tags", []) if t.startswith(TAG_PREFIX)), None)


def _read_ids(path: str) -> list[str]:
    return [line.strip() for line in pathlib.Path(path).read_text().splitlines() if line.strip()]


async def _pending(source, board: str) -> list[str]:
    """Every lesson of the board that has no complete deck, in _id order."""
    done = {
        tag[len(TAG_PREFIX):]
        async for doc in source["presentation_jobs"].find({"status": "complete"}, {"tags": 1})
        for tag in doc.get("tags", []) if tag.startswith(TAG_PREFIX)
    }
    cursor = source["masterlessons"].find({"board": board, "isDeleted": {"$ne": True}}, {"_id": 1})
    return [str(doc["_id"]) async for doc in cursor if str(doc["_id"]) not in done]


async def _drive(svc: PresentationService, jobs: BatchJobs, job_id: uuid.UUID):
    while True:
        try:
            await svc.run_job(job_id)
            return
        except RetryAfter as e:
            await asyncio.sleep(max(1.0, e.seconds))


def _tick(progress: dict, line: str | None = None):
    progress["done"] += 1
    if line:
        print(f"[{progress['done']}/{progress['total']}] {line}", flush=True)


async def _one(svc: PresentationService, jobs: BatchJobs, source, storage: Storage, lesson_id: str, gate: asyncio.Semaphore, state: dict, args) -> dict:
    async with gate:
        if state["stop"]:
            return {"lesson": lesson_id, "status": "stopped"}
        wait = state["last_start"] + args.stagger - time.monotonic()
        if wait > 0:
            await asyncio.sleep(wait)
        state["last_start"] = time.monotonic()
        if await _done(source, lesson_id) or await _made_here(jobs, lesson_id):
            _tick(state)
            state["fails"] = 0
            return {"lesson": lesson_id, "status": "skipped"}
        if not ObjectId.is_valid(lesson_id):
            _tick(state)
            return {"lesson": lesson_id, "status": "bad id"}
        lesson = await source["masterlessons"].find_one({"_id": ObjectId(lesson_id)})
        if lesson is None:
            _tick(state)
            return {"lesson": lesson_id, "status": "missing"}

        job = await jobs.collection.find_one({"tags": TAG_PREFIX + lesson_id})
        if job is None:
            payload = _payload(lesson)
            name = hashlib.sha256(payload).hexdigest() + ".txt"
            await storage.write_bytes(storage.path("uploads", name), payload)
            job_id = (await jobs.create(SYSTEM_USER_ID, name, "text/plain", LESSON_SLIDES, "", [TAG_PREFIX + lesson_id])).id
        else:
            job_id = uuid.UUID(job["id"])

        fence = "batch:" + uuid.uuid4().hex
        if await jobs.claim(job_id, fence) is None:
            await jobs.update_unfenced(job_id, {"status": "init", "message": "Retrying"}, ["metadata.error"])
            if await jobs.claim(job_id, fence) is None:
                _tick(state)
                _count_failure(state, args)
                return {"lesson": lesson_id, "status": "stuck", "job": str(job_id)}
        lease_owner.set(fence)
        try:
            await _drive(svc, jobs, job_id)
        finally:
            await jobs.release(job_id, fence)

        final = await jobs.get(job_id)
        status = final.status if final else "missing"
        _tick(state, f"{lesson_id}\t{status}\t{job_id}")
        if status == "complete":
            state["fails"] = 0
        else:
            _count_failure(state, args)
        return {"lesson": lesson_id, "status": status, "job": str(job_id)}


def _count_failure(state: dict, args):
    state["fails"] += 1
    if state["fails"] >= args.max_failures and not state["stop"]:
        state["stop"] = True
        print(f"\nStopped starting new decks after {state['fails']} failures in a row. Fix the cause, then run again.", flush=True)


def _summary(rows: list[dict]):
    counts: dict[str, int] = {}
    for row in rows:
        counts[row["status"]] = counts.get(row["status"], 0) + 1
    print("\n" + ", ".join(f"{k}: {v}" for k, v in sorted(counts.items())), flush=True)
    failed = [r for r in rows if r["status"] not in {"complete", "skipped"}]
    if failed:
        print("Rerun to retry: " + " ".join(r["lesson"] for r in failed), flush=True)


async def generate(args):
    storage = Storage("file", str(pathlib.Path(args.out).resolve()))
    jobs = BatchJobs(settings.pres_mongodb_url)
    source, source_client = _extra_db(os.environ.get("LESSON_MONGODB_URL"), settings.pres_mongodb_url)
    if source is None:
        source = jobs.db
    svc = PresentationService(
        storage, jobs, settings.pres_do_transform, settings.pres_max_auto_retries,
        settings.pres_max_tasks_planner, settings.pres_max_tasks_designer, settings.pres_max_tasks_finalizer,
    )
    try:
        async with jobs:
            lesson_ids = _read_ids(args.lessons) if args.lessons else await _pending(source, args.board)
            lesson_ids = lesson_ids[:args.limit or None]
            gate = asyncio.Semaphore(args.concurrency)
            state = {"done": 0, "total": len(lesson_ids), "fails": 0, "stop": False, "last_start": 0.0}
            rows = await asyncio.gather(*(_one(svc, jobs, source, storage, lesson_id, gate, state, args) for lesson_id in lesson_ids))
    finally:
        if source_client:
            await source_client.close()
    _summary(list(rows))


async def backfill(args):
    root = pathlib.Path(args.out).resolve()
    local = Storage("file", str(root))
    blob = Storage(settings.pres_storage_filesystem, settings.pres_storage_root, settings.pres_storage_options)
    jobs = JobManager(settings.pres_mongodb_url)
    prod, prod_client = _extra_db(os.environ.get("PROD_MONGODB_URL") or os.environ.get("LESSON_MONGODB_URL"), settings.pres_mongodb_url)
    if prod is None:
        prod = jobs.db
    shipped, missing = 0, 0
    try:
        async with jobs:
            async for doc in jobs.db[BATCH_COLLECTION].find({"status": "complete"}):
                lesson_id = _lesson_id(doc)
                if lesson_id is None:
                    continue
                if await prod["presentation_jobs"].count_documents({"tags": TAG_PREFIX + lesson_id, "status": "complete"}, limit=1):
                    continue
                stem = pathlib.Path(doc["textbook_file"]).stem
                source = local.path("out", stem, doc["id"] + ".pptx")
                if not await local.exists(source):
                    missing += 1
                    print(f"{lesson_id}\tmissing\t{doc['id']}", flush=True)
                    continue
                if args.dry_run:
                    print(f"{lesson_id}\twould ship\t{doc['id']}", flush=True)
                    continue
                await blob.write_bytes(blob.path("out", stem, doc["id"] + ".pptx"), await local.read_bytes(source))
                upload = local.path("uploads", doc["textbook_file"])
                if await local.exists(upload):
                    await blob.write_bytes(blob.path("uploads", doc["textbook_file"]), await local.read_bytes(upload))
                await prod["presentation_jobs"].insert_one(_shipped(doc))
                shipped += 1
                if args.prune:
                    (root / "out" / stem / (doc["id"] + ".pptx")).unlink(missing_ok=True)
                print(f"{lesson_id}\tshipped\t{doc['id']}", flush=True)
                if args.limit and shipped >= args.limit:
                    break
    finally:
        if prod_client:
            await prod_client.close()
    print(f"\nshipped: {shipped}, missing: {missing}", flush=True)


def main(argv=None):
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
    parser = argparse.ArgumentParser(prog="presentation.batch", description=__doc__)
    sub = parser.add_subparsers(dest="command", required=True)

    gen = sub.add_parser("generate", help="make decks outside the API")
    gen.add_argument("--lessons", help="file with one master lesson id per line")
    gen.add_argument("--board", help="make every pending deck of this board instead of reading --lessons")
    gen.add_argument("--out", required=True, help="local directory for uploads and output decks")
    gen.add_argument("--concurrency", type=int, default=1)
    gen.add_argument("--stagger", type=float, default=15, help="seconds between deck starts")
    gen.add_argument("--max-failures", type=int, default=3, help="stop starting new decks after this many failures in a row")
    gen.add_argument("--limit", type=int, default=0)

    ship = sub.add_parser("backfill", help="copy finished decks and job records into production")
    ship.add_argument("--out", required=True, help="the same local directory given to generate")
    ship.add_argument("--limit", type=int, default=0)
    ship.add_argument("--prune", action="store_true", help="delete each local deck after it ships")
    ship.add_argument("--dry-run", action="store_true")

    args = parser.parse_args(argv)
    if args.command == "generate" and not (args.lessons or args.board):
        parser.error("give --lessons or --board")
    asyncio.run({"generate": generate, "backfill": backfill}[args.command](args))


if __name__ == "__main__":
    main()
