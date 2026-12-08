import { describe, expect, it } from 'vitest';
import {
  HISTORY_KEY,
  MAX_HISTORY_ENTRIES,
  addToHistory,
  clearHistory,
  loadHistory,
  removeFromHistory,
  type HistoryStorage,
} from './history.ts';
import { analysisResultSchema, type AnalysisResult } from './schema.ts';

const fixtures = import.meta.glob<unknown>(
  '../../../fixtures/results/valid/full-contract-with-warnings.json',
  { eager: true, import: 'default' },
);
const RESULT: AnalysisResult = analysisResultSchema.parse(Object.values(fixtures)[0]);

function named(fileName: string): AnalysisResult {
  return { ...RESULT, document: { ...RESULT.document, fileName } };
}

class MemoryStorage implements HistoryStorage {
  data = new Map<string, string>();
  /** Writes larger than this many characters throw, like a full quota. */
  limit = Infinity;
  getItem(key: string): string | null {
    return this.data.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    if (value.length > this.limit) {
      throw new DOMException('full', 'QuotaExceededError');
    }
    this.data.set(key, value);
  }
  removeItem(key: string): void {
    this.data.delete(key);
  }
}

const NOW = new Date('2026-12-08T10:00:00.000Z');

describe('history', () => {
  it('is empty at the start', () => {
    expect(loadHistory(new MemoryStorage())).toEqual([]);
  });

  it('stores a result with its time and gives it back', () => {
    const storage = new MemoryStorage();
    const outcome = addToHistory(RESULT, storage, NOW);
    expect(outcome.saved).toBe(true);
    const [entry] = loadHistory(storage);
    expect(entry?.result).toEqual(RESULT);
    expect(entry?.savedAt).toBe('2026-12-08T10:00:00Z');
    expect(entry?.id.length).toBeGreaterThan(0);
  });

  it('keeps the newest first and the last ten only', () => {
    const storage = new MemoryStorage();
    for (let i = 1; i <= 12; i += 1) {
      addToHistory(named(`plik-${String(i)}.pdf`), storage, NOW);
    }
    const names = loadHistory(storage).map((entry) => entry.result.document.fileName);
    expect(names).toHaveLength(MAX_HISTORY_ENTRIES);
    expect(names[0]).toBe('plik-12.pdf');
    expect(names[9]).toBe('plik-3.pdf');
  });

  it('keeps two analyses of the same file as two entries with different ids', () => {
    const storage = new MemoryStorage();
    addToHistory(RESULT, storage, NOW);
    addToHistory(RESULT, storage, NOW);
    const entries = loadHistory(storage);
    expect(entries).toHaveLength(2);
    expect(entries[0]?.id).not.toBe(entries[1]?.id);
  });

  it('removes one entry and clears all', () => {
    const storage = new MemoryStorage();
    addToHistory(named('a.pdf'), storage, NOW);
    addToHistory(named('b.pdf'), storage, NOW);
    const [newest] = loadHistory(storage);
    const left = removeFromHistory(newest?.id ?? '', storage);
    expect(left.map((entry) => entry.result.document.fileName)).toEqual(['a.pdf']);
    expect(loadHistory(storage)).toHaveLength(1);
    clearHistory(storage);
    expect(storage.getItem(HISTORY_KEY)).toBeNull();
    expect(loadHistory(storage)).toEqual([]);
  });

  describe('damaged storage', () => {
    it('treats text that is not JSON as an empty history', () => {
      const storage = new MemoryStorage();
      storage.setItem(HISTORY_KEY, '{not json');
      expect(loadHistory(storage)).toEqual([]);
    });

    it('treats JSON that is not a list as an empty history', () => {
      const storage = new MemoryStorage();
      storage.setItem(HISTORY_KEY, '{"a":1}');
      expect(loadHistory(storage)).toEqual([]);
    });

    it('skips a broken entry and keeps the good ones', () => {
      const storage = new MemoryStorage();
      addToHistory(named('dobry.pdf'), storage, NOW);
      const good: unknown = JSON.parse(storage.getItem(HISTORY_KEY) ?? '[]');
      storage.setItem(
        HISTORY_KEY,
        JSON.stringify([
          { id: 'x', savedAt: 'wczoraj', result: RESULT },
          { id: 'y', savedAt: '2026-12-08T10:00:00Z', result: { summary: 'tylko podsumowanie' } },
          null,
          'tekst',
          ...(good as unknown[]),
        ]),
      );
      const names = loadHistory(storage).map((entry) => entry.result.document.fileName);
      expect(names).toEqual(['dobry.pdf']);
    });

    it('fills in the defaults of an entry saved before warnings and meta existed', () => {
      const storage = new MemoryStorage();
      const old = { ...RESULT } as Record<string, unknown>;
      delete old['warnings'];
      delete old['meta'];
      storage.setItem(
        HISTORY_KEY,
        JSON.stringify([{ id: 'old', savedAt: '2026-01-01T00:00:00Z', result: old }]),
      );
      const [entry] = loadHistory(storage);
      expect(entry?.result.warnings).toEqual([]);
    });

    it('never returns more than ten entries, even from a longer stored list', () => {
      const storage = new MemoryStorage();
      const many = Array.from({ length: 15 }, (_, i) => ({
        id: String(i + 1),
        savedAt: '2026-12-08T10:00:00Z',
        result: RESULT,
      }));
      storage.setItem(HISTORY_KEY, JSON.stringify(many));
      expect(loadHistory(storage)).toHaveLength(MAX_HISTORY_ENTRIES);
    });
  });

  describe('storage that fails', () => {
    it('works without any storage', () => {
      expect(loadHistory(null)).toEqual([]);
      expect(addToHistory(RESULT, null, NOW).saved).toBe(false);
      expect(removeFromHistory('x', null)).toEqual([]);
      expect(() => {
        clearHistory(null);
      }).not.toThrow();
    });

    it('survives a storage whose reads and writes throw', () => {
      const broken: HistoryStorage = {
        getItem: () => {
          throw new Error('denied');
        },
        setItem: () => {
          throw new Error('denied');
        },
        removeItem: () => {
          throw new Error('denied');
        },
      };
      expect(loadHistory(broken)).toEqual([]);
      expect(addToHistory(RESULT, broken, NOW).saved).toBe(false);
      expect(removeFromHistory('x', broken)).toEqual([]);
      expect(() => {
        clearHistory(broken);
      }).not.toThrow();
    });

    it('drops the oldest entries when the storage is full, and keeps the new one', () => {
      const storage = new MemoryStorage();
      for (let i = 1; i <= 4; i += 1) {
        addToHistory(named(`plik-${String(i)}.pdf`), storage, NOW);
      }
      const oneEntry = JSON.stringify([loadHistory(storage)[0]]).length;
      storage.limit = oneEntry * 2.5; // room for two entries, not for five
      const outcome = addToHistory(named('nowy.pdf'), storage, NOW);
      expect(outcome.saved).toBe(true);
      const names = loadHistory(storage).map((entry) => entry.result.document.fileName);
      expect(names[0]).toBe('nowy.pdf');
      expect(names.length).toBeLessThan(5);
    });

    it('reports that nothing was saved when even one entry does not fit', () => {
      const storage = new MemoryStorage();
      addToHistory(named('stary.pdf'), storage, NOW);
      storage.limit = 10;
      const outcome = addToHistory(named('nowy.pdf'), storage, NOW);
      expect(outcome.saved).toBe(false);
      expect(outcome.entries.map((entry) => entry.result.document.fileName)).toEqual(['stary.pdf']);
      expect(loadHistory(storage)).toHaveLength(1);
    });
  });

  it('stores the result only, never anything else from the analysis', () => {
    const storage = new MemoryStorage();
    addToHistory(RESULT, storage, NOW);
    const stored: unknown = JSON.parse(storage.getItem(HISTORY_KEY) ?? '[]');
    expect(Object.keys((stored as Record<string, unknown>[])[0] ?? {}).sort()).toEqual([
      'id',
      'result',
      'savedAt',
    ]);
  });
});
