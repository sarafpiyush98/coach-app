"use client";

import { Coins, Lock, Palette, Shield, Sparkles, Ticket } from "lucide-react";
import { useSystemFxStore } from "@/components/ui/system-fx";
import { useToastStore } from "@/components/ui/system-toast";
import {
  SHADOW_GRADING_COSTS,
  SYSTEM_STORE_ITEMS,
  type PlayerIdentitySummary,
} from "@/lib/boss-engine";
import { SHADOW_PASSIVES, VOICE_SENTINELS } from "@/lib/monarch-catalog";
import { useMonarchStore } from "@/lib/monarch-store";
import type { ShadowExtractionItem, ShadowGrade, ShadowId } from "@/lib/store/types";
import { haptic, playQuestComplete, playShadowArise, playSystemPing } from "@/lib/sounds";

const SHADOW_GRADE_LABELS: Record<ShadowGrade, string> = {
  1: "G1 Normal",
  2: "G2 Knight",
  3: "G3 Elite Knight",
  4: "G4 Marshal",
};

interface ArmoryTabProps {
  identity: PlayerIdentitySummary;
  demonCastleFloor: number;
  extractedShadowSet: Set<string>;
  shadowExtraction: { extractedIds: string[]; newlyUnlocked: ShadowExtractionItem[] };
  streakShieldUsed: boolean;
  bellionActive: boolean;
  totalWorkoutsCompleted: number;
  cardioSportSessions: number;
  cumulativeEffectiveSteps: number;
  benchHeavyE1rm: number;
  level: number;
}

