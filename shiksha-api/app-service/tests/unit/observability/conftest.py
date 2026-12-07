"""Shared in-memory tracing setup for the observability tests."""

import pytest
from opentelemetry.sdk.trace import TracerProvider
from opentelemetry.sdk.trace.export import SimpleSpanProcessor
from opentelemetry.sdk.trace.export.in_memory_span_exporter import InMemorySpanExporter
from opentelemetry.trace import Status, StatusCode


@pytest.fixture
def tracing():
    """Build ``(provider, memory)``: a tracer provider whose finished spans land in ``memory``.

    Extra processors run before the export. ``wrap`` puts a decorating exporter (for example the
    scrubber) in front of the in-memory one, so ``memory`` shows what would have been exported.
    """

    def build(*processors, wrap=None):
        memory = InMemorySpanExporter()
        provider = TracerProvider()
        for processor in processors:
            provider.add_span_processor(processor)
        provider.add_span_processor(SimpleSpanProcessor(wrap(memory) if wrap else memory))
        return provider, memory

    return build


@pytest.fixture
def finished_span(tracing):
    """Build one finished span with the given attributes, events and optional error status."""

    def make(name="op", attributes=None, events=(), error=None):
        provider, memory = tracing()
        with provider.get_tracer("test").start_as_current_span(name, attributes=attributes or {}) as current:
            for event_name, event_attributes in events:
                current.add_event(event_name, event_attributes)
            if error:
                current.set_status(Status(StatusCode.ERROR, error))
        return memory.get_finished_spans()[0]

    return make
