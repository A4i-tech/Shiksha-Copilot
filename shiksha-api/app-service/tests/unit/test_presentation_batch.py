from datetime import datetime, timezone

from bson import ObjectId

from app.services.presentation.batch import _payload, _shipped


def test_payload_matches_the_node_body():
    lesson_id = ObjectId("6a730691bbfa85f91d1df86f")
    when = datetime(2026, 11, 16, 6, 25, 38, tzinfo=timezone.utc)
    payload = _payload({"_id": lesson_id, "name": "Fractions", "createdAt": when, "tags": [lesson_id]})

    assert payload == (
        b'Lesson plan content:\n'
        b'{"_id":"6a730691bbfa85f91d1df86f","name":"Fractions",'
        b'"createdAt":"2026-11-16T06:25:38+00:00","tags":["6a730691bbfa85f91d1df86f"]}'
    )


def test_shipped_drops_batch_bookkeeping():
    doc = {
        "_id": ObjectId("6a730691bbfa85f91d1df86f"),
        "id": "9b1b6f74-7e1a-4c3f-9f2a-3f5c1f3d0a11",
        "user_id": "0" * 24,
        "textbook_file": "abc.txt",
        "status": "complete",
        "tags": ["lesson-plan-6a730691bbfa85f91d1df86f"],
        "lease_owner": "batch:1",
        "enqueued": True,
        "crashes": 0,
    }

    assert _shipped(doc) == {
        "id": "9b1b6f74-7e1a-4c3f-9f2a-3f5c1f3d0a11",
        "user_id": "0" * 24,
        "textbook_file": "abc.txt",
        "status": "complete",
        "tags": ["lesson-plan-6a730691bbfa85f91d1df86f"],
    }
