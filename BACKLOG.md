# Monarch Prioritized Backlog (`BACKLOG.md`)

**Baseline Audited:** `v3.3.1` (`3a209c9`) -> hotfixed in `v3.3.2` (`4718ff3`) -> `412px` layout + `FuelSheet` 1-tap redesign in `v3.4.0` -> P0 stability, theme cohesion, `/status` 3-tab window, and dead-code cleanup in `v3.5.0`.
**Verification Status:** All P0 findings (`B-P0-01`..`07`), core P1 logic/sync/guard fixes, P2 theme cohesion (`B-P2-01`, `B-P2-02`, `B-P2-04` Status 3-tab, `B-P2-05` Day-0 `--`), and P3 debt/pass wiring (`B-P3-01` Gold passes, `B-P3-04`, `B-P3-07`) are marked below with `v3.5.0` status.

---

## Executive Scorecard

| Severity | Open / Partial | Resolved (`v3.3.2` - `v3.5.0`) | Core Theme |
| :--- | :---: | :---: | :--- |
| **P0 Breakage** | **0** | **7** (`B-P0-01` in `v3.4.0`; `B-P0-02..07` in `v3.5.0`) | All 7 P0 breakages resolved (Android Back, midnight wipe, Penalty bridge, sync race, IDB freshness, modal queue) |
| **P1 High Friction / Logic** | **3 open + 2 partial** | **8 full + 2 partial** (`B-P1-06` in `v3.4.0`; `01, 02*, 03, 04*, 05, 08, 11, 12, 13` in `v3.5.0`) | Remaining open: delete XP revert (`07`), Sport/Badminton (`09`), Calorie Bank (`10`); partial: `02`, `04` |
| **P2 Design / Theme Fail** | **2 open + 2 partial** | **2 full + 2 partial** (`B-P2-01, 02, 04*, 05*` in `v3.5.0`) | Theme cohesion & `white_flame` contrast fixed; `/status` 3-tab + Day-0 `--` live; open: 44px gym taps (`03`), `ReadingCard` undo (`06`) |
| **P3 Underutilized / Debt** | **4 open + 1 partial** | **2 full + 1 partial** (`B-P3-01*, 04, 07` in `v3.5.0`) | Gold passes wired, dead code cut, regression tests added; open: Title combat buffs (`01`), Shadows (`02`), Trials/Reading (`03`), BLE (`05`), refactor (`06`) |

### Remaining Priority Queue
1. **`B-P1-07` / `B-P1-09` / `B-P1-10`**: Revert XP/gate flags on deletes, surface Sport/Badminton in Vitals, and align Calorie Bank buffer.
2. **`B-P2-03` / `B-P2-06`**: Widen gym set stepper hit targets (`>=40-44px`) and keep `ReadingCard` undo/title visible when collapsed.
3. **`B-P3-01..03`**: Wire Title, Shadow, Iron Trial, and Reading combat multipliers.

---

## Recently Resolved (Shipped in `v3.3.2`, `v3.4.0` & `v3.5.0`)

- **RESOLVED in `v3.5.0` - `B-P0-02`..`B-P0-07` (All P0 Stability & Integrity Fixes):** Wired Android Back sheet/modal dismissal (`__monarchHandleBack` + `useModalBackDismiss`), resilient midnight workout/fasting carryover, durable multi-day Penalty Quest bridge, concurrency-safe `pendingSyncDates` filter, monotonic timestamped sync/IDB persistence, and single ordered modal queue in `useSystemFxStore`.
- **RESOLVED in `v3.5.0` - `B-P1-01, 02*, 03, 04*, 05, 08, 11, 12, 13`:** Guarded `Reset`/`Finish Gate` + `/log` workout delete, exact-alarm & rest re-alert hardening (`02*`), unified `resolveExerciseProgressKey` swap key (`03`), Set 1 cascade/cap/plate polish (`04*`), OMAD seal & VIT non-duplication (`05`), 5m Floor + quick-move daily caps (`08`), Apps Script weight/Meals_Log guards (`11`), `z-[90]` toasts + IST `localDateKey` + hydrated `/status` targets (`12`), and `30500` `versionCode` + versioned OTA safeguards (`13`).
- **RESOLVED in `v3.5.0` - `B-P2-01`, `B-P2-02`, `B-P2-04*`, `B-P2-05*`, `B-P3-01*`, `B-P3-04`, `B-P3-07`:** Replaced hardcoded cobalt blue across all themes with CSS theme tokens, added `--sys-cta-fg` (`#090805` on `white_flame`) and warm theme text tokens, condensed `/status` into 3 tabs (`Status` | `Armory` | `System`) + cut duplicate `/` `ActiveResumeBanner` & `GateCard` `Change` button, added `--` Day-0 compliance honesty in `/log`, wired `Sovereign Feast Pass` (`dinnerOutMode`) & `Hunter Recovery Pass` (`restDay`), added `/log` to `sw.js`, deleted `supabase-schema.sql` & dead `lib/stats.ts` / CSS helpers, and added regression tests.
- **RESOLVED in `v3.4.0` - `B-P0-01` (`412px` Horizontal Overflow):** Fixed horizontal overflow on `html`/`body`/`<main>`, `BottomNav` item sizing (`flex-1 min-w-0`), grid children `min-w-0`, and dense headers across `/`, `/log`, `/raids`, and `/status` so the `Status` nav tab and all cards fit cleanly at `412x915`.
- **RESOLVED in `v3.4.0` - `B-P1-06` + `FuelSheet` 1-Tap Effortless Food Logger Redesign:** Added verified `huel_black` (400 kcal / 40g P) and `huel_white` (400 kcal / 30g P) presets, included core daily staples (`huel_black`, `whey_skyr_seal`, `eggs_4_whole`, `whey_1x`, `skyr_200g`, `chicken_breast_200g`) in `getPresetsForContext`, fixed `salsa-stack` toast/manifest macros (`470 kcal · 50g P`), upgraded `FuelCard` to 4 quick pills + non-unsealing `OMAD sealed ✓` pill + `+ Log Food` CTA + spacious tap targets, and redesigned `FuelSheet` around a 2-row sticky header, unified smart search with inline macro-line parsing + zero-match quick fallback, auto-inferred meal slots, 1-tap instant logging with active `- / qty / +` steppers, theme tokens, and a sticky logged footer with `Undo` + `Done`.
- **RESOLVED in `v3.3.2` - APK `_next/` Assets Stripped + Older OTA Bundle Taking Precedence:** AAPT2's default `ignoreAssetsPattern` stripped `assets/www/_next/`, leaving the APK with an unstyled white/raw text screen. Fixed via explicit `ignoreAssetsPattern` in `android/app/build.gradle.kts`, CORS header + cache clear in `MainActivity.kt`, and `storedActiveCode < BuildConfig.VERSION_CODE` purge in `OtaUpdater.kt` (verified `APK_CSS=1`, `APK_JS=25`, `APK_WOFF2=5` inside `Monarch-v3.3.2.apk`). Remaining OTA hardening items resolved in `v3.5.0` under `B-P1-12` and `B-P1-13`.

