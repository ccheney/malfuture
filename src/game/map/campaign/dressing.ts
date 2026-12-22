/**
 * Deterministic 3D district set-dressing for authored 5x5 (A1..E5) campaign maps.
 *
 * Layers every campaign district with faction- and theme-authentic 3D architecture,
 * outer-world horizon skylines/slopes/harbors, non-blocking street markings,
 * landmark exchange plates, curbside micro-dressing, natural flora, atmospheric
 * ambient emitters, and overhead catenary spans. Only reserved foundations affect walkability.
 *
 * Pure deterministic module: uses only SeededRNG and hash2D; zero DOM, storage,
 * wall-clock timers, unseeded RNG, or engine/render imports.
 */

import { MAP_SIZE, SeededRNG, TILE_SIZE, clamp } from '../../../engine/math.js';
import { SURVEY_GRID_COORDS, type CampaignCommandId, type SurveyGridCoord } from '../../campaign/types.js';
import {
  BIOME,
  deriveStablePropId,
  hash2D,
  type AmbientEmitterAnchor,
  type CatenaryLink,
  type MapBridge,
  type MapProp,
  type ScrapFieldSpec,
  type SeepNode,
} from '../constants.js';
import { DISTRICT_KIT, districtModelId } from '../../../assets/campaign/districtKit.js';
import { buildDistrictBlocks } from './districtBlocks.js';
import { dressStreets } from './streets.js';
import { districtFrontages } from './landmarks.js';
import { resolveStreetScene } from './neighborhoods.js';
import { blockingFootprintTiles, isWalkBlockingProp } from '../propPlacement.js';
import type {
  CampaignCardinalEdge,
  CampaignMapSpec,
  CampaignOuterEdgeStyle,
  CampaignPlayBounds,
  ResolvedCampaignAccessTarget,
  ResolvedCampaignCell,
  ResolvedCampaignCrossing,
  ResolvedCampaignFactionSpawn,
  ResolvedCampaignRoad,
  ResolvedCampaignStarterBase,
} from './types.js';

export type CampaignDressingProfileId = 'ironbloom' | 'glassbone' | 'chitin' | 'aurelia' | 'rustborn' | 'joint_yard';

interface DressingProfileCatalog {
  readonly id: CampaignDressingProfileId;
  readonly buildings: readonly string[];
  readonly horizonSkyline: readonly string[];
  readonly arches: readonly string[];
  readonly curbDetails: readonly string[];
  readonly catenaryKinds: readonly ('power' | 'pipe' | 'neon')[];
  readonly primaryColorStyles: readonly number[];
}

const PROFILE_CATALOGS: Readonly<Record<CampaignDressingProfileId, DressingProfileCatalog>> = {
  ironbloom: {
    id: 'ironbloom',
    buildings: [
      'worksSunBelly',
      'worksBellowsHall',
      'worksLadleYard',
      'worksRollingMill',
      'worksCoalKiln',
      'alleySoupKitchen',
      'alleyWashCourt',
      'gantryCrane',
      'coolingTowerTwin',
      'industrialFlareStack',
    ],
    horizonSkyline: [
      'worksRollingMill',
      'worksBellowsHall',
      'worksLadleYard',
      'worksCoalKiln',
      'coolingTowerTwin',
      'industrialFlareStack',
      'gantryCrane',
      'industrialComplex',
      'refineryColumnCluster',
      'habBlock',
    ],
    arches: ['highwayGantrySpan', 'crosswalkSignalArch'],
    curbDetails: [
      'barrelCluster',
      'palletStack',
      'cableSpool',
      'tarpedCargo',
      'steamVentGrate',
      'frontierBrazier',
      'stringLightPole',
      'chevronPostRow',
      'hologramProjectorPad',
      'coneRow',
      'campaign_door_shutter_open',
    ],
    catenaryKinds: ['pipe', 'power'],
    primaryColorStyles: [0, 1, 4, 7],
  },
  glassbone: {
    id: 'glassbone',
    buildings: [
      'latePharmacy',
      'clinicTerraces',
      'tramHotel',
      'alleyWeaveMill',
      'alleyDyeHouse',
      'alleyRecordStall',
      'ramenArcade',
      'modularClinicBlock',
      'worksMemorySpine',
      'worksWaxPress',
    ],
    horizonSkyline: [
      'latePharmacy',
      'clinicTerraces',
      'tramHotel',
      'modularClinicBlock',
      'alleyStarlightCinema',
      'ramenArcade',
      'neonCapsuleHotel',
      'habBlock',
      'arcologyBlock',
      'megaplexBlock',
    ],
    arches: ['highwayGantrySpan', 'neonLanternArch', 'crosswalkSignalArch'],
    curbDetails: [
      'stringLightPole',
      'reflectorPostRow',
      'coneRow',
      'steamVentGrate',
      'palletStack',
      'cableSpool',
      'hologramProjectorPad',
      'campaign_door_shutter_open',
    ],
    catenaryKinds: ['neon', 'power'],
    primaryColorStyles: [2, 3, 5, 8],
  },
  chitin: {
    id: 'chitin',
    buildings: [
      'frontierBroodBeds',
      'frontierQueenCell',
      'frontierSapHouse',
      'frontierPrismVault',
      'reclaimSporeLab',
      'slateFans',
      'rockSpire',
      'worksCatchExchange',
      'estateTideLab',
      'worksTideCrane',
    ],
    horizonSkyline: [
      'frontierBroodBeds',
      'frontierQueenCell',
      'frontierPrismVault',
      'reclaimSporeLab',
      'slateFans',
      'rockSpire',
      'worksCatchExchange',
      'estateTideLab',
      'rockCrag',
    ],
    arches: ['highwayGantrySpan', 'crosswalkSignalArch'],
    curbDetails: [
      'frontierBrazier',
      'steamVentGrate',
      'barrelCluster',
      'cableSpool',
      'hologramProjectorPad',
      'sporeFern',
      'marshFungus',
      'ashMothSwarm',
    ],
    catenaryKinds: ['pipe', 'power'],
    primaryColorStyles: [4, 6, 8],
  },
  aurelia: {
    id: 'aurelia',
    buildings: [
      'spArtNouveauHall',
      'spConservatoryDome',
      'spMarketPavilion',
      'spSeedLibrary',
      'estateCanalVilla',
      'estateSunDeck',
      'estateYachtClub',
      'spTransitPavilion',
      'worksSkyHarbor',
      'estateGlassManor',
    ],
    horizonSkyline: [
      'spArtNouveauHall',
      'spConservatoryDome',
      'spMarketPavilion',
      'spSeedLibrary',
      'spTransitPavilion',
      'estateCanalVilla',
      'estateYachtClub',
      'spSupertreeTower',
      'spCypressPair',
      'spBlossomTree',
    ],
    arches: ['highwayGantrySpan', 'spCivicMosaicArch', 'spVinePergolaArch'],
    curbDetails: [
      'spArtNouveauLamp',
      'spSolarBollardRow',
      'spNoticeBoard',
      'spPergolaBench',
      'spAmphoraPlanters',
      'spTerracedPlanter',
      'spWindChimeTotem',
      'campaign_door_shutter_open',
    ],
    catenaryKinds: ['power'],
    primaryColorStyles: [1, 2, 5, 9],
  },
  rustborn: {
    id: 'rustborn',
    buildings: [
      'axleServiceBay',
      'chargeGarage',
      'convoyRepairArch',
      'weighbridgeShack',
      'cometMotorLodge',
      'sundownCantina',
      'worksPitLift',
      'worksTireStop',
      'reclaimHalftrackCafe',
      'alleyRepairYard',
    ],
    horizonSkyline: [
      'axleServiceBay',
      'chargeGarage',
      'weighbridgeShack',
      'cometMotorLodge',
      'sundownCantina',
      'worksPitLift',
      'worksTireStop',
      'windTurbine',
      'fuelCanopyBay',
      'rustButte',
    ],
    arches: ['highwayGantrySpan', 'crosswalkSignalArch'],
    curbDetails: [
      'tyreStack',
      'barrelCluster',
      'tarpedCargo',
      'coneRow',
      'chevronPostRow',
      'reflectorPostRow',
      'cableSpool',
      'palletStack',
      'stringLightPole',
      'hologramProjectorPad',
      'frontierBrazier',
      'campaign_door_shutter_open',
    ],
    catenaryKinds: ['power', 'pipe'],
    primaryColorStyles: [0, 4, 7, 9],
  },
  joint_yard: {
    id: 'joint_yard',
    buildings: [
      'worksBellowsHall',
      'worksRollingMill',
      'latePharmacy',
      'tramHotel',
      'spArtNouveauHall',
      'axleServiceBay',
      'weighbridgeShack',
      'frontierPrismVault',
      'gantryCrane',
      'alleySoupKitchen',
    ],
    horizonSkyline: [
      'worksBellowsHall',
      'worksRollingMill',
      'tramHotel',
      'latePharmacy',
      'spArtNouveauHall',
      'axleServiceBay',
      'gantryCrane',
      'industrialFlareStack',
      'habBlock',
      'arcologyBlock',
    ],
    arches: ['highwayGantrySpan', 'crosswalkSignalArch', 'spCivicMosaicArch'],
    curbDetails: [
      'stringLightPole',
      'spArtNouveauLamp',
      'palletStack',
      'barrelCluster',
      'cableSpool',
      'tarpedCargo',
      'reflectorPostRow',
      'steamVentGrate',
      'hologramProjectorPad',
      'frontierBrazier',
      'campaign_door_shutter_open',
    ],
    catenaryKinds: ['power', 'pipe'],
    primaryColorStyles: [0, 1, 2, 4, 5],
  },
};

