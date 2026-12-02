# Monarch Coach App (`coach-app`) - Module Map & Engineering Guardrails

<!-- BEGIN:nextjs-agent-rules -->
# Next.js 16 Static Export Context

This project uses Next.js 16 (`next: 16.2.1`, React 19.2, Tailwind v4) with breaking changes from older versions. Read relevant docs in `node_modules/next/dist/docs/` before changing Next.js config or routing primitives.
<!-- END:nextjs-agent-rules -->

## 1. App Overview & Architecture

- **Framework & Build**: Next.js 16 App Router configured for static export (`output: "export"`, `images: { unoptimized: true }` in `next.config.ts`). Zero Node/API routes, zero backend server.
- **Offline-First Persistence**: Local-first PWA backed by Zustand (`useMonarchStore`) with IndexedDB (`monarch-system-v2` / `kv` store) and automatic `localStorage` fallback. Optional 2-way sync with Google Sheets via Google Apps Script (`../scripts/MONARCH_APPS_SCRIPT.gs`).
- **Fonts & Theme**: Offline local WOFF2 fonts in `app/fonts/` (`inter-latin.woff2`, `jetbrains-mono-latin.woff2`, `rajdhani-{500,600,700}.woff2`) wired via `next/font/local` in `app/layout.tsx`. Dark obsidian HUD palette defined in `app/globals.css`.
- **Testing & Tooling**: Vitest (`npm run test`), TypeScript (`npx tsc --noEmit`), ESLint (`npm run lint`), static export build (`npm run build`).

## 2. Module Map (Read Only What Your Task Needs)

### Pages & Navigation
- `app/layout.tsx` & `app/globals.css` - Root layout, local font variables, `ServiceWorkerRegistration`, `SystemFxOverlay`, `SystemToastContainer`, `BottomNav`, and CSS tokens.
- `app/page.tsx` - Slim Command Deck orchestrator: state wiring, memoized derived values, live 1s/60s clocks, auto-quest briefing & 5/5 sweep XP triggers, ledger focus/online sync, Android/Samsung URL shortcut handler (`?quick=`, `?context=`, `?sheet=`), actionable system banners (WFH Stasis, System Note, Beru Sleep/Fatigue Guards, Deload, Active Resume, Ambient Shadow directive), and deck/sheet composition.
- `app/log/page.tsx` - Hunter's Chronicle: 14-day adherence strip, interactive 28-day calendar + inline day inspector (workouts/sets, movements, meals with delete controls), SVG strength e1RM progression curves, weekly muscle-group working-set volume bars, and 1-tap 14-day AI Coach Brief exporter.
- `app/raids/page.tsx` - Dungeon Gates & Iron Trials: Demon Castle 1F-100F 9-boss gauntlet, 4 Multi-Lift Iron Trials (`Vulcan`, `Tusk`, `Metus`, `Titan of CG`), Vessel Mass 6-boss cut + 14d EMA trend & Adaptive TDEE, Greed Vault, and clickable 28-day matrix.
- `app/status/page.tsx` - Sung Jin-Woo Status Window & System Store (`#store`): canon identity header (Job Class, Title, Fatigue, Gold), 5-stat radar + XP ring, interactive multi-source stat breakdown & point allocation, equippable `SYSTEM_TITLES`, Shadow Army Barracks with dynamic Shadow Grades, 4 holographic HUD themes & 3 real-life Sovereign Passes, daily targets, S25 shortcuts, and 2-way Google Sheet sync.
- `components/BottomNav.tsx` - Fixed 4-tab mobile navigation (`/` Today, `/log` Log, `/raids` Raids, `/status` Status).
- `components/ThemeController.tsx` - Syncs persisted `activeThemeId` (`monarch_cyan`, `blood_igris`, `shadow_violet`, `white_flame`) onto `<html data-monarch-theme="...">`.

### Command Deck Modules (`components/deck/`)
- `components/deck/ActiveBossCard.tsx` - Hero Dungeon Boss Encounter card (`BossSigil` SVG emblem, Demon Castle floor, segmented HP bar, Armor Break status, and strike CTA).
- `components/deck/VitalsStrip.tsx` - Top 3 Vitals cards (Steps/Movement w/ sport-equivalent sub-label & live HC indicator, Protein, Calories) + 4-item Rituals strip (Water 0-4L pip stepper, Salt/ORS, Creatine, Sleep pill + Sleep picker `SheetModal`).
- `components/deck/GateCard.tsx` - Hero Today's Gate Workout card (weekly 3-min core dots, collapsible Change drawer for Core/Weekend 7-lift/Bonus splits, Mesocycle Block 1-2, and Arena location, 3-mode Effort selector, Enter/Resume Gate CTA, 5 quick buttons `5m Floor | Jog | Walk | Pool | Rest`, today's movements line). Exports `formatSplitTitle` and `formatArenaTitle`.
- `components/deck/FuelCard.tsx` - Fuel OMAD card (Default / Dinner out / Sealed toggle, Week plan trigger, 7d Calorie Bank badge, Coach Nutrition Advice w/ `+ Next meal`, `Log / build plate` + `HoldToSealButton` w/ `Reopen`, top 3 context quick-log chips, logged meals list w/ tier badge, clickable portion multiplier, and remove action).
- `components/deck/ReadingCard.tsx` - Reading card (reading streak, `X / Y pages` pill, `Books` trigger, active book progress bar, `+5 pages`, `+10 pages`, `Update page`, latest log delta).
- `components/deck/DeckModals.tsx` - Exports reusable `SheetModal` + renders Weight & 14d Trend sheet (`Today | Yesterday | Date` switcher + BLE scale scan), Steps & Activity sheet (`Today | Yesterday | Date` switcher + movement log w/ delete + presets + manual step override), and Context & Modes sheet (`Low mana`, `36h de-bloat`, `Sound cues`).

