-- 0016: What the upload check changed in a file (PostgreSQL).
-- scan_note is JSON, for example {"removed":["javascript","open-action"],"originalSha256":"..."},
-- set when built-in scripts were removed from a PDF before it was stored. NULL when nothing changed.
-- source_files already has Row-Level Security; a new column needs no policy change.
ALTER TABLE source_files ADD COLUMN IF NOT EXISTS scan_note TEXT;
