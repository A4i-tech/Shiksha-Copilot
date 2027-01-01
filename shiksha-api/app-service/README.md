# Shiksha Copilot API

A FastAPI-based educational chat API for the Shiksha platform.

## Project Structure

```
app-service/
├── app/
│   ├── main.py          # Main FastAPI application
│   ├── config.py        # Configuration settings
│   ├── models/          # Pydantic models
│   │   ├── chat.py      # Chat-related models
│   │   └── question_paper.py  # Question paper models
│   ├── routers/         # API route handlers
│   │   ├── chat.py      # Chat endpoints
│   │   └── question_paper.py  # Question paper generation endpoints
│   ├── services/        # Business logic services
│   │   ├── bing_search.py        # Bing search integration
│   │   ├── general_chat_service.py   # General chat logic
│   │   ├── lesson_chat_service.py    # Lesson-specific chat logic
│   │   ├── question_paper_service.py # Question paper generation service
│   │   ├── rag_adapters.py       # RAG adapter implementations
│   │   └── rag_adapter_cache.py  # LRU cache for RAG adapters
│   └── utils/           # Utility functions
│       ├── blob_store.py    # Blob storage utilities (Azure or S3)
│       ├── logger.py        # Logging utilities
│       └── prompt_template.py   # Prompt template handling
├── prompts/             # Prompt templates
│   ├── chat_prompts.yaml       # Chat prompt configurations
│   ├── question_paper_prompts.yaml  # Question generation prompts
│   ├── blooms_taxonomy.yaml    # Bloom's taxonomy definitions
│   └── english_grammar_topics.yaml  # Grammar topic mappings
├── pyproject.toml       # Poetry configuration and dependencies
├── poetry.lock         # Locked dependency versions
└── README.md           # This file
```

## Setup

### Prerequisites

- Python 3.8+
- Poetry (for dependency management)

### Installation

1. Install Poetry (if not already installed):

```bash
curl -sSL https://install.python-poetry.org | python3 -
```

2. Install dependencies:

```bash
poetry install --extras azure-queue
```

3. Activate the virtual environment:

```bash
poetry shell
```

### Configuration

Create a `.env` file in the project root with the following configuration:

```bash
# Application Configuration
APP_NAME="Shiksha Copilot API"
VERSION="1.0.0"
DEBUG=false
HOST="0.0.0.0"
PORT=8000
LOG_LEVEL="INFO"

# OpenAI Configuration (Required)
OPENAI_API_KEY=your_openai_api_key
# Optional: base URL of an OpenAI-compatible server. Empty means public OpenAI.
OPENAI_BASE_URL=
# Optional: one base URL for each kind. Each falls back to OPENAI_BASE_URL.
CHAT_BASE_URL=
EMBEDDING_BASE_URL=
# Optional: responses or chat_completions. See "Chat API" below.
CHAT_API=

# Azure AI Project Configuration (Required for Chat)
AZURE_PROJECT_ENDPOINT=https://your-project.eastus2.ai.azure.com
AZURE_BING_GROUNDING_CONNECTION_ID=your_bing_connection_id

# Azure Blob Storage Configuration (Required for RAG)
BLOB_STORE_CONNECTION_STRING=your_azure_storage_connection_string
BLOB_STORE_URL=https://yourstorageaccount.blob.core.windows.net/

# Blob backend: azure (default) or s3 (exact lower case)
STORAGE_BACKEND=azure
# Required when STORAGE_BACKEND=s3 (MinIO, CubeFS, RustFS, AWS S3, Ceph)
S3_ENDPOINT_URL=http://localhost:9000
S3_ACCESS_KEY_ID=your_access_key
S3_SECRET_ACCESS_KEY=your_secret_key
S3_REGION=us-east-1

# Qdrant Configuration (Optional - for QdrantRagOpsAdapter)
QDRANT_URL=http://localhost:6333
QDRANT_API_KEY=your_qdrant_api_key

# Presentation job queue (Required with the default QUEUE_PROVIDER)
AZURE_STORAGE_QUEUE_CONNECTION_STRING=your_azure_storage_connection_string
```

