# Local LLM Setup Guide

Step-by-step guide to setting up Ollama, pulling models, running ChromaDB, and calling the LLM from Node.js. Covers everything needed to get a working local AI environment before building agents.

> See [README.md](./README.md) for project overview and [concepts.md](./concepts.md) for explanations of what these tools are.

---

## What you'll have at the end

- Ollama running locally, serving LLM requests at `http://localhost:11434`
- `qwen2.5:7b` model downloaded and working (LLM for answering)
- `nomic-embed-text` model downloaded and working (embeddings for RAG)
- ChromaDB running in Docker at `http://localhost:8000`
- Node.js able to call both via `fetch()`

---

## Step 1 — Install Ollama

1. Go to [ollama.com/download/windows](https://ollama.com/download/windows) and download the Windows installer
2. Run the installer (Next → Next → Finish)
3. Verify installation:

```bash
ollama --version
```

Ollama installs as a Windows service and starts automatically. You can also start it manually:

```bash
ollama serve
```

The local API is now accessible at `http://localhost:11434`.

---

## Step 2 — Pull models

### LLM (for answering questions)

Start with the smallest to verify things work, then try larger if RAM allows:

```bash
# Smallest — fast, good for testing (~2GB download)
ollama pull llama3.2:1b

# Better reasoning, still light (~2GB)
ollama pull llama3.2:3b

# Best quality for 16GB RAM — used in this project (~4.7GB)
ollama pull qwen2.5:7b
```

### Embedding model (for RAG)

```bash
# Required for codebase indexing and querying (~274MB)
ollama pull nomic-embed-text
```

### Verify models are downloaded

```bash
ollama list
```

Expected output:
```
NAME                    ID              SIZE    MODIFIED
qwen2.5:7b              ...             4.7 GB  ...
nomic-embed-text        ...             274 MB  ...
```

---

## Step 3 — Test Ollama

### Interactive chat (quickest test)

```bash
ollama run qwen2.5:7b
```

Type any message and press Enter. You're chatting with a local AI — no internet, no API key.

Type `/bye` to exit.

### Useful Ollama CLI commands

```bash
# Stop a running model (frees RAM)
ollama stop qwen2.5:7b

# Remove a model from disk
ollama rm llama3.2:1b

# Run with custom parameters
ollama run qwen2.5:7b --param num_ctx 8192      # larger context window
ollama run qwen2.5:7b --param temperature 0.2   # more deterministic responses
```

---

## Step 4 — Call Ollama from Node.js

Ollama exposes an HTTP API. No SDK needed — plain `fetch()` works.

### Chat (LLM response)

```javascript
// Save as test-ollama.js, run with: node test-ollama.js
const res = await fetch('http://localhost:11434/api/chat', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    model: 'qwen2.5:7b',
    messages: [{ role: 'user', content: 'What is a vector database? One sentence.' }],
    stream: false
  })
});
const data = await res.json();
console.log(data.message.content);
```

### Embeddings (for RAG)

```javascript
const res = await fetch('http://localhost:11434/api/embeddings', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    model: 'nomic-embed-text',
    prompt: 'Text to convert into a semantic vector'
  })
});
const { embedding } = await res.json();
console.log(`Vector length: ${embedding.length}`);  // 768 for nomic-embed-text
```

**Checkpoint:** If both scripts print output, Ollama is fully working.

---

## Step 5 — Run ChromaDB

ChromaDB runs as a Docker container. Make sure Docker Desktop is running first.

```bash
docker run -d -p 8000:8000 chromadb/chroma
```

Flags:
- `-d` — run in background (detached)
- `-p 8000:8000` — expose port 8000 on your machine

Verify it's running:

```bash
curl http://localhost:8000/api/heartbeat
# Expected: {"nanosecond heartbeat": ...}
```

### Persistent storage (optional)

By default, ChromaDB data is lost when the container is removed. To persist:

```bash
docker run -d -p 8000:8000 -v "$PWD/chroma-data:/chroma/chroma" chromadb/chroma
```

This saves data to a `chroma-data/` folder (already in `.gitignore`).

### Useful Docker commands

```bash
# List running containers
docker ps

# Stop ChromaDB
docker stop <container-id>

# Start it again
docker start <container-id>

# View logs
docker logs <container-id>
```

---

## Step 6 — Install Node.js dependencies

```bash
cd d:\project\local-ai-agent
npm install
```

Installed packages:
| Package | Purpose |
|---------|---------|
| `chromadb` | ChromaDB Node.js client |
| `@langchain/ollama` | LangChain Ollama integration (for agent mode) |
| `langchain` | Agent orchestration, tools, memory |
| `zod` | Schema validation (used by LangChain tools) |

---

## Performance notes

### RAM usage under load

| Component | RAM usage |
|-----------|-----------|
| Ollama + qwen2.5:7b | ~5–6 GB |
| ChromaDB (Docker) | ~200–500 MB |
| Node.js process | ~100–300 MB |
| **Total** | **~6–7 GB** |

On 16GB this leaves ~9GB free for the OS and other processes. Do not run heavy background apps (browsers with many tabs, other dev servers) during indexing.

### Query speed (typical on 16GB, CPU-only)

| Operation | Time |
|-----------|------|
| Embed a question | ~500ms |
| ChromaDB similarity search | ~50ms |
| LLM answer generation | ~5–30s (depends on answer length) |
| **Total per query** | **~6–31s** |

### Model comparison

| Model | Size | Speed | Quality |
|-------|------|-------|---------|
| `qwen2.5:1b` | ~1GB | Fastest | Lower — good for demos |
| `qwen2.5:3b` | ~2GB | Fast | Acceptable for testing |
| `qwen2.5:7b` | ~4.7GB | Moderate | Good — used in this project |
| `qwen2.5:14b` | ~9GB | Slow | Better, needs 16GB+ free |

---

## Troubleshooting

### Ollama not responding

```bash
# Check if it's running
ollama list

# Restart if needed
ollama serve
```

### Model not found

```bash
ollama pull qwen2.5:7b
ollama pull nomic-embed-text
```

### ChromaDB connection refused

```bash
# Check if container is running
docker ps

# Start if stopped
docker start <container-id>

# Or spin up a fresh one
docker run -d -p 8000:8000 chromadb/chroma
```

### Out of memory during inference

- Close other applications to free RAM
- Use a smaller model: `ollama pull qwen2.5:3b`
- In `codebase-qna/config.js`, reduce `CONCURRENT_FILES` from 5 to 2–3

### Slow embeddings during indexing

- Normal on CPU-only machines — each file takes 1–3 seconds to embed
- Increase `CONCURRENT_FILES` in `codebase-qna/config.js` cautiously (more RAM pressure)
- Or reduce `CHUNK_SIZE` to create shorter, faster-to-embed chunks

---

## Next steps

Once setup is complete:
- Index a codebase: see [codebase-qna/README.md](./codebase-qna/README.md)
- Build an agent with LangChain.js: see [AI-Agent-Deployment-Guide.md](./AI-Agent-Deployment-Guide.md)