const SLOPES_HORIZON_PROPS = ['rockCrag', 'rustButte', 'rockSpire', 'deadTree', 'sporeFern', 'marshFungus'] as const;

const WATER_INPLAY_PROPS = ['floatingChannelBuoy', 'mooredCargoBarge', 'harborBeaconLighthouse'] as const;
const WATER_HORIZON_NEAR_PROPS = ['harborQuayWall', 'floatingChannelBuoy'] as const;
const WATER_HORIZON_FAR_PROPS = ['mooredCargoBarge', 'floatingChannelBuoy', 'harborBeaconLighthouse'] as const;

const NATURAL_MARSH_PROPS = [
  'marshFungus',
  'sporeFern',
  'reedBed',
  'bushMoss',
  'spLotusReedBed',
  'ashMothSwarm',
] as const;

const NATURAL_DIRT_PROPS = [
  'dryGrassTuft',
  'thornScrub',
  'bushMoss',
  'treeCluster',
  'spWildflowerTuft',
  'sporeFern',
] as const;

const STEAM_PROP_SET = new Set<string>([
  'campaign_site_castingBed',
  'campaign_home_ironbloom',
  'campaign_home_rustborn',
  'steamVentGrate',
  'coolingTowerTwin',
  'worksBellowsHall',
  'worksLadleYard',
  'alleySoupKitchen',
  'alleyWashCourt',
]);

const FLARE_PROP_SET = new Set<string>([
  'industrialFlareStack',
  'worksCoalKiln',
  'worksRollingMill',
  'frontierBrazier',
]);

const HOLO_PROP_SET = new Set<string>([
  'campaign_home_glassbone',
  'campaign_home_aurelia',
  'hologramProjectorPad',
  'latePharmacy',
  'tramHotel',
  'alleyRecordStall',
  'neonLanternArch',
]);

const MIST_PROP_SET = new Set<string>([
  'campaign_home_chitin',
  'campaign_site_clutch',
  'marshFungus',
  'spLotusReedBed',
  'spConservatoryDome',
  'reclaimSporeLab',
  'estateTideLab',
]);

const POLE_PROP_SET = new Set<string>([
  'stringLightPole',
  'spArtNouveauLamp',
  'campaign_lamp_service_lit',
  'campaign_lamp_cut_answering',
]);

export interface CampaignDressingContext {
  readonly spec: CampaignMapSpec;
  readonly seed: number;
  readonly playBounds: CampaignPlayBounds;
  readonly cells: Readonly<Record<SurveyGridCoord, ResolvedCampaignCell>>;
  readonly heights: Float32Array;
  readonly moisture: Float32Array;
  readonly biomes: Uint8Array;
  readonly walkGrid: Uint8Array;
  readonly buildGrid: Uint8Array;
  readonly playableMask: Uint8Array;
  readonly offstageRibbonMask: Uint8Array;
  readonly usedResourceTiles: ReadonlySet<number>;
  readonly scrapFields: readonly ScrapFieldSpec[];
  readonly seepNodes: readonly SeepNode[];
  readonly bridges: readonly MapBridge[];
  readonly roads: readonly ResolvedCampaignRoad[];
  readonly crossings: readonly ResolvedCampaignCrossing[];
  readonly spawns: readonly ResolvedCampaignFactionSpawn[];
  readonly targets: readonly ResolvedCampaignAccessTarget[];
  readonly starterBase?: ResolvedCampaignStarterBase;
  readonly props: MapProp[];
  readonly ambientEmitters: AmbientEmitterAnchor[];
  readonly catenaryLinks: CatenaryLink[];
}

function inferFactionFromSpec(spec: CampaignMapSpec): CampaignCommandId | null {
  const hay = `${spec.missionId ?? ''} ${spec.id}`.toLowerCase();
  if (hay.includes('ironbloom')) return 'ironbloom';
  if (hay.includes('glassbone')) return 'glassbone';
  if (hay.includes('chitin')) return 'chitin';
  if (hay.includes('aurelia')) return 'aurelia';
  if (hay.includes('rustborn')) return 'rustborn';
  const playerSpawn = spec.factionSpawns.find((s) => s.role === 'player') ?? spec.factionSpawns[0];
  return playerSpawn?.faction ?? null;
}

export function resolveCampaignDressingProfile(spec: CampaignMapSpec): CampaignDressingProfileId {
  const idLow = spec.id.toLowerCase();
  if (spec.id === 'last-lift' || idLow.includes('last-lift') || idLow.includes('joint_yard')) {
    return 'joint_yard';
  }
  const theme = spec.theme.toLowerCase();
  if (theme === 'solarpunk' || theme === 'helios_commons') return 'aurelia';
  if (theme === 'triad_foundry') return 'ironbloom';
  if (theme === 'blackout_megaplex' || theme === 'neon_undercity') return 'glassbone';
  if (theme === 'nomad_badlands' || theme === 'caravan_wastes' || theme === 'rustbasin' || theme === 'canyon_pentad') {
    return 'rustborn';
  }
  const faction = inferFactionFromSpec(spec);
  if (theme === 'acid_marsh' || theme === 'vitrix_basin' || theme === 'voltaic_caldera') {
    return faction ?? 'chitin';
  }
  return faction ?? 'glassbone';
}

export function dominantOuterEdge(tx: number, tz: number, playBounds: CampaignPlayBounds): CampaignCardinalEdge {
  const dxW = playBounds.minTx - tx;
  const dxE = tx - playBounds.maxTx;
  const dzN = playBounds.minTz - tz;
  const dzS = tz - playBounds.maxTz;
  const maxX = Math.max(dxW, dxE);
  const maxZ = Math.max(dzN, dzS);
  if (maxX >= maxZ) return dxW >= dxE ? 'west' : 'east';
  return dzN >= dzS ? 'north' : 'south';
}

export function resolveOuterEdgeMetrics(
  tx: number,
  tz: number,
  playBounds: CampaignPlayBounds,
  outer: CampaignMapSpec['outerWorld']
): {
  readonly nearTx: number;
  readonly nearTz: number;
  readonly distOut: number;
  readonly edge: CampaignCardinalEdge;
  readonly style: CampaignOuterEdgeStyle;
} {
  const nearTx = clamp(tx, playBounds.minTx, playBounds.maxTx);
  const nearTz = clamp(tz, playBounds.minTz, playBounds.maxTz);
  const distOut = Math.hypot(tx - nearTx, tz - nearTz);
  const edge = dominantOuterEdge(tx, tz, playBounds);
  const style: CampaignOuterEdgeStyle = outer[edge] ?? outer.defaultStyle;
  return { nearTx, nearTz, distOut, edge, style };
}

