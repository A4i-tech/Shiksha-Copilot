import asyncio
import contextlib
import json
import os
import time
import uuid
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest

from app.config import settings
from app.messaging.consumer import RetryAfter
from app.routers.presentation import events_handle, retry_job
from app.services.presentation.job import FenceLost, JobCancelled, JobManager, lease_owner

pytestmark = pytest.mark.integration


@pytest.fixture
async def jobs():
    if "PRES_TEST_MONGODB_URL" not in os.environ:
        pytest.skip("PRES_TEST_MONGODB_URL is not set")
    db = f"pres_test_{uuid.uuid4().hex[:8]}"
    manager = JobManager(os.environ["PRES_TEST_MONGODB_URL"].rstrip("/") + "/" + db)
    async with manager:
        yield manager
        await manager.client.drop_database(db)


async def create(jobs, user_id="0" * 24):
    return await jobs.create(user_id, "a.pdf", "application/pdf", None, None, [])


@contextlib.contextmanager
def fenced(fence):
    token = lease_owner.set(fence)
    try:
        yield
    finally:
        lease_owner.reset(token)


async def test_claim_sets_the_fence_and_refuses_complete_and_permanent_error_jobs(jobs):
    job, done, dead = await create(jobs), await create(jobs), await create(jobs)
    await jobs.update_unfenced(done.id, {"status": "complete"})
    await jobs.update_unfenced(dead.id, {"status": "error", "metadata.error": {"attempting_recovery": False}})
    assert (await jobs.claim(job.id, "f1")).lease_owner == "f1"
    assert (await jobs.get(job.id)).lease_owner == "f1"
    assert await jobs.claim(done.id, "f1") is None
    assert await jobs.claim(dead.id, "f1") is None
    assert await jobs.claim(uuid.uuid4(), "f1") is None


async def test_claim_refuses_a_live_lease_and_takes_a_stale_one(jobs):
    job = await create(jobs)
    await jobs.claim(job.id, "f1")
    with pytest.raises(RetryAfter):
        await jobs.claim(job.id, "f2")
    await jobs.collection.update_one({"id": str(job.id)}, {"$set": {"lease_at": datetime.now(timezone.utc) - timedelta(days=1)}})
    assert (await jobs.claim(job.id, "f2")).lease_owner == "f2"
    assert not await jobs.renew(job.id, "f1")
    assert await jobs.renew(job.id, "f2")


async def test_release_only_clears_a_matching_fence(jobs):
    job = await create(jobs)
    await jobs.claim(job.id, "f1")
    await jobs.release(job.id, "other")
    assert (await jobs.get(job.id)).lease_owner == "f1"
    await jobs.release(job.id, "f1")
    assert (await jobs.get(job.id)).lease_owner is None


async def test_permanent_error_does_not_count_toward_user_cap(jobs):
    user = "1" * 24
    live, dead = await create(jobs, user), await create(jobs, user)
    await jobs.update_unfenced(dead.id, {"status": "error", "metadata.error": {"attempting_recovery": False}})
    assert await jobs.get_pending_count(user) == 1
    await jobs.update_unfenced(live.id, {"status": "complete"})
    assert await jobs.get_pending_count(user) == 0


async def test_logs_after_returns_only_newer_events_in_order(jobs):
    job = await create(jobs)
    marker = await jobs.last_log_seq(job.id)
    await jobs.claim(job.id, "a")
    with fenced("a"):
        await jobs.update(job.id, {"message": "one"})
        await jobs.update(job.id, {"status": "complete"})
    events = await jobs.logs_after(job.id, marker)
    assert [e.type for e in events] == ["update", "update", "complete"]
    assert await jobs.logs_after(job.id, events[-1].seq) == []


async def test_logs_after_skips_legacy_rows_without_seq(jobs):
    job_id = uuid.uuid4()
    await jobs.log_collection.insert_one({"job_id": str(job_id), "type": "update", "timestamp": time.time()})
    assert await jobs.last_log_seq(job_id) == 0
    assert await jobs.logs_after(job_id, 0) == []


async def test_concurrent_logs_get_distinct_increasing_seq(jobs):
    job = await create(jobs)
    await asyncio.gather(jobs._append(job.id, "x", {}), jobs._append(job.id, "x", {}))
    seqs = [e.seq for e in await jobs.logs_after(job.id, 0)]
    assert seqs == sorted(set(seqs)) and len(seqs) == 3


async def test_update_with_a_stale_fence_raises_and_writes_nothing(jobs):
    job = await create(jobs)
    await jobs.claim(job.id, "a")
    with fenced("b"), pytest.raises(FenceLost):
        await jobs.update(job.id, {"message": "x"})
    assert (await jobs.get(job.id)).message == "Pending"


