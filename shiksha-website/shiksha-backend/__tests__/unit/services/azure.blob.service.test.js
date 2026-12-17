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
