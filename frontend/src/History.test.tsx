import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import axe from 'axe-core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App.tsx';
import { analyzePages } from './api/analyze.ts';
import { HISTORY_KEY, loadHistory } from './lib/history.ts';
import { extractPdf } from './lib/pdf.ts';
import { analysisResultSchema, type AnalysisResult } from './lib/schema.ts';

vi.mock('./lib/pdf.ts', () => ({ extractPdf: vi.fn() }));
vi.mock('./api/analyze.ts', () => ({ analyzePages: vi.fn() }));

const extract = vi.mocked(extractPdf);
const analyze = vi.mocked(analyzePages);

const fixtures = import.meta.glob<unknown>(
  '../../fixtures/results/valid/full-contract-with-warnings.json',
  { eager: true, import: 'default' },
);
const FULL: AnalysisResult = analysisResultSchema.parse(Object.values(fixtures)[0]);

function titled(title: string, fileName = 'umowa.pdf'): AnalysisResult {
  return { ...FULL, document: { ...FULL.document, title, fileName } };
}

function fileInput(container: HTMLElement): HTMLInputElement {
  const input = container.querySelector('input[type="file"]');
  if (!(input instanceof HTMLInputElement)) {
    throw new Error('file input not found');
  }
  return input;
}

async function analyseFile(container: HTMLElement, result: AnalysisResult): Promise<void> {
  analyze.mockResolvedValueOnce(result);
  const file = new File(['%PDF-1.4'], result.document.fileName, { type: 'application/pdf' });
  fireEvent.change(fileInput(container), { target: { files: [file] } });
  await screen.findByRole('heading', { name: 'Podsumowanie' });
  fireEvent.click(screen.getByRole('button', { name: 'Analizuj inny dokument' }));
}

async function violations(container: HTMLElement): Promise<string[]> {
  const outcome = await axe.run(container, { rules: { 'color-contrast': { enabled: false } } });
  return outcome.violations.map((violation) => `${violation.id}: ${violation.help}`);
}

