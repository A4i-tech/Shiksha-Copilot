from unittest.mock import AsyncMock, patch

import pytest

from app.utils import blob_store
from app.utils.blob_store import BlobStore, parse_connection_string


@pytest.fixture(autouse=True)
def clear_store_cache():
    blob_store.get_store.cache_clear()
    yield
    blob_store.get_store.cache_clear()


class TestParseConnectionString:
    def test_explicit_blob_endpoint(self):
        parsed = parse_connection_string(
            "DefaultEndpointsProtocol=http;AccountName=dev;AccountKey=a=b==;"
            "BlobEndpoint=http://127.0.0.1:10000/dev;"
        )
        assert parsed == {
            "account_name": "dev",
            "account_key": "a=b==",
            "endpoint": "http://127.0.0.1:10000/dev",
        }

    def test_endpoint_from_protocol_and_suffix(self):
        parsed = parse_connection_string(
            "DefaultEndpointsProtocol=http;AccountName=acct;AccountKey=k;EndpointSuffix=core.test"
        )
        assert parsed["endpoint"] == "http://acct.blob.core.test"

    def test_endpoint_defaults(self):
        parsed = parse_connection_string("AccountName=acct;AccountKey=k")
        assert parsed["endpoint"] == "https://acct.blob.core.windows.net"


class TestGetStore:
    def test_url_without_connection_string_uses_account_from_host(self):
        with patch.object(blob_store, "settings") as s, patch.object(
            blob_store, "AzureStore"
        ) as azure, patch.object(blob_store, "AzureCredentialProvider"):
            s.storage_backend = "azure"
            s.blob_store_connection_string = None
            s.blob_store_url = "https://acct.blob.core.windows.net/"
            blob_store.get_store("c1")
        assert azure.call_args.kwargs["account_name"] == "acct"
        assert azure.call_args.kwargs["endpoint"] == "https://acct.blob.core.windows.net/"

    def test_connection_string_wins_over_url(self):
        with patch.object(blob_store, "settings") as s, patch.object(
            blob_store, "AzureStore"
        ) as azure:
            s.storage_backend = "azure"
            s.blob_store_connection_string = "AccountName=cs;AccountKey=k"
            s.blob_store_url = "https://other.blob.core.windows.net/"
            blob_store.get_store("c1")
        assert azure.call_args.kwargs["account_name"] == "cs"

    def test_no_azure_settings_raises(self):
        with patch.object(blob_store, "settings") as s:
            s.storage_backend = "azure"
            s.blob_store_connection_string = None
            s.blob_store_url = None
            with pytest.raises(ValueError, match="BLOB_STORE_CONNECTION_STRING or BLOB_STORE_URL"):
                blob_store.get_store("c1")

    def test_s3_uses_s3_store(self):
        with patch.object(blob_store, "settings") as s, patch.object(
            blob_store, "S3Store"
        ) as s3:
            s.storage_backend = "s3"
            s.s3_endpoint_url = "http://minio:9000"
            s.s3_access_key_id = "id"
            s.s3_secret_access_key = "secret"
            s.s3_region = "us-east-1"
            blob_store.get_store("bucket")
        s3.assert_called_once()
        assert s3.call_args.args == ("bucket",)
        assert s3.call_args.kwargs["endpoint"] == "http://minio:9000"


class TestPrefixValidation:
    @pytest.mark.parametrize("prefix", ["", "no-slash"])
    async def test_invalid_prefix(self, prefix):
        with pytest.raises(ValueError, match="container/prefix_path"):
            await BlobStore().download_blobs_to_folder(prefix)


class TestDownloadFileNames:
    async def test_blob_names_cannot_escape_target_folder(self, tmp_path):
        items = [
            {"path": "idx/..\\..\\evil.txt", "size": 3},
            {"path": "idx/..", "size": 3},
            {"path": "idx/.", "size": 3},
            {"path": "idx/", "size": 3},
            {"path": "idx/C:evil.txt", "size": 3},
            {"path": "idx/ok.txt", "size": 3},
        ]
        payload = AsyncMock()
        payload.bytes_async.return_value = b"abc"

        async def fake_list(store, prefix):
            yield items

        target = tmp_path / "out"
        with patch.object(blob_store, "get_store"), patch.object(
            blob_store.obstore, "list", fake_list
        ), patch.object(blob_store.obstore, "get_async", AsyncMock(return_value=payload)):
            files = await BlobStore().download_blobs_to_folder("c/idx", str(target))

        assert files == [
            str(target / "evil.txt"),
            str(target / "C_evil.txt"),
            str(target / "ok.txt"),
        ]
        assert not (tmp_path / "evil.txt").exists()
