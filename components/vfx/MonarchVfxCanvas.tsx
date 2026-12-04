"use client";

import { useEffect, useRef } from "react";
import { subscribeVfx } from "@/lib/vfx-bus";
import { VFX_MAX_PARTICLES, type VfxEvent, type VfxTone } from "./vfx-types";

const KIND_EMBER = 0;
const KIND_SPARK = 1;
const KIND_SHARD = 2;
const KIND_SHOCK_RING = 3;
const KIND_SLASH_ARC = 4;
const KIND_ASH_WISP = 5;
const KIND_REDUCED_HALO = 6;

const ATLAS_CELL = 32;
const ATLAS_SLOTS = 7;

interface PaletteRgb {
  slots: Array<[number, number, number]>;
}

function parseColorToRgb(raw: string, fallback: [number, number, number]): [number, number, number] {
  const s = raw.trim();
  if (!s) return fallback;
  if (s.startsWith("#")) {
    const hex = s.slice(1);
    if (hex.length === 3) {
      return [
        Number.parseInt(hex[0] + hex[0], 16) || fallback[0],
        Number.parseInt(hex[1] + hex[1], 16) || fallback[1],
        Number.parseInt(hex[2] + hex[2], 16) || fallback[2],
      ];
    }
    if (hex.length >= 6) {
      return [
        Number.parseInt(hex.slice(0, 2), 16) || fallback[0],
        Number.parseInt(hex.slice(2, 4), 16) || fallback[1],
        Number.parseInt(hex.slice(4, 6), 16) || fallback[2],
      ];
    }
  }
  const m = s.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
  if (m) {
    return [Number(m[1]), Number(m[2]), Number(m[3])];
  }
  return fallback;
}

function readThemePalette(): PaletteRgb {
  if (typeof document === "undefined") {
    return {
      slots: [
        [243, 246, 252],
        [0, 212, 255],
        [43, 127, 255],
        [29, 78, 216],
        [251, 191, 36],
        [74, 222, 128],
        [168, 85, 247],
      ],
    };
  }
  const styles = getComputedStyle(document.documentElement);
  const core = parseColorToRgb(styles.getPropertyValue("--text-primary"), [243, 246, 252]);
  const accent1 = parseColorToRgb(styles.getPropertyValue("--sys-accent"), [0, 212, 255]);
  const accent2 = parseColorToRgb(styles.getPropertyValue("--sys-accent-2"), [43, 127, 255]);
  const accentDim = parseColorToRgb(styles.getPropertyValue("--accent-dim"), [29, 78, 216]);
  const gold = parseColorToRgb(styles.getPropertyValue("--warning"), [251, 191, 36]);
  const emerald = [74, 222, 128] as [number, number, number];
  const shadowViolet = parseColorToRgb(styles.getPropertyValue("--purple"), [168, 85, 247]);
  return {
    slots: [core, accent1, accent2, accentDim, gold, emerald, shadowViolet],
  };
}

function paintAtlas(atlas: HTMLCanvasElement, palette: PaletteRgb): void {
  const actx = atlas.getContext("2d");
  if (!actx) return;
  actx.clearRect(0, 0, atlas.width, atlas.height);
  for (let i = 0; i < ATLAS_SLOTS; i++) {
    const [r, g, b] = palette.slots[i] ?? palette.slots[1];
    const cx = i * ATLAS_CELL + ATLAS_CELL * 0.5;
    const cy = ATLAS_CELL * 0.5;
    const grad = actx.createRadialGradient(cx, cy, 0, cx, cy, ATLAS_CELL * 0.5);
    grad.addColorStop(0, `rgba(${r}, ${g}, ${b}, 1)`);
    grad.addColorStop(0.32, `rgba(${r}, ${g}, ${b}, 0.72)`);
    grad.addColorStop(0.7, `rgba(${r}, ${g}, ${b}, 0.2)`);
    grad.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);
    actx.fillStyle = grad;
    actx.fillRect(i * ATLAS_CELL, 0, ATLAS_CELL, ATLAS_CELL);
  }
}

function toneToSlot(tone: VfxTone | undefined): number {
  switch (tone) {
    case "gold":
    case "amber":
      return 4;
    case "emerald":
      return 5;
    case "violet":
      return 6;
    case "crimson":
      return 2;
    default:
      return 1;
  }
}

