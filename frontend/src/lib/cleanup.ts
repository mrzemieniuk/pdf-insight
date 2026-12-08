// Turns the text items of pdf.js into clean text per page. Pure functions, no pdf.js import:
// the pipeline is tested on hand-built items and, separately, on real PDFs.
// Decisions and the findings that led to them: docs/adr/0008-ekstrakcja-pdf-js.md.

/** One text item with the numbers the cleanup needs (from pdf.js `TextItem`). */
export interface RawItem {
  str: string;
  /** Horizontal position of the start of the item, in points. */
  x: number;
  /** Baseline position, in points, measured from the bottom of the page. */
  y: number;
  fontSize: number;
  width: number;
  /** pdf.js marks the last item of a line. */
  hasEOL: boolean;
}

export interface RawPage {
  width: number;
  height: number;
  items: readonly RawItem[];
}

// A new line starts when the baseline moves by more than half a font size.
const BREAK_FACTOR = 0.5;
// A horizontal gap wider than half a font size, with no space item, separates cells.
const GAP_FACTOR = 0.5;
// A footnote marker is smaller than the text, raised and attached to the word before it.
// Measured on the test contract: 8.0 pt next to 9.6 pt text (83%), so the limit is 90%.
const MARKER_SIZE_RATIO = 0.9;
const MARKER_RAISE_FACTOR = 0.1;
const MARKER_GAP_FACTOR = 0.3;
// A vertical gap wider than this many font sizes starts a new paragraph.
const PARAGRAPH_FACTOR = 1.8;
// Headers and footers live in the top and bottom tenth of the page.
const EDGE_BAND = 0.1;
// A repeated line must appear on at least this many pages and this share of the pages with text.
const MIN_REPEATS = 3;
const MIN_SHARE = 0.5;

type Band = 'top' | 'body' | 'bottom';

interface Line {
  text: string;
  y: number;
  fontSize: number;
  /** True when the line starts a new paragraph or a new column. */
  breaksBefore: boolean;
}

interface Last {
  endX: number;
}

function isFootnoteMarker(
  item: RawItem,
  lineText: string,
  last: Last,
  ref: { y: number; fontSize: number },
): boolean {
  return (
    /^\d{1,3}$/.test(item.str.trim()) &&
    item.fontSize < MARKER_SIZE_RATIO * ref.fontSize &&
    item.y > ref.y + MARKER_RAISE_FACTOR * ref.fontSize &&
    item.x - last.endX < MARKER_GAP_FACTOR * ref.fontSize &&
    // After a word or punctuation, not after a digit: "10" and a raised "3" is a power.
    /[^\s\d]$/.test(lineText)
  );
}

/** Joins items into lines in stream order. The order is never changed (see ADR 0008). */
function buildLines(items: readonly RawItem[]): Line[] {
  const lines: Line[] = [];
  let lineText = '';
  let ref: { y: number; fontSize: number } | null = null;
  let last: Last | null = null;
  let maxFont = 0;
  let breakNext = false;

  const flush = (): void => {
    if (ref !== null && lineText.trim() !== '') {
      lines.push({ text: lineText, y: ref.y, fontSize: maxFont, breaksBefore: false });
    }
    lineText = '';
    ref = null;
    last = null;
    maxFont = 0;
    breakNext = false;
  };

  for (const item of items) {
    if (item.str === '') {
      if (item.hasEOL) {
        breakNext = true;
      }
      continue;
    }
    if (ref !== null && last !== null) {
      if (isFootnoteMarker(item, lineText, last, ref)) {
        if (item.hasEOL) {
          breakNext = true;
        }
        continue;
      }
      const moved = Math.abs(item.y - ref.y) > BREAK_FACTOR * Math.max(item.fontSize, ref.fontSize);
      if (breakNext || moved) {
        flush();
      }
    }
    if (ref === null) {
      ref = { y: item.y, fontSize: item.fontSize };
    } else if (last !== null) {
      const gap = item.x - last.endX;
      if (gap > GAP_FACTOR * ref.fontSize && !/\s$/.test(lineText) && !/^\s/.test(item.str)) {
        lineText += ' ';
      }
    }
    lineText += item.str;
    last = { endX: item.x + item.width };
    maxFont = Math.max(maxFont, item.fontSize);
    if (item.hasEOL) {
      breakNext = true;
    }
  }
  flush();

  for (let index = 1; index < lines.length; index += 1) {
    const previous = lines[index - 1];
    const line = lines[index];
    if (previous !== undefined && line !== undefined) {
      const drop = previous.y - line.y;
      // A line that is higher than the one before it starts a new column.
      line.breaksBefore = drop < 0 || drop > PARAGRAPH_FACTOR * line.fontSize;
    }
  }
  return lines;
}

