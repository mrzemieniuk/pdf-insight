import { ExtractionError } from './errors.ts';
import { MAX_FILE_BYTES, PDF_HEADER_SCAN_BYTES } from './limits.ts';

const PDF_MAGIC = [0x25, 0x50, 0x44, 0x46, 0x2d]; // "%PDF-"

/** True when `%PDF-` appears within the first kilobyte, as the PDF specification allows. */
export function hasPdfHeader(bytes: Uint8Array): boolean {
  const end = Math.min(bytes.length, PDF_HEADER_SCAN_BYTES) - PDF_MAGIC.length;
  for (let start = 0; start <= end; start += 1) {
    if (PDF_MAGIC.every((byte, offset) => bytes[start + offset] === byte)) {
      return true;
    }
  }
  return false;
}

/** What validation needs from a `File`: kept small so tests can pass any blob. */
export interface FileLike {
  readonly size: number;
  slice(start: number, end: number): { arrayBuffer(): Promise<ArrayBuffer> };
}

/**
 * Checks size and the `%PDF-` header before the file is read in full. The name and the MIME type
 * are not used: drag and drop often reports an empty type, and the header is what decides.
 * Throws `ExtractionError`.
 */
export async function validatePdfFile(file: FileLike): Promise<void> {
  if (file.size === 0) {
    throw new ExtractionError('FILE_EMPTY');
  }
  if (file.size > MAX_FILE_BYTES) {
    throw new ExtractionError('FILE_TOO_LARGE');
  }
  const head = new Uint8Array(await file.slice(0, PDF_HEADER_SCAN_BYTES).arrayBuffer());
  if (!hasPdfHeader(head)) {
    throw new ExtractionError('NOT_A_PDF');
  }
}
