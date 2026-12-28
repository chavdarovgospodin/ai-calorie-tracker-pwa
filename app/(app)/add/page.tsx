'use client';

import { useState, useRef, useEffect, useMemo, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  ArrowLeft,
  Camera,
  Sparkles,
  CheckCircle,
  AlertCircle,
  Star,
  Trash2 as TrashIcon,
  PenLine,
  ChevronDown,
} from 'lucide-react';
import { toast } from 'sonner';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { createClient } from '@/lib/supabase/client';
import type { FoodAnalysis, FavoriteFood } from '@/lib/types';
import { useUser } from '@/lib/queries';
import { useLocale } from '@/lib/locale-context';
import { invalidateDayData } from '@/lib/query-keys';

type AnalysisPhase = 'idle' | 'analyzing' | 'done' | 'error';

async function resizeAndToBase64(file: File, maxPx = 1024): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      const scale = Math.min(1, maxPx / Math.max(img.width, img.height));
      const w = Math.round(img.width * scale);
      const h = Math.round(img.height * scale);
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(img, 0, 0, w, h);
      const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
      resolve(dataUrl.split(',')[1]);
    };
    img.onerror = reject;
    img.src = url;
  });
}

function ConfidenceBadge({ confidence }: { confidence: number }) {
  const { t } = useLocale();
  if (confidence >= 0.8) {
    return (
      <span className="flex items-center gap-1 text-xs font-medium text-emerald-400 bg-emerald-400/10 px-2 py-0.5 rounded-full">
        <CheckCircle size={10} /> {t.highConfidence}
      </span>
    );
  }
  if (confidence >= 0.6) {
    return (
      <span className="flex items-center gap-1 text-xs font-medium text-amber-400 bg-amber-400/10 px-2 py-0.5 rounded-full">
        <AlertCircle size={10} /> {t.mediumConfidence}
      </span>
    );
  }
  return (
    <span className="flex items-center gap-1 text-xs font-medium text-red-400 bg-red-400/10 px-2 py-0.5 rounded-full">
      <AlertCircle size={10} /> {t.lowConfidence}
    </span>
  );
}

function FavoriteFoodRow({
  fav,
  onLog,
  onDelete,
  isLogging,
}: {
  fav: FavoriteFood;
  onLog: (fav: FavoriteFood) => void;
  onDelete: (id: string) => void;
  isLogging: boolean;
}) {
  const { t } = useLocale();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const confirmRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  function handleDelete(e: React.MouseEvent) {
    e.stopPropagation();
    if (!confirmRef.current) {
      confirmRef.current = true;
      setConfirmDelete(true);
      timerRef.current = setTimeout(() => {
        confirmRef.current = false;
        setConfirmDelete(false);
      }, 3000);
      return;
    }
    if (timerRef.current) clearTimeout(timerRef.current);
    confirmRef.current = false;
    setConfirmDelete(false);
    onDelete(fav.id);
  }

  return (
    <div className="bg-[#111118] border border-[#1E1E2E] rounded-xl px-3 py-2.5 flex items-center gap-2">
      <div className="flex-1 min-w-0">
        <p className="text-sm font-medium text-[#F8FAFC] truncate">
          {fav.name}
        </p>
        <p className="text-xs text-[#64748B]">
          {fav.calories} {t.kcal}
        </p>
      </div>
      <button
        onClick={() => onLog(fav)}
        disabled={isLogging}
        className={`text-xs font-semibold text-indigo-400 hover:text-indigo-300 bg-indigo-600/10 hover:bg-indigo-600/20 px-2.5 py-1 rounded-lg transition-colors${isLogging ? ' opacity-50' : ''}`}
      >
        + {t.log}
      </button>
      <button
        onClick={handleDelete}
        className={`text-xs font-semibold rounded-lg px-2 py-1 transition-colors ${
          confirmDelete
            ? 'bg-red-500 text-white animate-pulse'
            : 'text-[#64748B] hover:text-red-400'
        }`}
      >
        {confirmDelete ? t.confirm : <TrashIcon size={13} />}
      </button>
    </div>
  );
}

export default function AddFoodPage() {
  return (
    <Suspense
      fallback={
        <div className="p-4">
          <div className="h-12 bg-[#111118] rounded-xl animate-pulse" />
        </div>
      }
    >
      <AddFood />
    </Suspense>
  );
}

