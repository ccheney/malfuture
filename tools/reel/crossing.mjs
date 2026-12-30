import { SandboxWorld } from '../../src/dev/sandbox/world.ts';
import { sampleClosedPath } from '../../src/game/map/maglevPath.ts';

const ironbloom = 0;
const glassbone = 1;
const rustborn = 4;

// Aim the ambush towards screen right so the menu leaves the impact visible.
function frame(x, y, z, yaw, pitch, span, offset) {
  const a = (yaw * Math.PI) / 180;
  return { x: x - offset * Math.cos(a), y, z: z - offset * Math.sin(a), yaw, pitch, span };
}

function battery(sim, team, type, x, z, target, cooldown) {
  const entity = sim.findEntityById(target);
  const unit = sim.spawnUnit(team, type, x, z, Math.atan2(entity.x - x, entity.z - z));
  unit.cooldown = cooldown;
  if (!sim.issueAttack(unit.id, target)) throw new Error(`Cannot target ${target} with ${type}`);
}

export function train() {
  const sim = new SandboxWorld('sunken_harbor', 1642);
  sim.setDayNightEnabled(true);
  sim.setTimeOfDay(0.7);
  // Leave a clear view from the tracking camera through the bend and the impact.
  sim.erase(209, 85);
  sim.erase(217, 89);
  const { spline } = sim.worldMechanics.maglev;
  const duration = 4.2;

  // Rustborn fire in three waves as the train passes the freight platform.
  for (let i = 0; i < 3; i++) {
    battery(sim, rustborn, 'rocket', 201 + 2 * i, 72 - 2 * i, 'maglev:train', 0.15 * i);
    battery(sim, rustborn, 'tank', 218 + 3 * i, 90 + 0.6 * i, 'maglev:train', 1.8 + i * 0.32);
    battery(sim, rustborn, 'siege', 236 + 2 * i, 92 + i * 2, 'maglev:train', 2.38 + i * 0.14);
  }

  for (let i = 0; i < 2; i++) {
    const escort = sim.spawnUnit(ironbloom, 'gunship', 195 - 3 * i, 91 + 4 * i, 1.9);
    sim.issueMove(escort.id, 228, 80 + 4 * i);
  }

  return {
    sim,
    duration,
    camera(t) {
      const f = t / duration;
      // Sample the track continuously between simulation ticks, easing through the impact.
      const brake = Math.min(1, Math.max(0, (t - 2) / 1.2));
      const travel = Math.min(t, 3.2) - 0.6 * brake * brake;
      const p = sampleClosedPath(spline, 14.5 * travel);
      return frame(p.x, 3.3 + 0.7 * travel, p.z, -51 + 42 * f, 40 - 11 * f, 31 - 7 * f, 5.7 - 1.5 * f);
    },
  };
}

export function bridge() {
  const sim = new SandboxWorld('slag_delta', 1642);
  sim.setDayNightEnabled(true);
  sim.setTimeOfDay(0.65);
  const crossing = sim.worldMechanics.bridges[0];
  const { x, z } = crossing;
  const duration = 4.8;
  const target = 'bridge:' + crossing.id;

  const convoy = [];
  for (let i = 0; i < 10; i++) {
    const tank = sim.spawnUnit(ironbloom, 'tank', x + 4 - 3.2 * i, z + (i % 2 ? 0.85 : -0.85), Math.PI / 2);
    convoy.push(tank.id);
    sim.issueMove(tank.id, x + 24, z);
  }

  // Split the skimmers between the column and the bridge. Siege rounds finish the span.
  for (let i = 0; i < 4; i++) {
    battery(sim, glassbone, 'siege', x + 18.4, z - 5.5 + 3.6 * i, target, 1.68 + 0.18 * i);
    battery(
      sim,
      glassbone,
      'skimmer',
      x + 4 + i * 1.8,
      z - 10.5 + i * 1.7,
      i < 2 ? target : convoy[i],
      0.16 * i,
    );
  }

  return {
    sim,
    duration,
    camera(t) {
      const f = t / duration;
      return frame(x, crossing.y + 1.3, z, 126 + 27 * f, 32 + 14 * f, 42 - 6 * f, 6 + 0.5 * f);
    },
  };
}
