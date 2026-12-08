// Display helpers. Pure functions: they only turn already validated result data into Polish text.

import type { DOCUMENT_TYPES } from './schema.ts';

const TYPE_LABELS: Record<(typeof DOCUMENT_TYPES)[number], string> = {
  faktura: 'Faktura',
  umowa: 'Umowa',
  oferta: 'Oferta',
  raport: 'Raport',
  inne: 'Inny dokument',
};

export function documentTypeLabel(type: (typeof DOCUMENT_TYPES)[number]): string {
  return TYPE_LABELS[type];
}

export function formatAmount(value: number, currency: string): string {
  try {
    return new Intl.NumberFormat('pl-PL', { style: 'currency', currency }).format(value);
  } catch {
    return `${new Intl.NumberFormat('pl-PL').format(value)} ${currency}`;
  }
}

/** `2026-03-12` → `12 marca 2026`. The input is already validated as a real calendar date. */
export function formatDate(iso: string): string {
  const [year, month, day] = iso.split('-').map(Number);
  if (year === undefined || month === undefined || day === undefined) {
    return iso;
  }
  return new Intl.DateTimeFormat('pl-PL', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(year, month - 1, day)));
}

/** `2026-12-08T10:00:00Z` → `8 grudnia 2026, 11:00` in the time zone of the browser. */
export function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return new Intl.DateTimeFormat('pl-PL', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function formatLanguage(code: string): string {
  try {
    return new Intl.DisplayNames(['pl'], { type: 'language' }).of(code) ?? code;
  } catch {
    return code;
  }
}

/** `umowa serwisowa.PDF` → `umowa_serwisowa.json`: safe for every file system. */
export function jsonFileName(fileName: string): string {
  const base = fileName.replace(/\.pdf$/i, '').replace(/[^\p{L}\p{N}._-]+/gu, '_');
  const trimmed = base.replace(/^[._]+|_+$/g, '');
  return `${trimmed === '' ? 'wynik' : trimmed}.json`;
}

export function formatPages(pages: readonly number[]): string {
  return `${pages.length === 1 ? 'strona' : 'strony'} ${pages.join(', ')}`;
}
