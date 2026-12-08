import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

// GitHub Pages serves the app under /pdf-insight/, so every asset path needs this prefix.
export default defineConfig({
  base: '/pdf-insight/',
  plugins: [react()],
  test: {
    environment: 'jsdom',
  },
});
