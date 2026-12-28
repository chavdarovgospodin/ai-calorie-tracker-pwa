'use client';

import { useState, useEffect } from 'react';
import { Star, CheckCircle, AlertCircle, X, Pencil } from 'lucide-react';
import { toast } from 'sonner';
import { useQueryClient } from '@tanstack/react-query';
import { createClient } from '@/lib/supabase/client';
import type { FoodEntry } from '@/lib/types';
import { useLocale } from '@/lib/locale-context';
import { invalidateDayData } from '@/lib/query-keys';

const numStr = (v: number | null | undefined) => (v != null ? String(v) : '');

interface FoodDetailSheetProps {
  entry: FoodEntry | null;
  date: string;
  today: string;
  userId: string;
  initialEditing?: boolean;
  onClose: () => void;
}

function ConfidenceBadge({ confidence }: { confidence: number }) {
  const { t } = useLocale();
  if (confidence >= 0.8)
    return (
      <span className="flex items-center gap-1 text-xs font-medium text-emerald-400 bg-emerald-400/10 border border-emerald-400/20 px-2 py-0.5 rounded-full">
        <CheckCircle size={10} /> {t.highConfidence}
      </span>
    );
  if (confidence >= 0.6)
    return (
      <span className="flex items-center gap-1 text-xs font-medium text-amber-400 bg-amber-400/10 border border-amber-400/20 px-2 py-0.5 rounded-full">
        <AlertCircle size={10} /> {t.mediumConfidence}
      </span>
    );
  return (
    <span className="flex items-center gap-1 text-xs font-medium text-red-400 bg-red-400/10 border border-red-400/20 px-2 py-0.5 rounded-full">
      <AlertCircle size={10} /> {t.lowConfidence}
    </span>
  );
}

