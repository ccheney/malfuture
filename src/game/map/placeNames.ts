/**
 * Deterministic Seeded Place Name Grammar (#53).
 *
 * Assigns a unique, canonical name to every `Place` in `map.worldGraph.places`
 * using its own seeded `SeededRNG` sub-stream (`'place_names'`), and syncs
 * matching `sceneSites`, `urbanDistricts`, and `edgePortals` labels so signs,
 * minimap, inspector, and WebMCP read the exact same string.
 *
 * Strictly independent of src/engine/render, src/ui, and src/ai.
 */

import { SeededRNG } from '../../engine/math.js';
import type { Place, PlaceKind, SceneSite, SignTone, WorldGraph } from '../types.js';
import type { MapDataFields } from './constants.js';

export const PLACE_NAMES_STAGE = 'place_names';

const EDGELANDS_PREFIXES = [
  'Ash',
  'Cinder',
  'Rust',
  'Kestrel',
  'Vesper',
  'Cobalt',
  'Chrome',
  'Soot',
  'Drift',
  'Static',
  'Halide',
  'Volt',
  'Iron',
  'Glass',
  'Slag',
  'Wreck',
  'Blight',
  'Grit',
  'Signal',
  'Basalt',
  'Silt',
  'Pyre',
  'Dead',
  'Null',
  'Tether',
  'Spire',
  'Ochre',
  'Flint',
  'Relay',
  'Hollow',
] as const;

const TONE_PREFIXES: Record<SignTone, readonly string[]> = {
  corporate: ['Aegis', 'Helios', 'Kestrel', 'Meridian', 'Omni', 'Vanguard', 'Nexus', 'Apex', 'Solstice', 'Chrome'],
  industrial: ['Slag', 'Foundry', 'Smelt', 'Gantry', 'Turbine', 'Press', 'Cinder', 'Volt', 'Ferro', 'Quarry'],
  frontier: ['Dust', 'Redrock', 'Mesa', 'Wash', 'Cairn', 'Scraper', 'Ochre', 'Drift', 'Barrens', 'Outland'],
  bio: ['Spore', 'Canopy', 'Mire', 'Veridian', 'Brack', 'Lichen', 'Blight', 'Silt', 'Tidal', 'Algal'],
  military: ['Bastion', 'Redoubt', 'Picket', 'Flank', 'Ward', 'Rampart', 'Salient', 'Watch', 'Hardpoint', 'Silo'],
  blackout: ['Blackout', 'Deadgrid', 'Null', 'Subzero', 'Nightfall', 'Shadow', 'Static', 'Cold', 'Unlit', 'Mute'],
  solarpunk: [
    'Sunwell',
    'Verbena',
    'Cedar',
    'Terracotta',
    'Solstice',
    'Banyan',
    'Aqueduct',
    'Clover',
    'Cypress',
    'Meadow',
    'Linden',
    'Helios',
    'Saffron',
    'Willow',
    'Laurel',
    'Travertine',
  ],
};

const SOLARPUNK_CALLSIGNS = [
  'Sunward',
  'Equinox',
  'Verdant',
  'Alabaster',
  'Jacaranda',
  'Ochre',
  'Marigold',
  'Juniper',
  'Halcyon',
  'Sylvan',
  'Amaranth',
  'Acacia',
] as const;

const SOLARPUNK_BASE_NOUNS = [
  'Ward',
  'Terrace',
  'Commons',
  'Pavilion',
  'Sanctuary',
  'Grove',
  'Citadel',
  'Stead',
] as const;

const SOLARPUNK_DISTRICT_CORE_NOUNS = [
  'Commons',
  'Promenade',
  'Conservatory',
  'Terrace',
  'Atrium',
  'Pavilion',
  'Gardens',
  'Plaza',
] as const;

const SOLARPUNK_DISTRICT_IND_NOUNS = [
  'Co-op',
  'Waterworks',
  'Mill',
  'Orchard',
  'Solarworks',
  'Workshop',
  'Weir',
  'Cisterns',
] as const;

const SOLARPUNK_DISTRICT_BIO_NOUNS = [
  'Conservatory',
  'Arboretum',
  'Sanctuary',
  'Gardens',
  'Terrace',
  'Nursery',
  'Glade',
  'Botanica',
] as const;

