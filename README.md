# BidForge AI

Governed proposal drafting for teams that answer RFPs, RFQs and tenders. It turns a tender pack and a
company's approved knowledge into two separate, source-linked documents (a Technical Proposal and a
Commercial Proposal) and blocks final export until named people have reviewed and approved them.

> **Not a compliance statement.** This repository is an MVP and its engineering documentation. Nothing
> here is legal advice or a claim of PDPL compliance, NCA attestation or ISO certification. Tax profiles,
> procurement rules, retention periods and hosting terms are marked **Requires Authorized Review** and
> must be confirmed by the customer's legal, finance and security owners before production use.

## What it does today

| Area | Behaviour |
|---|---|
| Tender intake | Upload `.pdf`, `.docx`, `.xlsx`, `.txt`, or scans and screenshots as `.png` / `.jpg` (10 MB default). Scanned pages are read with OCR on the server in Arabic and English, with a confidence per page ([docs/ocr.md](docs/ocr.md)). Extension allowlist, magic-byte checks, executable/macro/PDF-JavaScript rejection, streamed ZIP-bomb limits. |
| Requirement matrix | **Rule-based** extraction (keyword and pattern matching, no model) with page/section location and source quote. Reviewers set status, owner and response. |
| Knowledge library | Versioned assets (`draft` → `review` → `approved` → `retired`). Only approved, unexpired assets are used. Editing an approved asset sends it back to review. |
| Drafting | **Deterministic templates by default.** Optionally, technical sections can be drafted by a model you configure (local or external); the output must pass the grounding guardrail or the template is used instead. Commercial sections never go to a model. |
| Estimator | Server-side `decimal.js` arithmetic. Cost rates come from the approved rate card, not from the browser. Margin floor with executive exception. |
| Saudi submission readiness | Checklist of the documents Saudi tenders ask for (CR, Zakat, GOSI, Chamber, Saudization, guarantees, local content, Arabic), checked against the bid opening date, with guarantee amounts, Hijri dates and cited sources. Advisory: the tender booklet prevails. See [docs/saudi-tender-requirements.md](docs/saudi-tender-requirements.md). |
| Key dates and bid results | Each bid keeps the tender's key dates (enquiries, site visit, opening, award) with Hijri dates and overdue flags, and records won or lost with loss reasons, winning price and lessons. The dashboard shows win rate and key dates due in the next 14 days. |
| Approvals and export | Four approval stages per document, bound to a content hash. One person cannot sign two stages of the same version. Final PDF/DOCX export is gated on the server; draft previews are watermarked. |
| Audit and admin | Hash-chained, append-only audit log; user management; data-subject requests; retention purge; provider kill switch. |

Full detail: [ARCHITECTURE.md](ARCHITECTURE.md), [AI_GOVERNANCE.md](AI_GOVERNANCE.md), [SECURITY.md](SECURITY.md).

## Run it locally (Docker only)

Everything runs in containers. Nothing is installed on the host; you need only Docker Desktop (or Docker
Engine with the Compose plugin).

```bash
docker compose up --build
```

Then open <http://127.0.0.1:3000>. First start takes a few minutes while the image builds.

What that starts (see [compose.yaml](compose.yaml)):

- **postgres** — PostgreSQL 16. Not published to the host; only the app can reach it.
- **migrate** — one-shot job that applies the SQL migrations and seeds the synthetic demo tenants. It runs
  as the schema-owner role `bidforge_owner`.
- **app** — the web application on port 3000, bound to `127.0.0.1` only. It runs as the restricted role
  `bidforge_app`, so PostgreSQL Row-Level Security applies to every query.

Uploads and exports live in the `storage` volume, the database in `pgdata`.

```bash
docker compose down        # stop, keep data
docker compose down -v     # stop and wipe the local database and uploads
```

### On Windows

The [`windows/`](windows/README.txt) folder has double-click files for Docker Desktop: `START-BIDFORGE`,
`STOP-BIDFORGE` and `CHECK-STATUS`; `DEMO-MODE-ON` and `DEMO-MODE-OFF` to switch the demo workspaces;
`CREATE-WORKSPACE` for a real workspace and its first admin; and `SHARE-ON-NETWORK-ON` / `-OFF` to let
other computers on the same network open BidForge at `https://<this PC's address>:8443` (they need only a
browser). Settings are kept in `.env` next to `compose.yaml`.

