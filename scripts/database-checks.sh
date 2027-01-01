#!/usr/bin/env bash
# Runs every supabase/checks/*.check.* on an empty local stack of its own, and removes that stack afterwards.
# The checks name the stack (project "taraville-checks", API port 57921), so it never meets the sample stacks on 5432x.
# Needs Docker, the Supabase CLI and the app's packages: bash scripts/database-checks.sh
set -euo pipefail
cd "$(dirname "$0")/.."

stack=taraville-checks
if [ -n "$(docker ps -aq --filter "name=_$stack\$")$(docker volume ls -q --filter "name=_$stack\$")" ]; then
  echo "A stack named $stack is already on this machine. If nobody needs it: supabase stop --no-backup --project-id $stack" >&2
  exit 1
fi

folder=$(mktemp -d)
trap 'supabase stop --no-backup --workdir "$folder" >/dev/null 2>&1 || true; rm -rf "$folder"' EXIT
mkdir "$folder/supabase"
cp -R supabase/migrations "$folder/supabase/"
sed -E "s/^project_id = .*/project_id = \"$stack\"/; s/= 5432([0-9])/= 5792\1/" supabase/config.toml >"$folder/supabase/config.toml"
docker pull -q node:22-alpine >/dev/null & # three checks run inside the stack's own network
supabase start --workdir "$folder" -x studio,imgproxy,logflare,vector,edge-runtime,postgres-meta,supavisor,realtime,mailpit >"$folder/start.log" 2>&1 ||
  { tail -20 "$folder/start.log" >&2; exit 1; }
wait

query() { docker exec -i "supabase_db_$stack" psql -U postgres -X -q -v ON_ERROR_STOP=1; }
# Not every check undoes its own data, and the next one counts on an empty database.
undone() { { echo 'begin;'; cat "$1"; printf '\nrollback;\n'; } | query; }
query <supabase/checks/pilot-privacy-local-fixtures.sql

passed=0 failed=0
check() { # a check that fails does not stop the others
  if "$@" >"$folder/out.log" 2>&1; then
    passed=$((passed + 1))
  else
    failed=$((failed + 1))
    echo "::error file=${*: -1}::This check failed"
    tail -25 "$folder/out.log"
  fi
}
for file in supabase/checks/*.check.mts; do check node "$file"; done # first: pilot-privacy-evidence reads what pilot-live-http leaves
for file in supabase/checks/*.check.sql; do check undone "$file"; done
echo "$passed passed, $failed failed"
[ "$failed" = 0 ] && [ "$passed" -gt 0 ]
