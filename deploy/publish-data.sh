#!/bin/sh
# Copies the tables the web app reads into the server's Postgres. They are restored beside the
# live database and swapped in, so pages keep working meanwhile.
#
#   deploy/publish-data.sh user@server        or set VPS_HOST
#
# The target `local` runs against this machine's Docker, for trying the script out.
set -eu
target=${1:-${VPS_HOST:?usage: publish-data.sh user@server}}
source_url=${DATABASE_URL:-postgres://localhost/nse_pipeline}
container=${DB_CONTAINER:-nginx-postgres-1}
env_file=${ENV_FILE:-/root/nginx/.env}

on_target() {
  if [ "$target" = local ]; then sh -c "$1"; else ssh "$target" "$1"; fi
}
# $1 is the database; the SQL comes on stdin.
sql() {
  on_target "docker exec -i $container sh -c 'psql -qAt -v ON_ERROR_STOP=1 -U \"\$POSTGRES_USER\" -d $1'"
}

password=$(on_target "sed -n 's/^MOMO_SCREENER_DB_PASSWORD=//p' $env_file")
[ -n "$password" ] || { echo "MOMO_SCREENER_DB_PASSWORD is not set in $env_file" >&2; exit 1; }

dump=$(mktemp)
trap 'rm -f "$dump"' EXIT
pg_dump -Fc --no-owner --no-privileges -n core -n adjusted -f "$dump" "$source_url"
echo "Uploading $(du -h "$dump" | cut -f1)"

sql postgres <<'SQL'
DROP DATABASE IF EXISTS momo_screener_next;
CREATE DATABASE momo_screener_next;
SQL
on_target "docker exec -i $container sh -c 'pg_restore --exit-on-error --no-owner -U \"\$POSTGRES_USER\" -d momo_screener_next'" < "$dump"

# Grants are per database and table: the server's Postgres also holds other services' data.
sql momo_screener_next <<SQL
-- Stored by day: one day's rows otherwise sit in as many blocks, which the server is slow to read.
-- No parallel workers, which need more shared memory than Postgres has in Docker by default.
SET max_parallel_maintenance_workers = 0;
CREATE INDEX daily_bar_day_idx ON adjusted.daily_bar (trade_date);
CLUSTER core.daily_bar USING daily_bar_trade_date_idx;
CLUSTER adjusted.daily_bar USING daily_bar_day_idx;
CLUSTER adjusted.screen_factor USING screen_factor_trade_date_idx;
VACUUM (ANALYZE, PARALLEL 0);
SELECT 'CREATE ROLE momo_screener_web LOGIN'
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'momo_screener_web') \gexec
ALTER ROLE momo_screener_web PASSWORD '$password';
REVOKE CONNECT ON DATABASE momo_screener_next FROM PUBLIC;
GRANT CONNECT ON DATABASE momo_screener_next TO momo_screener_web;
GRANT USAGE ON SCHEMA core, adjusted TO momo_screener_web;
GRANT SELECT ON ALL TABLES IN SCHEMA core, adjusted TO momo_screener_web;
SQL

sql postgres <<'SQL'
DROP DATABASE IF EXISTS momo_screener_old;
SELECT 'ALTER DATABASE momo_screener ALLOW_CONNECTIONS false' FROM pg_database WHERE datname = 'momo_screener' \gexec
SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = 'momo_screener' \g /dev/null
SELECT 'ALTER DATABASE momo_screener RENAME TO momo_screener_old' FROM pg_database WHERE datname = 'momo_screener' \gexec
ALTER DATABASE momo_screener_next RENAME TO momo_screener;
DROP DATABASE IF EXISTS momo_screener_old;
SQL
echo "Published"