function clampCoord(val: number | undefined, fallback: number, max: number): number {
  if (typeof val !== "number" || !Number.isFinite(val)) return fallback;
  return Math.max(12, Math.min(max - 12, val));
}

export function MonarchVfxCanvas() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || typeof window === "undefined") return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    // Pre-allocated zero-GC Struct-of-Arrays pool (MAX_PARTICLES = 64)
    const cap = VFX_MAX_PARTICLES;
    const px = new Float32Array(cap);
    const py = new Float32Array(cap);
    const pvx = new Float32Array(cap);
    const pvy = new Float32Array(cap);
    const pax = new Float32Array(cap);
    const pay = new Float32Array(cap);
    const psize = new Float32Array(cap);
    const plife = new Float32Array(cap);
    const pmaxLife = new Float32Array(cap);
    const prot = new Float32Array(cap);
    const pvrot = new Float32Array(cap);
    const pparam = new Float32Array(cap);
    const pkind = new Uint8Array(cap);
    const pslot = new Uint8Array(cap);
    const pactive = new Uint8Array(cap);

    let cursor = 0;
    let activeCount = 0;
    let rafId: number | null = null;
    let lastTs = 0;
    let dpr = 1;
    let vw = window.innerWidth || 412;
    let vh = window.innerHeight || 915;

    let palette = readThemePalette();
    const atlas = document.createElement("canvas");
    atlas.width = ATLAS_CELL * ATLAS_SLOTS;
    atlas.height = ATLAS_CELL;
    paintAtlas(atlas, palette);

    const motionMq = window.matchMedia("(prefers-reduced-motion: reduce)");
    let reducedMotion = motionMq.matches;

    const resizeCanvas = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 2.0);
      vw = Math.max(320, window.innerWidth || 412);
      vh = Math.max(480, window.innerHeight || 915);
      canvas.width = Math.round(vw * dpr);
      canvas.height = Math.round(vh * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resizeCanvas();

    const allocSlot = (): number => {
      for (let probe = 0; probe < cap; probe++) {
        const idx = (cursor + probe) % cap;
        if (pactive[idx] === 0) {
          cursor = (idx + 1) % cap;
          pactive[idx] = 1;
          activeCount += 1;
          return idx;
        }
      }
      const idx = cursor;
      cursor = (cursor + 1) % cap;
      return idx;
    };

    const spawnParticle = (
      kind: number,
      slot: number,
      x: number,
      y: number,
      vx: number,
      vy: number,
      ax: number,
      ay: number,
      size: number,
      maxLife: number,
      rot = 0,
      vrot = 0,
      param = 0
    ) => {
      const i = allocSlot();
      pkind[i] = kind;
      pslot[i] = slot;
      px[i] = x;
      py[i] = y;
      pvx[i] = vx;
      pvy[i] = vy;
      pax[i] = ax;
      pay[i] = ay;
      psize[i] = size;
      plife[i] = 0;
      pmaxLife[i] = maxLife;
      prot[i] = rot;
      pvrot[i] = vrot;
      pparam[i] = param;
    };

    const stopLoopAndClear = () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
      for (let i = 0; i < cap; i++) {
        pactive[i] = 0;
      }
      activeCount = 0;
      lastTs = 0;
      ctx.clearRect(0, 0, vw, vh);
    };

    const tick = (ts: number) => {
      if (document.hidden || activeCount === 0) {
        stopLoopAndClear();
        return;
      }
      if (lastTs === 0) lastTs = ts;
      const dt = Math.min(0.05, Math.max(0.001, (ts - lastTs) / 1000));
      lastTs = ts;

      ctx.clearRect(0, 0, vw, vh);

      for (let i = 0; i < cap; i++) {
        if (pactive[i] === 0) continue;

        plife[i] += dt;
        const progress = plife[i] / pmaxLife[i];
        if (progress >= 1) {
          pactive[i] = 0;
          activeCount = Math.max(0, activeCount - 1);
          continue;
        }

        const kind = pkind[i];
        const slot = pslot[i];
        const rgb = palette.slots[slot] ?? palette.slots[1];
        const alpha = 1 - progress;

        if (kind === KIND_REDUCED_HALO) {
          const r = psize[i];
          const haloAlpha = 0.55 * alpha;
          ctx.save();
          ctx.globalCompositeOperation = "source-over";
          ctx.strokeStyle = `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${haloAlpha.toFixed(3)})`;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(px[i], py[i], r, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
          continue;
        }

        // Kinematics update
        pvx[i] += pax[i] * dt;
        pvy[i] += pay[i] * dt;
        if (kind === KIND_SPARK) {
          const drag = Math.pow(0.92, dt * 60 * 0.16);
          pvx[i] *= drag;
          pvy[i] *= drag;
        } else if (kind === KIND_ASH_WISP) {
          pvx[i] = Math.sin(plife[i] * 4.2 + pparam[i]) * 26;
        }
        px[i] += pvx[i] * dt;
        py[i] += pvy[i] * dt;
        prot[i] += pvrot[i] * dt;

        if (kind === KIND_EMBER || kind === KIND_ASH_WISP) {
          const r =
            kind === KIND_ASH_WISP
              ? psize[i] * (0.7 + progress * 0.9)
              : psize[i] * (0.65 + (1 - progress) * 0.45);
          ctx.save();
          ctx.globalCompositeOperation = kind === KIND_EMBER ? "lighter" : "source-over";
          ctx.globalAlpha = kind === KIND_ASH_WISP ? Math.sin(progress * Math.PI) * 0.52 : alpha * 0.85;
          ctx.drawImage(
            atlas,
            slot * ATLAS_CELL,
            0,
            ATLAS_CELL,
            ATLAS_CELL,
            px[i] - r,
            py[i] - r,
            r * 2,
            r * 2
          );
          ctx.restore();
        } else if (kind === KIND_SPARK) {
          const tailX = px[i] - pvx[i] * 0.026;
          const tailY = py[i] - pvy[i] * 0.026;
          ctx.save();
          ctx.globalCompositeOperation = "lighter";
          ctx.strokeStyle = `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${(alpha * 0.95).toFixed(3)})`;
          ctx.lineWidth = Math.max(0.8, psize[i] * alpha);
          ctx.lineCap = "round";
          ctx.beginPath();
          ctx.moveTo(px[i], py[i]);
          ctx.lineTo(tailX, tailY);
          ctx.stroke();
          ctx.restore();
        } else if (kind === KIND_SHARD) {
          const s = psize[i];
          const c = Math.cos(prot[i]);
          const sn = Math.sin(prot[i]);
          const x1 = px[i] + (-s * c - -s * 0.65 * sn);
          const y1 = py[i] + (-s * sn + -s * 0.65 * c);
          const x2 = px[i] + (s * 1.15 * c - -s * 0.2 * sn);
          const y2 = py[i] + (s * 1.15 * sn + -s * 0.2 * c);
          const x3 = px[i] + (s * 0.2 * c - s * sn);
          const y3 = py[i] + (s * 0.2 * sn + s * c);

          ctx.save();
          ctx.globalCompositeOperation = "source-over";
          ctx.fillStyle = `rgba(226, 232, 240, ${(alpha * 0.85).toFixed(3)})`;
          ctx.strokeStyle = `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${(alpha * 0.95).toFixed(3)})`;
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.moveTo(x1, y1);
          ctx.lineTo(x2, y2);
          ctx.lineTo(x3, y3);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        } else if (kind === KIND_SHOCK_RING) {
          const startR = psize[i];
          const endR = pparam[i] || startR + 36;
          const easeOut = 1 - Math.pow(1 - progress, 2);
          const r = startR + (endR - startR) * easeOut;
          ctx.save();
          ctx.globalCompositeOperation = "lighter";
          ctx.strokeStyle = `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${(alpha * 0.72).toFixed(3)})`;
          ctx.lineWidth = Math.max(1, 2.5 * alpha);
          ctx.beginPath();
          ctx.arc(px[i], py[i], r, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        } else if (kind === KIND_SLASH_ARC) {
          const halfLen = psize[i] * 0.5;
          const angle = prot[i];
          const ca = Math.cos(angle);
          const sa = Math.sin(angle);
          const sx = px[i] - halfLen * ca;
          const sy = py[i] - halfLen * sa;
          const ex = px[i] + halfLen * ca;
          const ey = py[i] + halfLen * sa;
          const curve = pparam[i] || 22;
          const mx = px[i] - sa * curve;
          const my = py[i] + ca * curve;
          const taper = Math.sin(progress * Math.PI);

          ctx.save();
          ctx.globalCompositeOperation = "lighter";
          ctx.lineCap = "round";
          // Wide outer bloom
          ctx.strokeStyle = `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${(taper * 0.42).toFixed(3)})`;
          ctx.lineWidth = Math.max(1.5, 7 * taper);
          ctx.beginPath();
          ctx.moveTo(sx, sy);
          ctx.quadraticCurveTo(mx, my, ex, ey);
          ctx.stroke();
          // Sharp core
          const core = palette.slots[0];
          ctx.strokeStyle = `rgba(${core[0]}, ${core[1]}, ${core[2]}, ${(taper * 0.92).toFixed(3)})`;
          ctx.lineWidth = Math.max(0.8, 2.2 * taper);
          ctx.beginPath();
          ctx.moveTo(sx, sy);
          ctx.quadraticCurveTo(mx, my, ex, ey);
          ctx.stroke();
          ctx.restore();
        }
      }

      if (activeCount > 0) {
        rafId = window.requestAnimationFrame(tick);
      } else {
        stopLoopAndClear();
      }
    };

    const ensureRunning = () => {
      if (document.hidden || activeCount === 0) return;
      if (rafId === null) {
        lastTs = 0;
        rafId = window.requestAnimationFrame(tick);
      }
    };

    const spawnFromEvent = (ev: VfxEvent) => {
      if (document.hidden) return;
      canvas.dataset.vfxLast = ev.kind;

      const cx = clampCoord(ev.originX, vw * 0.5, vw);
      const cy = clampCoord(ev.originY, vh * 0.42, vh);
      const baseSlot = toneToSlot(ev.tone);

      if (reducedMotion) {
        spawnParticle(KIND_REDUCED_HALO, baseSlot, cx, cy, 0, 0, 0, 0, 34, 0.2);
        ensureRunning();
        return;
      }

      const scale = ev.intensity ?? 1;
      switch (ev.kind) {
        case "set_lock_spark": {
          const count = Math.min(18, Math.round(11 * scale));
          for (let i = 0; i < count; i++) {
            const theta = Math.random() * Math.PI * 2;
            const speed = 140 + Math.random() * 180;
            const slot = ev.tone === "gold" && i % 2 === 0 ? 4 : baseSlot;
            spawnParticle(
              KIND_SPARK,
              slot,
              cx,
              cy,
              Math.cos(theta) * speed,
              Math.sin(theta) * speed,
              0,
              440,
              2.2,
              0.26 + Math.random() * 0.16
            );
          }
          spawnParticle(KIND_SHOCK_RING, baseSlot, cx, cy, 0, 0, 0, 0, 6, 0.22, 0, 0, 38);
          break;
        }
        case "slash_burst": {
          const arcLen = Math.round(128 * Math.min(1.35, scale));
          spawnParticle(KIND_SLASH_ARC, baseSlot, cx, cy, 0, 0, 0, 0, arcLen, 0.3, 0.66, 0, 20);
          spawnParticle(KIND_SLASH_ARC, 0, cx, cy, 0, 0, 0, 0, arcLen * 0.9, 0.28, -0.73, 0, -18);
          const count = 20;
          for (let i = 0; i < count; i++) {
            const theta = (Math.random() - 0.5) * 1.2 + (i % 2 === 0 ? 0.66 : -2.48);
            const speed = 220 + Math.random() * 320;
            spawnParticle(
              KIND_SPARK,
              i % 3 === 0 ? 0 : baseSlot,
              cx,
              cy,
              Math.cos(theta) * speed,
              Math.sin(theta) * speed,
              0,
              320,
              2.4,
              0.28 + Math.random() * 0.18
            );
          }
          spawnParticle(KIND_SHOCK_RING, baseSlot, cx, cy, 0, 0, 0, 0, 12, 0.28, 0, 0, 74);
          break;
        }
        case "armor_break": {
          const shardCount = 16;
          for (let i = 0; i < shardCount; i++) {
            const theta = (Math.PI * 2 * i) / shardCount + (Math.random() - 0.5) * 0.25;
            const speed = 150 + Math.random() * 190;
            spawnParticle(
              KIND_SHARD,
              5,
              cx + Math.cos(theta) * 18,
              cy + Math.sin(theta) * 18,
              Math.cos(theta) * speed,
              Math.sin(theta) * speed - 85,
              0,
              560,
              6 + Math.random() * 3.5,
              0.46 + Math.random() * 0.28,
              Math.random() * Math.PI,
              (Math.random() - 0.5) * 16
            );
          }
          for (let i = 0; i < 12; i++) {
            const theta = Math.random() * Math.PI * 2;
            const speed = 170 + Math.random() * 210;
            spawnParticle(
              KIND_SPARK,
              5,
              cx,
              cy,
              Math.cos(theta) * speed,
              Math.sin(theta) * speed - 40,
              0,
              420,
              2.1,
              0.32 + Math.random() * 0.22
            );
          }
          spawnParticle(KIND_SHOCK_RING, 5, cx, cy, 0, 0, 0, 0, 14, 0.38, 0, 0, 88);
          break;
        }
        case "boss_slain":
        case "shadow_arise": {
          const originY = ev.originY ?? vh * 0.68;
          const wispSlot = ev.kind === "boss_slain" ? baseSlot : 6;
          for (let i = 0; i < 22; i++) {
            const spreadX = (Math.random() - 0.5) * Math.min(280, vw * 0.65);
            spawnParticle(
              KIND_ASH_WISP,
              i % 4 === 0 ? 3 : wispSlot,
              cx + spreadX,
              originY + (Math.random() - 0.5) * 32,
              0,
              -(45 + Math.random() * 65),
              0,
              -8,
              10 + Math.random() * 8,
              0.85 + Math.random() * 0.48,
              0,
              0,
              Math.random() * Math.PI * 2
            );
          }
          for (let i = 0; i < 10; i++) {
            const theta = Math.random() * Math.PI * 2;
            const speed = 150 + Math.random() * 200;
            spawnParticle(
              KIND_SPARK,
              ev.kind === "boss_slain" ? 4 : baseSlot,
              cx,
              cy,
              Math.cos(theta) * speed,
              Math.sin(theta) * speed,
              0,
              240,
              2.2,
              0.42 + Math.random() * 0.2
            );
          }
          spawnParticle(KIND_SHOCK_RING, wispSlot, cx, cy, 0, 0, 0, 0, 20, 0.42, 0, 0, 175);
          spawnParticle(KIND_SHOCK_RING, 0, cx, cy, 0, 0, 0, 0, 16, 0.34, 0, 0, 120);
          break;
        }
        case "omad_seal":
        case "urge_pulse": {
          const isUrge = ev.kind === "urge_pulse";
          const slot = isUrge ? 2 : baseSlot;
          for (let i = 0; i < 8; i++) {
            const spreadX = (Math.random() - 0.5) * 90;
            spawnParticle(
              KIND_EMBER,
              slot,
              cx + spreadX,
              cy,
              (Math.random() - 0.5) * 20,
              -(26 + Math.random() * 24),
              0,
              0,
              isUrge ? 6 : 5,
              0.55 + Math.random() * 0.25
            );
          }
          spawnParticle(KIND_SHOCK_RING, slot, cx, cy, 0, 0, 0, 0, 10, 0.38, 0, 0, 56);
          break;
        }
      }

      ensureRunning();
    };

    const unsubscribe = subscribeVfx(spawnFromEvent);

    const handleVisibility = () => {
      if (document.hidden) {
        stopLoopAndClear();
      }
    };

    const handleMotionChange = (e: MediaQueryListEvent) => {
      reducedMotion = e.matches;
      if (reducedMotion) {
        stopLoopAndClear();
      }
    };

    const themeObserver = new MutationObserver(() => {
      palette = readThemePalette();
      paintAtlas(atlas, palette);
    });
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-monarch-theme"],
    });

    window.addEventListener("resize", resizeCanvas);
    document.addEventListener("visibilitychange", handleVisibility);
    motionMq.addEventListener("change", handleMotionChange);

    return () => {
      unsubscribe();
      stopLoopAndClear();
      themeObserver.disconnect();
      window.removeEventListener("resize", resizeCanvas);
      document.removeEventListener("visibilitychange", handleVisibility);
      motionMq.removeEventListener("change", handleMotionChange);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      data-vfx-cap={VFX_MAX_PARTICLES}
      data-vfx-last="idle"
      className="pointer-events-none fixed inset-0 z-[85]"
    />
  );
}
