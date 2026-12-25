import { smokeNoisePixels } from './render/smokeNoise.js';
import { panelInkPixels } from './render/panelInk.js';
import { terrainInkPixels } from './render/terrainInk.js';

/** Textures that come out the same every time. Free of WebGL and the DOM, so a worker can draw them. */
export const pixelPainters = {
  terrainInk: terrainInkPixels,
  panelInk: panelInkPixels,
  smokeNoise: smokeNoisePixels,
};
export type BakedName = keyof typeof pixelPainters;
