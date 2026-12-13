-- Apply only after Prisma creates document_chunks. Keep this SQL in a migration after the base schema.
CREATE EXTENSION IF NOT EXISTS vector;
ALTER TABLE document_chunks ADD COLUMN embedding vector(1536);
CREATE INDEX document_chunks_embedding_cosine_idx
  ON document_chunks USING hnsw (embedding vector_cosine_ops);
