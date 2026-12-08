// The real pdf.js in its Node build, for tests. The browser build needs browser APIs, so tests
// pass this loader to `extractPdf` instead of the bundled one.

import type { PdfjsApi } from '../pdf.ts';

export async function nodePdfjs(): Promise<PdfjsApi> {
  const pdfjs: PdfjsApi = await import('pdfjs-dist/legacy/build/pdf.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc = new URL(
    '../../../node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs',
    import.meta.url,
  ).href;
  return pdfjs;
}
