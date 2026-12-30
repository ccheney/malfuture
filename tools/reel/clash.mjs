import { SandboxWorld } from '../../src/dev/sandbox/world.ts';
import { clearGround } from './ground.mjs';

// Aurelia's tanks face a Chitin swarm at dusk.
export function clash() {
  const sim = new SandboxWorld('wasteland', 717);
  const x = 156;
  const z = 230;
  sim.setDayNightEnabled(true);
  sim.setTimeOfDay(0.618);
  clearGround(sim, x - 33, z - 17, x + 18, z + 35);
  for (let row = -3; row <= 3; row++) {
    for (const side of [-1, 1]) {
      const team = side === 1 ? 2 : 3;
      const line =
        side === 1
          ? ['tank', 'swarmer', 'flamer', 'tank', 'rocket', 'tank', 'flamer']
          : ['railgun', 'rocket', 'tank', 'tank', 'tank', 'droid', 'tank'];
      const rear = side === 1 ? 'swarmer' : 'railgun';
      for (const [rank, type] of [line[row + 3], rear].entries()) {
        if (rank === 1 && row % 2) continue;
        const unit = sim.spawnUnit(
          team,
          type,
          x + side * (4.0 + rank * 4.1 + Math.sin(row * 1.6)),
          z + row * 3.3 + side * 0.8,
          (-side * Math.PI) / 2,
        );
        unit.cooldown = (((row + 3) * 3 + rank + side + 1) % 7) * 0.13;
        unit.hp *= rank ? 0.87 : 0.55 + (row + 3) * 0.065;
        sim.issueMove(unit.id, x - side * 14, unit.z, { attackMove: true });
      }
    }
  }
  return {
    sim,
    duration: 5,
    camera(t) {
      const a = t / 5;
      return {
        x: x - 4.4 + 5.5 * a,
        y: sim.map.getHeightAtWorld(x, z) + 1.55,
        z: z + 7 - 10 * a,
        yaw: 62 - 43 * a,
        pitch: 18 + 19 * a,
        span: 12 + 13 * a,
      };
    },
  };
}
