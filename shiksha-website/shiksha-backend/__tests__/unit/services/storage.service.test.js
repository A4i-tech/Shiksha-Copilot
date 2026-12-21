describe("storage.service", () => {
  const savedBackend = process.env.STORAGE_BACKEND;
  let loaded;

  beforeEach(() => {
    jest.resetModules();
    loaded = [];
    jest.doMock("../../../services/azure.blob.service", () => (loaded.push("azure"), { provider: "azure" }));
    jest.doMock("../../../services/s3.blob.service", () => (loaded.push("s3"), { provider: "s3" }));
  });

  afterEach(() => {
    if (savedBackend === undefined) delete process.env.STORAGE_BACKEND;
    else process.env.STORAGE_BACKEND = savedBackend;
  });

  it.each([[undefined, "azure"], ["", "azure"], ["azure", "azure"], ["s3", "s3"]])("loads only the provider for STORAGE_BACKEND=%p", (value, provider) => {
    if (value === undefined) delete process.env.STORAGE_BACKEND;
    else process.env.STORAGE_BACKEND = value;
    expect(require("../../../services/storage.service")).toEqual({ provider });
    expect(loaded).toEqual([provider]);
  });

  it.each(["S3", "Azure", "minio", "toString"])("throws for STORAGE_BACKEND=%p and names the fix", (value) => {
    process.env.STORAGE_BACKEND = value;
    expect(() => require("../../../services/storage.service")).toThrow(`STORAGE_BACKEND=${value} is not supported. Allowed values: azure, s3. Set STORAGE_BACKEND to one of them, or unset it to use azure.`);
    expect(loaded).toEqual([]);
  });
});
