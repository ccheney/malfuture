import { MAP_SIZE } from '../../../engine/math.js';
import { CRYSTAL_VIRIDIAN } from '../../crystalSim.js';
import type { SurveyGridCoord } from '../../campaign/types.js';
import type { WarOperation } from '../../campaign/deadWeight/book.js';
import { homeForChapter } from '../../campaign/deadWeight/preparations.js';
import type { Simulation } from '../../simulation.js';
import { placeObjective, spawnCrew } from './encounter.js';
import type { Field } from './types.js';

import { Battle } from './war/battle.js';
import type { WarActor } from './war/sites.js';

function armor(sim: Simulation, op: WarOperation, actor: WarActor | undefined, extra: number) {
  if (!actor || actor.hp <= 0) return;
  const wounds = actor.maxHp - actor.hp;
  new Battle(sim as Field, op, 0).health(actor, Math.ceil(actor.maxHp * (1 + extra)));
  actor.hp -= wounds;
}

function feeder(field: Field): void {
  const crystals = field.crystalSim;
  if (!crystals) return;
  const from = field.map.campaign.cells.C3.center;
  const to = field.map.campaign.cells.B3.center;
  // One fertile tile per column, detouring around solid roads and occupied ground.
  for (let x = from.tx - 3; x > to.tx + 2; x--) {
    for (let i = 0; i <= 24; i++) {
      const z = from.tz + Math.ceil(i / 2) * (i % 2 ? -1 : 1);
      const tile = z * MAP_SIZE + x;
      if (
        !crystals.canTileGrowCrystal(x, z, undefined, undefined, true) ||
        crystals.amount[tile] > 0 ||
        field.buildings.some((b) => b.hp > 0 && x >= b.tx && x < b.tx + b.w && z >= b.tz && z < b.tz + b.h)
      )
        continue;
      crystals.amount[tile] = 12;
      crystals.roots[tile] = 1;
      crystals.variant[tile] = CRYSTAL_VIRIDIAN;
      crystals.rootVariant[tile] = CRYSTAL_VIRIDIAN;
      crystals.growthScale[tile] = 0.6;
      break;
    }
  }
  crystals.rebuildRenderData();
}

/** Preparations consist of ordinary persistent actors, hit points or living crystal.
 * The runtime flag prevents duplicate grants if an initial checkpoint is re-entered. */
export function applyWarPreparation(sim: Simulation, op: WarOperation, choice: unknown): void {
  const runtime = sim.campaignRuntime;
  if (!runtime || runtime.getFlag('dw:equipped') || (choice !== 'A' && choice !== 'B')) return;
  const visit = homeForChapter(op.commandId, op.index);
  if (!visit) return;
  const field = sim as Field;
  const crew = (cell: SurveyGridCoord, types: readonly string[], extra = 0) => {
    const joined = spawnCrew(field, 0, cell, types);
    if (extra) for (const actor of joined) armor(sim, op, actor, extra);
    return joined;
  };
  const wall = () => {
    for (let i = 0; i < 3; i++) placeObjective(field, 0, 'wall', 'B3');
  };
  const site = (key: string, extra: number) => {
    const id = Number(runtime.getFlag('dw:site:' + key));
    armor(sim, op, sim.buildingById.get(id) ?? sim.unitById.get(id), extra);
  };
  runtime.setFlag('dw:equipped', visit.choices[choice].title);
  switch (op.code + choice) {
    case 'I2A':
      crew('C4', ['droid', 'droid']);
      break;
    case 'I2B':
    case 'C2B':
      wall();
      break;
    case 'I5A':
      crew('A3', ['flamer']);
      break;
    case 'I5B':
      crew('A3', ['engineer', 'engineer'], 0.5);
      break;
    case 'I8A':
      crew('B4', ['droid', 'droid', 'engineer']);
      break;
    case 'I8B':
      crew('B2', ['tank']);
      break;
    case 'G2A':
      crew('C3', ['scout']);
      break;
    case 'G2B':
      site('vault', 0.5);
      break;
    case 'G5A':
      crew('B2', ['engineer', 'droid', 'droid']);
      break;
    case 'G5B':
      crew('D4', ['tank']);
      break;
    case 'G8B':
      crew('B3', ['rocket', 'rocket']);
      break;
    case 'C2A':
      crew('B4', ['droid', 'droid', 'droid']);
      break;
    case 'C5A':
      crew('C3', ['purge', 'purge']);
      break;
    case 'C5B':
      feeder(field);
      break;
    case 'C8A':
      crew('C5', ['siege']);
      break;
    case 'C8B':
      crew('C5', ['tank', 'tank'], 0.4);
      break;
    case 'A2A':
      site('west', 0.35);
      site('east', 0.35);
      break;
    case 'A2B':
      crew('C4', ['droid', 'droid', 'rocket']);
      break;
    case 'A5A':
      placeObjective(field, 0, 'power', 'D2');
      break;
    case 'A5B':
      site('platform', 0.5);
      break;
    case 'A8A':
      crew('A2', ['dropship']);
      break;
    case 'A8B':
      crew('A2', ['gunship', 'gunship'], 0.3);
      break;
    case 'R2A':
      crew('B4', ['salvager']);
      break;
    case 'R2B':
      armor(
        sim,
        op,
        sim.units.find((u) => u.team === 0 && u.type === 'salvager' && u.hp > 0) ?? crew('B4', ['salvager'])[0],
        1
      );
      break;
    case 'R5A':
      crew('A3', ['tank']);
      break;
    case 'R5B':
      site('garage', 0.75);
      break;
    case 'R8A':
      site('shop', 0.75);
      break;
    // The mirror and ram are fitted on their first deployment.
    case 'R8B':
    case 'G8A':
      runtime.setFlag('dw:fitOnUse', true);
      break;
  }
}

export function stepWarPreparation(sim: Simulation, op: WarOperation): void {
  const runtime = sim.campaignRuntime;
  if (!runtime?.getFlag('dw:fitOnUse')) return;
  if (op.code === 'R8') {
    const rig = sim.units.find((u) => u.team === 0 && u.type === 'leviathan' && u.hp > 0 && !u.isDecoy);
    if (!rig) return;
    armor(sim, op, rig, 0.5);
  } else if (op.code === 'G8') {
    const hero = sim.legends.get(0);
    if (!hero?.sensor || hero.faction !== 'glassbone' || hero.ready[0] <= 0) return;
    hero.ready[0] = 0;
  } else return;
  runtime.setFlag('dw:fitOnUse', false);
}
