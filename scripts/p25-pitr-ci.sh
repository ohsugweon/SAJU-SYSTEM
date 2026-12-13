#!/usr/bin/env bash
# P25 CI ONLY. Disposable PostgreSQL 16 physical basebackup + archived WAL PITR.
set -euo pipefail
if [[ "$P25_SYNTHETIC_ONLY" != "1" || "$GITHUB_ACTIONS" != "true" ]]; then
  echo "P25_CI_ONLY" >&2; exit 2
fi
umask 077
work="$(mktemp -d)"
chmod 755 "$work" # permit container postgres UID to traverse CI-only mount
source_name="p25-src-$GITHUB_RUN_ID"
restore_name="p25-restore-$GITHUB_RUN_ID"
cleanup() {
  docker rm -f "$source_name" "$restore_name" >/dev/null 2>&1 || true
  sudo rm -rf "$work"
}
trap cleanup EXIT
mkdir -p "$work"/{source,wal,backup,restored}
chmod 777 "$work/wal" "$work/backup"
docker run -d --name "$source_name" \
 -e POSTGRES_PASSWORD=synthetic_p25_password \
 -v "$work/source:/var/lib/postgresql/data" \
 -v "$work/wal:/walarchive" \
 -v "$work/backup:/p25backup" \
 postgres:16 \
 -c wal_level=replica -c archive_mode=on -c archive_timeout=1s \
 -c max_wal_senders=8 \
 -c "archive_command=test ! -f /walarchive/%f && cp %p /walarchive/%f" >/dev/null
for attempt in $(seq 1 90); do
 if docker exec "$source_name" pg_isready -U postgres -q >/dev/null 2>&1; then break; fi
 sleep 1
done
docker exec "$source_name" psql -X -v ON_ERROR_STOP=1 -U postgres -d postgres -c 'SELECT 1' >/dev/null
docker cp db/migrations/001_core_schema.sql "$source_name":/tmp/p25_schema.sql
docker exec "$source_name" psql -X -v ON_ERROR_STOP=1 -U postgres -d postgres -f /tmp/p25_schema.sql >/dev/null
docker exec "$source_name" psql -X -v ON_ERROR_STOP=1 -U postgres -d postgres -c \
 "INSERT INTO counsel_cases(case_id,case_kind,product_code,status,source_system,source_record_id,subject_ref)
  VALUES('SAJU-250001','SAJU','FREE_BASIC','RECEIVED','P25_SYNTHETIC','pre','synthetic')" >/dev/null
docker exec -e PGPASSWORD=synthetic_p25_password "$source_name" \
 pg_basebackup -h 127.0.0.1 -U postgres -D /p25backup/base \
 -Fp -Xs --checkpoint=fast >/dev/null
docker exec "$source_name" psql -X -v ON_ERROR_STOP=1 -U postgres -d postgres \
 -c "SELECT pg_create_restore_point('p25_before_second_case')" >/dev/null
docker exec "$source_name" psql -X -v ON_ERROR_STOP=1 -U postgres -d postgres -c \
 "INSERT INTO counsel_cases(case_id,case_kind,product_code,status,source_system,source_record_id,subject_ref)
  VALUES('SAJU-250002','SAJU','FREE_BASIC','RECEIVED','P25_SYNTHETIC','post','synthetic')" >/dev/null
wal_file="$(docker exec "$source_name" psql -X -A -t -U postgres -d postgres -c \
 "SELECT pg_walfile_name(pg_current_wal_lsn())" | tr -d '\r\n')"
docker exec "$source_name" psql -X -v ON_ERROR_STOP=1 -U postgres -d postgres \
 -c 'SELECT pg_switch_wal()' >/dev/null
for attempt in $(seq 1 60); do
 if [[ -f "$work/wal/$wal_file" ]]; then break; fi
 sleep 1
done
test -s "$work/wal/$wal_file"
docker stop -t 30 "$source_name" >/dev/null
sudo cp -a "$work/backup/base/." "$work/restored/"
printf "%s\n" \
 "restore_command = 'cp /walarchive/%f %p'" \
 "recovery_target_name = 'p25_before_second_case'" \
 "recovery_target_action = 'promote'" | sudo tee -a "$work/restored/postgresql.auto.conf" >/dev/null
sudo touch "$work/restored/recovery.signal"
docker run -d --name "$restore_name" \
 -e POSTGRES_PASSWORD=synthetic_p25_password \
 -v "$work/restored:/var/lib/postgresql/data" \
 -v "$work/wal:/walarchive:ro" \
 postgres:16 >/dev/null
for attempt in $(seq 1 90); do
 if docker exec "$restore_name" pg_isready -U postgres -q >/dev/null 2>&1; then break; fi
 sleep 1
done
for attempt in $(seq 1 30); do
 if [[ "$(docker exec "$restore_name" psql -X -A -t -U postgres -d postgres \
  -c "SELECT count(*) FROM counsel_cases WHERE source_system='P25_SYNTHETIC'" 2>/dev/null | tr -d '\r\n')" == "1" ]]; then break; fi
 sleep 1
done
count="$(docker exec "$restore_name" psql -X -A -t -U postgres -d postgres \
 -c "SELECT count(*) FROM counsel_cases WHERE source_system='P25_SYNTHETIC'" | tr -d '\r\n')"
pre="$(docker exec "$restore_name" psql -X -A -t -U postgres -d postgres \
 -c "SELECT count(*) FROM counsel_cases WHERE case_id='SAJU-250001'" | tr -d '\r\n')"
post="$(docker exec "$restore_name" psql -X -A -t -U postgres -d postgres \
 -c "SELECT count(*) FROM counsel_cases WHERE case_id='SAJU-250002'" | tr -d '\r\n')"
recovery="$(docker exec "$restore_name" psql -X -A -t -U postgres -d postgres \
 -c 'SELECT pg_is_in_recovery()' | tr -d '\r\n')"
test "$count" = "1" && test "$pre" = "1" && test "$post" = "0" && test "$recovery" = "f"
echo "P25_PITR_VERIFIED source_pre=1 restored_post=0 recovered=promoted customer_messages=0"