### Feature Sheets & Visual Effects
- `components/combat-sheet.tsx` - Full workout Combat HUD: split warmups, exercise swapper, set-by-set weight/reps logging, live rest timer, e1RM/PR detection, and post-session effort rating.
- `components/fuel-sheet.tsx` - Food & plate builder sheet (`For You`, `All`, `Saved`, `New` tabs, viability tier badge `tierBadgeStyle`, custom food saver, batch logger, yesterday repeat).
- `components/meal-plan-sheet.tsx` - Weekly Monday-Sunday OMAD / Dinner Out meal planner editor.
- `components/reading-sheet.tsx` - Book library manager, active book switcher, page-number logger, and reading log history.
- `components/daily-quest-modal.tsx` - Solo Leveling `[ ! QUEST INFO ]` 5-quest daily briefing & 5/5 completion modal.
- `components/weight-trend-chart.tsx` - 14-day raw vs deterministic EMA SVG trend chart.
- `components/mute-toggle.tsx` & `components/ServiceWorkerRegistration.tsx` - Audio mute toggle and PWA service worker registration.
- `components/NativeRuntimeBridge.tsx` - Mounts in root layout when running inside the Android APK (`window.MonarchNative`), triggers startup Vercel OTA update checks, and displays `monarch:ota-ready` / `monarch:ota-status` toasts.
- `components/ui/system-fx.tsx`, `system-toast.tsx`, `radar-chart.tsx`, `xp-ring.tsx` - Floating XP/level-up FX overlay, toast queue, 5-stat SVG radar, and circular XP progress ring.

### State, Selectors, Catalog & Engines (`lib/`)
- `lib/store/types.ts` - Canonical TypeScript interfaces (`MonarchPersistedState`, `MonarchActions`, `MonarchStore`, `DayRecord`, `ActiveWorkoutSession`, `DailyQuestStatus`, `AmbientShadowDirective`, etc.).
- `lib/store/selectors.ts` - Pure selectors & math helpers (`EPOCH_START_DATE`, `EPOCH_BASELINE_KG`, `MOVEMENT_PRESETS`, `computeWorkoutClock`, `computeMovementStepEquiv`, `getDailyTotals`, `computeWeeklyTraining`, `computeDailyQuestStatus`, `computeStreakAndCombo`, `computeDeloadAdvisory`, `getAmbientShadow`, `computeMonarchStats`, `levelFromMonarchXp`, etc.).
- `lib/monarch-store.ts` - Zustand store with IndexedDB persistence, migrations, workout/fuel/reading/ritual/weight actions, and 2-way Apps Script sync; re-exports `./store/types` and `./store/selectors`.
- `lib/boss-engine.ts` - Sequential 9-boss Demon Castle raid combat (`DUNGEON_BOSSES`, `computeWorkoutBossDamage`, `computeDungeonRaidState`), 4 multi-lift Iron Trials (`computeIronTrials`), Job Class evolution, Fatigue Meter, System Gold, `SYSTEM_TITLES`, and `SYSTEM_STORE_ITEMS` (`computePlayerIdentity`).
- `lib/monarch-catalog.ts` - Static training splits, mesocycle blocks, arenas, exercise prescriptions & swaps, contexts, food presets, viability evaluator, nutrition coach advice, weekly meal plan defaults, and vessel weight raid bosses.
- `lib/weight-engine.ts` - Deterministic EMA (`alpha = 0.14`) weight smoothing, 14-day series builder, fluctuation detection, and adaptive TDEE check-in math.
- `lib/analytics-engine.ts` - Pure deterministic selectors for Hunter's Chronicle: exercise e1RM history (`extractExerciseHistory`, `listTrackedExercises`), Mon-Sun 10-bucket muscle volume (`computeWeeklyMuscleVolume`), 14-day compliance metrics (`compute14DayAdherence`), and 14-day Markdown+JSON AI Coach Brief (`buildAiCoachBrief`).
- `lib/stats.ts` & `lib/ranks.ts` - 5-stat (`STR/AGI/VIT/INT/DSC`) calculation and Hunter Rank ladder (`E-Rank` to `Shadow Monarch`).
- `lib/sounds.ts` - Web Audio API synth cues & navigator vibration haptics (`haptic`, `playQuestComplete`, `playShadowArise`, `playLevelUp`, etc.).
- `lib/native-bridge.ts` - Typed wrapper around `window.MonarchNative` (`getAppInfo`, `haptic`, `keepScreenOn`, `scheduleRestNotification`, `cancelRestNotification`, `checkOtaUpdate`, `applyOtaUpdate`) with safe web-PWA no-op fallbacks.
- `lib/ble-scale.ts` - Web Bluetooth (`navigator.bluetooth`) smart scale reader (`canUseWebBluetooth`, `readBleScaleWeight`).
- `lib/use-today-key.ts` & `lib/utils.ts` - Midnight-reactive local date key hook and Tailwind `cn` helper.
- `lib/__tests__/monarch-engine.test.ts` & `lib/__tests__/native-bridge.test.ts` - Vitest unit tests for store math, selectors, weight EMA, nutrition/workout rules, and native bridge contracts.
- `scripts/build-ota-bundle.mjs` - Post-build script invoked by `npm run build` that packages `out/` into `out/ota/bundle.zip` + `out/ota/version.json` and mirrors `out/` into `android/app/src/main/assets/www/`.
- `android/` - Pure Kotlin Android WebView APK shell (`com.piyush.monarch`, SDK 26-35) serving `https://monarch.local/*` from OTA `filesDir/ota/active/` or embedded `assets/www/`, with `OtaUpdater.kt` (Zip-Slip-safe staging + atomic swap), `RestTimerReceiver.kt` (`AlarmManager` lock-screen rest notifications), and `MainActivity.kt` (`MonarchNative` `@JavascriptInterface`).
- `.github/workflows/build-apk.yml` - CI workflow triggered on `workflow_dispatch` or `v*-apk` tags that builds the static OTA bundle, compiles `Monarch-Android.apk` via Gradle 8.11.1, and attaches it to GitHub Releases.
- `../scripts/MONARCH_APPS_SCRIPT.gs` - Google Apps Script 2-way bridge for `MONARCH_LEDGER` (Health Connect webhook, sheet sync, and cloud backup/restore).