**Required Environment Variables:**

- `OPENAI_API_KEY`: API key for public OpenAI. A self-hosted server can accept any value.
- `AZURE_PROJECT_ENDPOINT`: Azure AI Foundry project endpoint URL
- `BLOB_STORE_CONNECTION_STRING`: Azure Storage connection string (for RAG index files)
- `AZURE_STORAGE_QUEUE_CONNECTION_STRING`: Azure Storage connection string (for the job queue). The app does not start without it. Not required if `QUEUE_PROVIDER` is `mongo` or `nats`.
- `STORAGE_BACKEND`: `azure` (default) or `s3`. Any other value stops start-up.
- `S3_ENDPOINT_URL`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`: required when `STORAGE_BACKEND=s3`. An empty value counts as unset. Start-up names every missing setting.
- `S3_REGION`: S3 region. The default is `us-east-1`.

**Blob containers and buckets:** The app does not create them. Ops must create each container (Azure) or bucket (S3) that a RAG `index_path` names. The first path segment of `index_path` is the container or bucket name. The S3 backend uses the same name as the bucket.

**Chat API:**

- `CHAT_API=responses` uses the OpenAI Responses API. This is the default when no base URL is set (public OpenAI).
- `CHAT_API=chat_completions` uses the chat completions API. This is the default when `CHAT_BASE_URL` or `OPENAI_BASE_URL` is set and `CHAT_API` is empty.
- `LLM_CONTEXT_WINDOW` sets the context window of a self-hosted chat model that llama-index does not know. The default is 32768.
- The hosted web search of the general chat exists only on `responses` with public OpenAI. The `chat_completions` backend sends no tools and returns no references.
- app-service supports public OpenAI and OpenAI-compatible servers only. It has no Azure OpenAI provider.

**Optional Environment Variables:**

- `AZURE_BING_GROUNDING_CONNECTION_ID`: Azure AI Foundry Bing connection ID (for web search capabilities)
- `QDRANT_URL`: Qdrant vector database URL (if using QdrantRagOpsAdapter)
- `QDRANT_API_KEY`: Qdrant API key (if authentication required)
- `RAG_ADAPTER_CACHE_SIZE`: Maximum cached RAG adapters. Default is 32. The value must be greater than 0. Each of the three services has its own cache, so the limit applies per service.

### Running the Application

1. Development mode with Poetry:
Run the app from the app-service directory to ensure usage of env files.

```bash
poetry run python app/main.py
```

2. Alternative - activate shell first, then run:

```bash
poetry shell
python app/main.py
```

3. Using uvicorn directly:

```bash
poetry run uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
```

4. Production deployment:

```bash
poetry run uvicorn app.main:app --host 0.0.0.0 --port 8000 --workers 4
```

The API will be available at:

- Main API: http://localhost:8000
- Swagger Documentation: http://localhost:8000/docs
- ReDoc Documentation: http://localhost:8000/redoc

### Presentation worker

The API does not generate presentations. It saves the job in MongoDB and publishes a message to the queue. A separate worker process takes one message at a time and runs the job.
If a worker stops, the queue sends the message to another worker after `PRES_ACK_WAIT_SECONDS`. The job continues from its last saved step.
`NatsBroker` never raises `LockLost`. A lost lock shows up only through the `alive` check and the fence watch.

Set `SHIKSHA_ROLE` to choose what a container runs:

- `api` (default): runs the API.
- `worker` or `presentation-worker` (legacy name): runs the worker.
- `all`: runs the API and the worker in one process. Use it for local work only. Jobs then share the API process.

Start a worker outside a container:

```bash
poetry run python -m app.worker
```

Set `QUEUE_PROVIDER` to choose the queue. Every provider implements the `Broker` protocol in `app/messaging/broker.py`.

| `QUEUE_PROVIDER` | Needs | Notes |
|---|---|---|
| `mongo` | `PRES_MONGODB_URL` | No extra service. Idle workers poll MongoDB every 1 s. |
| `nats` | `PRES_MONGODB_URL`, `NATS_URL`, optional `NATS_CREDS` | Run `poetry install --extras nats`. Needs NATS 2.12 or newer. Push delivery. Integration test needs a live server, so CI skips it. |
| `azure_storage_queue` (default) | `PRES_MONGODB_URL`, `AZURE_STORAGE_QUEUE_CONNECTION_STRING`, extra `azure-queue` | Run `poetry install --extras azure-queue`. Use a storage account. Idle workers poll every 1 s. No dedupe by message id. A cancel reaches a worker at its next job write. |

To add a provider, do these 3 steps:

1. Write one class that implements `Broker`.
2. Add the provider name to the `QUEUE_PROVIDER` `Literal` in `app/config.py`.
3. Add one `case` to `make_broker()` in `app/services/presentation/consumer.py`.

Start NATS locally:

```bash
docker run -d -p 4222:4222 nats:2 -js
```

Delayed retries need NATS server 2.12 or newer. On an older server, the app logs the error and retries every 5 seconds. It runs no jobs.

The NATS user needs these JetStream permissions:

- Publish to `$JS.API.STREAM.INFO.PRES` and `$JS.API.STREAM.MSG.GET.PRES`.
- Publish to `$JS.API.STREAM.MSG.DELETE.PRES` and `$JS.API.CONSUMER.INFO.PRES.*`.
- Publish to `$JS.API.CONSUMER.MSG.NEXT.PRES.*` and `$JS.API.CONSUMER.DURABLE.CREATE.PRES.*`.
- Publish to `pres.jobs` and `pres.jobs.sched`.
- Subscribe to `_INBOX.>` and `$JS.EVENT.ADVISORY.CONSUMER.MAX_DELIVERIES.PRES.*`.
- Subscribe to `pres.cancel` and publish to `pres.cancel`.

To create the stream and consumer yourself, also allow `$JS.API.STREAM.CREATE.PRES` and `$JS.API.STREAM.UPDATE.PRES`.
If the user cannot update the stream, the app logs a warning and keeps the existing stream configuration.
The user must have JetStream rights to create or update the consumer. If it does not, startup fails.
The stream keeps messages for 7 days and stores at most 512 MiB. The NATS server caps file storage at 900 MB.

A progress stream sends a keepalive comment after 15 seconds with no event, so a gateway does not close an idle stream.

Settings:

- `QUEUE_PROVIDER`: `azure_storage_queue`, `mongo` or `nats`. Default `azure_storage_queue`.
- `AZURE_STORAGE_QUEUE_CONNECTION_STRING`: connection string of the storage account. Required for `azure_storage_queue`.
- `NATS_URL`: address of the NATS server. Use a comma-separated list for several servers. Default `nats://localhost:4222`.
- `NATS_CREDS`: path to a NATS credentials file. Default none. Deployed workers set `NATS_CREDS` only when `QUEUE_PROVIDER` is `nats`. The `nkeys` extra is then required.
- `NATS_REPLICAS`: number of stream replicas. Default 1.
- `SHIKSHA_ROLE`: `api`, `worker` or `all`.
- `PRES_ACK_WAIT_SECONDS`: time without a sign of life before the queue sends the job again. Default 60.
- `PRES_MAX_DELIVER`: number of tries before the job fails for good. Default 5.
- `PRES_DRAIN_SECONDS`: time a stopping worker waits for its job to finish. Default 25.
- `PRES_STALL_SECONDS`: time without a job write before the worker stops a silent job. Default 900. A step with no write for 15 minutes is killed, so slow steps need more time.
- `PRES_SSE_POLL_SECONDS`: time between event stream checks. Default 2. Each open event stream queries MongoDB once per interval.
- `PRES_RECONCILE_SECONDS`: time between checks for jobs that need a message or a final error. Default 30.
- `PRES_MAX_FIGURES`: most figures the worker takes from one document. The worker stops reading pages after this number. Default 100.