---

## P0 - Breakages, Bugs & Logic Faults

### `B-P0-01` | Mobile `412px` Horizontal Overflow Clips All 4 Pages & Pushes `Status` Nav Tab Off-Screen - **RESOLVED in `v3.4.0`**
- **Category:** Design/Theme
- **Evidence:** Live `412x915` screenshots (`home_412x915.png`, `raids_412x915.png`, `log_412x915.png`, `status_412x915.png`); `app/globals.css:171-183`; `app/layout.tsx:80-94`; `components/BottomNav.tsx:24-36`; `components/deck/GateCard.tsx:200-224`; `app/page.tsx:684-758`; `app/log/page.tsx:481-513, 583-598, 663`; `app/raids/page.tsx:239-270`; `app/status/page.tsx:476-504, 640-723`
- **Resolution (`v3.4.0`):** Added `overflow-x-hidden` on `html`, `body`, and `<main>`, updated `BottomNav` items with `flex-1 min-w-0 px-1`, added `min-w-0` + `truncate` on CSS grid children, and enabled `flex-wrap` on dense headers/legends.
- **Effort:** M | **Status:** Resolved in `v3.4.0`

### `B-P0-02` | Android Back Gesture Exits APK or Pops History Behind Open Sheets - **RESOLVED in `v3.5.0`**
- **Category:** UX Friction
- **Evidence:** `android/app/src/main/java/com/piyush/monarch/MainActivity.kt:77-89`; `components/combat-sheet.tsx:233-244`; `components/fuel-sheet.tsx:435-449`; `components/reading-sheet.tsx:109-124`; `components/deck/DeckModals.tsx:27-76`
- **Impact / Repro:** Swiping Back on Android while `CombatSheet`, `FuelSheet`, `ReadingSheet`, or `DeckModals` is open bypasses the sheet (no `history.pushState` or JS back hook): on `/` it exits the APK immediately; if navigated from `/status` or `/log`, `webView.goBack()` unmounts the underlying page behind the sheet. `FuelSheet`, `ReadingSheet`, and `SheetModal` also lack `Escape` key dismissal.
- **Fix:** Expose a deterministic modal/sheet stack close hook (`window.__monarchHandleBack()`) queried by `MainActivity.kt` before `canGoBack()`, plus a shared `useModalBackDismiss(open, onClose)` hook wiring `popstate` + `Escape`.
- **Effort:** M | **Sprint:** `v3.3.3`

### `B-P0-03` | Midnight (`00:00`) Rollover Silently Wipes Active Workout Session & Fasting Timer - **RESOLVED in `v3.5.0`**
- **Category:** Logic/Sync
- **Evidence:** `components/combat-sheet.tsx:168-180`; `lib/monarch-store.ts:623-649`; `lib/use-today-key.ts:10-34`; `app/page.tsx:240-259, 625-633`; `app/raids/page.tsx:151-154`
- **Impact / Repro:** Starting a late-night lift at `23:30` and finishing past `00:00` flips `todayKey`; `CombatSheet` `useEffect` sees `activeSession.date !== todayKey` and calls `syncActiveSession({ reset: true })`, wiping all checked sets, weights, bonus lifts, and rest timers with zero warning. Overnight OMAD fasting timer and `new Date()` `useMemo` blocks also freeze or disappear at midnight.
- **Fix:** Allow `activeSession` started within the last 12h (or with progress) to remain resumable across midnight with a Resume/Archive choice, fall back to `yesterday.omadSealedAtIso` when continuing an overnight fast, and pass `todayKey` into all date-sensitive `useMemo` hooks.
- **Effort:** M | **Sprint:** `v3.3.3`

### `B-P0-04` | Penalty Quest "Streak Restored" Evaporates at Midnight Next Day - **RESOLVED in `v3.5.0`**
- **Category:** Logic/Sync
- **Evidence:** `lib/store/selectors.ts:545-564` (`computeStreakAndCombo`); `lib/store/selectors.ts:609-672`; `lib/monarch-store.ts:1449-1496` (`clearPenaltyQuest`)
- **Impact / Repro:** `computeStreakAndCombo` only bridges the missed yesterday when `i === 1 && todayClearedPenalty` (`selectors.ts:562`). As soon as the clock hits `00:00` tomorrow, `todayClearedPenalty` is `false` and the bridged gap becomes `i = 2`, burning Igris Shield or breaking the streak that was supposedly "restored".
- **Fix:** Check `days[shiftDateKey(todayKey, -(i - 1))]?.penaltyQuestCleared` for any missed day `i` across the 90-day scan so Penalty Quest bridges remain durable.
- **Effort:** S | **Sprint:** `v3.3.3`

