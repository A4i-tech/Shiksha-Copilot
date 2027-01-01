import os
from functools import cache
from typing import List
from urllib.parse import urlsplit

import aiofiles
import obstore
from obstore.auth.azure import AzureCredentialProvider
from obstore.store import AzureStore, S3Store

from app.config import settings

HTTP_OPTIONS = {"allow_http": True}


def parse_connection_string(connection_string: str) -> dict:
    parts = dict(item.split("=", 1) for item in connection_string.split(";") if item)
    return {
        "account_name": parts["AccountName"],
        "account_key": parts["AccountKey"],
        "endpoint": parts.get("BlobEndpoint")
        or "{}://{}.blob.{}".format(
            parts.get("DefaultEndpointsProtocol", "https"),
            parts["AccountName"],
            parts.get("EndpointSuffix", "core.windows.net"),
        ),
    }


@cache
def get_store(container: str):
    if settings.storage_backend == "s3":
        return S3Store(
            container,
            endpoint=settings.s3_endpoint_url,
            access_key_id=settings.s3_access_key_id,
            secret_access_key=settings.s3_secret_access_key,
            region=settings.s3_region,
            client_options=HTTP_OPTIONS,
        )
    if settings.blob_store_connection_string:
        return AzureStore(
            container,
            **parse_connection_string(settings.blob_store_connection_string),
            client_options=HTTP_OPTIONS,
        )
    if settings.blob_store_url:
        host = urlsplit(settings.blob_store_url).hostname
        return AzureStore(
            container,
            account_name=host.split(".")[0],
            endpoint=settings.blob_store_url,
            credential_provider=AzureCredentialProvider(),
            client_options=HTTP_OPTIONS,
        )
    raise ValueError("Either BLOB_STORE_CONNECTION_STRING or BLOB_STORE_URL must be set.")


class BlobStore:
    async def download_blobs_to_folder(
        self, prefix: str, target_folder: str = "blob_downloads"
    ) -> List[str]:
        """prefix has the form "container/prefix_path". Returns the local paths written."""
        if not prefix or "/" not in prefix:
            raise ValueError("Prefix must be in the format 'container/prefix_path'.")

        container_name, blob_prefix = prefix.split("/", 1)
        store = get_store(container_name)
        os.makedirs(target_folder, exist_ok=True)
        downloaded_files: List[str] = []

        async for batch in obstore.list(store, prefix=blob_prefix):
            for item in batch:
                if item["size"] == 0:
                    continue
                file_name = item["path"].replace("\\", "/").split("/")[-1].replace(":", "_")
                if file_name in ("", ".", ".."):
                    continue
                result = await obstore.get_async(store, item["path"])
                data = bytes(await result.bytes_async())
                local_path = os.path.join(target_folder, file_name)
                async with aiofiles.open(local_path, "wb") as f:
                    await f.write(data)
                downloaded_files.append(local_path)
        return downloaded_files
