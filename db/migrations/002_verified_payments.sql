-- Proposed PostgreSQL payment verification evidence for P2. Not applied.
-- Verification must be entered only by a trusted bank-reconciliation process or authorized administrator.
BEGIN;
CREATE TABLE IF NOT EXISTS verified_payments (
 case_id text PRIMARY KEY REFERENCES counsel_cases(case_id) ON DELETE RESTRICT,
 amount_krw integer NOT NULL CHECK (amount_krw > 0),
 status text NOT NULL CHECK (status IN ('PENDING','VERIFIED','REVOKED','REFUNDED')),
 verified_by text,
 verified_at timestamptz,
 evidence_ref text,
 updated_at timestamptz NOT NULL DEFAULT NOW(),
 CHECK (status <> 'VERIFIED' OR (verified_by IS NOT NULL AND verified_at IS NOT NULL AND evidence_ref IS NOT NULL))
);
COMMIT;
