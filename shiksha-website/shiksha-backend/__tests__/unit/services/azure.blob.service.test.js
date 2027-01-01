jest.mock("@azure/storage-blob", () => {
  const containerClient = {
    exists: jest.fn(),
    create: jest.fn(),
    getBlockBlobClient: jest.fn(),
  };
  const delegationKey = { key: "delegation-key" };
  const blobServiceClient = {
    getContainerClient: jest.fn(() => containerClient),
    getUserDelegationKey: jest.fn(() => Promise.resolve(delegationKey)),
  };
  const blockBlobClient = { uploadData: jest.fn() };
  containerClient.getBlockBlobClient.mockReturnValue(blockBlobClient);

  const generateBlobSASQueryParameters = jest.fn((_, __, ___) => ({
    toString: () => "sas-token",
  }));

  const BlobSASPermissions = { parse: jest.fn(() => ({})) };

  class BlobServiceClient {
    constructor() {
      return blobServiceClient;
    }
    static fromConnectionString() {
      return blobServiceClient;
    }
  }

  class StorageSharedKeyCredential {
    constructor(accountName, accountKey) {
      this.accountName = accountName;
      this.accountKey = accountKey;
    }
  }

  return {
    BlobServiceClient,
    generateBlobSASQueryParameters,
    BlobSASPermissions,
    StorageSharedKeyCredential,
  };
});

describe("azure.blob.service", () => {
  const savedContainer = process.env.AZURE_STORAGE_CONTAINER_NAME;

  afterEach(() => {
    process.env.AZURE_STORAGE_CONTAINER_NAME = savedContainer;
  });

  it("throws at load when the container name is unset", () => {
    jest.resetModules();
    delete process.env.AZURE_STORAGE_CONTAINER_NAME;
    expect(() => require("../../../services/azure.blob.service")).toThrow("AZURE_STORAGE_CONTAINER_NAME is not set");
  });
});

describe("azure.blob.service: teacher uploads (#863)", () => {
  const T = "665f1c2a3b4d5e6f7a8b9c0d";
  const NAME = `shiksha/${T}/sec-8b/uploads/11111111-1111-1111-1111-111111111111.pdf`;
  let service; let sdk; let container;

  beforeEach(() => {
    jest.resetModules();
    delete process.env.AZURE_STORAGE_CONNECTION_STRING;
    process.env.AZURE_STORAGE_ACCOUNT_NAME = "acct";
    process.env.AZURE_STORAGE_CONTAINER_NAME = "profile-photos";
    delete process.env.AZURE_STORAGE_UPLOADS_CONTAINER_NAME;
    sdk = require("@azure/storage-blob");
    const client = new sdk.BlobServiceClient();
    container = client.getContainerClient();
    container.createIfNotExists = jest.fn().mockResolvedValue({});
    const blockBlob = { uploadData: jest.fn().mockResolvedValue({}), deleteIfExists: jest.fn().mockResolvedValue({}), url: `https://acct.blob.core.windows.net/teacher-uploads/${NAME}` };
    container.getBlockBlobClient = jest.fn(() => blockBlob);
    container.blockBlob = blockBlob;
    sdk.generateBlobSASQueryParameters.mockClear();
    service = require("../../../services/azure.blob.service");
  });

  it("keeps every old export", () => {
    for (const name of ["uploadToStorage", "uploadStreamToStorage", "deleteFromStorage", "getPreSignedProfileImageUrl", "getPreSignedFileUrl", "getBlobContent"]) expect(typeof service[name]).toBe("function");
  });

  it("uses the uploads container (default teacher-uploads), created once per process, and stores the blob name only", async () => {
    await service.putUpload(NAME, Buffer.from("x"), "application/pdf");
    await service.putUpload(NAME, Buffer.from("y"), "application/pdf");
    expect(container.createIfNotExists).toHaveBeenCalledTimes(1);
    expect(container.blockBlob.uploadData).toHaveBeenCalledWith(Buffer.from("x"), { blobHTTPHeaders: { blobContentType: "application/pdf" } });
  });

  it.each(["../x.pdf", "profile_photo", `${T}/x.exe`, "shiksha/a/b/uploads/../../x.pdf", ""])("refuses a blob name it did not generate: %j", async (name) => {
    await expect(service.putUpload(name, Buffer.from("x"), "application/pdf")).rejects.toThrow("Invalid upload blob name");
    await expect(service.getUploadReadUrl(name)).rejects.toThrow("Invalid upload blob name");
    await expect(service.deleteUpload(name)).rejects.toThrow("Invalid upload blob name");
  });

  it("signs a read-only, 600 s, attachment link on the uploads container", async () => {
    const { url, expiresAt } = await service.getUploadReadUrl(NAME, { downloadName: 'my "map".pdf' });
    expect(url).toBe(`https://acct.blob.core.windows.net/teacher-uploads/${NAME}?sas-token`);
    const options = sdk.generateBlobSASQueryParameters.mock.calls[0][0];
    expect(options.containerName).toBe("teacher-uploads");
    expect(options.blobName).toBe(NAME);
    expect(sdk.BlobSASPermissions.parse).toHaveBeenCalledWith("r");
    expect(options.expiresOn - options.startsOn).toBe(600 * 1000);
    expect(options.contentDisposition).toBe('attachment; filename="my _map_.pdf"');
    expect(new Date(expiresAt).getTime()).toBe(options.expiresOn.getTime());
  });

  it("deletes idempotently", async () => {
    await service.deleteUpload(NAME);
    expect(container.blockBlob.deleteIfExists).toHaveBeenCalled();
  });

  it("retries container creation after a failure instead of caching it", async () => {
    container.createIfNotExists.mockRejectedValueOnce(new Error("boom"));
    await expect(service.putUpload(NAME, Buffer.from("x"), "application/pdf")).rejects.toThrow("boom");
    await service.putUpload(NAME, Buffer.from("x"), "application/pdf");
    expect(container.createIfNotExists).toHaveBeenCalledTimes(2);
  });
});
