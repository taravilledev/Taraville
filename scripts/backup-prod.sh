#!/usr/bin/env bash
# Full copy of the production database and stored files (docs/agent-guide.md, Release step 1).
# Only reads production. The copy holds customer data and password hashes: never commit or share it.
#
#   SUPABASE_WORKDIR=<checkout linked to production> bash scripts/backup-prod.sh <new folder outside the repository>
#
# Restore, only into a new empty Supabase project, from inside the copy:
#   (cat schema.sql extras.sql data.sql; echo 'create schema if not exists supabase_migrations;
#     create table if not exists supabase_migrations.schema_migrations(version text primary key, statements text[], name text);';
#     cat migrations.sql) | psql "$DB_URL" --single-transaction -v ON_ERROR_STOP=1
# then run roles.sql and upload files/<bucket>/ to the bucket of the same name.
set -euo pipefail
umask 077

out=${1:?usage: backup-prod.sh <new folder outside the repository>}
mkdir "$out"
out=$(cd "$out" && pwd)
if git -C "$out" rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  rmdir "$out"
  echo "This folder is inside a git repository. Choose one outside it." >&2
  exit 1
fi

# One at a time: every call replaces the temporary database password of the one before.
dump() { echo "copying $1"; supabase db dump --linked "${@:2}" -f "$out/$1" >"$out/log.txt" 2>&1 || { tail -5 "$out/log.txt" >&2; exit 1; }; }
dump roles.sql --role-only
dump schema.sql
dump data.sql --data-only --use-copy -x storage.buckets_vectors -x storage.vector_indexes
dump migrations.sql --data-only --use-copy --schema supabase_migrations
dump platform.sql --schema auth,storage

# "db dump" leaves out what the app adds to Supabase's own schemas: storage rules and the trigger on auth.users.
awk '/^CREATE POLICY /{p=1} /^CREATE (OR REPLACE )?TRIGGER .*"(private|public)"\./{p=1} p{print} /;$/{p=0}' "$out/platform.sql" >"$out/extras.sql"

rows() { awk -v head="COPY $1 " 'index($0,head)==1{on=1;next} $0=="\\."{on=0} on' "$out/data.sql"; }
mkdir "$out/files"
for bucket in $(rows '"storage"."objects"' | cut -f2 | sort -u); do
  echo "copying files of $bucket"
  supabase --experimental storage cp -r -j 4 --linked "ss:///$bucket" "$out/files" >"$out/log.txt" 2>&1 || { tail -5 "$out/log.txt" >&2; exit 1; }
done
rm "$out/log.txt"

leads=$(rows '"public"."leads"' | wc -l | tr -d ' ')
accounts=$(rows '"auth"."users"' | wc -l | tr -d ' ')
listed=$(rows '"storage"."objects"' | wc -l | tr -d ' ')
copied=$(find "$out/files" -type f | wc -l | tr -d ' ')
rules=$(grep -c '^CREATE POLICY' "$out/extras.sql" || true)
migrations=$(grep -cE '^[0-9]{14}' "$out/migrations.sql" || true)
echo "leads $leads · accounts $accounts · migrations $migrations · storage rules $rules · files $copied of $listed"
if [ "$leads" = 0 ] || [ "$accounts" = 0 ] || [ "$migrations" = 0 ] || [ "$rules" = 0 ] || [ "$copied" != "$listed" ]; then
  echo "INCOMPLETE: do not release on this copy." >&2
  exit 1
fi
echo "Complete: $out"