function bandOf(line: Line, pageHeight: number): Band {
  if (line.y > pageHeight * (1 - EDGE_BAND)) {
    return 'top';
  }
  if (line.y < pageHeight * EDGE_BAND) {
    return 'bottom';
  }
  return 'body';
}

/** A page number or a date must not make a repeated header look different on every page. */
function signature(text: string): string {
  return text.toLowerCase().replace(/\d+/g, '#').replace(/\s+/g, ' ').trim();
}

function keyOf(band: Band, text: string): string | null {
  const sig = signature(text);
  return band === 'body' || !/[\p{L}#]/u.test(sig) ? null : `${band}|${sig}`;
}

interface PageLines {
  page: RawPage;
  lines: Line[];
}

function findRepeated(pages: readonly PageLines[]): Set<string> {
  const withText = pages.filter((entry) => entry.lines.length > 0).length;
  if (withText < MIN_REPEATS) {
    return new Set();
  }
  const threshold = Math.max(MIN_REPEATS, Math.ceil(MIN_SHARE * withText));
  const seenOn = new Map<string, number>();
  for (const { page, lines } of pages) {
    const keys = new Set<string>();
    for (const line of lines) {
      const key = keyOf(bandOf(line, page.height), line.text);
      if (key !== null) {
        keys.add(key);
      }
    }
    for (const key of keys) {
      seenOn.set(key, (seenOn.get(key) ?? 0) + 1);
    }
  }
  return new Set([...seenOn].filter(([, count]) => count >= threshold).map(([key]) => key));
}

/** Joins a word split by a hyphen at the end of a line. Blank lines (paragraphs) stop a join. */
function joinHyphenated(lines: readonly string[]): string[] {
  const out: string[] = [];
  for (const line of lines) {
    const previous = out.at(-1);
    if (previous !== undefined && previous !== '' && line !== '') {
      const soft = previous.endsWith('\u00ad') && /^\p{L}/u.test(line);
      const hard = /\p{L}[-\u2010]$/u.test(previous) && /^\p{Ll}/u.test(line);
      if (soft || hard) {
        out[out.length - 1] = previous.slice(0, -1) + line;
        continue;
      }
    }
    out.push(line);
  }
  return out;
}

const LIGATURES: Record<string, string> = {
  '\ufb00': 'ff',
  '\ufb01': 'fi',
  '\ufb02': 'fl',
  '\ufb03': 'ffi',
  '\ufb04': 'ffl',
  '\ufb05': 'st',
  '\ufb06': 'st',
};

function isAllowedChar(char: string): boolean {
  const code = char.codePointAt(0) ?? 0;
  return code === 10 || code === 9 || (code >= 32 && !(code >= 0x7f && code <= 0x9f));
}

export function normalizeText(text: string): string {
  const unified = text
    .normalize('NFC')
    .replace(/[\ufb00-\ufb06]/g, (ligature) => LIGATURES[ligature] ?? ligature)
    .replace(/\u00ad/g, '')
    .replace(/[\u2028\u2029]/g, '\n');
  return Array.from(unified)
    .filter(isAllowedChar)
    .join('')
    .replace(/[ \t]+/g, ' ')
    .split('\n')
    .map((line) => line.trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Clean text of every page, in page order. A page without text gives an empty string. */
export function cleanPages(pages: readonly RawPage[]): string[] {
  const built: PageLines[] = pages.map((page) => ({ page, lines: buildLines(page.items) }));
  const repeated = findRepeated(built);

  return built.map(({ page, lines }) => {
    const kept = lines.filter((line) => {
      const key = keyOf(bandOf(line, page.height), line.text);
      return key === null || !repeated.has(key);
    });
    const assembled: string[] = [];
    for (const line of kept) {
      if (line.breaksBefore && assembled.length > 0) {
        assembled.push('');
      }
      assembled.push(line.text);
    }
    return normalizeText(joinHyphenated(assembled).join('\n'));
  });
}