describe('history in the app', () => {
  beforeEach(() => {
    localStorage.clear();
    extract.mockReset();
    analyze.mockReset();
    extract.mockResolvedValue({
      pages: [{ number: 1, text: 'Tekst.' }],
      emptyPages: [],
      charCount: 6,
      ocrPages: [],
      ocrFailedPages: [],
      ocrSkippedPages: [],
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('shows no history section before the first analysis', () => {
    render(<App />);
    expect(screen.queryByRole('heading', { name: 'Ostatnie analizy' })).toBeNull();
  });

  it('saves a finished analysis and lists it when the user comes back', async () => {
    const { container } = render(<App />);
    await analyseFile(container, titled('Umowa A'));
    const list = screen.getByRole('list');
    expect(within(list).getByText('Umowa A')).toBeDefined();
    expect(loadHistory()).toHaveLength(1);
    expect(screen.getByText(/tylko w tej przeglądarce/)).toBeDefined();
  });

  it('lists the newest analysis first', async () => {
    const { container } = render(<App />);
    await analyseFile(container, titled('Pierwsza'));
    await analyseFile(container, titled('Druga'));
    const names = screen
      .getAllByRole('button', { name: /^(Pierwsza|Druga)/ })
      .map((button) => button.textContent ?? '');
    expect(names[0]).toContain('Druga');
    expect(names[1]).toContain('Pierwsza');
  });

  it('opens an entry without calling the backend or reading a file', async () => {
    const { container } = render(<App />);
    await analyseFile(container, titled('Umowa A'));
    expect(analyze).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: /^Umowa A/ }));
    expect(await screen.findByRole('heading', { name: 'Podsumowanie' })).toBeDefined();
    expect(screen.getByText(FULL.summary)).toBeDefined();
    expect(analyze).toHaveBeenCalledTimes(1);
    expect(extract).toHaveBeenCalledTimes(1);
    // An opened entry is not saved a second time.
    expect(loadHistory()).toHaveLength(1);
    expect(screen.queryByText(/Nie udało się zapisać/)).toBeNull();
  });

  it('restores the history after the page is loaded again', async () => {
    const first = render(<App />);
    await analyseFile(first.container, titled('Umowa A'));
    first.unmount();
    render(<App />);
    expect(screen.getByRole('button', { name: /^Umowa A/ })).toBeDefined();
  });

  it('removes one entry and moves the focus to the history heading', async () => {
    const { container } = render(<App />);
    await analyseFile(container, titled('Pierwsza'));
    await analyseFile(container, titled('Druga'));
    fireEvent.click(screen.getByRole('button', { name: 'Usuń z historii: Druga' }));
    expect(screen.queryByRole('button', { name: /^Druga/ })).toBeNull();
    expect(screen.getByRole('button', { name: /^Pierwsza/ })).toBeDefined();
    expect(loadHistory()).toHaveLength(1);
    await waitFor(() => expect(document.activeElement?.id).toBe('history-title'));
  });

  it('asks before it clears everything, and can be cancelled', async () => {
    const { container } = render(<App />);
    await analyseFile(container, titled('Umowa A'));
    fireEvent.click(screen.getByRole('button', { name: 'Wyczyść historię' }));
    expect(screen.getByText('Usunąć całą historię?')).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Anuluj' }));
    expect(loadHistory()).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Wyczyść historię' }));
    fireEvent.click(screen.getByRole('button', { name: 'Tak, usuń' }));
    expect(loadHistory()).toEqual([]);
    expect(screen.queryByRole('heading', { name: 'Ostatnie analizy' })).toBeNull();
    await waitFor(() => expect(document.activeElement?.id).toBe('upload-title'));
  });

  it('skips a broken entry in the storage and still shows the good ones', async () => {
    const first = render(<App />);
    await analyseFile(first.container, titled('Dobry'));
    first.unmount();
    const good: unknown = JSON.parse(localStorage.getItem(HISTORY_KEY) ?? '[]');
    localStorage.setItem(HISTORY_KEY, JSON.stringify([{ id: 'x', result: 1 }, ...(good as [])]));
    render(<App />);
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
    expect(screen.getByRole('button', { name: /^Dobry/ })).toBeDefined();
  });

  it('tells the user when the analysis could not be saved, and still shows the result', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    analyze.mockResolvedValueOnce(FULL);
    const { container } = render(<App />);
    fireEvent.change(fileInput(container), {
      target: { files: [new File(['%PDF-1.4'], 'a.pdf')] },
    });
    expect(await screen.findByText(/Nie udało się zapisać tej analizy/)).toBeDefined();
    expect(screen.getByText(FULL.summary)).toBeDefined();
  });

  it('works when the storage is not available at all', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('denied', 'SecurityError');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('denied', 'SecurityError');
    });
    analyze.mockResolvedValueOnce(FULL);
    const { container } = render(<App />);
    expect(screen.queryByRole('heading', { name: 'Ostatnie analizy' })).toBeNull();
    fireEvent.change(fileInput(container), {
      target: { files: [new File(['%PDF-1.4'], 'a.pdf')] },
    });
    expect(await screen.findByText(FULL.summary)).toBeDefined();
  });

  it('shows titles and file names from the storage as text, never as markup', async () => {
    const payload = '<img src=x onerror=alert(1)>';
    const first = render(<App />);
    await analyseFile(first.container, titled(payload, payload));
    first.unmount();
    const { container } = render(<App />);
    expect(container.querySelector('img')).toBeNull();
    expect(container.textContent).toContain(payload);
  });

  it('has no accessibility violations with a history, and with the confirmation open', async () => {
    const { container } = render(<App />);
    await analyseFile(container, titled('Umowa A'));
    expect(await violations(container)).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Wyczyść historię' }));
    expect(await violations(container)).toEqual([]);
  });
});
