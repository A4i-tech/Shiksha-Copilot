"""A failing lesson chat must produce one exception row in App Insights, not two."""

import logging
from unittest.mock import AsyncMock

import pytest
from fastapi import HTTPException

from app.models.chat import ConversationMessage, LessonChatRequest, MessageRole
from app.routers.chat import lesson_chat


@pytest.mark.asyncio
async def test_lesson_chat_router_does_not_log_the_traceback_again(caplog):
    # The service logs the failure with exc_info before it re-raises (lesson_chat_service.py).
    service = AsyncMock(side_effect=RuntimeError("rag backend down"))
    request = LessonChatRequest(
        user_id="u-1",
        chapter_id="board-medium-grade-subject-1-title",
        index_path="idx",
        messages=[ConversationMessage(role=MessageRole.USER, message="hi")],
    )

    with caplog.at_level(logging.ERROR, logger="app.routers.chat"):
        with pytest.raises(HTTPException) as raised:
            await lesson_chat(request, service)

    assert raised.value.status_code == 500
    (record,) = [r for r in caplog.records if r.name == "app.routers.chat"]
    assert "rag backend down" in record.getMessage()
    assert record.exc_info is None
