const { webcrypto } = require("crypto");
if (!globalThis.crypto) {
    globalThis.crypto = webcrypto;
}

const { BlobServiceClient, generateBlobSASQueryParameters, BlobSASPermissions, StorageSharedKeyCredential } = require("@azure/storage-blob");
const { DefaultAzureCredential } = require("@azure/identity");
require("dotenv").config();

const connectionString = process.env.AZURE_STORAGE_CONNECTION_STRING;
const accountName = process.env.AZURE_STORAGE_ACCOUNT_NAME;
const containerName = process.env.AZURE_STORAGE_CONTAINER_NAME;

if (!containerName) {
    throw new Error("AZURE_STORAGE_CONTAINER_NAME is not set. Set it to the Azure container name, or set STORAGE_BACKEND=s3 to use an S3-compatible store.");
}

// Dual auth: connection string (local dev) or DefaultAzureCredential (production)
/** @type {BlobServiceClient} */
let blobServiceClient;
let sharedKeyCredential;

if (connectionString) {
    // Extract account name and key from connection string for SAS generation
    const parsedAccountName = connectionString.match(/AccountName=([^;]+)/)?.[1];
    const parsedAccountKey = connectionString.match(/AccountKey=([^;]+)/)?.[1];

    if (parsedAccountName && parsedAccountKey) {
        sharedKeyCredential = new StorageSharedKeyCredential(parsedAccountName, parsedAccountKey);
    }

    blobServiceClient = BlobServiceClient.fromConnectionString(connectionString);
    console.log("[Azure Blob] Using connection string auth");
} else {
    const credential = new DefaultAzureCredential();
    blobServiceClient = new BlobServiceClient(`https://${accountName}.blob.core.windows.net`, credential);
    console.log("[Azure Blob] Using DefaultAzureCredential auth");
}

async function uploadToStorage(file, fileName, mimeType) {
    try {
        const containerClient = blobServiceClient.getContainerClient(containerName);
        await containerClient.createIfNotExists();

        const blockBlobClient = containerClient.getBlockBlobClient(fileName);

        await blockBlobClient.uploadData(file, {
            blobHTTPHeaders: { blobContentType: mimeType },
        });

        const linkExpiryInSeconds = 7 * 24 * 60 * 60;
        const fileUrl = await getPreSignedUrl(fileName, linkExpiryInSeconds);

        return fileUrl;
    } catch (error) {
        console.error("Error -> uploadToStorage", error);
        throw error;
    }
}

async function uploadStreamToStorage(stream, fileName, mimeType, onProgress) {
    const containerClient = blobServiceClient.getContainerClient(containerName);
    await containerClient.createIfNotExists();

    const blockBlobClient = containerClient.getBlockBlobClient(fileName);
    await blockBlobClient.uploadStream(stream, 4 * 1024 * 1024, 2, {
        blobHTTPHeaders: { blobContentType: mimeType },
        onProgress,
    });

    return getPreSignedUrl(fileName, 7 * 24 * 60 * 60);
}

async function getPreSignedUrl(blobName, expiryInSeconds) {
    const now = new Date();
    const expiryTime = new Date(now);
    expiryTime.setSeconds(now.getSeconds() + expiryInSeconds);

    let sasToken;

    if (sharedKeyCredential) {
        // Account key SAS — works locally without any Azure login
        sasToken = generateBlobSASQueryParameters(
            {
                containerName,
                blobName,
                permissions: BlobSASPermissions.parse("r"),
                startsOn: now,
                expiresOn: expiryTime,
            },
            sharedKeyCredential
        ).toString();
    } else {
        // User delegation SAS — requires DefaultAzureCredential (production)
        const resolvedAccountName = accountName || connectionString?.match(/AccountName=([^;]+)/)?.[1];
        sasToken = generateBlobSASQueryParameters(
            {
                containerName,
                blobName,
                permissions: BlobSASPermissions.parse("r"),
                startsOn: now,
                expiresOn: expiryTime,
            },
            (await blobServiceClient.getUserDelegationKey(now, expiryTime)),
            resolvedAccountName
        ).toString();
    }

    return `${blobServiceClient.getContainerClient(containerName).getBlockBlobClient(blobName).url}?${sasToken}`;
}

