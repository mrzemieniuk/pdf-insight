// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// The OCR must run from files of this site only (ADR 0013): a CDN address in the code would send
// requests to a third party and be blocked by the CSP.
describe('the OCR code', () => {
  const sources = ['ocr.ts', 'ocrEngine.ts'].map((name) => ({
    name,
    text: readFileSync(new URL(`./${name}`, import.meta.url), 'utf8'),
  }));

  it.each(sources)('has no external address in $name', ({ text }) => {
    expect(text).not.toMatch(/https?:\/\//);
    expect(text).not.toMatch(/jsdelivr|unpkg|cdnjs/i);
  });

  it('does not send the image of a page anywhere', () => {
    for (const { text } of sources) {
      expect(text).not.toMatch(/fetch\(|XMLHttpRequest|sendBeacon|toDataURL|toBlob/);
    }
  });
});
