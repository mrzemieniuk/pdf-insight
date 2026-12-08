import { useState, type ChangeEvent, type DragEvent } from 'react';
import { MAX_FILE_BYTES } from '../lib/limits.ts';

interface Props {
  onFile: (file: File) => void;
}

const MAX_FILE_MB = MAX_FILE_BYTES / (1024 * 1024);

export default function DropZone({ onFile }: Props) {
  const [dragging, setDragging] = useState(false);

  function handleChange(event: ChangeEvent<HTMLInputElement>): void {
    const file = event.target.files?.[0];
    // Allow choosing the same file again after an error.
    event.target.value = '';
    if (file !== undefined) {
      onFile(file);
    }
  }

  function handleDrop(event: DragEvent<HTMLLabelElement>): void {
    event.preventDefault();
    setDragging(false);
    const file = event.dataTransfer.files[0];
    if (file !== undefined) {
      onFile(file);
    }
  }

  return (
    <section aria-labelledby="upload-title">
      <h2 id="upload-title" className="visually-hidden" tabIndex={-1}>
        Wybór dokumentu
      </h2>
      {/* A real file input inside the label: keyboard, screen readers and the file dialog work
          without custom code, and dropping a file is an addition. */}
      <label
        className={dragging ? 'dropzone dropzone-active' : 'dropzone'}
        onDragOver={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
      >
        <input
          className="visually-hidden"
          type="file"
          accept="application/pdf,.pdf"
          onChange={handleChange}
        />
        <span className="dropzone-title">Przeciągnij plik PDF tutaj</span>
        <span className="dropzone-action">lub wybierz go z dysku</span>
        <span className="muted">
          Plik PDF do {MAX_FILE_MB} MB. Skany są rozpoznawane (do 5 stron).
        </span>
      </label>
      <p className="notice">
        Plik PDF nie opuszcza Twojej przeglądarki, ale{' '}
        <strong>tekst dokumentu jest wysyłany</strong> do usługi AI (Google Vertex AI), która go
        przeanalizuje. Strony bez tekstu (skany) są rozpoznawane w Twojej przeglądarce (OCR), więc
        ich obrazy nie są nigdzie wysyłane, a do AI trafia tylko rozpoznany tekst. Nie wgrywaj
        dokumentów, których nie wolno Ci udostępniać.
      </p>
    </section>
  );
}
