import { flushSync } from 'react-dom';

/** Minimal external store: updates apply synchronously so imperative callers can focus or measure right after. */
export function createStore<T extends object>(initial: T) {
  let state = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => state,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    set(patch: Partial<T>) {
      const keys = Object.keys(patch) as (keyof T)[];
      if (keys.every(key => Object.is(state[key], patch[key]))) return;
      state = { ...state, ...patch };
      flushSync(() => listeners.forEach(listener => listener()));
    },
  };
}
export type Store<T extends object> = ReturnType<typeof createStore<T>>;
