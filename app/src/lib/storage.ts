import type { KeyValueStore } from '../api/demo';

// On the web the demo and the session survive a page reload (localStorage).
// On a phone they live in memory for the session, which is enough for a demo.
const memory = new Map<string, string>();

function hasLocalStorage(): boolean {
  try {
    return typeof globalThis.localStorage !== 'undefined';
  } catch {
    return false;
  }
}

export const store: KeyValueStore = hasLocalStorage()
  ? {
      get: (k) => globalThis.localStorage.getItem(k),
      set: (k, v) => globalThis.localStorage.setItem(k, v),
      remove: (k) => globalThis.localStorage.removeItem(k),
    }
  : { get: (k) => memory.get(k) ?? null, set: (k, v) => void memory.set(k, v), remove: (k) => void memory.delete(k) };
