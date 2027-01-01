describe("s3.blob.service", () => {
  const names = ["S3_ENDPOINT_URL", "S3_PUBLIC_ENDPOINT_URL", "S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY", "S3_REGION", "S3_BUCKET_NAME"];
  const saved = Object.fromEntries(names.map((name) => [name, process.env[name]]));
  const settings = { S3_ENDPOINT_URL: "http://storage.internal:9000", S3_ACCESS_KEY_ID: "key", S3_SECRET_ACCESS_KEY: "secret", S3_BUCKET_NAME: "bucket" };

  const load = (overrides) => {
    jest.resetModules();
    names.forEach((name) => delete process.env[name]);
    Object.entries({ ...settings, ...overrides }).forEach(([name, value]) => value === undefined || (process.env[name] = value));
    return require("../../../services/s3.blob.service");
  };

  afterEach(() => {
    names.forEach((name) => (saved[name] === undefined ? delete process.env[name] : (process.env[name] = saved[name])));
  });

  it("names every missing setting, and counts an empty value as missing", () => {
    expect(() => load({ S3_ENDPOINT_URL: "", S3_ACCESS_KEY_ID: undefined, S3_BUCKET_NAME: undefined })).toThrow(
      "STORAGE_BACKEND=s3 needs these settings: S3_ENDPOINT_URL, S3_ACCESS_KEY_ID, S3_BUCKET_NAME. Set them, or set STORAGE_BACKEND=azure."
    );
  });

  it("signs links for the public host and not for the internal host", async () => {
    const service = load({ S3_PUBLIC_ENDPOINT_URL: "https://files.example.com" });
    const url = new URL(await service.getPreSignedProfileImageUrl("user-1"));
    expect(url.origin).toBe("https://files.example.com");
    expect(url.pathname).toBe("/bucket/user-1_photo");
    expect(url.searchParams.get("X-Amz-Expires")).toBe("604800");
  });

  it("signs links for the internal host when no public host is set", async () => {
    const service = load();
    expect(new URL(await service.getPreSignedProfileImageUrl("user-1")).origin).toBe("http://storage.internal:9000");
  });

  it("keeps the configured bucket, strips its prefix from a stored link and ignores the host", async () => {
    const service = load();
    const url = new URL(await service.getPreSignedFileUrl(`https://old.example.com/bucket/folder/my%20file%2B1.pdf?X-Amz-Signature=old`));
    expect(url.origin).toBe("http://storage.internal:9000");
    expect(decodeURIComponent(url.pathname)).toBe(`/bucket/folder/my file+1.pdf`);
    expect(url.searchParams.get("X-Amz-Signature")).not.toBe("old");
  });

  it("signs an attachment link for an upload and refuses a name it did not generate", async () => {
    const service = load();
    const name = "shiksha/665f1c2a3b4d5e6f7a8b9c0d/sec-8b/uploads/11111111-1111-1111-1111-111111111111.pdf";
    const { url, expiresAt } = await service.getUploadReadUrl(name, { seconds: 600, downloadName: "a b.pdf" });
    expect(new URL(url).searchParams.get("response-content-disposition")).toBe('attachment; filename="a b.pdf"');
    expect(new URL(url).searchParams.get("X-Amz-Expires")).toBe("600");
    expect(expiresAt).toBeInstanceOf(Date);
    await expect(service.getUploadReadUrl("../x.pdf")).rejects.toThrow("Invalid upload blob name");
  });
});
