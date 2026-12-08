// Stable error codes of the extraction step. Components show the Polish text from messages.ts.

export const EXTRACTION_ERROR_CODES = [
  'FILE_EMPTY',
  'FILE_TOO_LARGE',
  'NOT_A_PDF',
  'PDF_PASSWORD_PROTECTED',
  'PDF_INVALID',
  'TOO_MANY_PAGES',
  'TEXT_TOO_LONG',
  'EXTRACTION_TIMEOUT',
  'EXTRACTION_FAILED',
] as const;

export type ExtractionErrorCode = (typeof EXTRACTION_ERROR_CODES)[number];

export class ExtractionError extends Error {
  readonly code: ExtractionErrorCode;

  constructor(code: ExtractionErrorCode) {
    // The message is only the code: an error never carries text from the document.
    super(code);
    this.name = 'ExtractionError';
    this.code = code;
  }
}

export function isExtractionError(error: unknown): error is ExtractionError {
  return error instanceof ExtractionError;
}
