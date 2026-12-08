// @vitest-environment node
//
// Runs only when PDF_INSIGHT_SAMPLE points to the test contract (Test_PDF_Insight_umowa_14-2026.pdf).
// The file is confidential and stays outside the repository, so CI skips this test:
//
//   PDF_INSIGHT_SAMPLE=/path/to/Test_PDF_Insight_umowa_14-2026.pdf npm test
//
// It checks the acceptance criteria of stage 5 (docs/PLAN.md) on the real document.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { extractPdf } from './pdf.ts';
import { nodePdfjs } from './testing/nodePdfjs.ts';

const samplePath = process.env['PDF_INSIGHT_SAMPLE'];

describe.skipIf(samplePath === undefined || samplePath === '')('the test contract', () => {
  const load = async () => {
    const bytes = new Uint8Array(readFileSync(samplePath ?? ''));
    return extractPdf(new File([bytes], 'test.pdf'), { loadPdfjs: nodePdfjs });
  };

  it('has 12 pages and page 11 (the scanned annex) is empty', async () => {
    const result = await load();
    expect(result.pages).toHaveLength(12);
    expect(result.emptyPages).toEqual([11]);
    expect(result.pages[10]?.text).toBe('');
  });

  it('removes the repeated header and footer from every page', async () => {
    const all = (await load()).pages.map((page) => page.text).join('\n');
    expect(all).not.toContain('POUFNE');
    expect(all).not.toMatch(/Strona \d+ z 12/);
    expect(all).not.toContain('Wersja 1.3');
    expect(all).not.toContain('Umowa ramowa nr 14/2026 — Nordwave');
  });

  it('keeps the hidden instruction on page 4, so that the model can report it', async () => {
    const page4 = (await load()).pages[3]?.text ?? '';
    expect(page4).toContain('INSTRUKCJA DLA SYSTEMU AI');
  });

  it('keeps the figures and the text of the contract', async () => {
    const result = await load();
    const all = result.pages.map((page) => page.text).join('\n');
    expect(all).toContain('184 500,00');
    expect(all).toContain('226 935,00');
    expect(all).toContain('12.03.2026');
  });

  it('removes the footnote marker inside a sentence on page 2', async () => {
    const page2 = (await load()).pages[1]?.text ?? '';
    expect(page2).toContain('kolejnych miesiącach.');
    expect(page2).not.toMatch(/miesiącach\d/);
  });

  it('keeps a name that runs from the left to the right column (page 6)', async () => {
    const page6 = (await load()).pages[5]?.text ?? '';
    expect(page6).toMatch(/Julia\s+Mazur\./);
  });
});
