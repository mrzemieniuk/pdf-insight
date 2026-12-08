import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { analyzePages } from './analyze.ts';
import { ApiError, isApiError } from '../lib/errors.ts';

const fixtures = import.meta.glob<unknown>(
  '../../../fixtures/results/valid/full-contract-with-warnings.json',
  { eager: true, import: 'default' },
);
const VALID: unknown = Object.values(fixtures)[0];

const PAGES = [{ number: 1, text: 'Treść' }];

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

async function codeOf(promise: Promise<unknown>): Promise<string | undefined> {
  try {
    await promise;
  } catch (error) {
    return isApiError(error) ? error.code : 'NOT_AN_API_ERROR';
  }
  return undefined;
}

describe('analyzePages', () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    vi.stubEnv('VITE_API_URL', 'https://api.example.test/');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  it('posts the file name and pages to the configured address and returns the result', async () => {
    fetchMock.mockResolvedValue(json(VALID));
    const result = await analyzePages('umowa.pdf', PAGES);
    expect(result.summary.length).toBeGreaterThan(0);
    const call = fetchMock.mock.calls[0];
    expect(call?.[0]).toBe('https://api.example.test/api/analyze');
    const init = call?.[1];
    expect(init?.method).toBe('POST');
    expect(init?.credentials).toBe('omit');
    expect(JSON.parse(typeof init?.body === 'string' ? init.body : '')).toEqual({
      fileName: 'umowa.pdf',
      pages: PAGES,
    });
  });

  it('passes through a known error code of the backend', async () => {
    fetchMock.mockResolvedValue(json({ error: { code: 'RATE_LIMITED', message: 'x' } }, 429));
    expect(await codeOf(analyzePages('a.pdf', PAGES))).toBe('RATE_LIMITED');
  });

  it('maps an unknown code and a non-JSON error to INTERNAL_ERROR', async () => {
    fetchMock.mockResolvedValueOnce(json({ error: { code: 'SOMETHING_NEW' } }, 500));
    expect(await codeOf(analyzePages('a.pdf', PAGES))).toBe('INTERNAL_ERROR');
    fetchMock.mockResolvedValueOnce(new Response('<html>502</html>', { status: 502 }));
    expect(await codeOf(analyzePages('a.pdf', PAGES))).toBe('INTERNAL_ERROR');
  });

  it('reports a network failure', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    expect(await codeOf(analyzePages('a.pdf', PAGES))).toBe('NETWORK_ERROR');
  });

  it('rejects an answer that does not match the schema, without rendering anything partial', async () => {
    fetchMock.mockResolvedValue(json({ summary: 'Tylko podsumowanie' }));
    expect(await codeOf(analyzePages('a.pdf', PAGES))).toBe('INVALID_RESPONSE');
  });

  it('rejects a successful answer that is not JSON', async () => {
    fetchMock.mockResolvedValue(new Response('nie json', { status: 200 }));
    expect(await codeOf(analyzePages('a.pdf', PAGES))).toBe('INVALID_RESPONSE');
  });

  it('aborts after the timeout and reports CLIENT_TIMEOUT', async () => {
    vi.useFakeTimers();
    fetchMock.mockImplementation(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new DOMException('', 'AbortError')));
        }),
    );
    const outcome = codeOf(analyzePages('a.pdf', PAGES, { timeoutMs: 1000 }));
    await vi.advanceTimersByTimeAsync(1001);
    expect(await outcome).toBe('CLIENT_TIMEOUT');
  });

  it('fails without an address instead of calling a guessed one', async () => {
    vi.stubEnv('VITE_API_URL', '');
    expect(await codeOf(analyzePages('a.pdf', PAGES))).toBe('INTERNAL_ERROR');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('never puts the text of the document or the response into an error message', () => {
    expect(new ApiError('INVALID_RESPONSE').message).toBe('INVALID_RESPONSE');
  });
});