Set `PRES_MONGODB_URL`, `PRES_STORAGE_FILESYSTEM` and `PRES_STORAGE_OPTIONS` to the same values for the API and the worker. In a deployment, use blob storage. A local disk is not shared between pods.
Give the worker its own memory limit. A worker out-of-memory kill does not stop the API.

## API Endpoints

### Chat Endpoints

#### General Chat API - `POST /chat/`

The general chat endpoint handles educational queries with AI assistance and web search capabilities.

**Request Body:**

```json
{
  "user_id": "string",
  "messages": [
    {
      "role": "user|assistant|system",
      "message": "string"
    }
  ]
}
```

**Response:**

```json
{
  "user_id": "string",
  "response": "string"
}
```

**Features:**

- Processes general educational queries using Azure AI Project agents
- Supports conversational context with message history
- Integrates with Bing Grounding tool for real-time web search capabilities
- Uses Azure AI Foundry project endpoint for enhanced AI capabilities
- Handles user, assistant, and system message roles
- Automatic agent lifecycle management (creation and cleanup)
- Thread-based conversation management
- Comprehensive error handling with detailed error responses

**Error Responses:**

- `400 Bad Request` - Empty messages list or invalid input
- `500 Internal Server Error` - Configuration errors or processing failures

**Example Usage:**

