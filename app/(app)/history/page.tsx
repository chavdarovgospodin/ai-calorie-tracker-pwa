'use client';

import { useState, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import {
  ChevronLeft,
  ChevronRight,
  TrendingUp,
  Calendar,
  Beef,
  Droplets,
  Wheat,
  Leaf,
} from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { createClient } from '@/lib/supabase/client';
import { useProfile, useUser } from '@/lib/queries';
import { useLocale } from '@/lib/locale-context';
import { getFiberTarget } from '@/lib/calculations';
import { targetForDate, useCalorieTargets } from '@/lib/targets';

interface DayData {
  date: string;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber: number;
  hasFood: boolean;
  burned: number;
  water: number;
}

function getMonthRange(year: number, month: number) {
  const start = `${year}-${String(month).padStart(2, '0')}-01`;
  const lastDay = new Date(year, month, 0).getDate();
  const end = `${year}-${String(month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
  return { start, end };
}

function formatMonthLabel(year: number, month: number, dateLocale: string) {
  return new Date(year, month - 1, 1).toLocaleDateString(dateLocale, {
    month: 'long',
    year: 'numeric',
  });
}

function formatDayLabel(dateStr: string, dateLocale: string) {
  const date = new Date(dateStr + 'T00:00:00');
  return date.toLocaleDateString(dateLocale, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
}

export default function HistoryPage() {
  const { t } = useLocale();
  const router = useRouter();
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);

  const supabase = useMemo(() => createClient(), []);

  const { data: user } = useUser();

  const { data: profile } = useProfile();
  const { data: calorieTargets } = useCalorieTargets();

  const { data: earliestMonth } = useQuery<{
    year: number;
    month: number;
  } | null>({
    queryKey: ['earliest_month', user?.id],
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
      if (dates.length === 0) return null;
      const earliest = dates.sort()[0];
      const d = new Date(earliest + 'T00:00:00');
      return { year: d.getFullYear(), month: d.getMonth() + 1 };
    },
    enabled: !!user,
  });

  const { data: days = [], isLoading } = useQuery<DayData[]>({
    queryKey: ['history', year, month, user?.id],
    queryFn: async () => {
      const { start, end } = getMonthRange(year, month);
      const [foodRes, activityRes, waterRes] = await Promise.all([
        supabase
          .from('food_entries')
          .select('*')
          .eq('user_id', user!.id)
          .gte('date', start)
          .lte('date', end),
        supabase
          .from('activity_entries')
          .select('date, calories_burned')
          .eq('user_id', user!.id)
          .gte('date', start)
          .lte('date', end),
        supabase
          .from('water_entries')
          .select('date, amount_ml')
          .eq('user_id', user!.id)
          .gte('date', start)
          .lte('date', end),
      ]);
      for (const res of [foodRes, activityRes, waterRes]) {
        if (res.error) throw res.error;
      }
      const dayMap: Record<string, DayData> = {};
      const getDay = (date: string): DayData =>
        (dayMap[date] ??= {
          date,
          calories: 0,
          protein: 0,
          carbs: 0,
          fat: 0,
          fiber: 0,
          hasFood: false,
          burned: 0,
          water: 0,
        });
      for (const entry of foodRes.data ?? []) {
        const day = getDay(entry.date);
        day.hasFood = true;
        day.calories += entry.calories;
        day.protein += entry.protein ?? 0;
        day.carbs += entry.carbs ?? 0;
        day.fat += entry.fat ?? 0;
        day.fiber += entry.fiber ?? 0;
      }
      for (const entry of activityRes.data ?? []) {
        getDay(entry.date).burned += entry.calories_burned;
      }
      for (const entry of waterRes.data ?? []) {
        getDay(entry.date).water += entry.amount_ml;
      }
      return Object.values(dayMap).sort((a, b) => b.date.localeCompare(a.date));
    },
    enabled: !!user,
  });

  function prevMonth() {
    if (month === 1) {
      setMonth(12);
      setYear((y) => y - 1);
    } else setMonth((m) => m - 1);
  }

  function nextMonth() {
    const current = new Date();
    if (year === current.getFullYear() && month === current.getMonth() + 1)
      return;
    if (month === 12) {
      setMonth(1);
      setYear((y) => y + 1);
    } else setMonth((m) => m + 1);
  }

  const isCurrentMonth =
    year === now.getFullYear() && month === now.getMonth() + 1;
  const isEarliestMonth = earliestMonth
    ? year === earliestMonth.year && month === earliestMonth.month
    : false;
  const currentTarget = profile?.daily_calorie_target ?? 2000;
  // Base target in effect on each day (calorie_target_history), so changing
  // weight/goal/settings doesn't rewrite past months.
  const baseFor = (date: string) =>
    targetForDate(calorieTargets, date, currentTarget);
  // Summary stats only count days with at least one FOOD entry — a day with only
  // water/activity logged would otherwise pull every average down (0 kcal / 0 g).
  const foodDays = days.filter((d) => d.hasFood);
  const trackedDays = foodDays.length;
  const avgOf = (pick: (d: DayData) => number) =>
    trackedDays > 0
      ? Math.round(foodDays.reduce((s, d) => s + pick(d), 0) / trackedDays)
      : 0;
  const avgCalories = avgOf((d) => d.calories);
  const avgProtein = avgOf((d) => d.protein);
  const avgCarbs = avgOf((d) => d.carbs);
  const avgFat = avgOf((d) => d.fat);
  const avgFiber = avgOf((d) => d.fiber);
  const avgTarget =
    trackedDays > 0
      ? Math.round(
          foodDays.reduce((s, d) => s + baseFor(d.date), 0) / trackedDays,
        )
      : currentTarget;
  const fiberGoalDays = foodDays.filter(
    (d) => d.fiber >= getFiberTarget(baseFor(d.date)),
  ).length;
  const totalDiff = foodDays.reduce(
    (s, d) => s + d.calories - (baseFor(d.date) + d.burned),
    0,
  );

  return (
    <div className="p-4">
      {/* Header */}
      <div className="flex items-center gap-3 mb-6 pt-2">
        <h1 className="text-lg font-bold text-[#F8FAFC] flex-1">{t.history}</h1>
      </div>

      {/* Month navigation */}
      <div className="flex items-center justify-between mb-5">
        <button
          onClick={prevMonth}
          disabled={isEarliestMonth}
          className="p-2 rounded-xl text-[#64748B] hover:text-[#F8FAFC] hover:bg-[#1A1A24] transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
        >
          <ChevronLeft size={20} />
        </button>
        <span className="text-sm font-semibold text-[#F8FAFC]">
          {formatMonthLabel(year, month, t.dateLocale)}
        </span>
        <button
          onClick={nextMonth}
          disabled={isCurrentMonth}
          className="p-2 rounded-xl text-[#64748B] hover:text-[#F8FAFC] hover:bg-[#1A1A24] transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
        >
          <ChevronRight size={20} />
        </button>
      </div>

      {/* Summary card */}
      <div className="bg-[#111118] border border-[#1E1E2E] rounded-2xl p-4 mb-5">
        <div className="grid grid-cols-3 gap-3">
          <div>
            <div className="flex items-center gap-1.5 mb-1">
              <TrendingUp size={13} className="text-indigo-400" />
              <span className="text-xs text-[#64748B]">{t.avgCalories}</span>
            </div>
            <p className="text-xl font-bold text-[#F8FAFC]">
              {isLoading ? '–' : avgCalories.toLocaleString()}
            </p>
            <p className="text-[10px] text-[#64748B]">
              {t.target} {avgTarget.toLocaleString()}
            </p>
          </div>
          <div>
            <div className="flex items-center gap-1.5 mb-1">
              <TrendingUp
                size={13}
                className={
                  !isLoading && totalDiff > 0
                    ? 'text-red-400'
                    : 'text-emerald-400'
                }
              />
              <span className="text-xs text-[#64748B]">{t.avgDiff}</span>
            </div>
            <p
              className={`text-xl font-bold ${isLoading ? 'text-[#F8FAFC]' : totalDiff > 0 ? 'text-red-400' : 'text-emerald-400'}`}
            >
              {isLoading
                ? '–'
                : `${totalDiff > 0 ? '+' : ''}${totalDiff.toLocaleString()}`}
            </p>
            <p className="text-[10px] text-[#64748B]">
              {t.kcal} {t.thisMonth}
            </p>
          </div>
          <div>
            <div className="flex items-center gap-1.5 mb-1">
              <Calendar size={13} className="text-indigo-400" />
              <span className="text-xs text-[#64748B]">{t.daysTracked}</span>
            </div>
            <p className="text-xl font-bold text-[#F8FAFC]">
              {isLoading ? '–' : trackedDays}
            </p>
            <p className="text-[10px] text-[#64748B]">{t.thisMonth}</p>
          </div>
        </div>
        <hr className="my-4 border-0 border-t border-dashed border-[#334155]" />
        <div className="grid grid-cols-3 gap-3">
          <div>
            <div className="flex items-center gap-1.5 mb-1">
              <Beef size={18} className="text-indigo-400" strokeWidth={2} />
              <span className="text-xs text-[#64748B]">{t.avgProtein}</span>
            </div>
            <p className="text-xl font-bold text-[#F8FAFC]">
              {isLoading ? '–' : avgProtein.toLocaleString()}
            </p>
          </div>
          <div>
            <div className="flex items-center gap-1.5 mb-1">
              <Wheat size={18} className="text-emerald-400" strokeWidth={2} />
              <span className="text-xs text-[#64748B]">{t.avgCarbs}</span>
            </div>
            <p className="text-xl font-bold text-[#F8FAFC]">
              {isLoading ? '–' : avgCarbs.toLocaleString()}
            </p>
          </div>
          <div>
            <div className="flex items-center gap-1.5 mb-1">
              <Droplets size={18} className="text-amber-400" strokeWidth={2} />
              <span className="text-xs text-[#64748B]">{t.avgFat}</span>
            </div>
            <p className="text-xl font-bold text-[#F8FAFC]">
              {isLoading ? '–' : avgFat.toLocaleString()}
            </p>
          </div>
        </div>
        <hr className="my-4 border-0 border-t border-dashed border-[#334155]" />
        <div className="flex items-center gap-1.5 flex-wrap text-xs text-[#64748B]">
          <Leaf size={16} className="text-rose-400" strokeWidth={2} />
          <span>{t.fiber}</span>
          <span className="font-bold text-sm text-[#F8FAFC] tabular-nums ml-1">
            {isLoading ? '–' : `${avgFiber}${t.gramUnit}`}
          </span>
          <span>/ {t.perDay}</span>
          <span className="mx-1">·</span>
          <span>{t.fiberGoalDays}</span>
          <span className="font-semibold text-rose-400 tabular-nums">
            {isLoading ? '–' : `${fiberGoalDays}/${trackedDays}`}
          </span>
        </div>
      </div>

      {/* Day list */}
      {isLoading ? (
        <div className="space-y-2">
          {[1, 2, 3, 4, 5].map((i) => (
            <div
              key={i}
              className="h-16 bg-[#111118] rounded-2xl animate-pulse"
            />
          ))}
        </div>
      ) : days.length === 0 ? (
        <div className="bg-[#111118] border border-[#1E1E2E] rounded-2xl p-8 text-center">
          <Calendar size={28} className="text-[#64748B] mx-auto mb-3" />
          <p className="text-[#64748B] text-sm">{t.noDataThisMonth}</p>
        </div>
      ) : (
        <div className="space-y-2">
          {days.map((day) => {
            const dayTarget = baseFor(day.date) + day.burned;
            const diff = day.calories - dayTarget;
            const isOver = diff > 0;
            const pct =
              dayTarget > 0 ? Math.round((day.calories / dayTarget) * 100) : 0;

            return (
              <button
                key={day.date}
                onClick={() => router.push(`/?date=${day.date}`)}
                className="w-full bg-[#111118] border border-[#1E1E2E] hover:border-[#2A2A3E] rounded-2xl p-4 flex items-center justify-between transition-colors text-left"
              >
                <div>
                  <p className="font-medium text-[#F8FAFC] text-sm">
                    {formatDayLabel(day.date, t.dateLocale)}
                  </p>
                  {day.burned > 0 && (
                    <p className="text-xs text-amber-400 mt-0.5">
                      🔥 {day.burned} {t.burned}
                    </p>
                  )}
                  {day.water > 0 && (
                    <p className="text-xs text-cyan-400 mt-0.5">
                      💧{' '}
                      {day.water >= 1000
                        ? `${(day.water / 1000).toFixed(1).replace('.0', '')}${t.liters}`
                        : `${day.water}${t.ml}`}
                    </p>
                  )}
                </div>
                <div className="text-right">
                  <p className="font-bold text-[#F8FAFC] tabular-nums">
                    {day.calories.toLocaleString()} {t.kcal}
                  </p>
                  <p
                    className={`text-xs font-medium ${isOver ? 'text-red-400' : 'text-emerald-400'}`}
                  >
                    {isOver ? '+' : ''}
                    {diff} ({pct}%)
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
