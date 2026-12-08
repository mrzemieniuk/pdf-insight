// Extracts the text of a PDF in the browser with pdf.js, page by page, and cleans it.
// Only `getDocument` and `getTextContent` are used: no document viewer component, no annotation
// layer, no scripting. A PDF is untrusted input and its own code must never run
// (docs/adr/0008-ekstrakcja-pdf-js.md, CVE-2026-16633). A test keeps it that way.

import { cleanPages, type RawItem, type RawPage } from './cleanup.ts';
import { ExtractionError, isExtractionError } from './errors.ts';
import { validatePdfFile, type FileLike } from './file.ts';
import { EXTRACTION_TIMEOUT_MS, MAX_PAGES, MAX_TEXT_CHARS } from './limits.ts';

export type PdfjsApi = typeof import('pdfjs-dist');

export interface ExtractedPage {
  number: number;
  text: string;
}

export interface ExtractionResult {
  /** Every page, in order, including pages without text (empty string). */
  pages: ExtractedPage[];
  /** Numbers of the pages without text (scans, blank pages). */
  emptyPages: number[];
  /** Total characters of the cleaned text. */
  charCount: number;
}

export interface ExtractableFile extends FileLike {
  arrayBuffer(): Promise<ArrayBuffer>;
}

export interface ExtractOptions {
  /** Called after each page with the number of pages done and the total. */
  onProgress?: (done: number, total: number) => void;
  timeoutMs?: number;
  maxPages?: number;
  maxTextChars?: number;
  /** Replaces the bundled pdf.js. Tests use the Node build. */
  loadPdfjs?: () => Promise<PdfjsApi>;
}

/**
 * Loads pdf.js and its worker only when a file is chosen, so the first page stays light. The
 * worker is imported with `?url`, which keeps its path correct under the `/pdf-insight/` base.
 */
export async function loadBundledPdfjs(): Promise<PdfjsApi> {
  const [pdfjs, worker] = await Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
  ]);
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  return pdfjs;
}

function toRawItems(items: readonly unknown[]): RawItem[] {
  const raw: RawItem[] = [];
  for (const item of items) {
    if (typeof item !== 'object' || item === null || !('str' in item) || !('transform' in item)) {
      continue; // marked-content entries carry no text
    }
    const { str, transform, width, hasEOL } = item as {
      str: string;
      transform: number[];
      width: number;
      hasEOL: boolean;
    };
    const [, , c = 0, d = 0, x = 0, y = 0] = transform;
    raw.push({ str, x, y, fontSize: Math.hypot(c, d), width, hasEOL });
  }
  return raw;
}

async function readPages(
  pdfjs: PdfjsApi,
  data: Uint8Array,
  options: Required<Pick<ExtractOptions, 'maxPages' | 'maxTextChars'>> &
    Pick<ExtractOptions, 'onProgress'>,
  register: (destroy: () => void) => void,
): Promise<ExtractionResult> {
  const task = pdfjs.getDocument({
    data,
    enableXfa: false,
    disableFontFace: true,
    useSystemFonts: false,
    verbosity: 0,
  });
  register(() => void task.destroy());

  // The loading task is destroyed by the caller (see `register`): that frees the worker.
  const doc = await task.promise;
  if (doc.numPages > options.maxPages) {
    throw new ExtractionError('TOO_MANY_PAGES');
  }
  const raw: RawPage[] = [];
  for (let number = 1; number <= doc.numPages; number += 1) {
    const page = await doc.getPage(number);
    const [left = 0, bottom = 0, right = 0, top = 0] = page.view;
    const content = await page.getTextContent();
    raw.push({ width: right - left, height: top - bottom, items: toRawItems(content.items) });
    page.cleanup();
    options.onProgress?.(number, doc.numPages);
  }

  const texts = cleanPages(raw);
  const charCount = texts.reduce((sum, text) => sum + text.length, 0);
  if (charCount > options.maxTextChars) {
    throw new ExtractionError('TEXT_TOO_LONG');
  }
  return {
    pages: texts.map((text, index) => ({ number: index + 1, text })),
    emptyPages: texts.flatMap((text, index) => (text === '' ? [index + 1] : [])),
    charCount,
  };
}

function toExtractionError(error: unknown, pdfjs: PdfjsApi | null): ExtractionError {
  if (isExtractionError(error)) {
    return error;
  }
  if (pdfjs !== null && error instanceof pdfjs.PasswordException) {
    return new ExtractionError('PDF_PASSWORD_PROTECTED');
  }
  if (pdfjs !== null && error instanceof pdfjs.InvalidPDFException) {
    return new ExtractionError('PDF_INVALID');
  }
  // Anything else is reported by code only: the text of an error may quote the document.
  return new ExtractionError('EXTRACTION_FAILED');
}

/** Validates, reads and cleans a PDF. Throws `ExtractionError` with a stable code. */
export async function extractPdf(
  file: ExtractableFile,
  options: ExtractOptions = {},
): Promise<ExtractionResult> {
  await validatePdfFile(file);

  let pdfjs: PdfjsApi | null = null;
  const destroyers: (() => void)[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;

  try {
    const data = new Uint8Array(await file.arrayBuffer());
    pdfjs = await (options.loadPdfjs ?? loadBundledPdfjs)();

    const work = readPages(
      pdfjs,
      data,
      {
        maxPages: options.maxPages ?? MAX_PAGES,
        maxTextChars: options.maxTextChars ?? MAX_TEXT_CHARS,
        onProgress: options.onProgress,
      },
      (destroy) => destroyers.push(destroy),
    );
    // If the timeout wins, `work` finishes later on its own; its failure must not go unhandled.
    work.catch(() => undefined);

    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(new ExtractionError('EXTRACTION_TIMEOUT')),
        options.timeoutMs ?? EXTRACTION_TIMEOUT_MS,
      );
    });
    return await Promise.race([work, timeout]);
  } catch (error) {
    throw toExtractionError(error, pdfjs);
  } finally {
    clearTimeout(timer);
    for (const destroy of destroyers) {
      destroy();
    }
  }
}
