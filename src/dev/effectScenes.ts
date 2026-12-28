/**
 * Dev-only combat scenes for judging effects. Every scene uses the real simulation: units are killed,
 * weapons fire and strikes land through the same methods as a match, so the strip shows match art.
 */
import { FACTION_ORDER, UNITS } from '../game/config.js';
import { MAP_SIZE } from '../engine/math.js';
import type { DisasterSystem } from '../game/disasterSystem.js';
import { BIOME } from '../game/mapGen.js';
import { scoreHoleSite } from '../game/sim/blackHole.js';
import { vortex } from '../game/sim/fieldDisasters.js';
import type { SimBuildingState, SimUnitState } from '../game/simulation.js';
import { SandboxWorld } from './sandbox/world.js';

export interface EffectStage {
  sim: SandboxWorld;
  /** Place an actor on screen axes: `across` runs to the right, `down` runs toward the viewer. */
  unit(team: number, type: string, across: number, down: number, facing?: number): SimUnitState;
  building(team: number, type: string, across: number, down: number): SimBuildingState;
  at(across: number, down: number): { x: number; y: number; z: number };
  fire(from: SimUnitState | SimBuildingState, to: SimUnitState | SimBuildingState): void;
  team: number;
  enemy: number;
}

export interface EffectScene {
  /** World units across one frame of the close view. */
  span: number;
  /** Seconds after the trigger. Defaults to the shared blast timeline. */
  times?: number[];
  /** Where to stage the scene. Defaults to the cleared pad of the first spawn. */
  place?(sim: SandboxWorld): { x: number; z: number };
  /** Keeps the camera on something that travels. */
  follow?(sim: SandboxWorld): { x: number; z: number } | null;
  /** Places the actors and returns the trigger. */
  setup(stage: EffectStage): () => void;
}

export const BLAST_TIMES = [0.03, 0.1, 0.25, 0.5, 0.9, 1.6];
const SHOT_TIMES = [0.03, 0.08, 0.15, 0.25, 0.4, 0.6];
/** Headings along the screen at the default camera yaw. */
const RIGHT = Math.PI * 0.25;
const LEFT = Math.PI * 1.25;

function death(type: string, projectile: string, team?: number): EffectScene {
  return {
    span: UNITS[type]?.category === 'droid' ? 8 : 13,
    setup: ({ sim, unit, ...stage }) => {
      const u = unit(team ?? stage.enemy, type, 0, 0);
      unit(team ?? stage.enemy, 'tank', 4.6, 0.6);
      return () => sim.killUnit(u, null, projectile);
    },
  };
}

function collapse(type: string, projectile: string): EffectScene {
  return {
    span: 24,
    setup: ({ sim, unit, building, enemy }) => {
      const b = building(enemy, type, 0, 0);
      unit(enemy, 'tank', -7, 3);
      return () => sim.killBuilding(b, null, projectile);
    },
  };
}

function burst(profile: string, radius: number, type = 'explosion', life = 0.5): EffectScene {
  return {
    span: Math.max(9, radius * 5),
    setup: ({ sim, unit, at, enemy }) => {
      unit(enemy, 'tank', 0, 0);
      const p = at(-0.4, 0.5);
      return () =>
        void sim.pushEffect({
          type,
          blastProfile: profile,
          x: p.x,
          y: p.y + 0.6,
          z: p.z,
          radius,
          life,
          maxLife: life,
        } as never);
    },
  };
}

function disaster(type: string, span: number, times: number[], start?: (system: DisasterSystem) => void): EffectScene {
  return {
    span,
    times,
    setup: ({ sim, at }) => {
      const p = at(0, 0);
      return () => {
        const system = sim.disasters as unknown as DisasterSystem;
        system.triggerDisaster(type, { wx: p.x, wz: p.z, x: p.x, z: p.z, skipCinematic: true } as never);
        start?.(system);
      };
    },
  };
}

const vortexAt = (sim: SandboxWorld) => {
  const event = (sim.disasters as unknown as DisasterSystem).activeDisaster;
  return event ? vortex(event) : null;
};

const busiestBlock = (sim: SandboxWorld) => {
  let best = { x: 0, z: 0 },
    most = -Infinity;
  for (const p of sim.destructibleProps) {
    const score = scoreHoleSite(sim as never, 1, p.x, p.z);
    if (score > most) {
      most = score;
      best = { x: p.x, z: p.z };
    }
  }
  return best;
};

