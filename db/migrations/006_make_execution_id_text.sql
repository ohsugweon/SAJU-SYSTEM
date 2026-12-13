-- P18 versioned migration: preserve legacy numeric Make execution IDs while
-- supporting canonical 32-lowercase-hex opaque IDs returned by the Make connector.
-- OFFLINE schema migration only: take a backup and test rollback before production.
BEGIN;
ALTER TABLE make_relay_receipts
  DROP CONSTRAINT IF EXISTS make_relay_receipts_execution_id_check;
ALTER TABLE make_relay_receipts
  ALTER COLUMN execution_id TYPE text USING execution_id::text;
ALTER TABLE make_relay_receipts
  ADD CONSTRAINT make_relay_receipts_execution_id_valid
  CHECK (execution_id ~ '^[0-9a-f]{32}$' OR execution_id ~ '^[1-9][0-9]{0,18}$');
COMMIT;
