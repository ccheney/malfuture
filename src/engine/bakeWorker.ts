/** Draws the fixed textures away from the main thread. See `bakePixelsAhead`. */
import { pixelPainters } from './pixelPainters.js';
import { WORK_STARTED } from './workAhead.js';

self.postMessage(WORK_STARTED);
const drawn = Object.entries(pixelPainters).map(([name, paint]) => [name, paint()] as const);
self.postMessage(drawn, { transfer: drawn.map(([, pixels]) => pixels.buffer) });
