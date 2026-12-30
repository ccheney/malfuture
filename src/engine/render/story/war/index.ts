import type { StoryStage } from '../stage.js';
import { strike, transmission } from './opening.js';
import { foundryBattle, foundryReport, foundryEnd } from './iron.js';
import { glassBattle, glassReport, glassEnd } from './glass.js';
import { broodBattle, broodReport, broodEnd } from './brood.js';
import { fleetBattle, fleetReport, fleetEnd } from './fleet.js';
import { rustBattle, rustReport, rustEnd } from './rust.js';
import type { Step } from './staging.js';

const impact = new Set(['scale', 'wash', 'weight', 'foot', 'berth', 'through', 'buckle', 'get-off', 'coordinates']);
const publicRecord = new Set([
  'crossing',
  'crossing-wreck',
  'splice',
  'splice-wreck',
  'clocks',
  'seam',
  'grid',
  'factories',
  'marshaller',
  'arms',
]);
const studios = {
  ironbloom: { battle: foundryBattle, report: foundryReport, end: foundryEnd },
  glassbone: { battle: glassBattle, report: glassReport, end: glassEnd },
  chitin: { battle: broodBattle, report: broodReport, end: broodEnd },
  aurelia: { battle: fleetBattle, report: fleetReport, end: fleetEnd },
  rustborn: { battle: rustBattle, report: rustReport, end: rustEnd },
};

export function directWarFilm(s: StoryStage) {
  const key = s.art;
  if (impact.has(key)) return strike(s);
  if (publicRecord.has(key)) return transmission(s);
  const [step, code, take] = key.split('-');
  const director = studios[s.command];
  if (step === 'end') return director.end(s, take);
  if (/^[IGCAR][1-9]$/.test(code)) return director.battle(s, Number(code[1]), step as Step);
  return director.report(s);
}
