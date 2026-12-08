// TEMPORARY (stage 5): a bare form to check text extraction in a real browser, above all that the
// pdf.js worker loads under the /pdf-insight/ base. Stage 6 replaces it with the real interface.

import { useRef, useState, type ChangeEvent } from 'react';
import { isExtractionError } from '../lib/errors.ts';
import { EXTRACTION_MESSAGES } from '../lib/messages.ts';
import { extractPdf, type ExtractionResult } from '../lib/pdf.ts';

type ProbeState =
  | { kind: 'idle' }
  | { kind: 'working'; done: number; total: number }
  | { kind: 'done'; result: ExtractionResult }
  | { kind: 'error'; message: string };

export default function ExtractionProbe() {
  const [state, setState] = useState<ProbeState>({ kind: 'idle' });
  const [pageNumber, setPageNumber] = useState(1);
  // Only the latest chosen file may update the screen.
  const latest = useRef(0);

  async function handleChange(event: ChangeEvent<HTMLInputElement>): Promise<void> {
    const file = event.target.files?.[0];
    if (file === undefined) {
      return;
    }
    latest.current += 1;
    const mine = latest.current;
    setPageNumber(1);
    setState({ kind: 'working', done: 0, total: 0 });
    try {
      const result = await extractPdf(file, {
        onProgress: (done, total) => {
          if (latest.current === mine) {
            setState({ kind: 'working', done, total });
          }
        },
      });
      if (latest.current === mine) {
        setState({ kind: 'done', result });
      }
    } catch (error) {
      if (latest.current === mine) {
        const code = isExtractionError(error) ? error.code : 'EXTRACTION_FAILED';
        setState({ kind: 'error', message: EXTRACTION_MESSAGES[code] });
      }
    }
  }

  const page = state.kind === 'done' ? state.result.pages[pageNumber - 1] : undefined;

  return (
    <section className="probe" aria-labelledby="probe-title">
      <h2 id="probe-title">Tymczasowy odczyt PDF (Etap 5)</h2>
      <p className="muted">
        Sprawdza odczyt tekstu w przeglądarce. Plik nie jest nigdzie wysyłany.
      </p>

      <label htmlFor="probe-file">Wybierz plik PDF</label>
      <input
        id="probe-file"
        type="file"
        accept="application/pdf,.pdf"
        onChange={(event) => void handleChange(event)}
      />

      <div role="status" aria-live="polite">
        {state.kind === 'working' && (
          <p>
            Odczytuję dokument
            {state.total > 0 ? `: strona ${String(state.done)} z ${String(state.total)}` : '…'}
          </p>
        )}
        {state.kind === 'error' && <p className="error">{state.message}</p>}
      </div>

      {state.kind === 'done' && (
        <div>
          <ul>
            <li>Liczba stron: {state.result.pages.length}</li>
            <li>
              Strony bez tekstu:{' '}
              {state.result.emptyPages.length > 0 ? state.result.emptyPages.join(', ') : 'brak'}
            </li>
            <li>Liczba znaków: {state.result.charCount}</li>
          </ul>
          <label htmlFor="probe-page">Podgląd strony</label>
          <select
            id="probe-page"
            value={pageNumber}
            onChange={(event) => setPageNumber(Number(event.target.value))}
          >
            {state.result.pages.map((entry) => (
              <option key={entry.number} value={entry.number}>
                Strona {entry.number}
              </option>
            ))}
          </select>
          <pre className="probe-text" data-testid="probe-text">
            {page !== undefined && page.text !== '' ? page.text : '(brak tekstu na tej stronie)'}
          </pre>
        </div>
      )}
    </section>
  );
}