## 4. Adversarial Audit Protocol & Prioritized Backlog
- **`ADVERSARIAL_AUDIT_PROTOCOL.md`** - Reusable red-team auditor specification (`monarch-adversarial-auditor`, 6 audit lenses, zero-sycophancy verification rules, and `412x915` mobile screenshot gate). Re-run after every major release.
- **`BACKLOG.md`** - Verified, deduplicated P0-P3 issues & sprint roadmap maintained from adversarial audits (`v3.3.3` hotfixes -> `v3.4` UX & theme cohesion -> `v3.5` amplify RPG loop & cut dead weight).

## 3. Hard Engineering & Craft Guardrails

1. **Non-Breaking Persisted State**: NEVER make breaking changes to `MonarchPersistedState` or `DayRecord` in `lib/store/types.ts`. All newly added fields MUST be optional (`field?: T`) and read defensively with `??` defaults so existing IndexedDB/JSON backups hydrate cleanly.
2. **React 19 & Next.js Static Export Pitfalls**:
   - Avoid `react-hooks/set-state-in-effect`: do NOT call `setState` synchronously inside `useEffect` to reset modal/form drafts. Instead, conditionally mount modal body components inside `{open && <ModalBody />}` so `useState(...)` initializes cleanly on open (see `ReadingSheet` and `DeckModals`).
   - Avoid un-suspensed `useSearchParams()` in `output: "export"` static builds; read `window.location.search` inside a hydration-guarded `useEffect` (as in `app/page.tsx`).
   - Use `useSyncExternalStore` (never `setState` in `useEffect`) for client capability flags like `canUseWebBluetooth`.
3. **Typography & String Hygiene**: Zero Unicode em-dashes (`U+2014`) or Unicode arrows (`U+2192`, `U+2190`) anywhere in source, UI copy, or docs. Use spaced hyphens (` - `) and ASCII arrows (`->`, `<-`, `<->`).
4. **Dark Obsidian Craft Rules**:
   - Use `tabular-nums` (`font-mono tabular-nums`) on all live counters, weights, macros, timers, and XP numbers.
   - Design for single-thumb `412px` mobile viewport (`max-w-lg mx-auto`) with `0px` horizontal overflow (`min-w-0`, `truncate`, `shrink-0` where needed).
   - Keep HUD surfaces obsidian (`var(--surface-0/1/2)`), borders subtle (`var(--border-subtle)`), and Rajdhani uppercase tracking strictly for headers/CTAs.
5. **Mandatory Verification Gate**: Before reporting any change complete, run:
   ```bash
   npx tsc --noEmit && npm run test && npm run lint && npm run build
   ```
