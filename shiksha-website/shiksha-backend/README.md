# Shiksha Co-Pilot Backend

_The Node.js (Express + MongoDB) backend for the **Shiksha Co-Pilot** — a generative AI assistant that helps teachers with lesson planning, classroom activities, and transforming classroom experiences._

---

## Overview

This backend powers the [Shiksha Co-Pilot Angular Frontend] and acts as the bridge to the **Co-Pilot LLM APIs** developed by Microsoft Research India.

It handles:

- API endpoints consumed by the frontend  
- User authentication and authorization  
- Data aggregation and processing  
- Communication with Co-Pilot LLM APIs  
- MongoDB-based data storage and retrieval  

---

## Project Structure

```
shiksha-backend/
├── aggregation/           # Logic to aggregate and process data
├── config/                # App and MongoDB configuration 
├── controllers/           # Route controllers (handle business logic)
├── dao/                   # Data Access Objects (MongoDB queries, abstractions)
├── helper/                # Utility functions and helper logic
├── managers/              # Business logic layer (orchestrates services and DAOs)
├── middlewares/           # Express middlewares (auth, logging, error handling)
├── migrations/            # MongoDB migration scripts
├── models/                # Mongoose models and schemas
├── public/                # Public static files
├── routes/                # API route definitions and route handlers
├── services/              # Integration with external services
├── uploads/               # File upload directory
├── validations/           # Payload validators
├── .env.example           # Example environment variable configuration
├── .gitignore             # Files and directories to ignore in Git
├── README.md              # Project documentation
├── app.js                 # Express app initialization
├── package-lock.json      # Auto-generated dependency lock file
├── package.json           # Project metadata, scripts, dependencies
```
---

## Prerequisites

Ensure the following are installed on your system:

- [Node.js](https://nodejs.org/) (v18 or higher)
- [npm](https://www.npmjs.com/)
- [MongoDB](https://www.mongodb.com/) (local or cloud instance)

---

## Installation

Clone the repository and install dependencies:

```bash
cd shiksha-backend
npm install
```

---

### Environment Setup

Create a `.env` file in the root directory and populate it with the variables from .env.example, replacing the values with your own.

---

### Blob Storage

The backend stores uploaded files (profile images, training documents, Excel exports) in blob storage.
Set `STORAGE_BACKEND` to choose the store:

| Value | Store |
| --- | --- |
| `azure` (default when unset) | Azure Blob Storage |
| `s3` | Any S3-compatible store: MinIO, CubeFS ObjectNode, RustFS, AWS S3, Ceph RGW |

Any other value stops the start-up. The error message names the bad value and the allowed values.

**Azure settings:** `AZURE_STORAGE_CONTAINER_NAME` is required. Set `AZURE_STORAGE_CONNECTION_STRING` for local development.
Without it, the backend uses `AZURE_STORAGE_ACCOUNT_NAME` and the Azure login (managed identity).

**S3 settings:** `S3_ENDPOINT_URL`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, and `S3_BUCKET_NAME` are required.
An empty value counts as unset. The start-up error names every missing setting.
`S3_REGION` defaults to `us-east-1`.
`S3_PUBLIC_ENDPOINT_URL` is the host in the links that browsers open. It defaults to `S3_ENDPOINT_URL`.
Set it when the backend reaches the store on an internal host that browsers cannot reach.

**What ops must create:** The backend never creates a bucket.

- `s3`: create one bucket. Use the name in `S3_BUCKET_NAME`.
- `azure`: the backend creates the container named in `AZURE_STORAGE_CONTAINER_NAME` on the first upload.

**Bucket CORS:** The backend returns links that expire after 7 days. Browsers open these links to show and download files.
Add a CORS rule to the bucket that allows `GET` and `HEAD` from the origin of the frontend.

**Tests:** `npm run test:contract` runs the same checks against Azure (Azurite) and an S3 server.
It needs the container or bucket `storage-test` and these settings:
`STORAGE_TEST_AZURE_CONNECTION_STRING`, `STORAGE_TEST_S3_ENDPOINT_URL`, `STORAGE_TEST_S3_ACCESS_KEY_ID`, and `STORAGE_TEST_S3_SECRET_ACCESS_KEY`.
A backend with unset settings is skipped. When `CI` is set, it fails.

---

### Running the Server

To start the development server with **auto-reloading**, use:

```bash
nodemon app.js
```

> **This uses [nodemon](https://www.npmjs.com/package/nodemon) for hot-reloading.**  
> If you don't have it installed globally, run:

```bash
npm install -g nodemon
```

By default, the server runs at:  
[http://localhost:8000]


## API Endpoints

The backend exposes several endpoints for interacting with the Shiksha Co-Pilot assistant. Below is an example of one such endpoint.

### POST `/api/chat/message`

Sends a user message to the Co-Pilot AI assistant and returns a generated response.

---

### **Example Usage**

**Request:**

```bash
curl -X POST http://localhost:8000/api/chat/message \
  -H "Content-Type: application/json" \
  -H "authorization: Bearer <your_jwt_token>" \
  -d '{"message": "Give me 5 mcqs on solar system"}'
```

**Request Body:**

```json
{
  "message": "Give me 5 mcqs on solar system"
}
```

**Response:**

```json
{
  "message": "Response from copilot",
  "data": "Here are five multiple-choice questions (MCQs) on the solar system suitable for middle school students:..."
}
```
