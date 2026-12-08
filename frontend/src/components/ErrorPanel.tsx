import { useEffect, useRef } from 'react';

interface Props {
  fileName: string;
  message: string;
  onRetry: () => void;
  onReset: () => void;
}

export default function ErrorPanel({ fileName, message, onRetry, onReset }: Props) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus();
  }, []);

  return (
    <section className="panel panel-error" role="alert" aria-labelledby="error-title">
      <h2 id="error-title" ref={heading} tabIndex={-1}>
        Nie udało się przeanalizować dokumentu
      </h2>
      <p className="muted">{fileName}</p>
      <p>{message}</p>
      <div className="actions">
        <button type="button" className="button button-primary" onClick={onRetry}>
          Spróbuj ponownie
        </button>
        <button type="button" className="button" onClick={onReset}>
          Wybierz inny plik
        </button>
      </div>
    </section>
  );
}
