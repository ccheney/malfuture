import type { OperationScript } from '../battle.js';
import { bait, brake, drill } from './shafts.js';
import { armor, ducts } from './ambush.js';
import { scale } from './scale.js';
import { stomachs } from './banks.js';
import { entrance } from './market.js';
export { aliveBed, belt, erupt, grow, scorch, titan } from './colony.js';

export const brood: Record<string, OperationScript> = {
  C1: drill,
  C2: bait,
  C3: brake,
  C4: ducts,
  C5: armor,
  C6: scale,
  C7: stomachs,
  C8: entrance,
};
