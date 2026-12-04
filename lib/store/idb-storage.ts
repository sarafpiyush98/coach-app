import type { StateStorage } from "zustand/middleware";

const DB_NAME = "monarch-system-v2";
const STORE_NAME = "kv";
const STORAGE_WRITE_DEBOUNCE_MS = 250;

const pendingWrites = new Map<string, string>();
const writeTimers = new Map<string, ReturnType<typeof setTimeout>>();
let flushListenersRegistered = false;
let idbPromise: Promise<IDBDatabase> | null = null;
let lastStorageError: string | null = null;
let storageErrorCallback: ((err: string) => void) | null = null;

export interface MonarchStorageEnvelope {
  __monarchEnvelope: 1;
  savedAtMs: number;
  raw: string;
}

export function setStorageErrorCallback(cb: ((err: string) => void) | null): void {
  storageErrorCallback = cb;
}

export function getLastStorageError(): string | null {
  return lastStorageError;
}

export function clearStorageError(): void {
  lastStorageError = null;
}

function reportStorageError(err: unknown): void {
  const name =
    typeof err === "object" && err !== null && "name" in err
      ? String((err as { name?: unknown }).name)
      : "";
  const rawMsg = err instanceof Error ? err.message : String(err ?? "Storage write error");
  const isQuota =
    name === "QuotaExceededError" ||
    /quota|exceeded|storage full/i.test(rawMsg);
  const message = isQuota
    ? "QuotaExceededError: Device storage quota exceeded. Export backup JSON cleanly."
    : rawMsg;
  lastStorageError = message;
  try {
    storageErrorCallback?.(message);
  } catch {
    // ignore callback errors
  }
}

export function encodeStorageEnvelope(
  raw: string,
  savedAtMs: number = Date.now()
): string {
  const env: MonarchStorageEnvelope = {
    __monarchEnvelope: 1,
    savedAtMs,
    raw,
  };
  return JSON.stringify(env);
}

export function decodeStorageEnvelope(
  stored: string | null | undefined
): { savedAtMs: number; raw: string } | null {
  if (typeof stored !== "string" || !stored) return null;
  try {
    const parsed = JSON.parse(stored) as Partial<MonarchStorageEnvelope>;
    if (
      parsed &&
      typeof parsed === "object" &&
      parsed.__monarchEnvelope === 1 &&
      typeof parsed.raw === "string"
    ) {
      return {
        savedAtMs:
          typeof parsed.savedAtMs === "number" && Number.isFinite(parsed.savedAtMs)
            ? parsed.savedAtMs
            : 0,
        raw: parsed.raw,
      };
    }
  } catch {
    // Legacy plain JSON string fallback
  }
  return { savedAtMs: 0, raw: stored };
}

function openIdb(): Promise<IDBDatabase> {
  if (typeof window === "undefined" || typeof indexedDB === "undefined") {
    return Promise.reject(new Error("IndexedDB unavailable"));
  }
  if (idbPromise) return idbPromise;

  idbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onclose = () => {
        idbPromise = null;
      };
      db.onerror = () => {
        idbPromise = null;
      };
      db.onversionchange = () => {
        try {
          db.close();
        } catch {
          // ignore
        }
        idbPromise = null;
      };
      resolve(db);
    };
    req.onerror = () => {
      idbPromise = null;
      reject(req.error);
    };
  });

  return idbPromise;
}

async function persistIdbNow(name: string, enveloped: string): Promise<void> {
  if (typeof window === "undefined") return;
  try {
    const db = await openIdb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const req = tx.objectStore(STORE_NAME).put(enveloped, name);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch (err) {
    reportStorageError(err);
  }
}

export function flushPendingStorageWrites(): void {
  if (typeof window === "undefined") return;
  for (const timer of writeTimers.values()) {
    clearTimeout(timer);
  }
  writeTimers.clear();
  if (pendingWrites.size === 0) return;
  const snapshot = Array.from(pendingWrites.entries());
  pendingWrites.clear();
  for (const [name, enveloped] of snapshot) {
    try {
      window.localStorage.setItem(name, enveloped);
    } catch (err) {
      reportStorageError(err);
    }
    void persistIdbNow(name, enveloped);
  }
}

function ensureFlushListeners(): void {
  if (typeof window === "undefined" || flushListenersRegistered) return;
  flushListenersRegistered = true;
  if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") {
        flushPendingStorageWrites();
      }
    });
  }
  if (typeof window.addEventListener === "function") {
    window.addEventListener("pagehide", flushPendingStorageWrites);
    window.addEventListener("beforeunload", flushPendingStorageWrites);
  }
}

