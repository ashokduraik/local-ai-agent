# Codebase Q&A Agent

Answers natural language questions about any codebase by searching your source files. Uses **RAG (Retrieval-Augmented Generation)** — retrieves relevant code chunks first, then asks the LLM to answer using only that context.

## Why RAG and not just the LLM directly?

The base model has no knowledge of your private codebase — its structure, APIs, internal logic, or conventions. RAG retrieves actual code excerpts and injects them into the prompt, so the LLM answers from your real implementation instead of guessing.

---

## Quick Start

**Prerequisites:**
- Ollama running: `ollama serve`
- ChromaDB running: `docker run -d -p 8000:8000 chromadb/chroma`
- Models pulled: `ollama pull qwen2.5:7b` and `ollama pull nomic-embed-text`
- Dependencies installed: `npm install` (from project root)

---

### Step 1 — Index your codebase

```bash
node codebase-qna/index.js <YOUR_PROJECT_PATH>
```

**Example:**
```bash
node codebase-qna/index.js d:\project\prepayment-advisor
```

**Expected output:**
```
📁 Indexing: d:\project\prepayment-advisor
   Collection: prepayment-advisor-codebase

✅ ChromaDB connected
🔄 Dropped existing collection (rebuilding with cosine distance)
✅ Collection ready

📄 Found 133 files to index
   Concurrency: 8 files × 4 chunks in parallel

📦 Batch 1/17 — 8 files
  ✅ src/app/services/loan.utils.ts → 4 chunks (2.31s)
  ✅ src/app/pages/emi-calculator/emi-calculator.page.ts → 3 chunks (2.84s)
  ✅ angular.json → 4 chunks (3.10s)
  ...
  💾 Saved 28 chunks in 11.42s | Running total: 28

📦 Batch 2/17 — 8 files
  ...

──────────────────────────────────────────────────
✅ Indexing complete
   Total chunks : 412
   Skipped files: 5
   Total time   : 94.20s
   Collection   : prepayment-advisor-codebase
──────────────────────────────────────────────────
```

> Each file line shows how many chunks it produced and how long embedding took.
> The batch line shows the total chunks saved and a running total across all batches.

---

### Step 2 — Query your codebase

```bash
node codebase-qna/query.js <PROJECT_NAME> "Your question"
```

**Example:**
```bash
node codebase-qna/query.js prepayment-advisor "How is EMI calculated?"
```

**Expected output:**
```
🔍 Collection: prepayment-advisor-codebase

🔍 Running pre-flight checks...

✅ Ollama is running
✅ ChromaDB is running

✅ All checks passed!

✅ Collection "prepayment-advisor-codebase" found

❓ Question: How is EMI calculated?

🔄 Embedding question...
🔍 Searching for relevant code...

📚 Found 5 relevant excerpts:

[1] src/app/pages/emi-calculator/emi-calculator.page.ts (██████░░░░ 62%)
    emi.principalPaid = emi.amount - emi.interestPaid; emi.closingBalance = balanceAmount -= emi.principalPaid...

[2] src/app/services/loan.utils.ts (██████░░░░ 61%)
    emi.interestPaid = (emi.noOfDays ? loan.balanceAmount * emi.noOfDays * interestPerDay : loan.balanceAmount * mInterest)...

[3] src/app/services/loan.utils.ts (██████░░░░ 59%)
    if (emi.emiDay < DateUtils.getDate(t.topupDate)) { t.interest = t.amount * noOfDay * interestPerDay...

[4] src/app/pages/calculation-logic/calculation-logic.page.html (██████░░░░ 58%)
    Opening Balance {{ emi.openingBalance | appCurrency: '' }}...

[5] src/app/pages/timeline/timeline.page.ts (██████░░░░ 58%)
    if (emi.prepaymentTotal > 0) { changes.push(`<span>is paid as prepayment`)}...

🤖 Generating answer from Ollama...

============================================================
📝 ANSWER
============================================================
EMI is calculated using the standard amortization formula.
The interest for each period is computed as:
  interestPaid = balanceAmount × monthlyInterestRate
    (or × noOfDays × dailyRate for day-based periods)
The principal paid is: amount − interestPaid
The closing balance is reduced by the principal paid each month.
============================================================
⏱  Answer generated in 8.43s
```

