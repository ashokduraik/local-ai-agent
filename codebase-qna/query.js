/**
 * WORKFLOW — Codebase Q&A Query
 * ─────────────────────────────────────────────────────────────────────────────
 * What this does:
 *   Answers a natural language question about a codebase that was previously
 *   indexed by index.js. Uses RAG (Retrieval-Augmented Generation).
 *
 * How it works (step by step):
 *   1. Embed the user's question using the same model used during indexing
 *      (same model → vectors live in the same semantic space → valid comparison)
 *   2. Search ChromaDB for the top-K chunks whose vectors are closest to the
 *      question vector (cosine distance — lower = more similar meaning)
 *   3. Build a prompt: paste retrieved code chunks as context + the question
 *   4. Send to Ollama LLM → get an answer grounded in the actual codebase
 *
 * Why RAG and not just asking the LLM directly?
 *   The LLM was trained on general public data — it has no knowledge of your
 *   private codebase, internal APIs, or business logic. By retrieving and
 *   injecting relevant code chunks into the prompt, the LLM can answer
 *   specifically about your code rather than hallucinating or guessing.
 *
 * Run:
 *   node codebase-qna/query.js <PROJECT_NAME> "Your question"
 *
 * Requires:
 *   - Ollama running            → ollama serve
 *   - ChromaDB running          → docker run -d -p 8000:8000 chromadb/chroma
 *   - Codebase already indexed  → node codebase-qna/index.js <PATH>
 * ─────────────────────────────────────────────────────────────────────────────
 */

import path from 'path';
import { fileURLToPath } from 'url';
import { ChromaClient } from 'chromadb';
import {
  CHROMA_HOST,
  CHROMA_PORT,
  OLLAMA_URL,
  EMBEDDING_MODEL,
  CHAT_MODEL,
  EMBEDDING_TIMEOUT,
  CHAT_TIMEOUT,
  TOP_K_RESULTS,
  CONTEXT_CHUNKS,
  SHOW_CHUNK_PREVIEW_LENGTH
} from './config.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Project name → ChromaDB collection name (must match what index.js used)
const projectName = process.argv[2] || 'codebase';
const COLLECTION_NAME = `${projectName}-codebase`;

// ─── Pre-flight checks ────────────────────────────────────────────────────────
// Verify both services are reachable before doing any real work

