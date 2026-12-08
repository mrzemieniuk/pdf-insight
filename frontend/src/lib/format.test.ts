import { describe, expect, it } from 'vitest';
import {
  documentTypeLabel,
  formatAmount,
  formatDate,
  formatLanguage,
  formatPages,
  jsonFileName,
} from './format.ts';

const NBSP = /\s/u;

describe('format', () => {
  it('formats an amount with its currency, in Polish', () => {
    const text = formatAmount(12500, 'PLN');
    expect(text.replace(NBSP, ' ')).toContain('12 500,00');
    expect(text).toContain('zł');
  });

  it('does not distort an amount of an unusual currency code', () => {
    expect(formatAmount(1.5, 'XYZ')).toContain('XYZ');
  });

  it('formats an ISO date without shifting the day by a time zone', () => {
    expect(formatDate('2026-03-12')).toBe('12 marca 2026');
    expect(formatDate('2026-01-01')).toBe('1 stycznia 2026');
  });

  it('names the language, and falls back to the code', () => {
    expect(formatLanguage('pl')).toBe('polski');
    expect(formatLanguage('zz')).toBeTruthy();
  });

  it('labels every document type', () => {
    expect(documentTypeLabel('umowa')).toBe('Umowa');
    expect(documentTypeLabel('inne')).toBe('Inny dokument');
  });

  it('builds a safe .json file name from the PDF name', () => {
    expect(jsonFileName('umowa serwisowa.PDF')).toBe('umowa_serwisowa.json');
    expect(jsonFileName('../../etc/passwd.pdf')).toBe('etc_passwd.json');
    expect(jsonFileName('Faktura_zaliczkowa-14.2026.pdf')).toBe('Faktura_zaliczkowa-14.2026.json');
    expect(jsonFileName('.pdf')).toBe('wynik.json');
    expect(jsonFileName('żółć.pdf')).toBe('żółć.json');
  });

  it('writes page numbers in the right number', () => {
    expect(formatPages([4])).toBe('strona 4');
    expect(formatPages([4, 11])).toBe('strony 4, 11');
  });
});