```bash
curl -X POST "http://localhost:8000/chat/" \
  -H "Content-Type: application/json" \
  -d '{
    "user_id": "user123",
    "messages": [
      {
        "role": "user",
        "message": "Explain photosynthesis in simple terms"
      }
    ]
  }'
```

#### Lesson Chat API - `POST /chat/lesson`

Lesson-specific chat endpoint for contextual educational content queries with RAG (Retrieval-Augmented Generation) capabilities.

**Request Body:**

```json
{
  "user_id": "string",
  "chapter_id": "string",
  "index_path": "string",
  "messages": [
    {
      "role": "user|assistant|system",
      "message": "string"
    }
  ]
}
```

**Response:**

```json
{
  "user_id": "string",
  "response": "string"
}
```

**Parameters:**

- `user_id`: Unique identifier for the user
- `chapter_id`: Formatted string containing chapter metadata in the format: `Board=<board>,Medium=<medium>,Grade=<grade>,Subject=<subject>,Number=<number>,Title=<title>`
- `index_path`: Path to the RAG index files in blob storage
- `messages`: Array of conversation messages with role and content

**Features:**

- **RAG-powered responses**: Uses Retrieval-Augmented Generation with lesson-specific content
- **Contextual understanding**: Processes queries with full chapter context and metadata
- **LRU caching**: Implements efficient caching of RAG operations instances (max 32 items)
- **Azure OpenAI integration**: Leverages Azure OpenAI for both completion and embedding models
- **Automatic index management**: Downloads and manages RAG index files from blob storage
- **Conversation history**: Maintains chat history with system prompts and user interactions
- **Resource cleanup**: Automatically cleans up index files when cache items are evicted

**Chapter ID Format:**

The `chapter_id` must follow this specific format:

```
Board=CBSE,Medium=English,Grade=10,Subject=Science,Number=1,Title=Light - Reflection and Refraction
```

**Error Responses:**

- `400 Bad Request` - Invalid chapter_id format or missing required fields
- `500 Internal Server Error` - Configuration errors, index download failures, or processing errors

**Example Usage:**