---

## What gets indexed

### Included file extensions
`.js` `.ts` `.tsx` `.jsx` `.json` `.md` `.html` `.css`

### Skipped directories
`node_modules` `dist` `build` `out` `www` `.git` `.angular`
`test` `tests` `__tests__` `coverage` `e2e` `e2e-tests` `cypress`
`.venv` `__pycache__` `.turbo` `.cache` `.next` `ios` `android`

### Skipped files
`package-lock.json` `yarn.lock` `pnpm-lock.yaml` `.DS_Store`

### Size limit
Files larger than 5MB are skipped.

---

## How the RAG flow works

```
INDEXING (run once per project, re-run when code changes)
──────────────────────────────────────────────────────────
  Source files
      → split into chunks (~1400 chars, on line boundaries)
      → embed each chunk with nomic-embed-text (768-dim vector)
      → store vector + metadata in ChromaDB (cosine distance index)

QUERYING (per question)
──────────────────────────────────────────────────────────
  Question
      → embed with same nomic-embed-text model
      → ChromaDB: find top-5 chunks with smallest cosine distance
      → build prompt: inject chunks as context + the question
      → Ollama LLM (qwen2.5:7b): generate answer from context only
      → print answer + time taken
```

**Why cosine distance?**
Cosine measures the angle between two vectors — 0 means identical meaning, 1 means completely unrelated. This gives clean relevance percentages (e.g. 62% = distance 0.38). The `hnsw:space: cosine` setting is applied at collection creation time; changing it requires a full re-index.

---

## Performance

### Concurrency settings (edit `codebase-qna/config.js`)

```javascript
export const CONCURRENT_FILES = 8;  // Files processed in parallel
export const CHUNK_CONCURRENCY = 4; // Chunks embedded in parallel per file
```

**How to tune:**
- `CONCURRENT_FILES`: increase for faster indexing. Decrease if you hit out-of-memory errors.
- `CHUNK_CONCURRENCY`: 3–5 is optimal. Ollama queues concurrent requests — this overlaps HTTP overhead across chunks.
- RAM ballpark: `CONCURRENT_FILES × CHUNK_CONCURRENCY` embedding requests in flight at once. On 16GB with Ollama already using ~5GB, keep this product under ~40.

### Typical speed (16GB RAM, CPU-only, qwen2.5:7b)

| Operation | Time |
|-----------|------|
| Embed one chunk | ~1–2s |
| Index 100-file project | ~3–5 min |
| Index 500-file project | ~15–25 min |
| Query: embedding + search | ~1–2s |
| Query: LLM answer | ~5–30s |

### Re-indexing

- Re-index after significant code changes (not every file save)
- Re-indexing always drops and rebuilds the collection from scratch — no partial updates yet
- Large repos (500+ files): run at end of day or use the nightly automation below

---

## Keeping the index up to date

### Manual (simplest)

```bash
node codebase-qna/index.js <YOUR_PROJECT_PATH>
```

Run after meaningful code changes. The script always rebuilds from scratch.

### Automated nightly (GitHub Actions)

```yaml
name: Update Codebase Index
on:
  schedule:
    - cron: '0 2 * * *'   # 2 AM daily
  workflow_dispatch:        # allow manual trigger

jobs:
  index:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: '20'
      - run: npm ci
      - run: node codebase-qna/index.js ${{ github.workspace }}
```

> Note: this requires Ollama and ChromaDB accessible from the CI runner, which means a self-hosted runner or a separate service setup.

### Incremental (future enhancement)

Only re-index files changed since last commit — not implemented yet. Tracked in project to-do.

---

## Troubleshooting

### "ChromaDB connection failed"
```bash
docker run -d -p 8000:8000 chromadb/chroma
curl http://localhost:8000/api/heartbeat
```

### "Collection not found"
You're querying before indexing. Run the indexer first:
```bash
node codebase-qna/index.js <YOUR_PROJECT_PATH>
```

