#!/bin/sh
# Creates the two application roles on first database initialisation.
#   bidforge_owner : owns the schema; used ONLY by the migration/seed job.
#   bidforge_app   : runtime role for the web process. NOSUPERUSER, NOBYPASSRLS and not a table
#                    owner, so PostgreSQL Row-Level Security policies always apply to it.
# (No `set -u` here: the postgres entrypoint may source this file into its own shell.)
if [ -z "${BIDFORGE_OWNER_PASSWORD:-}" ] || [ -z "${BIDFORGE_APP_PASSWORD:-}" ]; then
  echo "BIDFORGE_OWNER_PASSWORD and BIDFORGE_APP_PASSWORD must be set" >&2
  exit 1
fi

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" \
  -v owner_pw="$BIDFORGE_OWNER_PASSWORD" -v app_pw="$BIDFORGE_APP_PASSWORD" -v db="$POSTGRES_DB" <<'SQL'
CREATE ROLE bidforge_owner LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD :'owner_pw';
CREATE ROLE bidforge_app   LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD :'app_pw';
REVOKE ALL ON DATABASE :"db" FROM PUBLIC;
GRANT CONNECT ON DATABASE :"db" TO bidforge_owner, bidforge_app;
GRANT CREATE ON DATABASE :"db" TO bidforge_owner;
ALTER SCHEMA public OWNER TO bidforge_owner;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO bidforge_app;
SQL
