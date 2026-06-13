/**
 * WORKFLOW — Codebase Indexer
 * ─────────────────────────────────────────────────────────────────────────────
 * What this does:
 *   Converts a codebase into a searchable vector index stored in ChromaDB.
 *   Run this once per project, and re-run whenever the codebase changes.
 *
 * How it works (step by step):
 *   1. Walk the source directory → collect all allowed source files
 *   2. Skip: node_modules, dist, test dirs, lock files, files > 5MB
 *   3. For each file: read → split into text chunks (~1400 chars each)
 *   4. For each chunk: call Ollama's embedding API → get a 768-dim vector
 *      (an embedding is a list of numbers representing the meaning of that text)
 *   5. Store vectors + metadata (file path, chunk index) in ChromaDB
 *
 * Parallelism strategy:
 *   - CONCURRENT_FILES files are processed at the same time
 *   - Within each file, CHUNK_CONCURRENCY chunks are embedded simultaneously
 *   - ChromaDB writes happen in batches after each file group completes
 *
 * Why cosine distance?
 *   We tell ChromaDB to use cosine distance (hnsw:space: 'cosine').
 *   Cosine measures the angle between vectors — 0 means identical meaning,
 *   1 means completely unrelated. This gives relevance scores in the 0-100% range.
 *
 * Run:
 *   node codebase-qna/index.js <PROJECT_PATH>
 *
 * Output:
 *   ChromaDB collection: "<project-name>-codebase"
 *   Used by query.js to answer questions about this codebase.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';
import { ChromaClient } from 'chromadb';
import {
  CHROMA_HOST,
  CHROMA_PORT,
  ALLOWED_EXTENSIONS,
  MAX_FILE_SIZE,
  CHUNK_SIZE,
  CONCURRENT_FILES,
  CHUNK_CONCURRENCY,
  BATCH_SIZE,
  IGNORE_DIRECTORIES,
  IGNORE_FILES,
  OLLAMA_URL,
  EMBEDDING_MODEL,
  EMBEDDING_TIMEOUT
} from './config.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// ─── CLI argument: source project path ───────────────────────────────────────

const sourceRoot = process.argv[2];
if (!sourceRoot) {
  console.error('Usage: node codebase-qna/index.js <PROJECT_PATH>');
  console.error('Example: node codebase-qna/index.js d:\\project\\my-app');
  process.exit(1);
}

try {
  await fs.access(sourceRoot);
} catch {
  console.error(`❌ Project path does not exist: ${sourceRoot}`);
  process.exit(1);
}

const projectName = path.basename(sourceRoot);
const COLLECTION_NAME = `${projectName}-codebase`;

// ─── File walker ─────────────────────────────────────────────────────────────
// Recursively collects all indexable files, skipping ignored dirs and extensions

async function walkDir(dir) {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (IGNORE_DIRECTORIES.includes(entry.name)) continue;
      files.push(...await walkDir(fullPath));
    } else if (
      !IGNORE_FILES.includes(entry.name) &&
      ALLOWED_EXTENSIONS.includes(path.extname(entry.name).toLowerCase())
    ) {
      files.push(fullPath);
    }
  }
  return files;
}

// ─── Text chunker ─────────────────────────────────────────────────────────────
// Splits file content into chunks that fit in the embedding model's context.
// Tries to break on newlines so chunks don't cut mid-line.

function chunkText(text, maxChars = CHUNK_SIZE) {
  const chunks = [];
  let start = 0;
  while (start < text.length) {
    let end = Math.min(text.length, start + maxChars);
    if (end < text.length) {
      const lastNewline = text.lastIndexOf('\n', end);
      if (lastNewline > start) end = lastNewline;
    }
    const chunk = text.slice(start, end).trim();
    if (chunk) chunks.push(chunk);
    start = end;
  }
  return chunks;
}

// ─── Ollama embedding ─────────────────────────────────────────────────────────
// Sends text to Ollama's local embedding API and gets back a 768-dim vector.
// The vector numerically encodes the semantic meaning of the text.

async function getEmbedding(text) {
  const res = await fetch(`${OLLAMA_URL}/api/embeddings`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: EMBEDDING_MODEL, prompt: text }),
    signal: AbortSignal.timeout(EMBEDDING_TIMEOUT)
  });
  if (!res.ok) throw new Error(`Ollama HTTP ${res.status}: ${res.statusText}`);
  const body = await res.json();
  return body.embedding;
}

// ─── File processor ──────────────────────────────────────────────────────────
// Processes a single file: reads it, chunks it, embeds all chunks in parallel.
// CHUNK_CONCURRENCY chunks are embedded simultaneously to reduce wall-clock time.

async function processFile(filePath, sourceRoot) {
  const relativePath = path.relative(sourceRoot, filePath).replace(/\\/g, '/');
  const fileStart = Date.now();

  const stat = await fs.stat(filePath);
  if (stat.size > MAX_FILE_SIZE) {
    console.log(`  ⏭  Skipped (too large): ${relativePath}`);
    return { skipped: true, chunks: [] };
  }

  const content = await fs.readFile(filePath, 'utf8');
  const textChunks = chunkText(content);
  if (textChunks.length === 0) return { skipped: true, chunks: [] };

  // Embed CHUNK_CONCURRENCY chunks at a time in parallel.
  // Ollama queues concurrent requests — this is faster than sequential
  // because HTTP round-trip overhead is overlapped across chunks.
  const chunks = [];
  for (let j = 0; j < textChunks.length; j += CHUNK_CONCURRENCY) {
    const slice = textChunks.slice(j, j + CHUNK_CONCURRENCY);
    const results = await Promise.allSettled(
      slice.map((chunk, offset) =>
        getEmbedding(chunk).then(embedding => ({
          id: `${relativePath}:${j + offset}`,
          document: chunk,
          embedding,
          metadata: {
            path: relativePath,
            chunkIndex: j + offset,
            excerpt: chunk.slice(0, 200)
          }
        }))
      )
    );
    for (const r of results) {
      if (r.status === 'fulfilled') chunks.push(r.value);
      else console.error(`  ⚠  Chunk embed failed: ${r.reason?.message}`);
    }
  }

  const elapsed = ((Date.now() - fileStart) / 1000).toFixed(2);
  console.log(`  ✅ ${relativePath} → ${chunks.length} chunks (${elapsed}s)`);
  return { skipped: false, chunks };
}

// ─── Main ─────────────────────────────────────────────────────────────────────

async function main() {
  console.log(`\n📁 Indexing: ${sourceRoot}`);
  console.log(`   Collection: ${COLLECTION_NAME}\n`);

  // Connect to ChromaDB
  let client;
  try {
    client = new ChromaClient({ host: CHROMA_HOST, port: CHROMA_PORT });
    await client.heartbeat();
    console.log('✅ ChromaDB connected');
  } catch (err) {
    console.error(`❌ ChromaDB connection failed: ${err.message}`);
    console.error(`   Run: docker run -d -p ${CHROMA_PORT}:${CHROMA_PORT} chromadb/chroma`);
    process.exit(1);
  }

  // Drop and recreate the collection to ensure a clean index with cosine distance.
  // Cosine distance (hnsw:space: cosine) keeps relevance scores in the 0-100% range.
  // The distance metric cannot be changed after collection creation — must recreate.
  let collection;
  try {
    try {
      await client.deleteCollection({ name: COLLECTION_NAME });
      console.log(`🔄 Dropped existing collection (rebuilding with cosine distance)`);
    } catch {
      // Collection didn't exist yet — that's fine
    }
    collection = await client.getOrCreateCollection({
      name: COLLECTION_NAME,
      metadata: {
        source: sourceRoot,
        'hnsw:space': 'cosine'  // cosine: 0 = identical meaning, 1 = unrelated
      }
    });
    console.log('✅ Collection ready\n');
  } catch (err) {
    console.error(`❌ Collection setup failed: ${err.message}`);
    process.exit(1);
  }

  // Collect all indexable source files
  const files = await walkDir(sourceRoot);
  console.log(`📄 Found ${files.length} files to index`);
  console.log(`   Concurrency: ${CONCURRENT_FILES} files × ${CHUNK_CONCURRENCY} chunks in parallel\n`);

  if (files.length === 0) {
    console.warn('⚠  No indexable files found.');
    process.exit(0);
  }

  const totalStart = Date.now();
  let totalChunks = 0;
  let skippedFiles = 0;
  const totalBatches = Math.ceil(files.length / CONCURRENT_FILES);

  // Process files in groups of CONCURRENT_FILES
  for (let i = 0; i < files.length; i += CONCURRENT_FILES) {
    const batchNum = Math.floor(i / CONCURRENT_FILES) + 1;
    const batchFiles = files.slice(i, i + CONCURRENT_FILES);
    const batchStart = Date.now();

    console.log(`📦 Batch ${batchNum}/${totalBatches} — ${batchFiles.length} files`);

    // Process all files in this group in parallel
    const results = await Promise.allSettled(
      batchFiles.map(filePath => processFile(filePath, sourceRoot))
    );

    // Collect all successfully embedded chunks from this batch
    const allChunks = [];
    for (const result of results) {
      if (result.status === 'fulfilled') {
        if (result.value.skipped) skippedFiles++;
        else allChunks.push(...result.value.chunks);
      } else {
        skippedFiles++;
      }
    }

    // Save chunks to ChromaDB in sub-batches of BATCH_SIZE to avoid payload limits
    if (allChunks.length > 0) {
      try {
        for (let k = 0; k < allChunks.length; k += BATCH_SIZE) {
          const slice = allChunks.slice(k, k + BATCH_SIZE);
          await collection.add({
            ids:        slice.map(c => c.id),
            documents:  slice.map(c => c.document),
            embeddings: slice.map(c => c.embedding),
            metadatas:  slice.map(c => c.metadata)
          });
        }
        totalChunks += allChunks.length;
      } catch (err) {
        console.error(`  ❌ ChromaDB write failed: ${err.message}`);
      }
    }

    const batchElapsed = ((Date.now() - batchStart) / 1000).toFixed(2);
    console.log(`  💾 Saved ${allChunks.length} chunks in ${batchElapsed}s | Running total: ${totalChunks}\n`);
  }

  const totalElapsed = ((Date.now() - totalStart) / 1000).toFixed(2);
  console.log('─'.repeat(50));
  console.log(`✅ Indexing complete`);
  console.log(`   Total chunks : ${totalChunks}`);
  console.log(`   Skipped files: ${skippedFiles}`);
  console.log(`   Total time   : ${totalElapsed}s`);
  console.log(`   Collection   : ${COLLECTION_NAME}`);
  console.log('─'.repeat(50) + '\n');
}

main().catch(err => {
  console.error('\n❌ Indexing failed:', err.message);
  console.error('\nCommon fixes:');
  console.error('  1. ChromaDB not running → docker run -d -p 8000:8000 chromadb/chroma');
  console.error('  2. Invalid path → check the project path exists');
  process.exit(1);
});
