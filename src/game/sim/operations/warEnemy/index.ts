import type { WarOperation } from '../../../campaign/deadWeight/book.js';
import type { Field } from '../types.js';
import { warSites } from '../war/sites.js';
import { direct } from './command.js';
import { scout } from './intel.js';
import { warFronts } from './orders.js';
import { commandTime, loadArmy, saveArmy, type Command } from './state.js';
import { maintainBase, stopWork } from './supply.js';

export { orderWarGroup } from './command.js';
export { callWarReserve, deployWarEnemies } from './deployment.js';
export { warHeat } from './heat.js';

/** Half-second decisions, ordinary twenty-Hz combat, economy and travel. */
export function stepWarEnemies(sim: Field, op: WarOperation, dt: number): void {
  const rt = sim.campaignRuntime;
  if (!rt || sim.gameOver || sim.isNetClient || !(dt > 0)) return;
  if (op.code === 'I1' && rt.getFlag('dw:engaged') !== true) return;
  const previous = commandTime(sim);
  const now = previous + dt;
  rt.setFlag('dw:army:time', now);
  const think = previous === 0 || Math.floor(now * 2) !== Math.floor(previous * 2);
  if (think && op.code === 'R5') rt.setFlag('dw:heat:target', '');
  for (let team = 1; team <= op.enemies.length; team++) {
    const ts = sim.teams[team];
    if (!ts || ts.defeated) continue;
    if (rt.getFlag('dw:halt:' + team) === true && (ts.queues.vehicle.length || ts.queues.droid.length))
      stopWork(sim, team);
    if (!think) continue;
    const state = loadArmy(sim, team);
    if (!state) continue;
    const front = warFronts(op)[team - 1];
    if (!state.columns.length && (!front.production || state.stopped)) continue;
    const command: Command = { sim, op, front, team, now, state, sites: warSites(sim), visible: [] };
    scout(command);
    maintainBase(command);
    for (const column of state.columns) direct(command, column);
    state.columns = state.columns.filter((g) => g.ids.length);
    if (state.resting)
      for (const id of Object.keys(state.resting)) {
        if (!sim.unitById.has(Number(id))) delete state.resting[Number(id)];
      }
    saveArmy(sim, team, state);
  }
}