### `B-P0-05` | `syncWithLedger` Drops Concurrent Local Edits by Unconditionally Resetting `pendingSyncDates: []` - **RESOLVED in `v3.5.0`**
- **Category:** Logic/Sync
- **Evidence:** `lib/monarch-store.ts:2745-2746, 2894, 2982`
- **Impact / Repro:** On app launch (`app/page.tsx:327`), `syncWithLedger()` snapshots `datesToPush` and awaits the Apps Script POST (2-5s). Any backfill weight/food edit made while sync is in flight adds a date to `pendingSyncDates`, which `line 2982` overwrites with `pendingSyncDates: []`, never pushing that edit to `MONARCH_LEDGER`.
- **Fix:** Replace `pendingSyncDates: []` with `latest.pendingSyncDates.filter((d) => !datesToPush.includes(d))`.
- **Effort:** S | **Sprint:** `v3.3.3`

### `B-P0-06` | Debounced `localStorage` + Async IDB Write Lets Stale IndexedDB Overwrite Newer Edits on Force-Kill - **RESOLVED in `v3.5.0`**
- **Category:** Logic/Sync
- **Evidence:** `lib/monarch-store.ts:78-189` (`STORAGE_WRITE_DEBOUNCE_MS`, `openIdb`, `persistNow`, `monarchIdbStorage`)
- **Impact / Repro:** On Android process kill within 250ms (or aborted async IDB transaction during backgrounding), `getItem` checks IDB first and returns stale IDB data over a newer `localStorage` write. Also `openIdb()` opens an unclosed DB handle on every flush.
- **Fix:** Write `localStorage` synchronously (or flush immediately on critical submits like `completeGateWorkout`, `logScaleWeight`, `purchaseStoreItem`), reuse a cached single `IDBDatabase` promise, and store a monotonic timestamp in both stores so `getItem` picks whichever snapshot is newer.
- **Effort:** M | **Sprint:** `v3.3.3`

### `B-P0-07` | Post-Workout Modal Pile-Up Stacks `GateCleared`, `LevelUp`, `DailyQuest`, and `Arise` Simultaneously - **RESOLVED in `v3.5.0`**
- **Category:** UX Friction
- **Evidence:** `components/combat-sheet.tsx:710-719`; `components/ui/system-fx.tsx:180-193, 234-272, 327-338, 576-587, 651-662`; `app/page.tsx:295-310`; `components/daily-quest-modal.tsx:130`
- **Impact / Repro:** Completing a PR workout that finishes 5/5 Daily Quests and crosses a level threshold triggers `GateCleared` (`z-[80]`), `LevelUp` (`z-[82]`, which never checks `fx.gateClearedModal`), `DailyQuestModal` (`z-[75]`), and queued `Arise` (`z-[84]`) at the exact same tick, stacking overlapping blurred backdrops and competing audio cues.
- **Fix:** Introduce a single ordered modal queue in `useSystemFxStore` (`GateCleared -> LevelUp -> Arise -> DailyQuest Sweep -> WeeklyDebrief`) so only 1 overlay renders at a time.
- **Effort:** M | **Sprint:** `v3.3.3`

---

## P1 - Unintuitive UX & Daily Friction

### `B-P1-01` | Unguarded `Reset` Next to Close `X` & Unguarded `Finish Gate` Allow Instant Data Destruction / Bogus Submits - **RESOLVED in `v3.5.0`**
- **Category:** UX Friction
- **Evidence:** `components/combat/CombatClockHeader.tsx:172-187`; `components/combat-sheet.tsx:475-480, 748-755, 1972-1980`; `components/ui/system-fx.tsx:336, 504-557`; `app/log/page.tsx:745-893`
- **Impact / Repro:** Top-right `Reset` wipes an active session in 1 accidental tap next to `X`. Tapping `Finish Gate (1/21 sets)` submits immediately with zero confirm; brushing backdrop closes `GateCleared` before effort tagging; and `/log` provides no workout delete/undo or effort editor.
- **Fix:** Require 2-tap confirm on `Reset Session` and partial `Finish Gate` (`doneSets < totalSets`), remove backdrop auto-dismiss on `GateCleared`, and add workout delete + effort tag edit to `/log`.
- **Effort:** M | **Sprint:** `v3.4`

### `B-P1-02` | Rest Lock-Screen Alarm Is Inexact, `+30s` Never Re-Alerts, & Preset Taps Reset Rest Clock - **PARTIALLY RESOLVED in `v3.5.0`** (Android exact alarm + rest re-alert + preset timer resolved)
- **Category:** Logic/Sync
- **Evidence:** `android/app/src/main/java/com/piyush/monarch/RestTimerReceiver.kt:117-123`; `android/app/src/main/AndroidManifest.xml`; `components/combat/CombatClockHeader.tsx:65-80, 313-359`; `lib/monarch-store.ts:1162-1201`; `components/combat-sheet.tsx:498-508, 757-770`
- **Impact / Repro:** `setAndAllowWhileIdle` gets deferred under Samsung One UI Doze; extending `+30s` leaves `lastSetAtMs` unchanged so the audio/haptic cue never re-fires; tapping a rest preset (`2m`) resets elapsed rest to `0:00`; and logging `5m Floor` from zero-finish prompt forgets `discardActiveSession()`.
- **Fix:** Request exact-alarm (`setExactAndAllowWhileIdle` with permission check), key rest alerts on `${lastSetAtMs}:${targetSec}`, separate target adjustment from timer restart, and discard `activeSession` in `handleLog5mFloorFromSheet`.
- **Effort:** M | **Sprint:** `v3.4`

