#!/bin/sh
# Copies the tables the web app reads into the database container of the deployed stack.
# They are restored beside the live database and swapped in, so pages keep working meanwhile.
#
#   deploy/publish-data.sh user@server        over SSH
#   deploy/publish-data.sh local              a stack running on this machine
set -eu
target=${1:?usage: publish-data.sh user@server|local}
source_url=${DATABASE_URL:-postgres://localhost/nse_pipeline}
container=${DB_CONTAINER:-nse-db-1}

on_target() {
  if [ "$target" = local ]; then sh -c "$1"; else ssh "$target" "$1"; fi
}
admin_sql() {
  on_target "docker exec -i $container psql -q -v ON_ERROR_STOP=1 -U postgres -d postgres"
}

dump=$(mktemp)
trap 'rm -f "$dump"' EXIT
pg_dump -Fc --no-owner --no-privileges -n core -n adjusted -f "$dump" "$source_url"
echo "Uploading $(du -h "$dump" | cut -f1)"

admin_sql <<'SQL'
DROP DATABASE IF EXISTS nse_next;
CREATE DATABASE nse_next;
SQL
on_target "docker exec -i $container pg_restore --exit-on-error --no-owner -U postgres -d nse_next" < "$dump"
on_target "docker exec -i $container psql -q -U postgres -d nse_next -c ANALYZE"

admin_sql <<'SQL'
ALTER DATABASE nse ALLOW_CONNECTIONS false;
SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = 'nse' \g /dev/null
ALTER DATABASE nse RENAME TO nse_old;
ALTER DATABASE nse_next RENAME TO nse;
DROP DATABASE nse_old;
SQL
echo "Published"