export function getStorageUsageBytes(key = "monarch-v2-state"): {
  localStorageBytes: number;
  pendingBytes: number;
} {
  let localStorageBytes = 0;
  let pendingBytes = 0;
  if (typeof window !== "undefined") {
    try {
      const raw = window.localStorage.getItem(key);
      if (raw) localStorageBytes = raw.length * 2;
    } catch {
      localStorageBytes = 0;
    }
  }
  const pend = pendingWrites.get(key);
  if (pend) pendingBytes = pend.length * 2;
  return { localStorageBytes, pendingBytes };
}

export const monarchIdbStorage: StateStorage = {
  getItem: async (name: string): Promise<string | null> => {
    if (typeof window === "undefined") return null;
    if (pendingWrites.has(name)) {
      return decodeStorageEnvelope(pendingWrites.get(name))?.raw ?? null;
    }

    let idbRaw: string | null = null;
    try {
      const db = await openIdb();
      idbRaw = await new Promise<string | null>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, "readonly");
        const req = tx.objectStore(STORE_NAME).get(name);
        req.onsuccess = () => resolve((req.result as string) ?? null);
        req.onerror = () => reject(req.error);
      });
    } catch {
      idbRaw = null;
    }

    let lsRaw: string | null = null;
    try {
      lsRaw = window.localStorage.getItem(name);
    } catch {
      lsRaw = null;
    }

    const idbDecoded = decodeStorageEnvelope(idbRaw);
    const lsDecoded = decodeStorageEnvelope(lsRaw);
    if (idbDecoded && lsDecoded) {
      return idbDecoded.savedAtMs >= lsDecoded.savedAtMs
        ? idbDecoded.raw
        : lsDecoded.raw;
    }
    if (idbDecoded) return idbDecoded.raw;
    if (lsDecoded) return lsDecoded.raw;
    return null;
  },
  setItem: async (name: string, value: string): Promise<void> => {
    if (typeof window === "undefined") return;
    ensureFlushListeners();
    const enveloped = encodeStorageEnvelope(value);
    try {
      window.localStorage.setItem(name, enveloped);
    } catch (err) {
      reportStorageError(err);
    }
    pendingWrites.set(name, enveloped);
    const existing = writeTimers.get(name);
    if (existing) {
      clearTimeout(existing);
    }
    const timer = setTimeout(() => {
      writeTimers.delete(name);
      const latest = pendingWrites.get(name);
      if (latest !== undefined) {
        pendingWrites.delete(name);
        void persistIdbNow(name, latest);
      }
    }, STORAGE_WRITE_DEBOUNCE_MS);
    writeTimers.set(name, timer);
  },
  removeItem: async (name: string): Promise<void> => {
    if (typeof window === "undefined") return;
    pendingWrites.delete(name);
    const existing = writeTimers.get(name);
    if (existing) {
      clearTimeout(existing);
      writeTimers.delete(name);
    }
    try {
      window.localStorage.removeItem(name);
    } catch {
      // ignore
    }
    try {
      const db = await openIdb();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, "readwrite");
        const req = tx.objectStore(STORE_NAME).delete(name);
        req.onsuccess = () => resolve();
        req.onerror = () => reject(req.error);
      });
    } catch {
      // ignore
    }
  },
};

export async function resetMonarchPersistence(): Promise<void> {
  if (typeof window === "undefined") return;
  for (const timer of writeTimers.values()) {
    clearTimeout(timer);
  }
  writeTimers.clear();
  pendingWrites.clear();

  try {
    window.localStorage.removeItem("monarch-v2-state");
    window.localStorage.removeItem("monarch-coach-storage-v2");
  } catch {
    // ignore
  }

  if (idbPromise) {
    try {
      const db = await idbPromise;
      db.close();
    } catch {
      // ignore
    }
    idbPromise = null;
  }

  if (typeof indexedDB !== "undefined") {
    for (const dbName of [DB_NAME, "monarch_coach_db"]) {
      await new Promise<void>((resolve) => {
        try {
          const req = indexedDB.deleteDatabase(dbName);
          req.onsuccess = () => resolve();
          req.onerror = () => resolve();
          req.onblocked = () => resolve();
        } catch {
          resolve();
        }
      });
    }
  }
}
