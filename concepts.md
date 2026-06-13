# Key Concepts

Core concepts behind this project — what each technology is and why it's used. Read this once before diving into setup or agent code.

> See [README.md](./README.md) for project overview and [local-llm-setup.md](./local-llm-setup.md) for step-by-step setup.

---

## What is an open-source AI model?

A pre-trained language model (like a smaller cousin of ChatGPT) whose weights (the trained "brain") are downloadable and runnable on your own hardware. Examples: Llama 3.2, Qwen 2.5, Mistral, Phi-3, Gemma.

Unlike hosted models (OpenAI, Anthropic), these run on your machine — no API key, no usage cost, no data leaving your computer.

---

## What is quantization?

Model weights are normally stored at high precision (16-bit floats). Quantization compresses them to 4-bit or 8-bit, making the model 2–4x smaller and faster, with a small quality tradeoff.

**This is why a 7B parameter model fits in 16GB RAM** — at full precision it would need ~14GB just for weights. Quantized to 4-bit it drops to ~4–5GB, leaving headroom for inference.

Ollama handles quantization automatically — models you download via `ollama pull` come pre-quantized.

---

## What is Ollama?

A free tool that downloads, manages, and runs open-source LLMs locally with a single command. Think of it like `nvm` but for AI models.

What Ollama gives you:
- One-command model download: `ollama pull qwen2.5:7b`
- Local HTTP API at `http://localhost:11434` — same interface as OpenAI's API
- Automatic quantization handling (you don't configure it)
- Model management: list, stop, remove models from disk

Because the API mirrors OpenAI's format, Node.js code you write for local Ollama will work with cloud LLMs later with minimal changes.

---

## What is an AI agent?

Not magic — it's a loop:

```
1. User sends a message
2. LLM decides: answer directly  OR  call a tool (search, query DB, call API)
3. If tool needed → agent code runs the tool → feeds result back to LLM
4. LLM produces final answer
5. Repeat if more tool calls needed
```

**Agent = LLM + your application code + callable tools + a loop.**

You write the tools (normal Node.js functions). The LLM decides when to use them. Frameworks like LangChain.js handle the loop and tool-calling protocol.

**Agents in this project:**
- [Codebase Q&A](./codebase-qna/README.md) — tools: search indexed codebase
- MongoDB Query Runner *(in progress)* — tools: execute read-only MongoDB queries

---

## What is RAG (Retrieval-Augmented Generation)?

LLMs are trained on general data — they don't know your private codebase, your database schema, or your internal docs.

**RAG solves this:**
1. Before asking the LLM a question, search your own data for relevant snippets
2. Paste those snippets into the prompt as context
3. LLM answers using that grounded context instead of guessing

Why not just fine-tune the model on your data instead?
- Fine-tuning is expensive and slow (requires GPU, hours of training)
- RAG is instant — update your index, immediately reflected in answers
- RAG gives you source attribution (you can show which files were retrieved)

**RAG flow:**
```
INDEXING (done once, or when data changes)
  Documents → Chunk → Embed → Store in ChromaDB

QUERYING (per question)
  Question → Embed → Search ChromaDB → Top matching chunks
                                               ↓
                           Chunks + Question → LLM → Answer
```

---

## What is an embedding?

A list of numbers (a vector) that represents the *meaning* of a piece of text. Texts with similar meaning have similar vectors — even if they use different words.

Example:
- "How do I reset a password?" → `[0.12, -0.87, 0.34, ...]`
- "Forgot my password, how to recover?" → `[0.11, -0.85, 0.36, ...]` ← very similar
- "What is the capital of France?" → `[0.91, 0.23, -0.67, ...]` ← very different

This is what makes semantic search work — find results by meaning, not just keyword matching.

In this project, embeddings are generated locally using Ollama's `nomic-embed-text` model.

---

## What is a vector database?

A database that stores embeddings and lets you search by similarity — "find the 5 stored chunks most similar in meaning to this query."

**ChromaDB** is the vector DB used in this project:
- Open source, free
- Runs locally via Docker
- Simple Node.js client (`chromadb` npm package)
- Stores vectors + metadata (file path, chunk index, text preview)

---

## What is LangChain.js?

A library that provides pre-built building blocks for agent code:
- Connect to LLMs (Ollama, OpenAI, etc.)
- Define tools the agent can call
- Manage conversation memory
- Run the decide-and-act loop (the agent loop)

Used in this project for agent mode (planned). The indexing and querying scripts use raw `fetch()` calls to Ollama for simplicity.

> **Note**: Use `langchain` + `@langchain/ollama`. The older `@langchain/community` package is deprecated.

---

## What is Docker (in this context)?

A tool for running software in isolated containers. In this project, it's used specifically to run ChromaDB:

```bash
docker run -d -p 8000:8000 chromadb/chroma
```

This pulls the ChromaDB image and runs it as a background service accessible at `http://localhost:8000`. No installation of ChromaDB itself needed — Docker handles it.

---

## What is a token?

The unit LLMs think in. A token is roughly 0.75 words (or ~4 characters). LLMs process text as a sequence of tokens.

Why it matters:
- Models have a **context window** — a maximum number of tokens they can process at once (e.g., 4096, 8192, 32768 tokens)
- RAG retrieved chunks must fit within this context window alongside the question
- Longer answers cost more inference time

---

## Glossary

| Term | Meaning |
|------|---------|
| **LLM** | Large Language Model — the AI model that generates text (e.g., Llama, Qwen) |
| **Parameters (1B, 7B, etc.)** | Size of the model's "brain" — more = smarter but slower/heavier |
| **Quantization** | Compressing the model to use less memory, with minor quality loss |
| **Ollama** | Tool to run LLMs locally — download, manage, serve via local API |
| **Agent** | LLM + application logic + tools + decision loop |
| **LangChain.js** | Library with pre-built agent/tool/memory components for Node.js |
| **RAG** | Retrieval-Augmented Generation — search your own data, feed results to LLM as context |
| **Embedding** | A numeric vector representing the meaning of text, used for similarity search |
| **Vector Database** | Database optimized for similarity search over embeddings (e.g., ChromaDB) |
| **ChromaDB** | Open-source vector database used in this project |
| **Inference** | Running a model to generate output (vs. training it) |
| **Token** | A chunk of text (~0.75 words) — models process text as tokens |
| **Context window** | Max tokens an LLM can process at once — limits how much context RAG can inject |
| **Temperature** | Creativity setting (0 = deterministic, 1 = random/creative) |
