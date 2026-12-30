import type { Trial } from './deadWeightOrders.js';
import { fleetTrials } from './deadWeightFleet.js';
import { ironbloom } from './deadWeightIron.js';
import { glassbone } from './deadWeightGlass.js';
import { chitin } from './deadWeightBrood.js';
import { finales } from './deadWeightFinales.js';
import { rustborn, rustbornAlt } from './deadWeightRust.js';

export const routes: Record<string, Trial> = {
  ...ironbloom,
  ...glassbone,
  ...chitin,
  ...fleetTrials,
  ...rustborn,
  ...rustbornAlt,
  ...finales,
};