### `B-P1-03` | Mid-Session `Swap` Inherits Checked Sets & Deck `~DMG` Reads Wrong Swap Key - **RESOLVED in `v3.5.0`**
- **Category:** Logic/Sync
- **Evidence:** `components/combat-sheet.tsx:281, 347-354, 1060-1069`; `lib/monarch-store.ts:1074-1076`; `app/page.tsx:648-651`
- **Impact / Repro:** Toggling `Swap` after checking Set 1 marks the swapped lift Set 1 completed at default weight (`completedSets` keyed by `ex.id`, not `progKey`), and `app/page.tsx` reads `..._swap` while `CombatSheet` saves `swap_...`, breaking `~DMG` previews for swapped lifts.
- **Fix:** Key `completedSets` per active variant (or clear with confirm on swap) and unify `resolveExerciseProgressKey(ex, isSwapped)` across `app/page.tsx` and `CombatSheet`.
- **Effort:** S | **Sprint:** `v3.3.3`

### `B-P1-04` | No Split/Arena/Mode Switch Inside `CombatSheet`; Set 1 Weight Cascade Stops Reps Cascade; Layout Shift on Inline Edit - **PARTIALLY RESOLVED in `v3.5.0`** (Set 1 cascade + `dbCapped` / plates resolved)
- **Category:** UX Friction
- **Evidence:** `components/combat-sheet.tsx:159-165, 288-290, 303-311, 1238-1244, 1294-1297, 1452-1464`; `lib/monarch-store.ts:865-881`; `lib/monarch-catalog.ts:5280-5303`; `components/deck/ActiveBossCard.tsx:336-348`
- **Impact / Repro:** Must exit `CombatSheet` -> switch on Deck -> re-enter (4+ taps) when an arena machine is busy. Editing Set 1 weight populates `setLogs[1..N]` and silently stops Set 1 rep taps from cascading. Reps `min-w-[26px]` vs `w-10` input shifts adjacent `+` mid-tap. Travel backpack lifts trigger `"25 kg CG Cap"`, `0 kg` bodyweight lifts never crit, and `52 kg`/`62.5 kg` hide plates.
- **Fix:** Add compact Split/Arena/Mode switcher in `CombatSheet`, track `repsEdited` explicitly, lock fixed `w-11` inline input width, scope `dbCapped` to `arena === "cg_gym"`, allow BW rep PRs, and handle `1.25 kg` plates/remainder cleanly.
- **Effort:** M | **Sprint:** `v3.4`

### `B-P1-05` | `FuelCard` `OMAD sealed ✓` Pill Silently Unseals OMAD & `lateNightsSaved` / `VIT` Double-Counts - **RESOLVED in `v3.5.0`**
- **Category:** Math/Balance
- **Evidence:** `components/deck/FuelCard.tsx:266-282, 342-375`; `lib/monarch-store.ts:2209-2225, 2540-2560`; `lib/store/selectors.ts:1004-1006, 1051-1078`; `app/page.tsx:564`; `app/status/page.tsx:387-395`
- **Impact / Repro:** Tapping green `OMAD sealed ✓` flips `dinnerOutMode = true`, unsealing the fast while keeping `lateNightsSaved` elevated. Worse, `computeMonarchStatBreakdown` sums `lateNightsSaved + days.filter(dinnerSkipped).length`, giving **+2 VIT per OMAD seal**, while +3 DSC/sweep + accessory `totalPrs` skew the 5-stat radar into a single spike.
- **Fix:** Separate mode toggle from sealed badge (`OMAD` lock/unlock uses explicit `Hold` or confirm), derive `omadSeals` solely from `days[].dinnerSkipped`, restrict `totalPrs`/crit bonuses to primary weighted lifts, and normalize `DSC` sweeps (`+1`).
- **Effort:** S | **Sprint:** `v3.3.3`

### `B-P1-06` | `Salsa Egg + Chicken` Shortcut Misquotes Macros & Everyday Staples Missing From `FuelCard` / `For You` - **RESOLVED in `v3.4.0`**
- **Category:** UX Friction
- **Evidence:** `app/page.tsx:363-371` vs `lib/monarch-catalog.ts:3687-3695` (`470 kcal · 50g P` toasted as `680 kcal · 65g P`); `public/manifest.json:21`; `lib/monarch-catalog.ts:4735-4748`; `components/deck/FuelCard.tsx:193-197`; `components/fuel-sheet.tsx`
- **Resolution (`v3.4.0`):** Fixed `salsa-stack` copy (`470 kcal · 50g P`) in `app/page.tsx` and `public/manifest.json`, added `huel_black` and `huel_white` presets, included core daily staples (`huel_black`, `whey_skyr_seal`, `eggs_4_whole`, `whey_1x`, `skyr_200g`, `chicken_breast_200g`) in `getPresetsForContext` and `FuelCard` 4-pill quick bar, and redesigned `FuelSheet` for 1-tap instant logging.
- **Effort:** S | **Status:** Resolved in `v3.4.0`

