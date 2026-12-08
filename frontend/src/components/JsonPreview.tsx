import { useState } from 'react';
import { jsonFileName } from '../lib/format.ts';
import type { AnalysisResult } from '../lib/schema.ts';

interface Props {
  result: AnalysisResult;
}

type CopyState = 'idle' | 'copied' | 'failed';

export default function JsonPreview({ result }: Props) {
  const [copy, setCopy] = useState<CopyState>('idle');
  const json = JSON.stringify(result, null, 2);

  async function handleCopy(): Promise<void> {
    try {
      await navigator.clipboard.writeText(json);
      setCopy('copied');
    } catch {
      setCopy('failed');
    }
  }

  function handleDownload(): void {
    const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = jsonFileName(result.document.fileName);
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <section aria-labelledby="json-title">
      <h3 id="json-title">Dane w formacie JSON</h3>
      <div className="actions">
        <button type="button" className="button button-primary" onClick={handleDownload}>
          Pobierz plik .json
        </button>
        <button type="button" className="button" onClick={() => void handleCopy()}>
          Kopiuj JSON
        </button>
        <span role="status" aria-live="polite" className="muted">
          {copy === 'copied' && 'Skopiowano do schowka.'}
          {copy === 'failed' && 'Nie udało się skopiować. Zaznacz tekst ręcznie.'}
        </span>
      </div>
      {/* Focusable so that the scrollable block can be read with the keyboard. */}
      <pre className="json" tabIndex={0} aria-label="Podgląd JSON">
        {json}
      </pre>
    </section>
  );
}
