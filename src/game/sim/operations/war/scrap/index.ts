import type { OperationScript } from '../battle.js';
import { findersKeepers } from './ambush.js';
import { doubleOrNothing } from './salvage.js';
import { repossession } from './dies.js';
import { cutMeLoose } from './harbor.js';
import { stealTheFactory } from './migration.js';
import { shootTheCatch } from './cradle.js';
import { fiveBridges } from './estuary.js';
import { buildAMonster } from './monster.js';

export const scrap: Record<string, OperationScript> = {
  R1: findersKeepers,
  R2: doubleOrNothing,
  R3: repossession,
  R4: cutMeLoose,
  R5: stealTheFactory,
  R6: shootTheCatch,
  R7: fiveBridges,
  R8: buildAMonster,
};
