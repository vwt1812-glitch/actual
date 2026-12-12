#!/bin/bash
set -euo pipefail
umask 077
root="${1:?portal root required}"
target="${PORTAL_BACKUP_TARGET:?private backup target required}"
root="$(realpath "$root")"
test -d "$root/shared/data"
release="$(readlink -f "$root/current")"
test -f "$release/compose.production.yaml"
mkdir -p "$root/shared/data/backup-staging" "$root/shared/backups" "$root/shared/ops-secrets/gnupg"
chmod 700 "$root/shared/ops-secrets/gnupg"
exec 9>"$root/shared/ops-secrets/backup.lock"
flock -n 9
docker compose --project-name ag-finance-portal --env-file "$root/shared/runtime.env" -f "$release/compose.production.yaml" exec -T -e PORTAL_BACKUP_DIR=/data/backup-staging portal node scripts/backup.ts
snapshot="$(find "$root/shared/data/backup-staging" -maxdepth 1 -type f -name 'portal-*.sqlite' -printf '%T@ %p\n' | sort -nr | head -n 1 | cut -d' ' -f2-)"
test -n "$snapshot"
stamp="$(date -u +%Y%m%dT%H%M%SZ)"
encrypted="$root/shared/backups/portal-$stamp.tar.gpg"
tar -C "$root/shared" -cf - "data/backup-staging/$(basename "$snapshot")" config.json mail |
  gpg --homedir "$root/shared/ops-secrets/gnupg" --batch --yes --pinentry-mode loopback --passphrase-file "$root/shared/ops-secrets/backup-passphrase" --symmetric --cipher-algo AES256 --output "$encrypted"
test -s "$encrypted"
# Only this script's staging snapshots are removed, never the active database.
find "$root/shared/data/backup-staging" -maxdepth 1 -type f -name 'portal-*.sqlite' -delete
ssh -F /dev/null -i "$root/shared/ops-secrets/backup-upload-key" -o IdentitiesOnly=yes -o BatchMode=yes -o StrictHostKeyChecking=yes -o UserKnownHostsFile="$root/shared/ops-secrets/vserver-known_hosts" -o ConnectTimeout=15 "$target" < "$encrypted"
find "$root/shared/backups" -maxdepth 1 -type f -name 'portal-*.tar.gpg' -mtime +30 -delete
printf 'Encrypted local and off-device backup completed.\n'
