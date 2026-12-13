-- P31 synthetic-tested transient login state, no real login deployment.
BEGIN;
CREATE TABLE IF NOT EXISTS admin_oidc_states(
 state_hash char(64) PRIMARY KEY CHECK(state_hash ~ '^[0-9a-f]{64}$'),
 nonce text NOT NULL CHECK(length(nonce) BETWEEN 24 AND 128),
 code_verifier text NOT NULL CHECK(length(code_verifier) BETWEEN 43 AND 128),
 browser_hash char(64) NOT NULL CHECK(browser_hash ~ '^[0-9a-f]{64}$'),
 expires_at_ms bigint NOT NULL CHECK(expires_at_ms>0),
 consumed_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS admin_oidc_state_expiry_idx ON admin_oidc_states(expires_at_ms);
CREATE TABLE IF NOT EXISTS admin_login_audit(
 event_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 event_type text NOT NULL CHECK(event_type IN ('START','CONSUMED','REJECTED','LOGOUT')),
 state_hash char(64) CHECK(state_hash IS NULL OR state_hash ~ '^[0-9a-f]{64}$'),
 occurred_at timestamptz NOT NULL DEFAULT now()
);
COMMIT;