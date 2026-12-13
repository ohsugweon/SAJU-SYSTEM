-- P4 PostgreSQL workflow metadata only. Not deployed; no health narratives or test answers.
BEGIN;
CREATE TABLE IF NOT EXISTS mbti_assessment_tracking (
  case_id text PRIMARY KEY REFERENCES counsel_cases(case_id) ON DELETE RESTRICT,
  state text NOT NULL DEFAULT 'RECEIVED'
    CHECK(state IN ('RECEIVED','LINK_READY','LINK_SENT','RESULT_PENDING','RESULT_REVIEW','RESULT_READY','CANCELLED')),
  provider_code text NOT NULL,
  provider_permission_ref text,
  external_ref_ciphertext bytea,
  last_reviewed_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public_counseling_tracking (
  case_id text PRIMARY KEY REFERENCES counsel_cases(case_id) ON DELETE RESTRICT,
  state text NOT NULL DEFAULT 'PRIVATE_RECEIVED'
    CHECK(state IN ('PRIVATE_RECEIVED','CONSENT_REVIEW','REDACTION_REVIEW','PUBLIC_APPROVED','PUBLIC','WITHDRAWN','REJECTED')),
  consent_version text,
  approved_artifact_ref text,
  reviewer_ref text,
  redaction_approved_at timestamptz,
  safety_reviewed_at timestamptz,
  published_at timestamptz,
  withdrawn_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (state NOT IN ('PUBLIC_APPROVED','PUBLIC') OR
    (consent_version IS NOT NULL AND approved_artifact_ref IS NOT NULL AND reviewer_ref IS NOT NULL
     AND redaction_approved_at IS NOT NULL AND safety_reviewed_at IS NOT NULL)),
  CHECK (state <> 'WITHDRAWN' OR withdrawn_at IS NOT NULL)
);
COMMIT;