### Sharing on the local network

The `lan` profile adds a Caddy container that serves BidForge over HTTPS on port 8443 to the local network,
with a certificate from Caddy's own local authority. The app's plain-HTTP port stays on `127.0.0.1`. Set in
`.env` (this is what `SHARE-ON-NETWORK-ON` writes):

```bash
COMPOSE_PROFILES=lan               # or antivirus,lan
BIDFORGE_LAN_IP=192.168.1.20       # this computer's address
APP_BASE_URL=https://192.168.1.20:8443
TRUSTED_PROXY_HOPS=1
```

Browsers warn until Caddy's root certificate (`/data/caddy/pki/authorities/local/root.crt` in the
`lan-proxy` container) is trusted on the other computer. This is for an office or home network; for the
internet use the production stack with a real certificate.

### Install on a phone

BidForge can be added to a phone's home screen and opens full screen like an app, with no app store. Phones
allow this only over HTTPS that the phone trusts (or on the computer itself at `localhost`):

- **On a real server with a proper certificate:** open the address in Chrome (Android) and choose
  **Install app** in BidForge's account menu or Chrome's menu, or in Safari (iPhone) tap **Share** → **Add to
  Home Screen**.
- **From the PC on your own network** (network sharing, `https://<PC address>:8443`): the phone must first
  trust the PC's certificate (`BidForge-network-certificate.crt`, saved when sharing is turned on). Without
  that, the phone can still open BidForge in the browser, but it won't install as a full-screen app or show
  the offline page.

The app keeps no bid data on the phone: pages and API responses always come from the server (D-032).

### Demo accounts

To prepare the demo workspace for a presentation, see [docs/demo-walkthrough.md](docs/demo-walkthrough.md).

The local stack turns demo mode on unless `.env` has `ENABLE_DEMO_MODE=false`, and seeds two synthetic
tenants. Demo mode is **off by default everywhere else**; with it off, demo accounts cannot sign in and
their data stays hidden. Create a real workspace first (`CREATE-WORKSPACE`, or `scripts/create-tenant.ts`
as in [deploy/README.md](deploy/README.md)), or nobody can sign in.

| Email | Role |
|---|---|
| `owner@demo-najd.example` | Bid owner |
| `tech@demo-najd.example` | Technical reviewer |
| `finance@demo-najd.example` | Commercial reviewer |
| `exec@demo-najd.example` | Executive approver |
| `admin@demo-najd.example` | Tenant admin |
| `auditor@demo-najd.example` | Auditor |
| `owner@demo-redsea.example` | Bid owner of the second tenant (for isolation checks) |

Default password: `DemoBidForge!2026`. To use your own, set `DEMO_USER_PASSWORD` before the **first**
start (it is applied when the demo data is seeded):

```bash
DEMO_USER_PASSWORD='choose-something-else' docker compose up --build
```

All demo data is synthetic. Do not put real tender documents into a demo-mode deployment.

### Optional: draft with a model

By default no model is called. To try model-drafted technical sections:

**Local model (content stays on your machine/network).** Run any server that speaks the OpenAI-compatible
chat-completions format (for example Ollama or vLLM), then:

```bash
AI_PROVIDER=local_openai_compatible \
AI_ENDPOINT_URL=http://host.docker.internal:11434/v1/chat/completions \
AI_MODEL=<your-model-name> \
docker compose up --build
```

`AI_ENDPOINT_URL` must be a loopback address, a private address, or a service name on the deployment's
own network; anything else is refused. Then sign in as the admin and choose **Local model** under Admin →
provider settings.

**External provider.** Needs all of: `AI_PROVIDER=openai_compatible`, `AI_ALLOW_EXTERNAL_INFERENCE` not set to `false` (it is on by default),
`AI_API_KEY`, an HTTPS endpoint on the built-in host allowlist (`src/server/security/ssrf.ts`), and the
tenant admin enabling external inference in Admin. Tender content then leaves your deployment; confirm
that is permitted first.

