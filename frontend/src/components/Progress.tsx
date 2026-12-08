import type { OcrStatus } from '../lib/ocr.ts';

interface Props {
  fileName: string;
  stage: 'extracting' | 'analyzing';
  done?: number;
  total?: number;
  ocr?: OcrStatus;
}

function extractingText(done: number, total: number, ocr: OcrStatus | undefined): string {
  if (ocr?.phase === 'loading') {
    const percent = Math.round(ocr.progress * 100);
    return `Pobieram moduł rozpoznawania tekstu (OCR), około 10 MB, tylko przy pierwszym skanie: ${String(percent)}%`;
  }
  if (ocr?.phase === 'recognizing') {
    const current = Math.min(ocr.done + 1, ocr.total);
    return `Rozpoznaję tekst na skanowanych stronach (OCR): ${String(current)} z ${String(ocr.total)}`;
  }
  return total > 0
    ? `Odczytuję tekst: strona ${String(done)} z ${String(total)}`
    : 'Odczytuję tekst dokumentu…';
}

export default function Progress({ fileName, stage, done = 0, total = 0, ocr }: Props) {
  const text =
    stage === 'extracting'
      ? extractingText(done, total, ocr)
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
