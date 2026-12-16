import type { OperationGoals } from './types.js';
import { ironbloomGoals } from './ironbloom.js';
import { glassboneGoals } from './glassbone.js';
import { chitinGoals } from './chitin.js';
import { aureliaGoals } from './aurelia.js';
import { rustbornGoals } from './rustborn.js';

export const operationGoals: OperationGoals = {
  ...ironbloomGoals,
  ...glassboneGoals,
  ...chitinGoals,
  ...aureliaGoals,
  ...rustbornGoals,
};
