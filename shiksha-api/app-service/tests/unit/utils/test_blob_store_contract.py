import os
from unittest.mock import patch

import obstore
import pytest

from app.utils import blob_store
from app.utils.blob_store import BlobStore

CONTAINER = "storage-test"
AZURE_CS = os.getenv("STORAGE_TEST_AZURE_CONNECTION_STRING")
S3_ENDPOINT = os.getenv("STORAGE_TEST_S3_ENDPOINT_URL")
S3_KEY = os.getenv("STORAGE_TEST_S3_ACCESS_KEY_ID")
S3_SECRET = os.getenv("STORAGE_TEST_S3_SECRET_ACCESS_KEY")


def backend_params():
    azure_ready = bool(AZURE_CS)
    s3_ready = bool(S3_ENDPOINT and S3_KEY and S3_SECRET)
    ci = bool(os.getenv("CI"))
    return [
        pytest.param(
            "azure",
            marks=pytest.mark.skipif(
                not azure_ready and not ci, reason="STORAGE_TEST_AZURE_CONNECTION_STRING unset"
            ),
        ),
        pytest.param(
            "s3",
            marks=pytest.mark.skipif(
                not s3_ready and not ci, reason="STORAGE_TEST_S3_* unset"
            ),
        ),
    ]


@pytest.fixture(params=backend_params())
def store(request):
    blob_store.get_store.cache_clear()
    with patch.object(blob_store, "settings") as s:
        s.storage_backend = request.param
        s.blob_store_connection_string = AZURE_CS
        s.blob_store_url = None
        s.s3_endpoint_url = S3_ENDPOINT
        s.s3_access_key_id = S3_KEY
        s.s3_secret_access_key = S3_SECRET
        s.s3_region = "us-east-1"
        yield blob_store.get_store(CONTAINER)
    blob_store.get_store.cache_clear()


@pytest.fixture
async def run_prefix(store):
    prefix = f"contract-{os.urandom(4).hex()}"
    yield prefix
    async for batch in obstore.list(store, prefix=prefix):
        for item in batch:
            await obstore.delete_async(store, item["path"])


async def test_downloads_nested_names_by_file_name(store, run_prefix, tmp_path):
    await obstore.put_async(store, f"{run_prefix}/a.txt", b"alpha")
    await obstore.put_async(store, f"{run_prefix}/sub/b.bin", b"\x00\x01beta")

    files = await BlobStore().download_blobs_to_folder(
        f"{CONTAINER}/{run_prefix}", str(tmp_path / "out")
    )

    assert sorted(os.path.basename(f) for f in files) == ["a.txt", "b.bin"]
    assert (tmp_path / "out" / "a.txt").read_bytes() == b"alpha"
    assert (tmp_path / "out" / "b.bin").read_bytes() == b"\x00\x01beta"


async def test_skips_folder_placeholder_blobs(store, run_prefix, tmp_path):
    await obstore.put_async(store, f"{run_prefix}/real.txt", b"data")
    await obstore.put_async(store, f"{run_prefix}/folder/", b"")
    await obstore.put_async(store, f"{run_prefix}/sub/", b"")

    files = await BlobStore().download_blobs_to_folder(
        f"{CONTAINER}/{run_prefix}", str(tmp_path / "out")
    )

    assert [os.path.basename(f) for f in files] == ["real.txt"]
    assert os.listdir(tmp_path / "out") == ["real.txt"]


async def test_missing_prefix_gives_empty_folder(store, run_prefix, tmp_path):
    files = await BlobStore().download_blobs_to_folder(
        f"{CONTAINER}/{run_prefix}/none", str(tmp_path / "out")
    )

    assert files == []
    assert os.listdir(tmp_path / "out") == []
