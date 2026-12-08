// The files the OCR engine needs, copied from the npm packages into `<base>/ocr/` of the site, so
// that nothing is fetched from a CDN (docs/adr/0013-ocr-w-przegladarce.md). During `npm run dev`
// the same files are served by the dev server; in a build they are written to `dist/ocr/`.

import { readFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import type { Plugin } from 'vite';

export interface OcrAsset {
  /** Path under `ocr/` in the site. */
  url: string;
  /** Absolute path of the file in node_modules. */
  source: string;
}

const require = createRequire(import.meta.url);

function packageDir(name: string): string {
  return dirname(require.resolve(`${name}/package.json`));
}

/**
 * Worker, the three LSTM builds of the core (the engine picks the one the browser supports:
 * relaxed SIMD, SIMD or plain) and the quantised "best" models of the two languages.
 */
export function ocrAssets(): OcrAsset[] {
  const tesseract = packageDir('tesseract.js');
  const core = packageDir('tesseract.js-core');
  const assets: OcrAsset[] = [
    { url: 'worker.min.js', source: join(tesseract, 'dist', 'worker.min.js') },
  ];
  for (const build of [
    'tesseract-core-relaxedsimd-lstm.wasm.js',
    'tesseract-core-simd-lstm.wasm.js',
    'tesseract-core-lstm.wasm.js',
  ]) {
    assets.push({ url: `core/${build}`, source: join(core, build) });
  }
  for (const language of ['pol', 'eng']) {
    const data = packageDir(`@tesseract.js-data/${language}`);
    assets.push({
      url: `lang/${language}.traineddata.gz`,
      source: join(data, '4.0.0_best_int', `${language}.traineddata.gz`),
    });
  }
  return assets;
}

export function ocrAssetsPlugin(): Plugin {
  let base = '/';
  return {
    name: 'pdf-insight-ocr-assets',
    configResolved(config) {
      base = config.base;
    },
    configureServer(server) {
      const files = new Map(ocrAssets().map((asset) => [`${base}ocr/${asset.url}`, asset.source]));
      server.middlewares.use((request, response, next) => {
        const source = files.get((request.url ?? '').split('?')[0] ?? '');
        if (source === undefined || !existsSync(source)) {
          next();
          return;
        }
        response.setHeader(
          'Content-Type',
          source.endsWith('.js') ? 'text/javascript' : 'application/gzip',
        );
        response.end(readFileSync(source));
      });
    },
    generateBundle() {
      for (const asset of ocrAssets()) {
        this.emitFile({
          type: 'asset',
          fileName: `ocr/${asset.url}`,
          source: readFileSync(asset.source),
        });
      }
    },
  };
}
