'use client';

import { useState, useEffect, useMemo, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Plus, Zap } from 'lucide-react';
import { toast } from 'sonner';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { createClient } from '@/lib/supabase/client';
import { saveLastUser } from '@/lib/lastUser';
import CalorieRing from '@/components/CalorieRing';
import MacroBar from '@/components/MacroBar';
import FiberBar from '@/components/FiberBar';
import { getFiberTarget, getMacroTargets } from '@/lib/calculations';
import { targetForDate, useCalorieTargets } from '@/lib/targets';
import FoodCard from '@/components/FoodCard';
import ActivityCard from '@/components/ActivityCard';
import DateNav from '@/components/DateNav';
import ProfileSheet from '@/components/ProfileSheet';
import WaterSection from '@/components/WaterSection';
import FoodDetailSheet from '@/components/FoodDetailSheet';
import ActivityDetailSheet from '@/components/ActivityDetailSheet';
import type { FoodEntry, ActivityEntry } from '@/lib/types';
import { useProfile, useUser } from '@/lib/queries';
import { useLocale } from '@/lib/locale-context';
import { invalidateDayData } from '@/lib/query-keys';

export default function DashboardPage() {
  return (
    <Suspense
      fallback={
        <div className="p-4">
          <div className="w-[220px] h-[220px] rounded-full bg-[#111118] animate-pulse mx-auto mt-20" />
        </div>
      }
    >
      <Dashboard />
    </Suspense>
  );
}