export default function FoodDetailSheet({
  entry,
  date,
  today,
  userId,
  initialEditing = false,
  onClose,
}: FoodDetailSheetProps) {
  const { t } = useLocale();
  const supabase = createClient();
  const queryClient = useQueryClient();
  const [saving, setSaving] = useState(false);
  const [isFavorite, setIsFavorite] = useState(false);
  const [showLogOptions, setShowLogOptions] = useState(false);
  // Remounted per entry (`key` in the parent), so initial state comes straight from props.
  const [editing, setEditing] = useState(initialEditing && !!entry);
  const isPastDay = date < today;

  // Edit-form fields (strings so inputs stay controlled).
  const [fName, setFName] = useState(entry?.name ?? '');
  const [fCalories, setFCalories] = useState(
    entry ? String(entry.calories) : '',
  );
  const [fProtein, setFProtein] = useState(numStr(entry?.protein));
  const [fCarbs, setFCarbs] = useState(numStr(entry?.carbs));
  const [fFat, setFFat] = useState(numStr(entry?.fat));
  const [fFiber, setFFiber] = useState(numStr(entry?.fiber));
  const [fQuantity, setFQuantity] = useState(entry?.quantity ?? '');
  const [fNotes, setFNotes] = useState(entry?.notes ?? '');

  function fillEditFields(e: FoodEntry) {
    setFName(e.name);
    setFCalories(String(e.calories));
    setFProtein(numStr(e.protein));
    setFCarbs(numStr(e.carbs));
    setFFat(numStr(e.fat));
    setFFiber(numStr(e.fiber));
    setFQuantity(e.quantity ?? '');
    setFNotes(e.notes ?? '');
  }

  useEffect(() => {
    if (!entry) return;
    supabase
      .from('favorite_foods')
      .select('id')
      .eq('user_id', userId)
      .ilike('name', entry.name)
      .maybeSingle()
      .then(({ data }) => setIsFavorite(!!data));
  }, [entry?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  function startEditing() {
    if (!entry) return;
    fillEditFields(entry);
    setShowLogOptions(false);
    setEditing(true);
  }

  if (!entry) return null;

  function formatTime(iso: string) {
    return new Date(iso).toLocaleTimeString(t.dateLocale, {
      hour: '2-digit',
      minute: '2-digit',
    });
  }

  function parseOptionalMacro(v: string): number | null | undefined {
    if (v.trim() === '') return null;
    const n = parseFloat(v);
    if (isNaN(n) || n < 0) return undefined; // undefined = invalid
    return n;
  }

  async function handleSaveEdit() {
    if (saving) return;
    const name = fName.trim();
    if (!name) {
      toast.error(t.pleaseEnterFoodName);
      return;
    }
    const caloriesRaw = parseFloat(fCalories);
    if (isNaN(caloriesRaw) || caloriesRaw < 0) {
      toast.error(t.noNegativeValues);
      return;
    }
    const calories = Math.round(caloriesRaw);
    if (calories <= 0) {
      toast.error(t.caloriesMustBePositive);
      return;
    }
    const protein = parseOptionalMacro(fProtein);
    const carbs = parseOptionalMacro(fCarbs);
    const fat = parseOptionalMacro(fFat);
    const fiber = parseOptionalMacro(fFiber);
    if ([protein, carbs, fat, fiber].some((v) => v === undefined)) {
      toast.error(t.noNegativeValues);
      return;
    }

    setSaving(true);
    const { error } = await supabase
      .from('food_entries')
      .update({
        name,
        calories,
        protein,
        carbs,
        fat,
        fiber,
        quantity: fQuantity.trim() || null,
        notes: fNotes.trim() || null,
      })
      .eq('id', entry!.id);
    if (error) {
      toast.error(t.failedToUpdate);
      setSaving(false);
    } else {
      invalidateDayData(queryClient, 'food_entries', date);
      toast.success(t.entryUpdated);
      setSaving(false);
      setEditing(false);
      onClose();
    }
  }

  async function handleToggleFavorite() {
    if (saving) return;
    setSaving(true);

    if (isFavorite) {
      const { error } = await supabase
        .from('favorite_foods')
        .delete()
        .eq('user_id', userId)
        .ilike('name', entry!.name);
      if (error) {
        toast.error(t.failedToRemoveFavorite);
      } else {
        setIsFavorite(false);
        queryClient.invalidateQueries({ queryKey: ['favorite_foods', userId] });
        toast.success(t.removedFromFavorites);
      }
    } else {
      const { data: existing } = await supabase
        .from('favorite_foods')
        .select('id, use_count')
        .eq('user_id', userId)
        .ilike('name', entry!.name)
        .maybeSingle();

      if (existing) {
        await supabase
          .from('favorite_foods')
          .update({
            calories: entry!.calories,
            protein: entry!.protein,
            carbs: entry!.carbs,
            fat: entry!.fat,
            fiber: entry!.fiber,
            use_count: existing.use_count + 1,
          })
          .eq('id', existing.id);
        toast.success(t.favoriteUpdated);
      } else {
        await supabase.from('favorite_foods').insert({
          user_id: userId,
          name: entry!.name,
          calories: entry!.calories,
          protein: entry!.protein,
          carbs: entry!.carbs,
          fat: entry!.fat,
          fiber: entry!.fiber,
          use_count: 1,
        });
        toast.success(t.addedToFavorites);
      }
      setIsFavorite(true);
      queryClient.invalidateQueries({ queryKey: ['favorite_foods', userId] });
    }
    setSaving(false);
  }

  async function doLog(targetDate: string) {
    setSaving(true);
    const { error } = await supabase.from('food_entries').insert({
      user_id: userId,
      date: targetDate,
      name: entry!.name,
      calories: entry!.calories,
      protein: entry!.protein,
      carbs: entry!.carbs,
      fat: entry!.fat,
      fiber: entry!.fiber,
      quantity: entry!.quantity,
      notes: entry!.notes,
      ai_confidence: entry!.ai_confidence,
    });
    if (error) {
      toast.error(t.failedToSave);
      setSaving(false);
    } else {
      invalidateDayData(queryClient, 'food_entries', targetDate);
      toast.success(t.foodLogged);
      setSaving(false);
      onClose();
    }
  }

  function handleLogAgainClick() {
    if (saving) return;
    if (isPastDay) {
      setShowLogOptions(true);
    } else {
      doLog(date);
    }
  }

  const editInput =
    'w-full bg-[#0A0A0F] border border-[#1E1E2E] focus:border-indigo-500 rounded-xl px-4 py-2.5 text-[#F8FAFC] placeholder-[#64748B] outline-none transition-colors';
  const editLabel = 'block text-sm font-medium text-[#F8FAFC] mb-1.5';
  const macroInput =
    'w-full bg-[#0A0A0F] border border-[#1E1E2E] focus:border-indigo-500 rounded-xl pl-3 pr-7 py-2 text-sm text-[#F8FAFC] placeholder-[#64748B] outline-none transition-colors';

  return (
    <>
      {/* Overlay */}
      <div className="fixed inset-0 z-40 bg-black/60" onClick={onClose} />

      {/* Modal */}
      <div className="fixed inset-x-4 top-1/2 -translate-y-1/2 z-50 max-w-[400px] mx-auto bg-[#111118] border border-[#1E1E2E] rounded-2xl px-4 pb-5 pt-4 max-h-[90vh] overflow-y-auto">
        {/* Top-right buttons */}
        <div className="absolute top-3 right-3 flex items-center gap-2">
          {!editing && (
            <button
              onClick={startEditing}
              className="text-[#64748B] hover:text-[#F8FAFC] transition-colors"
              title={t.edit}
            >
              <Pencil size={16} />
            </button>
          )}
          <button
            onClick={onClose}
            className="text-[#64748B] hover:text-[#F8FAFC] transition-colors"
          >
            <X size={18} />
          </button>
        </div>

        {editing ? (
          /* ---------- EDIT MODE ---------- */
          <div className="pt-1">
            <h3 className="font-bold text-[#F8FAFC] text-lg leading-tight mb-4 pr-14">
              {t.edit}
            </h3>
            <div className="space-y-4 mb-5">
              <div>
                <label className={editLabel}>{t.foodName}</label>
                <input
                  value={fName}
                  onChange={(e) => setFName(e.target.value)}
                  className={editInput}
                />
              </div>
              <div>
                <label className={editLabel}>{t.kcal}</label>
                <input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  step={1}
                  value={fCalories}
                  onChange={(e) => setFCalories(e.target.value)}
                  className={editInput}
                />
              </div>
              <div className="border border-[#1E1E2E] rounded-xl overflow-hidden">
                <p className="px-4 py-3 text-sm text-[#64748B] border-b border-[#1E1E2E]">
                  {t.macros} ({t.optional})
                </p>
                <div className="grid grid-cols-2 gap-3 p-4">
                  {(
                    [
                      [t.protein, fProtein, setFProtein, 'text-indigo-400'],
                      [t.carbs, fCarbs, setFCarbs, 'text-emerald-400'],
                      [t.fat, fFat, setFFat, 'text-amber-400'],
                      [t.fiber, fFiber, setFFiber, 'text-rose-400'],
                    ] as const
                  ).map(([label, val, setter, unitColor], i) => (
                    <div key={i}>
                      <label className="block text-xs text-[#64748B] mb-1.5">
                        {label}
                      </label>
                      <div className="relative">
                        <input
                          type="number"
                          inputMode="decimal"
                          min={0}
                          step={0.1}
                          value={val}
                          onChange={(e) => setter(e.target.value)}
                          placeholder="0"
                          className={macroInput}
                        />
                        <span
                          className={`absolute right-2.5 top-1/2 -translate-y-1/2 text-xs ${unitColor}`}
                        >
                          {t.gramUnit}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
              <div>
                <label className={editLabel}>{t.quantity}</label>
                <input
                  value={fQuantity}
                  onChange={(e) => setFQuantity(e.target.value)}
                  placeholder={t.quantityPlaceholder}
                  className={editInput}
                />
              </div>
              <div>
                <label className={editLabel}>{t.notes}</label>
                <input
                  value={fNotes}
                  onChange={(e) => setFNotes(e.target.value)}
                  placeholder={t.notesPlaceholder}
                  className={editInput}
                />
              </div>
            </div>
            <div className="flex gap-3">
              <button
                onClick={handleSaveEdit}
                disabled={saving}
                className="flex-1 flex items-center justify-center gap-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl py-3 font-semibold text-sm transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {saving ? (
                  <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                ) : (
                  <CheckCircle size={15} />
                )}
                {t.save}
              </button>
              <button
                onClick={() => setEditing(false)}
                disabled={saving}
                className="flex items-center justify-center bg-[#1A1A24] hover:bg-[#2A2A3E] border border-[#1E1E2E] text-[#F8FAFC] rounded-xl px-4 py-3 text-sm font-semibold transition-colors disabled:opacity-50"
              >
                {t.cancel}
              </button>
            </div>
          </div>
        ) : (
          /* ---------- VIEW MODE ---------- */
          <>
            {/* Header */}
            <div className="flex items-start justify-between mb-4 pr-14 pt-1">
              <div className="flex-1 min-w-0 mr-3">
                <h3 className="font-bold text-[#F8FAFC] text-lg leading-tight mb-1.5">
                  {entry.name}
                </h3>
                {entry.ai_confidence !== null && (
                  <ConfidenceBadge confidence={entry.ai_confidence} />
                )}
              </div>
              <div className="text-right shrink-0">
                <p className="text-3xl font-bold text-[#F8FAFC] leading-none">
                  {entry.calories}
                </p>
                <p className="text-xs text-[#64748B] mt-0.5">{t.kcal}</p>
              </div>
            </div>

            {/* Macros */}
            <div className="grid grid-cols-4 gap-2 mb-4">
              <div className="bg-[#0A0A0F] rounded-xl p-2.5 text-center">
                <p className="text-[10px] text-[#64748B] mb-1">{t.protein}</p>
                <p className="text-base font-bold text-indigo-400">
                  {entry.protein ?? 0}
                  {t.gramUnit}
                </p>
              </div>
              <div className="bg-[#0A0A0F] rounded-xl p-2.5 text-center">
                <p className="text-[10px] text-[#64748B] mb-1">{t.carbs}</p>
                <p className="text-base font-bold text-emerald-400">
                  {entry.carbs ?? 0}
                  {t.gramUnit}
                </p>
              </div>
              <div className="bg-[#0A0A0F] rounded-xl p-2.5 text-center">
                <p className="text-[10px] text-[#64748B] mb-1">{t.fat}</p>
                <p className="text-base font-bold text-amber-400">
                  {entry.fat ?? 0}
                  {t.gramUnit}
                </p>
              </div>
              <div className="bg-[#0A0A0F] rounded-xl p-2.5 text-center">
                <p className="text-[10px] text-[#64748B] mb-1">{t.fiber}</p>
                <p className="text-base font-bold text-rose-400">
                  {entry.fiber ?? 0}
                  {t.gramUnit}
                </p>
              </div>
            </div>

            {/* Extra info */}
            <div className="bg-[#0A0A0F] rounded-xl px-3 py-1 mb-4 divide-y divide-[#1E1E2E]">
              {entry.quantity && (
                <div className="flex justify-between py-2.5">
                  <span className="text-sm text-[#64748B]">{t.quantity}</span>
                  <span className="text-sm text-[#F8FAFC]">
                    {entry.quantity}
                  </span>
                </div>
              )}
              <div className="flex justify-between py-2.5">
                <span className="text-sm text-[#64748B]">{t.addedAt}</span>
                <span className="text-sm text-[#F8FAFC]">
                  {formatTime(entry.created_at)}
                </span>
              </div>
              {entry.notes && (
                <div className="flex justify-between py-2.5">
                  <span className="text-sm text-[#64748B]">{t.notes}</span>
                  <span className="text-sm text-[#F8FAFC] text-right max-w-[60%]">
                    {entry.notes}
                  </span>
                </div>
              )}
            </div>

            {/* Log date picker (shown only on past days) */}
            {showLogOptions && (
              <div className="mb-3 bg-[#0A0A0F] rounded-xl divide-y divide-[#1E1E2E] border border-[#1E1E2E]">
                <button
                  onClick={() => doLog(date)}
                  disabled={saving}
                  className="w-full text-left px-4 py-3 text-sm text-[#F8FAFC] hover:bg-[#1A1A24] transition-colors rounded-t-xl disabled:opacity-50"
                >
                  {t.logAgainForDate}
                </button>
                <button
                  onClick={() => doLog(today)}
                  disabled={saving}
                  className="w-full text-left px-4 py-3 text-sm text-indigo-400 font-semibold hover:bg-[#1A1A24] transition-colors rounded-b-xl disabled:opacity-50"
                >
                  {t.logAgainForToday}
                </button>
              </div>
            )}

            {/* Actions */}
            <div className="flex gap-3">
              <button
                onClick={handleLogAgainClick}
                disabled={saving}
                className="flex-1 flex items-center justify-center gap-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl py-3 font-semibold text-sm transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {saving ? (
                  <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                ) : (
                  <CheckCircle size={15} />
                )}
                {t.logAgain}
              </button>
              <button
                onClick={handleToggleFavorite}
                disabled={saving}
                className="flex items-center justify-center bg-[#1A1A24] hover:bg-[#2A2A3E] border border-[#1E1E2E] text-amber-400 rounded-xl px-4 py-3 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                title={isFavorite ? t.removeFromFavorites : t.saveToFavorites}
              >
                {saving ? (
                  <span className="w-4 h-4 border-2 border-amber-400/30 border-t-amber-400 rounded-full animate-spin" />
                ) : (
                  <Star size={18} fill={isFavorite ? 'currentColor' : 'none'} />
                )}
              </button>
            </div>
          </>
        )}
      </div>
    </>
  );
}