```bash
curl -X POST "http://localhost:8000/chat/lesson" \
  -H "Content-Type: application/json" \
  -d '{
    "user_id": "student123",
    "chapter_id": "Board=CBSE,Medium=English,Grade=10,Subject=Science,Number=1,Title=Light - Reflection and Refraction",
    "index_path": "indexes/science/grade10/chapter1",
    "messages": [
      {
        "role": "user",
        "message": "What is the difference between reflection and refraction?"
      }
    ]
  }'
```

**Technical Implementation:**

- Uses `InMemRagOps` for RAG operations with local persistence
- Implements LRU cache for RAG instances to optimize performance
- Downloads index files from Azure Blob Storage when needed
- Extracts chapter metadata to customize system prompts
- Supports conversational context with message history

### Question Paper Generation Endpoints

The API provides comprehensive question paper generation capabilities with AI-powered content creation, multiple question types, and curriculum alignment.

#### Generate Question Paper by Parts - `POST /question-paper/by-parts`

Generate a complete question paper with multiple question types and structured sections.

**Request Body:**

```json
{
  "user_id": "string",
  "board": "string",
  "medium": "string",
  "grade": 10,
  "subject": "string",
  "chapters": [
    {
      "title": "string",
      "index_path": "string",
      "learning_outcomes": ["string"],
      "subtopics": [
        {
          "title": "string",
          "learning_outcomes": ["string"]
        }
      ]
    }
  ],
  "total_marks": 100,
  "template": [
    {
      "type": "MCQ",
      "number_of_questions": 10,
      "marks_per_question": 1,
      "question_distribution": [
        {
          "unit_name": "string",
          "objective": "string"
        }
      ]
    }
  ],
  "existing_questions": []
}
```

**Response:**

```json
{
  "metadata": {
    "user_id": "string",
    "subject": "string",
    "grade": "string",
    "unit_names": ["string"],
    "school_name": "string",
    "examination_name": "string"
  },
  "questions": [
    {
      "type": "MCQ",
      "number_of_questions": 10,
      "marks_per_question": 1,
      "questions": [
        {
          "question": "string",
          "options": ["option1", "option2", "option3", "option4"],
          "answer": "correct_option"
        }
      ]
    }
  ]
}
```

**Supported Question Types:**

- **MCQ**: Multiple Choice Questions with 4 options
- **FILL_BLANKS**: Fill in the blanks questions
- **ANSWER_VERY_SHORT**: Single word/phrase answers
- **ANSWER_SHORT**: Short answer questions (2-3 sentences)
- **ANSWER_MEDIUM**: General answer questions
- **ANSWER_LONG**: Long answer questions (4-5 sentences)
- **MATCHING**: Matching type questions

**Features:**

- AI-powered question generation using Azure OpenAI
- RAG integration for content-specific questions
- Learning outcome alignment
- Multiple question type support
- Bloom's taxonomy integration
- Curriculum-specific content generation

#### Generate Static Templates - `POST /question-paper/template`

Generate predefined question paper templates for quick prototyping and standard formats.

**Request Body:**

```json
{
  "user_id": "string",
  "board": "string",
  "medium": "string",
  "grade": 10,
  "subject": "string",
  "total_marks": 100
}
```

**Response:**

```json
[
  {
    "type": "MCQ",
    "number_of_questions": 5,
    "marks_per_question": 1,
    "description": "These questions provide exactly four options...",
    "question_distribution": null
  }
]
```

**Features:**

- Fast template generation (no AI processing)
- Standard educational format compliance
- Pre-validated template structures
- Suitable for high-frequency requests

### System Endpoints

- `GET /` - Root endpoint
- `GET /health` - Health check

## Azure AI Project Client Integration

The application leverages Azure AI Foundry's project client for advanced AI capabilities and agent-based conversations.

### Azure AI Agents Architecture

The general chat service uses Azure AI Project client with the following features:

- **Agent-based Conversations**: Creates dedicated AI agents with custom instructions and capabilities
- **Thread Management**: Manages conversation threads for context continuity
- **Bing Grounding Tool**: Integrates web search capabilities through Azure connections
- **Automatic Lifecycle Management**: Handles agent creation, thread management, and cleanup

### Key Components

#### AIProjectClient Configuration

```python
project_client = AIProjectClient(
    endpoint=settings.azure_project_endpoint,
    credential=DefaultAzureCredential()
)
```

#### Agent Creation

```python
agent = await project_client.agents.create_agent(
    model=settings.azure_openai_deployment_name,
    name="shiksha-copilot-agent",
    instructions=assistant_system_prompt,
    tools=bing_tools,  # Optional Bing Grounding tools
)
```

#### Thread-based Communication

```python
# Create conversation thread
thread = await project_client.agents.create_thread()

# Add message to thread
message = await project_client.agents.messages.create(
    thread_id=thread.id,
    role=MessageRole.USER,
    content=message_content,
)

# Run agent and get response
run = await project_client.agents.runs.create_and_process(
    thread_id=thread.id,
    agent_id=agent.id,
)
```

### Benefits

- **Enhanced AI Capabilities**: Access to latest Azure AI Foundry features
- **Built-in Tool Integration**: Seamless integration with Bing search and other tools
- **Scalable Architecture**: Production-ready agent management
- **Automatic Resource Management**: Handles threading and cleanup automatically

## RAG (Retrieval-Augmented Generation) Architecture

The application implements a sophisticated RAG architecture for context-aware educational content generation.

### RAG Adapters

The system uses an extensible adapter pattern for different RAG backends:

#### BaseRagAdapter (Abstract Base Class)

```python
class BaseRagAdapter(ABC):
    """Abstract base class for RAG adapters."""

    def __init__(self, completion_llm, embedding_llm, metadata_filter=None):
        # Initialize with Azure OpenAI models

    @abstractmethod
    async def initialize(self) -> Union[InMemRagOps, QdrantRagOps]:
        # Initialize RAG operations instance

    @abstractmethod
    async def initiate_index(self) -> None:
        # Download and prepare index files

    async def chat_with_index(self, curr_message: str, chat_history: List[ChatMessage]) -> AgentChatResponse:
        # Chat with RAG index using context
```

#### Available Adapters

1. **InMemRagOpsAdapter**

   - Uses local in-memory vector storage
   - Downloads index files from Azure Blob Storage
   - Suitable for development and testing
   - Automatic cleanup of temporary files

2. **QdrantRagOpsAdapter**
   - Uses Qdrant vector database
   - Supports distributed and scalable deployments
   - Production-ready with persistence
   - Configurable with connection parameters

### RAG Adapter Cache

Implements an LRU (Least Recently Used) cache for RAG adapter instances:

```python
class RagAdapterCache:
    """LRU cache for RAG adapter instances with automatic cleanup."""

    def __init__(self, builder, size: int = settings.rag_adapter_cache_size):

    def lease(self, index_path, completion_llm, embedding_llm):
        # Async context manager. Holds the adapter until the block exits.

    async def cleanup(self) -> None:
        # Clean up all cached adapters
```

**Features:**

- **Automatic Eviction**: Removes least recently used adapters when cache is full
- **Resource Cleanup**: Automatically cleans up adapter resources on eviction
- **Thread Safety**: Safe for concurrent access
- **Lease Counting**: An evicted adapter closes after its last lease ends

### RAG Integration Flow

1. **Request Processing**: User sends lesson chat request with chapter information
2. **Cache Lookup**: System checks if RAG adapter exists in cache for the chapter
3. **Adapter Creation**: If not cached, creates new adapter with chapter-specific configuration
4. **Index Download**: Downloads index files from Azure Blob Storage if needed
5. **RAG Operations**: Initializes RAG operations with downloaded index
6. **Context Retrieval**: Retrieves relevant context based on user query
7. **Response Generation**: Generates contextual response using Azure OpenAI
8. **Cache Management**: Stores adapter in cache for future requests