function resolveFacingTowardOpenFloor(
  tx: number,
  tz: number,
  walkGrid: Uint8Array,
  biomes: Uint8Array,
  playableMask: Uint8Array,
  fallbackYaw: number
): number {
  const dirs: ReadonlyArray<readonly [number, number, number]> = [
    [0, 1, 0],
    [1, 0, Math.PI * 0.5],
    [0, -1, Math.PI],
    [-1, 0, -Math.PI * 0.5],
  ];
  let bestScore = -1;
  let bestYaw = fallbackYaw;
  for (let d = 0; d < dirs.length; d++) {
    const [dx, dz, yaw] = dirs[d];
    for (let step = 1; step <= 5; step++) {
      const nx = tx + dx * step;
      const nz = tz + dz * step;
      if (nx < 0 || nx >= MAP_SIZE || nz < 0 || nz >= MAP_SIZE) break;
      const idx = nz * MAP_SIZE + nx;
      if (playableMask[idx] === 1 && walkGrid[idx] === 1) {
        const roadBonus = biomes[idx] === BIOME.ASPHALT ? 10 : 0;
        const score = 20 - step * 3 + roadBonus;
        if (score > bestScore) {
          bestScore = score;
          bestYaw = yaw;
        }
        break;
      }
    }
  }
  return bestYaw;
}

function resolveInwardYaw(tx: number, tz: number, playBounds: CampaignPlayBounds): number {
  const edge = dominantOuterEdge(tx, tz, playBounds);
  if (edge === 'north') return 0;
  if (edge === 'south') return Math.PI;
  if (edge === 'west') return Math.PI * 0.5;
  return -Math.PI * 0.5;
}

function resolveCellOffsetPoint(
  rect: { readonly minTx: number; readonly maxTx: number; readonly minTz: number; readonly maxTz: number },
  u: number,
  v: number
): { tx: number; tz: number } {
  const w = rect.maxTx - rect.minTx;
  const h = rect.maxTz - rect.minTz;
  const cu = clamp(u, 0.05, 0.95);
  const cv = clamp(v, 0.05, 0.95);
  return {
    tx: clamp(Math.round(rect.minTx + cu * w), rect.minTx, rect.maxTx),
    tz: clamp(Math.round(rect.minTz + cv * h), rect.minTz, rect.maxTz),
  };
}

export function buildCardinalLine(ax: number, az: number, bx: number, bz: number): Array<{ tx: number; tz: number }> {
  const pts: Array<{ tx: number; tz: number }> = [];
  let cx = Math.round(ax);
  let cz = Math.round(az);
  const gx = Math.round(bx);
  const gz = Math.round(bz);
  pts.push({ tx: cx, tz: cz });
  const totalDx = Math.abs(gx - cx);
  const totalDz = Math.abs(gz - cz);
  const sx = cx < gx ? 1 : -1;
  const sz = cz < gz ? 1 : -1;
  let err = totalDx - totalDz;
  while (cx !== gx || cz !== gz) {
    if (cx !== gx && (cz === gz || err >= 0)) {
      cx += sx;
      err -= totalDz;
    } else {
      cz += sz;
      err += totalDx;
    }
    pts.push({ tx: cx, tz: cz });
  }
  return pts;
}

function selectTargetPlateType(target: ResolvedCampaignAccessTarget): string {
  const key = `${target.id} ${target.name}`.toLowerCase();
  if (
    target.kind === 'pickup' ||
    target.kind === 'side_job' ||
    /build|yard|bay|repair|load|crate|tin|wheel|scrap|shop|kitchen|school|garden|pot/.test(key)
  ) {
    return 'campaign_paint_loading_bay';
  }
  if (/clear|defend|hold|guard|gate|turret|post|ambush|raid|seal|lock/.test(key)) {
    return 'campaign_plate_armed';
  }
  return 'campaign_plate_handover';
}

