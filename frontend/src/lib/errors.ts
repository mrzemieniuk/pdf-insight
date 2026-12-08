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

// Stable error codes of the analysis step: the codes of the backend (docs/ARCHITECTURE.md) plus
// three that only the client can tell apart.
export const API_ERROR_CODES = [
  'INVALID_REQUEST',
  'PAYLOAD_TOO_LARGE',
  'NO_TEXT',
  'RATE_LIMITED',
  'AI_INVALID_RESPONSE',
  'AI_UNAVAILABLE',
  'AI_TIMEOUT',
  'NOT_FOUND',
  'METHOD_NOT_ALLOWED',
  'INTERNAL_ERROR',
  'NETWORK_ERROR',
  'CLIENT_TIMEOUT',
  'INVALID_RESPONSE',
] as const;

export type ApiErrorCode = (typeof API_ERROR_CODES)[number];

export function isApiErrorCode(value: unknown): value is ApiErrorCode {
  return API_ERROR_CODES.some((code) => code === value);
}

export class ApiError extends Error {
  readonly code: ApiErrorCode;

  constructor(code: ApiErrorCode) {
    // Like ExtractionError: only the code, never text from the document or the response.
    super(code);
    this.name = 'ApiError';
    this.code = code;
  }
}

export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError;
}
