-- P29 administrator and session schema; NOT deployed.
BEGIN;
CREATE TABLE IF NOT EXISTS admin_authorities (
 subject_id text PRIMARY KEY CHECK(subject_id ~ '^[-_A-Za-z0-9]{1,128}$'),
 role text NOT NULL CHECK(role IN ('OWNER','REVIEWER','OPERATOR','AUDITOR')),
 enabled boolean NOT NULL DEFAULT false,
 session_not_before_ms bigint NOT NULL DEFAULT 0 CHECK(session_not_before_ms >= 0),
 changed_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS admin_sessions (
 token_hash char(64) PRIMARY KEY CHECK(token_hash ~ '^[0-9a-f]{64}$'),
 subject_id text NOT NULL REFERENCES admin_authorities(subject_id) ON DELETE RESTRICT,
 role text NOT NULL CHECK(role IN ('OWNER','REVIEWER','OPERATOR','AUDITOR')),
 csrf_hash char(64) NOT NULL CHECK(csrf_hash ~ '^[0-9a-f]{64}$'),
 auth_time_ms bigint NOT NULL CHECK(auth_time_ms >= 0),
 expires_at_ms bigint NOT NULL CHECK(expires_at_ms > auth_time_ms),
 revoked_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS admin_sessions_subject_idx ON admin_sessions(subject_id);
CREATE INDEX IF NOT EXISTS admin_sessions_expiry_idx ON admin_sessions(expires_at_ms);
CREATE TABLE IF NOT EXISTS admin_authority_audit (
 audit_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 subject_id text NOT NULL REFERENCES admin_authorities(subject_id) ON DELETE RESTRICT,
 actor_subject_id text NOT NULL,
 previous_role text NOT NULL,
 next_role text NOT NULL,
 previous_enabled boolean NOT NULL,
 next_enabled boolean NOT NULL,
 action text NOT NULL CHECK(action IN ('ROLE_CHANGED','ACCOUNT_DISABLED','ACCOUNT_ENABLED','FORCE_LOGOUT')),
 changed_at timestamptz NOT NULL DEFAULT now()
);
COMMIT;
