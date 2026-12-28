'use client';

import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import OnboardingSteps from '@/components/OnboardingSteps';
import { createClient } from '@/lib/supabase/client';
import { calculateFromProfile } from '@/lib/calculations';
import { recordCalorieTarget } from '@/lib/targets';
import type { UserProfile } from '@/lib/types';
import { useLocale } from '@/lib/locale-context';

type OnboardingData = Pick<
  UserProfile,
  'age' | 'weight' | 'height' | 'gender' | 'activity_level' | 'goal'
>;

export default function OnboardingPage() {
  const router = useRouter();
  const { t } = useLocale();

  async function handleComplete(data: OnboardingData) {
    const supabase = createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      toast.error(t.notAuthenticated);
      router.push('/login');
      return;
    }

    const daily_calorie_target = calculateFromProfile(data);

    const { error } = await supabase.from('user_profiles').upsert(
      {
        user_id: user.id,
        ...data,
        daily_calorie_target,
        onboarding_completed: true,
      },
      { onConflict: 'user_id' },
    );

    if (error) {
      toast.error(t.failedToSaveProfile + ': ' + error.message);
    } else {
      // Seed the weight log and the target history with the onboarding values.
      const today = new Date().toLocaleDateString('en-CA');
      await Promise.all([
        supabase
          .from('weight_entries')
          .upsert(
            { user_id: user.id, date: today, weight: data.weight },
            { onConflict: 'user_id,date' },
          ),
        recordCalorieTarget(supabase, user.id, daily_calorie_target).catch(
          (e) => console.error('Failed to record calorie target:', e),
        ),
      ]);
      // Mirror the flag into the JWT so the proxy can skip the profile read.
      await supabase.auth.updateUser({ data: { onboarding_completed: true } });
      toast.success(t.profileSaved);
      router.push('/');
      router.refresh();
    }
  }

  return <OnboardingSteps onComplete={handleComplete} />;
}