export function dressCampaignDistrict(ctx: CampaignDressingContext): void {
  const {
    spec,
    seed,
    playBounds,
    cells,
    heights,
    biomes,
    walkGrid,
    playableMask,
    offstageRibbonMask,
    usedResourceTiles,
    scrapFields,
    seepNodes,
    bridges,
    roads,
    crossings,
    spawns,
    targets,
    starterBase,
    props,
    ambientEmitters,
    catenaryLinks,
  } = ctx;

  const profileId = resolveCampaignDressingProfile(spec);
  const profile = PROFILE_CATALOGS[profileId];
  const rng = new SeededRNG((Math.imul(seed >>> 0, 0x9e3779b1) ^ 0x51a7c3d5) >>> 0 || 1);

  const N = MAP_SIZE * MAP_SIZE;
  const occupiedTile = new Uint8Array(N);
  const resourceKeepout = new Uint8Array(N);
  const roadCoreMask = new Uint8Array(N);
  const bridgeAndCrossingMask = new Uint8Array(N);

  const markSquare = (mask: Uint8Array, cx: number, cz: number, r: number): void => {
    const x0 = Math.max(0, cx - r);
    const x1 = Math.min(MAP_SIZE - 1, cx + r);
    const z0 = Math.max(0, cz - r);
    const z1 = Math.min(MAP_SIZE - 1, cz + r);
    for (let tz = z0; tz <= z1; tz++) {
      const row = tz * MAP_SIZE;
      for (let tx = x0; tx <= x1; tx++) {
        mask[row + tx] = 1;
      }
    }
  };

  // 3-tile resource keepout guarantees zero overlap with Vitrix/Scrap/Seeps and zero crystalObstructions scrubbing.
  for (const rIdx of usedResourceTiles) {
    const rx = rIdx % MAP_SIZE;
    const rz = (rIdx - rx) / MAP_SIZE;
    markSquare(resourceKeepout, rx, rz, 3);
  }
  for (let i = 0; i < scrapFields.length; i++) {
    markSquare(resourceKeepout, scrapFields[i].tx, scrapFields[i].tz, 3);
  }
  for (let i = 0; i < seepNodes.length; i++) {
    markSquare(resourceKeepout, seepNodes[i].tx, seepNodes[i].tz, 3);
  }

  for (let i = 0; i < bridges.length; i++) {
    const tiles = bridges[i].tiles ?? [];
    for (let k = 0; k < tiles.length; k++) {
      markSquare(bridgeAndCrossingMask, tiles[k].tx, tiles[k].tz, 2);
    }
  }
  for (let i = 0; i < crossings.length; i++) {
    const tiles = crossings[i].tiles;
    for (let k = 0; k < tiles.length; k++) {
      markSquare(bridgeAndCrossingMask, tiles[k].tx, tiles[k].tz, 1);
    }
  }

  for (let ri = 0; ri < roads.length; ri++) {
    const road = roads[ri];
    const halfW = Math.max(1, Math.floor(road.widthTiles / 2));
    for (let wi = 0; wi < road.waypoints.length - 1; wi++) {
      const a = road.waypoints[wi];
      const b = road.waypoints[wi + 1];
      const line = buildCardinalLine(a.tx, a.tz, b.tx, b.tz);
      for (let li = 0; li < line.length; li++) {
        markSquare(roadCoreMask, line[li].tx, line[li].tz, halfW);
      }
    }
  }

  const isInsideStarterBaseBuffer = (tx: number, tz: number, radius = 12): boolean => {
    if (!starterBase) return false;
    return Math.abs(tx - starterBase.anchorTx) <= radius && Math.abs(tz - starterBase.anchorTz) <= radius;
  };

  const isNearAnySpawn = (tx: number, tz: number, minDist = 3.2): boolean => {
    const minD2 = minDist * minDist;
    for (let i = 0; i < spawns.length; i++) {
      const dx = tx - spawns[i].tx;
      const dz = tz - spawns[i].tz;
      if (dx * dx + dz * dz < minD2) return true;
    }
    return false;
  };

  const isNearAnyTarget = (tx: number, tz: number, minDist = 2.2): boolean => {
    const minD2 = minDist * minDist;
    for (let i = 0; i < targets.length; i++) {
      const dx = tx - targets[i].tx;
      const dz = tz - targets[i].tz;
      if (dx * dx + dz * dz < minD2) return true;
    }
    return false;
  };

  let cellPropSlot = 0;
  let horizonPropSlot = 0;

  const placedBuildings: Array<{ tx: number; tz: number }> = [];
  const placedWaterProps: Array<{ tx: number; tz: number }> = [];
  const placedArches: Array<{ tx: number; tz: number }> = [];
  const placedMicroProps: Array<{ tx: number; tz: number }> = [];
  const placedPoles: Array<{ tx: number; tz: number; y: number }> = [];

  const farFromList = (
    list: ReadonlyArray<{ tx: number; tz: number }>,
    tx: number,
    tz: number,
    minDist: number
  ): boolean => {
    const d2 = minDist * minDist;
    for (let i = 0; i < list.length; i++) {
      const dx = tx - list[i].tx;
      const dz = tz - list[i].tz;
      if (dx * dx + dz * dz < d2) return false;
    }
    return true;
  };

  const maybeEmitPropAtmosphere = (type: string, tx: number, tz: number): void => {
    if (ambientEmitters.length >= 48) return;
    let kind: AmbientEmitterAnchor['kind'] | null = null;
    let intensity = 0.84;
    let color: string | undefined;
    if (FLARE_PROP_SET.has(type)) {
      kind = 'flare';
      intensity = 0.92;
      color = '#ffd27d';
    } else if (STEAM_PROP_SET.has(type)) {
      kind = type === 'steamVentGrate' ? 'vent' : 'steam';
      intensity = 0.82;
      color = '#dce8f2';
    } else if (HOLO_PROP_SET.has(type)) {
      kind = 'hologram';
      intensity = 0.78;
      color = '#4db8ff';
    } else if (MIST_PROP_SET.has(type)) {
      kind = 'mist';
      intensity = 0.76;
      color = '#d8efe8';
    }
    if (!kind) return;
    const wx = (tx + 0.5) * TILE_SIZE;
    const wz = (tz + 0.5) * TILE_SIZE;
    for (let i = 0; i < ambientEmitters.length; i++) {
      const e = ambientEmitters[i];
      if ((e.x - wx) * (e.x - wx) + (e.z - wz) * (e.z - wz) < 36) return;
    }
    ambientEmitters.push(color ? { x: wx, z: wz, kind, intensity, color } : { x: wx, z: wz, kind, intensity });
  };

  const pushStagedProp = (
    stage: 'campaign_cell' | 'campaign_horizon',
    type: string,
    tx: number,
    tz: number,
    yaw: number,
    scale: number,
    colorStyle?: number
  ): void => {
    const idx = tz * MAP_SIZE + tx;
    occupiedTile[idx] = 1;
    const slot = stage === 'campaign_cell' ? cellPropSlot++ : horizonPropSlot++;
    props.push({
      id: deriveStablePropId(stage, idx, slot),
      stage,
      type,
      tx,
      tz,
      x: (tx + 0.5) * TILE_SIZE,
      y:
        (biomes[idx] === BIOME.WATER || biomes[idx] === BIOME.SEEP || biomes[idx] === BIOME.FORD) &&
        type.startsWith('campaign_')
          ? Math.max(-0.05, heights[idx])
          : heights[idx],
      z: (tz + 0.5) * TILE_SIZE,
      yaw,
      scale,
      ...(colorStyle !== undefined ? { colorStyle } : {}),
    });
    if (POLE_PROP_SET.has(type)) {
      placedPoles.push({ tx, tz, y: heights[idx] + 2.1 });
    }
    maybeEmitPropAtmosphere(type, tx, tz);
  };

  const pushCellProp = (type: string, tx: number, tz: number, yaw: number, scale: number, colorStyle?: number): void =>
    pushStagedProp('campaign_cell', type, tx, tz, yaw, scale, colorStyle);

  const pushHorizonProp = (
    type: string,
    tx: number,
    tz: number,
    yaw: number,
    scale: number,
    colorStyle?: number
  ): void => pushStagedProp('campaign_horizon', type, tx, tz, yaw, scale, colorStyle);

  const pickColorStyle = (): number =>
    profile.primaryColorStyles[rng.int(0, profile.primaryColorStyles.length - 1)] ?? 0;

  // =========================================================================
  // 0. Explicit authored cell props FIRST (preserves cell.props?.[0] order!)
  // =========================================================================
  for (const coord of SURVEY_GRID_COORDS) {
    const cellProps = spec.cells[coord].props ?? [];
    const rect = cells[coord].rect;
    for (let pi = 0; pi < cellProps.length; pi++) {
      const p = cellProps[pi];
      const pt = resolveCellOffsetPoint(rect, p.u, p.v);
      const idx = pt.tz * MAP_SIZE + pt.tx;
      if (usedResourceTiles.has(idx)) continue;
      pushCellProp(p.type, pt.tx, pt.tz, p.yaw ?? 0, p.scale ?? 1.0, p.colorStyle);
      placedMicroProps.push({ tx: pt.tx, tz: pt.tz });
      if (isWalkBlockingProp(p.type)) {
        placedBuildings.push({ tx: pt.tx, tz: pt.tz });
      }
    }
  }

  // =========================================================================
  // Reserve solid architecture before the approach roads receive signs.
  buildDistrictBlocks(ctx, {
    profileId,
    occupiedTile,
    roadCoreMask,
    bridgeAndCrossingMask,
    resourceKeepout,
    place(type, tx, tz, yaw, scale, outer) {
      if (outer) pushHorizonProp(type, tx, tz, yaw, scale);
      else pushCellProp(type, tx, tz, yaw, scale);
      placedBuildings.push({ tx, tz });
      placedMicroProps.push({ tx, tz });
    },
  });

  // Layer A: Closed-Boundary, Blocker & Deep-Water 3D Architecture (walkGrid === 0)
  // =========================================================================
  // Resolve the 25 survey names once even on maps with thousands of wall tiles.
  const streetIndex = new Uint8Array(N);
  const streets = SURVEY_GRID_COORDS.map((coord, index) => {
    const cell = cells[coord];
    const r = cell.rect;
    for (let row = r.minTz; row <= r.maxTz; row++) {
      streetIndex.fill(index, row * MAP_SIZE + r.minTx, row * MAP_SIZE + r.maxTx + 1);
    }
    return resolveStreetScene(cell, profileId, seed);
  });
  const archWallAnchors: Array<{ tx: number; tz: number; y: number }> = [];

  for (let tz = playBounds.minTz; tz <= playBounds.maxTz; tz++) {
    const row = tz * MAP_SIZE;
    for (let tx = playBounds.minTx; tx <= playBounds.maxTx; tx++) {
      const idx = row + tx;
      if (walkGrid[idx] !== 0 || occupiedTile[idx] !== 0 || resourceKeepout[idx] !== 0) continue;

      const b = biomes[idx];
      if (b === BIOME.CLIFF) {
        // Place 3D faction building if >= 4.2 tiles from existing buildings and entire blocking footprint stays on walkGrid === 0 CLIFF/outer tiles.
        if (farFromList(placedBuildings, tx, tz, 4.2)) {
          const startPick = rng.int(0, profile.buildings.length - 1);
          const landmark = streets[streetIndex[idx]].anchor;
          let chosenType: string | null = null;
          for (let attempt = -1; attempt < profile.buildings.length; attempt++) {
            const cand = attempt < 0 ? landmark : profile.buildings[(startPick + attempt) % profile.buildings.length];
            if (!isWalkBlockingProp(cand)) continue;
            const fpTiles = blockingFootprintTiles(cand, tx, tz, MAP_SIZE);
            if (fpTiles.length === 0) continue;
            let contained = true;
            for (let fi = 0; fi < fpTiles.length; fi++) {
              const fIdx = fpTiles[fi];
              if (
                walkGrid[fIdx] !== 0 ||
                occupiedTile[fIdx] !== 0 ||
                (playableMask[fIdx] === 1 && biomes[fIdx] !== BIOME.CLIFF)
              ) {
                contained = false;
                break;
              }
            }
            if (contained) {
              chosenType = cand;
              break;
            }
          }
          if (chosenType) {
            const yaw = resolveFacingTowardOpenFloor(tx, tz, walkGrid, biomes, playableMask, 0);
            const scale = 0.94 + rng.next() * 0.14;
            pushCellProp(chosenType, tx, tz, yaw, scale, pickColorStyle());
            placedBuildings.push({ tx, tz });
            archWallAnchors.push({ tx, tz, y: heights[idx] + 3.4 });
            continue;
          }
        }

        // Between buildings on closed-boundary curbs, place lit campaign service lamps overlooking streets.
        if (
          farFromList(placedBuildings, tx, tz, 2.3) &&
          farFromList(placedPoles, tx, tz, 6.5) &&
          hash2D(tx, tz, seed + 1217) < 0.45
        ) {
          const lampType =
            spec.id === 'last-lift' || hash2D(tx + 9, tz + 3, seed + 1231) < 0.72
              ? 'campaign_lamp_service_lit'
              : 'campaign_lamp_cut_answering';
          const yaw = resolveFacingTowardOpenFloor(tx, tz, walkGrid, biomes, playableMask, 0);
          pushCellProp(lampType, tx, tz, yaw, 1.0);
        }
      } else if (b === BIOME.WATER) {
        // Deep-water buoys/barges inside playBounds: require a 5x5 open water cushion so hover/amphibious channels stay 100% open!
        if (
          bridgeAndCrossingMask[idx] !== 0 ||
          isNearAnySpawn(tx, tz, 6) ||
          isNearAnyTarget(tx, tz, 5) ||
          !farFromList(placedWaterProps, tx, tz, 8.5)
        ) {
          continue;
        }
        let openWater5x5 = true;
        for (let dz = -2; dz <= 2 && openWater5x5; dz++) {
          const nz = tz + dz;
          if (nz < 1 || nz >= MAP_SIZE - 1) {
            openWater5x5 = false;
            break;
          }
          for (let dx = -2; dx <= 2; dx++) {
            const nx = tx + dx;
            if (nx < 1 || nx >= MAP_SIZE - 1 || biomes[nz * MAP_SIZE + nx] !== BIOME.WATER) {
              openWater5x5 = false;
              break;
            }
          }
        }
        if (openWater5x5 && hash2D(tx, tz, seed + 1301) < 0.38) {
          const waterType =
            WATER_INPLAY_PROPS[Math.floor(hash2D(tx + 5, tz + 13, seed + 1327) * WATER_INPLAY_PROPS.length)];
          const fpTiles = blockingFootprintTiles(waterType, tx, tz, MAP_SIZE);
          if (fpTiles.every((fIdx) => biomes[fIdx] === BIOME.WATER && occupiedTile[fIdx] === 0)) {
            const yaw = Math.floor(hash2D(tx, tz, seed + 1361) * 4) * (Math.PI * 0.5);
            pushCellProp(waterType, tx, tz, yaw, 0.95 + hash2D(tx + 2, tz + 7, seed + 1381) * 0.15);
            placedWaterProps.push({ tx, tz });
          }
        }
      }
    }
  }

  // =========================================================================
  // Layer B: Themed Outer Ring (distOut = 1..5 & distOut >= 6, stage: 'campaign_horizon')
  // =========================================================================
  const outer = spec.outerWorld;
  const HORIZON_PROP_CAP = 380;

  for (let tz = 3; tz <= MAP_SIZE - 4 && horizonPropSlot < HORIZON_PROP_CAP; tz++) {
    const row = tz * MAP_SIZE;
    for (let tx = 3; tx <= MAP_SIZE - 4 && horizonPropSlot < HORIZON_PROP_CAP; tx++) {
      const idx = row + tx;
      if (playableMask[idx] === 1 || occupiedTile[idx] !== 0 || offstageRibbonMask[idx] !== 0) continue;

      const { nearTx, nearTz, distOut, style } = resolveOuterEdgeMetrics(tx, tz, playBounds, outer);
      const inwardYaw = resolveInwardYaw(tx, tz, playBounds);

      // Outer curb lamps right outside playBounds (distOut === 1) cast baked pools onto border streets!
      if (distOut <= 1.15 && style !== 'water') {
        const innerIdx = nearTz * MAP_SIZE + nearTx;
        if (walkGrid[innerIdx] === 1 && farFromList(placedPoles, tx, tz, 8.0) && hash2D(tx, tz, seed + 1423) < 0.34) {
          const lampType =
            hash2D(tx + 11, tz + 7, seed + 1439) < 0.78 ? 'campaign_lamp_service_lit' : 'campaign_lamp_cut_answering';
          pushHorizonProp(lampType, tx, tz, inwardYaw, 1.0);
        }
        continue;
      }

      // Near outer district wall (distOut = 2..5.5): rich faction architecture, slopes, or harbor quays/barges.
      if (distOut >= 1.9 && distOut <= 5.6) {
        if (style === 'water') {
          if (farFromList(placedWaterProps, tx, tz, 7.5) && hash2D(tx, tz, seed + 1481) < 0.24) {
            const pool = distOut <= 3.2 ? WATER_HORIZON_NEAR_PROPS : WATER_HORIZON_FAR_PROPS;
            const wType = pool[Math.floor(hash2D(tx + 3, tz + 19, seed + 1499) * pool.length)];
            const fpTiles = blockingFootprintTiles(wType, tx, tz, MAP_SIZE);
            if (fpTiles.every((fIdx) => playableMask[fIdx] === 0 && offstageRibbonMask[fIdx] === 0)) {
              pushHorizonProp(wType, tx, tz, inwardYaw, 0.95 + hash2D(tx, tz, seed + 1511) * 0.2);
              placedWaterProps.push({ tx, tz });
            }
          }
        } else if (style === 'slopes') {
          if (farFromList(placedBuildings, tx, tz, 5.0) && hash2D(tx, tz, seed + 1543) < 0.28) {
            const sType =
              SLOPES_HORIZON_PROPS[Math.floor(hash2D(tx + 13, tz + 5, seed + 1559) * SLOPES_HORIZON_PROPS.length)];
            const fpTiles = blockingFootprintTiles(sType, tx, tz, MAP_SIZE);
            if (fpTiles.every((fIdx) => playableMask[fIdx] === 0 && offstageRibbonMask[fIdx] === 0)) {
              const yaw = Math.floor(hash2D(tx, tz, seed + 1571) * 4) * (Math.PI * 0.5);
              pushHorizonProp(sType, tx, tz, yaw, 0.9 + hash2D(tx + 7, tz + 3, seed + 1583) * 0.35);
              placedBuildings.push({ tx, tz });
            }
          }
        } else {
          const onStreet = tx % 9 === 0 || tx % 9 === 1 || tz % 9 === 0 || tz % 9 === 1;
          if (!onStreet && farFromList(placedBuildings, tx, tz, 4.6) && hash2D(tx, tz, seed + 1601) < 0.42) {
            const useBillboard = distOut <= 3.4 && hash2D(tx + 31, tz + 13, seed + 1607) < 0.24;
            const bIdx = Math.floor(hash2D(tx + 23, tz + 17, seed + 1613) * profile.buildings.length);
            const bType = useBillboard
              ? hash2D(tx + 17, tz + 29, seed + 1619) < 0.68
                ? 'holoBillboard'
                : 'neonBillboardStack'
              : profile.buildings[bIdx % profile.buildings.length];
            const fpTiles = blockingFootprintTiles(bType, tx, tz, MAP_SIZE);
            if (fpTiles.every((fIdx) => playableMask[fIdx] === 0 && offstageRibbonMask[fIdx] === 0)) {
              pushHorizonProp(
                bType,
                tx,
                tz,
                inwardYaw,
                0.96 + hash2D(tx + 5, tz + 9, seed + 1627) * 0.18,
                pickColorStyle()
              );
              placedBuildings.push({ tx, tz });
              if (distOut <= 3.2) {
                archWallAnchors.push({ tx, tz, y: heights[idx] + 3.4 });
              }
            }
          }
        }
        continue;
      }

      // Far outer horizon (distOut >= 6): receding skyline silhouettes, ridge formations, and off-shore vessels.
      if (distOut >= 6.0) {
        if (style === 'water') {
          if (tx % 11 === 5 && tz % 11 === 5 && hash2D(tx, tz, seed + 1663) < 0.45) {
            const wType =
              WATER_HORIZON_FAR_PROPS[
                Math.floor(hash2D(tx + 7, tz + 13, seed + 1693) * WATER_HORIZON_FAR_PROPS.length)
              ];
            pushHorizonProp(
              wType,
              tx,
              tz,
              Math.floor(hash2D(tx, tz, seed + 1709) * 4) * (Math.PI * 0.5),
              1.0 + hash2D(tx + 3, tz + 5, seed + 1721) * 0.3
            );
          }
        } else if (style === 'slopes') {
          if (tx % 8 === 4 && tz % 8 === 4 && hash2D(tx, tz, seed + 1741) < 0.58) {
            const sType =
              SLOPES_HORIZON_PROPS[Math.floor(hash2D(tx + 19, tz + 11, seed + 1753) * SLOPES_HORIZON_PROPS.length)];
            pushHorizonProp(
              sType,
              tx,
              tz,
              Math.floor(hash2D(tx, tz, seed + 1777) * 4) * (Math.PI * 0.5),
              0.95 + hash2D(tx + 5, tz + 7, seed + 1789) * 0.45
            );
          }
        } else {
          const onStreet = tx % 9 === 0 || tx % 9 === 1 || tz % 9 === 0 || tz % 9 === 1;
          if (!onStreet && tx % 9 === 5 && tz % 9 === 5 && hash2D(tx, tz, seed + 883) < 0.68) {
            const pool = profile.horizonSkyline;
            const typeIdx = Math.floor(hash2D(tx + 17, tz + 31, seed + 919) * pool.length);
            const propType = pool[typeIdx % pool.length];
            pushHorizonProp(
              propType,
              tx,
              tz,
              Math.floor(hash2D(tx + 7, tz + 11, seed + 947) * 4) * (Math.PI * 0.5),
              0.95 + hash2D(tx + 3, tz + 5, seed + 991) * 0.42,
              Math.floor(hash2D(tx, tz, seed + 1013) * 10)
            );
          }
        }
      }
    }
  }

  // =========================================================================
  // Layer C: Walkable Streets, Roads, Landmarks & Micro-Dressing (walkGrid === 1)
  // =========================================================================
  const playArea = playBounds.widthTiles * playBounds.heightTiles;
  // Cliff buildings are outside the street budget. Reserve space in every cell before
  // the first long arterial can spend the budget on repeated markings.
  const frontages = districtFrontages(spec, profileId);
  const targetInPlayCap = cellPropSlot + 3 * frontages.length + clamp(Math.round(playArea / 26), 190, 680);

  const placeStrictlyPassablePlayProp = (
    type: string,
    tx: number,
    tz: number,
    yaw: number,
    scale = 1.0,
    options?: { allowNearSpawnOrBase?: boolean; minMicroDist?: number; shallow?: boolean }
  ): boolean => {
    if (cellPropSlot >= targetInPlayCap) return false;
    // Hard safety guard: NEVER place a walk-blocking prop on a playable walkable floor tile!
    if (isWalkBlockingProp(type)) return false;
    if (tx < playBounds.minTx || tx > playBounds.maxTx || tz < playBounds.minTz || tz > playBounds.maxTz) {
      return false;
    }
    const idx = tz * MAP_SIZE + tx;
    if (playableMask[idx] !== 1 || walkGrid[idx] !== 1 || occupiedTile[idx] !== 0) return false;
    if (resourceKeepout[idx] !== 0) return false;
    const b = biomes[idx];
    if (
      b === BIOME.CLIFF ||
      b === BIOME.WATER ||
      b === BIOME.SEEP ||
      b === BIOME.RAMP ||
      (b === BIOME.FORD && !options?.shallow)
    ) {
      return false;
    }
    if (!options?.allowNearSpawnOrBase) {
      if (isInsideStarterBaseBuffer(tx, tz, 12)) return false;
      if (isNearAnySpawn(tx, tz, 3.2)) return false;
    }
    const minDist = options?.minMicroDist ?? 2.6;
    if (!farFromList(placedMicroProps, tx, tz, minDist)) return false;

    pushCellProp(type, tx, tz, yaw, scale);
    placedMicroProps.push({ tx, tz });
    return true;
  };

  // Gate 47 is the same landmark on the way home. The arch sits across the
  // approach, leaving the exchange stencil and its objective marker clear.
  for (const coord of SURVEY_GRID_COORDS) {
    const cell = cells[coord];
    if (!/gate 47/i.test(cell.name) && !cell.tags.includes('gate_47')) continue;
    const { tx, tz } = cell.center;
    placeStrictlyPassablePlayProp('campaign_shift_clock', tx, tz + 3, 0, 1.16, { allowNearSpawnOrBase: true });
  }

  // C1. Starter base anchor subtle bay stencil (keeping +/-12 tiles around it crisp & clear).
  if (starterBase) {
    placeStrictlyPassablePlayProp('campaign_paint_loading_bay', starterBase.anchorTx, starterBase.anchorTz, 0, 1.0, {
      allowNearSpawnOrBase: true,
      minMicroDist: 1.5,
    });
  }

  // Keep a clear core for construction. Outside the core, dress the four
  // approaches in pairs so a newly deployed yard belongs to the district.
  if (starterBase) {
    const { anchorTx: x, anchorTz: z } = starterBase;
    const palette = profile.curbDetails;
    for (let i = 0; i < 4; i++) {
      const dx = [1, 0, -1, 0][i],
        dz = [0, 1, 0, -1][i];
      for (const side of [-1, 1]) {
        const tx = x + dx * 10 + dz * side * 5;
        const tz = z + dz * 10 - dx * side * 5;
        const idx = tz * MAP_SIZE + tx;
        if (bridgeAndCrossingMask[idx] || isNearAnyTarget(tx, tz, 3) || isNearAnySpawn(tx, tz, 4)) continue;
        const type = roadCoreMask[idx]
          ? 'campaign_paint_lane_arrow'
          : palette[(i * 2 + (side > 0 ? 1 : 0)) % palette.length];
        placeStrictlyPassablePlayProp(type, tx, tz, Math.atan2(dx, dz), 1.12, { allowNearSpawnOrBase: true });
      }
    }
  }

  // C2. Landmark exchange plates & loading bays at accessTargets.
  for (let i = 0; i < targets.length; i++) {
    const t = targets[i];
    const plateType = selectTargetPlateType(t);
    placeStrictlyPassablePlayProp(plateType, t.tx, t.tz, 0, 1.0, {
      allowNearSpawnOrBase: true,
      minMicroDist: 1.5,
    });
  }

  // Stage the work at its actual address before spending the street budget.
  // Prefer a level curb facing the action, outside the driving lane and the
  // selectable center of the objective. The adjacent tiles carry its tools.
  const sites: Array<{ tx: number; tz: number }> = [];
  for (const [coord, style] of frontages) {
    const { center, rect } = cells[coord];
    // Inundated blocks keep their submerged landmarks, never the marked crossing itself.
    const shallow = cells[coord].surface === 'shallow_water';
    let best: { tx: number; tz: number; score: number } | undefined;
    const minX = Math.max(playBounds.minTx + 1, rect.minTx - 2);
    const maxX = Math.min(playBounds.maxTx - 1, rect.maxTx + 2);
    const minZ = Math.max(playBounds.minTz + 1, rect.minTz - 2);
    const maxZ = Math.min(playBounds.maxTz - 1, rect.maxTz + 2);
    for (let tz = minZ; tz <= maxZ; tz++)
      for (let tx = minX; tx <= maxX; tx++) {
        const idx = tz * MAP_SIZE + tx;
        const dist = Math.hypot(tx - center.tx, tz - center.tz);
        if (
          dist < 3.6 ||
          dist > 10 ||
          !playableMask[idx] ||
          !walkGrid[idx] ||
          occupiedTile[idx] ||
          bridgeAndCrossingMask[idx] ||
          resourceKeepout[idx] ||
          roadCoreMask[idx] ||
          biomes[idx] === BIOME.RAMP ||
          (biomes[idx] === BIOME.FORD && !shallow) ||
          biomes[idx] === BIOME.SEEP ||
          biomes[idx] === BIOME.CLIFF ||
          biomes[idx] === BIOME.WATER ||
          isInsideStarterBaseBuffer(tx, tz, 8) ||
          isNearAnySpawn(tx, tz, 3.8) ||
          isNearAnyTarget(tx, tz, 3.2) ||
          !farFromList(placedBuildings, tx, tz, 3.7) ||
          !farFromList(placedMicroProps, tx, tz, 2.8) ||
          !farFromList(sites, tx, tz, 5)
        )
          continue;
        let slope = 0;
        for (const n of [idx - 1, idx + 1, idx - MAP_SIZE, idx + MAP_SIZE]) {
          slope = Math.max(slope, Math.abs(heights[n] - heights[idx]));
        }
        const outside = tx < rect.minTx || tz < rect.minTz || tx > rect.maxTx || tz > rect.maxTz;
        const score =
          Math.abs(dist - 5.2) +
          slope * 2 +
          (outside ? 6 : 0) +
          (tz > center.tz ? 1.6 : 0) +
          hash2D(tx, tz, seed + 818) * 0.48;
        if (!best || best.score > score) best = { tx, tz, score };
      }
    if (!best) continue;
    const { tx, tz } = best;
    const angle = (Math.round(Math.atan2(center.tx - tx, center.tz - tz) / (Math.PI / 2)) * Math.PI) / 2;
    if (
      !placeStrictlyPassablePlayProp(districtModelId(style), tx, tz, angle, 1.24, {
        allowNearSpawnOrBase: true,
        shallow,
      })
    )
      continue;
    sites.push({ tx, tz });
    const dx = Math.round(Math.cos(angle)),
      dz = -Math.round(Math.sin(angle));
    for (const [i, detail] of DISTRICT_KIT[style].entries()) {
      const side = i === 0 ? -1 : 1;
      const x = tx + side * 3 * dx - dz,
        z = tz + side * 3 * dz + dx;
      if (
        roadCoreMask[z * MAP_SIZE + x] ||
        bridgeAndCrossingMask[z * MAP_SIZE + x] ||
        isNearAnyTarget(x, z, 2.5) ||
        isInsideStarterBaseBuffer(x, z, 8) ||
        isNearAnySpawn(x, z, 3)
      )
        continue;
      placeStrictlyPassablePlayProp(detail, x, z, angle, 0.94, { allowNearSpawnOrBase: true, minMicroDist: 2 });
    }
  }

  // Stage a small working frontage in each named district. Keep the route down the
  // middle free. Solid architecture only occupies existing impassable ground.
  const corners = [
    [0.19, 0.19],
    [0.81, 0.81],
    [0.19, 0.81],
    [0.81, 0.19],
  ] as const;
  for (const coord of SURVEY_GRID_COORDS) {
    const cell = cells[coord];
    const { anchor, details } = streets[streetIndex[cell.center.tz * MAP_SIZE + cell.center.tx]];
    const start = Math.floor(hash2D(cell.center.tx, cell.center.tz, seed + 1831) * 4);
    const wide = cell.rect.maxTx - cell.rect.minTx >= 14 || spec.id.includes('home');
    let scenes = 0;
    for (let i = 0; i < 4 && scenes < (wide ? 2 : 1); i++) {
      const [u, v] = corners[(start + i) % 4];
      const { tx, tz } = resolveCellOffsetPoint(cell.rect, u, v);
      const dx = u < 0.5 ? 1 : -1;
      const dz = v < 0.5 ? 1 : -1;
      const yaw = dx > 0 ? Math.PI / 2 : -Math.PI / 2;
      const place = (type: string, x: number, z: number, angle: number, scale: number) => {
        const idx = z * MAP_SIZE + x;
        if (
          roadCoreMask[idx] ||
          bridgeAndCrossingMask[idx] ||
          isNearAnyTarget(x, z, 2.6) ||
          !farFromList(placedBuildings, x, z, 2.7)
        )
          return false;
        return placeStrictlyPassablePlayProp(type, x, z, angle, scale, { minMicroDist: 1.65 });
      };
      // A canopy, yard or work vehicle on the street, with smaller objects on two sides.
      const primary = !isWalkBlockingProp(anchor) && scenes === 0 ? anchor : details[scenes];
      if (!place(primary, tx, tz, yaw, 1.08)) continue;
      scenes++;
      place(details[2], tx + dx * 2, tz + dz, yaw, 0.93);
      place(details[3], tx - dx, tz + dz * 2, 0, 1);
      if (wide) place(details[1], tx + dx * 3, tz - dz * 2, yaw, 1);
    }
  }

  // C3. Authored roads: oriented lane arrows / broken yellow lines, overhead arches, and curbside details.
  for (let ri = 0; ri < roads.length && cellPropSlot < targetInPlayCap; ri++) {
    const road = roads[ri];
    const curbOffset = Math.max(2, Math.floor(road.widthTiles / 2) + 1);

    for (let wi = 0; wi < road.waypoints.length - 1 && cellPropSlot < targetInPlayCap; wi++) {
      const a = road.waypoints[wi];
      const b = road.waypoints[wi + 1];
      const line = buildCardinalLine(a.tx, a.tz, b.tx, b.tz);
      if (line.length < 4) continue;

      const segYaw = Math.atan2(b.tx - a.tx, b.tz - a.tz);
      const horiz = Math.abs(b.tx - a.tx) >= Math.abs(b.tz - a.tz);
      const perpDx = horiz ? 0 : 1;
      const perpDz = horiz ? 1 : 0;

      for (let li = 2; li < line.length - 2 && cellPropSlot < targetInPlayCap; li++) {
        const pt = line[li];
        const idx = pt.tz * MAP_SIZE + pt.tx;

        // Road surface paint along asphalt/concrete lanes.
        if (
          li % 6 === 2 &&
          bridgeAndCrossingMask[idx] === 0 &&
          (biomes[idx] === BIOME.ASPHALT || biomes[idx] === BIOME.CONCRETE)
        ) {
          const paintType = (li + ri) % 12 === 2 ? 'campaign_paint_lane_arrow' : 'campaign_paint_broken_yellow';
          placeStrictlyPassablePlayProp(paintType, pt.tx, pt.tz, segYaw, 1.0, { minMicroDist: 3.5 });
        }

        // Passable overhead highway gantries & arches on wider arterial/highway roads.
        if (
          road.widthTiles >= 3 &&
          road.cls !== 'track' &&
          li % 12 === 6 &&
          bridgeAndCrossingMask[idx] === 0 &&
          !isNearAnyTarget(pt.tx, pt.tz, 3) &&
          farFromList(placedArches, pt.tx, pt.tz, 9.5)
        ) {
          const archType = profile.arches[(ri + li) % profile.arches.length];
          if (placeStrictlyPassablePlayProp(archType, pt.tx, pt.tz, segYaw, 1.0, { minMicroDist: 2.5 })) {
            placedArches.push({ tx: pt.tx, tz: pt.tz });
          }
        }

        // Curbside passable micro-dressing flanking the road.
        if (li % 4 === 1) {
          const side = ((li >> 2) + ri) % 2 === 0 ? 1 : -1;
          const ctxTx = pt.tx + perpDx * curbOffset * side;
          const ctxTz = pt.tz + perpDz * curbOffset * side;
          if (
            ctxTx >= playBounds.minTx &&
            ctxTx <= playBounds.maxTx &&
            ctxTz >= playBounds.minTz &&
            ctxTz <= playBounds.maxTz
          ) {
            const cIdx = ctxTz * MAP_SIZE + ctxTx;
            if (roadCoreMask[cIdx] === 0 && bridgeAndCrossingMask[cIdx] === 0 && !isNearAnyTarget(ctxTx, ctxTz, 2.2)) {
              const curbPool = profile.curbDetails;
              const detailType = curbPool[rng.int(0, curbPool.length - 1)];
              const curbYaw = Math.atan2(pt.tx - ctxTx, pt.tz - ctxTz);
              placeStrictlyPassablePlayProp(detailType, ctxTx, ctxTz, curbYaw, 0.94 + rng.next() * 0.12, {
                minMicroDist: 3.6,
              });
            }
          }
        }
      }
    }
  }

  // C4. Survey cell courtyard corners, shopfront thresholds & natural marsh/dirt flora.
  const cellCornerSamples: ReadonlyArray<readonly [number, number]> = [
    [0.16, 0.16],
    [0.84, 0.16],
    [0.16, 0.84],
    [0.84, 0.84],
    [0.5, 0.15],
    [0.15, 0.5],
    [0.85, 0.5],
    [0.5, 0.85],
  ];

  for (let pass = 0; pass < cellCornerSamples.length && cellPropSlot < targetInPlayCap; pass++) {
    const [u, v] = cellCornerSamples[pass];
    for (const coord of SURVEY_GRID_COORDS) {
      if (cellPropSlot >= targetInPlayCap) break;
      const cell = cells[coord];
      const pt = resolveCellOffsetPoint(cell.rect, u, v);
      const idx = pt.tz * MAP_SIZE + pt.tx;
      if (roadCoreMask[idx] !== 0 || bridgeAndCrossingMask[idx] !== 0) continue;
      if (isNearAnyTarget(pt.tx, pt.tz, 2.2)) continue;

      const b = biomes[idx];
      if (b === BIOME.MARSH) {
        const flora = NATURAL_MARSH_PROPS[rng.int(0, NATURAL_MARSH_PROPS.length - 1)];
        placeStrictlyPassablePlayProp(flora, pt.tx, pt.tz, rng.next() * Math.PI * 2, 0.9 + rng.next() * 0.25, {
          minMicroDist: 3.8,
        });
      } else if (b === BIOME.DIRT) {
        const useNatural =
          profileId === 'chitin' ||
          profileId === 'aurelia' ||
          cell.surface === 'dirt' ||
          hash2D(pt.tx, pt.tz, seed + 1871) < 0.6;
        const propType = useNatural
          ? NATURAL_DIRT_PROPS[rng.int(0, NATURAL_DIRT_PROPS.length - 1)]
          : profile.curbDetails[rng.int(0, profile.curbDetails.length - 1)];
        placeStrictlyPassablePlayProp(propType, pt.tx, pt.tz, rng.next() * Math.PI * 2, 0.92 + rng.next() * 0.2, {
          minMicroDist: 3.8,
        });
      } else if (b === BIOME.CONCRETE || b === BIOME.ASPHALT) {
        const detailType =
          profile.curbDetails[(pass + rng.int(0, profile.curbDetails.length - 1)) % profile.curbDetails.length];
        const yaw = Math.atan2(cell.center.tx - pt.tx, cell.center.tz - pt.tz);
        placeStrictlyPassablePlayProp(detailType, pt.tx, pt.tz, yaw, 0.94 + rng.next() * 0.12, {
          minMicroDist: 4.0,
        });
      }
    }
  }

  // =========================================================================
  // Reserve travel corridors and build from the block frontage out to the curb.
  dressStreets(
    ctx,
    {
      occupied: occupiedTile,
      roads: roadCoreMask,
      crossings: bridgeAndCrossingMask,
      resources: resourceKeepout,
      place: pushCellProp,
    },
    cellPropSlot
  );

  // Layer D: Overhead Catenary Links (capped at <= 28)
  // =========================================================================
  const CATENARY_CAP = 28;
  const usedWallAnchor = new Uint8Array(archWallAnchors.length);

  // D1. Span overhead wires/pipes across narrow street corridors between opposing 3D buildings.
  for (let i = 0; i < archWallAnchors.length && catenaryLinks.length < CATENARY_CAP; i++) {
    if (usedWallAnchor[i]) continue;
    const a = archWallAnchors[i];
    let bestJ = -1;
    let bestDist = Infinity;

    for (let j = i + 1; j < archWallAnchors.length; j++) {
      if (usedWallAnchor[j]) continue;
      const b = archWallAnchors[j];
      const dx = Math.abs(b.tx - a.tx);
      const dz = Math.abs(b.tz - a.tz);
      // Prefer near-orthogonal street crossings 4..13 tiles wide.
      if (!((dx <= 2 && dz >= 4 && dz <= 13) || (dz <= 2 && dx >= 4 && dx <= 13))) continue;
      const midTx = Math.round((a.tx + b.tx) * 0.5);
      const midTz = Math.round((a.tz + b.tz) * 0.5);
      const midIdx = midTz * MAP_SIZE + midTx;
      if (playableMask[midIdx] !== 1 || walkGrid[midIdx] !== 1) continue;
      const dist = Math.hypot(b.tx - a.tx, b.tz - a.tz);
      if (dist < bestDist) {
        bestDist = dist;
        bestJ = j;
      }
    }

    if (bestJ >= 0) {
      usedWallAnchor[i] = 1;
      usedWallAnchor[bestJ] = 1;
      const b = archWallAnchors[bestJ];
      const kind = profile.catenaryKinds[catenaryLinks.length % profile.catenaryKinds.length];
      pushCatenarySpan(catenaryLinks, a, b, 0.42 + bestDist * 0.045, kind);
    }
  }

  // D2. String light / power spans between nearby street poles along district curbs.
  const usedPole = new Uint8Array(placedPoles.length);
  for (let i = 0; i < placedPoles.length && catenaryLinks.length < CATENARY_CAP; i++) {
    if (usedPole[i]) continue;
    const a = placedPoles[i];
    let bestJ = -1;
    let bestDist = Infinity;
    for (let j = i + 1; j < placedPoles.length; j++) {
      if (usedPole[j]) continue;
      const b = placedPoles[j];
      const dist = Math.hypot(b.tx - a.tx, b.tz - a.tz);
      if (dist < 4.0 || dist > 11.5) continue;
      const midTx = Math.round((a.tx + b.tx) * 0.5);
      const midTz = Math.round((a.tz + b.tz) * 0.5);
      const midIdx = midTz * MAP_SIZE + midTx;
      if (walkGrid[midIdx] !== 1) continue;
      if (dist < bestDist) {
        bestDist = dist;
        bestJ = j;
      }
    }
    if (bestJ >= 0) {
      usedPole[i] = 1;
      usedPole[bestJ] = 1;
      const b = placedPoles[bestJ];
      const kind = profileId === 'glassbone' ? 'neon' : 'power';
      pushCatenarySpan(catenaryLinks, a, b, 0.35 + bestDist * 0.04, kind);
    }
  }
}

function pushCatenarySpan(
  catenaryLinks: CatenaryLink[],
  a: { readonly tx: number; readonly tz: number; readonly y: number },
  b: { readonly tx: number; readonly tz: number; readonly y: number },
  sag: number,
  kind: CatenaryLink['kind']
): void {
  catenaryLinks.push({
    x0: (a.tx + 0.5) * TILE_SIZE,
    y0: a.y,
    z0: (a.tz + 0.5) * TILE_SIZE,
    x1: (b.tx + 0.5) * TILE_SIZE,
    y1: b.y,
    z1: (b.tz + 0.5) * TILE_SIZE,
    sag,
    kind,
  });
}
