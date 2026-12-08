import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ExtractionError } from '../lib/errors.ts';
import { extractPdf, type ExtractionResult } from '../lib/pdf.ts';
import ExtractionProbe from './ExtractionProbe.tsx';

vi.mock('../lib/pdf.ts', () => ({ extractPdf: vi.fn() }));

const extract = vi.mocked(extractPdf);

const RESULT: ExtractionResult = {
  pages: [
    { number: 1, text: 'Pierwsza strona umowy.' },
    { number: 2, text: '' },
    { number: 3, text: '<img src=x onerror=alert(1)> trzecia' },
  ],
  emptyPages: [2],
  charCount: 59,
};

function choose(file: File): void {
  fireEvent.change(screen.getByLabelText('Wybierz plik PDF'), { target: { files: [file] } });
}

const PDF = new File(['%PDF-1.4'], 'umowa.pdf', { type: 'application/pdf' });

describe('ExtractionProbe', () => {
  beforeEach(() => {
    extract.mockReset();
  });

  // Vitest has no globals here, so Testing Library does not clean up on its own.
  afterEach(() => {
    cleanup();
  });

  it('starts empty and accepts PDF files', () => {
    render(<ExtractionProbe />);
    const input = screen.getByLabelText('Wybierz plik PDF');
    expect(input.getAttribute('accept')).toContain('pdf');
    expect(screen.queryByTestId('probe-text')).toBeNull();
  });

  it('shows progress and then the summary of the document', async () => {
    extract.mockImplementation((_file, options) => {
      options?.onProgress?.(1, 3);
      return Promise.resolve(RESULT);
    });
    render(<ExtractionProbe />);
    choose(PDF);
    expect(await screen.findByText('Liczba stron: 3')).toBeDefined();
    expect(screen.getByText(/Strony bez tekstu:/).textContent).toContain('2');
    expect(screen.getByText('Liczba znaków: 59')).toBeDefined();
    expect(screen.getByTestId('probe-text').textContent).toBe('Pierwsza strona umowy.');
  });

  it('shows the text of the page that is chosen, and says so for an empty page', async () => {
    extract.mockResolvedValue(RESULT);
    render(<ExtractionProbe />);
    choose(PDF);
    await screen.findByText('Liczba stron: 3');
    fireEvent.change(screen.getByLabelText('Podgląd strony'), { target: { value: '2' } });
    expect(screen.getByTestId('probe-text').textContent).toBe('(brak tekstu na tej stronie)');
  });

  it('renders text from the document as text, never as markup', async () => {
    extract.mockResolvedValue(RESULT);
    const { container } = render(<ExtractionProbe />);
    choose(PDF);
    await screen.findByText('Liczba stron: 3');
    fireEvent.change(screen.getByLabelText('Podgląd strony'), { target: { value: '3' } });
    expect(screen.getByTestId('probe-text').textContent).toContain('<img src=x onerror=alert(1)>');
    expect(container.querySelector('img')).toBeNull();
  });

  it('shows the Polish message for a known error and nothing from the document', async () => {
    extract.mockRejectedValue(new ExtractionError('PDF_PASSWORD_PROTECTED'));
    render(<ExtractionProbe />);
    choose(PDF);
    const message = await screen.findByText(/chroniony hasłem/);
    expect(screen.getByRole('status').contains(message)).toBe(true);
    expect(screen.queryByTestId('probe-text')).toBeNull();
  });

  it('shows a general message for an unexpected failure', async () => {
    extract.mockRejectedValue(new Error('boom'));
    render(<ExtractionProbe />);
    choose(PDF);
    const message = await screen.findByText(/Nie udało się odczytać tekstu/);
    expect(screen.getByRole('status').contains(message)).toBe(true);
  });

  it('ignores the result of a file that is no longer the chosen one', async () => {
    let finishFirst: (result: ExtractionResult) => void = () => undefined;
    extract
      .mockImplementationOnce(() => new Promise((resolve) => (finishFirst = resolve)))
      .mockResolvedValueOnce({
        pages: [{ number: 1, text: 'drugi plik' }],
        emptyPages: [],
        charCount: 10,
      });
    render(<ExtractionProbe />);
    choose(PDF);
    choose(new File(['%PDF-1.4'], 'drugi.pdf'));
    await waitFor(() => expect(screen.getByTestId('probe-text').textContent).toBe('drugi plik'));
    finishFirst(RESULT);
    await Promise.resolve();
    expect(screen.getByTestId('probe-text').textContent).toBe('drugi plik');
  });
});
