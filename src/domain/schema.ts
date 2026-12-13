export const SCHEMA_VERSION = 2;
export const SCHEMA = `
CREATE TABLE IF NOT EXISTS documents (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  originalName TEXT NOT NULL,
  filename TEXT UNIQUE NOT NULL,
  size INTEGER NOT NULL CHECK(size > 0),
  pages INTEGER NOT NULL DEFAULT 0,
  page INTEGER NOT NULL DEFAULT 1,
  ratio REAL NOT NULL DEFAULT 0,
  favorite INTEGER NOT NULL DEFAULT 0,
  addedAt INTEGER NOT NULL,
  openedAt INTEGER NOT NULL DEFAULT 0,
  deleted INTEGER NOT NULL DEFAULT 0,
  digest TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS documents_digest ON documents(digest) WHERE digest IS NOT NULL AND deleted = 0;
CREATE TABLE IF NOT EXISTS reading_preferences (
  documentId TEXT PRIMARY KEY NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS bookmarks (
  id TEXT PRIMARY KEY NOT NULL,
  documentId TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  page INTEGER NOT NULL,
  ratio REAL NOT NULL DEFAULT 0,
  createdAt INTEGER NOT NULL,
  UNIQUE(documentId, page)
);
CREATE INDEX IF NOT EXISTS bookmarks_document ON bookmarks(documentId);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL);
PRAGMA user_version = 2;
`;
export const MIGRATION_2 = `ALTER TABLE documents ADD COLUMN digest TEXT;
CREATE UNIQUE INDEX documents_digest ON documents(digest) WHERE digest IS NOT NULL AND deleted = 0;
PRAGMA user_version = 2;`;