function AddFood() {
  const { locale, t } = useLocale();
  const router = useRouter();
  const searchParams = useSearchParams();
  const date =
    searchParams.get('date') ?? new Date().toLocaleDateString('en-CA');
  const [tab, setTab] = useState<'text' | 'photo' | 'manual'>('text');
  const [text, setText] = useState('');
  const [description, setDescription] = useState('');
  const [quantity, setQuantity] = useState('');
  const [notes, setNotes] = useState('');
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  useEffect(() => {
    return () => {
      if (imagePreview) URL.revokeObjectURL(imagePreview);
    };
  }, [imagePreview]);
  const [phase, setPhase] = useState<AnalysisPhase>('idle');
  const [validationError, setValidationError] = useState<string | null>(null);
  const [result, setResult] = useState<FoodAnalysis | null>(null);
  const [saving, setSaving] = useState(false);
  const [isFavorite, setIsFavorite] = useState(false);
  const [loggingFavoriteId, setLoggingFavoriteId] = useState<string | null>(
    null,
  );
  const [manualName, setManualName] = useState('');
  const [manualCalories, setManualCalories] = useState('');
  const [manualProtein, setManualProtein] = useState('');
  const [manualCarbs, setManualCarbs] = useState('');
  const [manualFat, setManualFat] = useState('');
  const [manualFiber, setManualFiber] = useState('');
  const [manualMacrosOpen, setManualMacrosOpen] = useState(false);
  const [manualSaving, setManualSaving] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const supabase = useMemo(() => createClient(), []);
  const queryClient = useQueryClient();

  const { data: user } = useUser();

  const { data: favorites = [] } = useQuery<FavoriteFood[]>({
    queryKey: ['favorite_foods', user?.id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('favorite_foods')
        .select('*')
        .eq('user_id', user!.id)
        .order('use_count', { ascending: false })
        .limit(10);
      if (error) throw error;
      return data ?? [];
    },
    enabled: !!user,
  });

  function handleImageChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (file) {
      setImageFile(file);
      setImagePreview(URL.createObjectURL(file));
      setResult(null);
      setPhase('idle');
      setValidationError(null);
    }
  }

  async function handleAnalyze() {
    if (tab === 'text' && !text.trim()) {
      toast.error(t.pleaseDescribeMeal);
      return;
    }
    if (tab === 'photo' && !imageFile) {
      toast.error(t.pleaseSelectPhoto);
      return;
    }

    setPhase('analyzing');
    setValidationError(null);
    setResult(null);

    try {
      let body: Record<string, string>;
      if (tab === 'photo' && imageFile) {
        const base64 = await resizeAndToBase64(imageFile);
        body = {
          imageBase64: base64,
          mimeType: imageFile.type,
          description,
          locale,
        };
      } else {
        body = { text, locale };
      }

      const res = await fetch('/api/analyze-food', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (res.status === 429) {
        setPhase('error');
        setValidationError(t.aiRateLimited);
        return;
      }
      if (!res.ok) throw new Error('Analysis failed');
      const data = await res.json();

      if (!data.valid) {
        setPhase('error');
        setValidationError(data.reason ?? t.somethingWentWrong);
        return;
      }

      setResult(data.result);
      setPhase('done');
      if (user) {
        supabase
          .from('favorite_foods')
          .select('id')
          .eq('user_id', user.id)
          .ilike('name', data.result.name)
          .maybeSingle()
          .then(({ data: fav }) => setIsFavorite(!!fav));
      }
    } catch {
      setPhase('error');
      setValidationError(t.somethingWentWrong);
    }
  }

  async function handleSaveFavorite() {
    if (!result || !user) return;
    setSaving(true);

    if (isFavorite) {
      const { error } = await supabase
        .from('favorite_foods')
        .delete()
        .eq('user_id', user.id)
        .ilike('name', result.name);
      if (error) {
        toast.error(t.failedToRemoveFavorite);
      } else {
        setIsFavorite(false);
        queryClient.invalidateQueries({
          queryKey: ['favorite_foods', user.id],
        });
        toast.success(t.removedFromFavorites);
      }
    } else {
      const { data: existing } = await supabase
        .from('favorite_foods')
        .select('id, use_count')
        .eq('user_id', user.id)
        .ilike('name', result.name)
        .maybeSingle();

      if (existing) {
        const { error } = await supabase
          .from('favorite_foods')
          .update({
            calories: result.calories,
            protein: result.protein,
            carbs: result.carbs,
            fat: result.fat,
            fiber: result.fiber,
            use_count: existing.use_count + 1,
          })
          .eq('id', existing.id);
        if (error) {
          toast.error(t.failedToSaveFavorite);
        } else {
          setIsFavorite(true);
          queryClient.invalidateQueries({
            queryKey: ['favorite_foods', user.id],
          });
          toast.success(t.favoriteUpdated);
        }
      } else {
        const { error } = await supabase.from('favorite_foods').insert({
          user_id: user.id,
          name: result.name,
          calories: result.calories,
          protein: result.protein,
          carbs: result.carbs,
          fat: result.fat,
          fiber: result.fiber,
          use_count: 1,
        });
        if (error) {
          toast.error(t.failedToSaveFavorite);
        } else {
          setIsFavorite(true);
          queryClient.invalidateQueries({
            queryKey: ['favorite_foods', user.id],
          });
          toast.success(t.addedToFavorites);
        }
      }
    }

    setSaving(false);
  }

  async function handleManualSave() {
    if (!manualName.trim()) {
      toast.error(t.pleaseEnterFoodName);
      return;
    }
    const caloriesRaw = parseFloat(manualCalories);
    if (!manualCalories || isNaN(caloriesRaw)) {
      toast.error(t.pleaseEnterCalories);
      return;
    }
    if (caloriesRaw < 0) {
      toast.error(t.noNegativeValues);
      return;
    }
    const calories = Math.round(caloriesRaw);
    if (calories <= 0) {
      toast.error(t.caloriesMustBePositive);
      return;
    }
    const macros = [manualProtein, manualCarbs, manualFat, manualFiber].map(
      (v) => (v ? parseFloat(v) : null),
    );
    if (macros.some((v) => v !== null && (isNaN(v) || v < 0))) {
      toast.error(t.noNegativeValues);
      return;
    }
    const [protein, carbs, fat, fiber] = macros;
    if (!user) return;
    setManualSaving(true);
    const { error } = await supabase.from('food_entries').insert({
      user_id: user.id,
      date,
      name: manualName.trim(),
      calories,
      protein,
      carbs,
      fat,
      fiber,
      quantity: quantity || null,
      notes: notes || null,
      ai_confidence: null,
    });
    if (error) {
      toast.error(t.failedToSave);
    } else {
      invalidateDayData(queryClient, 'food_entries', date);
      toast.success(t.foodLogged);
      router.push(`/?date=${date}`);
    }
    setManualSaving(false);
  }

  async function handleLogFavorite(fav: FavoriteFood) {
    if (!user) return;
    setLoggingFavoriteId(fav.id);

    const { error } = await supabase.from('food_entries').insert({
      user_id: user.id,
      date,
      name: fav.name,
      calories: fav.calories,
      protein: fav.protein,
      carbs: fav.carbs,
      fat: fav.fat,
      fiber: fav.fiber,
      quantity: null,
      notes: null,
      ai_confidence: null,
    });

    if (error) {
      toast.error(t.failedToLogFood);
      setLoggingFavoriteId(null);
      return;
    }

    await supabase
      .from('favorite_foods')
      .update({ use_count: fav.use_count + 1 })
      .eq('id', fav.id);

    invalidateDayData(queryClient, 'food_entries', date);
    queryClient.invalidateQueries({ queryKey: ['favorite_foods', user.id] });
    toast.success(`${fav.name} ${t.foodLogged}`);
    router.push(`/?date=${date}`);
  }

  async function handleDeleteFavorite(id: string) {
    if (!user) return;
    const { error } = await supabase
      .from('favorite_foods')
      .delete()
      .eq('id', id);
    if (error) {
      toast.error(t.failedToRemoveFavorite);
    } else {
      queryClient.invalidateQueries({ queryKey: ['favorite_foods', user.id] });
    }
  }

  async function handleSave() {
    if (!result || !user) return;
    setSaving(true);

    const { error } = await supabase.from('food_entries').insert({
      user_id: user.id,
      date,
      name: result.name,
      calories: result.calories,
      protein: result.protein,
      carbs: result.carbs,
      fat: result.fat,
      fiber: result.fiber,
      quantity: quantity || null,
      notes: notes || null,
      ai_confidence: result.confidence,
    });

    if (error) {
      toast.error(t.failedToSave + ': ' + error.message);
    } else {
      invalidateDayData(queryClient, 'food_entries', date);
      toast.success(t.foodLogged);
      router.push(`/?date=${date}`);
    }
    setSaving(false);
  }

  return (
    <div className="p-4">
      {/* Header */}
      <div className="flex items-center gap-3 mb-6 pt-2">
        <button
          onClick={() => router.back()}
          className="p-2 rounded-xl text-[#64748B] hover:text-[#F8FAFC] hover:bg-[#1A1A24] transition-colors"
        >
          <ArrowLeft size={20} />
        </button>
        <h1 className="text-lg font-bold text-[#F8FAFC]">{t.addFood}</h1>
      </div>

      {/* Favorites */}
      {favorites.length > 0 && (
        <div className="mb-5">
          <p className="text-xs font-semibold text-[#64748B] uppercase tracking-wider mb-2">
            {t.quickAdd}
          </p>
          <div className="space-y-2">
            {favorites.map((fav) => (
              <FavoriteFoodRow
                key={fav.id}
                fav={fav}
                onLog={handleLogFavorite}
                onDelete={handleDeleteFavorite}
                isLogging={loggingFavoriteId === fav.id}
              />
            ))}
          </div>
        </div>
      )}

      {/* Tabs */}
      <div className="flex bg-[#111118] border border-[#1E1E2E] rounded-xl p-1 mb-5 gap-1">
        <button
          onClick={() => setTab('text')}
          disabled={phase === 'analyzing'}
          className={`flex-1 flex items-center justify-center gap-2 py-2 rounded-lg text-sm font-medium transition-colors disabled:cursor-not-allowed ${tab === 'text' ? 'bg-indigo-600 text-white' : 'text-[#64748B] hover:text-[#F8FAFC]'}`}
        >
          <Sparkles size={14} /> {t.text}
        </button>
        <button
          onClick={() => setTab('photo')}
          disabled={phase === 'analyzing'}
          className={`flex-1 flex items-center justify-center gap-2 py-2 rounded-lg text-sm font-medium transition-colors disabled:cursor-not-allowed ${tab === 'photo' ? 'bg-indigo-600 text-white' : 'text-[#64748B] hover:text-[#F8FAFC]'}`}
        >
          <Camera size={14} /> {t.photo}
        </button>
        <button
          onClick={() => setTab('manual')}
          className={`flex-1 flex items-center justify-center gap-2 py-2 rounded-lg text-sm font-medium transition-colors ${tab === 'manual' ? 'bg-indigo-600 text-white' : 'text-[#64748B] hover:text-[#F8FAFC]'}`}
        >
          <PenLine size={14} /> {t.manual}
        </button>
      </div>

      {/* Text Tab */}
      {tab === 'text' && (
        <div className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-[#F8FAFC] mb-1.5">
              {t.describeYourMeal}
            </label>
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              rows={4}
              maxLength={500}
              placeholder={t.mealPlaceholder}
              className="w-full bg-[#0A0A0F] border border-[#1E1E2E] focus:border-indigo-500 rounded-xl px-4 py-3 text-[#F8FAFC] placeholder-[#64748B] outline-none transition-colors resize-none"
            />
            <p
              className={`text-xs mt-1 text-right ${text.length > 450 ? 'text-red-400' : 'text-[#64748B]'}`}
            >
              {text.length} / 500
            </p>
          </div>
        </div>
      )}

      {/* Photo Tab */}
      {tab === 'photo' && (
        <div className="space-y-4">
          <div>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              onChange={handleImageChange}
              className="hidden"
            />
            {imagePreview ? (
              <div className="relative">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={imagePreview}
                  alt="Food preview"
                  className="w-full h-48 object-cover rounded-2xl border border-[#1E1E2E]"
                />
                <button
                  onClick={() => fileInputRef.current?.click()}
                  className="absolute bottom-2 right-2 bg-[#0A0A0F]/80 backdrop-blur-sm border border-[#1E1E2E] text-[#F8FAFC] rounded-xl px-3 py-1.5 text-xs font-medium"
                >
                  {t.change}
                </button>
              </div>
            ) : (
              <button
                onClick={() => fileInputRef.current?.click()}
                className="w-full h-40 bg-[#111118] border-2 border-dashed border-[#1E1E2E] hover:border-indigo-500/50 rounded-2xl flex flex-col items-center justify-center gap-2 transition-colors"
              >
                <Camera size={28} className="text-[#64748B]" />
                <span className="text-sm text-[#64748B]">
                  {t.tapToSelectPhoto}
                </span>
              </button>
            )}
          </div>
          <div>
            <label className="block text-sm font-medium text-[#F8FAFC] mb-1.5">
              {t.additionalDescription}
            </label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={t.descriptionPlaceholder}
              className="w-full bg-[#0A0A0F] border border-[#1E1E2E] focus:border-indigo-500 rounded-xl px-4 py-2.5 text-[#F8FAFC] placeholder-[#64748B] outline-none transition-colors"
            />
          </div>
        </div>
      )}

      {/* Manual Tab */}
      {tab === 'manual' && (
        <div className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-[#F8FAFC] mb-1.5">
              {t.foodName}
            </label>
            <input
              type="text"
              value={manualName}
              onChange={(e) => setManualName(e.target.value)}
              placeholder={t.foodNamePlaceholder}
              className="w-full bg-[#0A0A0F] border border-[#1E1E2E] focus:border-indigo-500 rounded-xl px-4 py-2.5 text-[#F8FAFC] placeholder-[#64748B] outline-none transition-colors"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-[#F8FAFC] mb-1.5">
              {t.kcal}
            </label>
            <input
              type="number"
              inputMode="numeric"
              min={0}
              step={1}
              value={manualCalories}
              onChange={(e) => setManualCalories(e.target.value)}
              placeholder="0"
              className="w-full bg-[#0A0A0F] border border-[#1E1E2E] focus:border-indigo-500 rounded-xl px-4 py-2.5 text-[#F8FAFC] placeholder-[#64748B] outline-none transition-colors"
            />
          </div>
          <div className="bg-[#111118] border border-[#1E1E2E] rounded-xl overflow-hidden">
            <button
              onClick={() => setManualMacrosOpen((v) => !v)}
              className="w-full flex items-center justify-between px-4 py-3 text-left"
            >
              <span className="text-sm text-[#64748B]">
                {t.macros} ({t.optional})
              </span>
              <ChevronDown
                size={15}
                className={`text-[#64748B] transition-transform duration-200 ${manualMacrosOpen ? 'rotate-180' : ''}`}
              />
            </button>
            {manualMacrosOpen && (
              <div className="grid grid-cols-2 gap-3 px-4 pb-4 border-t border-[#1E1E2E] pt-3">
                <div>
                  <label className="block text-xs text-[#64748B] mb-1.5">
                    {t.protein}
                  </label>
                  <div className="relative">
                    <input
                      type="number"
                      inputMode="decimal"
                      min={0}
                      step={0.1}
                      value={manualProtein}
                      onChange={(e) => setManualProtein(e.target.value)}
                      placeholder="0"
                      className="w-full bg-[#0A0A0F] border border-[#1E1E2E] focus:border-indigo-500 rounded-xl px-3 py-2 text-[#F8FAFC] placeholder-[#64748B] outline-none text-sm pr-7"
                    />
                    <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-indigo-400">
                      {t.gramUnit}
                    </span>
                  </div>
                </div>
                <div>
                  <label className="block text-xs text-[#64748B] mb-1.5">
                    {t.carbs}
                  </label>
                  <div className="relative">
                    <input
                      type="number"
                      inputMode="decimal"
                      min={0}
                      step={0.1}
                      value={manualCarbs}
                      onChange={(e) => setManualCarbs(e.target.value)}
                      placeholder="0"
                      className="w-full bg-[#0A0A0F] border border-[#1E1E2E] focus:border-indigo-500 rounded-xl px-3 py-2 text-[#F8FAFC] placeholder-[#64748B] outline-none text-sm pr-7"
                    />
                    <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-emerald-400">
                      {t.gramUnit}
                    </span>
                  </div>
                </div>
                <div>
                  <label className="block text-xs text-[#64748B] mb-1.5">
                    {t.fat}
                  </label>
                  <div className="relative">
                    <input
                      type="number"
                      inputMode="decimal"
                      min={0}
                      step={0.1}
                      value={manualFat}
                      onChange={(e) => setManualFat(e.target.value)}
                      placeholder="0"
                      className="w-full bg-[#0A0A0F] border border-[#1E1E2E] focus:border-indigo-500 rounded-xl px-3 py-2 text-[#F8FAFC] placeholder-[#64748B] outline-none text-sm pr-7"
                    />
                    <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-amber-400">
                      {t.gramUnit}
                    </span>
                  </div>
                </div>
                <div>
                  <label className="block text-xs text-[#64748B] mb-1.5">
                    {t.fiber}
                  </label>
                  <div className="relative">
                    <input
                      type="number"
                      inputMode="decimal"
                      min={0}
                      step={0.1}
                      value={manualFiber}
                      onChange={(e) => setManualFiber(e.target.value)}
                      placeholder="0"
                      className="w-full bg-[#0A0A0F] border border-[#1E1E2E] focus:border-indigo-500 rounded-xl px-3 py-2 text-[#F8FAFC] placeholder-[#64748B] outline-none text-sm pr-7"
                    />
                    <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-rose-400">
                      {t.gramUnit}
                    </span>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Quantity & Notes */}
      <div className="space-y-4 mt-4">
        <div>
          <label className="block text-sm font-medium text-[#F8FAFC] mb-1.5">
            {t.quantity}
          </label>
          <input
            type="text"
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
            placeholder={t.quantityPlaceholder}
            className="w-full bg-[#0A0A0F] border border-[#1E1E2E] focus:border-indigo-500 rounded-xl px-4 py-2.5 text-[#F8FAFC] placeholder-[#64748B] outline-none transition-colors"
          />
        </div>
        <div>
          <label className="block text-sm font-medium text-[#F8FAFC] mb-1.5">
            {t.notes}
          </label>
          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder={t.notesPlaceholder}
            className="w-full bg-[#0A0A0F] border border-[#1E1E2E] focus:border-indigo-500 rounded-xl px-4 py-2.5 text-[#F8FAFC] placeholder-[#64748B] outline-none transition-colors"
          />
        </div>
      </div>

      {/* Analyze / Save Button */}
      {tab === 'manual' ? (
        <button
          onClick={handleManualSave}
          disabled={manualSaving || !manualName.trim() || !manualCalories}
          className="w-full mt-5 flex items-center justify-center gap-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl px-5 py-2.5 font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {manualSaving ? (
            <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
          ) : (
            <CheckCircle size={16} />
          )}
          {t.saveToDiary}
        </button>
      ) : (
        <button
          onClick={handleAnalyze}
          disabled={
            phase === 'analyzing' ||
            (tab === 'text' && (!text.trim() || text.length > 500)) ||
            (tab === 'photo' && !imageFile)
          }
          className="w-full mt-5 flex items-center justify-center gap-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl px-5 py-2.5 font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {phase === 'idle' && (
            <>
              <Sparkles size={16} /> {t.analyzeWithAI}
            </>
          )}
          {phase === 'analyzing' && <>{t.analyzing}</>}
          {phase === 'done' && (
            <>
              <Sparkles size={16} /> {t.reanalyze}
            </>
          )}
          {phase === 'error' && (
            <>
              <Sparkles size={16} /> {t.analyzeWithAI}
            </>
          )}
        </button>
      )}

      {/* ANALYZING STATE */}
      {tab !== 'manual' && phase === 'analyzing' && (
        <div className="mt-5 bg-[#111118] border border-indigo-500/30 rounded-2xl p-5">
          <div className="flex items-center gap-4 mb-4">
            <div className="w-10 h-10 rounded-full bg-indigo-600/20 flex items-center justify-center flex-shrink-0">
              <span className="w-5 h-5 border-2 border-indigo-400/30 border-t-indigo-400 rounded-full animate-spin block" />
            </div>
            <div>
              <p className="text-sm font-semibold text-[#F8FAFC]">
                {t.analyzingNutrition}
              </p>
              <p className="text-xs text-[#64748B] mt-0.5">
                {t.calculatingCalories}
              </p>
            </div>
          </div>
          <div className="space-y-2">
            <div className="h-5 bg-[#1A1A24] rounded-lg animate-pulse w-2/3" />
            <div className="h-8 bg-[#1A1A24] rounded-lg animate-pulse w-1/3" />
            <div className="grid grid-cols-3 gap-2 mt-3">
              <div className="h-10 bg-[#1A1A24] rounded-lg animate-pulse" />
              <div className="h-10 bg-[#1A1A24] rounded-lg animate-pulse" />
              <div className="h-10 bg-[#1A1A24] rounded-lg animate-pulse" />
            </div>
          </div>
        </div>
      )}

      {/* ERROR STATE */}
      {tab !== 'manual' && phase === 'error' && validationError && (
        <div className="mt-5 bg-[#111118] border border-red-500/30 rounded-2xl p-5">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-full bg-red-500/10 flex items-center justify-center flex-shrink-0 mt-0.5">
              <AlertCircle size={20} className="text-red-400" />
            </div>
            <div className="flex-1">
              <p className="text-sm font-semibold text-red-400 mb-1">
                {t.couldntAnalyze}
              </p>
              <p className="text-sm text-[#64748B] leading-relaxed">
                {validationError}
              </p>
              <button
                onClick={() => {
                  setPhase('idle');
                  setValidationError(null);
                }}
                className="mt-3 text-sm text-indigo-400 hover:text-indigo-300 font-medium transition-colors"
              >
                {t.tryAgain}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* DONE STATE — result card */}
      {tab !== 'manual' && phase === 'done' && result && (
        <div className="mt-4 bg-[#111118] border border-[#1E1E2E] rounded-2xl p-4">
          <div className="flex items-start justify-between mb-3">
            <div>
              <h3 className="font-semibold text-[#F8FAFC]">{result.name}</h3>
              <p className="text-2xl font-bold text-[#F8FAFC] mt-1">
                {result.calories}{' '}
                <span className="text-sm font-normal text-[#64748B]">
                  {t.kcal}
                </span>
              </p>
            </div>
            <ConfidenceBadge confidence={result.confidence} />
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div className="bg-[#0A0A0F] rounded-xl p-3 text-center">
              <p className="text-xs text-[#64748B] mb-1">{t.protein}</p>
              <p className="font-bold text-indigo-400">
                {result.protein}
                {t.gramUnit}
              </p>
            </div>
            <div className="bg-[#0A0A0F] rounded-xl p-3 text-center">
              <p className="text-xs text-[#64748B] mb-1">{t.carbs}</p>
              <p className="font-bold text-emerald-400">
                {result.carbs}
                {t.gramUnit}
              </p>
            </div>
            <div className="bg-[#0A0A0F] rounded-xl p-3 text-center">
              <p className="text-xs text-[#64748B] mb-1">{t.fat}</p>
              <p className="font-bold text-amber-400">
                {result.fat}
                {t.gramUnit}
              </p>
            </div>
          </div>
          {result.fiber > 0 && (
            <p className="text-xs text-[#64748B] mt-2 text-center">
              {t.fiber}:{' '}
              <span className="font-semibold text-rose-400">
                {result.fiber}
                {t.gramUnit}
              </span>
            </p>
          )}
          <div className="flex gap-2 mt-4">
            <button
              onClick={handleSave}
              disabled={saving}
              className="flex-1 flex items-center justify-center gap-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl px-5 py-2.5 font-semibold transition-colors disabled:opacity-50"
            >
              {saving ? (
                <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
              ) : (
                <CheckCircle size={16} />
              )}
              {t.saveToDiary}
            </button>
            <button
              onClick={handleSaveFavorite}
              disabled={saving}
              className="flex items-center justify-center bg-[#1A1A24] hover:bg-[#2A2A3E] border border-[#1E1E2E] text-amber-400 rounded-xl px-3 py-2.5 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              title={isFavorite ? t.removeFromFavorites : t.saveToFavorites}
            >
              <Star size={16} fill={isFavorite ? 'currentColor' : 'none'} />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
