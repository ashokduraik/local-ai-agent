# MongoDB Query Agent Guide

## What it is
A MongoDB query agent takes natural language questions and turns them into MongoDB queries. It can also optionally explain the query before running it.

## Why RAG matters here
The model may know general MongoDB syntax, but your database schema, collection names, field names, and business rules are specific to your app. RAG gives the model real examples and schema details so it produces accurate, safe queries.

## Step-by-step approach
1. Define the safe scope
   - Only allow read-only queries (`find`, `aggregate`) initially.
   - Block dangerous operations like `update`, `delete`, `drop`.
2. Collect schema and examples
   - Document collection names and important fields.
   - Save sample documents or query examples.
3. Create RAG context
   - Embed schema descriptions and samples into ChromaDB.
   - Use the same embedding model for question embeddings.
4. Retrieve relevant context
   - Given a question, embed it and search ChromaDB.
   - Include matching schema/examples when asking the model to generate a query.
5. Build query generation and validation
   - Generate MongoDB query text using the model.
   - Validate the generated query against your safety rules.
   - Optionally show the query before executing it.
6. Execute and return results
   - Run safe queries against MongoDB in read-only mode.
   - Return the query result or a summary.

## Keeping it up to date
- Refresh the schema/examples when your collections or fields change.
- Rebuild the RAG index whenever you add new collections or update sample documents.
- Keep the query-safety layer current with your app rules.

## Example to-do list
1. Install Ollama and pull `qwen2.5:7b`
2. Install Docker and start ChromaDB
3. Write a MongoDB schema and sample document extractor
4. Generate embeddings for schema and examples
5. Store those embeddings in ChromaDB
6. Build a natural-language query endpoint
7. Retrieve relevant context from ChromaDB
8. Generate and validate the MongoDB query
9. Execute the query in read-only mode and return results

## Practical notes
- Keep the query engine read-only at first.
- Use schema documents like: collection name, field list, sample record.
- The agent should explain the query and let you confirm it before executing if possible.
