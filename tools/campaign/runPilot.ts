// A neutral order driver used by the CLI and the continuous campaign test.
// It can choose units, issue normal orders and wait for gameplay to respond.
import { SIM_DT } from '../../src/game/config.js';
import type { Pilot } from './pilot.js';
import { operationPilots } from './index.js';

export function runPilot({ sim, map, def, build }: Pick<Pilot, 'sim' | 'map' | 'def' | 'build'>) {
  const run = operationPilots[def.id];
  if (!run) return false;
  const wait: Pilot['wait'] = (condition, limit = 1800) => {
    for (let i = 0; i < limit && !sim.gameOver && !condition(); i++) sim.step(SIM_DT);
    return condition();
  };
  const move: Pilot['move'] = (coord, ids, attack = true) => {
    const p = map.campaign.cells[coord].worldCenter;
    const movers = sim.units.filter(
      (u) =>
        u.team === 0 &&
        !u.dead &&
        u.hp > 0 &&
        !u.isDecoy &&
        !u.garrisonedIn &&
        (ids ? ids.includes(u.id) : u.type !== 'harvester' && u.type !== 'salvager')
    );
    if (!movers.length) return false;
    const send = () =>
      sim.issueMove(
        movers.filter((u) => !u.dead && u.hp > 0).map((u) => u.id),
        p.x,
        p.z,
        { attackMove: attack }
      );
    send();
    for (let t = 0; t < 2400 && !sim.gameOver; t++) {
      sim.step(SIM_DT);
      const alive = movers.filter((u) => !u.dead && u.hp > 0);
      if (!alive.length) return false;
      if (alive.some((u) => Math.hypot(u.x - p.x, u.z - p.z) <= 8)) return true;
      if (t % 80 === 79 && alive.every((u) => u.state === 'IDLE')) send();
    }
    return false;
  };
  run({ sim, map, def, build, move, wait });
  return true;
}
