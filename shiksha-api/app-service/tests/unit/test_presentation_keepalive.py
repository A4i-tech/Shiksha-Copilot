import asyncio
from contextlib import aclosing

import anyio
import pytest

from app.routers import presentation
from app.routers.presentation import _with_keepalive

KEEPALIVE = ": keepalive\n\n"


async def collect(chunks, count):
    out = []
    async with aclosing(chunks) as stream:
        async for chunk in stream:
            out.append(chunk)
            if len(out) == count:
                break
    return out


def idle_stream(closed):
    async def idle():
        try:
            await asyncio.Event().wait()
            yield ""
        finally:
            await anyio.sleep(0.05)
            closed.set()

    return idle()


async def test_idle_stream_gets_keepalive(monkeypatch):
    monkeypatch.setattr(presentation, "KEEPALIVE_SECONDS", 0.01)
    assert await asyncio.wait_for(collect(_with_keepalive(idle_stream(asyncio.Event())), 2), 1) == [KEEPALIVE, KEEPALIVE]
    assert asyncio.all_tasks() == {asyncio.current_task()}


async def test_flowing_stream_gets_no_keepalive(monkeypatch):
    monkeypatch.setattr(presentation, "KEEPALIVE_SECONDS", 10)

    async def flowing():
        for i in range(3):
            await asyncio.sleep(0.01)
            yield f"data: {i}\n\n"

    assert [c async for c in _with_keepalive(flowing())] == [f"data: {i}\n\n" for i in range(3)]


async def test_cancelled_consumer_closes_idle_inner_stream(monkeypatch):
    monkeypatch.setattr(presentation, "KEEPALIVE_SECONDS", 0.01)
    closed = asyncio.Event()
    async with anyio.create_task_group() as tg:
        tg.start_soon(collect, _with_keepalive(idle_stream(closed)), 1000)
        await anyio.sleep(0.05)
        tg.cancel_scope.cancel()
    assert closed.is_set()
    assert asyncio.all_tasks() == {asyncio.current_task()}


async def test_inner_error_reaches_the_caller():
    async def boom():
        raise RuntimeError("inner failed")
        yield ""

    with pytest.raises(RuntimeError, match="inner failed"):
        [c async for c in _with_keepalive(boom())]


async def test_aclose_while_idle_closes_inner_stream(monkeypatch):
    monkeypatch.setattr(presentation, "KEEPALIVE_SECONDS", 0.01)
    closed = asyncio.Event()
    wrapper = _with_keepalive(idle_stream(closed))
    assert await anext(wrapper) == KEEPALIVE
    await wrapper.aclose()
    assert closed.is_set()
    assert asyncio.all_tasks() == {asyncio.current_task()}
