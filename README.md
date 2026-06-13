# Local AI Agent

A personal learning project for building and running AI agents locally using open-source LLMs. Focused on practical, customizable agents for real development tasks — all running on local hardware with no cloud API keys required.

---

## Project Goal

Build AI agents that run 100% locally — no cloud API costs, no data leaving the machine. Use Ollama as the local LLM runner, ChromaDB for vector storage, and Node.js for agent logic.

**Two agents in scope:**
1. **Codebase Q&A** — Ask questions about any codebase, get grounded answers using RAG (Retrieval-Augmented Generation)
2. **MongoDB Query Runner** — Describe what data you need, get a safe MongoDB query generated and executed

---

## Project Status & To-Do

### Codebase Q&A Agent (`codebase-qna/`)
- [x] Local LLM setup with Ollama (`qwen2.5:7b` + `nomic-embed-text`)
- [x] File indexing — chunks source files, generates embeddings, stores in ChromaDB (`index.js`)
- [x] Basic retrieval — embeds question, finds relevant chunks, returns Ollama-generated answer (`query.js`)
- [ ] Interactive chat mode — multi-turn conversation with context history retained between messages
- [ ] Agent mode — LLM decides when to search the codebase, can call multiple tools in a loop

### MongoDB Query Runner Agent (`mongodb-qna/`) — not started
- [ ] Setup module structure and MongoDB connection (local instance)
- [ ] Schema/collection discovery — read collections and sample documents for context
- [ ] Index schema into ChromaDB for RAG-assisted query generation
- [ ] Single-query mode — natural language → safe MongoDB query (read-only)
- [ ] Interactive chat mode — multi-turn, remembers previous queries and results
- [ ] Agent mode — LLM chooses when to query, can chain multiple operations

---

## Quick Start

### Prerequisites

**Hardware:**
- **RAM:** 16GB minimum (Ollama + ChromaDB + Node.js use ~6–8GB under load)
- **Storage:** 10GB+ free disk space (models: `qwen2.5:7b` ~4.7GB, `nomic-embed-text` ~274MB)
- **OS:** Windows 10/11 (64-bit)
- **CPU/GPU:** No dedicated GPU required — models run on CPU via Ollama's quantization

**Software:**
- **Node.js 18+** — [nodejs.org](https://nodejs.org/)
- **Docker Desktop** — [docker.com/products/docker-desktop](https://www.docker.com/products/docker-desktop/) (runs ChromaDB as a container)
- **Ollama** — [ollama.com/download/windows](https://ollama.com/download/windows) (local LLM runner)

**What you're installing and why:**

| Tool | What it is | Why |
|------|-----------|-----|
| **Ollama** | CLI + local server that downloads and runs AI models | Serves LLM responses at `http://localhost:11434` — no cloud API needed |
| **qwen2.5:7b** | A 7-billion-parameter LLM, quantized to ~4.7GB | Answers questions, generates text locally |
| **nomic-embed-text** | An embedding model (~274MB) | Converts text into semantic vectors for RAG search |
| **ChromaDB** | Vector database that searches by meaning, not keywords | Stores embeddings from your codebase; retrieves relevant chunks at query time |
| **RAG** | A technique: search your own data first, then give results to the LLM as context | Makes the LLM answer from *your* codebase/data instead of guessing |

> For deeper explanations of each concept, see [concepts.md](./concepts.md).

### Setup

```bash
# 1. Start Ollama (runs automatically after install, or manually)
ollama serve

# 2. Pull required models
ollama pull qwen2.5:7b        # LLM for answering questions
ollama pull nomic-embed-text  # Embedding model for RAG

# 3. Start ChromaDB (vector database)
docker run -d -p 8000:8000 chromadb/chroma

# 4. Install Node.js dependencies
cd d:\project\local-ai-agent
npm install
```

### Verify the setup
```bash
# Check Ollama works
ollama run qwen2.5:7b "What is a vector database? One sentence."

# Check ChromaDB is reachable
curl http://localhost:8000/api/heartbeat
```

> For full setup details — model sizes, performance notes, persistent ChromaDB storage, and troubleshooting — see [local-llm-setup.md](./local-llm-setup.md).

---

## Project Structure

```
local-ai-agent/
├── README.md                       # This file — project overview and to-do list
├── concepts.md                     # Key concepts: LLM, RAG, embeddings, agents, ChromaDB
├── local-llm-setup-guid.md             # Detailed Ollama + ChromaDB setup guide
├── package.json
│
└── codebase-qna/                   # Codebase Q&A agent
    ├── README.md                   # Detailed guide and usage for this agent
    ├── config.js                   # Centralized settings (models, paths, timeouts, chunk sizes)
    ├── index.js                    # Index a project into ChromaDB (run once per project)
    └── query.js                    # Query indexed project with a question
```

---

## Codebase Q&A Agent

### How it works

```
INDEXING (run once per project, or after code changes)
  Source files → Chunk → Embed (Ollama) → Store in ChromaDB

QUERYING (per question)
  Question → Embed → Search ChromaDB → Relevant chunks
                                              ↓
                          Chunks + Question → Ollama LLM → Answer
```

### Usage

**Step 1 — Index a project:**
```bash
node codebase-qna/index.js <PROJECT_PATH>

# Example
node codebase-qna/index.js d:\project\my-app
```

**Step 2 — Ask a question:**
```bash
node codebase-qna/query.js <PROJECT_NAME> "Your question"

# Example
node codebase-qna/query.js my-app "How does authentication work?"
```

For full details, see [codebase-qna/README.md](./codebase-qna/README.md).

---

## Technology Stack

| Layer | Technology | Why |
|-------|-----------|-----|
| **Local LLM** | Ollama + `qwen2.5:7b` | Runs locally, no API key needed |
| **Embeddings** | `nomic-embed-text` via Ollama | Local, private, semantic vectors for RAG |
| **Vector DB** | ChromaDB (Docker) | Open source, simple Node.js API |
| **Runtime** | Node.js 18+ (ESM) | Native fetch, async/await |
| **Agent logic** | LangChain.js (planned for agent mode) | Pre-built orchestration for tool-using agents |

---

## Troubleshooting

### ChromaDB not connecting
```bash
# Start ChromaDB if not running
docker run -d -p 8000:8000 chromadb/chroma

# Verify it's reachable
curl http://localhost:8000/api/heartbeat
```

### Ollama not responding
```bash
ollama serve           # Start the Ollama server
ollama list            # List downloaded models
```

### Model not found
```bash
ollama pull qwen2.5:7b
ollama pull nomic-embed-text
```

### Slow indexing
Increase concurrency in `codebase-qna/config.js`:
```javascript
export const CONCURRENT_FILES = 10;  // default: 5, increase for faster indexing
```
Monitor RAM — each concurrent file adds embedding load. Reduce if system slows.

---

**Last Updated:** 2026-06-13