### `B-P1-07` | Deleting Food/Movement/Reading Fails to Revert XP, `steps10kAwarded`, or Gate Flags
- **Category:** Math/Balance
- **Evidence:** `lib/monarch-store.ts:2490-2505` (`removeFoodEntry`), `1879-1904` (`removeMovementEntry`), `2450-2488` (`removeReadingEntry`), `2507-2560` (`unlockDinnerSkip`)
- **Impact / Repro:** Deleting a mis-tapped food/reading/10k-step keeps awarded XP (or locks `steps10kAwarded = true` at `samsungSteps = 10000`, blocking real Health Connect steps); re-locking unlocked OMAD skips incrementing `lateNightsSaved`.
- **Fix:** Store `xpAwarded` per entry (or recompute daily gate flags from remaining logs on removal) and revert step/reading/seal flags cleanly when counts drop below threshold.
- **Effort:** M | **Sprint:** `v3.4`

### `B-P1-08` | Lifting After 5m Floor Revokes Morning +50 Gold & +1,800 DMG; Uncapped Quick Moves Farm Infinite Damage - **RESOLVED in `v3.5.0`**
- **Category:** Math/Balance
- **Evidence:** `lib/boss-engine.ts:226-236, 306-314, 672-679`; `lib/monarch-store.ts:1799-1877`; `components/combat-sheet.tsx:706`; `lib/store/selectors.ts:950-952`
- **Impact / Repro:** Clearing `5m Floor` in the morning grants +50G/+1,800 DMG; doing a real workout at night sets `workouts.length = 1`, which silently strips the 5m Floor bonus while STR/Sync still count 2 sessions. Conversely, `logQuickMovement` (`Jog`, `Walk`) has no daily cap, allowing 9 taps in 5s to deal `27,000` boss damage and kill Kasaka.
- **Fix:** Align `5m Floor` predicate (`workouts.length === 0 && survivalFloorCleared`) across all selectors/sync, reflect net Gold delta accurately on `GateCleared`, and cap quick-movement XP + boss damage to 1 non-step cardio bonus per day.
- **Effort:** S | **Sprint:** `v3.4`

### `B-P1-09` | Badminton & Sport Buried Under `MARCH`; `StepsSheetBody` Auto-Closes & `GateCard` Lacks Undo
- **Category:** UX Friction
- **Evidence:** `components/deck/VitalsStrip.tsx:83-85`; `components/deck/DeckModals.tsx:458-511`; `components/deck/GateCard.tsx:384-446`
- **Impact / Repro:** Logging badminton requires knowing it sits inside `MARCH`; tapping `1h Badminton` immediately closes `StepsSheetBody` (`if (isStepsToday) onClose()`) making undo tedious; `GateCard` `Jog`/`Walk`/`Pool` silently stack duplicates on accidental double-tap.
- **Fix:** Label `STEPS & SPORT`, add 1-tap `Sport` or inline Undo on `GateCard`, keep `StepsSheetBody` open with an inline logged pill + undo, and allow backfill step edits.
- **Effort:** S | **Sprint:** `v3.4`

### `B-P1-10` | Calorie Bank `Buffer` Conflicts With Daily `FUEL` Target; Backfill Food Lacks Multiplier & Search Empty State Missing
- **Category:** Math/Balance
- **Evidence:** `lib/store/selectors.ts:738-770`; `components/deck/FuelCard.tsx:251-263`; `components/deck/VitalsStrip.tsx:141-164`; `components/fuel-sheet.tsx:187-189, 364-398, 759-871, 1191`
- **Impact / Repro:** `computeWeeklyCalorieBank` includes partial `today` (`kcal >= 400`) and ignores `activeFlexKcal`, exaggerating Buffer at 2 PM. `FuelSheet` backfill omits portion multipliers, unmatched searches render blank void instead of `+ New`, custom foods require a 2-step Save->Log, and the CTA renders raw enum `(primer)`.
- **Fix:** Exclude incomplete `today` from Bank (or factor `activeFlexKcal`), add backfill multiplier toggle, add search-empty `+ New` CTA + `Log once`, and display human slot labels.
- **Effort:** M | **Sprint:** `v3.4`

### `B-P1-11` | Apps Script Sync Ignores HC Step Resets, Orphan-Locks `Meals_Log` Rows, & Lets `0` Overwrite Weights - **RESOLVED in `v3.5.0`**
- **Category:** Logic/Sync
- **Evidence:** `../scripts/MONARCH_APPS_SCRIPT.gs:221-229, 247-262, 892-939`; `lib/monarch-store.ts:1755-1756, 2909-2941`
- **Impact / Repro:** HC webhook lock ignores manual `resetSteps`; deleting/resizing food leaves stale `Meals_Log` rows; Sheet `0` cell for `rawWeightKg` passes `??` check (`line 2924`) and overwrites real weight with `0`; post-workout `syncWithLedger` and `backupSnapshotToLedger` timers race against `LockService`.
- **Fix:** Validate `rawWeightKg >= 40`, respect `resetSteps` or lock HC step input explicitly, reconcile `Meals_Log` rows per synced date, and chain backup after `inFlightSync`.
- **Effort:** M | **Sprint:** `v3.3.3`

### `B-P1-12` | System Toasts Render Behind `DailyQuestModal` & `WeeklyDebriefModal`; Travel Timezone & `/status` Form Hydration Drift - **RESOLVED in `v3.5.0`**
- **Category:** Logic/Sync
- **Evidence:** `components/ui/system-toast.tsx:110` (`z-[70]`); `components/daily-quest-modal.tsx:130` (`z-[75]`); `components/weekly-debrief-modal.tsx:131` (`z-[76]`); `lib/weight-engine.ts:55-60`; `app/status/page.tsx:208-211`
- **Impact / Repro:** `Copy AI Coach Brief` confirmation toast renders invisibly under the `z-[76]` modal backdrop. `localDateKey` uses device timezone while Apps Script hardcodes `Asia/Kolkata` (`travel` date drift), and `/status` target inputs initialize before IndexedDB hydrates (`hasHydrated`).
- **Fix:** Bump `SystemToastContainer` to `z-[90]`, standardize `localDateKey` to IST (`Asia/Kolkata`) or explicit timezone policy, and mount `/status` form drafts after `hasHydrated`.
- **Effort:** S | **Sprint:** `v3.3.3`