function getBlobName(blobRef) {
    try {
        const pathname = decodeURIComponent(new URL(blobRef).pathname);
        const containerPath = `${decodeURIComponent(new URL(blobServiceClient.getContainerClient(containerName).url).pathname)}/`;
        return pathname.startsWith(containerPath) ? pathname.slice(containerPath.length) : pathname.replace(/^\/+/, "");
    } catch {
        return blobRef;
    }
}

async function getBlobContent(blobRef, contentType) {
    const containerClient = blobServiceClient.getContainerClient(containerName);
    const blobClient = containerClient.getBlockBlobClient(getBlobName(blobRef));
    const [buffer, properties] = await Promise.all([blobClient.downloadToBuffer(), blobClient.getProperties()]);
    return {contentType: contentType || properties.contentType, content: buffer.toString("base64")};
}

async function deleteFromStorage(blobRef) {
    return blobServiceClient.getContainerClient(containerName).getBlobClient(getBlobName(blobRef)).deleteIfExists();
}

async function getPreSignedProfileImageUrl(userId) {
    const linkExpiryInSeconds = 7 * 24 * 60 * 60;
    const destinationObject = `${userId}_photo`;
    const fileUrl = await getPreSignedUrl(destinationObject, linkExpiryInSeconds);
    return fileUrl;
}

async function getPreSignedFileUrl(filePath) {
    const linkExpiry = 7 * 24 * 60 * 60;
    return getPreSignedUrl(getBlobName(filePath), linkExpiry);
}


// ---- Teacher uploads (#863): a private container, read-only 10-minute links, server-generated blob names ----
const { isUploadBlobName } = require("../helper/object.layout");
const { READ_URL_SECONDS } = require("../helper/saved.work.constants");

const uploadsContainerName = () => process.env.AZURE_STORAGE_UPLOADS_CONTAINER_NAME || "teacher-uploads";
let uploadsContainerReady;

function assertUploadBlobName(blobName) {
    if (!isUploadBlobName(blobName)) throw new Error("Invalid upload blob name");
}

async function uploadsContainer() {
    const client = blobServiceClient.getContainerClient(uploadsContainerName());
    // created once per process, not checked on every upload
    uploadsContainerReady ??= client.createIfNotExists().catch((error) => { uploadsContainerReady = undefined; throw error; });
    await uploadsContainerReady;
    return client;
}

async function putUpload(blobName, buffer, mimeType) {
    assertUploadBlobName(blobName);
    const container = await uploadsContainer();
    await container.getBlockBlobClient(blobName).uploadData(buffer, { blobHTTPHeaders: { blobContentType: mimeType } });
    return blobName; // the blob name only: no link is stored anywhere
}

// A time-limited, read-only link that downloads (never renders inline in our origin).
async function getUploadReadUrl(blobName, { seconds = READ_URL_SECONDS, downloadName } = {}) {
    assertUploadBlobName(blobName);
    const container = await uploadsContainer();
    const now = new Date();
    const expiresOn = new Date(now.getTime() + seconds * 1000);
    const name = String(downloadName || blobName.split("/").pop()).replace(/[^\w.\- ]+/g, "_").slice(0, 120);
    const options = {
        containerName: uploadsContainerName(),
        blobName,
        permissions: BlobSASPermissions.parse("r"),
        startsOn: now,
        expiresOn,
        contentDisposition: `attachment; filename="${name}"`,
    };
    const resolvedAccountName = accountName || connectionString?.match(/AccountName=([^;]+)/)?.[1];
    const sas = sharedKeyCredential
        ? generateBlobSASQueryParameters(options, sharedKeyCredential).toString()
        : generateBlobSASQueryParameters(options, await blobServiceClient.getUserDelegationKey(now, expiresOn), resolvedAccountName).toString();
    return { url: `${container.getBlockBlobClient(blobName).url}?${sas}`, expiresAt: expiresOn };
}

async function deleteUpload(blobName) {
    assertUploadBlobName(blobName);
    const container = await uploadsContainer();
    await container.getBlockBlobClient(blobName).deleteIfExists();
}

module.exports = {
    uploadToStorage, uploadStreamToStorage, deleteFromStorage, getPreSignedProfileImageUrl, getPreSignedFileUrl, getBlobContent,
    putUpload, getUploadReadUrl, deleteUpload,
};