async def test_event_log_with_a_stale_fence_raises_and_writes_nothing(jobs):
    job = await create(jobs)
    await jobs.claim(job.id, "a")
    before = await jobs.last_log_seq(job.id)
    with fenced("b"), pytest.raises(FenceLost):
        await jobs.log(job.id, "event", {})
    assert await jobs.last_log_seq(job.id) == before


async def test_cancel_request_makes_update_raise_after_the_write_but_not_on_complete(jobs):
    job = await create(jobs)
    await jobs.claim(job.id, "a")
    await jobs.request_cancel(job)
    with fenced("a"):
        with pytest.raises(JobCancelled):
            await jobs.update(job.id, {"message": "x"})
        assert (await jobs.get(job.id)).message == "x"
        await jobs.update(job.id, {"status": "complete"})
    assert (await jobs.get(job.id)).status == "complete"


async def test_request_cancel_deletes_an_unclaimed_job_and_flags_a_claimed_one(jobs):
    free, held, done = await create(jobs), await create(jobs), await create(jobs)
    await jobs.claim(held.id, "a")
    await jobs.update_unfenced(done.id, {"status": "complete"})
    assert await jobs.request_cancel(free)
    assert await jobs.get(free.id) is None
    assert await jobs.request_cancel(held)
    assert (await jobs.get(held.id)).cancel_requested
    assert not await jobs.request_cancel(done)
    assert (await jobs.get(done.id)).status == "complete"
    assert not await jobs.request_cancel(free)


async def test_unleased_delete_keeps_a_job_claimed_after_the_read(jobs):
    job = await create(jobs)
    await jobs.claim(job.id, "a")
    assert not await jobs.delete(job, unleased=True)
    assert await jobs.get(job.id) is not None


async def test_unenqueued_returns_old_jobs_that_are_not_marked_enqueued(jobs):
    old, marked, legacy, done = await create(jobs), await create(jobs), await create(jobs), await create(jobs)
    await jobs.mark_enqueued(marked.id)
    await jobs.collection.update_one({"id": str(legacy.id)}, {"$unset": {"enqueued": 1}})
    await jobs.update_unfenced(done.id, {"status": "complete"})
    assert await jobs.unenqueued(60) == []
    await asyncio.sleep(0.05)
    assert {j.id for j in await jobs.unenqueued(0.01)} == {old.id, legacy.id}


async def test_orphaned_returns_claimed_jobs_with_a_stale_or_missing_lease(jobs):
    stale, legacy, fresh, _free = [await create(jobs) for _ in range(4)]
    for job in (stale, legacy, fresh):
        await jobs.claim(job.id, "a")
    old = datetime.now(timezone.utc) - timedelta(seconds=120)
    await jobs.collection.update_one({"id": str(stale.id)}, {"$set": {"lease_at": old}})
    await jobs.collection.update_one({"id": str(legacy.id)}, {"$unset": {"lease_at": 1}})
    await jobs.log_collection.update_many({}, {"$set": {"timestamp": old}})
    assert {j.id for j in await jobs.orphaned(60)} == {stale.id, legacy.id}


async def test_fail_crashed_with_an_old_owner_leaves_a_reclaimed_job_alone(jobs):
    job = await create(jobs)
    await jobs.claim(job.id, "a")
    await jobs.release(job.id, "a")
    await jobs.claim(job.id, "b")
    await jobs.fail_crashed(job.id, 4, "Stopped", "a")
    kept = await jobs.get(job.id)
    assert kept.lease_owner == "b" and kept.status != "error"


async def test_fail_crashed_writes_a_permanent_error_without_a_fence(jobs):
    job = await create(jobs)
    await jobs.claim(job.id, "a")
    await jobs.fail_crashed(job.id, 4, "Stopped after 4 tries without finishing")
    failed = await jobs.get(job.id)
    assert failed.status == "error" and failed.message == "Stopped after 4 tries without finishing"
    assert failed.metadata["error"]["attempting_recovery"] is False and failed.lease_owner is None
    assert (await jobs.last_snapshot(job.id)).data["status"] == "error"
    assert await jobs.get_pending_count(job.user_id) == 0
    assert await jobs.claim(job.id, "b") is None


async def test_fail_crashed_deletes_a_cancelled_job(jobs):
    job = await create(jobs)
    await jobs.claim(job.id, "a")
    await jobs.request_cancel(job)
    await jobs.fail_crashed(job.id, 4, "Stopped")
    assert await jobs.get(job.id) is None