const SOLARPUNK_SCENE_NOUNS = [
  'Pavilion',
  'Terrace',
  'Conservatory',
  'Orchard',
  'Weir',
  'Pergola',
  'Commons',
  'Cistern',
  'Sanctuary',
  'Market',
  'Arbor',
  'Gallery',
] as const;

const SOLARPUNK_RESOURCE_SALVAGE_NOUNS = [
  'Cycle Hub',
  'Relay Plaza',
  'Exchange',
  'Commons Relay',
  'Reclaim Yard',
] as const;
const SOLARPUNK_RESOURCE_SEEP_NOUNS = ['Spring', 'Terrace', 'Bloom', 'Basin', 'Pocket', 'Grove'] as const;
const SOLARPUNK_RESOURCE_STARFIRE_ADJS = ['Sunlit', 'Radiant', 'Golden', 'Solstice', 'Amber', 'Helios'] as const;
const SOLARPUNK_RESOURCE_SCRAP_NOUNS = [
  'Reclaim Field',
  'Timber Yard',
  'Craft Heap',
  'Cycle Lot',
  'Salvage Meadow',
] as const;
const SOLARPUNK_JUNCTION_NOUNS = ['Circle', 'Crossing', 'Promenade', 'Concourse', 'Way', 'Roundabout', 'Fork'] as const;
const SOLARPUNK_JUNCTION_BRIDGE_NOUNS = ['Archway', 'Bridgehead', 'Canal Span', 'Weir Crossing', 'Landing'] as const;
const SOLARPUNK_PORTAL_NOUNS = ['Valley Gate', 'Garden Arch', 'Portal', 'Pass', 'Overlook', 'Approach'] as const;

const CALLSIGNS = [
  'Kestrel',
  'Anvil',
  'Vesper',
  'Talon',
  'Cobalt',
  'Jackal',
  'Meridian',
  'Vanguard',
  'Sentinel',
  'Bulwark',
  'Warden',
  'Vector',
  'Helix',
  'Gannet',
  'Bastion',
  'Marrow',
  'Bram',
  'Onyx',
] as const;

const SECTOR_TAGS = [
  '01',
  '02',
  '03',
  '04',
  '05',
  '06',
  '07',
  '08',
  '09',
  '11',
  '12',
  '14',
  '17',
  '19',
  '21',
  '24',
  'A1',
  'B2',
  'C4',
  'D7',
  'E3',
  'K9',
] as const;

const BASE_NOUNS = [
  'Bastion',
  'Redoubt',
  'Citadel',
  'Outpost',
  'Staging',
  'Command',
  'Garrison',
  'Depot',
  'Anchor',
  'Bunker',
] as const;

const DISTRICT_CORE_NOUNS = [
  'Spire',
  'Arcology',
  'Concourse',
  'Plaza',
  'Terminal',
  'Promenade',
  'Quadrant',
  'Atrium',
  'Core',
  'Exchange',
] as const;

const DISTRICT_IND_NOUNS = [
  'Foundry',
  'Smelter',
  'Yard',
  'Annex',
  'Gantry',
  'Works',
  'Basin',
  'Mill',
  'Refinery',
  'Dock',
] as const;

const DISTRICT_BIO_NOUNS = [
  'Commons',
  'Biodome',
  'Terrace',
  'Conservatory',
  'Gardens',
  'Clinic',
  'Vats',
  'Canopy',
  'Nursery',
  'Sanctum',
] as const;

const SCENE_NOUNS = [
  'Substation',
  'Yard',
  'Depot',
  'Weighstation',
  'Cistern',
  'Refinery',
  'Watchpost',
  'Silo',
  'Pylon',
  'Lot',
  'Shanty',
  'Gatehouse',
  'Pump',
  'Bunker',
  'Lock',
  'Terminal',
  'Tower',
  'Hulk',
  'Cache',
  'Platform',
] as const;

const SCENE_OVERPASS_NOUNS = ['Overpass', 'Viaduct', 'Span', 'Flyover', 'Causeway', 'Deck'] as const;

const SCENE_OVERPASS_ADJS = ['Severed', 'Collapsed', 'Broken', 'Shattered', 'Split', 'Rusted', 'Drop'] as const;

const SCENE_VAULT_NOUNS = ['Vault', 'Archive', 'Silo', 'Bunker', 'Cache', 'Crypt'] as const;

const SCENE_VAULT_ADJS = ['Sealed', 'Buried', 'Sunken', 'Deep', 'Locked', 'Sub-Level'] as const;

