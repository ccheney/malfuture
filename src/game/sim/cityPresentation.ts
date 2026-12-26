import { SeededRNG } from '../../engine/math.js';
import { SIM_DT } from '../config.js';
import type { Simulation, SimEffect } from '../simulation.js';

/** One decorative world per active game. The render view owns its pose,
 * buffers and RNG. Only game events may notify it of explosions. */
interface City {
  source: Simulation;
  actors: Simulation;
  output: Simulation;
  lastTick: number;
  effects: SimEffect[];
}
const cities = new WeakMap<Simulation, City>();
export function activeCity(sim: Simulation) {
  return cities.get(sim)?.actors;
}

function makeCity(sim: Simulation, view: Simulation): City {
  const actors: Simulation = Object.create(view);
  Object.defineProperties(actors, {
    hoverTraffic: { value: sim.hoverTraffic.map((h) => ({ ...h })) },
    groundTraffic: { value: sim.groundTraffic.map((g) => ({ ...g })) },
    civilians: { value: sim.civilians.map((c) => ({ ...c })) },
    _ambientRng: { value: new SeededRNG(sim._ambientRng.state) },
    _ambientUnitMask: { value: new Uint8Array(sim._ambientUnitMask.length) },
    _fxSeq: { value: 0x40000000, writable: true },
    effects: { value: [] },
  });
  const output: Simulation = Object.create(actors);
  const effects: SimEffect[] = [];
  Object.defineProperty(output, 'effects', { value: effects });
  return { source: view, actors, output, effects, lastTick: sim.tick };
}

/** Called only for drawn battlefield frames. Skips catch-up work after seeks. */
export function cityFrame(sim: Simulation, view: Simulation): Simulation {
  let city = cities.get(sim);
  if (!city || city.source !== view || sim.tick < city.lastTick) {
    city = makeCity(sim, view);
    cities.set(sim, city);
  }
  const { actors, effects } = city;
  const steps = Math.min(4, sim.tick - city.lastTick);
  for (let i = 0; i < steps; i++) {
    let kept = 0;
    for (const fx of actors.effects) {
      fx.life -= SIM_DT;
      if (fx.life > 0) actors.effects[kept++] = fx;
    }
    actors.effects.length = kept;
    actors._updateAmbientCity(SIM_DT);
  }
  city.lastTick = sim.tick;
  effects.length = 0;
  for (const fx of view.effects) effects.push(fx);
  for (const fx of actors.effects) effects.push(fx);
  return city.output;
}
