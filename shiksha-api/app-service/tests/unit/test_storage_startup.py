import pytest
from pydantic import ValidationError

from app.config import Settings

STORAGE_ENV = [
    "STORAGE_BACKEND",
    "BLOB_STORE_CONNECTION_STRING",
    "BLOB_STORE_URL",
    "S3_ENDPOINT_URL",
    "S3_ACCESS_KEY_ID",
    "S3_SECRET_ACCESS_KEY",
    "S3_REGION",
]
S3_FULL = {
    "S3_ENDPOINT_URL": "http://minio:9000",
    "S3_ACCESS_KEY_ID": "id",
    "S3_SECRET_ACCESS_KEY": "secret",
}


@pytest.fixture(autouse=True)
def clean_storage_env(monkeypatch):
    for name in STORAGE_ENV:
        monkeypatch.delenv(name, raising=False)


def build(monkeypatch, **env):
    for name, value in env.items():
        monkeypatch.setenv(name, value)
    return Settings(_env_file=None)


def test_backend_defaults_to_azure(monkeypatch):
    s = build(monkeypatch)
    assert s.storage_backend == "azure"
    assert s.s3_region == "us-east-1"


def test_azure_ignores_empty_s3_settings(monkeypatch):
    s = build(monkeypatch, BLOB_STORE_CONNECTION_STRING="AccountName=a;AccountKey=k", S3_ENDPOINT_URL="")
    assert s.s3_endpoint_url is None


@pytest.mark.parametrize("value", ["S3", "Azure", "minio", ""])
def test_unknown_backend_fails_with_fix(monkeypatch, value):
    with pytest.raises(ValidationError) as err:
        build(monkeypatch, STORAGE_BACKEND=value)
    message = str(err.value)
    assert repr(value) in message
    assert "'azure', 's3'" in message


def test_s3_with_all_settings(monkeypatch):
    s = build(monkeypatch, STORAGE_BACKEND="s3", **S3_FULL)
    assert s.s3_endpoint_url == "http://minio:9000"


def test_s3_names_every_missing_setting(monkeypatch):
    with pytest.raises(ValidationError) as err:
        build(monkeypatch, STORAGE_BACKEND="s3")
    message = str(err.value)
    for name in ("S3_ENDPOINT_URL", "S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY"):
        assert name in message


@pytest.mark.parametrize("empty", list(S3_FULL))
def test_s3_empty_value_counts_as_unset(monkeypatch, empty):
    with pytest.raises(ValidationError) as err:
        build(monkeypatch, STORAGE_BACKEND="s3", **{**S3_FULL, empty: ""})
    assert empty in str(err.value)


def test_s3_ignores_azure_connection_string(monkeypatch):
    with pytest.raises(ValidationError):
        build(
            monkeypatch,
            STORAGE_BACKEND="s3",
            BLOB_STORE_CONNECTION_STRING="AccountName=a;AccountKey=k",
        )