/** The hole crosses the busiest city block on the map, with a column of vehicles and a base in its way. */
const vortexScene: EffectScene = {
  ...disaster('gravity_vortex', 62, [2.9, 5, 8, 12, 16, 19.95]),
  follow: vortexAt,
  place: busiestBlock,
  setup: (stage) => {
    const trigger = disaster('gravity_vortex', 0, []).setup(stage);
    return () => {
      trigger();
      const event = (stage.sim.disasters as unknown as DisasterSystem).activeDisaster!;
      const types = ['tank', 'droid', 'siege', 'rocket', 'scout', 'gunship', 'harvester'];
      for (let i = 0; i < 28; i++) {
        const p = vortex(event, 0.16 + i * 0.026);
        const a = i * 2.4;
        stage.sim.spawnUnit(
          i % 2 ? stage.enemy : stage.team,
          types[i % 7],
          p.x + Math.cos(a) * 5,
          p.z + Math.sin(a) * 5,
          a
        );
      }
    };
  },
};

/** Eruptions beside a bridge, which must hide the jets behind it. */
const acidScene: EffectScene = {
  ...disaster('acid_surge', 24, [1, 1.6, 2.2, 2.8, 3.4, 4]),
  place: (sim) => {
    const { map } = sim;
    const acid = (x: number, z: number) => {
      const { tx, tz } = map.worldToTile(x, z);
      return map.biomes[tz * MAP_SIZE + tx] === BIOME.SEEP;
    };
    let best = { x: 0, z: 0 },
      most = -1;
    for (const b of sim.worldMechanics?.bridges ?? []) {
      let pool = 0;
      for (let i = 0; i < 90; i++)
        if (acid(b.x + Math.cos(i * 2.4) * Math.sqrt(i), b.z + Math.sin(i * 2.4) * Math.sqrt(i))) pool++;
      if (pool > most) {
        most = pool;
        best = { x: b.x, z: b.z };
      }
    }
    return best;
  },
};

/** The storm gathers over a city block with a column of vehicles under it. */
const ionScene: EffectScene = {
  ...disaster('ion_storm', 60, [0.7, 1, 2, 5, 9, 14]),
  place: busiestBlock,
  setup: (stage) => {
    const types = ['tank', 'droid', 'siege', 'rocket', 'scout', 'gunship'];
    types.forEach((type, i) => stage.unit(i % 2 ? stage.enemy : stage.team, type, i * 5 - 13, 6 + (i % 3) * 4));
    return disaster('ion_storm', 0, []).setup(stage);
  },
};

/** One lane per shooter, so weapon families or factions can be compared in a single frame. */
function volley(lanes: Array<[team: number, type: string, target?: string]>, reach = 8, span = 14): EffectScene {
  return {
    span,
    times: SHOT_TIMES,
    setup: ({ unit, fire }) => {
      const pairs = lanes.map(([team, type, target = 'tank'], i) => {
        const down = (i - (lanes.length - 1) / 2) * 3.4;
        const from = unit(team, type, -reach / 2, down, RIGHT);
        const to = unit((team + 1) % FACTION_ORDER.length, target, reach / 2, down, LEFT);
        to.hp = to.maxHp = 1e6;
        return [from, to] as const;
      });
      return () => pairs.forEach(([from, to]) => fire(from, to));
    },
  };
}

const everyFaction = (type: string, target?: string) =>
  FACTION_ORDER.map((_, team): [number, string, string?] => [team, type, target]);

