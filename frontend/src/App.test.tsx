import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import axe from 'axe-core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App.tsx';
import { analyzePages } from './api/analyze.ts';
import { ApiError, ExtractionError } from './lib/errors.ts';
import { extractPdf, type ExtractionResult } from './lib/pdf.ts';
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

const EXTRACTED: ExtractionResult = {
  pages: [
    { number: 1, text: 'Pierwsza strona.' },
    { number: 2, text: '' },
  ],
  emptyPages: [2],
  charCount: 16,
  ocrPages: [],
  ocrFailedPages: [],
  ocrSkippedPages: [],
};

const PDF = new File(['%PDF-1.4'], 'umowa.pdf', { type: 'application/pdf' });

function fileInput(container: HTMLElement): HTMLInputElement {
  const input = container.querySelector('input[type="file"]');
  if (!(input instanceof HTMLInputElement)) {
    throw new Error('file input not found');
  }
  return input;
}

function choose(container: HTMLElement, file: File = PDF): void {
  fireEvent.change(fileInput(container), { target: { files: [file] } });
}

async function accessibilityViolations(container: HTMLElement): Promise<string[]> {
  const outcome = await axe.run(container, {
    // jsdom has no layout, so colour contrast is checked by the palette, not here.
    rules: { 'color-contrast': { enabled: false } },
  });
  return outcome.violations.map((violation) => `${violation.id}: ${violation.help}`);
}

