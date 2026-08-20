-- Apply on the Postgres server immediately before the controlled integration test.
-- Do not grant this table to the general read-only application role.

BEGIN;

CREATE TABLE IF NOT EXISTS komentatory.generated_messages (
  id BIGSERIAL PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  instagram_profile_id TEXT NOT NULL,
  mailing_id TEXT NOT NULL,
  recipient_id TEXT NOT NULL,
  base_id TEXT NOT NULL,
  username TEXT NOT NULL,
  profile_url TEXT NOT NULL,
  first_message_template_id TEXT NOT NULL,
  generated_message_text TEXT,
  generation_status TEXT NOT NULL,
  generation_error TEXT,
  n8n_response JSONB NOT NULL DEFAULT '{}'::jsonb,
  dry_run_safe BOOLEAN NOT NULL DEFAULT TRUE,
  review_status TEXT NOT NULL DEFAULT 'pending',
  send_status TEXT NOT NULL DEFAULT 'not_ready',
  sent_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL,
  generated_at TIMESTAMPTZ,
  UNIQUE (workspace_id, instagram_profile_id, recipient_id),
  CHECK (review_status IN ('pending', 'approved', 'excluded')),
  CHECK (send_status IN ('not_ready', 'pending_review', 'approved', 'sending', 'sent', 'failed'))
);

CREATE INDEX IF NOT EXISTS generated_messages_mailing_idx
  ON komentatory.generated_messages (workspace_id, instagram_profile_id, mailing_id, updated_at DESC);

CREATE INDEX IF NOT EXISTS generated_messages_username_idx
  ON komentatory.generated_messages (workspace_id, instagram_profile_id, username, updated_at DESC);

COMMIT;

-- Grant only after the restricted writer role has been created separately:
-- GRANT SELECT, INSERT, UPDATE ON komentatory.generated_messages TO rassilka_generated_messages;
-- GRANT USAGE, SELECT ON SEQUENCE komentatory.generated_messages_id_seq TO rassilka_generated_messages;
