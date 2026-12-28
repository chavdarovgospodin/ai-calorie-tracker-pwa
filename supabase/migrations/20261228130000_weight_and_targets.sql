-- Weight history, goal weight, manual calorie target, and calorie-target history.
-- Apply manually in the Supabase SQL editor BEFORE deploying the matching app code,
-- then mirror the end state into schema.sql.

-- 1. Profile: goal weight + auto/manual calorie target -------------------------
ALTER TABLE user_profiles
  ADD COLUMN IF NOT EXISTS goal_weight DECIMAL(5,2);

ALTER TABLE user_profiles
  ADD COLUMN IF NOT EXISTS calorie_target_mode TEXT NOT NULL DEFAULT 'auto';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_profile_calorie_target_mode'
  ) THEN
    ALTER TABLE user_profiles
      ADD CONSTRAINT chk_profile_calorie_target_mode
      CHECK (calorie_target_mode IN ('auto', 'manual'));
  END IF;
END $$;

-- 2. Weight log: at most one entry per user per day ------------------------------
CREATE TABLE IF NOT EXISTS weight_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  date DATE NOT NULL,
  weight DECIMAL(5,2) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT weight_entries_user_date_unique UNIQUE (user_id, date)
);

CREATE INDEX IF NOT EXISTS idx_weight_entries_user_date
  ON weight_entries (user_id, date DESC);

ALTER TABLE weight_entries ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users own their weight entries" ON weight_entries;
CREATE POLICY "Users own their weight entries"
  ON weight_entries FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- 3. Calorie target history: the base target in effect from `effective_date` on.
--    History/dashboard use the latest row with effective_date <= day, so changing
--    weight/goal/settings no longer rewrites past months.
CREATE TABLE IF NOT EXISTS calorie_target_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  effective_date DATE NOT NULL,
  daily_calorie_target INTEGER NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT calorie_target_history_user_date_unique UNIQUE (user_id, effective_date)
);

ALTER TABLE calorie_target_history ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users own their calorie target history" ON calorie_target_history;
CREATE POLICY "Users own their calorie target history"
  ON calorie_target_history FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- 4. Backfill for existing users -------------------------------------------------
-- The true past targets are unknown, so the CURRENT target becomes the baseline for
-- all past days (same behaviour as before this migration). Its effective_date is
-- 2000-01-01 so it covers every existing entry.
INSERT INTO calorie_target_history (user_id, effective_date, daily_calorie_target)
SELECT user_id, DATE '2000-01-01', daily_calorie_target
FROM user_profiles
ON CONFLICT (user_id, effective_date) DO NOTHING;

-- First weight entry = the profile weight, dated when the profile was last updated.
INSERT INTO weight_entries (user_id, date, weight)
SELECT user_id, COALESCE(updated_at, created_at, now())::date, weight
FROM user_profiles
ON CONFLICT (user_id, date) DO NOTHING;
