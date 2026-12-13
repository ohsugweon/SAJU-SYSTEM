-- P13 internal PDF evidence review records. Not applied outside ephemeral CI.
BEGIN;
CREATE TABLE IF NOT EXISTS report_review_events (
  review_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  case_id text NOT NULL REFERENCES counsel_cases(case_id) ON DELETE RESTRICT,
  document_id uuid NOT NULL UNIQUE REFERENCES stored_documents(document_id) ON DELETE RESTRICT,
  reviewer_ref text NOT NULL,
  verified_sha256 char(64) NOT NULL CHECK (verified_sha256 ~ '^[0-9a-f]{64}$'),
  reviewed_at timestamptz NOT NULL DEFAULT NOW()
);
COMMIT;