### `B-P1-13` | `versionCode` Arithmetic Collides at Minor/Patch 10 & OTA Lacks Cache-Bust / Rollback / Thread Lock - **RESOLVED in `v3.5.0`**
- **Category:** Logic/Sync
- **Evidence:** `scripts/build-ota-bundle.mjs:33` (`major*100 + minor*10 + patch`); `android/app/src/main/java/com/piyush/monarch/OtaUpdater.kt:78-114, 235-268`; `android/app/src/main/java/com/piyush/monarch/MainActivity.kt:259-287`
- **Impact / Repro:** Reaching `v3.3.10` computes `versionCode = 340`, colliding with `v3.4.0`. Live `applyOtaUpdate` swaps `active` directory without locking `shouldInterceptRequest`, `downloadFile` omits `?v=` cache-busting on CDN, and no boot watchdog restores `assets/www` if an extracted JS bundle crashes.
- **Fix:** Move to `major * 10000 + minor * 100 + patch` (e.g. `v3.4.0` -> `30400`, note APK `versionCode` must increase monotonically from `332` so use `1000 + major*100...` or `30400`), append `?v=$remoteVersion` + SHA-256 check, serve immutable versioned OTA folders (`ota/bundles/<ver>/`), and add an 8s JS ready heartbeat fallback.
- **Effort:** M | **Sprint:** `v3.4`

---

## P2 - Design Fails, Theme Breaks & Cohesion Gaps

### `B-P2-01` | Hardcoded Cobalt Blue (`#3b6cf6` / `#60a5fa` / `#93c5fd`) Breaks Equipped HUD Themes - **RESOLVED in `v3.5.0`**
- **Category:** Design/Theme
- **Evidence:** `components/BottomNav.tsx:38,46,54`; `components/ui/system-fx.tsx`; `components/ui/system-toast.tsx`; `components/combat-sheet.tsx`; `components/combat/CombatClockHeader.tsx`; `components/fuel-sheet.tsx`; `components/reading-sheet.tsx`; `components/meal-plan-sheet.tsx`; `components/daily-quest-modal.tsx`; `components/weekly-debrief-modal.tsx`; `components/weight-trend-chart.tsx`; `app/log/page.tsx`; `app/page.tsx:892-932`
- **Impact / Repro:** Switching to `Blood-Red Igris`, `Shadow Monarch Violet`, or `White Flame` leaves the bottom nav bar beam, charts, timers, primary sheet CTAs, and all of `/log` stuck in cobalt blue, breaking System immersion.
- **Fix:** Migrate all `#3b6cf6` / `#60a5fa` / `#93c5fd` classes and SVGs to CSS theme tokens (`var(--sys-accent)`, `var(--sys-accent-2)`, `rgba(var(--sys-rgb), ...)`).
- **Effort:** M | **Sprint:** `v3.4`

### `B-P2-02` | `white_flame` Silver CTA Has Unreadable Contrast (~1.25:1) & Warm Themes Retain Blue-Black Surfaces - **RESOLVED in `v3.5.0`**
- **Category:** Design/Theme
- **Evidence:** `app/globals.css:54-55, 132-144, 196-288`; `components/deck/ActiveBossCard.tsx:358-365`; `components/deck/FuelCard.tsx:316-320`; `app/raids/page.tsx:689-694`; `app/status/page.tsx:1620-1625`
- **Impact / Repro:** Under `white_flame`, `text-white` sits on `#e2e8f0` light silver buttons (nearly invisible), while `rgba(4, 7, 15, 0.96)` card stops and slate `#9cb0cc` copy tint crimson/amber themes cool blue.
- **Fix:** Add `--sys-cta-fg` (`#090805` on `white_flame`, `#ffffff` on dark themes), switch hardcoded `#04070f` stops to `var(--surface-0)`, and add warm `--text-secondary` / `--text-muted` overrides per theme.
- **Effort:** S | **Sprint:** `v3.4`

### `B-P2-03` | Sub-44px Tap Targets & 7-Control Combat Set Rows Trigger Mis-Taps on S25 Ultra
- **Category:** Design/Theme
- **Evidence:** `components/combat-sheet.tsx:1282-1487, 1555, 1572`; `components/combat/CombatClockHeader.tsx:203, 320-366`; `components/deck/FuelCard.tsx:428-444`; `app/page.tsx:715`; `app/status/page.tsx:711`; `app/log/page.tsx:931, 992`
- **Impact / Repro:** `28x32px` `-`/`+` buttons squeezed beside inline numeric buttons and `13x13px` delete `X` next to `1x` multiplier on `FuelCard` cause frequent wrong-button taps during workouts/meals.
- **Fix:** Enforce `>= 40-44px` hit boxes on steppers, remove/multiplier, sync dot, and rest controls; give weight & reps clean 2-column sub-cells.
- **Effort:** M | **Sprint:** `v3.4`

