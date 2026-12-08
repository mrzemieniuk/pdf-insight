// OCR of the pages that have no text layer (scans), done in the browser with tesseract.js
// (docs/adr/0013-ocr-w-przegladarce.md). The image of a page never leaves the browser: only the
// recognised text is sent on, like the text of any other page.

import { normalizeText } from './cleanup.ts';
import { MAX_OCR_PAGES, OCR_PAGE_TIMEOUT_MS } from './limits.ts';

/** What the user sees while the OCR runs. */
export type OcrStatus =
  { phase: 'loading'; progress: number } | { phase: 'recognizing'; done: number; total: number };

/** A rendered page: the canvas of the browser (`HTMLCanvasElement`), or a fake one in tests. */
export type PageImage = object;

export interface OcrEngine {
  /** Text of one page image. */
  recognize(image: PageImage): Promise<string>;
  /** Frees the worker and its memory. */
  dispose(): Promise<void>;
}

export interface OcrRun {
  /** Number of the page → recognised text (only pages where something was found). */
  texts: Map<number, string>;
  /** Pages that were tried and gave nothing, or failed, or timed out. */
  failed: number[];
  /** Pages left out because there were more scans than the limit. */
  skipped: number[];
}

export interface OcrJob {
  /** The pages without text, in order. */
  pages: readonly number[];
  engine: () => Promise<OcrEngine>;
  /** Renders the page to an image. Called one page at a time to keep memory low. */
  render: (pageNumber: number) => Promise<PageImage>;
  /** Called after each page with its image, to free it. */
  release?: (image: PageImage) => void;
  onStatus?: (status: OcrStatus) => void;
  maxPages?: number;
  pageTimeoutMs?: number;
}

async function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error('OCR_PAGE_TIMEOUT'));
    }, ms);
  });
  work.catch(() => undefined); // if the timeout wins, a late failure must not go unhandled
  try {
    return await Promise.race([work, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Recognises the text of the given pages. One failing page does not stop the others: it is
 * reported in `failed` and the document is still analysed without it.
 */
export async function recognizePages(job: OcrJob): Promise<OcrRun> {
  const limit = job.maxPages ?? MAX_OCR_PAGES;
  const chosen = job.pages.slice(0, limit);
  const run: OcrRun = { texts: new Map(), failed: [], skipped: job.pages.slice(limit) };
  if (chosen.length === 0) {
    return run;
  }

  let engine: OcrEngine;
  try {
    job.onStatus?.({ phase: 'loading', progress: 0 });
    engine = await job.engine();
  } catch {
    // No engine (the files could not be loaded): none of the pages can be read.
    run.failed.push(...chosen);
    return run;
  }

  try {
    for (const [index, pageNumber] of chosen.entries()) {
      job.onStatus?.({ phase: 'recognizing', done: index, total: chosen.length });
      let image: PageImage | null = null;
      try {
        image = await job.render(pageNumber);
        const raw = await withTimeout(
          engine.recognize(image),
          job.pageTimeoutMs ?? OCR_PAGE_TIMEOUT_MS,
        );
        const text = normalizeText(raw);
        if (text === '') {
          run.failed.push(pageNumber);
        } else {
          run.texts.set(pageNumber, text);
        }
      } catch {
        run.failed.push(pageNumber);
      } finally {
        if (image !== null) {
          job.release?.(image);
        }
      }
    }
    job.onStatus?.({ phase: 'recognizing', done: chosen.length, total: chosen.length });
  } finally {
    await engine.dispose().catch(() => undefined);
  }
  return run;
}