### Blob Storage Integration

The system integrates with Azure Blob Storage for index file management:

```python
class BlobStore:
    """Azure Blob Storage utilities for downloading index files."""

    async def download_blob_to_local_directory(self, blob_path: str, local_dir: str) -> str:
        # Download blob contents to local directory

    async def list_blobs_in_directory(self, directory_path: str) -> List[str]:
        # List all blobs in a directory
```

**Features:**

- Automatic directory creation for downloaded files
- Support for nested directory structures
- Efficient streaming downloads for large index files
- Error handling for network issues and missing files

## API Documentation

Once running, visit:

- Swagger UI: http://localhost:8000/docs
- ReDoc: http://localhost:8000/redoc

## Error Handling

The API implements comprehensive error handling with structured error responses:

### Error Response Format

```json
{
  "error": "string",
  "error_code": "string",
  "details": {}
}
```

### Common Error Codes

- **400 Bad Request**: Invalid input parameters, missing fields, or malformed requests
- **404 Not Found**: Requested resource not found
- **500 Internal Server Error**: Server processing errors, configuration issues, or external service failures

### Error Categories

1. **Configuration Errors**: Missing environment variables, invalid Azure OpenAI configuration
2. **Validation Errors**: Invalid request format, empty message lists, malformed chapter IDs
3. **RAG Errors**: Index download failures, vector database connection issues
4. **AI Generation Errors**: Azure OpenAI API failures, quota exceeded, model unavailable

## Development Guidelines

### Code Structure

- **Models**: Pydantic models for request/response validation
- **Routers**: FastAPI route handlers with comprehensive documentation
- **Services**: Business logic separated from API layer
- **Adapters**: Extensible pattern for different RAG backends
- **Utils**: Reusable utility functions and helpers

### Adding New Question Types

1. Define the question type in `QuestionType` enum in `app/models/question_paper.py`
2. Create corresponding Pydantic model for the question format
3. Update prompt templates in `prompts/question_paper_prompts.yaml`
4. Add generation logic in `QuestionPaperService`

### Adding New RAG Adapters

1. Inherit from `BaseRagAdapter` in `app/services/rag_adapters.py`
2. Implement required abstract methods (`initialize`, `initiate_index`, `cleanup`)
3. Add adapter to cache factory in `RagAdapterCache`
4. Update configuration as needed

### Testing

Run tests using pytest:

```bash
# Run all tests
poetry run pytest

# Run with coverage
poetry run pytest --cov=app

# Run specific test file
poetry run pytest tests/test_question_paper.py

# Run with verbose output
poetry run pytest -v
```

## Docker Deployment

### Building the Docker Image

```bash
# Build the image from the repository root
docker build -f shiksha-api/app-service/Dockerfile -t shiksha-copilot-api .

# Run the container
docker run -p 8000:8000 --env-file .env shiksha-copilot-api
```

### Docker Compose

```yaml
version: "3.8"
services:
  api:
    build:
      context: ../..
      dockerfile: shiksha-api/app-service/Dockerfile
    ports:
      - "8000:8000"
    environment:
      - AZURE_OPENAI_API_KEY=${AZURE_OPENAI_API_KEY}
      - AZURE_OPENAI_ENDPOINT=${AZURE_OPENAI_ENDPOINT}
      - BLOB_STORE_CONNECTION_STRING=${BLOB_STORE_CONNECTION_STRING}
    depends_on:
      - qdrant

  qdrant:
    image: qdrant/qdrant
    ports:
      - "6333:6333"
    volumes:
      - qdrant_data:/qdrant/storage

volumes:
  qdrant_data:
```

## Performance Considerations

### RAG Adapter Caching

- Default cache size: 32 adapters
- LRU eviction policy automatically cleans up unused adapters
- Each adapter maintains its own index files and vector storage
- Monitor memory usage in production environments