### `B-P2-04` | `/status` & `/raids` Wall-of-Cards Clutter + Duplicate Controls & Stacked Deck Banners - **PARTIALLY RESOLVED in `v3.5.0`** (`/status` 3-tab window + cut duplicate `/` `ActiveResumeBanner` & `GateCard` `Change`)
- **Category:** UX Friction
- **Evidence:** `app/status/page.tsx:470-1632`; `app/raids/page.tsx:249-265, 773-808`; `app/page.tsx:858, 875-1075`; `components/deck/GateCard.tsx:147-155`
- **Impact / Repro:** On `status_412x915.png`, daily targets, OTA, and sync setup sit below 23+ single-column RPG cards and developer text. On `/`, up to 8-9 alert banners + duplicate `Change` control + duplicate `ActiveResumeBanner` push `VitalsStrip` and `FuelCard` below the fold; `/raids` duplicates the 28-day matrix from `/log`.
- **Fix:** Split `/status` into 3 sub-tabs (`Status` | `Barracks & Store` | `System`), cap `/` banners to top 1-2 urgent items (**Cut** duplicate `ActiveResumeBanner` & duplicate `GateCard` `Change`), and remove duplicate 28-day matrix from `/raids`.
- **Effort:** M | **Sprint:** `v3.4`

### `B-P2-05` | Always-Expanded Warm-Up, Missing Food Tier Legend (`M/F/X`), & Day-0 `0%` Empty States - **PARTIALLY RESOLVED in `v3.5.0`** (Day-0 `--` honesty in `/log`)
- **Category:** UX Friction
- **Evidence:** `log_412x915.png`; `raids_412x915.png`; `components/combat-sheet.tsx:134`; `components/fuel-sheet.tsx:109-132, 782-788`; `app/log/page.tsx:526-640`; `lib/monarch-store.ts:302`
- **Impact / Repro:** Fresh installs show `0%` compliance across 24 pre-epoch empty boxes and `Vulcan` pre-damaged to 75/100 kg; mid-workout resume re-expands warmups; and `M/F/X/0` dish codes go unexplained.
- **Fix:** Render `-- (Calibrating)` when Day-0 has 0 logs and hide pre-epoch empty rows; auto-collapse warmups once `doneSets > 0`; add a 1-line tier legend in `FuelSheet`.
- **Effort:** S | **Sprint:** `v3.4`

### `B-P2-06` | `ReadingCard` Auto-Collapses Away Undo & Active Book Title on Mobile
- **Category:** UX Friction
- **Evidence:** `components/deck/ReadingCard.tsx:34, 74-99` (`hidden sm:inline` at `:83`)
- **Impact / Repro:** Completing reading collapses the card, hiding both the active book name on `<640px` screens and a 1-tap undo button.
- **Fix:** Keep the active book name visible and show a 1-tap `Undo` button when collapsed.
- **Effort:** S | **Sprint:** `v3.4`

---

## P3 - Underutilized Systems (Amplify vs Cut) & Tech Debt

### `B-P3-01` | **AMPLIFY:** Equippable Titles & Gold Sovereign Passes Are Cosmetic Placeholders - **PARTIALLY RESOLVED in `v3.5.0`** (Gold Passes now enable `dinnerOutMode` / `restDay` in `purchaseStoreItem`)
- **Category:** Underutilized
- **Evidence:** `lib/boss-engine.ts:479-606, 808-813`; `lib/monarch-store.ts:1327-1416`; `app/status/page.tsx:809-811, 1137-1230`
- **Impact:** Titles show `bonusTag` strings (`PR Crit Aura`, `Shadow Poison`) with zero gameplay effect; `Sovereign Feast Pass` and `Hunter Recovery Pass` only log a receipt without modifying `dinnerOutMode`, `restDay`, Fatigue, or Igris Shield; Surplus Gold has no combat sink after themes.
- **Fix (Amplify):** Wire Titles to real passive modifiers (+10% Boss DMG / +25% Crit DMG / +500 Seal DMG) and surface equipped Title on `/`; wire `Sovereign Feast Pass` to auto-enable `dinnerOutMode` + +500 kcal flex buffer and `Hunter Recovery Pass` to restore Igris Shield / drop Fatigue; add combat consumables (`Crit Scroll`); **Cut** `Arsenal Gear Voucher` receipt.
- **Effort:** M | **Sprint:** `v3.5`

### `B-P3-02` | **AMPLIFY:** Extracted Shadows (`Iron`, `Kaisel`, `Vulcan`, `Greed`, `Tank`) & Shadow Grades Are Idle Flavor
- **Category:** Underutilized
- **Evidence:** `lib/monarch-catalog.ts:5098-5107`; `lib/store/selectors.ts:1102-1209`; `lib/boss-engine.ts:309-311`; `app/status/page.tsx:85-125, 382-385`
- **Impact:** Unlocking `Iron`, `Kaisel`, or `Vulcan` grants nothing mechanical; `Greed`'s poison fires before extraction; `Tank` defaults unlocked at Lv.1 despite missing from rules; `ShadowGrade` does nothing.
- **Fix (Amplify):** Attach concrete passive bonuses per extracted shadow (`Iron` swaps +10% DMG, `Kaisel` cardio +500 DMG, `Vulcan` bench +15% DMG, `Greed` upgrades Seal DMG) or **Cut** un-wired `Tank` and `ShadowGrade` noise.
- **Effort:** M | **Sprint:** `v3.5`

### `B-P3-03` | **AMPLIFY:** Iron Trials & Daily Reading Operate Outside the Core Demon Castle / Gold Loop
- **Category:** Underutilized
- **Evidence:** `lib/boss-engine.ts:133-224, 302-315, 389-477`; `components/reading-sheet.tsx`
- **Impact:** Clearing a major Bench/Squat/RDL Iron Trial wave grants 0 Demon Castle damage and 0 Gold, and clearing the Daily Reading floor contributes 0 Raid damage/Gold, while sharing identical boss names (`Vulcan`, `Metus`) with Demon Castle enemies.
- **Fix (Amplify):** Grant Boss Surge (`+10,000 DMG` + `+250 G`) per Iron Trial wave cleared and `+500 Arcane DMG` + `+15 G`/day for Reading completion; disambiguate Trial vs Castle lore names.
- **Effort:** S | **Sprint:** `v3.5`

