'use client';

import { queryOptions, useQuery } from '@tanstack/react-query';
import type { PostgrestError } from '@supabase/supabase-js';
import { createClient } from '@/lib/supabase/client';
import type { UserProfile } from '@/lib/types';

/**
 * Unwraps a Supabase response inside a React Query `queryFn`: throws on error so
 * React Query marks the query as failed (retry + global error toast in providers.tsx)
 * instead of silently rendering an empty state.
 */
export function unwrap<T>({
  data,
  error,
}: {
  data: T;
  error: PostgrestError | null;
}): T {
  if (error) throw error;
  return data;
}

const supabase = createClient();

export const userQuery = queryOptions({
  queryKey: ['user'],
  staleTime: Infinity,
  queryFn: async () => {
    const {
      data: { user },
      error,
    } = await supabase.auth.getUser();
    if (error) throw error;
    return user;
  },
});

/** Always the FULL profile row — never select a subset under this key. */
export const profileQuery = (userId: string | undefined) =>
  queryOptions({
    queryKey: ['profile', userId],
    staleTime: Infinity,
    enabled: !!userId,
    queryFn: async (): Promise<UserProfile | null> =>
      unwrap(
        await supabase
          .from('user_profiles')
          .select('*')
          .eq('user_id', userId!)
          .maybeSingle(),
      ),
  });

export function useUser() {
  return useQuery(userQuery);
}

export function useProfile() {
  const { data: user } = useUser();
  return useQuery(profileQuery(user?.id));
}
