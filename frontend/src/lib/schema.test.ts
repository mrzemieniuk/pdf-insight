import { describe, expect, it } from 'vitest';
import { analysisResultSchema, isValidIsoDate, isValidIsoDateTime } from './schema.ts';

// Shared with backend/tests/test_schema_contract.py: both suites read the same files.
const validFixtures = import.meta.glob<unknown>('../../../fixtures/results/valid/*.json', {
  eager: true,
  import: 'default',
});
const invalidFixtures = import.meta.glob<unknown>('../../../fixtures/results/invalid/*.json', {
  eager: true,
  import: 'default',
});

function fileName(path: string): string {
  return path.split('/').pop() ?? path;
}

describe('result schema contract (shared fixtures)', () => {
  it('finds the fixture files', () => {
    expect(Object.keys(validFixtures).length).toBeGreaterThanOrEqual(5);
    expect(Object.keys(invalidFixtures).length).toBeGreaterThanOrEqual(30);
  });

  it.each(Object.entries(validFixtures).map(([path, data]) => [fileName(path), data] as const))(
    'accepts valid/%s',
    (_name, data) => {
      const result = analysisResultSchema.safeParse(data);
      expect(result.success, JSON.stringify(result.error?.issues)).toBe(true);
    },
  );

  it.each(Object.entries(invalidFixtures).map(([path, data]) => [fileName(path), data] as const))(
    'rejects invalid/%s',
    (_name, data) => {
      expect(analysisResultSchema.safeParse(data).success).toBe(false);
    },
  );
});

describe('result schema behaviour', () => {
  const byName = (name: string): unknown =>
    Object.entries(validFixtures).find(([path]) => fileName(path) === name)?.[1];

  it('defaults warnings to an empty list and leaves meta undefined', () => {
    const parsed = analysisResultSchema.parse(byName('brief-shape-no-warnings-no-meta.json'));
    expect(parsed.warnings).toEqual([]);
    expect(parsed.meta).toBeUndefined();
  });

  it('ignores unknown fields instead of failing', () => {
    const parsed = analysisResultSchema.parse(
      byName('future-fields-and-unknown-warning-code.json'),
    );
    expect('futureField' in parsed).toBe(false);
    expect(parsed.warnings[0]?.code).toBe('FUTURE_CODE_V2');
  });
});

describe('isValidIsoDate', () => {
  it.each(['2026-03-12', '2024-02-29', '2000-02-29', '1000-01-01', '9999-12-31'])(
    'accepts %s',
    (value) => {
      expect(isValidIsoDate(value)).toBe(true);
    },
  );

  it.each([
    '2026-02-29',
    '1900-02-29',
    '2026-04-31',
    '2026-00-10',
    '2026-13-01',
    '2026-01-00',
    '0999-12-31',
    '20260312',
    '12.03.2026',
    '2026-3-12',
    '2026-03-12T10:00:00Z',
    '',
  ])('rejects %s', (value) => {
    expect(isValidIsoDate(value)).toBe(false);
  });
});

describe('isValidIsoDateTime', () => {
  it.each(['2026-12-08T10:00:00Z', '2026-01-15T09:30:00.250+01:00', '2026-12-08T23:59:59-05:30'])(
    'accepts %s',
    (value) => {
      expect(isValidIsoDateTime(value)).toBe(true);
    },
  );

  it.each([
    '2026-12-08T10:00:00',
    '2026-12-08',
    '2026-12-08 10:00:00Z',
    '2026-02-30T10:00:00Z',
    '2026-12-08T24:00:00Z',
    '2026-12-08T10:60:00Z',
  ])('rejects %s', (value) => {
    expect(isValidIsoDateTime(value)).toBe(false);
  });
});