### `B-P3-04` | **CUT:** Dead `supabase-schema.sql`, Legacy `lib/stats.ts`, Unused `getNextHunterRank`, & `kili*` Legacy Fields - **RESOLVED in `v3.5.0`** (added `/log` to `sw.js`, deleted `supabase-schema.sql`, dead `lib/stats.ts` helpers, & unused CSS classes)
- **Category:** Tech Debt
- **Evidence:** `supabase-schema.sql:1-152`; `package.json:12-22`; `lib/stats.ts:13-64`; `lib/ranks.ts:31-41`; `lib/monarch-catalog.ts:5089`; `lib/monarch-store.ts:1323-1325`; `lib/store/types.ts:81-82, 112-113`; `app/globals.css:220-238, 249-251`; `public/sw.js:2`
- **Impact:** Dead Kilimanjaro helpers (`toggleKiliCheck`), obsolete Supabase SQL, divergent `calculateStats` formula, unreferenced `.monarch-hero`/`.progress-purple` CSS, and `public/sw.js` omitting `/log` add bloat and drift.
- **Fix (Cut + Fix):** Add `"/log"` to `public/sw.js:2` and delete dead files/functions (`supabase-schema.sql`, `calculateStats`, `getNextHunterRank`, `toggleKiliCheck`, unused CSS classes).
- **Effort:** S | **Sprint:** `v3.5`

### `B-P3-05` | **CUT or FIX:** Web Bluetooth `ble-scale.ts` Disappears in APK WebView & Drops Impedance
- **Category:** Underutilized
- **Evidence:** `lib/ble-scale.ts:40-99, 170-207`; `components/deck/DeckModals.tsx:154, 184-211`; `lib/native-bridge.ts:8-16`
- **Impact:** Android WebView disables `navigator.bluetooth` so `Scan BLE Scale` silently vanishes in the APK, while Web BLE ignores `impedanceOhm` completely.
- **Fix:** Either **Cut** `ble-scale.ts` if scale sync uses Health Connect -> Sheet, or wire `impedanceOhm` -> `draftBf`/`draftBw` and show a clear `"Chrome PWA only"` hint inside APK.
- **Effort:** S | **Sprint:** `v3.5`

### `B-P3-06` | Refactor Monolith Files & Deduplicate Rank, Chart, & Week Helpers
- **Category:** Tech Debt
- **Evidence:** `lib/monarch-catalog.ts` (5.3k lines), `lib/monarch-store.ts` (3.3k lines), `components/combat-sheet.tsx` (1.98k lines), `app/status/page.tsx` (1.6k lines); duplicate `getFloorRankBadge` (`app/raids/page.tsx:45-86`) vs `getBossRankLabel` (`ActiveBossCard.tsx:8-52`); duplicate SVG charts (`weight-trend-chart.tsx` vs `app/log/page.tsx:109-272`); 5 copies of Monday week-start logic
- **Impact:** Slow context onboarding and visual drift whenever shared patterns change.
- **Fix:** Split catalog by domain (`workouts.ts`, `foods.ts`, `nutrition.ts`), decompose `status/page.tsx` into tab modules, and extract shared `getMondayKey()`, rank badge, and SVG chart helpers.
- **Effort:** L | **Sprint:** `v3.5`

### `B-P3-07` | Add Regression Tests for Critical Store & Sync Paths (`clearPenaltyQuest`, `syncWithLedger`, Debounce) - **RESOLVED in `v3.5.0`**
- **Category:** Tech Debt
- **Evidence:** `lib/__tests__/*` (47 tests today, zero coverage on `syncWithLedger`, `clearPenaltyQuest` day-2 bridge, `completeGateWorkout` combo ordering, or debounced storage flush)
- **Impact:** P0 logic bugs ship undetected whenever selectors or store actions evolve.
- **Fix:** Add Vitest specs covering midnight rollover, day-2 Penalty Quest persistence, concurrent `pendingSyncDates`, `omadSeals` non-duplication, and storage debounce flush.
- **Effort:** M | **Sprint:** `v3.3.3`

---

## Proposed Sprint Roadmap

1. **Sprint `v3.3.3` - Mobile Layout, Sync & Data-Integrity Hotfixes (`B-P0-01..07`, `B-P1-03`, `B-P1-05`, `B-P1-11`, `B-P1-12`, `B-P3-07`)**
   - Fix `412px` horizontal overflow so `Status` nav & all 4 pages render cleanly on S25 Ultra, wire Android Back dismissal, fix midnight workout wipe + Penalty Quest day-2 evaporation + OMAD/VIT double-count + `pendingSyncDates` race + IDB flush ordering + modal queue + Apps Script guards, and add Vitest regression tests.
2. **Sprint `v3.4` - Sweaty-Gym UX & Full Theme Cohesion (`B-P1-01,02,04,06,07,08,09,10,13`, `B-P2-01..06`)**
   - Guard destructive `Reset` / `Finish Gate` / deletes, exact rest alarm + swap key unification, `CombatSheet` inline switcher + 44px tap targets, `FuelCard` staples + Badminton/Sport discoverability, complete CSS variable theming across all 4 HUD themes + `white_flame` contrast fix, `/status` 3-tab cleanup, and Day-0 `--` honesty.
3. **Sprint `v3.5` - Amplify the RPG Loop & Cut Dead Weight (`B-P3-01..06`)**
   - Turn Titles, Gold Passes, Shadows, Iron Trials, and Reading into active combat/progression multipliers; delete dead `supabase-schema.sql`, `lib/stats.ts`, Kili remnants, and split monolith catalog files.
