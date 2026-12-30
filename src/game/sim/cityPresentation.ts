import { clamp, lerp, lerpAngle, SeededRNG } from '../../engine/math.js';
import { SIM_DT, SIM_TICK_HZ } from '../config.js';
import type { Simulation, SimEffect } from '../simulation.js';

interface Pose {
  x: number;
  y: number;
  z: number;
  yaw: number;
  vx?: number;
  vz?: number;
  bobPhase?: number;
  alive?: boolean;
  panicking?: boolean;
  panicTimer?: number;
}

// The fastest city traffic covers about one world unit per tick. Larger
// moves are route wraps or respawns, never journeys across the map.
const MAX_STEP_SQ = 2 ** 2;

/** Keep the mesh and its lights on the same pose. Reuse plain objects so
 * thousands of cars can share the same shape in the rendering hot path. */
function motion<T extends Pose>(source: T[]) {
  const actors = source.map((item) => ({ ...item }));
  const previous = source.map(({ x, y, z, yaw, vx, vz, bobPhase, alive }) => ({
    x,
    y,
    z,
    yaw,
    vx,
    vz,
    bobPhase,
    alive,
  }));
  const visible = source.map((item) => ({ ...item }));
  return {
    actors,
    capture() {
      for (let i = 0; i < actors.length; i++) {
        const a = actors[i];
        const p = previous[i];
        p.x = a.x;
        p.y = a.y;
        p.z = a.z;
        p.yaw = a.yaw;
        p.vx = a.vx;
        p.vz = a.vz;
        p.bobPhase = a.bobPhase;
        p.alive = a.alive;
      }
    },
    sample(alpha: number) {
      if (alpha === 1) return actors;
      for (let i = 0; i < actors.length; i++) {
        const a = actors[i];
        const p = previous[i];
        const out = visible[i];
        const dx = a.x - p.x;
        const dz = a.z - p.z;
        const t = dx * dx + dz * dz > MAX_STEP_SQ || p.alive !== a.alive ? 1 : alpha;
        out.x = lerp(p.x, a.x, t);
        out.y = lerp(p.y, a.y, t);
        out.z = lerp(p.z, a.z, t);
        out.yaw = lerpAngle(p.yaw, a.yaw, t);
        // Hover-car streaks use velocity for their heading.
        if (a.vx !== undefined && a.vz !== undefined) {
          out.vx = lerp(p.vx ?? a.vx, a.vx, t);
          out.vz = lerp(p.vz ?? a.vz, a.vz, t);
        }
        if (a.bobPhase !== undefined) {
          out.bobPhase = lerp(p.bobPhase ?? a.bobPhase, a.bobPhase, t);
          out.panicking = a.panicking;
          out.panicTimer = a.panicTimer;
        }
        if (a.alive !== undefined) out.alive = a.alive;
      }
      return visible;
    },
  };
}

/** One decorative world per active game. The render view owns its pose,
 * buffers and RNG. Only game events may notify it of explosions. */
const cities = new WeakMap<Simulation, ReturnType<typeof makeCity>>();
export function activeCity(sim: Simulation) {
  return cities.get(sim)?.actors;
}

function makeCity(sim: Simulation, view: Simulation, tick: number) {
  const hover = motion(sim.hoverTraffic);
  const road = motion(sim.groundTraffic);
  const people = motion(sim.civilians);
  const actors: Simulation = Object.create(view);
  Object.defineProperties(actors, {
    hoverTraffic: { value: hover.actors },
    groundTraffic: { value: road.actors },
    civilians: { value: people.actors },
    tick: { value: tick, writable: true },
    time: { value: tick * SIM_DT, writable: true },
    _ambientRng: { value: new SeededRNG(sim._ambientRng.state) },
    _ambientUnitMask: { value: new Uint8Array(sim._ambientUnitMask.length) },
    _fxSeq: { value: 0x40000000, writable: true },
    effects: { value: [] },
  });
  const output: Simulation = Object.create(view);
  const effects: SimEffect[] = [];
  Object.defineProperties(output, {
    hoverTraffic: { writable: true },
    groundTraffic: { writable: true },
    civilians: { writable: true },
    effects: { value: effects },
  });
  return { source: view, actors, output, hover, road, people, effects, lastTick: tick };
}

/** Called only for drawn battlefield frames. Skips catch-up work after seeks. */
export function cityFrame(sim: Simulation, view: Simulation, alpha = 1, guest = false): Simulation {
  // Guest ticks jump with snapshot arrivals. The playout clock advances
  // continuously between those arrivals and already accounts for jitter.
  const playout = sim.time * SIM_TICK_HZ;
  const tick = guest ? Math.floor(playout) : sim.tick;
  let city = cities.get(sim);
  if (!city || city.source !== view || tick < city.lastTick) {
    city = makeCity(sim, view, tick);
    cities.set(sim, city);
  }
  const { actors, effects, output, hover, road, people } = city;
  const steps = Math.min(4, tick - city.lastTick);
  for (let i = 0; i < steps; i++) {
    if (i === steps - 1) {
      hover.capture();
      road.capture();
      people.capture();
    }
    let kept = 0;
    for (const fx of actors.effects) {
      fx.life -= SIM_DT;
      if (fx.life > 0) actors.effects[kept++] = fx;
    }
    actors.effects.length = kept;
    // Emitters and vertical bobbing use the time of this decorative step,
    // even when several ticks arrived in one replay or guest frame.
    actors.tick = tick - steps + i + 1;
    actors.time = actors.tick * SIM_DT;
    actors._updateAmbientCity(SIM_DT);
  }
  city.lastTick = tick;
  const fraction = guest ? playout - tick : clamp(alpha, 0, 1);
  output.hoverTraffic = hover.sample(fraction);
  output.groundTraffic = road.sample(fraction);
  output.civilians = people.sample(fraction);
  effects.length = 0;
  for (const fx of view.effects) effects.push(fx);
  for (const fx of actors.effects) effects.push(fx);
  return city.output;
}