export const EFFECT_SCENES: Record<string, EffectScene> = {
  shell: burst('heavy_armor', 1.2),
  artillery: burst('heavy_armor', 3.4),
  fuel: burst('fuel_thermobaric', 4.2, 'explosion', 0.9),
  crystal: burst('crystal_vitrix', 4.5, 'voltaic_burst', 0.9),
  plasma: burst('emp_plasma', 4.5, 'explosion', 0.7),
  debris: burst('debris_puff', 1.9, 'explosion', 0.59),
  crash: burst('air_crash', 3.1, 'explosion', 0.87),
  droid: death('droid', 'tracer'),
  scout: death('scout', 'tracer'),
  tank: death('tank', 'shell'),
  tankPrism: death('tank', 'prism'),
  tankRail: death('tank', 'rail'),
  tankEmp: death('tank', 'emp'),
  tankAcid: death('tank', 'chem'),
  tankFlame: death('tank', 'flame'),
  flamer: death('flamer', 'missile'),
  empwalker: death('empwalker', 'shell'),
  deaths: {
    span: 40,
    setup: ({ sim, unit }) => {
      const doomed = FACTION_ORDER.map((_, team) => unit(team, 'tank', (team - 2) * 8, 0));
      return () => doomed.forEach((u) => sim.killUnit(u, null, 'shell'));
    },
  },
  harvester: {
    span: 13,
    setup: ({ sim, unit, enemy }) => {
      const u = unit(enemy, 'harvester', 0, 0);
      u.cargo = u.cargoCapacity;
      return () => sim.killUnit(u, null, 'shell');
    },
  },
  factory: collapse('factory', 'shell'),
  power: collapse('power', 'missile'),
  tech: collapse('tech', 'shell'),
  obelisk: collapse('obelisk', 'rail'),
  turret: collapse('turret', 'shell'),
  guns: volley(
    [
      [0, 'droid', 'droid'],
      [0, 'tank'],
      [0, 'rocket'],
      [0, 'siege'],
    ],
    8,
    18
  ),
  energy: volley([
    [1, 'railgun'],
    [1, 'empwalker'],
    [3, 'skimmer'],
  ]),
  chem: volley(
    [
      [2, 'purge', 'droid'],
      [4, 'flamer'],
      [0, 'flamer'],
    ],
    6,
    11
  ),
  tanks: volley(everyFaction('tank'), 8, 21),
  droids: volley(everyFaction('droid', 'droid'), 7, 21),
  rockets: volley(everyFaction('rocket'), 9, 21),
  flames: volley(everyFaction('flamer'), 6, 21),
  prism: {
    span: 21,
    times: SHOT_TIMES,
    setup: ({ unit, building, fire, team, enemy }) => {
      const from = building(team, 'obelisk', -6, 0);
      const to = unit(enemy, 'tank', 6, 0);
      to.hp = to.maxHp = 1e6;
      return () => fire(from, to);
    },
  },
  emp: {
    span: 40,
    setup: ({ building, unit, fire, team, enemy }) => {
      const from = building(team, 'emptower', 0, 0);
      const to = unit(enemy, 'tank', 7, 2);
      to.hp = to.maxHp = 1e6;
      return () => fire(from, to);
    },
  },
  shield: volley(
    [
      [2, 'droid', 'tank'],
      [2, 'tank', 'tank'],
      [2, 'rocket', 'tank'],
    ],
    8,
    14
  ),
  dome: {
    span: 34,
    times: SHOT_TIMES,
    setup: ({ building, unit, fire, team, enemy }) => {
      const to = building(enemy, 'aegis_dome', 5, 0);
      const from = unit(team, 'tank', -9, 0, RIGHT);
      return () => fire(from, to);
    },
  },
  sam: {
    span: 26,
    times: [0.1, 0.25, 0.5, 0.75, 0.95, 1.2],
    setup: ({ building, unit, fire, team, enemy }) => {
      const from = building(team, 'sam', -8, 3);
      const to = unit(enemy, 'gunship', 8, -2);
      to.hp = to.maxHp = 1e6;
      return () => fire(from, to);
    },
  },
  gunship: {
    span: 26,
    times: [0.1, 0.3, 0.6, 0.9, 1.3, 1.9],
    setup: ({ sim, unit, enemy }) => {
      const u = unit(enemy, 'gunship', -5, 0, RIGHT);
      return () => sim.killUnit(u, null, 'missile');
    },
  },
  strike: {
    span: 34,
    setup: ({ sim, unit, at, team, enemy }) => {
      for (let i = 0; i < 6; i++) unit(enemy, i % 2 ? 'tank' : 'droid', (i % 3) * 4 - 4, i < 3 ? -2 : 2);
      const p = at(0, 0);
      return () => void sim._resolveCatalystStrikeImpact(team, p.x, p.z);
    },
  },
  orbital: disaster('orbital_crash', 90, [0.05, 0.2, 0.5, 1, 1.7, 2.6], (d) => {
    if (d.activeDisaster) d._executeOrbitalImpact(d.activeDisaster);
  }),
  // The first rock lands a quarter of the way into the shower.
  meteors: disaster('meteor_shower', 70, [4.2, 4.55, 4.75, 5.1, 5.7, 6.6]),
  vortex: vortexScene,
  ion: ionScene,
  acid: acidScene,
  battle: {
    span: 36,
    times: [0.2, 0.7, 1.2, 1.7, 2.4, 3.2],
    setup: ({ unit, sim }) => {
      const mix = ['tank', 'droid', 'rocket', 'tank', 'flamer', 'droid', 'railgun', 'siege', 'purge', 'tank'];
      mix.forEach((type, i) => {
        for (const side of [0, 1]) {
          const sign = side ? 1 : -1;
          unit(side ? 2 : 0, type, sign * (3.5 + (i % 2) * 3.4), (i - 4.5) * 2.5, side ? LEFT : RIGHT);
        }
      });
      for (const u of sim.units) {
        u.hp = Math.min(u.hp, u.maxHp * 0.45);
        u.cooldown = 0;
      }
      return () => {};
    },
  },
};
