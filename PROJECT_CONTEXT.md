# PROJECT_CONTEXT.md

> **Цел на този файл:** единствен източник на пълен контекст за проекта. Всеки бъдещ AI агент трябва да
> прочете САМО този файл и да има достатъчно знание за системата, без да преоткрива нещата от кода.
>
> **Последна актуализация:** 2026-12-28 (миграциите приложени в прод; отворените задачи/идеи преместени в `BACKLOG.md`)
>
> **Отворени задачи и идеи** (вкл. тестове и CI) са в [`BACKLOG.md`](BACKLOG.md).
> **Правилата за работа** (Definition of Done, код, git) са в [`AGENTS.md`](AGENTS.md) —
> `CLAUDE.md` и `GEMINI.md` го import-ват. Този файл описва СИСТЕМАТА; `AGENTS.md` — ПРОЦЕСА.
>
> **ЗАДЪЛЖИТЕЛНО:** при всяка значима промяна по кода/схемата/конфигурацията — добави ред в
> [раздел 10 «Дневник на промените»](#10-дневник-на-промените) и обнови датата горе.

---

## 1. Какво представлява проектът

**Calio** — AI-powered калориен и макро тракер като **PWA** (installable mobile-first web app).
Потребителят логва храна със снимка или текстово описание, или ръчно; активности с текстово описание
или ръчно. AI-ят (Google Gemini) оценява калории/макроси/изгорени калории. Приложението показва
дневен «пръстен» с калории, макро-барове, вода, история по месеци.

- **Аудитория:** **трениращи** (силови тренировки), които следят хранене/тегло — решено 2026-12-28; формулите (протеин) са калибрирани за тях. Засега единственият потребител е собственикът. UI е двуезичен (EN/BG).
- **Deploy модел:** Next.js App Router, предвиден за Vercel (serverless functions за API routes).
  PWA service worker се генерира от `@ducanh2912/next-pwa` в `public/` при `next build`
  (изключен в development).
- **Single repo.** Няма отделен backend — «backend»-ът е Supabase (Postgres + Auth + RLS)
  плюс двата Next.js API route-а за Gemini.

### Технологичен стек

| Слой | Технология |
|---|---|
| Framework | Next.js **16.1.6** (App Router, Turbopack), React **19.2.3** |
| Език | TypeScript 5, strict |
| Стилове | Tailwind CSS v4 (`@tailwindcss/postcss`), tw-animate-css. Тъмна тема хардкоднато. |
| Форматиране | **Prettier 3** (`.prettierrc.json`: single quotes, `;`, trailing commas, 80 cols) + `.editorconfig`. Целият код е форматиран (2026-12-28). `.vscode/settings.json` — format on save. |
| UI примитиви | lucide-react икони, `sonner` за toasts. Няма UI библиотека — компонентите са ръчно писани с Tailwind (shadcn `components/ui/*` изтрити 2026-12-28, никога не са ползвани). |
| Данни/кеш | `@tanstack/react-query` v5 (+ devtools) |
| Auth + DB | Supabase (`@supabase/ssr`, `@supabase/supabase-js`) — Postgres, Row Level Security, Google OAuth + email/password |
| AI | **`@google/genai`** (от 2026-12-28; преди legacy `@google/generative-ai`), модел **`gemini-3.8-flash`** — константа `GEMINI_MODEL` в `lib/ai/gemini.ts`. JSON mode + `responseJsonSchema` от zod. |
| Валидация | `zod` v4 (само в API routes: схема за Gemini → `z.toJSONSchema` + парсване на отговора) |
| PWA | `@ducanh2912/next-pwa` |

Име на пакета: `calio` (`package.json`). Node в разработка: v22.14.0.

---

## 2. Топология и конфигурация

### Environment променливи

Файл `.env.local` (в git-ignore чрез `.env*`). Пример: `.env.local.example`.

| Променлива | Употреба | Изложена на клиента? |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase project URL | **Да** (`NEXT_PUBLIC_`) |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase anon/publishable ключ | **Да** |
| `GEMINI_API_KEY` | Google Gemini API ключ | Не — само server-side в API routes |

> ⚠️ **Секрет в git-ignore-нат файл, но реален.** `.env.local` съдържа продукционни-изглеждащи
> стойности (Supabase URL `https://aopabzievltpcufinzte.supabase.co` и жив Gemini ключ). Не
> комитвай `.env.local`. Ако ключът течe — ротирай в Google AI Studio. Няма `.env.production`
> или Vercel config в repo-то — предполага се, че env-ите се задават в Vercel dashboard.

### Външни сервиси

| Сервис | За какво | Къде се конфигурира |
|---|---|---|
| **Supabase** | Postgres DB, Auth (session cookies), RLS | `NEXT_PUBLIC_SUPABASE_*`; клиенти в `lib/supabase/` |
| **Google Gemini** | оценка на храна/активност | `GEMINI_API_KEY`; извиква се в `app/api/analyze-*/route.ts` |
| **Google OAuth** | «Sign in with Google» | Конфигурира се в Supabase Auth providers; redirect към `/auth/callback` |

### Auth модел

- **Supabase session през cookies** (SSR). Няма собствен JWT.
- Три Supabase клиента:
  - `lib/supabase/client.ts` — browser (`createBrowserClient`), използва се навсякъде в client компонентите.
  - `lib/supabase/server.ts` — route handlers (`createServerClient` + `next/headers` cookies, `server-only`). Ползва се от двата API route-а (от 2026-12-28).
  - `proxy.ts` — свой `createServerClient` за guard логиката (трябва да пише cookies в response-а).
- **`proxy.ts`** (Next 16 името на middleware; преименуван от `middleware.ts` на 2026-12-28,
  функцията е `export async function proxy`) пази всички рутове (matcher изключва статики, `manifest.json`, `icon*.png`,
  `apple-touch-icon.png`, `/api/`, `/auth/callback`):
  1. lognat user на `/login`|`/register` → redirect към `/`
  2. non-user навсякъде освен `/login`|`/register` → redirect към `/login`
  3. чете `onboarding_completed` от JWT-то (`user.user_metadata.onboarding_completed`, налично от `getUser()` — нула extra заявки); само ако липсва (стар профил) → fallback към `user_profiles` read. Ако не е завършен и рутът не е `/onboarding` → redirect към `/onboarding`; ако е завършен и рутът е `/onboarding` → redirect към `/`. Огледалото се пише при завършване на онбординг и при `settings` save (`supabase.auth.updateUser`).
- API routes (`analyze-food`, `analyze-activity`) правят собствен `supabase.auth.getUser()` и връщат
  401 ако няма user. **`/api/*` е изключен от proxy-то**, така че тази вътрешна проверка е
  единствената защита на endpoint-ите. След нея — rate limit (§4 `ai_requests`).
- OAuth callback: `app/auth/callback/route.ts` разменя `code` за сесия, после redirect-ва към `/`
  с query params `cb_email` и `cb_provider=google`; клиентът (`app/(app)/page.tsx`) ги чете и
  ги записва в `localStorage` (`lib/lastUser.ts`) за «Continue as last user» на login екрана,
  след което ги маха от URL-а.

### Разминавания / TEMP настройки в конфигурацията

| Място | Проблем |
|---|---|
| `app/api/analyze-food/route.ts` `MAX_BASE64_LENGTH` | базиран на 5 MB; коментарите в промпта и грешката казват «max 5MB», но клиентът праща resize-нат JPEG ≤1024px @ 0.85 quality, обикновено много под това. |
| `next.config.ts:11` | `images.remotePatterns` разрешава `https://**` (всеки хост). Широко отворено; `photo_url` така или иначе не се попълва никъде (виж #6). |
| `app/layout.tsx:70` | `<html lang="en" className="dark">` — темата е винаги `dark` (няма light палитра, нарочно). `lang` в SSR е `en`, но `LocaleProvider` го пренасочва към активния locale при mount (от 2026-09-07). |
| `.claude/settings.local.json` | Съдържа allow-правила и пътища от **друг проект** (`agency-site`) — наследени, не се отнасят за Calio. |

---

## 3. Структура на кода

```
app/
  layout.tsx                 Root layout: <html lang="en" dark>, metadata/PWA, Inter font, Toaster, Providers
  providers.tsx              React Query (staleTime 5m, gcTime 10m, retry 1) + QueryCache.onError → toast `t.failedToLoad`
  globals.css                Tailwind v4 entry + тема токени
  not-found.tsx              404 страница
  (auth)/
    login/page.tsx           Google OAuth + email/парола вход; "Continue as last user" от localStorage
    register/page.tsx        Google OAuth + email sign-up (детектира "already exists")
  (app)/
    layout.tsx               Client layout: prefetch userQuery + profileQuery (lib/queries.ts), BottomNav, LocaleProvider, max-w 430px
    page.tsx                 ДАШБОРД (главен екран): CalorieRing, MacroBar x3 + FiberBar, WaterSection, food/activity списъци, date nav, sheets
    add/page.tsx             Добавяне на храна: табове text | photo | manual; AI анализ; favorites quick-add
    activity/page.tsx        Добавяне на активност: табове ai | manual; AI анализ; favorites quick-log
    history/page.tsx         История по месеци: summary карта (ср. kcal / общо +/- / дни; ср. P/C/F; фибри ср./ден + дни с цел), списък дни, навигация месеци
    settings/page.tsx        Профил (age/weight/height/gender/goal/activity_level), water goal, език, logout
    onboarding/page.tsx      Обвивка около OnboardingSteps; upsert на профила при завършване
  api/
    analyze-food/route.ts    POST: auth → валидация → rate limit → generateJson (Gemini validate+analyze) → отговор
    analyze-activity/route.ts POST: същото за активност; връща error_type enum
  auth/callback/route.ts     GET: OAuth code exchange → redirect с cb_email/cb_provider

components/
  BottomNav.tsx              Долна навигация (Home/History/+/Settings) + action sheet за "+" (Food|Activity)
  CalorieRing.tsx            SVG пръстен: consumed / (target = base + burned); червено при over
  MacroBar.tsx               Прогрес бар (карта) за протеин/въглехидрати/мазнини — 3 в grid-cols-3
  FiberBar.tsx               Тънък full-width ред под P/C/F: фибри current / target, ✓ при достигната цел (целта е минимум)
  FoodCard.tsx               Ред за храна: чипове P/C/F (+ `Fb` outline чип ако fiber > 0); тап отваря detail sheet; ✎ → sheet в edit; двойно-тап trash
  ActivityCard.tsx           Ред за активност; същите ✎ / delete бутони
  FoodDetailSheet.tsx        Модал за храна: view (4 кутийки P/C/F/Fiber) + ✎ Edit режим (layout като manual create: име → kcal → рамка «Макроси» 2x2 → quantity → notes), "Log again", toggle favorite
  ActivityDetailSheet.tsx    Модал за активност: същото (view + Edit + Log again + favorite)
  WaterSection.tsx           Вода: quick-add [200/250/350/500], прогрес, collapsible списък със записи
  DateNav.tsx                Стрелки ден напред/назад; "Днес"/"Вчера"/дата; спира на earliestDate и на днес
  ProfileSheet.tsx           Dropdown от аватара: Settings / History / Log out (показва avatar_url)
  AvatarUpload.tsx           Профилна снимка: resize 512px → Storage bucket avatars → user_profiles.avatar_url
  WeightSection.tsx          Settings карта: текущо тегло, до целта, графика, запис (тегло + дата), дневник с delete
  WeightChart.tsx            SVG линия тегло/време (x пропорционално на времето), линия за целево тегло, tap crosshair
  OnboardingSteps.tsx        4-стъпков онбординг: пол → мерки → цел → ниво активност; live calorie preview

lib/
  types.ts                   Всички TS интерфейси (UserProfile, FoodEntry, ActivityEntry, WaterEntry,
                             Favorite*, *Analysis, DailyStats). ⚠️ include-ва daily_water_goal и (косвено) locale
  calculations.ts            BMR (Mifflin-St Jeor) → TDEE (activity multiplier) → daily target (goal adjust)
                             lose -500 / maintain 0 / gain +300. getDynamicTarget(base, burned) = base+burned
                             getFiberTarget(base) = max(25, base×14/1000) — MIN_FIBER_TARGET = 25
                             calculateFromProfile → floor MIN_AUTO_CALORIES (жени 1200 / мъже 1500)
                             getMacroTargets(...) — протеин по чиста маса → мазнини → въглехидрати (виж §4)
  i18n.ts                    translations.en / translations.bg (голям обект), type Locale = 'en'|'bg'
  locale-context.tsx         LocaleProvider: чете/пише user_profiles.locale, sync-ва <html lang>; hook useLocale()
  query-keys.ts              invalidateDayData(qc, kind, date) — единна invalidation политика за food/activity/water
  queries.ts                 userQuery / profileQuery(userId) + hooks useUser() / useProfile() + unwrap() helper
  targets.ts                 useWeightEntries / useCalorieTargets, targetForDate(), recordCalorieTarget(),
                             syncProfileWithLatestWeight(), invalidateTargets()
  lastUser.ts                localStorage helpers + useLastUser() (useSyncExternalStore, hydration-safe)
  supabase/client.ts         createBrowserClient
  supabase/server.ts         createServerClient за route handlers (server-only)
  ai/gemini.ts               GEMINI_MODEL + generateJson(contents, zodSchema): JSON mode, AbortController timeout 25s, zod parse
  ai/rate-limit.ts           checkAndRecordAiRequest(): ≤ AI_DAILY_LIMIT (100) заявки / 24ч / user в ai_requests; fail-open при DB грешка

supabase/
  schema.sql                 ОГЛЕДАЛО на прод базата (таблици, RLS, индекси, триггери) — сверено 2026-09-10
  migrations/                история; крайното състояние живее в schema.sql
    20260316135148_add_favorite_activities_unique.sql   UNIQUE(user_id, name) на favorite_activities
    20260317_add_water.sql                              daily_water_goal колона + water_entries таблица
    20260907094605_add_locale.sql                       user_profiles.locale
    20260910101128_add_activity_duration.sql            activity_entries.duration_minutes + CHECK
    20260910120000_add_avatar.sql                       user_profiles.avatar_url + storage RLS
    20261228120000_add_ai_requests.sql                  ai_requests (rate limit) — приложена в прод 2026-12-28
    20261228130000_weight_and_targets.sql               weight_entries, calorie_target_history, goal_weight,
                                                        calorie_target_mode + backfill — приложена в прод 2026-12-28

proxy.ts                     Auth + onboarding guard (виж раздел 2) — Next 16 конвенция (бивш middleware.ts)
next.config.ts               ESM: withPWAInit(...) wrapper + images.remotePatterns https://**  + turbopack:{}
AGENTS.md                    Правила за работа (AI + хора); CLAUDE.md / GEMINI.md го import-ват
.prettierrc.json / .prettierignore / .editorconfig / .vscode/   Форматиране и editor настройки
```

### Конвенции, които агентът трябва да спазва

- **Route groups:** `(auth)` = неавтентикирани екрани, `(app)` = автентикирани (guard-нати от `proxy.ts`).
- **Всички страници в `(app)` са `'use client'`.** Данните се теглят client-side с React Query
  директно от Supabase (не през API routes). Query keys навсякъде:
  `['user']`, `['profile', userId]`, `['food_entries', date, userId]`,
  `['activity_entries', date, userId]`, `['water_entries', date, userId]`,
  `['favorite_foods', userId]`, `['favorite_activities', userId]`,
  `['history', year, month, userId]`, `['earliest_date', userId]`, `['earliest_month', userId]`.
  ⚠️ Invalidation често е с **частичен** key (напр. `['food_entries', date]` без userId) —
  разчита на prefix-match на React Query.
- `['user']` и `['profile']` са със `staleTime: Infinity` — четат се веднъж и се прегенерират само
  при явен invalidate/clear (logout прави `queryClient.clear()`). **Дефинирани САМО в
  `lib/queries.ts`** — страниците ползват `useUser()` / `useProfile()`. Под ключа `['profile', id]`
  винаги стои ЦЕЛИЯТ ред (преди activity page пишеше само `{weight}` под същия ключ — §7 #16).
- **Грешки при четене:** всеки `queryFn` хвърля при Supabase грешка (`unwrap(res)` или
  `if (error) throw error`). `QueryCache.onError` в `providers.tsx` показва един toast
  (`id: 'query-error'`, без спам). Никога не връщай `data ?? []` без проверка на `error`.
- **Без `setState` синхронно в `useEffect`** (ESLint `react-hooks/set-state-in-effect` е error).
  Шаблони в кода: detail sheet-овете се ремаунтват с `key={entry.id}` и инициализират state от
  props; settings синхронизира формата от профила «during render» (`syncedProfile`); дашбордът
  следи `?date=` по същия начин (`prevDateParam`); login чете localStorage с `useLastUser()`.
- **Дати:** навсякъде `new Date().toLocaleDateString('en-CA')` → `YYYY-MM-DD` низ. Сравнения на
  дати са лексикографски върху низа (`date < today`). DB колоната е `DATE`.
- **i18n:** всеки видим текст минава през `const { t } = useLocale()` и ключ в `lib/i18n.ts`.
  Нов текст → добави ключа И в `en`, И в `bg`. Не хардкодвай стрингове в JSX.
  Остатъчни хардкоднати (login/register/404, извън `LocaleProvider`): виж [раздел 7 #6](#7-известни-несъответствия-и-бъгове) / TASK-3.
- **Query invalidation:** food/activity/water mutation → **винаги** `invalidateDayData(queryClient, kind, date)`
  от `lib/query-keys.ts` (не invalidatвай единичен key). Точните keys (`['profile', userId]`,
  `['favorite_*', userId]`) си остават както са.
- **Цветове:** тъмна палитра с хекс литерали в className-и (`#0A0A0F` фон, `#111118` карти,
  `#1E1E2E` бордъри, `#F8FAFC` текст, `#64748B` muted, indigo/emerald/amber/red акценти).
  Няма CSS-променливи за тях — копирай стиловете от съседни компоненти.
- **Макро цветове — фиксирани навсякъде** (dashboard, карти, sheets, add, History):
  протеин `indigo-400/500` · въглехидрати `emerald-400/500` · мазнини `amber-400/500` ·
  фибри `rose-400/500`. Вода е `cyan`. Не въвеждай други цветове за макросите.
- **Мерни единици:** грамове винаги през `t.gramUnit` (`g` / `г`) — никога хардкоднато `г` или `g`
  в JSX. Изключение: чиповете в `FoodCard` (`P 12g`, `Fb 8g`) — латински съкращения, нарочно `g`.
- **Форми (create/edit):** етикети `text-sm font-medium text-[#F8FAFC] mb-1.5`, input-и
  `px-4 py-2.5 rounded-xl bg-[#0A0A0F]`; макросите — в рамка «Макроси (по избор)», grid 2x2,
  оцветен суфикс за единица. Ред: име → kcal → макроси → quantity → notes.
- **Delete UX:** двойно кликване с 3s таймаут за потвърждение (`confirmRef` + `setTimeout`).
  Копиран в FoodCard, ActivityCard, WaterSection, Favorite*Row.
- **Favorite match:** по име, case-insensitive (`.ilike('name', ...)`), не по id.

---

## 4. Backend / API / данни

### Supabase Postgres схема

Дефиниция: `supabase/schema.sql` — **огледало на реалната прод база** (сверено 2026-09-10:
колони + constraints + индекси). Миграциите в `supabase/migrations/` са историята; `schema.sql`
е крайното състояние. **RLS е ВКЛЮЧЕН на всички таблици**; политиката навсякъде е
`USING (auth.uid() = user_id)` за `FOR ALL` — потребител вижда/пипа само своите редове, затова
client-side заявките директно към таблиците са безопасни.

> **Range валидация:** базата НЯМА CHECK-ове за калории/макроси/age/weight/height. Единственият
> range CHECK е `chk_activity_duration_minutes` (0–1440). Всичко останало се валидира само в
> клиента. Не приемай, че DB-то пази граници.

#### `user_profiles`
| Поле | Тип | Бележки |
|---|---|---|
| `id` | UUID PK | |
| `user_id` | UUID FK→auth.users, UNIQUE, NOT NULL | ON DELETE CASCADE |
| `age` | INTEGER NOT NULL | **без DB CHECK** — само UI валидира 10–120 |
| `weight` | DECIMAL(5,2) NOT NULL | kg, **без DB CHECK** — UI валидира 20–300 |
| `height` | DECIMAL(5,2) NOT NULL | cm, **без DB CHECK** — UI валидира 100–250 |
| `gender` | TEXT NOT NULL | CHECK IN (`male`,`female`) |
| `goal` | TEXT NOT NULL | CHECK IN (`lose`,`maintain`,`gain`) |
| `activity_level` | TEXT NOT NULL | CHECK IN (`sedentary`,`lightly_active`,`moderately_active`,`very_active`,`extremely_active`) |
| `daily_calorie_target` | INTEGER NOT NULL | изчислено от `calculateFromProfile()` |
| `daily_water_goal` | INTEGER NOT NULL DEFAULT 2000 | UI валидира 500–5000 (без DB CHECK) |
| `onboarding_completed` | BOOLEAN DEFAULT false | canonical в DB; огледалва се в JWT `user_metadata` за proxy guard-а (от 2026-09-07) |
| `locale` | TEXT NOT NULL DEFAULT `'en'`, CHECK IN (`en`,`bg`) | ✅ добавена в `20260907094605_add_locale.sql`. Чете се/пише от `lib/locale-context.tsx`. (Преди 2026-09-07 колоната липсваше в прод и изборът на език не се пазеше.) |
| `avatar_url` | TEXT NULL | public URL на профилната снимка (Storage bucket `avatars`, `<uid>/avatar.jpg`). Миграция `20260910120000_add_avatar.sql`. |
| `goal_weight` | DECIMAL(5,2) NULL | Миграция `20261228130000`. Целево тегло, по избор; UI валидира 20–300. |
| `calorie_target_mode` | TEXT NOT NULL DEFAULT `'auto'`, CHECK IN (`auto`,`manual`) | Миграция `20261228130000`. `auto` → `daily_calorie_target` се смята от формулата (и при ново тегло); `manual` → стойността е въведена от потребителя (1000–6000) и теглото не я пипа. |
| `created_at`, `updated_at` | TIMESTAMPTZ DEFAULT now() | `updated_at` авто чрез триггер |

#### `food_entries`
| Поле | Тип | Бележки |
|---|---|---|
| `id` | UUID PK | |
| `user_id` | UUID FK, NOT NULL | |
| `date` | DATE NOT NULL | ден на записа (YYYY-MM-DD) |
| `name` | TEXT NOT NULL | |
| `calories` | INTEGER NOT NULL | **без DB CHECK** (AI/manual стойности директно) |
| `protein`,`carbs`,`fat` | DECIMAL(6,2) NULL | **без DB CHECK** |
| `fiber` | DECIMAL(6,2) NULL | **без DB CHECK** |
| `quantity` | TEXT NULL | свободен текст («1 чиния», «200г») |
| `photo_url` | TEXT NULL | **никога не се записва** (виж #6) |
| `ai_confidence` | DECIMAL(3,2) NULL | 0–1; NULL за ръчни/favorite записи |
| `notes` | TEXT NULL | |
| `created_at`,`updated_at` | TIMESTAMPTZ | триггер за updated_at |

Индекс: `idx_food_entries_user_date (user_id, date)`.

#### `activity_entries`
| Поле | Тип | Бележки |
|---|---|---|
| `id` | UUID PK | |
| `user_id` | UUID FK, NOT NULL | |
| `date` | DATE NOT NULL | |
| `description` | TEXT NOT NULL | (не `name`!) |
| `calories_burned` | INTEGER NOT NULL | **без DB CHECK** — UI/AI стойности |
| `duration_minutes` | INTEGER NULL | CHECK 0–1440 (`chk_activity_duration_minutes`, ЕДИНСТВЕНИЯТ range CHECK в базата); от AI `durationMinutes`, NULL за ръчни записи. Миграция `20260910101128_add_activity_duration.sql` (приложена в прод 2026-09-10) |
| `ai_confidence` | DECIMAL(3,2) NULL | |
| `notes` | TEXT NULL | |
| `created_at`,`updated_at` | TIMESTAMPTZ | триггер |

Индекс: `idx_activity_entries_user_date (user_id, date)`.

#### `water_entries` (миграция `20260317_add_water.sql`)
| Поле | Тип | Бележки |
|---|---|---|
| `id` | UUID PK | |
| `user_id` | UUID FK, NOT NULL | |
| `date` | DATE NOT NULL | |
| `amount_ml` | INTEGER NOT NULL | CHECK > 0 AND ≤ 5000 |
| `created_at` | TIMESTAMPTZ DEFAULT now() | няма `updated_at` |

Индекс: `idx_water_entries_user_date (user_id, date)`.

#### `favorite_foods`
`id`, `user_id` (FK, NOT NULL), `name` TEXT NOT NULL, `calories` INTEGER NOT NULL,
`protein`/`carbs`/`fat`/`fiber` DECIMAL(6,2) NULL, `use_count` INTEGER NOT NULL DEFAULT 1,
`created_at`.
**`UNIQUE (user_id, lower(name))`** (`favorite_foods_user_name_unique`) — case-insensitive;
кодът прави `.ilike('name', ...)` дедуп преди insert, DB-то я налага и без това.
Индекс `idx_favorite_foods_user_count (user_id, use_count DESC)` (Quick Add списъкът чете
 order by `use_count DESC`).

#### `favorite_activities`
`id`, `user_id` (FK, NOT NULL), `name` TEXT NOT NULL, `calories_burned` INTEGER NOT NULL,
`duration_minutes` INTEGER NULL, `use_count` INTEGER NOT NULL DEFAULT 1, `created_at`.
**Два** UNIQUE-а (историческо): `favorite_activities_user_id_name_key (user_id, name)` И
`favorite_activities_user_name_unique (user_id, lower(name))`. Индекс
`idx_favorite_activities_user_count (user_id, use_count DESC)`.
`lib/types.ts::FavoriteActivity` include-ва `duration_minutes: number | null`; **записва се**
при save на любимо (от 2026-09-10) и се пренася в `activity_entries` при «Log again».

#### `ai_requests` (миграция `20261228120000_add_ai_requests.sql`, в прод от 2026-12-28)
`id` BIGINT identity PK, `user_id` (FK, NOT NULL), `endpoint` TEXT CHECK IN
(`analyze-food`,`analyze-activity`), `created_at` TIMESTAMPTZ. Индекс `(user_id, created_at DESC)`.
RLS: **само SELECT и INSERT** на собствени редове — нарочно БЕЗ update/delete политика, иначе
потребителят би могъл да изтрие редовете си и да нулира лимита. При DB грешка `rate-limit.ts`
fail-ва **отворено** (логва грешка, пуска заявката) — лимитерът никога не спира AI функциите.

#### `weight_entries` (миграция `20261228130000_weight_and_targets.sql`, в прод от 2026-12-28)
`id` UUID PK, `user_id` (FK, NOT NULL), `date` DATE, `weight` DECIMAL(5,2), `created_at`.
**`UNIQUE (user_id, date)`** — един запис на ден (повторен запис за деня → upsert). RLS `FOR ALL`
own. Индекс `(user_id, date DESC)`. Backfill: по един запис от `user_profiles.weight`.
**`user_profiles.weight` = последният запис по дата** — поддържа се от
`syncProfileWithLatestWeight()` (`lib/targets.ts`) след всеки запис/изтриване. Settings формата
вече НЕ редактира теглото директно; онбордингът записва първия ред.

#### `calorie_target_history` (същата миграция, в прод от 2026-12-28)
`id`, `user_id`, `effective_date` DATE, `daily_calorie_target` INTEGER, `created_at`.
**`UNIQUE (user_id, effective_date)`**. RLS `FOR ALL` own. Ред = «от тази дата нататък базовата
цел е X». Пише се от `recordCalorieTarget()` при всяка промяна на `daily_calorie_target`
(онбординг, Settings save, ново/изтрито тегло в auto режим). Backfill: текущата цел с
`effective_date = 2000-01-01` (миналите реални цели са неизвестни → поведението за старите дни
не се променя).

#### Триггери
`update_updated_at()` PL/pgSQL функция + `BEFORE UPDATE` триггери на `user_profiles`,
`food_entries`, `activity_entries` (не на water/favorites).

#### Storage
Bucket **`avatars`** — public-read, всеки user пише само под `<uid>/` префикс (RLS политики в
`schema.sql` / `20260910120000_add_avatar.sql`). Файл: `<uid>/avatar.jpg`, `upsert:true`,
resize до 512px client-side (`components/AvatarUpload.tsx`). Public URL + `?v=timestamp`
cache-bust се записва в `user_profiles.avatar_url`.
> ⚠️ Bucket-ът се създава **ръчно** (Supabase dashboard → Storage → New bucket, name `avatars`,
> Public ✅) — не от SQL. Чак после пусни миграцията (политиките).

### API endpoints (Next.js route handlers)

Само два, и двата `POST`, и двата с еднаква структура:

#### `POST /api/analyze-food`
- **Body:** `{ text?, imageBase64?, mimeType?, description?, locale }` (JSON).
- **Auth:** `createClient()` от `lib/supabase/server.ts` → `getUser()`; 401 ако липсва.
- **Валидация:** `text` ≤ 500 знака; `imageBase64` низ ≤ `MAX_BASE64_LENGTH` (~5MB); поне едно от text/image.
- **Rate limit:** `checkAndRecordAiRequest(supabase, user.id, 'analyze-food')` → `429 { error: 'rate_limited' }`
  над лимита (клиентът показва `t.aiRateLimited`). Прави се СЛЕД валидацията.
- **Логика:** едно извикване на Gemini (`GEMINI_MODEL`) през `generateJson()`. Различен промпт за текст vs снимка.
  Промптът кара Gemini да: (1) реши дали е храна, (2) ако да — оцени калории/protein/carbs/fat/fiber/confidence,
  (3) ако не — дружелюбна причина. Снимковият промпт е много подробен за «цяла опаковка vs per-100g».
  Отговорът се иска на английски или български според `locale` (`bg` → Bulgarian, иначе English).
- **Парсване:** JSON mode (`responseMimeType: application/json` + `responseJsonSchema` = `z.toJSONSchema(schema)`),
  после защитно маха ```json ограждения, regex за обекта и `schema.parse`. При провал → `200`
  `{ valid: false, reason: 'Could not parse AI response', result: null }`.
- **Timeout:** `AbortController` 25s (реално прекъсва заявката към Gemini) → `504 { error: 'timeout' }`;
  `maxDuration = 30` и на двата route-а.
- **Отговор:** `{ valid: boolean, reason: string|null, result: {name, calories, protein, carbs, fat, fiber, confidence} | null }`.

#### `POST /api/analyze-activity`
- **Body:** `{ text, weightKg?, locale }`.
- `weightKg` се clamp-ва към 20–300, иначе fallback 70.
- Един промпт (само текст). Иска MET-базирана оценка спрямо теглото.
- Допълнително поле в отговора: `error_type: 'not_an_activity' | 'too_vague' | 'other' | null`
  (клиентът мапва към локализирани съобщения).
- **Отговор:** `{ valid, reason, error_type?, result: {activityName, caloriesBurned, durationMinutes, confidence} | null }`.
- Rate limit, timeout и парсване — същите като при `analyze-food` (endpoint `'analyze-activity'`).

### Бизнес-правила, валидни за цялата система

- **Дневна калорийна цел е ДИНАМИЧНА:** `target = daily_calorie_target + Σ calories_burned за деня`.
  Т.е. логването на активност вдига целта, не намалява консумацията. Прилага се в
  `app/(app)/page.tsx:152-153` и `history/page.tsx`. Онбордингът съветва потребителя да избере
  по-ниско ниво на активност, ако ще логва тренировки ръчно.
- **Базовата цел за конкретен ден** = `targetForDate(calorie_target_history, date, profile.daily_calorie_target)`
  — последният ред с `effective_date <= date`. Ползва се от дашборда (за избрания ден) и History
  (за всеки ден). Така смяна на тегло/цел/режим НЕ пренаписва миналото (§7 #14).
- **Автоматична цел:** Mifflin-St Jeor → TDEE → ±goal, с долна граница `MIN_AUTO_CALORIES`
  (жени 1200 / мъже 1500 kcal). **Ръчна цел** (`calorie_target_mode = 'manual'`): 1000–6000 kcal,
  без floor, не се променя от теглото.
- **Макро таргети** (`getMacroTargets` в `lib/calculations.ts`, от 2026-12-28) — ред «протеин →
  мазнини → въглехидрати», както MacroFactor / Carbon / Hoot:
  1. **Протеин** = чиста маса × г/кг по цел (`lose 2.8` / `maintain 2.5` / `gain 2.3`) — за трениращи;
     в дефицит най-много (пази мускула), в излишък най-малко. Чистата маса
     идва от оценка на % мазнини по BMI (Deurenberg 1991: `1.2·BMI + 0.23·възраст − 10.8·пол − 5.4`,
     clamp 5–60%). Резултатът е ~1.8–2.2 г/кг телесно тегло (Morton 2018: плато ~1.6, горна граница
     ~2.2; MacroFactor за трениращи 1.6–2.2), а при наднормено тегло не се надува
     (мъж 80 кг: 178 / 159 / 147 г; мъж 110 кг на диета: 197 г = 1.8 г/кг).
  2. **Мазнини** = `max(30% от базовите kcal / 9, 0.6 г/кг тегло)`.
  3. **Въглехидрати** = остатъкът от базовите kcal **+ всички изгорени kcal от активност / 4**
     (тренировката вдига само въглехидратите).
  Не се пазят в DB; смятат се от текущия профил (тегло/ръст/възраст/пол/цел). Settings показва
  preview под калорийната цел.
- **BMR:** Mifflin-St Jeor. Multipliers: sedentary 1.2 / lightly 1.375 / moderately 1.55 /
  very 1.725 / extremely 1.9. Goal adjust: lose −500 / maintain 0 / gain +300 (`lib/calculations.ts`).
- **`calories_burned` винаги се закръгля** (`Math.round`) преди запис.
- **Фибри:** ръчното въвеждане има поле за фибри (празно → `null`). Таргетът е **минимум**, не таван:
  `max(25, 14 г на 1000 kcal)` от **базовата** цел — изгорените kcal НЕ го вдигат
  (`getFiberTarget` в `lib/calculations.ts`). На началния екран
  са отделен ред (`FiberBar`) под P/C/F; в History — средно/ден + брой дни с достигната цел.
- **Цветове на макросите (навсякъде):** протеин indigo · въглехидрати emerald · мазнини amber · фибри rose.
- **History ползва ТЕКУЩАТА `daily_calorie_target` за всички минали дни** (целта не се историзира).
  Смяна на тегло/цел/активност в Settings преизчислява ретроактивно «+/-» и «цел достигната» за
  стари месеци. Виж §7 #14.
- **History средни стойности** (kcal, P/C/F, фибри) = сума / `trackedDays`, където `trackedDays` е
  броят дни с ПОНЕ ЕДИН запис от food/activity/water. Виж §7 #13.
- **Favorite «use_count»** се инкрементира при всяко логване от favorites и при повторно
  добавяне в любими.

---

## 5. ⚠️ Закоментирано / временно изключено

Проектът **няма закоментирани блокове код, feature flags, TODO/FIXME маркери или «temporarily
disabled» секции.** Единствените `eslint-disable` са локални и легитимни:

| Файл:ред | Състояние | Защо | Как се «връща» |
|---|---|---|---|
| `app/(app)/add/page.tsx:577`, `app/(app)/page.tsx:225`, `components/ProfileSheet.tsx:67`, `components/AvatarUpload.tsx:115` | `eslint-disable-next-line @next/next/no-img-element` | `<img>` за blob preview / аватар от Supabase Storage — не иска `next/image` | Ако мине на `next/image` — махни коментара |
| `components/FoodDetailSheet.tsx:94`, `ActivityDetailSheet.tsx:64` | `// eslint-disable-line react-hooks/exhaustive-deps` | Effect зависи само от `entry?.id`, не от целия `entry`/`supabase` | Без промяна |

**Lint статус (2026-12-28):** `npm run check` (typecheck + ESLint + Prettier) минава с
**0 грешки и 0 предупреждения**. Поддържай го така — виж Definition of Done в `AGENTS.md`.

**Функционалности, изключени в конфигурация (не в код):**

| Какво | Къде | Статус |
|---|---|---|
| PWA service worker | `next.config.ts` `disable: process.env.NODE_ENV === 'development'` | Нарочно изключен в dev; генерира се само от `npm run build` (= `next build --webpack`, виж §7 #20). |

---

## 6. Състояние на функционалностите

### ✅ Работи (предполага се в production)

- **Auth:** Google OAuth + email/парола вход и регистрация (`(auth)/login`, `(auth)/register`,
  `auth/callback/route.ts`). Детекция на «вече съществуващ email» при sign-up.
- **«Continue as last user»** на login екрана от `localStorage` (`lib/lastUser.ts`).
- **Proxy guard** — auth + onboarding redirect flow (`proxy.ts`).
- **Онбординг** 4 стъпки с live calorie preview (`onboarding/page.tsx`, `OnboardingSteps.tsx`).
- **Дашборд** (`app/(app)/page.tsx`): calorie ring, 3 макро-бара + ред за фибри (`FiberBar`), water секция, списъци храна/активност,
  навигация по дни назад до най-ранния запис, аватар dropdown.
- **Добавяне на храна** (`add/page.tsx`): три таба — **text** (AI), **photo** (AI, client resize
  до 1024px), **manual** (име + калории + сгъваем блок макроси P/C/F/фибри 2x2 + количество/бележки). Favorites quick-add.
  Save в дневника + toggle «любимо».
- **Добавяне на активност** (`activity/page.tsx`): таб **ai** (текстово описание + тегло от профила)
  и таб **manual**. Favorites quick-log. Локализирани грешки по `error_type`.
- **Gemini интеграция** — двата route-а, single-call validate+analyze, zod парсване, graceful
  fallback при невалиден JSON, 25s timeout.
- **Detail sheets** (Food/Activity): «Log again» за текущия ден; за минал ден — избор
  «за този ден» / «за днес»; toggle любимо; **✎ Edit режим** (2026-09-10) — от молив бутон в
  картата (`onEdit` → `initialEditing` prop) или молив в модала → полетата стават input-и →
  `.update()` на записа + `invalidateDayData`.
- **Profile снимка** (2026-09-10): `AvatarUpload` в `settings` (Account карта) — client resize
  до 512px, upload в Supabase Storage bucket `avatars` под `<uid>/avatar.jpg`, public URL в
  `user_profiles.avatar_url`. Показва се на дашборд аватара и в `ProfileSheet`.
- **Вода** (`WaterSection.tsx`): quick-add 200/250/350/500 ml, прогрес към `daily_water_goal`,
  collapsible списък със записи + delete.
- **История** (`history/page.tsx`): месечна навигация (спира на текущия месец и на най-ранния
  с данни), агрегати калории/изгорени/вода по ден, кумулативен месечен излишък/дефицит,
  средни P/C/F (от 2026-10-12), фибри средно/ден + брой дни с достигната цел (от 2026-12-28),
  тап върху ден → дашборд за тази дата.
- **Фибри end-to-end** (2026-12-28): AI анализ, ръчно въвеждане, edit, favorites, «Log again»,
  дашборд, карта на храната, History.
- **Настройки** (`settings/page.tsx`): карта **Тегло** (`WeightSection`: текущо, до целта, графика
  при ≥2 записа, запис с дата, дневник с delete); профил (възраст, ръст, **целево тегло**, пол,
  цел, активност, вода); карта **Дневна калорийна цел** (Автоматично/Ръчно + preview на P/C/F/фибри);
  превключвател EN/BG, logout.
- **i18n** EN/BG (`lib/i18n.ts`, `lib/locale-context.tsx`).
- **PWA манифест + икони** (`public/manifest.json`, `public/icon-*.png`), метаданни/OG в `app/layout.tsx`.

### 🟡 Частично / крехко / условно

- **`export const config` body size limit** — премахнат от `analyze-food` на 2026-09-07 (беше
  no-op в App Router). Реалната защита срещу големи заявки е client resize + `MAX_BASE64_LENGTH`.
- **`food_entries.photo_url`** — колоната съществува, `FoodEntry` типът я има, но **храна-снимка
  никъде не се качва в Storage**. Снимката отива само към Gemini като base64 и се забравя.
  (Профилната снимка — отделно, тя се качва: виж `avatar_url` / `AvatarUpload`.)

### 🔴 Липсва / бъдеща работа

> Актуалният списък с отворени задачи, приоритети и идеи е в [`BACKLOG.md`](BACKLOG.md).
> Долното е описание на състоянието; не добавяй нови задачи тук.

- **Няма тестове** (никакъв test runner, никакви `*.test.*` / `*.spec.*` файлове; `/coverage` в gitignore «за всеки случай»).
- **Няма CI/CD** конфигурация в repo-то (нито `.github/`, нито `vercel.json`).
- **Редакция на записи** — ✅ има от 2026-09-10 (detail sheets edit режим). «Log again» пак дублира (нарочно — то е за повторно логване, не за корекция).
- **Няма изтриване на акаунт / export на данни** от UI (само `ON DELETE CASCADE` на ниво DB).
- **Rate limiting** на AI endpoint-ите — ✅ от 2026-12-28 (100 заявки / 24ч / user).
- **Няма offline режим** отвъд това, което next-pwa кешира по подразбиране; заявките към Supabase
  изискват мрежа.
- **Няма reset парола** flow.
- **Няма графики в History** — само числа и списък по дни.
- **Макро целите не могат да се редактират ръчно** (само калорийната цел) — съзнателно решение
  от 2026-12-28; формулата е персонализирана (§4).
- **Ръчно добавена активност няма поле за продължителност** — `handleManualActivitySave` пише
  `duration_minutes` = NULL (само AI и favorites носят стойност).

---

## 7. Известни несъответствия и бъгове

> Няма стари analysis/ANALYSIS файлове в repo-то, с които да се сверява. Списъкът е от текущия код.

1. ✅ **ПОПРАВЕНО 2026-09-07 — `user_profiles.locale` колона липсваше.**
   Потвърдено от прод схемата, че я нямаше. Добавена с миграция
   `20260907094605_add_locale.sql` (`TEXT NOT NULL DEFAULT 'en' CHECK (locale IN ('en','bg'))`),
   синхронизиран `schema.sql`, добавен `locale` в `UserProfile` типа. Миграцията е пусната в
   прод (потвърдено 2026-09-10). Разминаването `schema.sql` ↔ прод, което това извади наяве,
   е затворено в TASK-1 (2026-09-10) — `schema.sql` вече е огледало на прода.

2. ✅ **ПОПРАВЕНО 2026-09-07 / 2026-09-10 — `duration_minutes` (TASK-2).**
   2026-09-07: `duration_minutes` добавено в `FavoriteActivity` тип.
   2026-09-10: миграция `20260910101128_add_activity_duration.sql` (колона + CHECK 0–1440 в
   `activity_entries`), `ActivityEntry` тип, записва се от AI result/ favorite save, пренася се
   при «Log again», показва се в `ActivityCard` + `ActivityDetailSheet`. Ръчните записи → NULL.

3. ✅ **ПОПРАВЕНО 2026-09-07 — query invalidation.**
   Всяко food/activity/water mutation вече минава през `invalidateDayData()`
   (`lib/query-keys.ts`), който invalidatва деня + `['history']` + `['earliest_date']` +
   `['earliest_month']`. Преди това: (а) `history` месечните агрегати оставаха стари след
   логване от дашборда до `staleTime`; (б) `earliest_date`/`earliest_month` никога не се
   invalidatваха → добавяш запис за по-ранна дата → `DateNav`/History навигацията остава
   заключена на старата граница до пълно презареждане. Също: `add`/`activity` вече не
   invalidatват целия `['food_entries']`/`['activity_entries']` prefix (всеки кеширан ден).

4. ✅ **ПОПРАВЕНО 2026-09-07 — no-op `export const config`** премахнат от `analyze-food`.
   `maxDuration = 30` остава. `analyze-activity` никога не е имал такъв блок.

5. ✅ **ПОДОБРЕНО 2026-12-28** — timeout-ът вече е `AbortController` в `lib/ai/gemini.ts`: заявката
   към Gemini реално се прекъсва след 25s и клиентът получава `504`, вместо функцията да виси до
   `maxDuration`. (Старо описание:) **In-memory `setTimeout` timeout в serverless.**
   `Promise.race([model.generateContent(...), timeoutPromise])` с 25s. На Vercel, ако функцията
   се killне на `maxDuration`, timeout-ът не помага; при бавен Gemini клиентът получава 500.
   Не е race condition, но е крехко под натоварване / cold start.

6. 🟡 **ЧАСТИЧНО ПОПРАВЕНО 2026-09-07 — хардкоднати i18n стрингове.**
   Локализирани: `OnboardingSteps.tsx` (Back, hint текстове, описания на целите, 💡 параграф),
   `ProfileSheet.tsx` (меню Settings/History/Log out), `settings/page.tsx` (`<h2>Profile</h2>`,
   двете «Water goal must be between 500 and 5000 ml» → нов `t.invalidWaterGoal`).
   **Остава (TASK-3):** `login/page.tsx`, `register/page.tsx`, `app/not-found.tsx` — рендерират
   се извън `LocaleProvider` (няма запазен locale преди профил), нужно е решение за browser-
   language детекция.

7. ✅ **ПОПРАВЕНО 2026-09-07 — `formatTime` в detail sheets** сега ползва `t.dateLocale`
   (`FoodDetailSheet.tsx`, `ActivityDetailSheet.tsx`) вместо закованото `'bg-BG'`.

8. ✅ **ПОПРАВЕНО 2026-09-07 — `<html lang>`.** `LocaleProvider` вече синхронизира
   `document.documentElement.lang` с активния locale (`lib/locale-context.tsx`). Server-ът
   пак рендерира `lang="en"` в `app/layout.tsx` (root layout е server компонент, locale-ът е
   client state) — коригира се при mount на provider-а. Ефектът важи само под `(app)` layout-а;
   `(auth)` страниците са английски така или иначе (TASK-3).

9. **Онбординг: race при първи `select('locale')`.**
   `LocaleProvider` mount-ва се едновременно с onboarding; ако профил още няма ред, `.single()`
   връща грешка (игнорира се). Безвредно, но шумно в конзолата.

10. ✅ **ПОПРАВЕНО 2026-09-07 — `middleware.ts` DB заявка на всяка навигация.**
    `onboarding_completed` вече се огледалва в JWT-то (`user_metadata`) при завършване на
    онбординг и при `settings` save (`supabase.auth.updateUser({ data: {...} })`). Middleware
    чете `user.user_metadata?.onboarding_completed` — вече налично от `getUser()`, нула extra
    заявки. Само за стари профили без огледалото → fallback към стария `user_profiles` read.

11. **`register` детекция на съществуващ email разчита на низов match** (`error.message.includes('already')`)
    и на Supabase quirk (`data.user.identities.length === 0`). Крехко спрямо промени в Supabase.

12. ✅ **ПОПРАВЕНО 2026-09-10 — числови полета: дробни/отрицателни.**
    Manual save на храна/активност ползваше `parseInt` → `1.3` даваше `1`, `0.3` → `0` →
    подвеждаща грешка «въведи калории». Отрицателни: `<input type=number>` без `min` позволяваше
    `-50`; макросите се записваха отрицателни (няма DB CHECK). Fix: `parseFloat` + `Math.round`,
    guard `< 0` → `t.noNegativeValues`, `<= 0` → `t.caloriesMustBePositive`, `min={0}` + `step`
    на всички number input-и (add manual, activity manual, edit режими на двата sheet-а).

13. ✅ **ПОПРАВЕНО 2026-12-28 (TASK-6)** — средните, «Проследени дни», «Общо +/-» и «цел
    достигната X/Y» броят само дни с поне един food запис (`DayData.hasFood`). Старо описание:
    **History средните стойности са «разредени» от дни само с вода/активност.**
    `trackedDays = days.length`, а `days` включва всеки ден с какъвто и да е запис. Ден, в който е
    логната само вода, влиза в знаменателя с 0 kcal / 0 г → «Средно калории», P/C/F и фибри
    излизат по-ниски от реалното, а «цел достигната X/Y» има по-голямо Y. Fix: средните да се
    делят на броя дни с поне един food запис.

14. ✅ **ПОПРАВЕНО 2026-12-28** — `calorie_target_history`
    + `targetForDate()`; дашборд и History ползват целта, валидна в съответния ден. Старо описание:
    **History ретроактивно преизчислява минали месеци с текущата цел.**

15. ✅ **ПОПРАВЕНО 2026-12-28 (TASK-7)** — всички `queryFn` хвърлят; глобален toast в
    `providers.tsx`. Старо описание: **Supabase грешки при четене се игнорират.** Всички `useQuery` правят `const { data } = await
    supabase...` без проверка на `error` → при мрежова/RLS грешка UI-ът показва «празен ден» вместо
    грешка, и React Query не retry-ва (няма throw).

16. ✅ **ПОПРАВЕНО 2026-12-28 (TASK-8)** — `lib/queries.ts`. Покрай това поправен и скрит бъг:
    `activity/page.tsx` пишеше `select('weight')` под ключа `['profile', id]` → ако заредеше
    първа, дашбордът получаваше профил само с тегло (цел 2000 по подразбиране, без аватар) завинаги
    (`staleTime: Infinity`). Старо описание: **`['user']`/`['profile']` заявките са копирани във всяка страница** (dashboard, add, activity,
    history, settings, layout) с различни опции — напр. History ги дефинира БЕЗ `staleTime: Infinity`.
    Няма споделени `useUser()`/`useProfile()` hooks.

17. ✅ **ПОПРАВЕНО 2026-12-28** — миграция към `@google/genai` + `responseJsonSchema` (проверено с
    реална заявка: валиден/невалиден вход връщат JSON по схемата). Старо описание: **`@google/generative-ai` е legacy SDK** — Google го замени с `@google/genai`. Работи, но новите
    модели/функции (structured output със schema и др.) идват само в новия SDK. С новия SDK
    може да се ползва `responseSchema` вместо regex + zod парсване.

18. ✅ **ПОПРАВЕНО 2026-12-28** — файлът е `proxy.ts` (build-ът го разпознава като «Proxy (Middleware)»).
    Старо описание: **`middleware.ts` конвенцията е deprecated в Next.js 16** (преименувана на `proxy.ts`).
    Работи, но при upgrade ще трябва миграция (`npx @next/codemod`).

19. ✅ **ПОПРАВЕНО 2026-12-28 (TASK-10)** — виж §4 `ai_requests`.
    Старо описание: **Няма rate limiting на AI endpoint-ите** (дублира §6 🔴, но е и бъг-риск): логнат потребител
    може да вика `/api/analyze-food` неограничено → разходи по Gemini ключа.

20. ✅ **ПОПРАВЕНО 2026-12-28 — production build-ът НЕ генерираше service worker.**
    `@ducanh2912/next-pwa` е webpack plugin, а от Next 16 `next build` по подразбиране ползва
    Turbopack → plugin-ът не се изпълнява, `sw.js` не се появява и приложението не е реално
    installable/offline PWA. Fix: `"build": "next build --webpack"` (проверено: генерира
    `public/sw.js` + `workbox-*.js`). Артефактите са добавени в `.gitignore`. При бъдеща миграция
    към Serwist (`@serwist/next`) или Turbopack-съвместим PWA — махни `--webpack`.

21. **Остатъци (не са пипани):** TASK-3 (login/register/404 на английски), #9 (шумна грешка в
    конзолата при онбординг), #11 (крехка детекция на съществуващ email при регистрация) —
    проследяват се в [`BACKLOG.md`](BACKLOG.md) §2.

---

## 8. Deploy / билд

### Команди (`package.json`)

| Команда | Действие |
|---|---|
| `npm run dev` | `next dev` (Turbopack). PWA изключен. localhost:3000 |
| `npm run build` | **`next build --webpack`** — webpack е нужен за next-pwa (§7 #20). Генерира `public/sw.js` + `workbox-*.js` |
| `npm run start` | `next start` (production сервър след build) |
| `npm run lint` | `eslint` (flat config, `eslint-config-next` core-web-vitals + typescript) |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run format` / `format:check` | Prettier write / check |
| `npm run check` | typecheck + lint + format:check — **задължително преди всеки commit** |

### Билд / хостинг

- **Целева платформа: Vercel** (README е дефолтният create-next-app; `.gitignore` има `.vercel`).
  Няма `vercel.json` — конфигурацията е имплицитна (App Router auto-detect).
- API routes стават serverless functions. `analyze-food` има `maxDuration = 30`.
- **PWA артефакти** (`sw.js`, `workbox-*.js`) се генерират в `public/` при `build` и са в `.gitignore`.
- Vercel изпълнява `npm run build` → взима `--webpack` автоматично. Ако в Vercel е зададена ръчна
  Build Command (`next build`), трябва да се смени.
- Env променливите се задават в хостинг dashboard-а (`NEXT_PUBLIC_SUPABASE_URL`,
  `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `GEMINI_API_KEY`).
- **Supabase миграции** не се пускат от CI — прилагат се ръчно (Supabase dashboard / CLI).
  Няма `supabase/config.toml`, така че `supabase` CLI линк към проекта не е коммитнат.

### CI/CD

Няма (`.github/` отсъства). Deploy се предполага през Vercel Git integration (push → build → deploy).

---

## 9. Правила за работа по проекта

**Процесът** (преди да започнеш, Definition of Done, правила за кода, git, комуникация) е в
[`AGENTS.md`](AGENTS.md) — единствен източник, важи и за AI агенти, и за хора. Тук остават само
специфичните за системата правила, които изискват контекст от този файл:

1. **Схема на базата:** `supabase/schema.sql` е **огледало на прода** — при промяна: миграция →
   ръчно прилагане в прод (Supabase SQL Editor) → чак тогава `schema.sql`. Range валидацията е
   клиентска — не добавяй DB CHECK-ове без нужда.
2. **RLS:** всяка нова таблица — `ENABLE ROW LEVEL SECURITY` + политики по `auth.uid() = user_id`.
   Давай само нужните операции (`ai_requests`: само SELECT/INSERT).
3. **Калорийна цел и тегло:** всяка промяна на `user_profiles.daily_calorie_target` → и
   `recordCalorieTarget()` (иначе History губи точност); всяка промяна в `weight_entries` →
   `syncProfileWithLatestWeight()` + `invalidateTargets()`. Не пиши `user_profiles.weight` директно.
4. **Не пипай `proxy.ts` guard логиката** без потвърждение. `onboarding_completed` живее и в
   `user_profiles` (canonical), и в JWT `user_metadata` (proxy fast path) — при промяна на единия
   синхронизирай другия (`supabase.auth.updateUser({ data: { onboarding_completed } })`).
5. **AI:** модел/SDK/timeout се сменят само в `lib/ai/gemini.ts`; нов AI endpoint минава през
   `checkAndRecordAiRequest` (и добави endpoint-а в CHECK-а на `ai_requests`).
6. **Числови стойности и дати** — виж §3 «Конвенции» (parseFloat + guard-ове, `en-CA` дати).
7. **Актуализирай [раздел 10](#10-дневник-на-промените)** и датата в header-а при всяка значима промяна.

---

## 10. Дневник на промените

| Дата | Промяна | Файлове |
|---|---|---|
| 2026-09-07 | Създаване на `PROJECT_CONTEXT.md` — първоначален пълен анализ на проекта (стек, топология, схема, API, състояние на функционалностите, известни бъгове). | `PROJECT_CONTEXT.md` |
| 2026-09-07 | **Fix #1:** добавена липсваща `user_profiles.locale` колона (миграция + schema.sql + тип) → изборът на език вече се персистира. **Миграцията трябва да се пусне ръчно в прод.** | `supabase/migrations/20260907094605_add_locale.sql`, `supabase/schema.sql`, `lib/types.ts` |
| 2026-09-07 | **Fix #2:** `FavoriteActivity` тип получи `duration_minutes: number \| null` (изравняване със схемата). | `lib/types.ts` |
| 2026-09-07 | **Fix #4:** премахнат no-op `export const config` (Pages Router bodyParser синтаксис) от `analyze-food`. | `app/api/analyze-food/route.ts` |
| 2026-09-07 | **Fix #7:** `formatTime` в двата detail sheet-а ползва `t.dateLocale` вместо закованото `'bg-BG'`. | `components/FoodDetailSheet.tsx`, `components/ActivityDetailSheet.tsx` |
| 2026-09-07 | Добавен раздел 11 «Backlog / отворени задачи» (TASK-1 = schema.sql vs прод разминаване; TASK-2..5). | `PROJECT_CONTEXT.md` |
| 2026-09-07 | **Fix #8:** `LocaleProvider` синхронизира `<html lang>` с активния locale през effect. | `lib/locale-context.tsx` |
| 2026-09-07 | **Fix #6 (частично, TASK-3):** локализирани `OnboardingSteps`, `ProfileSheet` меню, `settings` (Profile heading + water goal валидации). Нови i18n ключове: `back`, `profile`, `measurementsHint`, `goalHint`, `deficitPerDay`, `maintainDesc`, `surplusPerDay`, `activityWeeklyHint`, `manualLogHint`, `invalidWaterGoal`. Остават login/register/404. | `lib/i18n.ts`, `components/OnboardingSteps.tsx`, `components/ProfileSheet.tsx`, `app/(app)/settings/page.tsx` |
| 2026-09-07 | **Fix #3 (TASK-4):** нов `lib/query-keys.ts::invalidateDayData()` — всяко food/activity/water mutation вече invalidatва деня + `history` + `earliest_date`/`earliest_month`. Поправя стари History агрегати и заключена date-навигация след добавяне на запис за по-ранна дата. | `lib/query-keys.ts`, `app/(app)/page.tsx`, `app/(app)/add/page.tsx`, `app/(app)/activity/page.tsx`, `components/FoodDetailSheet.tsx`, `components/ActivityDetailSheet.tsx`, `components/WaterSection.tsx` |
| 2026-09-07 | **Fix #10 (TASK-5):** `onboarding_completed` се огледалва в JWT `user_metadata`; middleware го чете оттам (нула extra заявки), fallback към DB само за стари профили. | `middleware.ts`, `app/(app)/onboarding/page.tsx`, `app/(app)/settings/page.tsx` |
| 2026-09-10 | **TASK-2:** `activity_entries.duration_minutes` колона (миграция + schema.sql + `ActivityEntry` тип). Записва се от AI result и при save на любимо; пренася се при «Log again»; показва се в `ActivityCard` + `ActivityDetailSheet`. Нов i18n ключ `duration`. **Миграцията трябва да се пусне ръчно в прод.** | `supabase/migrations/20260910101128_add_activity_duration.sql`, `supabase/schema.sql`, `lib/types.ts`, `lib/i18n.ts`, `app/(app)/activity/page.tsx`, `components/ActivityDetailSheet.tsx`, `components/ActivityCard.tsx` |
| 2026-09-10 | **TASK-1 ✅:** `schema.sql` сверен с прода (колони + constraints + индекси) и пренаписан като огледало. Махнати неприложените CHECK-ове (age/weight/height, food, activity calories); добавени `favorite_*_user_name_unique` (lower(name)) + `use_count DESC` индекси + `water_entries` в основния файл. Политика записана в правило #3. | `supabase/schema.sql`, `PROJECT_CONTEXT.md` |
| 2026-09-10 | **Bug #12:** числови полета — `parseFloat`+`Math.round` вместо `parseInt`, guard за отрицателни/нула, `min={0}`+`step` на всички number input-и. Нови ключове `noNegativeValues`, `caloriesMustBePositive`. | `app/(app)/add/page.tsx`, `app/(app)/activity/page.tsx`, `components/FoodDetailSheet.tsx`, `components/ActivityDetailSheet.tsx`, `lib/i18n.ts` |
| 2026-09-10 | **Feature:** Edit режим в detail sheet-овете — молив бутон → полета стават input-и → `.update()` на записа + `invalidateDayData`. Нови ключове `edit`/`save`/`cancel`/`entryUpdated`/`activityUpdated`/`failedToUpdate`. | `components/FoodDetailSheet.tsx`, `components/ActivityDetailSheet.tsx`, `lib/i18n.ts` |
| 2026-09-10 | **Feature:** ✎ молив бутон в `FoodCard`/`ActivityCard` (до trash) отваря sheet-а директно в edit (`onEdit` prop → `initialEditing`). | `components/FoodCard.tsx`, `components/ActivityCard.tsx`, `components/FoodDetailSheet.tsx`, `components/ActivityDetailSheet.tsx`, `app/(app)/page.tsx` |
| 2026-09-10 | **Feature:** Профилна снимка — `AvatarUpload` (resize 512px → Storage bucket `avatars/<uid>/avatar.jpg` → `user_profiles.avatar_url`), показва се на дашборд аватара + `ProfileSheet`. Миграция `20260910120000_add_avatar.sql` (колона + storage RLS). **Bucket-ът `avatars` се създава РЪЧНО в dashboard (Public), после миграцията.** | `supabase/migrations/20260910120000_add_avatar.sql`, `supabase/schema.sql`, `lib/types.ts`, `lib/i18n.ts`, `components/AvatarUpload.tsx`, `components/ProfileSheet.tsx`, `app/(app)/settings/page.tsx`, `app/(app)/page.tsx` |
| 2026-10-12 | **Feature:** History — средни протеин/въглехидрати/мазнини (втори ред в summary картата, иконки Beef/Wheat/Droplets). | `app/(app)/history/page.tsx`, `lib/i18n.ts` |
| 2026-11-29 | AI модел `gemini-2.5-flash` → **`gemini-3.8-flash`** в двата API route-а (+ Prettier форматиране). | `app/api/analyze-food/route.ts`, `app/api/analyze-activity/route.ts` |
| 2026-12-28 | **Feature: фибри end-to-end.** Поле за фибри в manual create (преди винаги `null`); `FiberBar` на дашборда; `Fb` чип в `FoodCard`; фибри ред в History (ср./ден + дни с цел); агрегацията в History сведена до един цикъл. Таргет `getFiberTarget(base) = max(25, base×14/1000)` от БАЗОВАТА цел (тренировките не го вдигат). Нови ключове `avgFiber`, `perDay`, `fiberGoalDays`, `fiberGoalReached`. | `components/FiberBar.tsx` (нов), `lib/calculations.ts`, `app/(app)/page.tsx`, `app/(app)/add/page.tsx`, `app/(app)/history/page.tsx`, `components/FoodCard.tsx`, `components/FoodDetailSheet.tsx`, `lib/i18n.ts` |
| 2026-12-28 | **UI:** уеднаквени макро цветове навсякъде (indigo/emerald/amber/rose) — History преди ползваше green/blue/orange. | `app/(app)/history/page.tsx`, `components/FoodDetailSheet.tsx`, `app/(app)/add/page.tsx` |
| 2026-12-28 | **UI:** Edit модалът на храна преработен по образа на manual create (заглавие, full-width полета, рамка «Макроси» 2x2 с оцветени единици, quantity над notes). Махнато дублираното Quantity до kcal в manual create. | `components/FoodDetailSheet.tsx`, `app/(app)/add/page.tsx` |
| 2026-12-28 | **i18n:** нов ключ `gramUnit` (`g`/`г`) — грамовете вече следват езика (преди: хардкоднато `г` в input-ите/sheet-а и `g` другаде). | `lib/i18n.ts`, `app/(app)/add/page.tsx`, `components/FoodDetailSheet.tsx`, `components/MacroBar.tsx`, `components/FiberBar.tsx`, `app/(app)/history/page.tsx` |
| 2026-12-28 | **Docs:** пълен преглед на проекта — нови бъгове §7 #13–19, lint статус в §5, мъртви `components/ui` + зависимости, конвенции за цветове/единици/форми, TASK-6..11 в backlog-а. | `PROJECT_CONTEXT.md` |
| 2026-12-28 | **Tooling:** Prettier 3 + `.editorconfig` + `.vscode/` (format on save); целият код форматиран; нови скриптове `typecheck`, `format`, `format:check`, `check`. **Docs:** `AGENTS.md` (правила за всички), `CLAUDE.md` / `GEMINI.md` (import-ват го); §9 сведен до системни правила. | `.prettierrc.json`, `.prettierignore`, `.editorconfig`, `.vscode/*`, `package.json`, `AGENTS.md`, `CLAUDE.md`, `GEMINI.md`, всички `*.ts(x)` (формат) |
| 2026-12-28 | **Cleanup (TASK-11):** изтрити `components/ui/*`, `lib/utils.ts`, `components.json`; премахнати `@base-ui/react`, `class-variance-authority`, `next-themes`, `shadcn`, `clsx`, `tailwind-merge`, `tw-animate-css`. `lib/supabase/server.ts` вече се ползва от API routes (+ `server-only`). | `components/ui/*`, `lib/utils.ts`, `components.json`, `package.json`, `app/globals.css`, `lib/supabase/server.ts` |
| 2026-12-28 | **#17 / #5:** `@google/generative-ai` → `@google/genai`; общ `lib/ai/gemini.ts` (`GEMINI_MODEL`, JSON mode + `responseJsonSchema`, AbortController timeout → 504). `analyze-activity` получи `maxDuration = 30`. | `lib/ai/gemini.ts`, `app/api/analyze-food/route.ts`, `app/api/analyze-activity/route.ts`, `package.json` |
| 2026-12-28 | **#19 / TASK-10:** rate limit 100 AI заявки / 24ч / user (`lib/ai/rate-limit.ts`, таблица `ai_requests`, 429 → `t.aiRateLimited`). **Миграцията трябва да се пусне ръчно в прод**; дотогава fail-open. | `supabase/migrations/20261228120000_add_ai_requests.sql`, `lib/ai/rate-limit.ts`, API routes, `app/(app)/add/page.tsx`, `app/(app)/activity/page.tsx`, `lib/i18n.ts` |
| 2026-12-28 | **#18:** `middleware.ts` → `proxy.ts` (Next 16). **#20:** `build` = `next build --webpack` — Turbopack build-ът не генерираше PWA service worker; PWA артефакти в `.gitignore`. `next.config.ts` на ESM import. | `proxy.ts`, `package.json`, `.gitignore`, `next.config.ts` |
| 2026-12-28 | **#16 / TASK-8:** `lib/queries.ts` (`useUser`/`useProfile`, `unwrap`); премахнати 11 копия на user/profile заявки. Поправен скрит бъг с частичен профил под `['profile', id]` от activity page. **#15 / TASK-7:** всички `queryFn` хвърлят при грешка + глобален toast `t.failedToLoad`. | `lib/queries.ts`, `app/providers.tsx`, всички `app/(app)/*` страници, `components/WaterSection.tsx`, `lib/i18n.ts` |
| 2026-12-28 | **#13 / TASK-6:** History summary броят само дни с храна. **TASK-9:** чист lint — `set-state-in-effect` ×5 (key remount, state-during-render, `useLastUser` със `useSyncExternalStore`), неизползвани променливи, exhaustive-deps. Махнат забравен `console.log(res)` в add page. | `app/(app)/history/page.tsx`, `app/(app)/page.tsx`, `app/(app)/settings/page.tsx`, `app/(auth)/login/page.tsx`, `lib/lastUser.ts`, `lib/locale-context.tsx`, `components/FoodDetailSheet.tsx`, `components/ActivityDetailSheet.tsx`, `app/(app)/add/page.tsx` |
| 2026-12-28 | **Feature: тегло + цели.** История на теглото само в Settings (`WeightSection` + `WeightChart`: x по реално време, работи и при рядко логване); целево тегло; калорийна цел Автоматично/Ръчно; `calorie_target_history` → миналите дни пазят тогавашната цел (§7 #14); нова макро формула (протеин по чиста маса → мазнини 30% → въглехидрати остатък, тренировките → въглехидрати); floor 1200/1500 kcal за auto цел. **Миграция `20261228130000_weight_and_targets.sql` — ръчно в прод ПРЕДИ deploy.** | `supabase/migrations/20261228130000_weight_and_targets.sql`, `lib/calculations.ts`, `lib/targets.ts` (нов), `lib/types.ts`, `lib/i18n.ts`, `components/WeightSection.tsx` (нов), `components/WeightChart.tsx` (нов), `app/(app)/settings/page.tsx`, `app/(app)/page.tsx`, `app/(app)/history/page.tsx`, `app/(app)/onboarding/page.tsx` |
| 2026-12-28 | **Fix:** дублиран React `key="none"` на двата detail sheet-а в дашборда → `food-…` / `activity-…`. | `app/(app)/page.tsx` |
| 2026-12-28 | **Протеин за трениращи:** коефициентите (г/кг чиста маса) вдигнати от 2.4/2.0/2.2 на **2.8/2.5/2.3** (отслабване/поддържане/качване) — предишните даваха ~1.6 г/кг (дъното на оптималното). Аудиторията записана в §1. | `lib/calculations.ts`, `PROJECT_CONTEXT.md` |
| 2026-12-28 | **Docs:** миграциите `20261228120000` / `20261228130000` приложени в прод → отразени в `schema.sql`, махнати «чака прод» маркерите. Нов `BACKLOG.md` (отворени задачи, идеи, тестове, CI); §11 става архив. | `supabase/schema.sql`, `BACKLOG.md`, `PROJECT_CONTEXT.md`, `AGENTS.md` |

<!-- Формат на нов ред: | YYYY-MM-DD | какво се промени и защо | засегнати файлове | -->

---

## 11. История на задачите (архив)

> **Отворените задачи и идеите са в [`BACKLOG.md`](BACKLOG.md).** Тук остава само архивът на
> вече изпълнените TASK-1…12 за контекст. Не добавяй нови задачи тук.

### TASK-1 · ✅ ПОПРАВЕНО 2026-09-10 — `schema.sql` сверен с прода
**Политика (решена):** `schema.sql` = **огледало на прода**, не wishlist. Записана в правило #3.

Сверено срещу прод дъмпове (колони + constraints + индекси, 2026-09-10). Промени в `schema.sql`:
- Махнати **непри­ложените** CHECK-ове: `chk_profile_age/weight/height`, `chk_food_*` (5 бр.),
  `chk_activity_calories_burned` — прод-ът ги няма. Оставен `chk_activity_duration_minutes`
  (единственият range CHECK в базата).
- Добавени липсващите: `favorite_foods_user_name_unique` / `favorite_activities_user_name_unique`
  (`UNIQUE (user_id, lower(name))`); индекси `idx_favorite_{foods,activities}_user_count`
  (`(user_id, use_count DESC)`) вместо старите на само `user_id`.
- `water_entries` + `daily_water_goal` вкарани в основния файл (бяха само в миграция).
- RLS enable + политики за всичките 6 таблици на едно място.

**Остатък:** триггерите (`trg_*_updated_at`) не са потвърдени от прод дъмп — оставени в
`schema.sql` с бележка, защото кодът разчита `updated_at` да се авто-обновява. За 100% точност
пусни `select * from information_schema.triggers where trigger_schema='public'`.

### TASK-2 · ✅ ПОПРАВЕНО 2026-09-10 — `duration_minutes` персистиране
Миграция `20260910101128_add_activity_duration.sql` + `ActivityEntry` тип + запис от AI/favorite
+ пренасяне при «Log again» + показване в `ActivityCard`/`ActivityDetailSheet`. Ръчните записи →
NULL (няма поле за въвеждане — може да се добави при нужда). Виж [раздел 7 #2](#7-известни-несъответствия-и-бъгове).

### TASK-3 · i18n: остатъчни хардкоднати стрингове (login/register/404)
**Приоритет:** нисък-среден · **Тип:** i18n · виж [раздел 7 #6](#7-известни-несъответствия-и-бъгове)

`login/page.tsx`, `register/page.tsx`, `app/not-found.tsx` са изцяло на английски. И трите
рендерират **извън `LocaleProvider`** (auth екраните — преди профил; `not-found` — root-level
server component). Затова не могат просто да ползват `useLocale()`.
**Изисква решение:** (а) client компонент с `navigator.language` детекция (bg-* → BG), или
(б) малък EN/BG toggle на auth екраните, който пише в `localStorage` и се чете при mount.
`OnboardingSteps`, `ProfileSheet`, `settings` — вече локализирани (2026-09-07).

### TASK-4 · ✅ ПОПРАВЕНО 2026-09-07 — query invalidation
`lib/query-keys.ts::invalidateDayData()` въведен и приложен навсякъде. Виж [раздел 7 #3](#7-известни-несъответствия-и-бъгове).

### TASK-5 · ✅ ПОПРАВЕНО 2026-09-07 — middleware DB заявка на всяка навигация
`onboarding_completed` огледално в JWT `user_metadata`. Виж [раздел 7 #10](#7-известни-несъответствия-и-бъгове).

### TASK-6 · ✅ ПОПРАВЕНО 2026-12-28 — History: средни само по дни с храна
**Приоритет:** висок · **Тип:** бъг · виж [§7 #13](#7-известни-несъответствия-и-бъгове).
Малка промяна в `history/page.tsx`: отделен брояч `foodDays` за знаменателя на средните и за «цел
достигната X/Y».

### TASK-7 · ✅ ПОПРАВЕНО 2026-12-28 — Обработка на Supabase грешки при четене
**Приоритет:** среден · **Тип:** надеждност · виж [§7 #15](#7-известни-несъответствия-и-бъгове).
`if (error) throw error` във всеки `queryFn` + error state в UI-а (или глобален `onError` toast в
`QueryClient`).

### TASK-8 · ✅ ПОПРАВЕНО 2026-12-28 — Споделени `useUser()` / `useProfile()` hooks
**Приоритет:** среден · **Тип:** рефактор · виж [§7 #16](#7-известни-несъответствия-и-бъгове).
Един източник за query options; маха ~15 реда копие от всяка страница.

### TASK-9 · ✅ ПОПРАВЕНО 2026-12-28 — Чист lint
**Приоритет:** среден · **Тип:** качество · виж §5 «Lint статус».
`set-state-in-effect` → инициализиране на form state чрез `key` върху компонента или lazy
`useState(() => ...)`; `next.config.ts` → ESM import; изтриване на неизползваните променливи.

### TASK-10 · ✅ ПОПРАВЕНО 2026-12-28 — Rate limiting на `/api/analyze-*`
**Приоритет:** среден (расте с броя потребители) · **Тип:** сигурност/разходи.
Напр. per-user брояч в Supabase таблица (N заявки / ден) или Upstash Ratelimit.

### TASK-11 · ✅ ПОПРАВЕНО 2026-12-28 — Почистване на мъртъв код и зависимости
**Приоритет:** нисък · **Тип:** поддръжка.
Изтрий `components/ui/*`, `lib/supabase/server.ts` (или го ползвай в API routes вместо inline
клиента), и зависимостите `@base-ui/react`, `class-variance-authority`, `next-themes`, `shadcn`.
Добави Prettier config, за да спре смесването на стилове.

### TASK-12 · ✅ ИЗПЪЛНЕНО 2026-12-28 — Ръчни действия (собственик)
Двете миграции (`20261228120000`, `20261228130000`) приложени в прод и отразени в `schema.sql`;
Vercel build командата проверена (`npm run build`); логнатите екрани проверени ръчно.
