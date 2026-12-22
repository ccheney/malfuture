import { quarrySetup } from './quarry.js';
import type { Field } from './types.js';
import { ironbloomSetup } from './ironbloom.js';
import { glassboneSetup } from './glassbone.js';
import { chitinSetup } from './chitin.js';
import { aureliaSetup } from './aureliaShore.js';
import { rustbornSetup } from './rustborn.js';
export function setupOperation(sim: Field) {
  const e = sim.campaignRuntime!;
  if (e.scenarioId !== 'ironbloom-02') e.setFlag('campaign:encounters', 1);
  if (e.scenarioId === 'ironbloom-06') return quarrySetup(sim);
  if (e.definition.commandId === 'ironbloom') ironbloomSetup(sim);
  if (e.definition.commandId === 'glassbone') glassboneSetup(sim);
  if (e.definition.commandId === 'chitin') chitinSetup(sim);
  if (e.definition.commandId === 'aurelia') aureliaSetup(sim);
  if (e.definition.commandId === 'rustborn') rustbornSetup(sim);
}
