// The single client of the backend. Components never call fetch themselves.

import { z } from 'zod';
import { ApiError, isApiErrorCode } from '../lib/errors.ts';
import { analysisResultSchema, type AnalysisResult } from '../lib/schema.ts';

/** Cloud Run times a request out after 35 s; the backend itself keeps within 28 s. */
export const REQUEST_TIMEOUT_MS = 35_000;

export interface PageText {
  number: number;
  text: string;
  /** Set only for pages whose text was recognised from an image (OCR). */
  ocr?: boolean;
}

export interface AnalyzeOptions {
  timeoutMs?: number;
}

const errorBodySchema = z.object({ error: z.object({ code: z.string() }) });

function apiUrl(): string {
  const base: unknown = import.meta.env.VITE_API_URL;
  if (typeof base !== 'string' || base === '') {
    // The build refuses to run without it; this only guards a misconfigured test or dev server.
    throw new ApiError('INTERNAL_ERROR');
  }
  return `${base.replace(/\/+$/, '')}/api/analyze`;
}

async function errorFromResponse(response: Response): Promise<ApiError> {
  try {
    const body = errorBodySchema.parse(await response.json());
    return new ApiError(isApiErrorCode(body.error.code) ? body.error.code : 'INTERNAL_ERROR');
  } catch {
    // Not our JSON error (e.g. a gateway page): do not guess from its content.
    return new ApiError('INTERNAL_ERROR');
  }
}

export async function analyzePages(
  fileName: string,
  pages: readonly PageText[],
  options: AnalyzeOptions = {},
): Promise<AnalysisResult> {
  const url = apiUrl();
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, options.timeoutMs ?? REQUEST_TIMEOUT_MS);

  try {
    let response: Response;
    try {
      response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fileName, pages }),
        signal: controller.signal,
        credentials: 'omit',
      });
    } catch {
      throw new ApiError(timedOut ? 'CLIENT_TIMEOUT' : 'NETWORK_ERROR');
    }

    if (!response.ok) {
      throw await errorFromResponse(response);
    }

    let body: unknown;
    try {
      body = await response.json();
    } catch {
      throw new ApiError(timedOut ? 'CLIENT_TIMEOUT' : 'INVALID_RESPONSE');
    }
    const parsed = analysisResultSchema.safeParse(body);
    if (!parsed.success) {
      throw new ApiError('INVALID_RESPONSE');
    }
    return parsed.data;
  } finally {
    clearTimeout(timer);
  }
}