async def test_retry_due_returns_error_jobs_whose_retry_time_passed(jobs):
    due, future, dead, held = await create(jobs), await create(jobs), await create(jobs), await create(jobs)
    err = {"status": "error", "metadata.error.attempting_recovery": True, "metadata.error.next_attempt": time.time() - 100}
    for job in (due, dead, held):
        await jobs.update_unfenced(job.id, err)
    await jobs.update_unfenced(future.id, {**err, "metadata.error.next_attempt": time.time() + 100})
    await jobs.update_unfenced(dead.id, {"metadata.error.attempting_recovery": False})
    await jobs.claim(held.id, "a")
    for job in (due, future, dead, held):
        await jobs.mark_enqueued(job.id)
    await jobs.collection.update_many({}, {"$set": {"enqueued_at": datetime.now(timezone.utc) - timedelta(seconds=120)}})
    await jobs.collection.update_one({"id": str(future.id)}, {"$set": {"enqueued_at": datetime.now(timezone.utc)}})
    assert [j.id for j in await jobs.retry_due(10, 60)] == [due.id]


async def test_idle_queued_returns_enqueued_unclaimed_jobs_waiting_longer_than_the_stall_time(jobs):
    stale, fresh, unmarked, claimed = await create(jobs), await create(jobs), await create(jobs), await create(jobs)
    for job in (stale, fresh, claimed):
        await jobs.mark_enqueued(job.id)
    await jobs.claim(claimed.id, "a")
    old = datetime.now(timezone.utc) - timedelta(seconds=120)
    await jobs.collection.update_many({"id": {"$in": [str(stale.id), str(claimed.id)]}}, {"$set": {"enqueued_at": old}})
    assert [j.id for j in await jobs.idle_queued(60)] == [stale.id]


async def test_fail_crashed_leaves_complete_and_missing_jobs_alone(jobs):
    done = await create(jobs)
    await jobs.update_unfenced(done.id, {"status": "complete"})
    await jobs.fail_crashed(done.id, 4, "Stopped")
    await jobs.fail_crashed(uuid.uuid4(), 4, "Stopped")
    assert (await jobs.get(done.id)).status == "complete"


async def test_create_stores_enqueued_false_and_mark_enqueued_sets_it(jobs):
    job = await create(jobs)
    assert (await jobs.collection.find_one({"id": str(job.id)}))["enqueued"] is False
    await jobs.mark_enqueued(job.id)
    doc = await jobs.collection.find_one({"id": str(job.id)})
    assert doc["enqueued"] is True and doc["enqueued_at"]


async def test_last_write_moves_forward_on_writes(jobs):
    job = await create(jobs)
    before = jobs.last_write
    await asyncio.sleep(0.01)
    await jobs.update_unfenced(job.id, {"message": "x"})
    assert jobs.last_write > before


async def test_last_snapshot_skips_event_rows_and_gives_the_cursor(jobs):
    job = await create(jobs)
    await jobs.update_unfenced(job.id, {"message": "x"})
    await jobs._append(job.id, "event", {})
    snap = await jobs.last_snapshot(job.id)
    assert snap.type == "update" and snap.data["message"] == "x"
    assert [d.type for d in await jobs.logs_after(job.id, snap.seq)] == ["event"]


async def test_pending_count_ignores_a_job_with_a_cancel_request(jobs):
    await create(jobs)
    cancelled = await create(jobs)
    await jobs.claim(cancelled.id, "f1")
    await jobs.request_cancel(cancelled)
    assert await jobs.get_pending_count("0" * 24) == 1


async def test_claim_fails_a_job_that_keeps_killing_its_worker(jobs):
    job = await create(jobs)
    stale = {"$set": {"lease_at": datetime.now(timezone.utc) - timedelta(days=1)}}
    await jobs.claim(job.id, "f0")
    for i in range(1, settings.pres_max_deliver):
        await jobs.collection.update_one({"id": str(job.id)}, stale)
        assert await jobs.claim(job.id, f"f{i}")
    await jobs.collection.update_one({"id": str(job.id)}, stale)
    assert await jobs.claim(job.id, "last") is None
    failed = await jobs.get(job.id)
    assert failed.metadata["error"]["attempting_recovery"] is False and failed.lease_owner is None

    await retry_job(job.user_id, job.id, SimpleNamespace(jobs=jobs), AsyncMock())
    await jobs.claim(job.id, "g0")
    await jobs.collection.update_one({"id": str(job.id)}, stale)
    assert await jobs.claim(job.id, "g1")


async def test_event_stream_payloads_carry_the_phase(jobs):
    job = await create(jobs)

    async def snapshot():
        response = await events_handle(None, job.user_id, job.id, SimpleNamespace(jobs=jobs))
        chunk = await anext(response.body_iterator)
        await response.body_iterator.aclose()
        return json.loads(chunk.removeprefix("data: "))["data"]["phase"]

    assert await snapshot() == "queued"
    await jobs.claim(job.id, "a")
    assert await snapshot() == "running"  # claim writes no log row
    with fenced("a"):
        await jobs.update(job.id, {"message": "x"})
        await jobs.update(job.id, {"status": "complete"})
    assert [e.data["phase"] for e in await jobs.logs_after(job.id, 0)] == ["queued", "running", "complete", "complete"]
