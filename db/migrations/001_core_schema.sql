-- Oracle VM-hosted PostgreSQL 15+ target schema. NOT applied to any database.
-- Application encryption of confidential fields is required before writes.
BEGIN;
CREATE TABLE IF NOT EXISTS counsel_cases (
  case_id text PRIMARY KEY CHECK (case_id ~ '^SAJU-[0-9]{1,20}$|^MBTI-[0-9]{1,20}$|^PSY-[0-9]{1,20}$'),
  case_kind text NOT NULL CHECK (case_kind IN ('SAJU','MBTI','PSY')),
  product_code text NOT NULL,
  status text NOT NULL DEFAULT 'RECEIVED' CHECK (status IN ('RECEIVED','PENDING_PAYMENT','PENDING_REVIEW','APPROVED','PROCESSING','READY','CLOSED','CANCELLED','DELETION_PENDING')),
  source_system text NOT NULL,
  source_record_id text,
  subject_ref text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(source_system,source_record_id),
  CHECK ((case_kind='SAJU' AND case_id LIKE 'SAJU-%') OR (case_kind='MBTI' AND case_id LIKE 'MBTI-%') OR (case_kind='PSY' AND case_id LIKE 'PSY-%'))
);
CREATE TABLE IF NOT EXISTS case_secrets (
  case_id text PRIMARY KEY REFERENCES counsel_cases(case_id) ON DELETE CASCADE,
  ciphertext bytea NOT NULL,
  encryption_key_id text NOT NULL,
  encryption_algorithm text NOT NULL DEFAULT 'AES-256-GCM',
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS consent_records (
  consent_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  case_id text NOT NULL REFERENCES counsel_cases(case_id) ON DELETE CASCADE,
  purpose text NOT NULL CHECK (purpose IN ('SERVICE','SMS_NOTICE','PUBLICATION','THIRD_PARTY','CROSS_BORDER')),
  granted boolean NOT NULL,
  policy_version text NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  evidence_ref text,
  CHECK (revoked_at IS NULL OR revoked_at >= recorded_at)
);
CREATE INDEX IF NOT EXISTS consent_case_purpose_idx ON consent_records(case_id,purpose,recorded_at DESC);
CREATE TABLE IF NOT EXISTS workflow_events (
  event_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  case_id text NOT NULL REFERENCES counsel_cases(case_id) ON DELETE CASCADE,
  event_type text NOT NULL,
  event_key text NOT NULL UNIQUE,
  event_payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  occurred_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS workflow_case_idx ON workflow_events(case_id,occurred_at);
CREATE TABLE IF NOT EXISTS delivery_outbox (
  delivery_key text PRIMARY KEY,
  case_id text NOT NULL REFERENCES counsel_cases(case_id) ON DELETE CASCADE,
  event_type text NOT NULL CHECK (event_type IN ('INTAKE','RESULT_READY','ADMIN_NOTICE')),
  channel text NOT NULL CHECK (channel IN ('EMAIL','SMS')),
  status text NOT NULL DEFAULT 'READY' CHECK (status IN ('READY','CLAIMED','SENT','FAILED','UNKNOWN','CANCELLED')),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  provider_message_id text,
  claimed_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(case_id,event_type,channel),
  CHECK ((status <> 'CLAIMED') OR claimed_at IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS delivery_status_idx ON delivery_outbox(status,created_at);
CREATE TABLE IF NOT EXISTS stored_documents (
  document_id uuid PRIMARY KEY,
  case_id text NOT NULL REFERENCES counsel_cases(case_id) ON DELETE CASCADE,
  document_kind text NOT NULL CHECK (document_kind IN ('REPORT_PDF','CONSENT_EVIDENCE','OTHER')),
  object_storage_key text NOT NULL UNIQUE,
  sha256_hex char(64) NOT NULL CHECK (sha256_hex ~ '^[0-9a-f]{64}$'),
  approved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS audit_events (
  audit_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  case_id text REFERENCES counsel_cases(case_id) ON DELETE SET NULL,
  actor_type text NOT NULL,
  action text NOT NULL,
  result text NOT NULL,
  occurred_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS retention_queue (
  case_id text PRIMARY KEY REFERENCES counsel_cases(case_id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  hold_reason text,
  deleted_at timestamptz,
  last_checked_at timestamptz
);
COMMIT;