function Dashboard() {
  const { t } = useLocale();
  const router = useRouter();
  const searchParams = useSearchParams();
  const today = new Date().toLocaleDateString('en-CA');
  const [date, setDate] = useState(searchParams.get('date') ?? today);
  const [profileOpen, setProfileOpen] = useState(false);
  const [selectedFood, setSelectedFood] = useState<FoodEntry | null>(null);
  const [selectedActivity, setSelectedActivity] =
    useState<ActivityEntry | null>(null);
  const [openInEdit, setOpenInEdit] = useState(false);

  function openFood(entry: FoodEntry, edit = false) {
    setOpenInEdit(edit);
    setSelectedFood(entry);
  }
  function openActivity(entry: ActivityEntry, edit = false) {
    setOpenInEdit(edit);
    setSelectedActivity(entry);
  }

  // Follow ?date= changes (e.g. History → day) by adjusting state during render,
  // not in an effect (https://react.dev/learn/you-might-not-need-an-effect).
  const dateParam = searchParams.get('date');
  const [prevDateParam, setPrevDateParam] = useState(dateParam);
  if (dateParam !== prevDateParam) {
    setPrevDateParam(dateParam);
    if (dateParam) setDate(dateParam);
  }

  const supabase = useMemo(() => createClient(), []);
  const queryClient = useQueryClient();

  // Save last user from OAuth callback params
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const cbEmail = params.get('cb_email');
    const cbProvider = params.get('cb_provider');
    if (cbEmail) {
      saveLastUser(cbEmail, (cbProvider as 'google' | 'email') ?? 'google');
      window.history.replaceState({}, '', '/');
    }
  }, []);

  const { data: user } = useUser();

  const { data: profile } = useProfile();
  const { data: calorieTargets } = useCalorieTargets();

  const { data: foodEntries = [], isLoading: foodLoading } = useQuery<
    FoodEntry[]
  >({
    queryKey: ['food_entries', date, user?.id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('food_entries')
        .select('*')
        .eq('user_id', user!.id)
        .eq('date', date)
        .order('created_at', { ascending: true });
      if (error) throw error;
      return data ?? [];
    },
    enabled: !!user,
  });

  const { data: activityEntries = [], isLoading: activityLoading } = useQuery<
    ActivityEntry[]
  >({
    queryKey: ['activity_entries', date, user?.id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('activity_entries')
        .select('*')
        .eq('user_id', user!.id)
        .eq('date', date)
        .order('created_at', { ascending: true });
      if (error) throw error;
      return data ?? [];
    },
    enabled: !!user,
  });

  const { data: earliestDate } = useQuery<string | null>({
    queryKey: ['earliest_date', user?.id],
    queryFn: async () => {
      const [foodRes, activityRes, waterRes] = await Promise.all([
        supabase
          .from('food_entries')
          .select('date')
          .eq('user_id', user!.id)
          .order('date', { ascending: true })
          .limit(1)
          .maybeSingle(),
        supabase
          .from('activity_entries')
          .select('date')
          .eq('user_id', user!.id)
          .order('date', { ascending: true })
          .limit(1)
          .maybeSingle(),
        supabase
          .from('water_entries')
          .select('date')
          .eq('user_id', user!.id)
          .order('date', { ascending: true })
          .limit(1)
          .maybeSingle(),
      ]);
      for (const res of [foodRes, activityRes, waterRes]) {
        if (res.error) throw res.error;
      }
      const dates = [
        foodRes.data?.date,
        activityRes.data?.date,
        waterRes.data?.date,
      ].filter(Boolean) as string[];
      return dates.length > 0 ? dates.sort()[0] : null;
    },
    enabled: !!user,
  });

  async function handleDeleteFood(id: string) {
    const { error } = await supabase.from('food_entries').delete().eq('id', id);
    if (error) {
      toast.error(t.failedToDelete);
    } else {
      invalidateDayData(queryClient, 'food_entries', date);
      toast.success(t.entryDeleted);
    }
  }

  async function handleDeleteActivity(id: string) {
    const { error } = await supabase
      .from('activity_entries')
      .delete()
      .eq('id', id);
    if (error) {
      toast.error(t.failedToDeleteActivity);
    } else {
      invalidateDayData(queryClient, 'activity_entries', date);
      toast.success(t.activityDeleted);
    }
  }

  const isLoading = foodLoading || activityLoading || profile === undefined;

  const totalCalories = foodEntries.reduce((sum, e) => sum + e.calories, 0);
  const totalProtein = foodEntries.reduce(
    (sum, e) => sum + (e.protein ?? 0),
    0,
  );
  const totalCarbs = foodEntries.reduce((sum, e) => sum + (e.carbs ?? 0), 0);
  const totalFat = foodEntries.reduce((sum, e) => sum + (e.fat ?? 0), 0);
  const totalFiber = foodEntries.reduce((sum, e) => sum + (e.fiber ?? 0), 0);
  const totalBurned = activityEntries.reduce(
    (sum, e) => sum + e.calories_burned,
    0,
  );

  // Target in effect on the selected day (history), not today's target.
  const baseTarget = targetForDate(
    calorieTargets,
    date,
    profile?.daily_calorie_target ?? 2000,
  );
  const target = baseTarget + totalBurned;
  const macroTargets = profile
    ? getMacroTargets({
        baseCalories: baseTarget,
        burnedCalories: totalBurned,
        weight: profile.weight,
        height: profile.height,
        age: profile.age,
        gender: profile.gender,
        goal: profile.goal,
      })
    : { protein: 0, carbs: 0, fat: 0 };
  const proteinTarget = macroTargets.protein;
  const carbsTarget = macroTargets.carbs;
  const fatTarget = macroTargets.fat;
  const fiberTarget = getFiberTarget(baseTarget);

  const userEmail = user?.email ?? '';
  const avatarLetter = userEmail ? userEmail[0].toUpperCase() : '?';
  const avatarUrl = profile?.avatar_url ?? null;

  return (
    <>
      <div className="p-4">
        {/* Top bar */}
        <div className="flex items-center justify-between mb-6 pt-2">
          <DateNav
            date={date}
            onChange={setDate}
            earliestDate={earliestDate ?? today}
          />
          <button
            onClick={() => setProfileOpen(true)}
            className="w-9 h-9 rounded-full bg-indigo-600 flex items-center justify-center text-sm font-bold text-white hover:bg-indigo-500 transition-colors overflow-hidden"
          >
            {avatarUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={avatarUrl}
                alt=""
                className="w-full h-full object-cover"
              />
            ) : (
              avatarLetter
            )}
          </button>
        </div>

        {/* Calorie Ring */}
        <div className="flex justify-center mb-6">
          {isLoading ? (
            <div className="w-[220px] h-[220px] rounded-full bg-[#111118] animate-pulse" />
          ) : (
            <CalorieRing
              consumed={totalCalories}
              target={target}
              burned={totalBurned}
            />
          )}
        </div>

        {/* Macro Bars */}
        <div className="grid grid-cols-3 gap-3 mb-3">
          {isLoading ? (
            <>
              <div className="h-20 rounded-2xl bg-[#111118] animate-pulse" />
              <div className="h-20 rounded-2xl bg-[#111118] animate-pulse" />
              <div className="h-20 rounded-2xl bg-[#111118] animate-pulse" />
            </>
          ) : (
            <>
              <MacroBar
                label={t.protein}
                current={totalProtein}
                target={proteinTarget}
                color="bg-indigo-500"
              />
              <MacroBar
                label={t.carbs}
                current={totalCarbs}
                target={carbsTarget}
                color="bg-emerald-500"
              />
              <MacroBar
                label={t.fat}
                current={totalFat}
                target={fatTarget}
                color="bg-amber-500"
              />
            </>
          )}
        </div>

        {/* Fiber — secondary, full-width */}
        <div className="mb-6">
          {isLoading ? (
            <div className="h-11 rounded-2xl bg-[#111118] animate-pulse" />
          ) : (
            <FiberBar current={totalFiber} target={fiberTarget} />
          )}
        </div>

        {/* Water Section */}
        {isLoading ? (
          <div className="mb-6">
            <div className="flex items-center justify-between mb-3">
              <div className="h-5 w-16 bg-[#111118] rounded-lg animate-pulse" />
              <div className="h-4 w-24 bg-[#111118] rounded-lg animate-pulse" />
            </div>
            <div className="h-1.5 rounded-full bg-[#111118] animate-pulse mb-3" />
            <div className="flex gap-2">
              {[1, 2, 3, 4].map((i) => (
                <div
                  key={i}
                  className="flex-1 h-9 rounded-xl bg-[#111118] animate-pulse"
                />
              ))}
            </div>
          </div>
        ) : user && profile ? (
          <WaterSection
            date={date}
            userId={user.id}
            dailyGoal={profile.daily_water_goal ?? 2000}
          />
        ) : null}

        {/* Food Section */}
        <div className="mb-6">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-base font-semibold text-[#F8FAFC]">
              {t.todaysFood}
            </h2>
            <button
              onClick={() => router.push(`/add?date=${date}`)}
              disabled={isLoading}
              className="flex items-center gap-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl px-3 py-1.5 text-sm font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <Plus size={14} />
              {t.add}
            </button>
          </div>
          {isLoading ? (
            <div className="space-y-2">
              {[1, 2].map((i) => (
                <div
                  key={i}
                  className="h-20 rounded-2xl bg-[#111118] animate-pulse"
                />
              ))}
            </div>
          ) : foodEntries.length === 0 ? (
            <div className="bg-[#111118] border border-[#1E1E2E] rounded-2xl p-6 text-center">
              <p className="text-[#64748B] text-sm">{t.noFoodLogged}</p>
              <button
                onClick={() => router.push(`/add?date=${date}`)}
                className="mt-3 text-indigo-400 hover:text-indigo-300 text-sm font-medium"
              >
                {t.addFirstMeal}
              </button>
            </div>
          ) : (
            <div className="space-y-2">
              {foodEntries.map((entry) => (
                <FoodCard
                  key={entry.id}
                  entry={entry}
                  onDelete={handleDeleteFood}
                  onPress={(e) => openFood(e)}
                  onEdit={(e) => openFood(e, true)}
                />
              ))}
            </div>
          )}
        </div>

        {/* Activity Section */}
        <div>
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-base font-semibold text-[#F8FAFC]">
              {t.activity}
            </h2>
            <button
              onClick={() => router.push(`/activity?date=${date}`)}
              disabled={isLoading}
              className="flex items-center gap-1.5 bg-[#1A1A24] hover:bg-[#2A2A3E] border border-[#1E1E2E] text-[#F8FAFC] rounded-xl px-3 py-1.5 text-sm font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <Zap size={14} />
              {t.log}
            </button>
          </div>
          {isLoading ? (
            <div className="h-16 rounded-2xl bg-[#111118] animate-pulse" />
          ) : activityEntries.length === 0 ? (
            <div className="bg-[#111118] border border-[#1E1E2E] rounded-2xl p-6 text-center">
              <p className="text-[#64748B] text-sm">{t.noActivityLogged}</p>
              <button
                onClick={() => router.push(`/activity?date=${date}`)}
                className="mt-3 text-amber-400 hover:text-amber-300 text-sm font-medium"
              >
                {t.logWorkout}
              </button>
            </div>
          ) : (
            <div className="space-y-2">
              {activityEntries.map((entry) => (
                <ActivityCard
                  key={entry.id}
                  entry={entry}
                  onDelete={handleDeleteActivity}
                  onPress={(e) => openActivity(e)}
                  onEdit={(e) => openActivity(e, true)}
                />
              ))}
            </div>
          )}
        </div>
      </div>

      <ProfileSheet
        open={profileOpen}
        onClose={() => setProfileOpen(false)}
        email={userEmail}
        avatarLetter={avatarLetter}
        avatarUrl={avatarUrl}
      />
      {user && (
        <FoodDetailSheet
          key={`food-${selectedFood?.id ?? 'none'}`}
          entry={selectedFood}
          date={date}
          today={today}
          userId={user.id}
          initialEditing={openInEdit}
          onClose={() => setSelectedFood(null)}
        />
      )}
      {user && (
        <ActivityDetailSheet
          key={`activity-${selectedActivity?.id ?? 'none'}`}
          entry={selectedActivity}
          date={date}
          today={today}
          userId={user.id}
          initialEditing={openInEdit}
          onClose={() => setSelectedActivity(null)}
        />
      )}
    </>
  );
}
