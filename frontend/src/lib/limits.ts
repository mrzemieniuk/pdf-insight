// Limits checked in the browser before anything is sent. They mirror the backend configuration
// (backend/.env.example: MAX_PAGES, MAX_TEXT_CHARS), so a document that the backend would refuse
// is refused early, without waiting for the network. See docs/adr/0008-ekstrakcja-pdf-js.md.

export const MAX_FILE_BYTES = 10 * 1024 * 1024;
export const MAX_PAGES = 300;
export const MAX_TEXT_CHARS = 400_000;

/** A PDF header (`%PDF-`) may follow up to 1 KB of leading bytes. */
export const PDF_HEADER_SCAN_BYTES = 1024;

/** Extraction is abandoned after this long (a hostile or huge file must not hang the tab). */
export const EXTRACTION_TIMEOUT_MS = 20_000;
