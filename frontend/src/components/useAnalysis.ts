import { useRef, useState } from 'react';
import { analyzePages, type PageText } from '../api/analyze.ts';
import { isApiError, isExtractionError } from '../lib/errors.ts';
import { API_MESSAGES, EXTRACTION_MESSAGES } from '../lib/messages.ts';
import { extractPdf } from '../lib/pdf.ts';
import type { AppState } from '../lib/state.ts';

export interface Analysis {
  state: AppState;
  start: (file: File) => void;
  retry: () => void;
  reset: () => void;
}

/** Runs extraction and analysis, and keeps only the outcome of the file chosen last. */
export function useAnalysis(): Analysis {
  const [state, setState] = useState<AppState>({ kind: 'idle' });
  const generation = useRef(0);
  const file = useRef<File | null>(null);
  // Text already read from the file: a failed analysis is retried without reading it again.
  const pages = useRef<PageText[] | null>(null);

  async function run(chosen: File, mine: number): Promise<void> {
    const current = (): boolean => generation.current === mine;
    try {
      if (pages.current === null) {
        setState({ kind: 'extracting', fileName: chosen.name, done: 0, total: 0 });
        const extracted = await extractPdf(chosen, {
          onProgress: (done, total) => {
            if (current()) {
              setState({ kind: 'extracting', fileName: chosen.name, done, total });
            }
          },
        });
        if (!current()) {
          return;
        }
        if (extracted.emptyPages.length === extracted.pages.length) {
          setState({ kind: 'error', fileName: chosen.name, message: API_MESSAGES.NO_TEXT });
          return;
        }
        pages.current = extracted.pages.map(({ number, text }) => ({ number, text }));
      }
      setState({ kind: 'analyzing', fileName: chosen.name });
      const result = await analyzePages(chosen.name, pages.current);
      if (current()) {
        setState({ kind: 'done', result });
      }
    } catch (error) {
      if (!current()) {
        return;
      }
      let message = EXTRACTION_MESSAGES.EXTRACTION_FAILED;
      if (isExtractionError(error)) {
        message = EXTRACTION_MESSAGES[error.code];
      } else if (isApiError(error)) {
        message = API_MESSAGES[error.code];
      }
      setState({ kind: 'error', fileName: chosen.name, message });
    }
  }

  return {
    state,
    start(chosen) {
      generation.current += 1;
      file.current = chosen;
      pages.current = null;
      void run(chosen, generation.current);
    },
    retry() {
      if (file.current === null) {
        return;
      }
      generation.current += 1;
      void run(file.current, generation.current);
    },
    reset() {
      generation.current += 1;
      file.current = null;
      pages.current = null;
      setState({ kind: 'idle' });
    },
  };
}
