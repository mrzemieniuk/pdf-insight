import { useState } from 'react';
import {
  addToHistory,
  clearHistory,
  loadHistory,
  removeFromHistory,
  type HistoryEntry,
} from '../lib/history.ts';
import type { AnalysisResult } from '../lib/schema.ts';

export interface History {
  entries: HistoryEntry[];
  /** Saves a result; returns false when it could not be stored. */
  add: (result: AnalysisResult) => boolean;
  remove: (id: string) => void;
  clear: () => void;
}

export function useHistory(): History {
  const [entries, setEntries] = useState<HistoryEntry[]>(() => loadHistory());
  return {
    entries,
    add(result) {
      const outcome = addToHistory(result);
      setEntries(outcome.entries);
      return outcome.saved;
    },
    remove(id) {
      setEntries(removeFromHistory(id));
    },
    clear() {
      clearHistory();
      setEntries([]);
    },
  };
}
