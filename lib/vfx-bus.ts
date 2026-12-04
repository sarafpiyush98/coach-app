import type { VfxEvent } from "@/components/vfx/vfx-types";

type VfxListener = (event: VfxEvent) => void;

const listeners = new Set<VfxListener>();
let seq = 0;

export function emitVfx(event: VfxEvent): void {
  const payload: VfxEvent = {
    ...event,
    id: event.id ?? `vfx_${Date.now().toString(36)}_${++seq}`,
    intensity:
      typeof event.intensity === "number" && Number.isFinite(event.intensity)
        ? Math.max(0.2, Math.min(2.0, event.intensity))
        : 1,
  };
  for (const listener of listeners) {
    try {
      listener(payload);
    } catch {
      // Never allow visual bus subscribers to break core workouts or logs.
    }
  }
}

export function subscribeVfx(listener: VfxListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getVfxSubscriberCount(): number {
  return listeners.size;
}
