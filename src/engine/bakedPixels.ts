import { pixelPainters, type BakedName } from './pixelPainters.js';
import { surfaceReliefPixels } from './render/surfaceRelief.js';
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
