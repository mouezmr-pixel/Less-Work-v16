import { useSyncExternalStore } from 'react';

/** Display order of day and month in dates. Default is day/month/year (the usage in Algeria). Stored per device. */
export type DateOrder = 'dmy' | 'mdy';

const STORAGE_KEY = 'less_work_date_order';
const listeners = new Set<() => void>();

function read(): DateOrder {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const v = window.localStorage.getItem(STORAGE_KEY);
      if (v === 'dmy' || v === 'mdy') return v;
    }
  } catch {
    /* storage unavailable: use the default */
  }
  return 'dmy';
}

let current: DateOrder = read();

export function getDateOrder(): DateOrder {
  return current;
}

export function setDateOrder(next: DateOrder): void {
  if (next === current) return;
  current = next;
  try {
    window.localStorage.setItem(STORAGE_KEY, next);
  } catch {
    /* storage unavailable: the choice lasts for this session only */
  }
  listeners.forEach((l) => l());
}

export function useDateOrder(): DateOrder {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    getDateOrder,
    () => 'dmy'
  );
}

/** Formats already-split date parts in the chosen order, always with "/" separators. */
export function joinDateParts(day: string, month: string, year: string, order: DateOrder = current): string {
  return order === 'mdy' ? `${month}/${day}/${year}` : `${day}/${month}/${year}`;
}
