import type { OcrStatus } from './ocr.ts';
import type { AnalysisResult } from './schema.ts';

/** What the screen shows. One value at a time, so impossible combinations cannot be drawn. */
export type AppState =
  | { kind: 'idle' }
  | { kind: 'extracting'; fileName: string; done: number; total: number; ocr?: OcrStatus }
  | { kind: 'analyzing'; fileName: string }
  | { kind: 'done'; result: AnalysisResult; notSaved: boolean }
  | { kind: 'error'; fileName: string; message: string };
