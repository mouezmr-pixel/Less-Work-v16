-- ==============================================================================
-- Less Work Architecture & Construction Management Platform (Algeria)
-- Supabase Postgres Migration: 001_app_state.sql
-- Persistent Single-Document Storage with Optimistic Concurrency & Backups
-- ==============================================================================

-- 1. Main Application State Table
CREATE TABLE IF NOT EXISTS app_state (
  id text PRIMARY KEY,
  data jsonb NOT NULL,
  version bigint NOT NULL DEFAULT 1,
  updated_at timestamptz DEFAULT now()
);

-- 2. Backups Table (Max 30 rolling snapshots)
CREATE TABLE IF NOT EXISTS app_state_backups (
  id bigserial PRIMARY KEY,
  data jsonb NOT NULL,
  version bigint NOT NULL,
  created_at timestamptz DEFAULT now()
);

-- Index on created_at for fast descending listing and rotation
CREATE INDEX IF NOT EXISTS idx_app_state_backups_created_at ON app_state_backups (created_at DESC);

-- ==============================================================================
-- Security & Row Level Security (RLS)
-- ==============================================================================

-- Enable RLS on both tables
ALTER TABLE app_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_state_backups ENABLE ROW LEVEL SECURITY;

-- Deny all access to anon and authenticated roles (NO policies exist)
REVOKE ALL ON TABLE app_state FROM anon, authenticated;
REVOKE ALL ON TABLE app_state_backups FROM anon, authenticated;

-- Explicitly GRANT ALL privileges to service_role ONLY
GRANT ALL ON TABLE app_state TO service_role;
GRANT ALL ON TABLE app_state_backups TO service_role;
GRANT USAGE, SELECT ON SEQUENCE app_state_backups_id_seq TO service_role;
