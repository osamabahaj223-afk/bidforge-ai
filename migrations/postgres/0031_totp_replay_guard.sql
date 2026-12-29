-- 0031: Last accepted authenticator time step (postgres). A code is accepted once: a second use of the
-- same code, or of an earlier one, within its 90-second window is refused.
ALTER TABLE users ADD COLUMN IF NOT EXISTS mfa_last_totp_step BIGINT;
