-- 0016: What the upload check changed in a file (SQLite).
-- scan_note is JSON, for example {"removed":["javascript","open-action"],"originalSha256":"..."},
-- set when built-in scripts were removed from a PDF before it was stored. NULL when nothing changed.
ALTER TABLE source_files ADD COLUMN scan_note TEXT;
