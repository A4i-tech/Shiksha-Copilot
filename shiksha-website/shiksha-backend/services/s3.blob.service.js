const { Transform, pipeline } = require("stream");
const { Client } = require("minio");
require("dotenv").config();

const missing = ["S3_ENDPOINT_URL", "S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY", "S3_BUCKET_NAME"].filter((name) => !process.env[name]);
if (missing.length) {
    throw new Error(`STORAGE_BACKEND=s3 needs these settings: ${missing.join(", ")}. Set them, or set STORAGE_BACKEND=azure.`);
}

const { S3_ENDPOINT_URL, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY, S3_BUCKET_NAME } = process.env;
const publicEndpointUrl = process.env.S3_PUBLIC_ENDPOINT_URL || S3_ENDPOINT_URL;
const region = process.env.S3_REGION || "us-east-1";
const linkExpiryInSeconds = 7 * 24 * 60 * 60;

function createClient(endpointUrl) {
    const { protocol, hostname, port } = new URL(endpointUrl);
    return new Client({
        endPoint: hostname,
        port: port ? Number(port) : undefined,
        useSSL: protocol === "https:",
        accessKey: S3_ACCESS_KEY_ID,
        secretKey: S3_SECRET_ACCESS_KEY,
        region,
        partSize: 16 * 1024 * 1024,
    });
}

const client = createClient(S3_ENDPOINT_URL);
const publicClient = createClient(publicEndpointUrl);

function parseBlobUrl(blobRef) {
    try {
        const path = decodeURIComponent(new URL(blobRef).pathname).replace(/^\/+/, "");
        return { bucket: S3_BUCKET_NAME, name: path.startsWith(`${S3_BUCKET_NAME}/`) ? path.slice(S3_BUCKET_NAME.length + 1) : path };
    } catch {
        return { bucket: S3_BUCKET_NAME, name: blobRef };
    }
}

function getPreSignedUrl(bucket, name) {
    return publicClient.presignedUrl("GET", bucket, name, linkExpiryInSeconds);
}

async function uploadToStorage(file, fileName, mimeType) {
    await client.putObject(S3_BUCKET_NAME, fileName, file, undefined, { "Content-Type": mimeType });
    return getPreSignedUrl(S3_BUCKET_NAME, fileName);
}

async function uploadStreamToStorage(stream, fileName, mimeType, onProgress) {
    let loadedBytes = 0;
    const counter = new Transform({
        transform(chunk, _, done) {
            loadedBytes += chunk.length;
            onProgress?.({ loadedBytes });
            done(null, chunk);
        },
    });
    pipeline(stream, counter, () => {});
    try {
        await client.putObject(S3_BUCKET_NAME, fileName, counter, undefined, { "Content-Type": mimeType });
    } catch (error) {
        stream.destroy();
        throw error;
    }
    return getPreSignedUrl(S3_BUCKET_NAME, fileName);
}

async function getBlobContent(blobRef, contentType) {
    const { bucket, name } = parseBlobUrl(blobRef);
    const stat = await client.statObject(bucket, name);
    const chunks = [];
    for await (const chunk of await client.getObject(bucket, name)) chunks.push(chunk);
    return { contentType: contentType || stat.metaData["content-type"], content: Buffer.concat(chunks).toString("base64") };
}

async function deleteFromStorage(blobRef) {
    const { bucket, name } = parseBlobUrl(blobRef);
    return client.removeObject(bucket, name);
}

async function getPreSignedProfileImageUrl(userId) {
    return getPreSignedUrl(S3_BUCKET_NAME, `${userId}_photo`);
}

async function getPreSignedFileUrl(filePath) {
    const { bucket, name } = parseBlobUrl(filePath);
    return getPreSignedUrl(bucket, name);
}

const { isUploadBlobName } = require("../helper/object.layout");
const { READ_URL_SECONDS } = require("../helper/saved.work.constants");

function assertUploadBlobName(blobName) {
    if (!isUploadBlobName(blobName)) throw new Error("Invalid upload blob name");
}

async function putUpload(blobName, buffer, mimeType) {
    assertUploadBlobName(blobName);
    await client.putObject(S3_BUCKET_NAME, blobName, buffer, undefined, { "Content-Type": mimeType });
    return blobName;
}

async function getUploadReadUrl(blobName, { seconds = READ_URL_SECONDS, downloadName } = {}) {
    assertUploadBlobName(blobName);
    const name = String(downloadName || blobName.split("/").pop()).replace(/[^\w.\- ]+/g, "_").slice(0, 120);
    const url = await publicClient.presignedUrl("GET", S3_BUCKET_NAME, blobName, seconds, { "response-content-disposition": `attachment; filename="${name}"` });
    return { url, expiresAt: new Date(Date.now() + seconds * 1000) };
}

async function deleteUpload(blobName) {
    assertUploadBlobName(blobName);
    await client.removeObject(S3_BUCKET_NAME, blobName);
}

module.exports = {
    uploadToStorage, uploadStreamToStorage, deleteFromStorage, getPreSignedProfileImageUrl, getPreSignedFileUrl, getBlobContent,
    putUpload, getUploadReadUrl, deleteUpload,
};
