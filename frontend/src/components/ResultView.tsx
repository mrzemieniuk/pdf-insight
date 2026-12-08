import { useEffect, useRef } from 'react';
import {
  documentTypeLabel,
  formatAmount,
  formatDate,
  formatLanguage,
  formatPages,
} from '../lib/format.ts';
import { GENERIC_WARNING, WARNING_MESSAGES } from '../lib/messages.ts';
import type { AnalysisResult } from '../lib/schema.ts';
import JsonPreview from './JsonPreview.tsx';

interface Props {
  result: AnalysisResult;
  onReset: () => void;
}

function List({ items }: { items: readonly string[] }) {
  return (
    <ul>
      {items.map((item, index) => (
        // The list can hold the same text twice, so the position is part of the key.
        <li key={`${String(index)}-${item}`}>{item}</li>
      ))}
    </ul>
  );
}

export default function ResultView({ result, onReset }: Props) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus();
  }, []);

  const { document: doc, entities } = result;
  const hasEntities = entities.organizations.length > 0 || entities.people.length > 0;

  return (
    <div className="result">
      <section aria-labelledby="result-title">
        <h2 id="result-title" ref={heading} tabIndex={-1}>
          {doc.title ?? doc.fileName}
        </h2>
        <dl className="facts">
          <div>
            <dt>Plik</dt>
            <dd>{doc.fileName}</dd>
          </div>
          <div>
            <dt>Typ</dt>
            <dd>{documentTypeLabel(doc.type)}</dd>
          </div>
          <div>
            <dt>Język</dt>
            <dd>{formatLanguage(doc.language)}</dd>
          </div>
          <div>
            <dt>Strony</dt>
            <dd>{doc.pages}</dd>
          </div>
          <div>
            <dt>Data dokumentu</dt>
            <dd>{doc.date === null ? 'brak' : formatDate(doc.date)}</dd>
          </div>
        </dl>
      </section>

      {result.warnings.length > 0 && (
        <section className="panel panel-warning" aria-labelledby="warnings-title">
          <h3 id="warnings-title">Uwagi do wyniku</h3>
          <ul>
            {result.warnings.map((warning, index) => (
              <li key={`${String(index)}-${warning.code}`}>
                {WARNING_MESSAGES[warning.code] ?? GENERIC_WARNING}
                {warning.pages !== undefined && warning.pages.length > 0 && (
                  <> ({formatPages(warning.pages)})</>
                )}
                {warning.detail !== undefined && warning.detail !== '' && <>: {warning.detail}</>}.
              </li>
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="summary-title">
        <h3 id="summary-title">Podsumowanie</h3>
        <p>{result.summary}</p>
      </section>

      <section aria-labelledby="points-title">
        <h3 id="points-title">Najważniejsze punkty</h3>
        <List items={result.keyPoints} />
      </section>

      <section aria-labelledby="entities-title">
        <h3 id="entities-title">Podmioty i osoby</h3>
        {hasEntities ? (
          <>
            {entities.organizations.length > 0 && (
              <>
                <h4>Organizacje</h4>
                <List items={entities.organizations} />
              </>
            )}
            {entities.people.length > 0 && (
              <>
                <h4>Osoby</h4>
                <List items={entities.people} />
              </>
            )}
          </>
        ) : (
          <p className="muted">Nie znaleziono.</p>
        )}
      </section>

      <section aria-labelledby="amounts-title">
        <h3 id="amounts-title">Kwoty</h3>
        {result.amounts.length > 0 ? (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th scope="col">Kwota</th>
                  <th scope="col">Czego dotyczy</th>
                </tr>
              </thead>
              <tbody>
                {result.amounts.map((amount, index) => (
                  <tr key={`${String(index)}-${amount.context}`}>
                    <td className="nowrap">{formatAmount(amount.value, amount.currency)}</td>
                    <td>{amount.context}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="muted">Nie znaleziono.</p>
        )}
      </section>

      <section aria-labelledby="dates-title">
        <h3 id="dates-title">Daty</h3>
        {result.dates.length > 0 ? (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th scope="col">Data</th>
                  <th scope="col">Czego dotyczy</th>
                </tr>
              </thead>
              <tbody>
                {result.dates.map((entry, index) => (
                  <tr key={`${String(index)}-${entry.date}`}>
                    <td className="nowrap">{formatDate(entry.date)}</td>
                    <td>{entry.context}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="muted">Nie znaleziono.</p>
        )}
      </section>

      <section aria-labelledby="keywords-title">
        <h3 id="keywords-title">Słowa kluczowe</h3>
        {result.keywords.length > 0 ? (
          <ul className="tags">
            {result.keywords.map((keyword, index) => (
              <li key={`${String(index)}-${keyword}`}>{keyword}</li>
            ))}
          </ul>
        ) : (
          <p className="muted">Nie znaleziono.</p>
        )}
      </section>

      <JsonPreview result={result} />

      <div className="actions">
        <button type="button" className="button" onClick={onReset}>
          Analizuj inny dokument
        </button>
      </div>
    </div>
  );
}
