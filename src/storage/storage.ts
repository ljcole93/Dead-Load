// The only place that reads or writes saves. Milestone 5 adds a native backend
// for Android behind the same interface.
export interface Backend {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
}

export const SAVE_VERSION = 1;
const KEY = 'dead-load-save';

export interface Save {
  version: number;
  bestNight: number;
}

export function browserBackend(): Backend {
  // Browser storage can be missing or throw, so fall back to memory.
  const memory = new Map<string, string>();
  return {
    async get(key) {
      try {
        return localStorage.getItem(key);
      } catch {
        return memory.get(key) ?? null;
      }
    },
    async set(key, value) {
      try {
        localStorage.setItem(key, value);
      } catch {
        memory.set(key, value);
      }
    },
  };
}

/** Returns null for a missing, damaged or newer save instead of crashing. */
export async function loadSave(backend: Backend): Promise<Save | null> {
  const text = await backend.get(KEY);
  if (text === null) return null;
  try {
    const data = JSON.parse(text) as Partial<Save> | null;
    if (data?.version !== SAVE_VERSION || typeof data.bestNight !== 'number') return null;
    return { version: SAVE_VERSION, bestNight: data.bestNight };
  } catch {
    return null;
  }
}

export async function writeSave(backend: Backend, save: Omit<Save, 'version'>): Promise<void> {
  await backend.set(KEY, JSON.stringify({ ...save, version: SAVE_VERSION }));
}
