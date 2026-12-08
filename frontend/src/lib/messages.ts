// Polish UI messages. Code and identifiers are English; user-facing text is Polish.

import { MAX_FILE_BYTES, MAX_PAGES } from './limits.ts';
import type { ApiErrorCode, ExtractionErrorCode } from './errors.ts';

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

export const API_MESSAGES: Record<ApiErrorCode, string> = {
  INVALID_REQUEST: 'Nie udało się przygotować dokumentu do analizy. Spróbuj z innym plikiem.',
  PAYLOAD_TOO_LARGE: 'Dokument jest za duży, żeby go przeanalizować.',
  NO_TEXT:
    'Z tego dokumentu nie udało się odczytać żadnego tekstu. Jeśli to skan, jest zbyt słabej jakości, żeby go rozpoznać, albo ma więcej stron niż limit rozpoznawania.',
  RATE_LIMITED: 'Zbyt wiele analiz w krótkim czasie. Odczekaj chwilę i spróbuj ponownie.',
  AI_INVALID_RESPONSE: 'Model zwrócił niepoprawną odpowiedź. Spróbuj ponownie.',
  AI_UNAVAILABLE: 'Usługa analizy jest chwilowo niedostępna. Spróbuj ponownie za chwilę.',
  AI_TIMEOUT: 'Analiza trwała zbyt długo. Spróbuj ponownie lub wybierz krótszy dokument.',
  NOT_FOUND: 'Nie znaleziono usługi analizy. Spróbuj ponownie później.',
  METHOD_NOT_ALLOWED: 'Usługa analizy nie przyjęła żądania. Spróbuj ponownie później.',
  INTERNAL_ERROR: 'Wystąpił nieoczekiwany błąd usługi analizy. Spróbuj ponownie.',
  NETWORK_ERROR: 'Brak połączenia z usługą analizy. Sprawdź internet i spróbuj ponownie.',
  CLIENT_TIMEOUT: 'Usługa analizy nie odpowiedziała na czas. Spróbuj ponownie.',
  INVALID_RESPONSE: 'Usługa analizy zwróciła odpowiedź w nieoczekiwanym formacie.',
};

/** Polish descriptions of the warning codes. An unknown code is shown with GENERIC_WARNING. */
export const WARNING_MESSAGES: Record<string, string> = {
  PAGES_WITHOUT_TEXT:
    'Z tych stron nie udało się odczytać tekstu (skan zbyt słabej jakości albo ponad limit stron rozpoznawania), więc nie zostały przeanalizowane',
  OCR_USED:
    'Tekst z tych stron został rozpoznany z obrazu (OCR) i może zawierać błędy odczytu, więc warto sprawdzić zawarte w nim liczby i daty',
  EMBEDDED_INSTRUCTIONS:
    'W tekście znaleziono polecenia skierowane do AI. Zostały zignorowane i nie wpłynęły na wynik',
  UNVERIFIED_AMOUNT: 'Nie udało się potwierdzić kwoty w tekście dokumentu',
  UNVERIFIED_DATE: 'Nie udało się potwierdzić daty w tekście dokumentu',
  SUMMARY_LENGTH: 'Podsumowanie ma inną liczbę zdań niż 3–5',
  TEXT_TRUNCATED: 'Tekst dokumentu został skrócony przed analizą',
};

export const GENERIC_WARNING = 'Uwaga do wyniku (kod nieznany tej wersji aplikacji)';
