import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { ocrAssets, ocrAssetsPlugin } from './ocr-assets.ts';

describe('ocrAssets', () => {
  const assets = ocrAssets();
  const urls = assets.map((asset) => asset.url);

  it('lists the worker, the three LSTM builds of the core and both language models', () => {
    expect(urls).toEqual([
      'worker.min.js',
      'core/tesseract-core-relaxedsimd-lstm.wasm.js',
      'core/tesseract-core-simd-lstm.wasm.js',
      'core/tesseract-core-lstm.wasm.js',
      'lang/pol.traineddata.gz',
      'lang/eng.traineddata.gz',
    ]);
  });

  it('points at files that exist in node_modules', () => {
    for (const asset of assets) {
      expect(existsSync(asset.source), asset.source).toBe(true);
    }
  });

  it('uses the small quantised models, not the large ones', () => {
    for (const asset of assets.filter((entry) => entry.url.startsWith('lang/'))) {
      expect(asset.source).toContain('4.0.0_best_int');
    }
  });

  it('has the gzip signature in the language files, as the engine expects (gzip: true)', () => {
    for (const asset of assets.filter((entry) => entry.url.startsWith('lang/'))) {
      const head = readFileSync(asset.source).subarray(0, 2);
      expect([...head]).toEqual([0x1f, 0x8b]);
    }
  });
});

describe('ocrAssetsPlugin', () => {
  it('writes every file under ocr/ in a build', () => {
    const plugin = ocrAssetsPlugin();
    const emitted: string[] = [];
    const generate = plugin.generateBundle;
    if (typeof generate !== 'function') {
      throw new Error('generateBundle missing');
    }
    void generate.call(
      { emitFile: (file: { fileName?: string }) => emitted.push(file.fileName ?? '') } as never,
      {} as never,
      {} as never,
      false,
    );
    expect(emitted).toHaveLength(6);
    expect(emitted.every((name) => name.startsWith('ocr/'))).toBe(true);
    expect(emitted).toContain('ocr/lang/pol.traineddata.gz');
  });

  it('serves the files in the dev server under the base path, and nothing else', () => {
    const plugin = ocrAssetsPlugin();
    const configResolved = plugin.configResolved;
    if (typeof configResolved === 'function') {
      void configResolved.call({} as never, { base: '/pdf-insight/' } as never);
    }
    let handler: (request: { url?: string }, response: unknown, next: () => void) => void = () =>
      undefined;
    const configureServer = plugin.configureServer;
    if (typeof configureServer !== 'function') {
      throw new Error('configureServer missing');
    }
    void configureServer.call(
      {} as never,
      {
        middlewares: { use: (fn: typeof handler) => (handler = fn) },
      } as never,
    );

    const headers: Record<string, string> = {};
    let body: unknown = null;
    const response = {
      setHeader: (name: string, value: string) => (headers[name] = value),
      end: (data: unknown) => (body = data),
    };
    handler({ url: '/pdf-insight/ocr/worker.min.js?v=1' }, response, () => undefined);
    expect(headers['Content-Type']).toBe('text/javascript');
    expect(Buffer.isBuffer(body)).toBe(true);

    const next = vi.fn();
    handler({ url: '/pdf-insight/ocr/../package.json' }, response, next);
    handler({ url: '/pdf-insight/index.html' }, response, next);
    expect(next).toHaveBeenCalledTimes(2);
  });
});
