// A tiny PDF writer for tests: pages with positioned text in Helvetica, ASCII only. It lets the
// tests run the real pdf.js on documents with a known layout (headers, footers, columns, tiny
// text) without storing any PDF in the repository.

export interface TextSpec {
  x: number;
  y: number;
  size: number;
  text: string;
  /** Text rise in points (a raised or lowered run, as superscripts are written in many PDFs). */
  rise?: number;
}

export interface PageSpec {
  texts: readonly TextSpec[];
  /** Page height in points; 842 is A4. */
  height?: number;
}

function escapeText(text: string): string {
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    if (code < 32 || code > 126) {
      throw new Error('pdfBuilder supports ASCII text only');
    }
  }
  return text.replace(/[\\()]/g, (char) => `\\${char}`);
}

function contentOf(texts: readonly TextSpec[]): string {
  return texts
    .map((spec) => {
      const rise = spec.rise === undefined ? '' : `${String(spec.rise)} Ts `;
      return `BT /F1 ${String(spec.size)} Tf ${rise}${String(spec.x)} ${String(spec.y)} Td (${escapeText(spec.text)}) Tj ET`;
    })
    .join('\n');
}

/** Builds a valid PDF (with a cross-reference table) from the page specifications. */
export function buildPdf(pages: readonly PageSpec[]): Uint8Array<ArrayBuffer> {
  const objects: string[] = [];
  const add = (body: string): number => objects.push(body);

  const firstPageId = 4; // 1 catalog, 2 page tree, 3 font, then (page, content) pairs
  const kids = pages.map((_, index) => `${String(firstPageId + index * 2)} 0 R`).join(' ');
  add('<< /Type /Catalog /Pages 2 0 R >>');
  add(`<< /Type /Pages /Kids [${kids}] /Count ${String(pages.length)} >>`);
  add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  pages.forEach((page, index) => {
    const content = contentOf(page.texts);
    const contentId = firstPageId + index * 2 + 1;
    add(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 ${String(page.height ?? 842)}] ` +
        `/Resources << /Font << /F1 3 0 R >> >> /Contents ${String(contentId)} 0 R >>`,
    );
    add(`<< /Length ${String(content.length)} >>\nstream\n${content}\nendstream`);
  });

  let out = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((body, index) => {
    offsets.push(out.length);
    out += `${String(index + 1)} 0 obj\n${body}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${String(objects.length + 1)}\n0000000000 65535 f \n`;
  for (const offset of offsets) {
    out += `${String(offset).padStart(10, '0')} 00000 n \n`;
  }
  out += `trailer\n<< /Size ${String(objects.length + 1)} /Root 1 0 R >>\nstartxref\n${String(xref)}\n%%EOF\n`;
  return new Uint8Array(new TextEncoder().encode(out));
}
