import { pixelPainters, type BakedName } from './pixelPainters.js';
import { surfaceReliefPixels } from './render/surfaceRelief.js';
import { earlyWorker, workAhead } from './workAhead.js';

const baked = new Map<BakedName, Uint8Array>();

/** The pixels of one texture, drawn now unless the worker has them ready. An empty cache regenerates the same image after context loss. */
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

let relief: Uint8Array | null = null;
let carving: Promise<Uint8Array> | null = null;

const carveNow = (): Uint8Array => (relief ??= surfaceReliefPixels(bakedPixels('terrainInk')));

/**
 * The relief of every surface, carved now unless a worker is on it. Then this returns null, and `later` gets the
 * pixels when they are done.
 */
export function reliefPixels(later: (pixels: Uint8Array) => void): Uint8Array | null {
  if (relief || !carving) return carveNow();
  void carving.then(later);
  return null;
}

/** Carve the relief in a worker. It needs the finished ink, and nothing before the first match needs the relief. */
export function carveReliefAhead(): void {
  if (relief || carving) return;
  const carved = workAhead<Uint8Array>(
    () => {
      const worker = new Worker(new URL('./reliefWorker.ts', import.meta.url), { type: 'module' });
      worker.postMessage(bakedPixels('terrainInk'));
      return worker;
    },
    20_000,
    20_000
  );
  carving = carved().then((pixels) => {
    relief ??= pixels;
    carving = null;
    return carveNow();
  });
}

/** The driver owns the uploaded data. Keep no painter buffers between frames.
 * A pending relief job owns its own worker copy and may still finish later. */
export function releaseBakedPixels(): void {
  if (baked.size) baked.clear();
  relief = null;
}

export function retainedPixelBytes(): number {
  let sum = relief?.byteLength ?? 0;
  for (const pixels of baked.values()) sum += pixels.byteLength;
  return sum;
}