describe('App', () => {
  beforeEach(() => {
    localStorage.clear();
    extract.mockReset();
    analyze.mockReset();
    extract.mockResolvedValue(EXTRACTED);
    analyze.mockResolvedValue(FULL);
  });

  // Vitest has no globals here, so Testing Library does not clean up on its own.
  afterEach(() => {
    cleanup();
  });

  describe('empty state', () => {
    it('shows the heading, the upload control and the notice about the AI service', () => {
      const { container } = render(<App />);
      expect(screen.getByRole('heading', { level: 1, name: 'PDF Insight' })).toBeDefined();
      expect(fileInput(container).accept).toContain('pdf');
      expect(screen.getByText(/tekst dokumentu jest wysyłany/)).toBeDefined();
      expect(screen.getByText(/Google Vertex AI/)).toBeDefined();
    });

    it('has a labelled file control that the keyboard can reach', () => {
      const { container } = render(<App />);
      const input = fileInput(container);
      expect(input.tabIndex).toBeGreaterThanOrEqual(0);
      expect(input.closest('label')?.textContent).toContain('Przeciągnij plik PDF');
    });

    it('has no accessibility violations', async () => {
      const { container } = render(<App />);
      expect(await accessibilityViolations(container)).toEqual([]);
    });

    it('takes a dropped file', async () => {
      render(<App />);
      const zone = screen.getByText('Przeciągnij plik PDF tutaj').closest('label');
      if (zone === null) {
        throw new Error('drop zone not found');
      }
      fireEvent.dragOver(zone);
      expect(zone.className).toContain('dropzone-active');
      fireEvent.drop(zone, { dataTransfer: { files: [PDF] } });
      expect(await screen.findByRole('heading', { name: /Umowa ramowa/ })).toBeDefined();
      expect(extract).toHaveBeenCalledTimes(1);
    });
  });

  describe('flow', () => {
    it('shows reading progress, then the analysis, then the result', async () => {
      let release: (result: ExtractionResult) => void = () => undefined;
      extract.mockImplementation((_file, options) => {
        options?.onProgress?.(1, 2);
        return new Promise((resolve) => (release = resolve));
      });
      const { container } = render(<App />);
      choose(container);
      expect(await screen.findByText('Odczytuję tekst: strona 1 z 2')).toBeDefined();

      let finishAnalysis: (result: AnalysisResult) => void = () => undefined;
      analyze.mockReturnValue(new Promise((resolve) => (finishAnalysis = resolve)));
      await act(async () => {
        release(EXTRACTED);
        await Promise.resolve();
      });
      expect(await screen.findByText(/Analizuję dokument/)).toBeDefined();

      await act(async () => {
        finishAnalysis(FULL);
        await Promise.resolve();
      });
      expect(
        await screen.findByRole('heading', { name: /Umowa ramowa nr 14\/2026/ }),
      ).toBeDefined();
    });

    it('sends every page, empty ones included, with the name of the file', async () => {
      const { container } = render(<App />);
      choose(container);
      await screen.findByRole('heading', { name: /Umowa ramowa/ });
      expect(analyze).toHaveBeenCalledWith('umowa.pdf', [
        { number: 1, text: 'Pierwsza strona.' },
        { number: 2, text: '' },
      ]);
    });

    it('moves focus to the result', async () => {
      const { container } = render(<App />);
      choose(container);
      const heading = await screen.findByRole('heading', { name: /Umowa ramowa/ });
      await waitFor(() => expect(document.activeElement).toBe(heading));
    });

    it('goes back to the empty state for another document', async () => {
      const { container } = render(<App />);
      choose(container);
      await screen.findByRole('heading', { name: /Umowa ramowa/ });
      fireEvent.click(screen.getByRole('button', { name: 'Analizuj inny dokument' }));
      expect(fileInput(container)).toBeDefined();
      expect(screen.queryByText('Podsumowanie')).toBeNull();
    });

    it('does not call the backend for a document without any text', async () => {
      extract.mockResolvedValue({
        pages: [{ number: 1, text: '' }],
        emptyPages: [1],
        charCount: 0,
        ocrPages: [],
        ocrFailedPages: [],
        ocrSkippedPages: [],
      });
      const { container } = render(<App />);
      choose(container);
      expect(await screen.findByText(/nie udało się odczytać żadnego tekstu/)).toBeDefined();
      expect(analyze).not.toHaveBeenCalled();
    });
  });

  describe('OCR of scans', () => {
    const SCANNED: ExtractionResult = {
      pages: [
        { number: 1, text: 'Pierwsza strona.' },
        { number: 2, text: 'Abonament 13 100 zł' },
      ],
      emptyPages: [],
      charCount: 35,
      ocrPages: [2],
      ocrFailedPages: [],
      ocrSkippedPages: [],
    };

    it('asks for OCR and tells the user that the images stay in the browser', () => {
      render(<App />);
      expect(screen.getByText(/rozpoznawane w Twojej przeglądarce \(OCR\)/)).toBeDefined();
      expect(screen.getByText(/ich obrazy nie są nigdzie wysyłane/)).toBeDefined();
    });

    it('passes the OCR option to the extraction', async () => {
      extract.mockResolvedValue(SCANNED);
      const { container } = render(<App />);
      choose(container);
      await screen.findByRole('heading', { name: /Umowa ramowa/ });
      expect(extract.mock.calls[0]?.[1]?.ocr).toBeDefined();
    });

    it('shows the download of the OCR module, then the page being read', async () => {
      let finish: (result: ExtractionResult) => void = () => undefined;
      extract.mockImplementation((_file, options) => {
        options?.onProgress?.(3, 3);
        options?.ocr?.onStatus?.({ phase: 'loading', progress: 0.5 });
        return new Promise((resolve) => (finish = resolve));
      });
      const { container } = render(<App />);
      choose(container);
      expect(await screen.findByText(/Pobieram moduł rozpoznawania tekstu \(OCR\)/)).toBeDefined();
      expect(screen.getByText(/50%/)).toBeDefined();
      expect(await accessibilityViolations(container)).toEqual([]);

      act(() => {
        extract.mock.calls[0]?.[1]?.ocr?.onStatus?.({ phase: 'recognizing', done: 0, total: 2 });
      });
      expect(
        await screen.findByText(/Rozpoznaję tekst na skanowanych stronach \(OCR\): 1 z 2/),
      ).toBeDefined();
      await act(async () => {
        finish(SCANNED);
        await Promise.resolve();
      });
      await screen.findByRole('heading', { name: /Umowa ramowa/ });
    });

    it('marks only the pages read by OCR when it sends the text', async () => {
      extract.mockResolvedValue(SCANNED);
      const { container } = render(<App />);
      choose(container);
      await screen.findByRole('heading', { name: /Umowa ramowa/ });
      expect(analyze).toHaveBeenCalledWith('umowa.pdf', [
        { number: 1, text: 'Pierwsza strona.' },
        { number: 2, text: 'Abonament 13 100 zł', ocr: true },
      ]);
    });

    it('describes the OCR warning in Polish, with the page', async () => {
      extract.mockResolvedValue(SCANNED);
      analyze.mockResolvedValue({ ...FULL, warnings: [{ code: 'OCR_USED', pages: [2] }] });
      const { container } = render(<App />);
      choose(container);
      const section = (await screen.findByRole('heading', { name: 'Uwagi do wyniku' })).closest(
        'section',
      );
      expect(section?.textContent).toContain('rozpoznany z obrazu (OCR)');
      expect(section?.textContent).toContain('strona 2');
    });

    it('does not call the backend when OCR found nothing either', async () => {
      extract.mockResolvedValue({
        pages: [{ number: 1, text: '' }],
        emptyPages: [1],
        charCount: 0,
        ocrPages: [],
        ocrFailedPages: [1],
        ocrSkippedPages: [],
      });
      const { container } = render(<App />);
      choose(container);
      expect(await screen.findByText(/nie udało się odczytać żadnego tekstu/)).toBeDefined();
      expect(analyze).not.toHaveBeenCalled();
    });
  });

  describe('errors', () => {
    it('shows a Polish message for an extraction error and offers a new attempt', async () => {
      extract.mockRejectedValueOnce(new ExtractionError('PDF_PASSWORD_PROTECTED'));
      const { container } = render(<App />);
      choose(container);
      const alert = await screen.findByRole('alert');
      expect(alert.textContent).toContain('chroniony hasłem');
      expect(alert.textContent).toContain('umowa.pdf');
      await waitFor(() => expect(document.activeElement?.id).toBe('error-title'));

      fireEvent.click(screen.getByRole('button', { name: 'Spróbuj ponownie' }));
      expect(await screen.findByRole('heading', { name: /Umowa ramowa/ })).toBeDefined();
      expect(extract).toHaveBeenCalledTimes(2);
    });

    it('retries a failed analysis without reading the file again', async () => {
      analyze.mockRejectedValueOnce(new ApiError('AI_TIMEOUT'));
      const { container } = render(<App />);
      choose(container);
      expect((await screen.findByRole('alert')).textContent).toContain('trwała zbyt długo');

      fireEvent.click(screen.getByRole('button', { name: 'Spróbuj ponownie' }));
      expect(await screen.findByRole('heading', { name: /Umowa ramowa/ })).toBeDefined();
      expect(extract).toHaveBeenCalledTimes(1);
      expect(analyze).toHaveBeenCalledTimes(2);
    });

    it('shows a general message for an unexpected failure', async () => {
      analyze.mockRejectedValueOnce(new Error('boom'));
      const { container } = render(<App />);
      choose(container);
      expect((await screen.findByRole('alert')).textContent).toContain(
        'Nie udało się odczytać tekstu',
      );
    });

    it('lets the user choose another file after an error', async () => {
      extract.mockRejectedValueOnce(new ExtractionError('NOT_A_PDF'));
      const { container } = render(<App />);
      choose(container);
      await screen.findByRole('alert');
      fireEvent.click(screen.getByRole('button', { name: 'Wybierz inny plik' }));
      expect(fileInput(container)).toBeDefined();
      expect(screen.queryByRole('alert')).toBeNull();
    });

    it('has no accessibility violations in the error state', async () => {
      extract.mockRejectedValueOnce(new ExtractionError('FILE_TOO_LARGE'));
      const { container } = render(<App />);
      choose(container);
      await screen.findByRole('alert');
      expect(await accessibilityViolations(container)).toEqual([]);
    });
  });

  describe('result', () => {
    async function showResult(result: AnalysisResult = FULL): Promise<HTMLElement> {
      analyze.mockResolvedValue(result);
      const { container } = render(<App />);
      choose(container);
      await screen.findByRole('heading', { name: 'Podsumowanie' });
      return container;
    }

    it('shows the summary, key points, entities, amounts, dates and keywords', async () => {
      await showResult();
      expect(screen.getByText(FULL.summary)).toBeDefined();
      for (const point of FULL.keyPoints) {
        expect(screen.getByText(point)).toBeDefined();
      }
      expect(screen.getByText('Kwadrat Software S.A.')).toBeDefined();
      expect(screen.getByText('Anna Kowalczyk')).toBeDefined();
      expect(screen.getAllByRole('columnheader', { name: 'Kwota' }).length).toBe(1);
      expect(screen.getAllByText('12 marca 2026').length).toBeGreaterThan(0);
      expect(screen.getByText('Umowa')).toBeDefined();
      expect(screen.getByText('polski')).toBeDefined();
    });

    it('describes the warnings in Polish, with their pages', async () => {
      await showResult();
      const section = screen.getByRole('heading', { name: 'Uwagi do wyniku' }).closest('section');
      expect(section?.textContent).toContain('polecenia skierowane do AI');
      expect(section?.textContent).toContain('strona 4');
      expect(section?.textContent).toContain('nie udało się odczytać tekstu');
    });

    it('shows an unknown warning code in a general way', async () => {
      await showResult({ ...FULL, warnings: [{ code: 'FROM_THE_FUTURE' }] });
      const section = screen.getByRole('heading', { name: 'Uwagi do wyniku' }).closest('section');
      expect(section?.textContent).toContain('kod nieznany');
      expect(section?.textContent).not.toContain('FROM_THE_FUTURE');
    });

    it('omits the warnings section when there are none, and says what is missing', async () => {
      await showResult({
        ...FULL,
        warnings: [],
        amounts: [],
        dates: [],
        keywords: [],
        entities: { organizations: [], people: [] },
        document: { ...FULL.document, title: null, date: null },
      });
      expect(screen.queryByRole('heading', { name: 'Uwagi do wyniku' })).toBeNull();
      expect(screen.getAllByText('Nie znaleziono.').length).toBe(4);
      expect(screen.getByRole('heading', { name: FULL.document.fileName, level: 2 })).toBeDefined();
      expect(screen.getByText('brak')).toBeDefined();
    });

    it('renders every text from the model as text, never as markup', async () => {
      const payload = '<img src=x onerror=alert(1)>';
      const container = await showResult({
        ...FULL,
        summary: payload,
        keyPoints: [payload, payload, payload],
        entities: { organizations: [payload], people: [payload] },
        amounts: [{ value: 1, currency: 'PLN', context: payload }],
        dates: [{ date: '2026-01-01', context: payload }],
        keywords: [payload],
        warnings: [{ code: 'UNVERIFIED_AMOUNT', detail: payload }],
        document: { ...FULL.document, title: payload, fileName: payload },
      });
      expect(container.querySelector('img')).toBeNull();
      expect(container.textContent).toContain(payload);
    });

    it('has no accessibility violations', async () => {
      const container = await showResult();
      expect(await accessibilityViolations(container)).toEqual([]);
    });
  });

  describe('JSON preview', () => {
    it('shows the full result as formatted JSON', async () => {
      analyze.mockResolvedValue(FULL);
      const { container } = render(<App />);
      choose(container);
      const preview = await screen.findByLabelText('Podgląd JSON');
      expect(JSON.parse(preview.textContent)).toEqual(JSON.parse(JSON.stringify(FULL)));
      expect(preview.tabIndex).toBe(0);
    });

    it('copies the JSON and says so', async () => {
      const writeText = vi.fn().mockResolvedValue(undefined);
      vi.stubGlobal('navigator', { clipboard: { writeText } });
      analyze.mockResolvedValue(FULL);
      const { container } = render(<App />);
      choose(container);
      fireEvent.click(await screen.findByRole('button', { name: 'Kopiuj JSON' }));
      expect(await screen.findByText('Skopiowano do schowka.')).toBeDefined();
      expect(JSON.parse(String(writeText.mock.calls[0]?.[0]))).toEqual(
        JSON.parse(JSON.stringify(FULL)),
      );
      vi.unstubAllGlobals();
    });

    it('says so when the clipboard is not available', async () => {
      vi.stubGlobal('navigator', {
        clipboard: { writeText: vi.fn().mockRejectedValue(new Error('denied')) },
      });
      analyze.mockResolvedValue(FULL);
      const { container } = render(<App />);
      choose(container);
      fireEvent.click(await screen.findByRole('button', { name: 'Kopiuj JSON' }));
      expect(await screen.findByText(/Nie udało się skopiować/)).toBeDefined();
      vi.unstubAllGlobals();
    });

    it('downloads a .json file named after the document', async () => {
      const createObjectURL = vi.fn().mockReturnValue('blob:test');
      const revokeObjectURL = vi.fn();
      vi.stubGlobal('URL', Object.assign(URL, { createObjectURL, revokeObjectURL }));
      const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {
        return undefined;
      });
      analyze.mockResolvedValue({
        ...FULL,
        document: { ...FULL.document, fileName: 'umowa serwisowa.pdf' },
      });
      const { container } = render(<App />);
      choose(container);
      fireEvent.click(await screen.findByRole('button', { name: 'Pobierz plik .json' }));
      expect(createObjectURL).toHaveBeenCalledTimes(1);
      const blob = createObjectURL.mock.calls[0]?.[0] as Blob;
      expect(blob.type).toBe('application/json');
      expect(click).toHaveBeenCalledTimes(1);
      const link = click.mock.contexts[0] as HTMLAnchorElement;
      expect(link.download).toBe('umowa_serwisowa.json');
      expect(revokeObjectURL).toHaveBeenCalledWith('blob:test');
      click.mockRestore();
      vi.unstubAllGlobals();
    });
  });
});