async function checkOllamaConnection() {
  try {
    const res = await fetch(`${OLLAMA_URL}/api/tags`, {
      signal: AbortSignal.timeout(5000)
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    console.log('✅ Ollama is running');
    return true;
  } catch (err) {
    console.error(`❌ Ollama not reachable: ${err.message}`);
    console.error(`   Run: ollama serve`);
    return false;
  }
}

async function checkChromaConnection(client) {
  try {
    await client.heartbeat();
    console.log('✅ ChromaDB is running');
    return true;
  } catch (err) {
    console.error(`❌ ChromaDB not reachable: ${err.message}`);
    console.error(`   Run: docker run -d -p ${CHROMA_PORT}:${CHROMA_PORT} chromadb/chroma`);
    return false;
  }
}

// ─── Embedding ────────────────────────────────────────────────────────────────
// Converts the user's question into a vector using the same model used during
// indexing. Critical: must use the same model or vectors won't be comparable.

async function getEmbedding(text, retries = 3) {
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const res = await fetch(`${OLLAMA_URL}/api/embeddings`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: EMBEDDING_MODEL, prompt: text }),
        signal: AbortSignal.timeout(EMBEDDING_TIMEOUT)
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}: ${res.statusText}`);
      const body = await res.json();
      return body.embedding;
    } catch (err) {
      if (attempt < retries) {
        console.warn(`⚠  Embedding attempt ${attempt}/${retries} failed, retrying...`);
        await new Promise(r => setTimeout(r, 2000));
      } else {
        throw new Error(`Embedding failed after ${retries} retries: ${err.message}`);
      }
    }
  }
}

// ─── ChromaDB search ──────────────────────────────────────────────────────────
// Finds the TOP_K_RESULTS chunks whose embeddings are most similar to the
// question embedding. Returns them ranked by cosine distance (0 = best match).

async function searchCollection(collection, queryEmbedding, numResults = TOP_K_RESULTS) {
  try {
    return await collection.query({
      queryEmbeddings: [queryEmbedding],
      nResults: numResults,
      include: ['documents', 'metadatas', 'distances']
    });
  } catch (err) {
    // Embedding dimension mismatch: collection was indexed with a different model
    if (err.message?.includes('expecting embedding with dimension')) {
      console.error(`\n❌ Embedding dimension mismatch!`);
      console.error(`   The collection was indexed with a different model than EMBEDDING_MODEL in config.js.`);
      console.error(`   Fix: re-index with the correct model:`);
      console.error(`     node codebase-qna/index.js <YOUR_PROJECT_PATH>\n`);
      process.exit(1);
    }
    throw err;
  }
}

// ─── LLM answer generation ────────────────────────────────────────────────────
// Builds a RAG prompt: injects retrieved code chunks as context and asks
// the LLM to answer the question based only on those chunks.
// Grounding the LLM in retrieved context reduces hallucination.

async function askOllama(question, contextChunks, model = CHAT_MODEL) {
  const prompt = `You are a code assistant. Use ONLY the repository excerpts below to answer the question.
Be concise and accurate. Do not invent details not present in the context.
If the context does not contain enough information, say so clearly.

REPOSITORY CONTEXT:
${contextChunks.map((chunk, i) => `[Source ${i + 1}]\n${chunk}`).join('\n\n---\n\n')}

QUESTION:
${question}`;

  const res = await fetch(`${OLLAMA_URL}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model,
      messages: [{ role: 'user', content: prompt }],
      stream: false
    }),
    signal: AbortSignal.timeout(CHAT_TIMEOUT)
  });

  if (!res.ok) throw new Error(`Ollama chat HTTP ${res.status}: ${res.statusText}`);
  const body = await res.json();

  // Ollama returns performance counters in every non-streaming response.
  // Durations are in nanoseconds — divide by 1e9 for seconds, 1e6 for ms.
  const promptTokens    = body.prompt_eval_count ?? null;
  const generatedTokens = body.eval_count        ?? null;
  const evalNs          = body.eval_duration     ?? null;
  const promptNs        = body.prompt_eval_duration ?? null;
  const totalNs         = body.total_duration    ?? null;

  const stats = {
    model:           body.model || model,
    promptTokens,
    generatedTokens,
    totalTokens:     promptTokens != null && generatedTokens != null
                       ? promptTokens + generatedTokens : null,
    tokensPerSec:    generatedTokens && evalNs
                       ? (generatedTokens / (evalNs / 1e9)).toFixed(1) : null,
    promptEvalMs:    promptNs != null ? (promptNs  / 1e6).toFixed(0) : null,
    generateMs:      evalNs   != null ? (evalNs    / 1e6).toFixed(0) : null,
    totalMs:         totalNs  != null ? (totalNs   / 1e6).toFixed(0) : null,
  };

  return { answer: body.message?.content || JSON.stringify(body), stats };
}

// ─── Main ─────────────────────────────────────────────────────────────────────