const RESOURCE_SALVAGE_NOUNS = ['Salvage', 'Relay', 'Hoist', 'Claim', 'Rig', 'Recovery', 'Extractor'] as const;

const RESOURCE_SEEP_NOUNS = ['Seep', 'Fissure', 'Vein', 'Rift', 'Wellhead', 'Pocket', 'Vent'] as const;

const RESOURCE_STARFIRE_ADJS = ['Starfire', 'Amber', 'Arc', 'Flare', 'Radiant', 'Nova'] as const;

const RESOURCE_SCRAP_NOUNS = ['Boneyard', 'Scrapyard', 'Heap', 'Drift', 'Field', 'Graveyard', 'Strip'] as const;

const JUNCTION_NOUNS = [
  'Interchange',
  'Junction',
  'Fork',
  'Crossing',
  'Turnoff',
  'Merge',
  'Bypass',
  'Tollgate',
  'Switchback',
  'Split',
] as const;

const JUNCTION_MAGLEV_NOUNS = ['Halt', 'Station', 'Platform', 'Siding', 'Stop', 'Concourse'] as const;

const JUNCTION_BRIDGE_NOUNS = ['Bridgehead', 'Approach', 'Spanhead', 'Pierhead', 'Abutment'] as const;

const PORTAL_NOUNS = ['Gate', 'Checkpoint', 'Sluice', 'Portal', 'Exit', 'Barrier', 'Tollway', 'Pass'] as const;

const DISAMBIGUATOR_SUFFIXES = [
  'II',
  'III',
  'IV',
  'V',
  'VI',
  'VII',
  'VIII',
  'IX',
  'X',
  'North',
  'South',
  'East',
  'West',
  'Alpha',
  'Beta',
  'Gamma',
  'Delta',
] as const;

