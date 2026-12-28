import type { UserProfile } from './types';

export function calculateBMR(
  age: number,
  weight: number,
  height: number,
  gender: 'male' | 'female',
): number {
  if (gender === 'male') {
    return 10 * weight + 6.25 * height - 5 * age + 5;
  } else {
    return 10 * weight + 6.25 * height - 5 * age - 161;
  }
}

export function getActivityMultiplier(
  activityLevel: UserProfile['activity_level'],
): number {
  const multipliers = {
    sedentary: 1.2,
    lightly_active: 1.375,
    moderately_active: 1.55,
    very_active: 1.725,
    extremely_active: 1.9,
  };
  return multipliers[activityLevel];
}

export function calculateTDEE(
  bmr: number,
  activityLevel: UserProfile['activity_level'],
): number {
  return Math.round(bmr * getActivityMultiplier(activityLevel));
}

export function calculateDailyTarget(
  tdee: number,
  goal: UserProfile['goal'],
): number {
  const adjustments = {
    lose: -500,
    maintain: 0,
    gain: 300,
  };
  return tdee + adjustments[goal];
}

export function getDynamicTarget(
  baseTarget: number,
  caloriesBurned: number,
): number {
  return baseTarget + caloriesBurned;
}

/**
 * Safety floor for the AUTOMATIC target (common practice in calorie apps, e.g. Hoot):
 * a -500 deficit on a small, sedentary person can otherwise drop below what is
 * reasonable without supervision. Manual targets are not floored here.
 */
export const MIN_AUTO_CALORIES = { female: 1200, male: 1500 } as const;

export function calculateFromProfile(
  profile: Pick<
    UserProfile,
    'age' | 'weight' | 'height' | 'gender' | 'activity_level' | 'goal'
  >,
): number {
  const bmr = calculateBMR(
    profile.age,
    profile.weight,
    profile.height,
    profile.gender,
  );
  const tdee = calculateTDEE(bmr, profile.activity_level);
  return Math.max(
    MIN_AUTO_CALORIES[profile.gender],
    calculateDailyTarget(tdee, profile.goal),
  );
}

/** Manual calorie target bounds (validated in Settings). */
export const MANUAL_CALORIES_MIN = 1000;
export const MANUAL_CALORIES_MAX = 6000;

// ---------------------------------------------------------------------------
// Macro targets — "protein first, fat second, carbs fill the rest"
// (the order used by MacroFactor, Carbon, Hoot). Protein is scaled to LEAN mass,
// like MacroFactor/Carbon, so people with more body fat don't get inflated targets.
// ---------------------------------------------------------------------------

/**
 * Body-fat % estimate from BMI (Deurenberg et al., 1991):
 * 1.2·BMI + 0.23·age − 10.8·sex − 5.4  (sex: male = 1, female = 0).
 * Rough (±4–5 %), but MacroFactor notes that even rough estimates are enough for
 * scaling protein. Clamped to a plausible adult range.
 */
export function estimateBodyFatPct(
  weight: number,
  height: number,
  age: number,
  gender: UserProfile['gender'],
): number {
  const bmi = weight / (height / 100) ** 2;
  const pct = 1.2 * bmi + 0.23 * age - 10.8 * (gender === 'male' ? 1 : 0) - 5.4;
  return Math.min(60, Math.max(5, pct));
}

/**
 * g protein per kg LEAN mass — calibrated for people who lift (the app's audience).
 * Evidence: gains plateau around 1.6 g/kg bodyweight with an upper CI of ~2.2
 * (Morton 2018); MacroFactor's lifter range is 1.6–2.2 g/kg; in a deficit more
 * protein preserves more muscle (Helms 2014: 2.3–3.1 g/kg FFM; linear dose-response
 * in the 2025 meta-regression). Energy surplus spares protein, so gain < maintain < lose.
 * For a ~20 % body-fat man this is ≈ 2.2 / 2.0 / 1.8 g/kg bodyweight.
 */
export const PROTEIN_PER_KG_LEAN_MASS: Record<UserProfile['goal'], number> = {
  lose: 2.8,
  maintain: 2.5,
  gain: 2.3,
};

/** Fat: ~30 % of calories (Hoot, most apps), never below 0.6 g/kg bodyweight. */
export const FAT_CALORIE_SHARE = 0.3;
export const FAT_MIN_PER_KG = 0.6;

export interface MacroTargets {
  protein: number;
  carbs: number;
  fat: number;
}

/**
 * Daily macro targets in grams.
 * - Protein and fat come from the BASE calorie target and body data.
 * - Carbs take the rest of the base target, PLUS all calories burned from logged
 *   activity (training is fuelled by carbs; it shouldn't raise protein or fat).
 */
export function getMacroTargets(input: {
  baseCalories: number;
  burnedCalories: number;
  weight: number;
  height: number;
  age: number;
  gender: UserProfile['gender'];
  goal: UserProfile['goal'];
}): MacroTargets {
  const { baseCalories, burnedCalories, weight, height, age, gender, goal } =
    input;
  const leanMass =
    weight * (1 - estimateBodyFatPct(weight, height, age, gender) / 100);
  const protein = Math.round(leanMass * PROTEIN_PER_KG_LEAN_MASS[goal]);
  const fat = Math.round(
    Math.max((baseCalories * FAT_CALORIE_SHARE) / 9, weight * FAT_MIN_PER_KG),
  );
  const carbsFromBase = Math.max(0, (baseCalories - protein * 4 - fat * 9) / 4);
  const carbs = Math.round(carbsFromBase + Math.max(0, burnedCalories) / 4);
  return { protein, carbs, fat };
}

export const MIN_FIBER_TARGET = 25;

/**
 * Daily fiber target — a minimum, not a cap.
 * 14 g per 1000 kcal (DRI guideline), computed from the BASE calorie target —
 * calories burned from activity intentionally do not raise it.
 * Floored at 25 g (EFSA / WHO adult minimum) so low-calorie diets don't get a too-low target.
 */
export function getFiberTarget(baseCalorieTarget: number): number {
  return Math.max(
    MIN_FIBER_TARGET,
    Math.round((baseCalorieTarget * 14) / 1000),
  );
}
