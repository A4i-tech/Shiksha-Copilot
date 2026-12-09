import pathlib
from string import Template
from urllib.parse import urlsplit

from dotenv import load_dotenv
from pydantic import AliasChoices, Field, PositiveInt, field_validator, model_validator
from pydantic_ai import Agent, InstrumentationSettings
from pydantic_settings import BaseSettings, SettingsConfigDict
from typing import Any, Literal, Optional

import yaml


def parse_origins(raw: str) -> list[str]:
    origins = []
    for origin in raw.split(","):
        origin = origin.strip()
        if not origin:
            continue
        parsed = urlsplit(origin)
        normalized = f"{parsed.scheme}://{parsed.netloc}"
        reason = None
        if parsed.scheme not in ("http", "https"):
            reason = "scheme"
        elif not parsed.netloc:
            reason = "host"
        elif origin != normalized.lower():
            reason = "lowercase, path, query, or trailing slash"
        elif "@" in parsed.netloc:
            reason = "userinfo"
        elif parsed.netloc.endswith(":"):
            reason = "empty port"
        else:
            try:
                parsed.port
            except ValueError:
                reason = "port"
        if reason is not None:
            raise ValueError(
                f"invalid ALLOWED_ORIGINS entry {origin!r} ({reason}): use lowercase http(s)://host[:port] with no path, query, trailing slash, userinfo, or invalid port. Fix ALLOWED_ORIGINS and restart."
            )
        origins.append(origin)
    if not origins:
        raise ValueError("ALLOWED_ORIGINS resolved to an empty list; set at least one origin")
    return origins


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    app_name: str = "Shiksha Copilot API"
    build: Optional[str] = Field(default=None, alias="SHIKSHA_COPILOT_BUILD")
    version: str = "1.0.1"
    debug: bool = False
    host: str = "0.0.0.0"
    port: int = 8000
    allowed_origins: str = Field(min_length=1)

    # Logging Configuration
    log_level: str = "INFO"

    # Telemetry (Azure Application Insights via OpenTelemetry).
    # Unset connection string = telemetry disabled (local dev, tests).
    applicationinsights_connection_string: Optional[str] = None
    # Reuses LANGFUSE_TRACING_ENVIRONMENT so prod/staging need no extra setting.
    app_env: str = Field(default="local", validation_alias=AliasChoices("APP_ENV", "LANGFUSE_TRACING_ENVIRONMENT"))
    otel_service_name: str = "shiksha-api"  # shows up as cloud_RoleName in App Insights
    telemetry_sampling_ratio: float = Field(default=1.0, ge=0.0, le=1.0)
    # Hard cap on any string span attribute sent to App Insights (extra protection against prompt and PII leakage).
    telemetry_max_attribute_length: PositiveInt = 256
    # Comma-separated regexes of request paths that produce no request/dependency telemetry.
    # Matched against the full URL, so the root path is "scheme://host/".
    telemetry_excluded_urls: str = r"/health$,^https?://[^/]+/?$"

    # LLM Configuration
    openai_api_key: str = Field(min_length=1)
    openai_base_url: Optional[str] = None
    embed_model: str = "text-embedding-ada-002"
    general_chat_model: str = "gpt-5.6-luna"
    lesson_chat_model: str = "gpt-5.6-luna"
    question_paper_model: str = "gpt-5.6-luna"
    chat_base_url: Optional[str] = None
    embedding_base_url: Optional[str] = None
    chat_api: Optional[Literal["responses", "chat_completions"]] = None
    llm_context_window: Optional[PositiveInt] = None

    # Blob Store Configuration
    blob_store_connection_string: Optional[str] = None
    blob_store_url: Optional[str] = None
    storage_backend: str = "azure"
    s3_endpoint_url: Optional[str] = None
    s3_access_key_id: Optional[str] = None
    s3_secret_access_key: Optional[str] = None
    s3_region: str = "us-east-1"

    qdrant_url: Optional[str] = None
    qdrant_api_key: Optional[str] = None
    rag_adapter_cache_size: PositiveInt = 32

    # Translator Configuration
    translator_key: Optional[str] = None
    translator_region: Optional[str] = None
    translator_endpoint: Optional[str] = None
    translation_provider: Literal["azure", "openai"] = "openai"
    translation_base_url: Optional[str] = None
    translation_api_key: Optional[str] = None
    translation_model: Optional[str] = None

    # Presentation Configuration
    pres_captioner: str = "openai:gpt-5-nano"
    pres_planner: str = "openai:gpt-5-nano"
    pres_designer: str = "openai:gpt-5-nano"
    pres_finalizer: str = "openai:gpt-5-nano"
    pres_max_auto_retries: PositiveInt = 5
    pres_max_file_conversions: PositiveInt = 2
    pres_max_instruction_size: PositiveInt = 1000
    pres_max_jobs_per_user: PositiveInt | Literal[-1] = 1
    pres_max_figures: PositiveInt = 100
    pres_max_slide_count: PositiveInt = 20
    pres_max_tasks_designer: PositiveInt = 3
    pres_max_tasks_planner: PositiveInt = 2
    pres_max_tasks_finalizer: PositiveInt = 2
    pres_mongodb_url: str = "mongodb://localhost:27017/shiksha_viz"
    pres_sse_poll_seconds: PositiveInt = 2
    queue_provider: Literal["mongo", "nats", "azure_storage_queue"] = "azure_storage_queue"
    nats_url: str = "nats://localhost:4222"
    nats_creds: str | None = None
    nats_replicas: PositiveInt = 1
    azure_storage_queue_connection_string: str = Field(default="", repr=False)
    shiksha_role: Literal["api", "worker", "presentation-worker", "all"] = "api"
    pres_ack_wait_seconds: PositiveInt = 60
    pres_max_deliver: PositiveInt = 5
    pres_drain_seconds: PositiveInt = 25
    pres_stall_seconds: PositiveInt = 900
    pres_reconcile_seconds: PositiveInt = 30
    pres_storage_filesystem: str = "file"
    pres_storage_root: str = "shiksha-copilot-presentations"
    pres_storage_options: dict[str, Any] = Field(default_factory=dict)
    pres_download_chunk_size: PositiveInt = 1024 * 1024  # 1 MiB
    pres_upload_max_filesize: int = 5_242_880  # 5 MiB
    pres_do_transform: bool = True

    @model_validator(mode="after")
    def _check_queue_settings(self) -> "Settings":
        if self.queue_provider == "azure_storage_queue" and not self.azure_storage_queue_connection_string.strip():
            raise ValueError(
                "QUEUE_PROVIDER is 'azure_storage_queue' (the default). Set "
                "AZURE_STORAGE_QUEUE_CONNECTION_STRING, or set QUEUE_PROVIDER to 'mongo' or 'nats'."
            )
        return self

    # Commons
    youtube_api_key: str | None = None

    @field_validator(
        "s3_endpoint_url", "s3_access_key_id", "s3_secret_access_key",
        "openai_base_url", "chat_base_url", "embedding_base_url", "chat_api", "llm_context_window",
        mode="before",
    )
    @classmethod
    def _empty_to_none(cls, v: Any) -> Any:
        return None if isinstance(v, str) and not v.strip() else v

    @model_validator(mode="after")
    def _check_storage_backend(self):
        if self.storage_backend not in ("azure", "s3"):
            raise ValueError(
                f"STORAGE_BACKEND={self.storage_backend!r} is not valid. Allowed values: 'azure', 's3'. "
                "Set STORAGE_BACKEND to one of them (lower case) or remove it to use 'azure', then restart."
            )
        if self.storage_backend == "s3":
            required = {
                "S3_ENDPOINT_URL": self.s3_endpoint_url,
                "S3_ACCESS_KEY_ID": self.s3_access_key_id,
                "S3_SECRET_ACCESS_KEY": self.s3_secret_access_key,
            }
            missing = [name for name, value in required.items() if not value]
            if missing:
                raise ValueError(
                    f"STORAGE_BACKEND=s3 needs these settings: {', '.join(missing)}. Set them and restart."
                )
        return self


