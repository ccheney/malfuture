import { kiteModels } from '../../../assets/campaign/story/kite.js';
import { install, paint, concrete, iron, steel } from '../../../assets/environment/workshop.js';
import type { ModelMap } from '../../../assets/models.js';
import { prologueModels } from '../../../assets/campaign/story/prologue.js';
import { ironbloomModels } from '../../../assets/campaign/story/ironbloom.js';
import { glassboneModels } from '../../../assets/campaign/story/glassbone.js';
import { chitinModels } from '../../../assets/campaign/story/chitin.js';
import { rustbornModels } from '../../../assets/campaign/story/rustborn.js';
import { aureliaModels } from '../../../assets/campaign/story/aurelia.js';
import { broadcastModels } from '../../../assets/campaign/story/broadcast.js';
import { deadWeightModels } from '../../../assets/campaign/story/deadWeight.js';
import { fractureModels } from '../../../assets/campaign/story/fracture.js';
import { STORY_BOX, STORY_GLOW } from './compose.js';

// This library is loaded only when opening the campaign. The renderer
// shares existing GPU geometry and uploads new parts on first use.
export function storyModels() {
  const models: ModelMap = {};
  install(models, STORY_BOX, (w) => w.box(0, 0, 0, 1, 1, 1, paint([1, 1, 1], 0, 1)));
  install(models, STORY_GLOW, (w) => w.box(0, 0, 0, 1, 1, 1, paint([1, 1, 1], 1, 1)));
  install(models, 'story_platform', (w) => {
    w.box(0, -2.62, 0, 58, 5, 48, iron);
    const surfaces = [paint([0.185, 0.209, 0.242]), paint([0.167, 0.188, 0.235]), paint([0.184, 0.211, 0.247])];
    for (let i = -7; i <= 7; i++)
      for (let j = -6; j <= 6; j++) {
        w.box(i * 4, -0.086, j * 4, 3.982, 0.16, 3.982, surfaces[Math.abs(i * 7 + j * 3 + i * j) % 3]);
      }
    for (const side of [-1, 1]) {
      for (let i = -6; i <= 6; i++) {
        w.box(27.35 * side, 0.003, i * 4, 0.39, 0.01, 3.97, steel);
        w.box(27 * side, 0.003, i * 4, 0.06, 0.01, 2.82, concrete);
      }
      w.box(0, -1, side * 25.97, 60, 2.04, 0.08, steel);
    }
  });
  for (const build of [
    prologueModels,
    kiteModels,
    ironbloomModels,
    glassboneModels,
    chitinModels,
    aureliaModels,
    rustbornModels,
    broadcastModels,
    fractureModels,
    deadWeightModels,
  ])
    build(models);
  return models;
}