### Azure OpenAI Rate Limits

- Implement exponential backoff for rate limit handling
- Consider using multiple deployments for load balancing
- Monitor token usage and costs

### Blob Storage Optimization

- Index files are cached locally after first download
- Implement cleanup policies for temporary files
- Consider using CDN for frequently accessed indexes

## Security Considerations

### API Security

- Implement proper authentication and authorization
- Use HTTPS in production
- Validate all input parameters
- Sanitize user-generated content

### Environment Variables

- Never commit `.env` files to version control
- Use Azure Key Vault or similar services for production secrets
- Rotate API keys regularly
- Monitor for unauthorized access

## Monitoring and Logging

### Application Logging

The application uses structured logging with configurable levels:

```python
import logging
logger = logging.getLogger(__name__)

# Log levels: DEBUG, INFO, WARNING, ERROR, CRITICAL
logger.info("Processing request", extra={"user_id": user_id})
logger.error("Failed to generate questions", exc_info=True)
```

### Key Metrics to Monitor

- **Request Latency**: API response times
- **Error Rates**: 4xx and 5xx error percentages
- **Azure OpenAI Usage**: Token consumption and costs
- **Memory Usage**: RAG adapter cache memory footprint
- **Storage Usage**: Blob storage download volumes

## Troubleshooting

### Common Issues

1. **"Configuration error" responses**

   - Check environment variables are set correctly
   - Verify Azure OpenAI endpoint and API key
   - Ensure deployment names match actual deployments

2. **RAG index download failures**

   - Verify blob storage connection string
   - Check blob path exists in storage account
   - Ensure proper permissions for blob access

3. **Question generation timeouts**

   - Check Azure OpenAI quota and rate limits
   - Verify model deployment is active
   - Monitor token usage patterns

4. **Memory issues with RAG cache**
   - Reduce RAG_ADAPTER_CACHE_SIZE
   - Monitor adapter cleanup in logs
   - Consider using QdrantRagOpsAdapter for production

### Debug Mode

Enable debug mode for detailed logging:

```bash
DEBUG=true poetry run uvicorn app.main:app --reload
```

## Recent Changes and Improvements

### Version 1.1.0 - Azure AI Project Client Integration

**Major Updates:**

- **Migrated from AutoGen to Azure AI Project Client**: Complete rewrite of the general chat service to use Azure AI Foundry's agent-based architecture
- **Enhanced Tool Integration**: Seamless integration with Bing Grounding tool for improved web search capabilities
- **Agent-based Conversations**: Implemented dedicated AI agents with custom instructions and automated lifecycle management
- **Thread Management**: Added conversation thread management for better context continuity

**New Features:**

- **Azure AI Project Client**: Leverages latest Azure AI Foundry capabilities
- **Bing Grounding Tool**: Optional web search integration through Azure connections
- **Automatic Resource Management**: Handles agent creation, thread cleanup, and connection management
- **Enhanced Error Handling**: Improved error handling and fallback mechanisms

**Configuration Changes:**

- **New Environment Variables**:
  - `AZURE_PROJECT_ENDPOINT`: Required for Azure AI Project client
  - `AZURE_BING_GROUNDING_CONNECTION_ID`: Optional for Bing search capabilities

**Benefits:**

- **Improved Performance**: Better response times and reliability
- **Enhanced Capabilities**: Access to latest Azure AI features and tools
- **Scalable Architecture**: Production-ready agent management
- **Better Integration**: Seamless Azure service integration

**Migration Notes:**

- Existing Azure OpenAI configuration remains unchanged
- RAG functionality and question paper generation unaffected
- Backward compatible API endpoints
- No changes required for existing clients

### Dependencies Updated

- **Added**: `azure-ai-projects` - Azure AI Project client library
- **Added**: `azure-ai-agents` - Azure AI agents models and tools
- **Maintained**: All existing dependencies for RAG and other features
