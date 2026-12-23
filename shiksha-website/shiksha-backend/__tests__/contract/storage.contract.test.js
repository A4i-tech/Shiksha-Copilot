const { randomUUID } = require("crypto");
const { Readable } = require("stream");

const bucket = "storage-test";
const backends = {
  azure: {
    required: ["STORAGE_TEST_AZURE_CONNECTION_STRING"],
    env: () => ({ STORAGE_BACKEND: "azure", AZURE_STORAGE_CONNECTION_STRING: process.env.STORAGE_TEST_AZURE_CONNECTION_STRING, AZURE_STORAGE_CONTAINER_NAME: bucket }),
  },
  s3: {
    required: ["STORAGE_TEST_S3_ENDPOINT_URL", "STORAGE_TEST_S3_ACCESS_KEY_ID", "STORAGE_TEST_S3_SECRET_ACCESS_KEY"],
    env: () => ({
      STORAGE_BACKEND: "s3",
      S3_ENDPOINT_URL: process.env.STORAGE_TEST_S3_ENDPOINT_URL,
      S3_PUBLIC_ENDPOINT_URL: process.env.STORAGE_TEST_S3_ENDPOINT_URL,
      S3_ACCESS_KEY_ID: process.env.STORAGE_TEST_S3_ACCESS_KEY_ID,
      S3_SECRET_ACCESS_KEY: process.env.STORAGE_TEST_S3_SECRET_ACCESS_KEY,
      S3_REGION: "us-east-1",
      S3_BUCKET_NAME: bucket,
    }),
  },
};

describe.each(Object.entries(backends))("storage contract: %s", (name, { required, env }) => {
  const missing = required.filter((key) => !process.env[key]);
  if (missing.length) {
    if (process.env.CI) it("has its test settings", () => expect(missing).toEqual([]));
    else it.skip(`needs ${missing.join(", ")}`, () => {});
    return;
  }

  let storage;
  const savedEnv = { ...process.env };
  const fetchBytes = async (url) => {
    const response = await fetch(url);
    return { status: response.status, type: response.headers.get("content-type"), text: await response.text() };
  };
  const unique = (label) => `${label}-${randomUUID()}.txt`;

  beforeAll(() => {
    Object.assign(process.env, env());
    jest.resetModules();
    storage = require("../../services/storage.service");
  });

  afterAll(() => {
    process.env = savedEnv;
  });

  it("uploads a file and returns a link that serves it", async () => {
    const url = await storage.uploadToStorage(Buffer.from("hello"), unique("upload"), "text/plain");
    expect(await fetchBytes(url)).toMatchObject({ status: 200, type: "text/plain", text: "hello" });
  });

  it("reads a stored file as base64 with its type, or with a given type", async () => {
    const url = await storage.uploadToStorage(Buffer.from("hello"), unique("read"), "text/plain");
    expect(await storage.getBlobContent(url)).toEqual({ contentType: "text/plain", content: Buffer.from("hello").toString("base64") });
    expect((await storage.getBlobContent(url, "image/png")).contentType).toBe("image/png");
  });

  it("makes a fresh link from a stored link", async () => {
    const fileName = `${randomUUID()} with space.txt`;
    const url = await storage.uploadToStorage(Buffer.from("again"), fileName, "text/plain");
    const fresh = await storage.getPreSignedFileUrl(url);
    expect(await fetchBytes(fresh)).toMatchObject({ status: 200, text: "again" });
  });

  it("accepts a bare blob name for read, link, and delete", async () => {
    const fileName = `folder/${randomUUID()} bare.txt`;
    await storage.uploadToStorage(Buffer.from("bare"), fileName, "text/plain");
    expect(await storage.getBlobContent(fileName)).toEqual({ contentType: "text/plain", content: Buffer.from("bare").toString("base64") });
    expect(await fetchBytes(await storage.getPreSignedFileUrl(fileName))).toMatchObject({ status: 200, text: "bare" });
    await storage.deleteFromStorage(fileName);
    expect((await fetchBytes(await storage.getPreSignedFileUrl(fileName))).status).toBe(404);
  });

  it("makes a profile image link for the photo of a user", async () => {
    const userId = randomUUID();
    await storage.uploadToStorage(Buffer.from("photo"), `${userId}_photo`, "image/png");
    expect(await fetchBytes(await storage.getPreSignedProfileImageUrl(userId))).toMatchObject({ status: 200, type: "image/png", text: "photo" });
  });

  it("uploads a stream and reports progress", async () => {
    const chunks = ["a".repeat(1000), "b".repeat(2500)];
    const progress = [];
    const url = await storage.uploadStreamToStorage(Readable.from(chunks), unique("stream"), "text/plain", ({ loadedBytes }) => progress.push(loadedBytes));
    expect(progress.at(-1)).toBe(3500);
    expect(await fetchBytes(url)).toMatchObject({ status: 200, text: chunks.join("") });
  });

  it("deletes a file, and does not fail for a missing file", async () => {
    const url = await storage.uploadToStorage(Buffer.from("bye"), unique("delete"), "text/plain");
    await storage.deleteFromStorage(url);
    expect((await fetchBytes(await storage.getPreSignedFileUrl(url))).status).toBe(404);
    await expect(storage.deleteFromStorage(url)).resolves.not.toThrow();
  });
});
