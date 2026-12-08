import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createBundledOcrEngine, OCR_LANGUAGES } from './ocrEngine.ts';

type LoggerMessage = { status: string; progress: number };
type WorkerOptions = {
  workerPath: string;
  corePath: string;
  langPath: string;
  workerBlobURL: boolean;
  gzip: boolean;
  logger: (message: LoggerMessage) => void;
};

const recognize = vi.fn();
const terminate = vi.fn();
const createWorker =
  vi.fn<(langs: string[], oem: number, options: WorkerOptions) => Promise<unknown>>();

vi.mock('tesseract.js', () => ({
  createWorker: (langs: string[], oem: number, options: WorkerOptions) =>
    createWorker(langs, oem, options),
}));

describe('createBundledOcrEngine', () => {
  beforeEach(() => {
    vi.stubEnv('BASE_URL', '/pdf-insight/'); // vitest serves the app from `/`, the site from here
    recognize.mockReset();
    terminate.mockReset();
    createWorker.mockReset();
    createWorker.mockResolvedValue({ recognize, terminate });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('loads Polish and English with the neural engine only', async () => {
    await createBundledOcrEngine();
    const [languages, mode] = createWorker.mock.calls[0] ?? [];
    expect(languages).toEqual(OCR_LANGUAGES);
    expect(OCR_LANGUAGES).toEqual(['pol', 'eng']);
    expect(mode).toBe(1);
  });

  it('serves the worker, the core and the language data from this site, never a CDN', async () => {
    await createBundledOcrEngine();
    const options = createWorker.mock.calls[0]?.[2];
    expect(options?.workerPath).toBe('/pdf-insight/ocr/worker.min.js');
    expect(options?.corePath).toBe('/pdf-insight/ocr/core');
    expect(options?.langPath).toBe('/pdf-insight/ocr/lang');
    expect(options?.workerBlobURL).toBe(false);
    expect(options?.gzip).toBe(true);
    for (const value of [options?.workerPath, options?.corePath, options?.langPath]) {
      expect(value).not.toMatch(/^https?:/);
    }
  });

  it('gives back the recognised text and frees the worker', async () => {
    recognize.mockResolvedValue({ data: { text: 'Abonament 13 100 zł' } });
    terminate.mockResolvedValue(undefined);
    const engine = await createBundledOcrEngine();
    expect(await engine.recognize({})).toBe('Abonament 13 100 zł');
    await engine.dispose();
    expect(terminate).toHaveBeenCalledTimes(1);
  });

  it('forwards only the loading progress, not the progress of the reading', async () => {
    const seen: number[] = [];
    await createBundledOcrEngine((progress) => seen.push(progress));
    const logger = createWorker.mock.calls[0]?.[2].logger;
    logger?.({ status: 'loading tesseract core', progress: 0.5 });
    logger?.({ status: 'loading language traineddata', progress: 1 });
    logger?.({ status: 'recognizing text', progress: 0.3 });
    expect(seen).toEqual([0.5, 1]);
  });
});
