/**
 * Configuration for Codebase Q&A Agent
 * Centralized settings for indexing and querying
 */

// ============ Ollama (Local LLM Server) ============
export const OLLAMA_URL = 'http://localhost:11434';
export const EMBEDDING_MODEL = 'nomic-embed-text';
export const CHAT_MODEL = 'qwen2.5:7b';
export const EMBEDDING_TIMEOUT = 30000; // 30 seconds
export const CHAT_TIMEOUT = 20 * 60 * 1000; // 5 minutes for LLM responses

// ============ ChromaDB (Vector Database) ============
export const CHROMA_HOST = 'localhost';
export const CHROMA_PORT = 8000;
export const CHROMA_TIMEOUT = 5000; // 5 seconds for connection checks

// ============ Indexing Settings ============
export const ALLOWED_EXTENSIONS = ['.js', '.ts', '.tsx', '.jsx', '.json', '.md', '.html', '.css'];
export const MAX_FILE_SIZE = 5 * 1024 * 1024; // 5MB - skip huge files
export const CHUNK_SIZE = 1400;      // Characters per chunk
export const CONCURRENT_FILES = 8;  // Files processed in parallel — increase for faster indexing, decrease if RAM is tight
export const CHUNK_CONCURRENCY = 4; // Chunks embedded in parallel per file — Ollama queues them; 3-5 is the sweet spot
export const BATCH_SIZE = 100;      // Max chunks per ChromaDB add() call

// ============ Ignore Patterns ============
export const IGNORE_DIRECTORIES = [
  'node_modules', 'www', 'dist', '.git', '.angular', 'ios', 'android', 'build', 'out', '.next', '.venv', '__pycache__',
  'test', 'tests', '__tests__', 'coverage', '.nyc_output', 'e2e', 'e2e-tests', 'cypress', '.turbo', '.cache'
];

export const IGNORE_FILES = [
  'package-lock.json', 'yarn.lock', 'pnpm-lock.yaml', '.DS_Store'
];

// ============ Query Settings ============
export const TOP_K_RESULTS = 5; // Number of relevant chunks to retrieve per query
export const CONTEXT_CHUNKS = 3; // How many top chunks to send to LLM for context

// ============ Display Settings ============
export const SHOW_CHUNK_PREVIEW_LENGTH = 250; // Characters of chunk to show in results
export const SHOW_EXCERPT_LENGTH = 200; // Characters of excerpt to save in metadata
