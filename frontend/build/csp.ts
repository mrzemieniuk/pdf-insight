// Content-Security-Policy for the built page. GitHub Pages cannot send headers, so the policy is
// a <meta> tag added at build time (ADR 0009). It needs the address of the API, which is why it is
// generated and not written by hand into index.html.

import type { Plugin } from 'vite';

/** The origin of the API: `https://` only; plain `http://` is accepted for localhost alone. */
export function apiOrigin(raw: string | undefined): string {
  if (raw === undefined || raw.trim() === '') {
    throw new Error('VITE_API_URL is not set. The build needs the address of the backend.');
  }
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error('VITE_API_URL is not a valid URL.');
  }
  const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) {
    throw new Error('VITE_API_URL must be an https:// address (http:// only for localhost).');
  }
  return url.origin;
}

export function buildCsp(origin: string): string {
  return [
    "default-src 'none'",
    "script-src 'self'",
    "worker-src 'self'",
    "style-src 'self'",
    "img-src 'self' data:",
    `connect-src 'self' ${origin}`,
    "base-uri 'none'",
    "form-action 'none'",
  ].join('; ');
}

export function cspPlugin(): Plugin {
  let policy = '';
  return {
    name: 'pdf-insight-csp',
    configResolved(config) {
      // Only a real build is closed; the dev server needs inline scripts for hot reload.
      if (config.command === 'build') {
        const raw: unknown = config.env['VITE_API_URL'];
        policy = buildCsp(apiOrigin(typeof raw === 'string' ? raw : undefined));
      }
    },
    transformIndexHtml() {
      if (policy === '') {
        return [];
      }
      return [
        {
          tag: 'meta',
          attrs: { 'http-equiv': 'Content-Security-Policy', content: policy },
          injectTo: 'head-prepend',
        },
      ];
    },
  };
}
