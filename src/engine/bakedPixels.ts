import { pixelPainters, type BakedName } from './pixelPainters.js';
import { earlyWorker, workAhead } from './workAhead.js';

const baked = new Map<BakedName, Uint8Array>();

/** The pixels of one texture, drawn now unless the worker has them ready. Kept for a lost WebGL context. */
export function bakedPixels(name: BakedName): Uint8Array {
  let pixels = baked.get(name);
  if (!pixels) baked.set(name, (pixels = pixelPainters[name]()));
  return pixels;
}

/** Draw every texture in a worker. Whatever it cannot deliver is drawn on the main thread when needed. */
export function bakePixelsAhead(): () => Promise<void> {
  const drawn = workAhead<[BakedName, Uint8Array][]>(
    () => earlyWorker('bakeWorker') ?? new Worker(new URL('./bakeWorker.ts', import.meta.url), { type: 'module' })
  );
  return async () => {
    for (const [name, pixels] of (await drawn()) ?? []) if (!baked.has(name)) baked.set(name, pixels);
  };
}