export function ArmoryTab({
  identity,
  demonCastleFloor,
  extractedShadowSet,
  shadowExtraction,
  streakShieldUsed,
  bellionActive,
  totalWorkoutsCompleted,
  cardioSportSessions,
  cumulativeEffectiveSteps,
  benchHeavyE1rm,
  level,
}: ArmoryTabProps) {
  const store = useMonarchStore();
  const addToast = useToastStore((s) => s.add);

  const themeItems = SYSTEM_STORE_ITEMS.filter((i) => i.category === "theme");
  const consumableItems = SYSTEM_STORE_ITEMS.filter((i) => i.category === "consumable");
  const unlockedThemes = new Set(identity.unlockedThemeIds);
  const ariseQueue = store.ariseQueue ?? [];

  function handleAriseAll() {
    const hadQueue = (useMonarchStore.getState().ariseQueue?.length ?? 0) > 0;
    const claimed = store.claimShadowExtractions();
    useSystemFxStore.getState().claimAllArise();
    if (claimed.length > 0 || hadQueue) {
      haptic("seal");
      playShadowArise();
      addToast({
        title: "ARISE",
        message:
          claimed.length > 0
            ? `${claimed.map((c) => c.name).join(", ")} joined the Shadow Army.`
            : "Shadow extraction ledger synchronized.",
        variant: "quest",
        duration: 3200,
      });
    }
  }

  function handleBuyOrEquipTheme(itemId: string, themeId: string | undefined, costGold: number) {
    if (!themeId) return;
    if (unlockedThemes.has(themeId as typeof identity.activeThemeId)) {
      const res = store.setSystemTheme(themeId as typeof identity.activeThemeId);
      if (res.ok) {
        haptic("set");
        playSystemPing();
      }
      return;
    }
    const res = store.purchaseStoreItem(itemId);
    if (res.ok) {
      store.setSystemTheme(themeId as typeof identity.activeThemeId);
      haptic("quest");
      playQuestComplete();
      addToast({
        title: "THEME UNLOCKED",
        message: `Spent ${costGold} G`,
        variant: "success",
        duration: 2400,
      });
    } else {
      haptic("fail");
      addToast({
        title: "INSUFFICIENT GOLD",
        message: res.reason ?? "Need more Gold from Daily Quests and Boss damage.",
        variant: "warning",
        duration: 2400,
      });
    }
  }

  function handleBuyConsumable(itemId: string, name: string, costGold: number) {
    const res = store.purchaseStoreItem(itemId);
    if (res.ok) {
      haptic("set");
      playSystemPing();
      addToast({
        title: `${name.toUpperCase()} ACQUIRED`,
        message: `${res.goldBalance.toLocaleString()} G remaining`,
        variant: "success",
        duration: 2200,
      });
    } else {
      haptic("fail");
      addToast({
        title: "PURCHASE BLOCKED",
        message: res.reason ?? `Requires ${costGold} G`,
        variant: "warning",
        duration: 2400,
      });
    }
  }

  function handlePromoteShadow(shadowId: ShadowId, shadowName: string) {
    const res = store.upgradeShadowGrade(shadowId);
    if (res.ok) {
      haptic("levelup");
      playQuestComplete();
      addToast({
        title: `${shadowName.toUpperCase()} PROMOTED`,
        message: `${SHADOW_GRADE_LABELS[res.grade]} (-${res.costGold} G)`,
        variant: "quest",
        duration: 2600,
      });
    } else {
      haptic("fail");
      addToast({
        title: "PROMOTION BLOCKED",
        message: res.reason ?? "Cannot promote shadow grade right now.",
        variant: "warning",
        duration: 2400,
      });
    }
  }

  const redGateChallenge = store.activeRedGateKeyChallenge;
  const redGateKeysOwned = store.consumableRedGateKeyCount ?? 0;

  return (
    <div className="space-y-3 min-w-0">
      {/* Single Authoritative Armory Treasury Header */}
      <section className="rounded-2xl sys-panel p-3.5 flex items-center justify-between gap-2 min-w-0">
        <div className="min-w-0">
          <div className="sys-eyebrow text-[10px] text-[var(--text-muted)]">
            ARMORY TREASURY
          </div>
          <div className="flex items-center gap-2 mt-0.5 flex-wrap">
            <span className="font-mono tabular-nums text-base font-extrabold text-[#fbbf24] flex items-center gap-1">
              <Coins size={15} />
              <span>{identity.goldBalance.toLocaleString()} G</span>
            </span>
            {identity.goldDebt > 0 && (
              <span className="font-mono tabular-nums text-[10px] px-2 py-0.5 rounded bg-[#ef4444]/15 border border-[#ef4444]/40 text-[var(--danger-text,#fca5a5)]">
                Debt -{identity.goldDebt} G
              </span>
            )}
          </div>
        </div>
        <div className="text-right font-mono tabular-nums text-[11px] text-[var(--text-secondary)] shrink-0">
          <div>Shadows {extractedShadowSet.size}/6</div>
          <div className="text-[10px] text-[var(--text-muted)]">
            Floor {demonCastleFloor}
          </div>
        </div>
      </section>

      {/* HUD Themes (2x2 Grid) */}
      <section className="rounded-2xl sys-panel p-3.5 space-y-2.5 min-w-0">
        <div className="flex items-center gap-1.5">
          <Palette size={14} style={{ color: "var(--sys-accent-text, var(--sys-accent))" }} />
          <h2 className="font-[family-name:var(--font-rajdhani)] text-xs font-bold uppercase tracking-[0.15em] text-[var(--text-secondary)]">
            SYSTEM HUD THEMES
          </h2>
        </div>

        <div className="grid grid-cols-2 gap-2">
          {themeItems.map((item) => {
            const isOwned = item.themeId ? unlockedThemes.has(item.themeId) : false;
            const isActive = item.themeId === identity.activeThemeId;
            return (
              <div
                key={item.id}
                className={`p-2.5 rounded-xl border flex flex-col justify-between gap-2 min-w-0 ${
                  isActive
                    ? "bg-[var(--surface-2)] border-[var(--border-accent)]"
                    : "bg-[var(--surface-0)] border-[var(--border-subtle)]"
                }`}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: item.accentHex }}
                    />
                    <span className="font-[family-name:var(--font-rajdhani)] text-xs font-bold uppercase text-[var(--text-primary)] truncate">
                      {item.name}
                    </span>
                  </div>
                  <p className="text-[10px] text-[var(--text-muted)] mt-1 leading-snug">
                    {item.description}
                  </p>
                </div>

                <button
                  type="button"
                  disabled={isActive}
                  onClick={() => handleBuyOrEquipTheme(item.id, item.themeId, item.costGold)}
                  className={`w-full min-h-[44px] px-2.5 rounded-xl border text-[11px] font-mono font-bold ${
                    isActive
                      ? "bg-[#22c55e]/15 border-[#22c55e]/45 text-[#4ade80]"
                      : isOwned
                        ? "bg-[var(--surface-2)] border-[var(--border-accent)] text-[var(--text-primary)]"
                        : "bg-[var(--surface-1)] border-[var(--border-subtle)] text-[#fbbf24]"
                  }`}
                >
                  {isActive ? "ACTIVE" : isOwned ? "EQUIP" : `${item.costGold} G`}
                </button>
              </div>
            );
          })}
        </div>
      </section>

      {/* Sovereign Consumables (3 verified combat items only; zero Tank / zero P2W passes) */}
      <section className="rounded-2xl sys-panel p-3.5 space-y-2.5 min-w-0">
        <div className="flex items-center gap-1.5">
          <Ticket size={14} className="text-[#fbbf24]" />
          <h2 className="font-[family-name:var(--font-rajdhani)] text-xs font-bold uppercase tracking-[0.15em] text-[var(--text-secondary)]">
            SOVEREIGN CONSUMABLES
          </h2>
        </div>

        <div className="space-y-2">
          {consumableItems.map((item) => {
            const ownedCount =
              item.consumableId === "whetstone"
                ? store.consumableWhetstoneCount ?? 0
                : item.consumableId === "shadow_banner"
                  ? store.consumableShadowBannerCount ?? 0
                  : store.consumableRedGateKeyCount ?? 0;

            return (
              <div
                key={item.id}
                className="p-2.5 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] flex items-center justify-between gap-2 min-w-0"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="font-[family-name:var(--font-rajdhani)] text-xs font-bold uppercase text-[var(--text-primary)]">
                      {item.name}
                    </span>
                    <span className="font-mono tabular-nums text-[10px] px-1.5 py-0.5 rounded bg-[var(--surface-2)] text-[var(--sys-accent-text,var(--sys-accent))]">
                      x{ownedCount}
                    </span>
                  </div>
                  <p className="text-[10px] text-[var(--text-muted)] mt-0.5 leading-snug">
                    {item.description}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleBuyConsumable(item.id, item.name, item.costGold)}
                  className="min-h-[44px] min-w-[78px] px-3 rounded-xl border border-[#f59e0b]/40 bg-[#f59e0b]/12 text-[#fbbf24] text-[11px] font-mono font-bold shrink-0"
                >
                  {item.costGold} G
                </button>
              </div>
            );
          })}
        </div>

        {(redGateKeysOwned > 0 || (redGateChallenge && !redGateChallenge.expired && !redGateChallenge.cleared)) && (
          <div className="p-2.5 rounded-xl border border-[#ef4444]/40 bg-[#ef4444]/10 flex items-center justify-between gap-2 min-w-0">
            <div className="min-w-0">
              <div className="font-[family-name:var(--font-rajdhani)] text-xs font-bold uppercase text-[var(--danger-text,#fca5a5)]">
                RED GATE 7D CHALLENGE
              </div>
              <p className="text-[10px] font-mono text-[var(--text-secondary)] truncate">
                {redGateChallenge && !redGateChallenge.expired && !redGateChallenge.cleared
                  ? `Active (${redGateChallenge.completedWorkouts}/${redGateChallenge.setsRequired} workouts · ${redGateChallenge.targetWeekKey})`
                  : `Key ready (x${redGateKeysOwned}) - Arm 72h+ bonus gate`}
              </p>
            </div>
            {(!redGateChallenge || redGateChallenge.expired || redGateChallenge.cleared) && redGateKeysOwned > 0 && (
              <button
                type="button"
                onClick={() => {
                  const res = store.startRedGateKeyChallenge();
                  if (res.ok) {
                    haptic("boss_shatter");
                    playQuestComplete();
                    addToast({
                      title: "RED GATE OPENED",
                      message: "Optional Hardcore Gate challenge armed.",
                      variant: "quest",
                      duration: 2800,
                    });
                  } else {
                    addToast({
                      title: "CANNOT ARM GATE",
                      message: res.reason ?? "Check Red Gate Key inventory.",
                      variant: "warning",
                      duration: 2400,
                    });
                  }
                }}
                className="min-h-[44px] px-3 rounded-xl border border-[#ef4444]/55 bg-[#ef4444]/20 text-[var(--danger-text,#fca5a5)] text-[11px] font-mono font-bold shrink-0"
              >
                Arm Key
              </button>
            )}
          </div>
        )}
      </section>

      {/* Shadow Extraction (ARISE) & 6 Shadows x 4 ShadowGrade */}
      <section className="rounded-2xl sys-panel p-3.5 space-y-2.5 min-w-0">
        <div className="flex items-center justify-between gap-2 min-w-0">
          <h2 className="font-[family-name:var(--font-rajdhani)] text-xs font-bold uppercase tracking-[0.15em] text-[var(--omad-accent,#c4b5fd)] flex items-center gap-1.5">
            <Shield size={14} />
            <span>SHADOW ARMY ({extractedShadowSet.size}/6)</span>
          </h2>
          {(ariseQueue.length > 0 || shadowExtraction.newlyUnlocked.length > 0) && (
            <button
              type="button"
              onClick={handleAriseAll}
              className="min-h-[44px] px-3 rounded-xl border border-[var(--omad-accent,var(--purple))]/55 bg-[var(--surface-2)] text-[var(--omad-accent,var(--purple))] text-xs font-mono font-extrabold inline-flex items-center gap-1.5 shrink-0"
            >
              <Sparkles size={13} />
              <span>
                ARISE (+{Math.max(ariseQueue.length, shadowExtraction.newlyUnlocked.length)})
              </span>
            </button>
          )}
        </div>

        <div className="space-y-2">
          {SHADOW_PASSIVES.map((sh) => {
            const shadowId = sh.id as ShadowId;
            const isExtracted = extractedShadowSet.has(shadowId);
            const currentGrade = (store.shadowGrades?.[shadowId] ?? 1) as ShadowGrade;
            const nextGrade = currentGrade < 4 ? ((currentGrade + 1) as ShadowGrade) : null;
            const promoteCost = nextGrade ? SHADOW_GRADING_COSTS[nextGrade] : 0;

            const runtimeNote =
              sh.id === "igris"
                ? streakShieldUsed
                  ? "GUARD USED THIS WK"
                  : "GUARD READY"
                : sh.id === "bellion" && bellionActive
                  ? "OVERDRIVE ACTIVE"
                  : null;

            const milestoneHint =
              sh.id === "iron"
                ? `${totalWorkoutsCompleted}/10 workouts or ${store.weightEma}/110 kg EMA`
                : sh.id === "greed"
                  ? `${store.lateNightsSaved ?? 0}/7 OMAD seals`
                  : sh.id === "kaisel"
                    ? `${cardioSportSessions}/8 cardio or ${Math.round(cumulativeEffectiveSteps / 1000)}k/80k steps`
                    : sh.id === "vulcan"
                      ? `${benchHeavyE1rm}/80 kg Bench e1RM`
                      : sh.id === "bellion"
                        ? `Lv.${level}/40 or ${store.weightEma}/<100 kg EMA`
                        : "Base Shadow";

            return (
              <div
                key={sh.id}
                className={`p-3 rounded-xl border text-xs min-w-0 ${
                  isExtracted
                    ? "bg-[var(--surface-2)] border-[#22c55e]/40"
                    : "bg-[var(--surface-0)] border-[var(--border-subtle)] opacity-80"
                }`}
              >
                <div className="flex items-start justify-between gap-2 min-w-0">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="font-[family-name:var(--font-rajdhani)] font-bold uppercase text-sm text-[var(--omad-accent,#c4b5fd)]">
                        {sh.name}
                      </span>
                      <span className="text-[10px] font-mono text-[var(--text-muted)]">
                        {sh.role}
                      </span>
                    </div>
                    <p className="text-[11px] text-[var(--text-secondary)] mt-1 leading-snug">
                      {sh.trigger}
                    </p>
                    {isExtracted ? (
                      runtimeNote && (
                        <p className="font-mono text-[10px] text-[var(--sys-accent-text,var(--sys-accent))] mt-1">
                          {runtimeNote}
                        </p>
                      )
                    ) : (
                      <p className="font-mono tabular-nums text-[10px] text-[#fbbf24] mt-1 flex items-center gap-1">
                        <Lock size={10} className="shrink-0" />
                        <span>{milestoneHint}</span>
                      </p>
                    )}
                  </div>

                  <div className="flex flex-col items-end gap-1.5 shrink-0">
                    <span
                      className={`font-mono tabular-nums text-[10px] px-2 py-0.5 rounded border ${
                        isExtracted
                          ? "bg-[#22c55e]/15 border-[#22c55e]/45 text-[#4ade80]"
                          : "bg-[var(--surface-2)] border-[var(--border-subtle)] text-[var(--text-muted)]"
                      }`}
                    >
                      {isExtracted ? SHADOW_GRADE_LABELS[currentGrade] : "LOCKED"}
                    </span>
                    {isExtracted && nextGrade && (
                      <button
                        type="button"
                        onClick={() => handlePromoteShadow(shadowId, sh.name)}
                        className="min-h-[44px] px-2.5 rounded-xl border border-[#8b5cf6]/50 bg-[#8b5cf6]/20 text-[var(--omad-accent,#e9d5ff)] text-[10px] font-mono font-bold shrink-0"
                      >
                        PROMOTE ({promoteCost} G)
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Voice Sentinels (2 read-only tactical advisors) */}
      <section className="rounded-2xl sys-panel p-3.5 space-y-2 min-w-0">
        <div className="sys-eyebrow text-[10px] text-[var(--text-muted)]">
          VOICE SENTINELS (AUTO-TRIGGERED)
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {VOICE_SENTINELS.map((sen) => {
            const active =
              (sen.id === "beru" && store.lowMana) ||
              (sen.id === "tusk" && store.debloatMode);
            return (
              <div
                key={sen.id}
                className={`p-2.5 rounded-xl border text-xs ${
                  active
                    ? "bg-[var(--surface-2)] border-[var(--border-accent)]"
                    : "bg-[var(--surface-0)] border-[var(--border-subtle)]"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-[family-name:var(--font-rajdhani)] font-bold uppercase text-sm text-[var(--text-primary)]">
                    {sen.name} - {sen.role}
                  </span>
                  <span
                    className={`font-mono text-[10px] font-bold ${
                      active ? "text-[#fbbf24]" : "text-[var(--text-muted)]"
                    }`}
                  >
                    {active ? "ACTIVE" : "STANDBY"}
                  </span>
                </div>
                <p className="text-[10px] text-[var(--text-muted)] mt-1 leading-snug">
                  {sen.trigger}
                </p>
              </div>
            );
          })}
        </div>

        {(store.storePurchases?.length ?? 0) > 0 && (
          <details className="rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] p-2.5 mt-2">
            <summary className="min-h-[44px] flex items-center cursor-pointer font-mono text-[11px] font-bold text-[var(--text-secondary)]">
              Purchase Ledger ({store.storePurchases?.length ?? 0})
            </summary>
            <div className="space-y-1 pt-2 border-t border-[var(--border-subtle)] text-[10px] font-mono text-[var(--text-muted)]">
              {(store.storePurchases ?? [])
                .slice(-10)
                .reverse()
                .map((p) => (
                  <div key={`${p.purchasedAtIso}-${p.itemId}`} className="flex justify-between gap-2">
                    <span className="truncate text-[var(--text-secondary)]">{p.itemId}</span>
                    <span className="shrink-0">-{p.costGold} G</span>
                  </div>
                ))}
            </div>
          </details>
        )}
      </section>
    </div>
  );
}
