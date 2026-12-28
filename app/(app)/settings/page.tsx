'use client';

import { useState, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { Save, LogOut } from 'lucide-react';
import { toast } from 'sonner';
import { useQueryClient } from '@tanstack/react-query';
import { createClient } from '@/lib/supabase/client';
import {
  MANUAL_CALORIES_MAX,
  MANUAL_CALORIES_MIN,
  calculateFromProfile,
  getFiberTarget,
  getMacroTargets,
} from '@/lib/calculations';
import { invalidateTargets, recordCalorieTarget } from '@/lib/targets';
import WeightSection from '@/components/WeightSection';
import type { UserProfile } from '@/lib/types';
import { useProfile, useUser } from '@/lib/queries';
import { useLocale } from '@/lib/locale-context';
import type { Locale } from '@/lib/i18n';
import AvatarUpload from '@/components/AvatarUpload';

type ProfileFields = Pick<
  UserProfile,
  'age' | 'weight' | 'height' | 'gender' | 'goal' | 'activity_level'
>;

export default function SettingsPage() {
  const { t, locale, setLocale } = useLocale();
  const router = useRouter();
  const [saving, setSaving] = useState(false);

  const [ageStr, setAgeStr] = useState('');
  const [age, setAge] = useState<number | undefined>(undefined);

  const [heightStr, setHeightStr] = useState('');
  const [height, setHeight] = useState<number | undefined>(undefined);

  // Goal weight is optional: '' → null, invalid → undefined.
  const [goalWeightStr, setGoalWeightStr] = useState('');
  const [goalWeight, setGoalWeight] = useState<number | null | undefined>(null);

  const [gender, setGender] = useState<UserProfile['gender']>('male');
  const [goal, setGoal] = useState<UserProfile['goal']>('maintain');
  const [activityLevel, setActivityLevel] =
    useState<UserProfile['activity_level']>('moderately_active');

  const [waterGoalStr, setWaterGoalStr] = useState('2000');
  const [waterGoal, setWaterGoal] = useState<number | undefined>(2000);

  const [targetMode, setTargetMode] =
    useState<UserProfile['calorie_target_mode']>('auto');
  const [manualTargetStr, setManualTargetStr] = useState('');
  const [manualTarget, setManualTarget] = useState<number | undefined>(
    undefined,
  );

  const supabase = useMemo(() => createClient(), []);
  const queryClient = useQueryClient();

  const { data: user } = useUser();

  const { data: profileData } = useProfile();

  // Sync the form whenever a new profile object arrives (initial load / after save),
  // adjusting state during render instead of in an effect.
  const [syncedProfile, setSyncedProfile] = useState<
    UserProfile | null | undefined
  >(undefined);
  if (profileData && profileData !== syncedProfile) {
    setSyncedProfile(profileData);
    setAgeStr(String(profileData.age));
    setAge(profileData.age);
    setHeightStr(String(profileData.height));
    setHeight(profileData.height);
    setGoalWeightStr(
      profileData.goal_weight != null ? String(profileData.goal_weight) : '',
    );
    setGoalWeight(
      profileData.goal_weight != null ? Number(profileData.goal_weight) : null,
    );
    setGender(profileData.gender);
    setGoal(profileData.goal);
    setActivityLevel(profileData.activity_level);
    setWaterGoalStr(String(profileData?.daily_water_goal ?? 2000));
    setWaterGoal(profileData?.daily_water_goal ?? 2000);
    setTargetMode(profileData.calorie_target_mode ?? 'auto');
    setManualTargetStr(String(profileData.daily_calorie_target));
    setManualTarget(profileData.daily_calorie_target);
  }

  const isLoading = !user || profileData === undefined;

  // Weight is owned by the weight log (WeightSection), not by this form.
  const weight = profileData ? Number(profileData.weight) : undefined;

  const autoTarget =
    age !== undefined && weight !== undefined && height !== undefined
      ? calculateFromProfile({
          age,
          weight,
          height,
          gender,
          goal,
          activity_level: activityLevel,
        } as ProfileFields)
      : null;
  const effectiveTarget = targetMode === 'auto' ? autoTarget : manualTarget;

  const macroPreview =
    effectiveTarget != null &&
    age !== undefined &&
    weight !== undefined &&
    height !== undefined
      ? getMacroTargets({
          baseCalories: effectiveTarget,
          burnedCalories: 0,
          weight,
          height,
          age,
          gender,
          goal,
        })
      : null;

  const hasChanges = profileData
    ? age !== profileData.age ||
      height !== profileData.height ||
      goalWeight !==
        (profileData.goal_weight != null
          ? Number(profileData.goal_weight)
          : null) ||
      gender !== profileData.gender ||
      goal !== profileData.goal ||
      activityLevel !== profileData.activity_level ||
      waterGoal !== (profileData?.daily_water_goal ?? 2000) ||
      targetMode !== profileData.calorie_target_mode ||
      effectiveTarget !== profileData.daily_calorie_target
    : false;

  const formValid =
    age !== undefined &&
    height !== undefined &&
    weight !== undefined &&
    goalWeight !== undefined &&
    waterGoal !== undefined &&
    effectiveTarget != null;

  async function handleSave() {
    if (
      !user ||
      !profileData ||
      !formValid ||
      age === undefined ||
      height === undefined ||
      weight === undefined ||
      goalWeight === undefined ||
      waterGoal === undefined ||
      effectiveTarget == null
    ) {
      toast.error(t.pleaseFillAllFields);
      return;
    }
    setSaving(true);

    const profileFields: ProfileFields = {
      age,
      weight,
      height,
      gender,
      goal,
      activity_level: activityLevel,
    };

    const { error } = await supabase.from('user_profiles').upsert(
      {
        user_id: user.id,
        ...profileFields,
        goal_weight: goalWeight,
        calorie_target_mode: targetMode,
        daily_calorie_target: effectiveTarget,
        daily_water_goal: waterGoal,
        onboarding_completed: true,
      },
      { onConflict: 'user_id' },
    );

    if (error) {
      toast.error(t.failedToSave + ': ' + error.message);
    } else {
      if (effectiveTarget !== profileData.daily_calorie_target) {
        await recordCalorieTarget(supabase, user.id, effectiveTarget).catch(
          (e) => console.error('Failed to record calorie target:', e),
        );
      }
      // Keep the JWT mirror in sync (see proxy.ts onboarding check).
      if (user.user_metadata?.onboarding_completed !== true) {
        await supabase.auth.updateUser({
          data: { onboarding_completed: true },
        });
      }
      toast.success(t.profileUpdated);
      invalidateTargets(queryClient, user.id);
    }
    setSaving(false);
  }

  async function handleLogout() {
    await supabase.auth.signOut();
    queryClient.clear();
    router.push('/login');
  }

  const inputClass =
    'w-full bg-[#0A0A0F] border border-[#1E1E2E] focus:border-indigo-500 rounded-xl px-4 py-2.5 text-[#F8FAFC] placeholder-[#64748B] outline-none transition-colors';
  const selectClass =
    'w-full bg-[#0A0A0F] border border-[#1E1E2E] focus:border-indigo-500 rounded-xl px-4 py-2.5 text-[#F8FAFC] outline-none transition-colors appearance-none';

  if (isLoading) {
    return (
      <div className="p-4">
        <div className="h-8 bg-[#111118] rounded-xl animate-pulse mb-6 w-36" />
        <div className="space-y-4">
          {[1, 2, 3, 4, 5, 6].map((i) => (
            <div
              key={i}
              className="h-12 bg-[#111118] rounded-xl animate-pulse"
            />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="p-4">
      {/* Header */}
      <div className="mb-6 pt-2">
        <h1 className="text-lg font-bold text-[#F8FAFC]">{t.settings}</h1>
      </div>

      {/* Account info */}
      <div className="bg-[#111118] border border-[#1E1E2E] rounded-2xl p-4 mb-5 space-y-4">
        {user && (
          <AvatarUpload
            userId={user.id}
            avatarUrl={profileData?.avatar_url ?? null}
            email={user.email ?? ''}
          />
        )}
        <div>
          <p className="text-xs text-[#64748B] mb-1">{t.account}</p>
          <p className="font-medium text-[#F8FAFC]">{user?.email}</p>
        </div>
      </div>

      {/* Weight log + goal progress (saves on its own, independent of the form) */}
      {profileData && <WeightSection profile={profileData} />}

      {/* Language Section */}
      <div className="bg-[#111118] border border-[#1E1E2E] rounded-2xl p-4 mb-5">
        <p className="text-xs text-[#64748B] mb-3">{t.language}</p>
        <div className="grid grid-cols-2 gap-3">
          <button
            onClick={() => setLocale('en' as Locale)}
            className={`py-2.5 rounded-xl text-sm font-semibold transition-colors ${
              locale === 'en'
                ? 'bg-indigo-600 text-white'
                : 'bg-[#0A0A0F] border border-[#1E1E2E] text-[#64748B] hover:text-[#F8FAFC]'
            }`}
          >
            🇬🇧 {t.english}
          </button>
          <button
            onClick={() => setLocale('bg' as Locale)}
            className={`py-2.5 rounded-xl text-sm font-semibold transition-colors ${
              locale === 'bg'
                ? 'bg-indigo-600 text-white'
                : 'bg-[#0A0A0F] border border-[#1E1E2E] text-[#64748B] hover:text-[#F8FAFC]'
            }`}
          >
            🇧🇬 {t.bulgarian}
          </button>
        </div>
      </div>

      {/* Profile fields */}
      <div className="space-y-4">
        <h2 className="text-sm font-semibold text-[#64748B] uppercase tracking-wide">
          {t.profile}
        </h2>

        <div className="grid grid-cols-3 gap-3">
          <div>
            <label className="block text-sm font-medium text-[#F8FAFC] mb-1.5">
              {t.age}
            </label>
            <input
              type="number"
              inputMode="numeric"
              value={ageStr}
              onChange={(e) => {
                const val = e.target.value;
                setAgeStr(val);
                const n = parseInt(val, 10);
                if (!isNaN(n) && n >= 10 && n <= 120) {
                  setAge(n);
                } else {
                  setAge(undefined);
                }
              }}
              className={inputClass}
              placeholder="25"
              min={10}
              max={120}
            />
            {ageStr && age === undefined && (
              <p className="text-xs text-red-400 mt-1">{t.invalidAge}</p>
            )}
          </div>
          <div>
            <label className="block text-sm font-medium text-[#F8FAFC] mb-1.5">
              {t.height} (cm)
            </label>
            <input
              type="number"
              inputMode="decimal"
              value={heightStr}
              onChange={(e) => {
                const val = e.target.value;
                setHeightStr(val);
                const n = parseFloat(val);
                if (!isNaN(n) && n >= 100 && n <= 250) {
                  setHeight(n);
                } else {
                  setHeight(undefined);
                }
              }}
              className={inputClass}
              placeholder="175"
              min={100}
              max={250}
              step={0.1}
            />
            {heightStr && height === undefined && (
              <p className="text-xs text-red-400 mt-1">{t.invalidHeight}</p>
            )}
          </div>
          <div>
            <label className="block text-sm font-medium text-[#F8FAFC] mb-1.5 truncate">
              {t.goalWeight}
            </label>
            <input
              type="number"
              inputMode="decimal"
              value={goalWeightStr}
              onChange={(e) => {
                const val = e.target.value;
                setGoalWeightStr(val);
                if (val.trim() === '') {
                  setGoalWeight(null);
                  return;
                }
                const n = parseFloat(val);
                setGoalWeight(
                  !isNaN(n) && n >= 20 && n <= 300
                    ? Math.round(n * 10) / 10
                    : undefined,
                );
              }}
              className={inputClass}
              placeholder={t.optional}
              min={20}
              max={300}
              step={0.1}
            />
            {goalWeight === undefined && (
              <p className="text-xs text-red-400 mt-1">{t.invalidGoalWeight}</p>
            )}
          </div>
        </div>

        <div>
          <label className="block text-sm font-medium text-[#F8FAFC] mb-1.5">
            {t.biologicalSex}
          </label>
          <select
            value={gender}
            onChange={(e) => setGender(e.target.value as UserProfile['gender'])}
            className={selectClass}
          >
            <option value="male">{t.male}</option>
            <option value="female">{t.female}</option>
          </select>
        </div>

        <div>
          <label className="block text-sm font-medium text-[#F8FAFC] mb-1.5">
            {t.goal}
          </label>
          <select
            value={goal}
            onChange={(e) => setGoal(e.target.value as UserProfile['goal'])}
            className={selectClass}
          >
            <option value="lose">{t.loseWeight}</option>
            <option value="maintain">{t.maintainWeight}</option>
            <option value="gain">{t.gainMuscle}</option>
          </select>
        </div>

        <div>
          <label className="block text-sm font-medium text-[#F8FAFC] mb-1.5">
            {t.activityLevel}
          </label>
          <select
            value={activityLevel}
            onChange={(e) =>
              setActivityLevel(e.target.value as UserProfile['activity_level'])
            }
            className={selectClass}
          >
            <option value="sedentary">{t.sedentary}</option>
            <option value="lightly_active">{t.lightlyActive}</option>
            <option value="moderately_active">{t.moderatelyActive}</option>
            <option value="very_active">{t.veryActive}</option>
            <option value="extremely_active">{t.extremelyActive}</option>
          </select>
        </div>

        <div>
          <label className="block text-sm font-medium text-[#F8FAFC] mb-1.5">
            {t.dailyWaterGoal}
          </label>
          <input
            type="number"
            inputMode="numeric"
            value={waterGoalStr}
            onChange={(e) => {
              const val = e.target.value;
              setWaterGoalStr(val);
              const n = parseInt(val, 10);
              if (!isNaN(n) && n >= 500 && n <= 5000) {
                setWaterGoal(n);
              } else {
                setWaterGoal(undefined);
              }
            }}
            className={inputClass}
            placeholder="2000"
            min={500}
            max={5000}
            step={100}
          />
          {waterGoalStr && waterGoal === undefined && (
            <p className="text-xs text-red-400 mt-1">{t.invalidWaterGoal}</p>
          )}
        </div>

        {/* Daily calorie target: automatic (formula) or manual */}
        <div className="bg-[#111118] border border-[#1E1E2E] rounded-2xl p-4">
          <p className="text-sm font-medium text-[#F8FAFC] mb-3">
            {t.dailyCalorieTarget}
          </p>
          <div className="grid grid-cols-2 gap-2 mb-3">
            {(['auto', 'manual'] as const).map((mode) => (
              <button
                key={mode}
                onClick={() => setTargetMode(mode)}
                className={`py-2 rounded-xl text-sm font-semibold transition-colors ${
                  targetMode === mode
                    ? 'bg-indigo-600 text-white'
                    : 'bg-[#0A0A0F] border border-[#1E1E2E] text-[#64748B] hover:text-[#F8FAFC]'
                }`}
              >
                {mode === 'auto' ? t.targetAuto : t.targetManual}
              </button>
            ))}
          </div>

          {targetMode === 'auto' ? (
            <p className="text-2xl font-bold text-indigo-400">
              {autoTarget != null ? autoTarget.toLocaleString() : '–'}{' '}
              <span className="text-sm font-normal text-[#64748B]">
                {t.kcal}
              </span>
            </p>
          ) : (
            <div>
              <input
                type="number"
                inputMode="numeric"
                min={MANUAL_CALORIES_MIN}
                max={MANUAL_CALORIES_MAX}
                step={10}
                value={manualTargetStr}
                onChange={(e) => {
                  const val = e.target.value;
                  setManualTargetStr(val);
                  const n = Math.round(parseFloat(val));
                  setManualTarget(
                    !isNaN(n) &&
                      n >= MANUAL_CALORIES_MIN &&
                      n <= MANUAL_CALORIES_MAX
                      ? n
                      : undefined,
                  );
                }}
                className={inputClass}
                placeholder={autoTarget != null ? String(autoTarget) : '2000'}
              />
              {manualTarget === undefined && (
                <p className="text-xs text-red-400 mt-1">
                  {t.invalidManualTarget}
                </p>
              )}
            </div>
          )}
          <p className="text-xs text-[#64748B] mt-2">
            {targetMode === 'auto' ? t.autoTargetHint : t.manualTargetHint}
          </p>

          {macroPreview && effectiveTarget != null && (
            <div className="mt-4 pt-3 border-t border-[#1E1E2E]">
              <p className="text-xs text-[#64748B] mb-2">{t.macroTargets}</p>
              <div className="grid grid-cols-4 gap-2">
                {(
                  [
                    [t.protein, macroPreview.protein, 'text-indigo-400'],
                    [t.carbs, macroPreview.carbs, 'text-emerald-400'],
                    [t.fat, macroPreview.fat, 'text-amber-400'],
                    [t.fiber, getFiberTarget(effectiveTarget), 'text-rose-400'],
                  ] as const
                ).map(([label, value, color]) => (
                  <div
                    key={label}
                    className="bg-[#0A0A0F] rounded-xl p-2 text-center"
                  >
                    <p className="text-[10px] text-[#64748B] mb-0.5 truncate">
                      {label}
                    </p>
                    <p className={`text-sm font-bold tabular-nums ${color}`}>
                      {value}
                      {t.gramUnit}
                    </p>
                  </div>
                ))}
              </div>
              <p className="text-[10px] text-[#64748B] mt-2 leading-relaxed">
                {t.macroMethodHint}
              </p>
            </div>
          )}
        </div>

        <button
          onClick={handleSave}
          disabled={saving || !hasChanges || !formValid}
          className="w-full flex items-center justify-center gap-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl px-5 py-2.5 font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {saving ? (
            <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
          ) : (
            <Save size={16} />
          )}
          {t.saveChanges}
        </button>
      </div>

      {/* Logout */}
      <div className="mt-8 mb-4">
        <button
          onClick={handleLogout}
          className="w-full flex items-center justify-center gap-2 border border-red-500/30 text-red-400 hover:bg-red-500/10 rounded-xl px-5 py-2.5 font-semibold transition-colors"
        >
          <LogOut size={16} />
          {t.logout}
        </button>
      </div>
    </div>
  );
}
