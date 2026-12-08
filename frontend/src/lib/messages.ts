// Polish UI messages. Code and identifiers are English; user-facing text is Polish.

import { MAX_FILE_BYTES, MAX_PAGES } from './limits.ts';
import type { ExtractionErrorCode } from './errors.ts';

const MAX_FILE_MB = MAX_FILE_BYTES / (1024 * 1024);

export const EXTRACTION_MESSAGES: Record<ExtractionErrorCode, string> = {
  FILE_EMPTY: 'Plik jest pusty.',
  FILE_TOO_LARGE: `Plik jest za duży. Maksymalny rozmiar to ${String(MAX_FILE_MB)} MB.`,
  NOT_A_PDF: 'To nie jest plik PDF. Wybierz dokument w formacie PDF.',
  PDF_PASSWORD_PROTECTED:
    'Ten PDF jest chroniony hasłem. Zapisz wersję bez hasła i spróbuj ponownie.',
  PDF_INVALID: 'Nie udało się odczytać tego PDF. Plik może być uszkodzony.',
  TOO_MANY_PAGES: `Dokument ma za dużo stron. Maksymalna liczba stron to ${String(MAX_PAGES)}.`,
  TEXT_TOO_LONG: 'Tekst dokumentu jest za długi, żeby go przeanalizować.',
  EXTRACTION_TIMEOUT: 'Odczyt dokumentu trwał zbyt długo i został przerwany.',
  EXTRACTION_FAILED: 'Nie udało się odczytać tekstu z dokumentu. Spróbuj ponownie.',
};
