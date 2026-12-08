import { z } from 'zod';

// Mirror of backend/app/schema.py. Rules: docs/ARCHITECTURE.md ("Reguły schematu wyniku").
// Both implementations are checked against the same files in fixtures/results/.
// Unknown fields are ignored (forward compatibility). New fields must be optional or defaulted.

export const DOCUMENT_TYPES = ['faktura', 'umowa', 'oferta', 'raport', 'inne'] as const;

const MIN_YEAR = 1000;

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function daysInMonth(year: number, month: number): number {
  if (month === 2) {
    return isLeapYear(year) ? 29 : 28;
  }
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

/** Only `YYYY-MM-DD` with a real calendar day and a year of 1000-9999. */
export function isValidIsoDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (match === null) {
    return false;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  return (
    year >= MIN_YEAR && month >= 1 && month <= 12 && day >= 1 && day <= daysInMonth(year, month)
  );
}

const ISO_DATE_TIME =
  /^(\d{4}-\d{2}-\d{2})T([01]\d|2[0-3]):[0-5]\d:[0-5]\d(\.\d+)?(Z|[+-]([01]\d|2[0-3]):[0-5]\d)$/;

/** ISO 8601 date and time with an explicit time zone (`Z` or `±HH:MM`). */
export function isValidIsoDateTime(value: string): boolean {
  const match = ISO_DATE_TIME.exec(value);
  return match !== null && isValidIsoDate(match[1] ?? '');
}

const isoDate = z.string().refine(isValidIsoDate, { error: 'Expected a date as YYYY-MM-DD' });
const isoDateTime = z
  .string()
  .refine(isValidIsoDateTime, { error: 'Expected ISO 8601 date and time with a time zone' });

// Length is counted in Unicode code points (like Python's len), not UTF-16 units, so that
// characters outside the BMP (emoji) count the same on the frontend and the backend.
const atMost = (max: number) =>
  z
    .string()
    .refine((value) => [...value].length <= max, { error: `Expected at most ${max} characters` });
const text = (max: number) =>
  atMost(max).refine((value) => value.length > 0, { error: 'Expected a non-empty string' });

const documentSchema = z.object({
  fileName: text(255),
  pages: z.number().int().min(1),
  language: z.string().regex(/^[a-z]{2}$/),
  type: z.enum(DOCUMENT_TYPES),
  title: text(300).nullable(),
  date: isoDate.nullable(),
});

const amountSchema = z.object({
  value: z.number(),
  currency: z.string().regex(/^[A-Z]{3}$/),
  context: text(200),
});

const dateEntrySchema = z.object({
  date: isoDate,
  context: text(200),
});

const warningSchema = z.object({
  code: z
    .string()
    .max(64)
    .regex(/^[A-Z][A-Z0-9_]*$/),
  pages: z.array(z.number().int().min(1)).optional(),
  detail: atMost(300).optional(),
});

const metaSchema = z.object({
  model: text(100),
  promptVersion: text(100),
  processedAt: isoDateTime,
  durationMs: z.number().int().min(0),
  chunks: z.number().int().min(1),
  attempts: z.number().int().min(1).max(2),
});

export const analysisResultSchema = z.object({
  document: documentSchema,
  summary: text(2000),
  keyPoints: z.array(text(300)).min(3).max(7),
  entities: z.object({
    organizations: z.array(text(200)).max(100),
    people: z.array(text(200)).max(100),
  }),
  amounts: z.array(amountSchema).max(200),
  dates: z.array(dateEntrySchema).max(200),
  keywords: z.array(text(100)).max(30),
  warnings: z.array(warningSchema).default([]),
  meta: metaSchema.nullish(),
});

export type AnalysisResult = z.infer<typeof analysisResultSchema>;
export type ResultWarning = z.infer<typeof warningSchema>;