/** Derive a deterministic 32-bit sub-stream seed from the map seed, stage tag, and optional map id. */
export function derivePlaceNamesSeed(mapSeed: number, mapId = ''): number {
  const tag = mapId ? `${PLACE_NAMES_STAGE}:${mapId}` : PLACE_NAMES_STAGE;
  let h = 2166136261 >>> 0;
  for (let i = 0; i < tag.length; i++) {
    h ^= tag.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  const mixed = Math.imul((mapSeed >>> 0) ^ h, 0x9e3779b1) >>> 0;
  return (mixed ^ (mixed >>> 16)) >>> 0 || 1;
}

function pick<T>(rng: SeededRNG, items: readonly T[]): T {
  return items[rng.int(0, items.length - 1)];
}

function joinDistinctPair(first: string, second: string): string {
  if (first.toLowerCase() === second.toLowerCase()) {
    return `${first} Sector`;
  }
  return `${first} ${second}`;
}

function getCardinalPrefix(tx: number, tz: number, mapSize: number): string {
  const half = mapSize * 0.5;
  const dx = tx - half;
  const dz = tz - half;
  const absX = Math.abs(dx);
  const absZ = Math.abs(dz);
  if (absX < half * 0.25 && absZ < half * 0.25) return 'Central';
  if (absZ >= absX * 1.8) return dz < 0 ? 'North' : 'South';
  if (absX >= absZ * 1.8) return dx < 0 ? 'West' : 'East';
  const ns = dz < 0 ? 'North' : 'South';
  const ew = dx < 0 ? 'West' : 'East';
  return `${ns}-${ew}`;
}

interface PlaceContext {
  districtKindByPlaceId: Map<number, string>;
  siteByPlaceId: Map<number, SceneSite>;
  resourceKindByPlaceId: Map<number, 'salvage' | 'seep' | 'starfire' | 'scrap'>;
  junctionKindByPlaceId: Map<number, 'maglev' | 'bridgehead' | 'road'>;
  sceneHintByPlaceId: Map<number, 'overpass' | 'vault' | 'site'>;
  mapSize: number;
  prefixes: readonly string[];
  solarpunk: boolean;
}

function nearestMatch(
  tx: number,
  tz: number,
  points: ReadonlyArray<{ tx: number; tz: number }>,
  maxDist: number
): number {
  let bestIdx = -1;
  let bestDist = maxDist;
  for (let i = 0; i < points.length; i++) {
    const d = Math.hypot(points[i].tx - tx, points[i].tz - tz);
    if (d <= bestDist) {
      bestDist = d;
      bestIdx = i;
    }
  }
  return bestIdx;
}

function buildPlaceContext(map: Partial<MapDataFields>, graph: WorldGraph): PlaceContext {
  const mapSize = typeof map.size === 'number' && map.size > 0 ? map.size : 192;
  const districtKindByPlaceId = new Map<number, string>();
  const siteByPlaceId = new Map<number, SceneSite>();
  const resourceKindByPlaceId = new Map<number, 'salvage' | 'seep' | 'starfire' | 'scrap'>();
  const junctionKindByPlaceId = new Map<number, 'maglev' | 'bridgehead' | 'road'>();
  const sceneHintByPlaceId = new Map<number, 'overpass' | 'vault' | 'site'>();

  const districts = Array.isArray(map.urbanDistricts) ? map.urbanDistricts : [];
  const districtPts = districts.map((d) => ({ tx: d.cx, tz: d.cz }));

  const sites = Array.isArray(map.sceneSites) ? map.sceneSites : [];
  for (let i = 0; i < sites.length; i++) {
    const s = sites[i];
    if (s.placeId !== null && s.placeId !== undefined) {
      siteByPlaceId.set(s.placeId, s);
    }
  }

  const salvageNodes = Array.isArray(map.salvageNodes) ? map.salvageNodes : [];
  const seepNodes = Array.isArray(map.seepNodes) ? map.seepNodes : [];
  const scrapFields = Array.isArray(map.scrapFields) ? map.scrapFields : [];
  const maglevRoute = Array.isArray(map.maglevRoute) ? map.maglevRoute : [];
  const vaultSpawns = Array.isArray(map.vaultSpawns) ? map.vaultSpawns : [];
  const bridges = Array.isArray(map.bridges) ? map.bridges : [];

  const bridgeEnds: Array<{ tx: number; tz: number }> = [];
  for (let i = 0; i < bridges.length; i++) {
    const br = bridges[i];
    if (br.ax !== undefined && br.az !== undefined) bridgeEnds.push({ tx: br.ax, tz: br.az });
    if (br.bx !== undefined && br.bz !== undefined) bridgeEnds.push({ tx: br.bx, tz: br.bz });
  }
  for (let i = 0; i < graph.links.length; i++) {
    const link = graph.links[i];
    for (let ci = 0; ci < link.crossings.length; ci++) {
      const cr = link.crossings[ci];
      if (cr.kind === 'bridge' || cr.kind === 'causeway' || cr.kind === 'viaduct') {
        bridgeEnds.push({ tx: cr.a[0], tz: cr.a[1] });
        bridgeEnds.push({ tx: cr.b[0], tz: cr.b[1] });
      }
    }
  }

  const severedMids: Array<{ tx: number; tz: number }> = [];
  for (let i = 0; i < graph.links.length; i++) {
    const link = graph.links[i];
    if (link.state === 'severed' && link.path.length >= 2) {
      const mid = link.path[Math.floor(link.path.length / 2)];
      severedMids.push({ tx: mid[0], tz: mid[1] });
    }
  }

  for (let i = 0; i < graph.places.length; i++) {
    const p = graph.places[i];
    if (p.kind === 'district' && districtPts.length > 0) {
      const di = nearestMatch(p.tx, p.tz, districtPts, 3);
      if (di >= 0) districtKindByPlaceId.set(p.id, districts[di].kind);
    } else if (p.kind === 'resource') {
      if (nearestMatch(p.tx, p.tz, salvageNodes, 3) >= 0) {
        resourceKindByPlaceId.set(p.id, 'salvage');
      } else {
        const seepIdx = nearestMatch(p.tx, p.tz, seepNodes, 3);
        if (seepIdx >= 0) {
          resourceKindByPlaceId.set(p.id, (seepNodes[seepIdx].variant ?? 0) >= 2 ? 'starfire' : 'seep');
        } else if (nearestMatch(p.tx, p.tz, scrapFields, 4) >= 0 || /scrap/i.test(p.name)) {
          resourceKindByPlaceId.set(p.id, 'scrap');
        } else if (/starfire/i.test(p.name)) {
          resourceKindByPlaceId.set(p.id, 'starfire');
        } else if (/vitrix|seep/i.test(p.name)) {
          resourceKindByPlaceId.set(p.id, 'seep');
        } else {
          resourceKindByPlaceId.set(p.id, 'salvage');
        }
      }
    } else if (p.kind === 'junction') {
      if (nearestMatch(p.tx, p.tz, maglevRoute, 5) >= 0 || /maglev/i.test(p.name)) {
        junctionKindByPlaceId.set(p.id, 'maglev');
      } else if (nearestMatch(p.tx, p.tz, bridgeEnds, 4) >= 0 || /bridgehead/i.test(p.name)) {
        junctionKindByPlaceId.set(p.id, 'bridgehead');
      } else {
        junctionKindByPlaceId.set(p.id, 'road');
      }
    } else if (p.kind === 'scene') {
      if (nearestMatch(p.tx, p.tz, severedMids, 8) >= 0 || /overpass/i.test(p.name)) {
        sceneHintByPlaceId.set(p.id, 'overpass');
      } else if (nearestMatch(p.tx, p.tz, vaultSpawns, 4) >= 0 || /vault/i.test(p.name)) {
        sceneHintByPlaceId.set(p.id, 'vault');
      } else {
        sceneHintByPlaceId.set(p.id, 'site');
      }
    }
  }

  const solarpunk = map.mapTheme?.signTone === 'solarpunk' || map.mapTheme?.assetPack === 'solarpunk';
  const tonePrefixes = solarpunk
    ? TONE_PREFIXES.solarpunk
    : map.mapTheme?.signTone && TONE_PREFIXES[map.mapTheme.signTone]
      ? [...TONE_PREFIXES[map.mapTheme.signTone], ...EDGELANDS_PREFIXES]
      : EDGELANDS_PREFIXES;

  return {
    districtKindByPlaceId,
    siteByPlaceId,
    resourceKindByPlaceId,
    junctionKindByPlaceId,
    sceneHintByPlaceId,
    mapSize,
    prefixes: tonePrefixes,
    solarpunk,
  };
}

function generateCandidateName(rng: SeededRNG, place: Place, ctx: PlaceContext): string {
  const kind: PlaceKind = place.kind;
  const prefixes = ctx.prefixes;
  const callsigns = ctx.solarpunk ? SOLARPUNK_CALLSIGNS : CALLSIGNS;

  if (kind === 'base') {
    const baseNouns = ctx.solarpunk ? SOLARPUNK_BASE_NOUNS : BASE_NOUNS;
    const roll = rng.int(0, 2);
    if (roll === 0)
      return ctx.solarpunk
        ? joinDistinctPair(pick(rng, prefixes), pick(rng, baseNouns))
        : `FOB ${pick(rng, callsigns)}`;
    if (roll === 1) return joinDistinctPair(pick(rng, callsigns), pick(rng, baseNouns));
    return `${pick(rng, prefixes)} ${pick(rng, baseNouns)}`;
  }

  if (kind === 'district') {
    const dKind = ctx.districtKindByPlaceId.get(place.id);
    const nouns =
      dKind === 'industrial_hub'
        ? ctx.solarpunk
          ? SOLARPUNK_DISTRICT_IND_NOUNS
          : DISTRICT_IND_NOUNS
        : dKind === 'bio_civic'
          ? ctx.solarpunk
            ? SOLARPUNK_DISTRICT_BIO_NOUNS
            : DISTRICT_BIO_NOUNS
          : ctx.solarpunk
            ? SOLARPUNK_DISTRICT_CORE_NOUNS
            : DISTRICT_CORE_NOUNS;
    const roll = rng.int(0, 3);
    if (roll === 0) return joinDistinctPair(pick(rng, callsigns), pick(rng, nouns));
    if (roll === 1) return joinDistinctPair(pick(rng, prefixes), pick(rng, nouns));
    if (roll === 2) return `${pick(rng, prefixes)}-${pick(rng, callsigns)} ${pick(rng, nouns)}`;
    return `${pick(rng, prefixes)} ${pick(rng, nouns)} ${pick(rng, SECTOR_TAGS)}`;
  }

  if (kind === 'resource') {
    const rKind = ctx.resourceKindByPlaceId.get(place.id) ?? 'salvage';
    const salvageNouns = ctx.solarpunk ? SOLARPUNK_RESOURCE_SALVAGE_NOUNS : RESOURCE_SALVAGE_NOUNS;
    const seepNouns = ctx.solarpunk ? SOLARPUNK_RESOURCE_SEEP_NOUNS : RESOURCE_SEEP_NOUNS;
    const starfireAdjs = ctx.solarpunk ? SOLARPUNK_RESOURCE_STARFIRE_ADJS : RESOURCE_STARFIRE_ADJS;
    const scrapNouns = ctx.solarpunk ? SOLARPUNK_RESOURCE_SCRAP_NOUNS : RESOURCE_SCRAP_NOUNS;
    if (rKind === 'salvage') {
      return rng.next() < 0.65
        ? joinDistinctPair(pick(rng, prefixes), pick(rng, salvageNouns))
        : `${pick(rng, callsigns)} ${pick(rng, salvageNouns)}`;
    }
    if (rKind === 'starfire') {
      return rng.next() < 0.65
        ? joinDistinctPair(pick(rng, starfireAdjs), pick(rng, seepNouns))
        : `${pick(rng, prefixes)} ${pick(rng, starfireAdjs)} ${pick(rng, seepNouns)}`;
    }
    if (rKind === 'seep') {
      return joinDistinctPair(pick(rng, prefixes), pick(rng, seepNouns));
    }
    return joinDistinctPair(pick(rng, prefixes), pick(rng, scrapNouns));
  }

  if (kind === 'junction') {
    const jKind = ctx.junctionKindByPlaceId.get(place.id) ?? 'road';
    const bridgeNouns = ctx.solarpunk ? SOLARPUNK_JUNCTION_BRIDGE_NOUNS : JUNCTION_BRIDGE_NOUNS;
    const juncNouns = ctx.solarpunk ? SOLARPUNK_JUNCTION_NOUNS : JUNCTION_NOUNS;
    if (jKind === 'maglev') {
      return rng.next() < 0.55
        ? `${pick(rng, prefixes)} ${pick(rng, JUNCTION_MAGLEV_NOUNS)}`
        : `${pick(rng, callsigns)} ${pick(rng, JUNCTION_MAGLEV_NOUNS)}`;
    }
    if (jKind === 'bridgehead') {
      return rng.next() < 0.55
        ? `${pick(rng, prefixes)} ${pick(rng, bridgeNouns)}`
        : `${getCardinalPrefix(place.tx, place.tz, ctx.mapSize)} ${pick(rng, bridgeNouns)}`;
    }
    const roll = rng.int(0, 2);
    if (roll === 0) return joinDistinctPair(pick(rng, prefixes), pick(rng, juncNouns));
    if (roll === 1) return `${pick(rng, juncNouns)} ${pick(rng, SECTOR_TAGS)}`;
    return `${pick(rng, callsigns)} ${pick(rng, juncNouns)}`;
  }

  if (kind === 'portal') {
    const portalNouns = ctx.solarpunk ? SOLARPUNK_PORTAL_NOUNS : PORTAL_NOUNS;
    const dir = getCardinalPrefix(place.tx, place.tz, ctx.mapSize);
    const roll = rng.int(0, 2);
    if (roll === 0) return `${dir} ${pick(rng, portalNouns)}`;
    if (roll === 1) return `${dir} ${pick(rng, prefixes)} ${pick(rng, portalNouns)}`;
    return joinDistinctPair(pick(rng, prefixes), pick(rng, portalNouns));
  }

  // 'scene'
  const sHint = ctx.sceneHintByPlaceId.get(place.id) ?? 'site';
  if (!ctx.solarpunk && sHint === 'overpass') {
    return rng.next() < 0.55
      ? `${pick(rng, SCENE_OVERPASS_ADJS)} ${pick(rng, SCENE_OVERPASS_NOUNS)}`
      : `${pick(rng, prefixes)} ${pick(rng, SCENE_OVERPASS_NOUNS)}`;
  }
  if (!ctx.solarpunk && sHint === 'vault') {
    return rng.next() < 0.6
      ? `${pick(rng, SCENE_VAULT_ADJS)} ${pick(rng, SCENE_VAULT_NOUNS)}`
      : `${pick(rng, callsigns)} ${pick(rng, SCENE_VAULT_NOUNS)}`;
  }

  const sceneNouns = ctx.solarpunk ? SOLARPUNK_SCENE_NOUNS : SCENE_NOUNS;
  const roll = rng.int(0, 2);
  if (roll === 0) return joinDistinctPair(pick(rng, prefixes), pick(rng, sceneNouns));
  if (roll === 1) return joinDistinctPair(pick(rng, callsigns), pick(rng, sceneNouns));
  return `${pick(rng, prefixes)} ${pick(rng, sceneNouns)} ${pick(rng, SECTOR_TAGS)}`;
}

function claimUniqueName(rng: SeededRNG, usedNames: Set<string>, generate: () => string): string {
  let base = '';
  for (let attempt = 0; attempt < 32; attempt++) {
    const candidate = generate().trim();
    if (!candidate) continue;
    if (!base) base = candidate;
    const key = candidate.toLowerCase();
    if (!usedNames.has(key)) {
      usedNames.add(key);
      return candidate;
    }
  }

  if (!base) base = 'Sector Node';
  for (let i = 0; i < DISAMBIGUATOR_SUFFIXES.length; i++) {
    const candidate = `${base} ${DISAMBIGUATOR_SUFFIXES[i]}`;
    const key = candidate.toLowerCase();
    if (!usedNames.has(key)) {
      usedNames.add(key);
      return candidate;
    }
  }

  let n = 10;
  while (usedNames.has(`${base} ${n}`.toLowerCase())) {
    n++;
  }
  const finalName = `${base} ${n}`;
  usedNames.add(finalName.toLowerCase());
  return finalName;
}

/**
 * Assign deterministic, unique neutral cyberpunk/edgelands names to every `Place`
 * in `map.worldGraph.places` using a dedicated `'place_names'` seeded sub-stream,
 * and sync matching `sceneSites`, `urbanDistricts`, and `edgePortals` labels.
 */
export function assignSeededPlaceNames(map: Partial<MapDataFields>, seed?: number): WorldGraph | undefined {
  const graph = map.worldGraph;
  if (!graph || !Array.isArray(graph.places)) return graph;

  const resolvedSeed = typeof seed === 'number' && Number.isFinite(seed) ? seed >>> 0 : (map.seed ?? 0) >>> 0;
  const rng = new SeededRNG(derivePlaceNamesSeed(resolvedSeed, map.id ?? ''));
  const ctx = buildPlaceContext(map, graph);
  const usedNames = new Set<string>();

  const orderedPlaces = [...graph.places].sort((a, b) => a.id - b.id);
  const placeById = new Map<number, Place>();

  for (let i = 0; i < orderedPlaces.length; i++) {
    const place = orderedPlaces[i];
    const name = claimUniqueName(rng, usedNames, () => generateCandidateName(rng, place, ctx));
    place.name = name;
    placeById.set(place.id, place);
  }

  // Sync SceneSites with their canonical WorldGraph Place name (or assign seeded name if placeId is null)
  if (Array.isArray(map.sceneSites)) {
    for (let i = 0; i < map.sceneSites.length; i++) {
      const site = map.sceneSites[i];
      if (site.placeId !== null && site.placeId !== undefined) {
        const linkedPlace = placeById.get(site.placeId);
        if (linkedPlace) {
          site.name = linkedPlace.name;
          continue;
        }
      }
      const syntheticPlace: Place = {
        id: -(i + 1),
        kind: 'scene',
        tx: site.tx,
        tz: site.tz,
        name: site.name || site.kitId,
      };
      site.name = claimUniqueName(rng, usedNames, () => generateCandidateName(rng, syntheticPlace, ctx));
    }
  }

  // Sync urbanDistricts labels with their canonical 'district' Place name
  if (Array.isArray(map.urbanDistricts)) {
    const districtPlaces = orderedPlaces.filter((p) => p.kind === 'district');
    const dPts = districtPlaces.map((p) => ({ tx: p.tx, tz: p.tz }));
    for (let i = 0; i < map.urbanDistricts.length; i++) {
      const d = map.urbanDistricts[i];
      const matchIdx = nearestMatch(d.cx, d.cz, dPts, 3);
      if (matchIdx >= 0) {
        d.label = districtPlaces[matchIdx].name;
      }
    }
  }

  // Sync edgePortals labels with their canonical 'portal' Place name
  if (Array.isArray(map.edgePortals)) {
    const portalPlaces = orderedPlaces.filter((p) => p.kind === 'portal');
    const pPts = portalPlaces.map((p) => ({ tx: p.tx, tz: p.tz }));
    for (let i = 0; i < map.edgePortals.length; i++) {
      const ep = map.edgePortals[i];
      const matchIdx = nearestMatch(ep.tx, ep.tz, pPts, 3);
      if (matchIdx >= 0) {
        ep.label = portalPlaces[matchIdx].name;
      }
    }
  }

  return graph;
}
