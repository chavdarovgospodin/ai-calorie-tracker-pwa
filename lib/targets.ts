'use client';

import {
  queryOptions,
  useQuery,
  type QueryClient,
} from '@tanstack/react-query';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createClient } from '@/lib/supabase/client';
import { calculateFromProfile } from '@/lib/calculations';
import { unwrap, useUser } from '@/lib/queries';
import type {
  CalorieTargetHistoryEntry,
  UserProfile,
  WeightEntry,
} from '@/lib/types';

const supabase = createClient();

const today = () => new Date().toLocaleDateString('en-CA');

// ---------------------------------------------------------------------------
// Queries
// ---------------------------------------------------------------------------

export const weightEntriesQuery = (userId: string | undefined) =>
  queryOptions({
    queryKey: ['weight_entries', userId],
    enabled: !!userId,
    queryFn: async (): Promise<WeightEntry[]> =>
      unwrap(
        await supabase
          .from('weight_entries')
          .select('*')
          .eq('user_id', userId!)
          .order('date', { ascending: true }),
      ) ?? [],
  });

export const calorieTargetsQuery = (userId: string | undefined) =>
  queryOptions({
    queryKey: ['calorie_targets', userId],
    enabled: !!userId,
    staleTime: Infinity,
    queryFn: async (): Promise<CalorieTargetHistoryEntry[]> =>
      unwrap(
        await supabase
          .from('calorie_target_history')
          .select('effective_date, daily_calorie_target')
          .eq('user_id', userId!)
          .order('effective_date', { ascending: true }),
      ) ?? [],
  });

export function useWeightEntries() {
  const { data: user } = useUser();
  return useQuery(weightEntriesQuery(user?.id));
}

export function useCalorieTargets() {
  const { data: user } = useUser();
  return useQuery(calorieTargetsQuery(user?.id));
}

/**
 * Base calorie target in effect on `date`: the latest history row with
 * effective_date <= date. Falls back to the current profile target when there is
 * no history yet (or for days before the first row).
 */
export function targetForDate(
  history: CalorieTargetHistoryEntry[] | undefined,
  date: string,
  fallback: number,
): number {
  let target: number | undefined;
  for (const row of history ?? []) {
    if (row.effective_date <= date) target = row.daily_calorie_target;
    else break;
  }
  return target ?? fallback;
}

// ---------------------------------------------------------------------------
// Writes — every change of the base target also records a history row, so past
// days keep the target that was in effect at the time.
// ---------------------------------------------------------------------------

export async function recordCalorieTarget(
  client: SupabaseClient,
  userId: string,
  dailyCalorieTarget: number,
) {
  const { error } = await client.from('calorie_target_history').upsert(
    {
      user_id: userId,
      effective_date: today(),
      daily_calorie_target: dailyCalorieTarget,
    },
    { onConflict: 'user_id,effective_date' },
  );
  if (error) throw error;
}

/**
 * After the weight log changes: profile.weight = latest logged weight, and in
 * 'auto' mode the calorie target is recalculated from it.
 * Returns the new target and whether it changed.
 */
export async function syncProfileWithLatestWeight(
  client: SupabaseClient,
  profile: UserProfile,
): Promise<{ target: number; changed: boolean }> {
  const latest = unwrap(
    await client
      .from('weight_entries')
      .select('weight')
      .eq('user_id', profile.user_id)
      .order('date', { ascending: false })
      .limit(1)
      .maybeSingle(),
  );
  const weight = latest ? Number(latest.weight) : profile.weight;
  const target =
    profile.calorie_target_mode === 'auto'
      ? calculateFromProfile({ ...profile, weight })
      : profile.daily_calorie_target;

  const { error } = await client
    .from('user_profiles')
    .update({ weight, daily_calorie_target: target })
    .eq('user_id', profile.user_id);
  if (error) throw error;

  const changed = target !== profile.daily_calorie_target;
  if (changed) await recordCalorieTarget(client, profile.user_id, target);
  return { target, changed };
}

/** Invalidate everything derived from weight / calorie targets. */
export function invalidateTargets(qc: QueryClient, userId: string) {
  qc.invalidateQueries({ queryKey: ['profile', userId] });
  qc.invalidateQueries({ queryKey: ['weight_entries', userId] });
  qc.invalidateQueries({ queryKey: ['calorie_targets', userId] });
  qc.invalidateQueries({ queryKey: ['history'] });
}
