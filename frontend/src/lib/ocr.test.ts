import { describe, expect, it, vi } from 'vitest';
import { recognizePages, type OcrEngine, type OcrStatus, type PageImage } from './ocr.ts';

const IMAGE: PageImage = {};

/** The text of a page, an error, or the text `hang` for a page that never finishes. */
function engine(texts: Record<number, string | Error>, calls: string[] = []): OcrEngine {
  let next = 0;
  return {
    recognize: (image) => {
      void image;
      const order = Object.keys(texts)[next];
      next += 1;
      const outcome = texts[Number(order)];
      calls.push(`recognize ${String(order)}`);
      if (outcome === 'hang') {
        return new Promise<string>(() => undefined);
      }
      if (outcome instanceof Error) {
        return Promise.reject(outcome);
      }
      return Promise.resolve(outcome ?? '');
    },
    dispose: () => {
      calls.push('dispose');
      return Promise.resolve();
    },
  };
}

describe('recognizePages', () => {
  it('returns the recognised text of every page', async () => {
    const run = await recognizePages({
      pages: [2, 5],
      engine: () => Promise.resolve(engine({ 2: 'Abonament 13 100 zł', 5: 'Drugi skan' })),
      render: () => Promise.resolve(IMAGE),
    });
    expect([...run.texts.entries()]).toEqual([
      [2, 'Abonament 13 100 zł'],
      [5, 'Drugi skan'],
    ]);
    expect(run.failed).toEqual([]);
    expect(run.skipped).toEqual([]);
  });

  it('cleans the recognised text like any other text', async () => {
    const run = await recognizePages({
      pages: [1],
      engine: () => Promise.resolve(engine({ 1: 'ﬁrma   Zażółć­ gęślą jaźń' })),
      render: () => Promise.resolve(IMAGE),
    });
    expect(run.texts.get(1)).toBe('firma Zażółć gęślą\njaźń');
  });

  it('does not even create the engine when there is nothing to read', async () => {
    const create = vi.fn(() => Promise.resolve(engine({})));
    const run = await recognizePages({
      pages: [],
      engine: create,
      render: () => Promise.resolve(IMAGE),
    });
    expect(create).not.toHaveBeenCalled();
    expect(run.texts.size).toBe(0);
  });

  it('reads at most the limit and reports the rest as skipped', async () => {
    const run = await recognizePages({
      pages: [1, 2, 3, 4, 5, 6, 7],
      maxPages: 5,
      engine: () =>
        Promise.resolve(engine({ 1: 'a', 2: 'b', 3: 'c', 4: 'd', 5: 'e', 6: 'f', 7: 'g' })),
      render: () => Promise.resolve(IMAGE),
    });
    expect([...run.texts.keys()]).toEqual([1, 2, 3, 4, 5]);
    expect(run.skipped).toEqual([6, 7]);
  });

  it('continues after a page that fails, and counts an empty result as a failure', async () => {
    const run = await recognizePages({
      pages: [1, 2, 3],
      engine: () => Promise.resolve(engine({ 1: new Error('boom'), 2: '   ', 3: 'Trzeci' })),
      render: () => Promise.resolve(IMAGE),
    });
    expect([...run.texts.keys()]).toEqual([3]);
    expect(run.failed).toEqual([1, 2]);
  });

  it('continues after a page that cannot be rendered', async () => {
    let call = 0;
    const run = await recognizePages({
      pages: [1, 2],
      engine: () => Promise.resolve(engine({ 2: 'Drugi' })),
      render: () => {
        call += 1;
        return call === 1 ? Promise.reject(new Error('no canvas')) : Promise.resolve(IMAGE);
      },
    });
    expect(run.failed).toEqual([1]);
    expect(run.texts.get(2)).toBe('Drugi');
  });

  it('gives up on a page that takes too long and goes on', async () => {
    const run = await recognizePages({
      pages: [1, 2],
      pageTimeoutMs: 20,
      engine: () => Promise.resolve(engine({ 1: 'hang', 2: 'Drugi' })),
      render: () => Promise.resolve(IMAGE),
    });
    expect(run.failed).toEqual([1]);
    expect(run.texts.get(2)).toBe('Drugi');
  });

  it('reports every page as failed when the engine cannot be loaded', async () => {
    const run = await recognizePages({
      pages: [3, 4],
      engine: () => Promise.reject(new Error('files missing')),
      render: () => Promise.resolve(IMAGE),
    });
    expect(run.failed).toEqual([3, 4]);
    expect(run.texts.size).toBe(0);
  });

  it('always frees the engine, also after failures', async () => {
    const calls: string[] = [];
    await recognizePages({
      pages: [1],
      engine: () => Promise.resolve(engine({ 1: new Error('boom') }, calls)),
      render: () => Promise.resolve(IMAGE),
    });
    expect(calls).toEqual(['recognize 1', 'dispose']);
  });

  it('frees every page image after it is used', async () => {
    const released: PageImage[] = [];
    const images = [{}, {}];
    let index = 0;
    await recognizePages({
      pages: [1, 2],
      engine: () => Promise.resolve(engine({ 1: 'a', 2: new Error('boom') })),
      render: () => Promise.resolve(images[index++] ?? IMAGE),
      release: (image) => released.push(image),
    });
    expect(released).toEqual(images);
  });

  it('reports loading first, then one status per page, then done', async () => {
    const statuses: OcrStatus[] = [];
    await recognizePages({
      pages: [4, 9],
      engine: () => Promise.resolve(engine({ 4: 'a', 9: 'b' })),
      render: () => Promise.resolve(IMAGE),
      onStatus: (status) => statuses.push(status),
    });
    expect(statuses).toEqual([
      { phase: 'loading', progress: 0 },
      { phase: 'recognizing', done: 0, total: 2 },
      { phase: 'recognizing', done: 1, total: 2 },
      { phase: 'recognizing', done: 2, total: 2 },
    ]);
  });
});
