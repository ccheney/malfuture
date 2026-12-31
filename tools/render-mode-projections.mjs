// node tools/render-mode-projections.mjs
// Render the mode cards in an isolated local browser. The menu uses these
// transparent images so it never needs to spin up a second renderer.
import { writeFileSync } from 'node:fs';
import { runInLocalPage, runToolMain } from './cdp-browser.mjs';
import { renderFormations } from './render-formations.mjs';

// Each shot specifies pitch, camera distance, vertical framing and a formation.
// Actors use [model, scale, lateral offset, distance behind the leader, yaw].
const cast = {
  'glassbone-tank': [
    0.435,
    21.3,
    1.54,
    [
      ['tank', 1.07, 0, 0, -0.7],
      ['tank', 0.68, -6.7, 4.7, -0.69],
      ['tank', 0.68, 6.7, 4.7, -0.84],
    ],
  ],
  'ironbloom-siege': [
    0.403,
    22.8,
    1.79,
    [
      ['siege', 1.04, 0, 0, -0.61],
      ['turret', 0.56, -6.35, 2.8, -0.72],
      ['turret', 0.56, 6.35, 2.8, -0.4],
    ],
  ],
  'aurelia-obelisk': [
    0.32,
    24.7,
    3.68,
    [
      ['obelisk', 1.03, 0, 2, -0.72],
      ['wallturret', 0.45, -4.6, 1.05, -0.72],
      ['wallturret', 0.45, 4.6, 1.05, -0.72],
      ['tank', 0.33, -7.12, -1.2, -0.48],
      ['tank', 0.33, 7.12, -1.2, -0.48],
    ],
  ],
  'chitin-superweapon': [
    0.41,
    22.9,
    2.12,
    [
      ['superweapon', 1.09, 0, 1, -0.76],
      ['swarmer', 0.41, -5.7, 0, -0.96],
      ['swarmer', 0.41, 5.7, 0, -0.54],
      ['swarmer', 0.34, -7, 3.8, -0.8],
      ['swarmer', 0.34, 7.3, 3.8, -0.45],
    ],
  ],
  'rustborn-mcv': [
    0.42,
    21.7,
    2.1,
    [
      ['mcv', 1, 0, 1, -0.77],
      ['towrig', 0.53, -6.4, 1, -0.8],
      ['towrig', 0.53, 6.5, 2.5, -0.87],
    ],
  ],
  'glassbone-empwalker': [
    0.35,
    23.4,
    3.55,
    [
      ['empwalker', 0.97, 0, 1, -0.5],
      ['rocket', 0.52, -4.4, -0.42, -0.52],
      ['droid', 0.53, 4.3, -0.42, -0.71],
      ['droid', 0.49, -7.6, 2.3, -0.87],
      ['rocket', 0.49, 7.6, 2.3, -0.47],
    ],
  ],
};
runToolMain(async () => {
  const sprites = await runInLocalPage(renderFormations, cast);
  for (const [name, url] of Object.entries(sprites)) {
    const file = new URL('../assets/lobby-bg/briefs/' + name + '.webp', import.meta.url);
    writeFileSync(file, Buffer.from(url.split(',')[1], 'base64'));
    console.log('Rendered', name);
  }
});