async function main() {
  const question = process.argv.slice(3).join(' ');
  if (!question) {
    console.error('\n📖 Codebase Q&A\n');
    console.error('Usage:    node codebase-qna/query.js <PROJECT_NAME> "Your question"');
    console.error('Example:  node codebase-qna/query.js prepayment-advisor "How is EMI calculated?"');
    console.error('\nNote: PROJECT_NAME must match the folder name used during indexing.\n');
    process.exit(1);
  }

  console.log(`\n🔍 Collection: ${COLLECTION_NAME}\n`);

  // Pre-flight: confirm both services are up before doing expensive operations
  console.log('🔍 Running pre-flight checks...\n');
  const client = new ChromaClient({ host: CHROMA_HOST, port: CHROMA_PORT });
  const ollamaOk = await checkOllamaConnection();
  const chromaOk = await checkChromaConnection(client);
  if (!ollamaOk || !chromaOk) {
    console.error('\n❌ Pre-flight failed. Fix the issues above and try again.');
    process.exit(1);
  }
  console.log('\n✅ All checks passed!\n');

  // Load the ChromaDB collection created by index.js
  let collection;
  try {
    collection = await client.getCollection({ name: COLLECTION_NAME });
    console.log(`✅ Collection "${COLLECTION_NAME}" found\n`);
  } catch {
    console.error(`❌ Collection "${COLLECTION_NAME}" not found.`);
    console.error(`   Index the project first: node codebase-qna/index.js <PROJECT_PATH>`);
    process.exit(1);
  }

  console.log(`❓ Question: ${question}\n`);

  // Step 1: Embed the question — same model as indexing, so vectors are comparable
  console.log('🔄 Embedding question...');
  const queryEmbedding = await getEmbedding(question);

  // Step 2: Search ChromaDB — finds chunks with the most similar meaning to the question
  console.log('🔍 Searching for relevant code...');
  const result = await searchCollection(collection, queryEmbedding);

  const docs      = result.documents?.[0] || [];
  const distances = result.distances?.[0]  || [];
  const metadatas = result.metadatas?.[0]  || [];

  if (docs.length === 0) {
    console.log('⚠  No relevant documents found. Try rephrasing or re-indexing.');
    process.exit(0);
  }

  // Step 3: Display retrieved chunks with relevance scores
  // Cosine distance: 0 = identical meaning, 1 = completely unrelated
  // Relevance % = (1 - distance) × 100
  console.log(`\n📚 Found ${docs.length} relevant excerpts:\n`);
  docs.forEach((doc, i) => {
    const distance  = distances[i] ?? 1;
    const relevance = Math.max(0, Math.min(1, 1 - distance));
    const bar = '█'.repeat(Math.round(relevance * 10)) + '░'.repeat(10 - Math.round(relevance * 10));
    console.log(`[${i + 1}] ${metadatas[i]?.path || 'unknown'} (${bar} ${(relevance * 100).toFixed(0)}%)`);
    console.log(`    ${doc.slice(0, SHOW_CHUNK_PREVIEW_LENGTH).replace(/\n/g, ' ').trim()}...\n`);
  });

  // Step 4: Send top chunks + question to the LLM to generate a grounded answer
  // Only CONTEXT_CHUNKS (top 3) are sent — more chunks = longer prompt = slower response
  console.log('🤖 Generating answer from Ollama...\n');
  const { answer, stats } = await askOllama(question, docs.slice(0, CONTEXT_CHUNKS));

  console.log('='.repeat(60));
  console.log('📝 ANSWER');
  console.log('='.repeat(60));
  console.log(answer);
  console.log('='.repeat(60));

  // Performance stats returned directly by Ollama in every non-streaming response
  console.log('\n📊 Stats');
  console.log('─'.repeat(40));
  console.log(`  Model            : ${stats.model}`);
  if (stats.promptTokens    != null) console.log(`  Prompt tokens    : ${stats.promptTokens}`);
  if (stats.generatedTokens != null) console.log(`  Generated tokens : ${stats.generatedTokens}`);
  if (stats.totalTokens     != null) console.log(`  Total tokens     : ${stats.totalTokens}`);
  if (stats.tokensPerSec    != null) console.log(`  Tokens / sec     : ${stats.tokensPerSec}`);
  if (stats.promptEvalMs    != null) console.log(`  Prompt eval time : ${stats.promptEvalMs}ms`);
  if (stats.generateMs      != null) console.log(`  Generate time    : ${(stats.generateMs / 1000).toFixed(2)}s`);
  if (stats.totalMs         != null) console.log(`  Total time       : ${(stats.totalMs / 1000).toFixed(2)}s`);
  console.log('─'.repeat(40) + '\n');
}

main().catch(err => {
  console.error('\n❌ Query failed:', err.message);
  console.error('\nCommon fixes:');
  console.error('  1. Ollama not running    → ollama serve');
  console.error('  2. ChromaDB not running  → docker run -d -p 8000:8000 chromadb/chroma');
  console.error('  3. Not indexed yet       → node codebase-qna/index.js <PROJECT_PATH>');
  process.exit(1);
});
