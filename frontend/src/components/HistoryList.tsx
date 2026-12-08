import { useRef, useState } from 'react';
import { documentTypeLabel, formatDateTime } from '../lib/format.ts';
import type { HistoryEntry } from '../lib/history.ts';
import type { AnalysisResult } from '../lib/schema.ts';

interface Props {
  entries: readonly HistoryEntry[];
  onOpen: (result: AnalysisResult) => void;
  onRemove: (id: string) => void;
  onClear: () => void;
}

export default function HistoryList({ entries, onOpen, onRemove, onClear }: Props) {
  const [confirming, setConfirming] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);

  if (entries.length === 0) {
    return null;
  }

  // The element that had the focus disappears with the entry: the heading takes it over.
  function remove(id: string): void {
    onRemove(id);
    heading.current?.focus();
  }

  function clear(): void {
    setConfirming(false);
    onClear();
    document.getElementById('upload-title')?.focus();
  }

  return (
    <section aria-labelledby="history-title" className="history">
      <h2 id="history-title" ref={heading} tabIndex={-1}>
        Ostatnie analizy
      </h2>
      <p className="muted">
        Historia jest zapisana tylko w tej przeglądarce i zawiera podsumowania oraz dane z
        dokumentów, które analizowałeś. Nie trafia na żaden serwer.
      </p>
      <ul className="history-list">
        {entries.map((entry) => {
          const doc = entry.result.document;
          const name = doc.title ?? doc.fileName;
          return (
            <li key={entry.id}>
              <button type="button" className="history-open" onClick={() => onOpen(entry.result)}>
                <span className="history-name">{name}</span>
                <span className="muted">
                  {documentTypeLabel(doc.type)}, {formatDateTime(entry.savedAt)}
                </span>
              </button>
              <button
                type="button"
                className="button"
                aria-label={`Usuń z historii: ${name}`}
                onClick={() => remove(entry.id)}
              >
                Usuń
              </button>
            </li>
          );
        })}
      </ul>
      {confirming ? (
        <div className="actions" role="group" aria-label="Potwierdzenie czyszczenia historii">
          <span>Usunąć całą historię?</span>
          <button type="button" className="button button-danger" onClick={clear}>
            Tak, usuń
          </button>
          <button type="button" className="button" onClick={() => setConfirming(false)}>
            Anuluj
          </button>
        </div>
      ) : (
        <div className="actions">
          <button type="button" className="button" onClick={() => setConfirming(true)}>
            Wyczyść historię
          </button>
        </div>
      )}
    </section>
  );
}
