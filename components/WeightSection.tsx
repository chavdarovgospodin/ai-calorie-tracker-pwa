'use client';

import { useRef, useState } from 'react';
import { ChevronDown, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { useQueryClient } from '@tanstack/react-query';
import { createClient } from '@/lib/supabase/client';
import { useLocale } from '@/lib/locale-context';
import {
  invalidateTargets,
  syncProfileWithLatestWeight,
  useWeightEntries,
} from '@/lib/targets';
import type { UserProfile } from '@/lib/types';
import WeightChart from '@/components/WeightChart';

const supabase = createClient();

function goalStatus(
  current: number,
  goalWeight: number | null,
  goal: UserProfile['goal'],
): { reached: boolean; remaining: number } | null {
  if (goalWeight == null) return null;
  const remaining = Math.round((goalWeight - current) * 10) / 10;
  const reached =
    goal === 'lose'
      ? current <= goalWeight
      : goal === 'gain'
        ? current >= goalWeight
        : Math.abs(remaining) <= 0.5;
  return { reached, remaining };
}

export default function WeightSection({ profile }: { profile: UserProfile }) {
  const { t } = useLocale();
  const queryClient = useQueryClient();
  const { data: entries = [] } = useWeightEntries();
  const today = new Date().toLocaleDateString('en-CA');

  const [weightStr, setWeightStr] = useState('');
  const [date, setDate] = useState(today);
  const [saving, setSaving] = useState(false);
  const [listOpen, setListOpen] = useState(false);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const confirmTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const current = Number(profile.weight);
  const status = goalStatus(current, profile.goal_weight, profile.goal);

  async function afterChange(successMessage: string) {
    const { target, changed } = await syncProfileWithLatestWeight(
      supabase,
      profile,
    );
    invalidateTargets(queryClient, profile.user_id);
    toast.success(
      changed
        ? `${successMessage} · ${t.newDailyTarget}: ${target.toLocaleString()} ${t.kcal}`
        : successMessage,
    );
  }

  async function handleLog() {
    const weight = parseFloat(weightStr);
    if (isNaN(weight) || weight < 20 || weight > 300) {
      toast.error(t.invalidWeight);
      return;
    }
    if (!date || date > today) return;
    setSaving(true);
    try {
      const { error } = await supabase.from('weight_entries').upsert(
        {
          user_id: profile.user_id,
          date,
          weight: Math.round(weight * 10) / 10,
        },
        { onConflict: 'user_id,date' },
      );
      if (error) throw error;
      await afterChange(t.weightSaved);
      setWeightStr('');
      setDate(today);
    } catch (e) {
      console.error(e);
      toast.error(t.failedToSave);
    }
    setSaving(false);
  }

  async function handleDelete(id: string) {
    if (confirmId !== id) {
      setConfirmId(id);
      if (confirmTimer.current) clearTimeout(confirmTimer.current);
      confirmTimer.current = setTimeout(() => setConfirmId(null), 3000);
      return;
    }
    setConfirmId(null);
    try {
      const { error } = await supabase
        .from('weight_entries')
        .delete()
        .eq('id', id);
      if (error) throw error;
      await afterChange(t.entryDeleted);
    } catch (e) {
      console.error(e);
      toast.error(t.failedToDelete);
    }
  }

  const fmtDate = (d: string) =>
    new Date(d + 'T00:00:00').toLocaleDateString(t.dateLocale, {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });

  const inputClass =
    'w-full bg-[#0A0A0F] border border-[#1E1E2E] focus:border-indigo-500 rounded-xl px-4 py-2.5 text-[#F8FAFC] placeholder-[#64748B] outline-none transition-colors';

  return (
    <div className="bg-[#111118] border border-[#1E1E2E] rounded-2xl p-4 mb-5">
      {/* Headline: current weight + distance to goal */}
      <div className="flex items-end justify-between mb-4">
        <div>
          <p className="text-xs text-[#64748B] mb-1">{t.weight}</p>
          <p className="text-2xl font-bold text-[#F8FAFC] tabular-nums leading-none">
            {current}{' '}
            <span className="text-sm font-normal text-[#64748B]">{t.kg}</span>
          </p>
        </div>
        {status && (
          <p className="text-xs text-right text-[#64748B]">
            {status.reached ? (
              <span className="text-emerald-400 font-medium">
                ✓ {t.goalWeightReached}
              </span>
            ) : (
              <>
                <span className="font-semibold text-[#F8FAFC] tabular-nums">
                  {status.remaining > 0 ? '+' : ''}
                  {status.remaining} {t.kg}
                </span>{' '}
                {t.toGoal}
              </>
            )}
          </p>
        )}
      </div>

      {/* Chart (needs at least two points) */}
      {entries.length >= 2 ? (
        <div className="mb-4 pt-6">
          <WeightChart entries={entries} goalWeight={profile.goal_weight} />
        </div>
      ) : (
        <p className="text-xs text-[#64748B] mb-4">{t.weightChartHint}</p>
      )}

      {/* Log form */}
      <div className="grid grid-cols-[1fr_1fr_auto] gap-2 items-end">
        <div>
          <label className="block text-xs text-[#64748B] mb-1.5">
            {t.weight} ({t.kg})
          </label>
          <input
            type="number"
            inputMode="decimal"
            min={20}
            max={300}
            step={0.1}
            value={weightStr}
            onChange={(e) => setWeightStr(e.target.value)}
            placeholder={String(current)}
            className={inputClass}
          />
        </div>
        <div>
          <label className="block text-xs text-[#64748B] mb-1.5">
            {t.entryDate}
          </label>
          <input
            type="date"
            max={today}
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className={`${inputClass} px-3`}
          />
        </div>
        <button
          onClick={handleLog}
          disabled={saving || !weightStr}
          title={t.logWeight}
          aria-label={t.logWeight}
          className="h-[46px] w-[46px] flex items-center justify-center bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {saving ? (
            <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
          ) : (
            <Plus size={18} />
          )}
        </button>
      </div>

      {/* Log list (also the accessible table view of the chart) */}
      {entries.length > 0 && (
        <div className="mt-4 border-t border-[#1E1E2E] pt-3">
          <button
            onClick={() => setListOpen((v) => !v)}
            className="w-full flex items-center justify-between text-sm text-[#64748B]"
          >
            <span>
              {t.weightLog} ({entries.length})
            </span>
            <ChevronDown
              size={15}
              className={`transition-transform duration-200 ${listOpen ? 'rotate-180' : ''}`}
            />
          </button>
          {listOpen && (
            <ul className="mt-2 divide-y divide-[#1E1E2E]">
              {[...entries].reverse().map((e) => (
                <li
                  key={e.id}
                  className="flex items-center justify-between py-2"
                >
                  <span className="text-sm text-[#64748B]">
                    {fmtDate(e.date)}
                  </span>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-[#F8FAFC] tabular-nums">
                      {Number(e.weight)} {t.kg}
                    </span>
                    <button
                      onClick={() => handleDelete(e.id)}
                      className={`rounded-lg px-2 py-1 text-xs font-semibold transition-colors ${
                        confirmId === e.id
                          ? 'bg-red-500 text-white'
                          : 'text-[#64748B] hover:text-red-400 hover:bg-red-500/10'
                      }`}
                    >
                      {confirmId === e.id ? t.confirm : <Trash2 size={14} />}
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
