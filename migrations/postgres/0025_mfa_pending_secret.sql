-- 0025: Pending authenticator secret (postgres). A new authenticator is kept apart until its first code
-- is confirmed, so starting a re-enrollment never switches off the one in use.
ALTER TABLE users ADD COLUMN IF NOT EXISTS mfa_pending_secret_enc TEXT;
