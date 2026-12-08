// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { ExtractionError, EXTRACTION_ERROR_CODES } from './errors.ts';
import { hasPdfHeader, validatePdfFile } from './file.ts';
import { MAX_FILE_BYTES } from './limits.ts';
import { EXTRACTION_MESSAGES } from './messages.ts';

const bytes = (text: string): Uint8Array<ArrayBuffer> =>
  new Uint8Array(new TextEncoder().encode(text));

function codeOf(promise: Promise<unknown>): Promise<string | undefined> {
  return promise.then(
    () => undefined,
    (error: unknown) => (error instanceof ExtractionError ? error.code : 'OTHER'),
  );
}

describe('hasPdfHeader', () => {
  it('accepts a header at the start', () => {
    expect(hasPdfHeader(bytes('%PDF-1.7\n...'))).toBe(true);
  });

  it('accepts a header after leading bytes, within the first kilobyte', () => {
    expect(hasPdfHeader(bytes(`${'x'.repeat(1000)}%PDF-1.4`))).toBe(true);
  });

  it('rejects a header that starts after the first kilobyte', () => {
    expect(hasPdfHeader(bytes(`${'x'.repeat(1020)}%PDF-1.4`))).toBe(false);
  });

  it.each(['', 'PDF-1.4', '%PDF', '%pdf-1.4', 'hello world', '<html>%PD F-</html>'])(
    'rejects %j',
    (text) => {
      expect(hasPdfHeader(bytes(text))).toBe(false);
    },
  );
});

describe('validatePdfFile', () => {
  it('accepts a real-looking PDF regardless of its name and MIME type', async () => {
    // File and Blob come from Node here; the name and type are deliberately misleading.
    const file = new File([bytes('%PDF-1.7\nbody')], 'photo.jpg', { type: 'image/jpeg' });
    await expect(validatePdfFile(file)).resolves.toBeUndefined();
  });

  it('rejects an empty file', async () => {
    expect(await codeOf(validatePdfFile(new File([], 'a.pdf')))).toBe('FILE_EMPTY');
  });

  it('rejects a file over the limit without reading it', async () => {
    let read = false;
    const huge = {
      size: MAX_FILE_BYTES + 1,
      slice: () => {
        read = true;
        return { arrayBuffer: () => Promise.resolve(new ArrayBuffer(0)) };
      },
    };
    expect(await codeOf(validatePdfFile(huge))).toBe('FILE_TOO_LARGE');
    expect(read).toBe(false);
  });

  it('accepts a file of exactly the maximum size', async () => {
    const edge = {
      size: MAX_FILE_BYTES,
      slice: () => ({
        arrayBuffer: () => Promise.resolve(bytes('%PDF-1.4').buffer),
      }),
    };
    await expect(validatePdfFile(edge)).resolves.toBeUndefined();
  });

  it('rejects a file that is not a PDF even when it is named .pdf', async () => {
    const file = new File([bytes('just some text')], 'invoice.pdf', { type: 'application/pdf' });
    expect(await codeOf(validatePdfFile(file))).toBe('NOT_A_PDF');
  });

  it('reads only the first kilobyte', async () => {
    let requested: [number, number] | undefined;
    const file = {
      size: 5_000_000,
      slice: (start: number, end: number) => {
        requested = [start, end];
        return { arrayBuffer: () => Promise.resolve(bytes('%PDF-1.4').buffer) };
      },
    };
    await validatePdfFile(file);
    expect(requested).toEqual([0, 1024]);
  });
});

describe('error codes', () => {
  it('has a Polish message for every code', () => {
    for (const code of EXTRACTION_ERROR_CODES) {
      expect(EXTRACTION_MESSAGES[code].length).toBeGreaterThan(10);
    }
  });

  it('never puts document text in an error', () => {
    const error = new ExtractionError('PDF_INVALID');
    expect(error.message).toBe('PDF_INVALID');
    expect(error.code).toBe('PDF_INVALID');
  });
});
