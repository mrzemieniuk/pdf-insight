// The bundled OCR engine: tesseract.js with the Polish and English models, loaded only when a
// document has pages without text. Everything it needs is served from this site under
// `<base>/ocr/` (see build/ocr-assets.ts): the library would otherwise fetch the engine and the
// language data from a CDN, which the CSP forbids and the privacy notice does not allow.

import type { ImageLike } from 'tesseract.js';
import type { OcrEngine, PageImage } from './ocr.ts';

/** Languages of the documents we expect. A scan in another language is read worse. */
export const OCR_LANGUAGES = ['pol', 'eng'];

/** Tesseract's own engine mode `LSTM_ONLY` (the neural model; the old engine is not shipped). */
const LSTM_ONLY = 1;

export async function createBundledOcrEngine(
  onLoadProgress?: (progress: number) => void,
): Promise<OcrEngine> {
  const { createWorker } = await import('tesseract.js');
  const base = `${import.meta.env.BASE_URL}ocr`;
  const worker = await createWorker(OCR_LANGUAGES, LSTM_ONLY, {
    workerPath: `${base}/worker.min.js`,
    corePath: `${base}/core`,
    langPath: `${base}/lang`,
    // A blob: worker would not be same-origin code; the worker file is served by this site.
    workerBlobURL: false,
    gzip: true,
    logger: (message) => {
      if (message.status.startsWith('loading') || message.status.startsWith('initializ')) {
        onLoadProgress?.(message.progress);
      }
    },
  });
  return {
    async recognize(image: PageImage): Promise<string> {
      const result = await worker.recognize(image as ImageLike);
      return result.data.text;
    },
    async dispose(): Promise<void> {
      await worker.terminate();
    },
  };
}
