-- Rate limiting for the AI endpoints (/api/analyze-food, /api/analyze-activity).
-- One row per AI request; the API route counts the caller's rows in the last 24h
-- (lib/ai/rate-limit.ts, AI_DAILY_LIMIT) before calling Gemini.
--
-- RLS: users can only INSERT and SELECT their own rows. There is deliberately NO
-- update/delete policy — otherwise a user could wipe their rows to reset the limit.
-- Apply manually in the Supabase SQL editor, then mirror into schema.sql.

CREATE TABLE IF NOT EXISTS ai_requests (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  endpoint TEXT NOT NULL CHECK (endpoint IN ('analyze-food', 'analyze-activity')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ai_requests_user_created
  ON ai_requests (user_id, created_at DESC);

ALTER TABLE ai_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users read their own AI requests" ON ai_requests;
CREATE POLICY "Users read their own AI requests"
  ON ai_requests FOR SELECT USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users insert their own AI requests" ON ai_requests;
CREATE POLICY "Users insert their own AI requests"
  ON ai_requests FOR INSERT WITH CHECK (auth.uid() = user_id);