### "Ollama not reachable" or "Model not found"
```bash
ollama serve
ollama list
ollama pull qwen2.5:7b
ollama pull nomic-embed-text
```

### Relevance scores all showing 0%
The collection was built with the wrong distance metric. Re-index to fix:
```bash
node codebase-qna/index.js <YOUR_PROJECT_PATH>
```
The indexer always rebuilds with `hnsw:space: cosine`, which keeps scores in the 0–100% range.

### Slow indexing
Increase concurrency in `codebase-qna/config.js`:
```javascript
export const CONCURRENT_FILES = 12;  // was 8
export const CHUNK_CONCURRENCY = 5;  // was 4
```
Monitor RAM — reduce if the system slows or Ollama crashes.

### Empty or irrelevant results
- Rephrase to use actual function/class names from the codebase
- Add more docstrings and comments to source files before re-indexing
- Try more specific questions: "What does the `calculateEmi` function do?"

---

## Practical notes

- **Index `src/` only first** — skip docs, configs, and generated files on first run to get results faster
- **Better comments = better answers** — the LLM uses the text in your files; descriptive code gives better RAG context
- **Ask follow-ups** — "Show me the implementation of that formula" works well after a broad answer
- **PROJECT_NAME must match** — the name used in `index.js` (derived from folder name) must match what you pass to `query.js`

---

## Editor Integration (Cursor / VS Code)

You can plug this local LLM and RAG index directly into your editor.

### Cursor — use Ollama as the chat model

Ollama's API is OpenAI-compatible, so Cursor can talk to it natively:

1. Go to **Cursor Settings → Models → Add Model**
2. Set Base URL: `http://localhost:11434/v1`
3. Set API Key: `ollama` (any non-empty string works)
4. Set Model: `qwen2.5:7b`

Cursor's chat panel will now use your local model instead of the cloud.

> **Note**: Tab completion and Composer are tied to Cursor's own infrastructure — custom models work most reliably in the Chat panel.

### VS Code — Continue extension (recommended)

[Continue](https://marketplace.visualstudio.com/items?itemName=Continue.continue) is the most capable local-AI extension for VS Code. It supports Ollama natively and can use your ChromaDB RAG index as a context source.

**Setup:**
1. Install the **Continue** extension from the VS Code marketplace
2. Open `.continue/config.json` and add:

```json
{
  "models": [
    {
      "title": "Qwen 2.5 (local)",
      "provider": "ollama",
      "model": "qwen2.5:7b",
      "apiBase": "http://localhost:11434"
    }
  ]
}
```

3. Continue will use your local Ollama model for chat and inline code completions.

### Connecting your ChromaDB RAG index to VS Code

To bring your codebase index into the editor, expose `query.js` as a local HTTP API and point Continue at it as a custom context provider:

**Step 1 — wrap query.js in an Express server** (`server.js`):
```javascript
// POST /query  { project: "my-app", question: "How does auth work?" }
// Returns the RAG answer from ChromaDB + Ollama
```

**Step 2 — add a custom context provider in `.continue/config.json`**:
```json
{
  "contextProviders": [
    {
      "name": "http",
      "params": {
        "url": "http://localhost:3001/query",
        "title": "Codebase RAG"
      }
    }
  ]
}
```

This is the natural next step toward the **interactive chat mode** in the project to-do list — a server wrapper around `query.js` that the editor (or any client) can call.

### Options at a glance

| Goal | Tool | Effort |
|------|------|--------|
| Use Ollama as LLM in Cursor chat | Cursor custom model settings | 5 min |
| Use Ollama in VS Code | Continue extension | 15 min |
| Plug ChromaDB RAG index into VS Code | Continue + local Express API | Medium |

---

## Next steps

- See [../README.md](../README.md) for the full project to-do list (interactive chat and agent mode are next)
- See [../AI-Agent-Deployment-Guide.md](../AI-Agent-Deployment-Guide.md) for LangChain.js agent building reference
- Explore LangChain.js docs: https://js.langchain.com/
- Explore Continue extension docs: https://docs.continue.dev/
