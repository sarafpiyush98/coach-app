# Monarch Adversarial Audit Protocol (`ADVERSARIAL_AUDIT_PROTOCOL.md`)

Reusable red-team auditing specification for `coach-app`. Designed to be run after every minor or major milestone (or via 3 parallel read-only instances of `monarch-adversarial-auditor`) to surface breakages, logic/math bugs, unintuitive UX friction, theme/layout regressions, and underutilized dead weight before shipping.

---

## 1. Non-Negotiable Red-Team Rules

1. **Zero sycophancy:** Do not praise what already works or write filler encouragement. Assume every flow has a flaw until proven otherwise.
2. **Evidence mandatory:** Every finding MUST cite exact `file:line` paths, exact function/component/CSS symbol names, and a concrete failure scenario or repro path. Reject any unverified claim.
3. **Sweaty 9:30 PM Gym Test (Physical Context):** Judge every interaction against a tired user holding a Samsung S25 Ultra (`412x915` CSS viewport) between sets at 9:30 PM with one thumb.
4. **Live Viewport Gate:** Whenever `out/` is built, capture headless Chrome screenshots (`412x915`) across `/`, `/log`, `/raids`, `/status` and inspect actual rendered pixels + `scrollWidth <= innerWidth`.
5. **Typography Guardrail:** Strictly ZERO Unicode em-dashes (`U+2014`) and ZERO Unicode arrows (`U+2192`, `U+2190`) anywhere in findings or code. Always use ` - ` and ASCII `->`.

---

## 2. The 6 Adversarial Audit Lenses

Invoke 3 parallel read-only subagents (never editing source files during an audit):

- **Lens A (Logic, Math, Sync & Android Native):**
  - Stress-test `lib/monarch-store.ts`, `lib/store/selectors.ts`, `lib/boss-engine.ts`, `lib/analytics-engine.ts`, `lib/weight-engine.ts`, `../scripts/MONARCH_APPS_SCRIPT.gs`, `scripts/build-ota-bundle.mjs`, and `android/app/src/main/java/com/piyush/monarch/*`.
  - Hunt: XP/Gold/Boss HP double-counting or deletion leaks, midnight IST rollover bugs, IndexedDB/`localStorage` race conditions, Apps Script push/pull overwrite bugs, OTA `versionCode`/cache/rollback failures, and Android `AlarmManager` / packaging traps.
- **Lens B (UX Friction, Modals & Daily Loop):**
  - Stress-test `app/page.tsx`, `components/deck/*`, `components/combat-sheet.tsx`, `components/combat/CombatClockHeader.tsx`, `components/fuel-sheet.tsx`, `components/meal-plan-sheet.tsx`, `components/reading-sheet.tsx`, `components/daily-quest-modal.tsx`, `components/weekly-debrief-modal.tsx`, and `components/ui/system-fx.tsx`.
  - Hunt: modal stacking/z-index collisions, Android Back gesture exits, accidental wipe/submit buttons without confirm, confusing toggles (`Dinner Out` vs `OMAD Sealed`), buried logging flows (`Badminton`), and excessive tap counts.
- **Lens C (Design Craft, Themes & Underutilized Systems):**
  - Inspect rendered `412x915` screenshots plus `app/globals.css`, `app/layout.tsx`, `components/BottomNav.tsx`, `app/raids/page.tsx`, `app/status/page.tsx`, `app/log/page.tsx`, and `lib/monarch-catalog.ts`.
  - Hunt: `412px` horizontal overflow/clipping, hardcoded `#3b6cf6`/`#60a5fa` styles that ignore equipped HUD themes (`blood_igris`, `shadow_violet`, `white_flame`), contrast failures, sub-44px tap targets, misleading `0%` empty states, underutilized mechanics (flag **Amplify** vs **Cut**), and dead code.

---

## 3. Severity Rubric & Output Schema

| Severity | Meaning | Examples |
| :--- | :--- | :--- |
| **P0 Breakage** | App crash, broken APK/boot, data loss, silent session wipe, off-screen clipped nav/UI, or simultaneous modal lockups | APK `_next/` stripping, `412px` overflow pushing `Status` off-screen, midnight workout wipe, IDB overwrite, Android Back closing app |
| **P1 High Friction or Logic Fault** | Broken promise in math/sync, accidental irrecoverable deletion, multi-tap gym friction, or silently failing lockscreen timer | OMAD double-count VIT, un-undoable workout finish/reset, swap `progKey` mismatch, inexact rest alarm |
| **P2 Design or Theme Fail** | Theme tokens bypassed, unreadable contrast, cramped `<44px` controls, misleading empty states, card bloat | Hardcoded blue across `blood_igris` / `white_flame`, white-on-silver CTA, 9 stacked deck banners, `0%` on Day 0 |
| **P3 Underutilized or Tech Debt** | Features disconnected from core RPG loop (**Amplify** vs **Cut**) or high-risk monolith duplication | Cosmetic Titles/Passes/Shadows, dead `supabase-schema.sql`, `lib/stats.ts`, 5.3k/3.3k monoliths |

Every item in `BACKLOG.md` must follow:
`ID` | `Severity` | `Category` | `Title` | `Evidence (file:line)` | `User Impact / Repro` | `Fix Verdict (Fix / Amplify / Cut)` | `Effort (S / M / L)` | `Target Sprint`.

---

## 4. Spot-Check Gate (Mandatory Before Committing Backlog)

Before adding any P0 or P1 finding to `BACKLOG.md`, the orchestrator must independently read the cited `file:line` range (or inspect captured screenshots / APK contents) to verify the bug exists in `HEAD`. False positives are rejected immediately.
