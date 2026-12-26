/** Carves the surface relief away from the main thread. See `carveReliefAhead`. */
import { surfaceReliefPixels } from './render/surfaceRelief.js';

self.onmessage = ({ data: ink }: MessageEvent<Uint8Array>) => {
  const relief = surfaceReliefPixels(ink);
  self.postMessage(relief, { transfer: [relief.buffer] });
};
