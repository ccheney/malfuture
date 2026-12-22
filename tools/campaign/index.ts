import { quarryPilots } from './quarry.js';
import type { Pilots } from './pilot.js';
import { ironbloomPilots } from './ironbloom.js';
import { glassbonePilots } from './glassbone.js';
import { chitinPilots } from './chitin.js';
import { aureliaPilots } from './aurelia.js';
import { rustbornPilots } from './rustborn.js';

export const operationPilots: Pilots = {
  ...ironbloomPilots,
  ...quarryPilots,
  ...glassbonePilots,
  ...chitinPilots,
  ...aureliaPilots,
  ...rustbornPilots,
};
