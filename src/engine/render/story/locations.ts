import { loadAuthoredCampaignMissionMap, loadLastLiftCampaignMap } from '../../../game/campaign/content/index.js';
import { homeMapForVisit } from '../../../game/campaign/content/homeMaps.js';
import { loadCampaignMap } from '../../../game/map/campaign/loader.js';
import type { CampaignCommandId, CampaignHomeVisitId, CampaignMissionId } from '../../../game/campaign/types.js';
import { generateMap } from '../../../game/mapGen.js';
import { BIOME } from '../../../game/map/constants.js';
import { TILE_SIZE, WORLD_SIZE } from '../../math.js';
import type { RenderMapLike, RenderSimulationLike, PropInstanceLike } from '../programsAndBuffers.js';
import { pentadCity } from '../pentadCamera.js';
import type { Composition } from './compose.js';

const middle = WORLD_SIZE / 2;
export interface Location {
  map: RenderMapLike & { horizonState: 'intact' | 'fractured' };
  city: RenderSimulationLike;
  origin: [number, number, number];
  landmark: [number, number, number];
  heading: number;
  home: boolean;
}

export function locationKey(id: string, command: CampaignCommandId) {
  if (id.startsWith('dw/')) return id.split('/')[1];
  if (id.startsWith('of-') || /^b[123]-/.test(id) || id === 'twelve-days' || id === 'clinic') return 'concourse';
  if (
    id === 'last-mile' ||
    id.startsWith('yard-') ||
    id === 'view' ||
    id === 'after-pool' ||
    id === 'after-hospital' ||
    id.startsWith('landing-') ||
    id.startsWith('lift-')
  )
    return 'last-lift-' + command;
  if (id.startsWith('after-')) return command + '-visit-3';
  if (id.endsWith('-prologue')) return command + '-visit-1';
  return id;
}

function buildMap(key: string, command: CampaignCommandId) {
  if (key === 'concourse') return generateMap('pentad_concourse');
  if (key.startsWith('last-lift-')) return loadLastLiftCampaignMap(command);
  if (key.includes('-visit-')) return loadCampaignMap(homeMapForVisit(key as CampaignHomeVisitId));
  return loadAuthoredCampaignMissionMap(key as CampaignMissionId);
}

// The game camera never sees over the far end of the home district.
// Extend its own skyline into the distant streets seen from the film crane.
function backgroundWard(props: PropInstanceLike[], command: CampaignCommandId, x: number, z: number, heading: number) {
  const streets = props.filter((p) => p.type.startsWith('campaign_tower_' + command + '_'));
  const names = Array.from(new Set(streets.map((p) => p.type)));
  if (!names.length) return;
  const occupied = streets.slice();
  for (let row = 0; row < 4; row++) {
    const depth = 72 + row * 16;
    for (let lot = -9; lot <= 9; lot++) {
      const side = lot * 14 + 7 * (row % 2);
      const wx = x + side * Math.cos(heading) - depth * Math.sin(heading);
      const wz = z - side * Math.sin(heading) - depth * Math.cos(heading);
      if (wx < 6 || wz < 6 || wx > WORLD_SIZE - 6 || wz > WORLD_SIZE - 6) continue;
      if (occupied.some((p) => Math.hypot((p.x ?? 0) - wx, (p.z ?? 0) - wz) < 11.5)) continue;
      const building = {
        type: names[((lot + 9) * 3 + row * 5) % names.length],
        x: wx,
        z: wz,
        yaw: heading,
        scale: 1.1 + row * 0.13 + ((lot + 9 + row) % 3) * 0.12,
      };
      occupied.push(building);
      props.push(building);
    }
  }
}

// Keep the original map intact. The public set has a clear acting area
// facing the district. All foreground models are made solely for the shot.
export function loadLocation(key: string, command: CampaignCommandId): Location {
  const raw = buildMap(key, command) as unknown as RenderMapLike;
  const props = raw.props ?? [];
  const hq = props.find((p) => p.type === 'campaign_home_' + command);
  const site = hq ?? props.find((p) => p.type.startsWith('campaign_site_'));
  const heading = hq?.yaw ?? 0;
  const x = site?.x ?? middle,
    z = site?.z ?? middle;
  const ox = hq
    ? x + Math.sin(heading) * 53
    : site && Math.abs(x - middle) < 34
      ? middle + (x >= middle ? -42 : 42)
      : middle;
  const oz = hq ? z + Math.cos(heading) * 53 : middle;
  // Clear protruding cliffs and elevated terrain peaks beneath the public acting stage
  // so rock caps never poke through stage floors, water planes, or space views.
  const size = raw.size ?? raw.width ?? (raw.biomes ? Math.round(Math.sqrt(raw.biomes.length)) : 0);
  const biomes = raw.biomes ? new Uint8Array(raw.biomes) : raw.biomes;
  const heights = raw.heights ? new Float32Array(raw.heights) : raw.heights;
  const cornerHeights = raw.cornerHeights ? new Float32Array(raw.cornerHeights) : raw.cornerHeights;
  if (size > 0 && biomes && heights && cornerHeights) {
    const stride = size + 1;
    const minTx = Math.max(0, Math.floor((ox - 34) / TILE_SIZE));
    const maxTx = Math.min(size - 1, Math.ceil((ox + 34) / TILE_SIZE));
    const minTz = Math.max(0, Math.floor((oz - 30) / TILE_SIZE));
    const maxTz = Math.min(size - 1, Math.ceil((oz + 30) / TILE_SIZE));
    for (let tz = minTz; tz <= maxTz; tz++) {
      for (let tx = minTx; tx <= maxTx; tx++) {
        const idx = tz * size + tx;
        if (biomes[idx] === BIOME.CLIFF) biomes[idx] = BIOME.DIRT;
        if (heights[idx] > 1.5) heights[idx] = 1.5;
        const c0 = tz * stride + tx;
        for (const ci of [c0, c0 + 1, c0 + stride, c0 + stride + 1]) {
          if (cornerHeights[ci] > 1.5) cornerHeights[ci] = 1.5;
        }
      }
    }
  }
  const map: Location['map'] & { isCampaignMap: true } = {
    ...raw,
    biomes,
    heights,
    cornerHeights,
    isCampaignMap: true,
    horizonState: 'intact',
    props: props.filter((p) => Math.abs((p.x ?? 0) - ox) > 31 || Math.abs((p.z ?? 0) - oz) > 28),
    // No match traffic or procedural infill on the actors' marks.
    urbanDistricts: [],
    ambientEmitters: [],
    bridges: [],
    maglevRoute: [],
    waystations: [],
  };
  if (hq && map.props) backgroundWard(map.props, command, x, z, heading);
  const city = pentadCity(map);
  // Office signs use the public command identity and district title.
  // The field's roster, player names and production data stay private.
  city.teams = [{ id: 0, faction: command }];
  const roof = { ironbloom: 55, glassbone: 65, chitin: 51, aurelia: 54, rustborn: 48 }[command];

  return {
    map,
    city,
    origin: [ox, 4.5, oz],
    landmark: [x, hq ? roof * 0.72 : 2.5, z],
    heading: (-heading * 180) / Math.PI,
    home: Boolean(hq),
  };
}

export function establishingLens(c: Composition, location: Location) {
  const a = c.lens;
  return {
    ...a,
    yaw: a.yaw + location.heading,
    pitch: location.home ? Math.max(32, a.pitch + 5) : a.pitch,
    distance: location.home ? location.landmark[1] * 1.89 + a.distance * 0.6 : Math.max(14, a.distance),
  };
}
