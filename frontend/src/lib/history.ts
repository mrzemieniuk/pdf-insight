// History of the last analyses, kept in localStorage of this browser only (ADR 0011).
// Only the result is stored, never the text of the document or the file. Every access to the
// storage can throw (disabled, private mode, full), so nothing here may let that escape.

import { z } from 'zod';
import { analysisResultSchema, isValidIsoDateTime, type AnalysisResult } from './schema.ts';

export const HISTORY_KEY = 'pdf-insight:history:v1';
export const MAX_HISTORY_ENTRIES = 10;

const entrySchema = z.object({
  id: z.string().min(1).max(64),
  savedAt: z.string().refine(isValidIsoDateTime),
  result: analysisResultSchema,
});

export type HistoryEntry = z.infer<typeof entrySchema>;

/** The part of `Storage` used here, so that tests can pass a fake one. */
export type HistoryStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** Reaching `window.localStorage` can itself throw (SecurityError), hence the try. */
export function browserStorage(): HistoryStorage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function newId(): string {
  try {
    return crypto.randomUUID();
  } catch {
    return `${String(Date.now())}-${Math.random().toString(36).slice(2, 10)}`;
  }
}

/** Valid entries only, newest first. A broken entry is skipped, the others are kept. */
export function loadHistory(storage: HistoryStorage | null = browserStorage()): HistoryEntry[] {
  if (storage === null) {
    return [];
  }
  let raw: string | null;
  try {
    raw = storage.getItem(HISTORY_KEY);
  } catch {
    return [];
  }
  if (raw === null) {
    return [];
  }
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(data)) {
    return [];
  }
  const entries: HistoryEntry[] = [];
  for (const item of data as unknown[]) {
    const parsed = entrySchema.safeParse(item);
    if (parsed.success) {
      entries.push(parsed.data);
    }
  }
  return entries.slice(0, MAX_HISTORY_ENTRIES);
}

function write(storage: HistoryStorage, entries: readonly HistoryEntry[]): boolean {
  try {
    if (entries.length === 0) {
      storage.removeItem(HISTORY_KEY);
    } else {
      storage.setItem(HISTORY_KEY, JSON.stringify(entries));
    }
    return true;
  } catch {
    return false;
  }
}

export interface SaveOutcome {
  entries: HistoryEntry[];
  /** False when the new entry could not be stored at all. */
  saved: boolean;
}

/**
 * Puts the result first and keeps the last ten. When the storage is full, the oldest entries are
 * dropped one by one until the new one fits; if it does not fit alone, nothing is stored.
 */
export function addToHistory(
  result: AnalysisResult,
  storage: HistoryStorage | null = browserStorage(),
  now: Date = new Date(),
): SaveOutcome {
  const previous = loadHistory(storage);
  if (storage === null) {
    return { entries: previous, saved: false };
  }
  const entry: HistoryEntry = {
    id: newId(),
    savedAt: now.toISOString().replace(/\.\d{3}Z$/, 'Z'),
    result,
  };
  let entries = [entry, ...previous].slice(0, MAX_HISTORY_ENTRIES);
  while (!write(storage, entries)) {
    if (entries.length === 1) {
      return { entries: previous, saved: false };
    }
    entries = entries.slice(0, -1);
  }
  return { entries, saved: true };
}

export function removeFromHistory(
  id: string,
  storage: HistoryStorage | null = browserStorage(),
): HistoryEntry[] {
  const entries = loadHistory(storage).filter((entry) => entry.id !== id);
  if (storage !== null) {
    write(storage, entries);
  }
  return entries;
}

export function clearHistory(storage: HistoryStorage | null = browserStorage()): void {
  if (storage === null) {
    return;
  }
  try {
    storage.removeItem(HISTORY_KEY);
  } catch {
    // Nothing more can be done; the history simply stays.
  }
}
