# Deployment & Secrets Manager Instructions

1. **PostgreSQL & Least-Privilege Role:**
   - Provision PostgreSQL `16+` in your verified target cloud region.
   - Run migrations (`migrations/postgres/0001_init.sql` through `0005_hardening_rls_and_roles.sql`) using a schema-owner / migration user (`POSTGRES_ADMIN_USER`).
   - Run the Node.js application under a **separate non-superuser, non-owner database login role** that inherits `bidforge_runtime` (`NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS`) so `FORCE ROW LEVEL SECURITY` cannot be bypassed.
2. **Docker Image & Arabic Fonts (`deploy/Dockerfile`):**
   - `deploy/Dockerfile` installs full dependencies for the Next.js build (`npm ci && npm run build`), prunes devDependencies for `runner`, creates writable `/app/storage` and `/app/data` directories owned by non-root `nextjs:nodejs`, and installs `fontconfig`, `font-noto-arabic`, and `ttf-dejavu` with `ARABIC_FONT_PATH=/usr/share/fonts/noto/NotoSansArabic-Regular.ttf`.
   - Use the root `.dockerignore` when building from repository root (`docker build -f deploy/Dockerfile .`).
3. **Persistent Storage & Secrets:**
   - Mount a persistent volume at `/app/storage` (`STORAGE_ROOT=/app/storage`) so uploaded tenders, logos, and exports survive container restarts.
   - Store `DATABASE_URL`, `SESSION_SECRET`, `FILE_TOKEN_SECRET`, and optional `AI_API_KEY` in AWS Secrets Manager / GCP Secret Manager / Azure Key Vault. Set `ENABLE_DEMO_MODE=false` in production (production runtime enforces this).
4. **Residency & Pre-Prod Verification:**
   - Before deploying to production, build the Docker image, verify live PostgreSQL RLS isolation under the unprivileged runtime user, verify Arabic PDF rendering in the container, and complete contractual region/DPA/security reviews.
