#!/bin/sh
# pg_read_all_data rather than per-table grants, which every data upload would have to repeat.
set -e
psql -v ON_ERROR_STOP=1 -U postgres -v password="$WEB_DB_PASSWORD" <<'SQL'
CREATE ROLE web_reader LOGIN PASSWORD :'password';
GRANT pg_read_all_data TO web_reader;
SQL
