import { battle as deploy } from '../tools/deadWeightTrial.js';
export { advance, order, construct, force, runTrial, type Orders } from '../tools/deadWeightTrial.js';

// Unit tests arrange a specific encounter at the instant of first contact.
// Full rehearsals and deployment tests start on the live construction clock.
export function battle(...args: Parameters<typeof deploy>) {
  const b = deploy(...args);
  if (b.flag('staging')) b.set('staging', false);
  return b;
}
