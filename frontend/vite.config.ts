import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';
import { cspPlugin } from './build/csp.ts';
import { ocrAssetsPlugin } from './build/ocr-assets.ts';

// GitHub Pages serves the app under /pdf-insight/, so every asset path needs this prefix.
export default defineConfig({
  base: '/pdf-insight/',
  plugins: [react(), cspPlugin(), ocrAssetsPlugin()],
  test: {
    environment: 'jsdom',
  },
});
