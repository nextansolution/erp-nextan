#!/bin/sh
# Cria o papel da aplicação (sem superusuário, para o RLS valer) com a senha da variável APP_DB_PASSWORD.
set -e
psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v senha="$APP_DB_PASSWORD" <<'SQL'
SELECT format('CREATE ROLE erp_app LOGIN PASSWORD %L', :'senha')
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'erp_app')\gexec
SQL
