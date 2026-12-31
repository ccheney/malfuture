// Compiled in memory by verify-dead-weight.mjs for its disposable Chrome
// profile. The shipped app contains no test pilot or victory shortcut.
import { operationFor, type Plan } from '../src/game/campaign/deadWeight/book.js';
import { legendAppearance } from '../src/game/campaign/runtime/legendAppearances.js';
import { SIM_DT } from '../src/game/config.js';
import type { Field } from '../src/game/sim/operations/types.js';
import { Battle } from '../src/game/sim/operations/war/battle.js';
import { routes } from './deadWeightRoutes.js';

function playDeployedMission(sim: Field, id: string, plan: Plan) {
  const op = operationFor(id);
  if (!op || sim.campaignRuntime?.scenarioId !== id || sim.teams.length !== op.enemies.length + 1) {
    throw new Error('Deployment mismatch at ' + id);
  }
  const b = new Battle(sim, op, SIM_DT);
  const pilot = routes[op.code + plan];
  for (let second = Math.max(1, Math.ceil(sim.time)); second <= pilot.timeout && !b.ended && !sim.gameOver; second++) {
    const until = Math.round(second / SIM_DT);
    for (let tick = sim.tick; tick < until && !b.ended && !sim.gameOver; tick++) sim.step(SIM_DT);
    if (!b.ended && !sim.gameOver) pilot.orders(b, second);
  }
  if (!b.flag('win') || b.flag('plan:' + op.code) !== plan) {
    throw new Error(id + ' ' + plan + ' at tick ' + sim.tick + ' · ' + (b.flag('reason') || b.flag('report')));
  }
  const arrival = b.rt.getFlag('legend:arrival');
  const expected = legendAppearance(op.commandId, id);
  if (expected ? typeof arrival !== 'number' || arrival > SIM_DT : arrival !== undefined) {
    throw new Error(id + ' unexpected Legend arrival at ' + arrival);
  }
  return {
    tick: sim.tick,
    saves: b.rt.getState().checkpoints.length,
    command: op.code + plan,
    home: b.flag('home'),
    guest: typeof arrival === 'number',
  };
}

// Stop on the first crawler's death, then come back through a cold page
// load. A retreat away from the shift bunker lets the second ship land.
function playFoundryRecovery(sim: Field, retreat: boolean) {
  const op = operationFor('ironbloom-01')!;
  if (sim.campaignRuntime?.scenarioId !== op.id) throw new Error('Unexpected recovery field');
  const b = new Battle(sim, op, SIM_DT);
  if (retreat && (b.n('saved') !== 1 || b.rt.getState().checkpoints.length !== 2))
    throw new Error('Recovery lost the pit checkpoint');
  for (let t = 0; t < Math.round(105 / SIM_DT) && !b.ended && !sim.gameOver; t++) {
    if (retreat) {
      if (!(t % 10))
        b.send(
          b.units.filter((u) => u.team === 0).map((u) => u.id),
          'A1'
        );
    } else {
      if (b.n('saved') === 1) return sim.tick;
      if (!(t % Math.round(1 / SIM_DT))) routes.I1B.orders(b, Math.ceil(sim.time));
    }
    sim.step(SIM_DT);
  }
  if (!retreat || !b.flag('lost') || !String(b.flag('reason')).includes('1 of 2 targeting crawlers'))
    throw new Error('Expected the surviving crawler to land the ship, got ' + b.flag('reason'));
  return sim.tick;
}

Object.assign(globalThis, { playDeployedMission, playFoundryRecovery });
