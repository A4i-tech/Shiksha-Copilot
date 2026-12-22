require("dotenv").config();

const providers = { azure: "./azure.blob.service", s3: "./s3.blob.service" };
const backend = process.env.STORAGE_BACKEND || "azure";

if (!Object.hasOwn(providers, backend)) {
    throw new Error(`STORAGE_BACKEND=${backend} is not supported. Allowed values: ${Object.keys(providers).join(", ")}. Set STORAGE_BACKEND to one of them, or unset it to use azure.`);
}

module.exports = require(providers[backend]);
