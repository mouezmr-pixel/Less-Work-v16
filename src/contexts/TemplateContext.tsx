import { useSyncExternalStore } from 'react';

export type UiTemplate = 'classic' | 'astryx' | 'apple';
const KEY = 'ui_template';
const listeners = new Set<() => void>();

function read(): UiTemplate {
  try {
    const v = localStorage.getItem(KEY);
    return v === 'astryx' || v === 'apple' ? v : 'classic';
  } catch {
    return 'classic';
  }
}

let current = read();
const apply = () => {
  if (typeof document !== 'undefined') document.documentElement.dataset.template = current;
};
apply();

export function setTemplate(next: UiTemplate) {
  current = next;
  apply();
  try {
    localStorage.setItem(KEY, next);
  } catch {
    /* storage unavailable: keep for this session */
  }
  listeners.forEach((l) => l());
}

export function useTemplate(): UiTemplate {
  return useSyncExternalStore(
    (l) => (listeners.add(l), () => void listeners.delete(l)),
    () => current,
    () => current,
  );
}