In both cases a model drafts **technical sections only**, and its output is rejected (falling back to
the template) if it cites evidence that does not exist or contains pricing.

## Verify

```bash
docker compose run --rm tools npm ci                  # first time only
docker compose run --rm tools npm run verify          # typecheck + lint + tests (SQLite) + tests (PostgreSQL) + build
```

Individual steps:

```bash
docker compose run --rm tools npm run typecheck
docker compose run --rm tools npm run lint
docker compose run --rm tools npm test                # SQLite
docker compose run --rm tools npm run test:postgres   # same suite on PostgreSQL, RLS enforced
docker compose run --rm tools npm run build
```

The PostgreSQL run creates a fresh database per test file on the throwaway `testdb` service, migrates it
as the owner, and connects the application as the restricted role.

## Operations commands

```bash
npm run db:migrate              # apply migrations
npm run retention:purge         # report what the retention policy would remove (dry run)
npm run retention:purge -- --apply
npm run audit:verify            # verify every tenant's audit hash chain; non-zero exit if broken
```

Inside the local stack, run them through the `migrate` image, which has the scripts and the owner
connection, for example `docker compose run --rm migrate npx tsx scripts/verify-audit.ts`.

## Configuration

Every variable is listed with a safe placeholder in [.env.example](.env.example). In production the app
refuses to start if `SESSION_SECRET` or `FILE_TOKEN_SECRET` is missing, shorter than 32 characters, a
placeholder, or identical to the other; if `DB_DIALECT` is not `postgres`; or if `APP_BASE_URL` is not
HTTPS (plain HTTP is accepted for localhost only).

Production reference: [deploy/README.md](deploy/README.md) and [deploy/docker-compose.yml](deploy/docker-compose.yml).

## Repository map

| Path | Contents |
|---|---|
| `src/app/api/` | HTTP API (documented in [OPENAPI.yaml](OPENAPI.yaml)) |
| `src/server/` | Auth, database adapters, security guards, services (orchestrator, estimator, exporter, audit, privacy) |
| `src/components/`, `src/app/` | UI |
| `migrations/postgres/`, `migrations/sqlite/` | Schema (see [docs/ERD.md](docs/ERD.md)) |
| `tests/` | Unit, integration, security and end-to-end tests |
| `deploy/` | Dockerfile, production-reference compose, database role bootstrap |
| `RUNBOOKS/` | Backup/restore, deployment/rollback, incident response, key rotation, data-subject requests |
| `ADR/` | Architecture decision records |

## Known limitations

- **OCR is Tesseract on the server.** Scanned pages are read in Arabic and English with a confidence per page.
  Handwriting, stamps and very poor scans read badly; such pages are marked for a person to check and are
  left out of the analysis rather than passed on as garbled text. See [docs/ocr.md](docs/ocr.md).
- **Malware scanning** runs the built-in checks (executables, EICAR, macros, PDF JavaScript) and, with
  `MALWARE_SCANNER=clamd`, ClamAV on every upload (the production stack runs it). Without ClamAV, only the
  built-in checks run.
  On the local stack (`compose.yaml`), put `COMPOSE_PROFILES=antivirus` and `MALWARE_SCANNER=clamd` in a
  `.env` file next to it and run `docker compose up -d --build` to start ClamAV with the app.
- **Uploads are not encrypted by the application.** Use encrypted volumes or object storage.
- **Rate limits and login throttling are in memory, per instance.** They are not shared across replicas.
- **No SSO, no MFA, no self-service password reset.** An admin resets passwords.
- **Knowledge retrieval is keyword matching**, not semantic search.
- **Prompt-injection screening is a heuristic tripwire.** Containment comes from the model having no
  tools and from the grounding guardrail, not from the filter.
- **SQLite is for local tests only.** It has no Row-Level Security.
- The UI has English and Arabic (right-to-left). The Arabic wording is machine-made and waits for a native
  review ([docs/arabic-review.md](docs/arabic-review.md)). Text written by the model and the tender's own text
  stay in the language they were written in.
