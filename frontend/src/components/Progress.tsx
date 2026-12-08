interface Props {
  fileName: string;
  stage: 'extracting' | 'analyzing';
  done?: number;
  total?: number;
}

export default function Progress({ fileName, stage, done = 0, total = 0 }: Props) {
  const text =
    stage === 'extracting'
      ? total > 0
        ? `Odczytuję tekst: strona ${String(done)} z ${String(total)}`
        : 'Odczytuję tekst dokumentu…'
      : 'Analizuję dokument. To zwykle trwa kilkanaście sekund…';
  return (
    <section className="panel" aria-labelledby="progress-title">
      <h2 id="progress-title">Przetwarzanie: {fileName}</h2>
      {/* Not `role=status` on the whole panel: only the changing line is announced. */}
      <p role="status" aria-live="polite" className="progress-text">
        <span className="spinner" aria-hidden="true" />
        {text}
      </p>
    </section>
  );
}
