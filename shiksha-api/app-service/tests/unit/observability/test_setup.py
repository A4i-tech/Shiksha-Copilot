import logging
import os
from types import SimpleNamespace
from unittest.mock import patch

import pytest

from app.observability import setup


def _settings(**overrides):
    base = dict(
        applicationinsights_connection_string="InstrumentationKey=00000000-0000-0000-0000-000000000000",
        otel_service_name="shiksha-api",
        app_env="test",
        build="sha-abc",
        version="1.0.1",
        telemetry_sampling_ratio=1.0,
        telemetry_max_attribute_length=256,
        telemetry_excluded_urls="/health$",
        log_level="info",
    )
    base.update(overrides)
    return SimpleNamespace(**base)


@pytest.fixture(autouse=True)
def reset_configured(monkeypatch):
    monkeypatch.setattr(setup, "_configured", False)


def test_disabled_without_connection_string():
    with patch("azure.monitor.opentelemetry.configure_azure_monitor") as configure:
        assert setup.configure_telemetry(_settings(applicationinsights_connection_string=None)) is False
    configure.assert_not_called()


def test_configures_once_with_service_identity():
    seen_env = {}

    def record_env(**kwargs):
        seen_env["traces_exporter"] = os.environ.get("OTEL_TRACES_EXPORTER")

    with patch("azure.monitor.opentelemetry.configure_azure_monitor", side_effect=record_env) as configure, \
         patch.object(setup, "_setup_tracing") as tracing, \
         patch.object(setup, "_instrument_extra_libraries") as extra:
        assert setup.configure_telemetry(_settings()) is True
        assert setup.configure_telemetry(_settings()) is True  # idempotent: uvicorn re-imports app.main

    configure.assert_called_once()
    tracing.assert_called_once()
    extra.assert_called_once()
    kwargs = configure.call_args.kwargs
    # tracing is built by us (scrubbing exporter); the distro must not build a second provider
    assert seen_env["traces_exporter"] == "none"
    assert os.environ.get("OTEL_TRACES_EXPORTER") != "none"  # restored afterwards
    assert kwargs["enable_live_metrics"] is False
    assert kwargs["logger_name"] == "app"
    assert [type(p).__name__ for p in kwargs["log_record_processors"]] == ["RedactingLogRecordProcessor"]
    assert logging.getLogger("app").level == logging.INFO  # INFO context must reach App Insights
    assert "169.254.169.254" in os.environ["OTEL_PYTHON_REQUESTS_EXCLUDED_URLS"]
    attrs = kwargs["resource"].attributes
    assert attrs["service.name"] == "shiksha-api"
    assert attrs["service.version"] == "sha-abc"
    assert attrs["deployment.environment"] == "test"
    assert "service.namespace" not in attrs  # would be prefixed onto cloud_RoleName


def test_tracing_failure_never_raises_and_can_be_retried():
    with patch.object(setup, "_setup_tracing", side_effect=RuntimeError("bad connection string")):
        assert setup.configure_telemetry(_settings()) is False
    assert setup._configured is False


def test_failure_after_tracing_is_installed_keeps_telemetry_on():
    """The provider cannot be replaced once installed, so a later failure must not report "off"."""
    with patch("azure.monitor.opentelemetry.configure_azure_monitor", side_effect=RuntimeError("distro failed")), \
         patch.object(setup, "_setup_tracing"):
        assert setup.configure_telemetry(_settings()) is True
    assert setup._configured is True


def test_real_tracing_setup_scrubs_before_the_azure_exporter(monkeypatch):
    """This is the PII boundary: the Azure exporter must sit behind the scrubbing exporter."""
    from opentelemetry.sdk.resources import Resource
    from app.observability.scrub import ScrubbingSpanExporter

    captured = {}
    monkeypatch.setattr(setup.trace, "set_tracer_provider", lambda provider: captured.setdefault("provider", provider))
    setup._setup_tracing(_settings(), Resource.create({}))

    processors = captured["provider"]._active_span_processor._span_processors
    assert [type(p).__name__ for p in processors][:2] == ["EnvironmentSpanProcessor", "UserSpanProcessor"]
    batch = next(p for p in processors if type(p).__name__ == "BatchSpanProcessor")
    exporter = getattr(batch, "span_exporter", None) or batch._batch_processor._exporter
    assert isinstance(exporter, ScrubbingSpanExporter)
    assert type(exporter._delegate).__name__ == "AzureMonitorTraceExporter"
    captured["provider"].shutdown()


def test_warns_when_environment_falls_back_to_local(caplog):
    with patch("azure.monitor.opentelemetry.configure_azure_monitor"), patch.object(setup, "_setup_tracing"), \
         patch.object(setup, "_instrument_extra_libraries"), caplog.at_level(logging.WARNING, logger=setup.logger.name):
        setup.configure_telemetry(_settings(app_env="local"))
    assert "environment=local" in caplog.text


class TestAppLogFilter:
    def _record(self, msg, **extra):
        record = logging.LogRecord("app.x", logging.ERROR, __file__, 1, msg, None, None)
        record.__dict__.update(extra)
        return record

    def test_drops_records_flagged_as_handled_by_span(self):
        assert setup._AppLogFilter().filter(self._record("boom", telemetry_handled=True)) is False

    def test_keeps_normal_records(self):
        assert setup._AppLogFilter().filter(self._record("boom")) is True

    def test_does_not_modify_the_shared_record(self):
        record = self._record("z" * 10_000)
        assert setup._AppLogFilter().filter(record) is True
        assert record.getMessage() == "z" * 10_000  # stdout handlers see the same record
