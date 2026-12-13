-- P15: authenticated relay receipts, no personal content or secrets.
-- Not deployed. The signing key belongs exclusively in an external secret manager.
BEGIN;
CREATE TABLE IF NOT EXISTS make_relay_receipts (
 receipt_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 case_id text NOT NULL REFERENCES counsel_cases(case_id) ON DELETE RESTRICT,
 stage text NOT NULL CHECK(stage IN ('INTAKE','CALCULATION','AI_REVIEW','PDF_CREATED')),
 scenario_id integer NOT NULL,
 execution_id bigint NOT NULL CHECK(execution_id>0),
 nonce_hash char(64) NOT NULL UNIQUE CHECK(nonce_hash ~ '^[0-9a-f]{64}$'),
 receipt_digest char(64) NOT NULL CHECK(receipt_digest ~ '^[0-9a-f]{64}$'),
 received_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(case_id,stage),
 UNIQUE(scenario_id,execution_id)
);
COMMIT;