load_dotenv()
settings = Settings()

if settings.debug and not settings.applicationinsights_connection_string:
    # logfire installs its own tracer provider, which would block the App Insights one.
    import logfire
    logfire.configure()
    logfire.instrument_pydantic_ai()
else:
    Agent.instrument_all(InstrumentationSettings(include_binary_content=False))

root_dir = pathlib.Path(__file__).resolve().parents[1]
assets_dir = root_dir / "assets"

with (root_dir / "config.yaml").open(encoding="utf-8") as f:
    _data = yaml.safe_load(f)

CAPTIONER_SYSTEM_PROMPT = Template(_data["captioner-system-prompt"].strip())
PLANNER_SYSTEM_PROMPT = Template(_data["planner-system-prompt"].strip())
PLANNER_USER_PROMPT = Template(_data["planner-user-prompt"].strip())
DESIGNER_SYSTEM_PROMPT = Template(_data["designer-system-prompt"].strip())
DESIGNER_FIRST_SLIDE_PROMPT = Template(_data["designer-first-slide-prompt"].strip())
DESIGNER_BODY_SLIDE_PROMPT = Template(_data["designer-body-slide-prompt"].strip())
FINALIZER_SYSTEM_PROMPT = Template(_data["finalizer-system-prompt"].strip())
FINALIZER_BROWSE_PROMPT = Template(_data["finalizer-browse-prompt"].strip())
FINALIZER_REVIEW_PROMPT = Template(_data["finalizer-review-prompt"].strip())
FINALIZER_ADD_SLIDE_PROMPT = Template(_data["finalizer-add-slide-prompt"].strip())
