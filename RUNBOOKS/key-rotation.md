# Runbook: Cryptographic Key Rotation

1. **Managed Secrets:** `SESSION_SECRET`, `FILE_TOKEN_SECRET`, DB credentials, and `AI_API_KEY` MUST reside in a cloud Secrets Manager, never in `.env` committed to git.
2. **Rotation Schedule:** Rotate signing secrets every 90 days or immediately upon suspected exposure.
3. **Procedure:**
   - Generate 32+ random bytes (`openssl rand -hex 32`).
   - Update `FILE_TOKEN_SECRET` (short-lived 5-min tokens expire naturally).
   - Update `SESSION_SECRET` (invalidates active sessions; users re-authenticate via SSO/password).
   - Log rotation completion in operational audit log without recording secret material.
