import type { OperationScript } from '../battle.js';
import { brownout, landing } from './landing.js';
import { prizeLaw, scorchedEarth } from './works.js';
import { blackout, release } from './duels.js';
import { bailout, takeover } from './command.js';

export const fleet: Record<string, OperationScript> = {
  A1: landing,
  A2: brownout,
  A3: scorchedEarth,
  A4: prizeLaw,
  A5: blackout,
  A6: release,
  A7: takeover,
  A8: bailout,
};
