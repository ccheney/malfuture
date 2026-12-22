import { buildFilletedMaglevPath, projectMaglevPath, sampleClosedPath } from '../../game/map/maglevPath.js';
import { clamp } from '../math.js';
import type { RenderMapLike, RenderSimulationLike } from './programsAndBuffers.js';

// Marks on the open apron of the northwest waystation, left to right from
// the platform camera. The last two numbers follow the English speaker cues.
const marks = [
  ['ironbloom', 0, 95.19, 122.2, 9.72, 14.39],
  ['glassbone', 2, 95.25, 125.05, 14.39, 18.65],
  ['chitin', 4, 94.37, 127.47, 18.65, 23.59],
  ['rustborn', 3, 92.23, 128.9, 23.59, 29.3],
  ['aurelia', 1, 89.58, 129.37, 29.3, 36.46],
] as const;
const core = { id: 1, x: 92.1, z: 124.39, exposed: true };

function stage(city: RenderSimulationLike, map: RenderMapLike) {
  const spline = buildFilletedMaglevPath(map.maglevRoute ?? []);
  const waystations = (map.waystations ?? []).map((station) => ({
    ...station,
    ...projectMaglevPath(spline, station.x ?? 0, station.z ?? 0),
    owner: -1,
  }));
  const dock = waystations[3];
  if (!dock || !spline.totalLen) return;
  // Stop the middle carriage beneath the canopy.
  const stop = dock.arcDist + 4.65;
  const train = {
    ...sampleClosedPath(spline, stop),
    state: 'moving',
    cars: [sampleClosedPath(spline, stop - 4.8), sampleClosedPath(spline, stop - 9.6)],
  };
  const actors = marks.map(([faction, , x, z], team) => ({
    id: team + 1,
    team,
    faction,
    type: 'scout',
    x,
    z,
    yaw: 0,
  }));
  const portraits = actors.map(({ faction, id }) => ({ id, faction, style: 'first', core: 0 }));
  // The entity pass only needs a model lookup. Never construct a LegendSystem
  // or use a player's roster, team colors or live objective positions here.
  Object.assign(city, {
    teams: marks.map(([faction, colorIndex]) => ({ faction, colorIndex })),
    units: actors,
    legends: { get: (team: number) => portraits[team] },
    relics: { relics: [{ ...core }] },
    worldMechanics: { maglev: { active: true, spline, waystations, train } },
  });
  return (seconds: number) => {
    // Constant speed into the bend, then constant braking over the last 4.5s.
    const left = clamp(9 - seconds, 0, 9);
    const distance = stop - 11.5 * (left > 4.5 ? left - 2.25 : (left * left) / 9);
    sampleClosedPath(spline, distance, train);
    train.state = left > 0 ? 'moving' : 'docked';
    train.cars.forEach((car, i) => sampleClosedPath(spline, distance - 4.8 * (i + 1), car));
    for (const actor of actors) {
      const [, , x, z, start, end] = marks[actor.team];
      const speaking = clamp(Math.min(seconds - start, end - seconds) * 2, 0, 1);
      const look = Math.atan2(core.x - x, core.z - z);
      actor.yaw = look + 0.18 * speaking * Math.sin((seconds - start) * 2.3);
    }
    return train;
  };
}

const scenes = new WeakMap<RenderSimulationLike, NonNullable<ReturnType<typeof stage>>>();

/** Stages only the synthetic pentadCity view and returns the locomotive for the tracking shot. */
export function stagePentadTraffic(city: RenderSimulationLike, seconds: number) {
  if (city.tick !== undefined || city.map?.id !== 'pentad_concourse') return;
  let frame = scenes.get(city);
  if (!frame) {
    if (city.units?.length || city.teams?.length) return;
    frame = stage(city, city.map);
    if (!frame) return;
    scenes.set(city, frame);
  }
  return frame(seconds);
}
