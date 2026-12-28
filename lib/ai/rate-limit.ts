import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';

/** Max AI analyses per user in a rolling 24h window (food + activity combined). */
export const AI_DAILY_LIMIT = 100;

export type AiEndpoint = 'analyze-food' | 'analyze-activity';

/**
 * Rolling-window rate limit backed by the `ai_requests` table (RLS: own rows only).
 * Records the request when allowed. Fails OPEN on DB errors (e.g. migration not applied
 * yet) so a limiter problem never takes the AI features down — it is logged instead.
 */
export async function checkAndRecordAiRequest(
  supabase: SupabaseClient,
  userId: string,
  endpoint: AiEndpoint,
): Promise<{ allowed: boolean }> {
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

  const { count, error } = await supabase
    .from('ai_requests')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', userId)
    .gte('created_at', since);

  if (error) {
    console.error('AI rate limit check failed (failing open):', error.message);
    return { allowed: true };
  }
  if ((count ?? 0) >= AI_DAILY_LIMIT) return { allowed: false };

  const { error: insertError } = await supabase
    .from('ai_requests')
    .insert({ user_id: userId, endpoint });
  if (insertError) {
    console.error('AI rate limit record failed:', insertError.message);
  }
  return { allowed: true };
}
