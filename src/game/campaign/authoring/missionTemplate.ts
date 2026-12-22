/**
 * Plug-and-play isolated mission authoring kit, faction fixtures, tiny authored street spec,
 * passing seeded field rehearsal trace, and failing missing-handoff example (#350).
 *
 * Pure deterministic module: zero DOM, storage, fs, net, engine/render, ui, factionLore, or i18n imports.
 */

import {
  DEFAULT_CHECKPOINT_PRESERVED_FIELDS,
  SURVEY_GRID_COORDS,
  type CampaignCommandId,
  type CampaignMissionId,
  type CampaignMissionIndex,
  type SurveyGridCoord,
} from '../types.js';
import type {
  CampaignCellSpec,
  CampaignCellSurface,
  CampaignMapSpec,
  CampaignMovementClass,
} from '../../map/campaign/types.js';
import type { EncounterScenarioDef, EncounterWaypoint } from '../encounters/types.js';
import {
  MISSION_AUTHORING_SCHEMA_VERSION,
  type FactionAuthoringFixture,
  type IsolatedMissionAuthoringPackage,
  type IsolatedMissionTrace,
  type LocalArtOverrides,
} from './types.js';

const ALL_CLASSES: readonly CampaignMovementClass[] = ['infantry', 'wheeled', 'tracked', 'hover', 'amphibious', 'air'];
const FOOT_CLASSES: readonly CampaignMovementClass[] = ['infantry', 'hover', 'air'];

/**
 * Pure deterministic faction fixtures aligned with `#326` `FACTION_SILHOUETTE_KITS` and `PALETTE.factions`.
 * Swapping `commandId` via `swapAuthoringFixture` rebinds detachment archetypes, themes, skins, and art hooks
 * without modifying engine code.
 */
export const FACTION_AUTHORING_FIXTURES: Readonly<Record<CampaignCommandId, FactionAuthoringFixture>> = Object.freeze({
  ironbloom: {
    commandId: 'ironbloom',
    displayName: 'Ironbloom Syndicate',
    defaultTheme: 'triad_foundry',
    palettePrimaryHex: '#e25236',
    paletteAccentHex: '#e4dcc8',
    defaultDistrictSkinIds: ['worksBellowsHall', 'alleyWashCourt', 'alleySoupKitchen'],
    courierUnit: { unitType: 'droid', callsign: 'K-9 Striker #1', movementClass: 'infantry', hp: 120, speed: 4.4 },
    escortUnit: { unitType: 'droid', callsign: 'K-9 Striker #2', movementClass: 'infantry', hp: 120, speed: 4.4 },
    scoutUnit: { unitType: 'scout', callsign: 'Cybertruck Search Rig', movementClass: 'wheeled', hp: 180, speed: 6.2 },
    unitSilhouetteHookIds: {
      courier: 'ironbloom/droid',
      escort: 'ironbloom/droid',
      scout: 'ironbloom/scout',
      feature: 'ironbloom_slag_anchor',
    },
    signatureBuildingIds: ['yard', 'power', 'refinery', 'extractor', 'factory', 'wall', 'wallgate', 'wonder'],
  },
  glassbone: {
    commandId: 'glassbone',
    displayName: 'Glassbone Collective',
    defaultTheme: 'blackout_megaplex',
    palettePrimaryHex: '#2b9bf0',
    paletteAccentHex: '#2b3646',
    defaultDistrictSkinIds: ['alleyRecordStall', 'alleyDyeHouse', 'worksWaxPress'],
    courierUnit: { unitType: 'scout', callsign: 'Yellow Delta-Bike', movementClass: 'wheeled', hp: 110, speed: 7.0 },
    escortUnit: { unitType: 'droid', callsign: 'Prism Alley Runner', movementClass: 'infantry', hp: 105, speed: 4.8 },
    scoutUnit: { unitType: 'scout', callsign: 'Blue Spare Delta-Bike', movementClass: 'wheeled', hp: 110, speed: 7.0 },
    unitSilhouetteHookIds: {
      courier: 'glassbone/scout',
      escort: 'glassbone/droid',
      scout: 'glassbone/scout',
      feature: 'glassbone_mirror_prism',
    },
    signatureBuildingIds: ['yard', 'power', 'refinery', 'droidbay', 'factory', 'radar', 'tech', 'wonder'],
  },
  chitin: {
    commandId: 'chitin',
    displayName: 'Chitin Covenant',
    defaultTheme: 'acid_marsh',
    palettePrimaryHex: '#c842ff',
    paletteAccentHex: '#2d1b3d',
    defaultDistrictSkinIds: ['worksCatchExchange', 'worksTideCrane'],
    courierUnit: { unitType: 'droid', callsign: 'Mantis Stalker #1', movementClass: 'infantry', hp: 115, speed: 5.0 },
    escortUnit: { unitType: 'droid', callsign: 'Mantis Stalker #2', movementClass: 'infantry', hp: 115, speed: 5.0 },
    scoutUnit: { unitType: 'scout', callsign: 'Brood Runner', movementClass: 'wheeled', hp: 145, speed: 6.6 },
    unitSilhouetteHookIds: {
      courier: 'chitin/droid',
      escort: 'chitin/droid',
      scout: 'chitin/scout',
      feature: 'chitin_morph_cocoon',
    },
    signatureBuildingIds: ['yard', 'power', 'refinery', 'droidbay', 'factory', 'hive', 'sleeper', 'wonder'],
  },
  aurelia: {
    commandId: 'aurelia',
    displayName: 'Aurelia Directorate',
    defaultTheme: 'solarpunk',
    palettePrimaryHex: '#dce8f5',
    paletteAccentHex: '#1a2d4a',
    defaultDistrictSkinIds: ['worksSkyHarbor', 'worksWingHangar', 'worksJumpPad'],
    courierUnit: { unitType: 'skimmer', callsign: 'Valkyrie Skimmer #1', movementClass: 'hover', hp: 130, speed: 7.2 },
    escortUnit: { unitType: 'droid', callsign: 'Shore Survey Escort', movementClass: 'infantry', hp: 105, speed: 4.6 },
    scoutUnit: { unitType: 'skimmer', callsign: 'Valkyrie Skimmer #2', movementClass: 'hover', hp: 130, speed: 7.2 },
    unitSilhouetteHookIds: {
      courier: 'aurelia/skimmer',
      escort: 'aurelia/droid',
      scout: 'aurelia/skimmer',
      feature: 'aurelia_aegis_pod',
    },
    signatureBuildingIds: ['yard', 'power', 'refinery', 'factory', 'helipad', 'aegis_dome', 'launchpad', 'wonder'],
  },
  rustborn: {
    commandId: 'rustborn',
    displayName: 'Rustborn Nomads',
    defaultTheme: 'rustbasin',
    palettePrimaryHex: '#d96326',
    paletteAccentHex: '#3a241b',
    defaultDistrictSkinIds: ['alleyRepairYard', 'worksTireStop', 'worksPaddockClub'],
    courierUnit: { unitType: 'scout', callsign: 'Dune-Ripper #1', movementClass: 'wheeled', hp: 135, speed: 6.5 },
    escortUnit: { unitType: 'droid', callsign: 'Wrench Crew Escort', movementClass: 'infantry', hp: 115, speed: 4.5 },
    scoutUnit: { unitType: 'scout', callsign: 'Dune-Ripper #2', movementClass: 'wheeled', hp: 135, speed: 6.5 },
    unitSilhouetteHookIds: {
      courier: 'rustborn/scout',
      escort: 'rustborn/droid',
      scout: 'rustborn/scout',
      feature: 'rustborn_scrap_crate',
    },
    signatureBuildingIds: ['yard', 'power', 'refinery', 'extractor', 'factory', 'repairbay', 'turret', 'wonder'],
  },
});

interface CellPatch {
  readonly surface?: CampaignCellSurface;
  readonly elevation?: number;
  readonly buildable?: boolean;
  readonly infantryOnly?: boolean;
  readonly landmarkKind?: CampaignCellSpec['landmarkKind'];
  readonly tags?: readonly string[];
  readonly props?: CampaignCellSpec['props'];
}

function buildSurveySheetCells(
  names: Readonly<Record<SurveyGridCoord, string>>,
  patches: Readonly<Partial<Record<SurveyGridCoord, CellPatch>>>
): Readonly<Record<SurveyGridCoord, CampaignCellSpec>> {
  const rec: Record<string, CampaignCellSpec> = {};
  for (const coord of SURVEY_GRID_COORDS) {
    const p = patches[coord];
    rec[coord] = {
      coord,
      name: names[coord],
      surface: p?.surface ?? 'courtyard',
      elevation: p?.elevation ?? 0.24,
      buildable: p?.buildable ?? false,
      ...(p?.infantryOnly ? { infantryOnly: true } : {}),
      ...(p?.landmarkKind ? { landmarkKind: p.landmarkKind } : {}),
      ...(p?.tags ? { tags: p.tags } : {}),
      ...(p?.props ? { props: p.props } : {}),
    };
  }
  return rec as Readonly<Record<SurveyGridCoord, CampaignCellSpec>>;
}

function buildDefaultStreetCells(
  names: Readonly<Record<SurveyGridCoord, string>>,
  hazardB3: CellPatch,
  extra: Readonly<Partial<Record<SurveyGridCoord, CellPatch>>> = {}
): Readonly<Record<SurveyGridCoord, CampaignCellSpec>> {
  const basePatches: Partial<Record<SurveyGridCoord, CellPatch>> = {
    B1: { surface: 'street' },
    C1: { surface: 'courtyard', landmarkKind: 'scene', tags: ['exit', 'apron'] },
    D1: { surface: 'courtyard', tags: ['shutter'] },
    B2: { surface: 'street' },
    C2: { surface: 'street', tags: ['discovery'] },
    D2: { surface: 'street', tags: ['encounter'] },
    E2: { surface: 'courtyard', infantryOnly: true, tags: ['walkway'] },
    A3: { surface: 'street' },
    B3: hazardB3,
    C3: { surface: 'street', tags: ['avenue'] },
    D3: { surface: 'street' },
    E3: { surface: 'courtyard', infantryOnly: true, tags: ['walkway'] },
    B4: { surface: 'courtyard', tags: ['pickup'] },
    C4: { surface: 'street', tags: ['avenue'] },
    D4: { surface: 'courtyard', tags: ['side_job'] },
    E4: { surface: 'courtyard', tags: ['side_job'] },
    A5: { surface: 'dirt', buildable: true, tags: ['income'] },
    B5: { surface: 'courtyard', buildable: true },
    C5: { surface: 'courtyard', buildable: true, landmarkKind: 'base', tags: ['spawn', 'apron'] },
    D5: { surface: 'courtyard', buildable: true, tags: ['departure_bay'] },
    E5: { surface: 'dirt', buildable: true, tags: ['income'] },
  };
  for (const [coord, patch] of Object.entries(extra)) {
    const key = coord as SurveyGridCoord;
    basePatches[key] = { ...basePatches[key], ...patch };
  }
  return buildSurveySheetCells(names, basePatches);
}

function buildB3HazardBoundaries(kind: 'seep' | 'deep_water'): CampaignMapSpec['closedBoundaries'] {
  return [
    { from: 'B3', to: 'A3', kind, thicknessTiles: 1 },
    { from: 'B3', to: 'B2', kind, thicknessTiles: 1 },
    { from: 'B3', to: 'B4', kind, thicknessTiles: 1 },
  ];
}

const LANTERN_ROW_NAMES: Readonly<Record<SurveyGridCoord, string>> = {
  A1: 'North Warehouse Wall',
  B1: 'Substation Forecourt',
  C1: 'North Receiver Gate',
  D1: 'Shutter Office',
  E1: 'Alley Drain Yard',
  A2: 'Old Signal Box',
  B2: 'Lantern Crosswalk',
  C2: 'Middle Gate Valve Booth',
  D2: 'Shutter Alley Entrance',
  E2: 'Side-Street Bypass',
  A3: 'West Curb Walk',
  B3: 'Cracked Steam Trench',
  C3: 'Lantern Row Midpoint',
  D3: 'Shutter Forecourt',
  E3: 'Salt Steps Footway',
  A4: 'South Rail Fence',
  B4: 'Parcel Locker Bay',
  C4: 'Lantern Row South',
  D4: 'Side-Street Notice Board',
  E4: 'Tailor Loading Bay',
  A5: 'Starter Vitrix Vein',
  B5: 'South Staging Shoulder',
  C5: 'South Entry Apron',
  D5: 'Painted Departure Bay',
  E5: 'Starter Scrap Heap',
};

/**
 * Tiny standalone 40x35 authored street (`Lantern Row`) inside the 192x192 world.
 * Includes all 25 named A1..E5 cells, 3-tile central vehicle avenue with 4x4+ turning aprons,
 * 2-abreast public pedestrian walkway on E4->E3->E2, an unstandable hot seep trench at B3,
 * reachable starter deposits at A5/E5, and continuous receding-city outer horizon.
 */
export const TINY_AUTHORED_STREET_SPEC: CampaignMapSpec = {
  id: 'authoring_tiny_lantern_row',
  title: 'Lantern Row (Isolated Street)',
  districtTitle: 'Three blocks of wet brick',
  location: 'Vesper Foundry Annex',
  seed: 35001,
  theme: 'triad_foundry',
  footprint: { widthTiles: 40, heightTiles: 35 },
  outerWorld: {
    defaultStyle: 'receding_city',
    north: 'receding_city',
    south: 'offstage_road',
    east: 'receding_city',
    west: 'receding_city',
    cityElevation: 0.24,
    offstageDestinations: [
      { id: 'south_approach_road', name: 'South Approach Road', edge: 'south', anchorCoord: 'C5', widthTiles: 3 },
      { id: 'north_junction_exit', name: 'North Junction Exit', edge: 'north', anchorCoord: 'C1', widthTiles: 3 },
    ],
  },
  cells: buildDefaultStreetCells(
    LANTERN_ROW_NAMES,
    { surface: 'seep', elevation: -0.68, tags: ['hazard', 'trench'] },
    {
      C2: { props: [{ type: 'streetLamp', u: 0.2, v: 0.2, yaw: 0 }] },
      B4: { props: [{ type: 'cyberCrateCluster', u: 0.2, v: 0.2, yaw: 0 }] },
      D4: { props: [{ type: 'marketStall', u: 0.8, v: 0.2, yaw: 0 }] },
    }
  ),
  closedBoundaries: buildB3HazardBoundaries('seep'),
  roads: [
    {
      id: 'lantern-row-avenue',
      name: 'Lantern Row Avenue',
      cls: 'arterial',
      cells: ['C5', 'C4', 'C3', 'C2', 'C1'],
      widthTiles: 3,
      vehicleLane: true,
      convoyApronCells: ['C5', 'C1'],
      minConvoyApronTiles: 4,
    },
    {
      id: 'locker-bay-spur',
      name: 'Parcel Locker Spur',
      cls: 'track',
      cells: ['C4', 'B4'],
      widthTiles: 3,
      vehicleLane: false,
    },
  ],
  crossings: [
    {
      id: 'salt-steps-south',
      name: 'Salt Steps South',
      kind: 'alley',
      from: 'E4',
      to: 'E3',
      widthTiles: 2,
      publicWalkway: true,
      allowedClasses: FOOT_CLASSES,
    },
    {
      id: 'salt-steps-north',
      name: 'Salt Steps North',
      kind: 'alley',
      from: 'E3',
      to: 'E2',
      widthTiles: 2,
      publicWalkway: true,
      allowedClasses: FOOT_CLASSES,
    },
  ],
  starterIncome: [
    {
      id: 'lantern-row-vitrix',
      kind: 'vitrix',
      coord: 'A5',
      offset: { du: -0.15, dv: 0.15 },
      amount: 1800,
      targetTiles: 6,
      isStarter: true,
    },
    {
      id: 'lantern-row-scrap',
      kind: 'scrap',
      coord: 'E5',
      offset: { du: 0.15, dv: 0.15 },
      amount: 1100,
      targetTiles: 6,
      isStarter: true,
    },
  ],
  factionSpawns: [
    {
      id: 'isolated-player-spawn',
      team: 0,
      faction: 'ironbloom',
      role: 'player',
      coord: 'C5',
      facingYaw: Math.PI,
      movementClasses: ALL_CLASSES,
    },
  ],
  accessTargets: [
    {
      id: 'sealed-dispatch-case',
      name: 'Parcel Locker Bay Pickup',
      kind: 'pickup',
      coord: 'B4',
      mandatory: true,
      requiredMovementClasses: ALL_CLASSES,
    },
    {
      id: 'obj:discover-valve-booth',
      name: 'Middle Gate Valve Booth',
      kind: 'objective',
      coord: 'C2',
      mandatory: true,
      requiredMovementClasses: ALL_CLASSES,
    },
    {
      id: 'obj:deliver-dispatch-case',
      name: 'North Receiver Gate',
      kind: 'exit',
      coord: 'C1',
      mandatory: true,
      requiredMovementClasses: ALL_CLASSES,
    },
    {
      id: 'side:lantern-row:tailor-parcel',
      name: 'Side-Street Notice Board',
      kind: 'side_job',
      coord: 'D4',
      mandatory: false,
      requiredMovementClasses: ['infantry', 'wheeled', 'hover', 'air'],
    },
  ],
  minWalkwayWidthTiles: 2,
};

const CANAL_LOCK_NAMES: Readonly<Record<SurveyGridCoord, string>> = {
  A1: 'North Bollard Quay',
  B1: 'Toll Shed Apron',
  C1: 'Lockmaster Gatehouse',
  D1: 'Pump Shutter House',
  E1: 'East Towpath Gate',
  A2: 'Winch Terrace',
  B2: 'West Causeway',
  C2: 'Canal Valve Inspection Box',
  D2: 'Pump Alley Mouth',
  E2: 'Upper Towpath',
  A3: 'Mooring Steps',
  B3: 'Flooded Sluice Basin',
  C3: 'Middle Stone Span',
  D3: 'Quay Side Lane',
  E3: 'Brick Towpath Steps',
  A4: 'Timber Jetty',
  B4: 'Customs Locker Shed',
  C4: 'South Causeway',
  D4: 'Harbor Notice Kiosk',
  E4: 'Rope-Maker Bay',
  A5: 'Quay Vitrix Barge',
  B5: 'West Loading Yard',
  C5: 'Canal Entry Apron',
  D5: 'Return Tug Slip',
  E5: 'Quay Scrap Pile',
};

/**
 * Second independent survey sheet (45x35, waterfront canal layout) proving a mission contributor
 * can drop in a completely different sheet without modifying core campaign files or traces.
 */
export const ALTERNATE_CANAL_SHEET_SPEC: CampaignMapSpec = {
  ...TINY_AUTHORED_STREET_SPEC,
  id: 'authoring_alt_canal_lock',
  title: 'Canal Lock Row (Swapped Sheet)',
  districtTitle: 'Two sluices and a stone causeway',
  location: 'Sunken Canal Basin',
  seed: 35009,
  theme: 'sunken_harbor',
  footprint: { widthTiles: 45, heightTiles: 35 },
  outerWorld: {
    defaultStyle: 'water',
    north: 'receding_city',
    south: 'offstage_road',
    east: 'water',
    west: 'water',
    waterElevation: -0.84,
    cityElevation: 0.24,
    offstageDestinations: [
      { id: 'canal_south_road', name: 'Canal Approach Road', edge: 'south', anchorCoord: 'C5', widthTiles: 3 },
    ],
  },
  cells: buildDefaultStreetCells(CANAL_LOCK_NAMES, {
    surface: 'deep_water',
    elevation: -0.84,
    tags: ['hazard', 'water'],
  }),
  closedBoundaries: buildB3HazardBoundaries('deep_water'),
};

function makePlaceholderWaypoint(
  id: string,
  coord: SurveyGridCoord,
  label: string,
  dwellMs?: number
): EncounterWaypoint {
  const colIdx = 'ABCDE'.indexOf(coord[0]);
  const rowIdx = '12345'.indexOf(coord[1]);
  return {
    id,
    coord,
    label,
    x: 160 + colIdx * 16,
    z: 164 + rowIdx * 14,
    ...(dwellMs !== undefined ? { dwellMs } : {}),
  };
}

export function buildIsolatedMissionEncounters(
  commandId: CampaignCommandId,
  chapterNumber: CampaignMissionIndex
): EncounterScenarioDef {
  const missionId = `${commandId}-0${chapterNumber}` as CampaignMissionId;
  const shutterWaypoints = [
    makePlaceholderWaypoint('wp:d1', 'D1', 'Shutter Office'),
    makePlaceholderWaypoint('wp:d2', 'D2', 'Shutter Alley Entrance', 400),
    makePlaceholderWaypoint('wp:c2', 'C2', 'Middle Gate Valve Booth', 600),
  ] as const;
  const eastBypassWaypoints = [
    makePlaceholderWaypoint('wp:e1', 'E1', 'Alley Drain Yard'),
    makePlaceholderWaypoint('wp:e2', 'E2', 'Side-Street Bypass', 400),
  ] as const;

  return {
    id: `enc:isolated-lantern-row:${commandId}:ch${chapterNumber}`,
    missionId,
    commandId,
    title: 'Lantern Row conditional shutter encounters',
    defaultSeed: 35001,
    entrances: [
      {
        id: 'ent:shutter-office',
        label: 'Shutter Office',
        kind: 'building_shutter',
        coord: 'D1',
        streetId: 'st:shutter-lane',
        x: shutterWaypoints[0].x,
        z: shutterWaypoints[0].z,
        witnessRadius: 12,
        clearRadius: 4,
        hasShutterOrSign: true,
        initialState: 'shutter_closed',
        defaultSignText: 'CLOSED · NIGHT SHIFT',
      },
      {
        id: 'ent:north-alley-post',
        label: 'Shutter Alley Entrance',
        kind: 'shopfront',
        coord: 'D2',
        streetId: 'st:shutter-lane',
        x: shutterWaypoints[1].x,
        z: shutterWaypoints[1].z,
        witnessRadius: 12,
        clearRadius: 4,
        hasShutterOrSign: true,
        initialState: 'shutter_closed',
        defaultSignText: 'LOADING BAY · SHUT',
      },
      {
        id: 'ent:east-drain-arch',
        label: 'Alley Drain Yard',
        kind: 'map_entrance',
        coord: 'E1',
        streetId: 'st:east-bypass',
        x: eastBypassWaypoints[0].x,
        z: eastBypassWaypoints[0].z,
        witnessRadius: 10,
        clearRadius: 4,
      },
    ],
    streets: [
      {
        id: 'st:shutter-lane',
        label: 'Shutter Office lane',
        coords: ['D1', 'D2', 'C2'],
        waypoints: shutterWaypoints,
      },
      {
        id: 'st:east-bypass',
        label: 'East Drain bypass',
        coords: ['E1', 'E2'],
        waypoints: eastBypassWaypoints,
        isAlternateRoute: true,
        alternateForStreetId: 'st:shutter-lane',
        surveyChanceMs: 2000,
      },
    ],
    groups: [
      {
        id: 'grp:shutter-ambush',
        label: 'Shutter Office response pair',
        archetype: 'conditional_reinforcement',
        affiliation: 'hostile',
        unitTypes: ['droid', 'droid'],
        originEntranceId: 'ent:shutter-office',
        destinationCoord: 'C2',
        streetId: 'st:shutter-lane',
        routeWaypoints: shutterWaypoints,
        loopMode: 'one_way',
        speedUnitsPerSec: 10,
        perception: {
          visionRange: 14,
          visionHalfAngleRad: Math.PI / 3,
          leashRadius: 16,
          maxPursuitDistance: 16,
          searchTimeoutMs: 2200,
        },
        surpriseTrigger: {
          kind: 'witnessed_evidence',
          evidenceId: 'ev:shutter-chain-grease',
          coord: 'C2',
          x: shutterWaypoints[2].x,
          z: shutterWaypoints[2].z,
          witnessRadius: 8,
          description: 'Fresh grease on the shutter chain at Middle Gate Valve Booth.',
        },
        telegraph: {
          kind: 'shutter_latch_moving',
          entranceId: 'ent:shutter-office',
          leadTimeMs: 400,
          visualCue: 'Steel shutter latch lifts and warm shop light spills onto D1.',
          soundDescription: 'Heavy chain rattle behind the Shutter Office awning.',
        },
        clearedEntranceBranch: {
          outcome: 'surrender',
          summary: 'With Shutter Office already secured, the waiting crew hands over their badges.',
        },
      },
      {
        id: 'grp:alley-flank-patrol',
        label: 'Alley entrance flankers',
        archetype: 'conditional_reinforcement',
        affiliation: 'hostile',
        unitTypes: ['scout'],
        originEntranceId: 'ent:north-alley-post',
        destinationCoord: 'C2',
        streetId: 'st:shutter-lane',
        routeWaypoints: [shutterWaypoints[1], shutterWaypoints[2]],
        loopMode: 'one_way',
        speedUnitsPerSec: 11,
        perception: {
          visionRange: 14,
          visionHalfAngleRad: Math.PI / 3,
          leashRadius: 16,
          maxPursuitDistance: 16,
          searchTimeoutMs: 2200,
        },
        surpriseTrigger: {
          kind: 'authored_public_event',
          publicEventId: 'public:north-gate-bell',
          headline: 'North Receiver Gate shift bell rings once.',
          soundDescription: 'Single flat brass bell from the north receiver apron.',
        },
        telegraph: {
          kind: 'shop_sign_flip',
          entranceId: 'ent:north-alley-post',
          leadTimeMs: 400,
          signTextBefore: 'LOADING BAY · SHUT',
          signTextAfter: 'BAY OPEN',
          visualCue: 'Loading bay sign flips outward along D2.',
          soundDescription: 'Tin sign bangs against the brick jamb.',
        },
        clearedEntranceBranch: {
          outcome: 'quiet_stretch',
          summary: 'Alley entrance D2 was already cleared; the lane stays quiet when the shift bell rings.',
        },
      },
    ],
    trialIds: ['trial:lantern-row-discovery'],
    testimonyIds: ['testimony:valve-booth-ledger', 'testimony:shutter-office-tags'],
    storyChoices: [
      {
        id: 'choice:lantern-row-tailor',
        label: 'Tailor parcel disposition',
        options: ['return_to_bay_unclaimed', 'deliver_optional_favor'],
      },
    ],
    retainsAllTestimonyAndChoices: true,
  };
}

export function buildDefaultLocalArtOverrides(commandId: CampaignCommandId): LocalArtOverrides {
  const fx = FACTION_AUTHORING_FIXTURES[commandId];
  return {
    themeOverride: fx.defaultTheme,
    districtSkinIds: [...fx.defaultDistrictSkinIds],
    landmarkPropOverrides: {
      C1: [{ type: 'crosswalkSignalArch', u: 0.5, v: 0.25, yaw: 0 }],
      D4: [{ type: 'marketStall', u: 0.8, v: 0.2, yaw: Math.PI * 0.5 }],
    },
    unitSilhouetteHookIds: { ...fx.unitSilhouetteHookIds },
    customCommissionRefs: [],
    paletteAccentHex: fx.paletteAccentHex,
    audioCueOverrides: {
      musicTrack: 'quiet-foundry',
      ambienceCue: 'amb_rain_metal',
    },
  };
}

export function createIsolatedMissionPackage(
  overrides: Partial<IsolatedMissionAuthoringPackage> = {}
): IsolatedMissionAuthoringPackage {
  const commandId: CampaignCommandId = overrides.commandId ?? 'ironbloom';
  const chapterNumber: CampaignMissionIndex = overrides.chapterNumber ?? 1;
  const fx = FACTION_AUTHORING_FIXTURES[commandId];

  return {
    schemaVersion: MISSION_AUTHORING_SCHEMA_VERSION,
    id: overrides.id ?? 'isolated-lantern-row',
    title: overrides.title ?? 'Lantern Row — Isolated Field Rehearsal',
    summary:
      overrides.summary ??
      'Standalone tiny-street chapter authored with zero prior campaign history, clean entry/exit handoffs, witness discovery, reversible side job, conditional shutter encounters, and courier drop/recovery.',
    commandId,
    chapterNumber,
    difficulty: overrides.difficulty ?? 'standard',
    detachmentOnly: overrides.detachmentOnly ?? chapterNumber === 1,
    historyFlags: overrides.historyFlags ?? {},
    priorMissions: overrides.priorMissions ?? [],
    entryContract:
      overrides.entryContract !== undefined
        ? overrides.entryContract
        : {
            id: 'entry:lantern-row:south-apron',
            label: 'South Entry Apron Staging',
            requiredPriorMissions: [],
            requiredHistoryFlags: {},
            spawnCoord: 'C5',
            entryBriefingNote: 'Arrive at Lantern Row South Entry Apron with zero prior campaign state.',
            inheritsCarryoverState: false,
          },
    exitContract:
      overrides.exitContract !== undefined
        ? overrides.exitContract
        : {
            id: 'exit:lantern-row:north-gate',
            label: 'North Receiver Gate Handover',
            exitCoord: 'C1',
            victoryObjectiveIds: ['obj:discover-valve-booth', 'obj:deliver-dispatch-case'],
            exportedFlags: { lantern_row_case_delivered: true },
            nextMissionRef: null,
            allowsSkipOptionalRewards: true,
          },
    mapSpec: overrides.mapSpec ?? TINY_AUTHORED_STREET_SPEC,
    localArtOverrides: overrides.localArtOverrides ?? buildDefaultLocalArtOverrides(commandId),
    detachment: overrides.detachment ?? [
      {
        id: 101,
        role: 'courier',
        unitType: fx.courierUnit.unitType,
        callsign: fx.courierUnit.callsign,
        movementClass: fx.courierUnit.movementClass,
        startCoord: 'C5',
        hp: fx.courierUnit.hp,
        speed: fx.courierUnit.speed,
        visionRadiusTiles: 8,
        borrowed: chapterNumber === 1,
      },
      {
        id: 102,
        role: 'escort',
        unitType: fx.escortUnit.unitType,
        callsign: fx.escortUnit.callsign,
        movementClass: fx.escortUnit.movementClass,
        startCoord: 'C5',
        hp: fx.escortUnit.hp,
        speed: fx.escortUnit.speed,
        visionRadiusTiles: 8,
        borrowed: chapterNumber === 1,
      },
      {
        id: 103,
        role: 'scout',
        unitType: fx.scoutUnit.unitType,
        callsign: fx.scoutUnit.callsign,
        movementClass: fx.scoutUnit.movementClass,
        startCoord: 'C5',
        hp: fx.scoutUnit.hp,
        speed: fx.scoutUnit.speed,
        visionRadiusTiles: 9,
        borrowed: chapterNumber < 3,
      },
    ],
    courierCargo: overrides.courierCargo ?? {
      id: 'sealed-dispatch-case',
      label: 'Sealed Dispatch Case',
      cargoKind: 'parcel',
      pickupCoord: 'B4',
      deliveryCoord: 'C1',
      requiresFullRoad: true,
      returnRouteCoord: 'C5',
    },
    discoveries: overrides.discoveries ?? [
      {
        id: 'disc:valve-booth-ledger',
        coord: 'C2',
        title: 'Middle Gate Valve Ledger',
        summary: 'Fresh grease on the shutter chain warns that Shutter Office D1 is occupied.',
        evidenceId: 'ev:shutter-chain-grease',
        requiresFriendlyWitness: true,
        dialogueKey: 'valve_booth_note',
        defaultLineVersion: 'first_sight',
      },
    ],
    sideJob: overrides.sideJob ?? {
      spec: {
        id: 'side:lantern-row:tailor-parcel',
        title: 'Dry wool parcel for the upper steps',
        acceptCoord: 'D4',
        returnCoord: 'D5',
        physicalRule: 'Keep the wool bundle out of the B3 steam trench; return to D5 or move away to abandon cleanly.',
        canAbandonAnytime: true,
        waitsForDeliberateAction: true,
        rewardId: 'reward:lantern-row:optional-tailor-favor',
        rewardSummary: 'Optional spare credits and Alloy favor',
        rewardPolicy: 'once_per_campaign',
        optional: true,
      },
      callerName: 'Tailor Kess',
      departureBayCoord: 'D5',
      deliveryCoord: 'E2',
      parcelId: 'wool-bundle-optional',
      parcelLabel: 'Dry Wool Bundle',
      rewardCredits: 350,
      rewardAlloy: 60,
    },
    encounters: overrides.encounters ?? buildIsolatedMissionEncounters(commandId, chapterNumber),
    objectives: overrides.objectives ?? [
      {
        id: 'obj:discover-valve-booth',
        title: 'Inspect Middle Gate Valve Booth',
        priority: 'primary',
        kind: 'reach',
        targetCoords: ['C2'],
        requiresFriendlyWitness: true,
      },
      {
        id: 'obj:deliver-dispatch-case',
        title: 'Deliver Sealed Dispatch Case to North Receiver Gate',
        priority: 'primary',
        kind: 'deliver',
        targetCoords: ['C1'],
        prerequisites: ['obj:discover-valve-booth'],
        irreversible: true,
      },
    ],
    checkpoints: overrides.checkpoints ?? [
      {
        id: 'cp:before-north-gate-delivery',
        label: 'Before North Receiver Gate handover',
        beforeIrreversibleEventId: 'evt:north-gate-handover',
        triggerObjectiveId: 'obj:discover-valve-booth',
        preservedFields: DEFAULT_CHECKPOINT_PRESERVED_FIELDS,
        preventDuplicateFavorPayout: true,
      },
    ],
  };
}

/** Canonical default standalone mission package (Ironbloom Ch 1, 40x35 tiny street, zero history). */
export const TINY_ISOLATED_MISSION_PACKAGE: IsolatedMissionAuthoringPackage = createIsolatedMissionPackage();

/**
 * Published passing deterministic seeded field rehearsal trace (#350):
 *  1. Rejects future chapter plans via BOTH HUD hotkeys and net commands (`place_building`, `train_unit`, `research`)
 *  2. Courier 101 loads mandatory dispatch case at B4
 *  3. Escort 102 accepts optional side job at D4 and cleanly abandons it at D5 without claiming reward
 *  4. Courier 101 witnesses discovery at C2 -> triggers Shutter Office conditional encounter (telegraph + emerge)
 *  5. Escort 102 clears D2 alley entrance -> north gate shift bell reverses flank patrol into quiet_stretch
 *  6. Courier 101 reaches C3 then falls on unstandable seep trench B3 -> cargo drops safely on C3
 *  7. Escort 102 recovers dropped cargo at C3 and completes delivery at C1 -> victory with optionalRewardsClaimed = 0
 */
export const PASSING_ISOLATED_MISSION_TRACE: IsolatedMissionTrace = {
  id: 'trace:isolated-lantern-row:passing',
  description:
    'Deterministic passing field rehearsal proving discovery, side-job abandonment, conditional encounter trigger/reversal, lost carrier safe drop & recovery, zero optional reward finish, and #333 hotkey+command rejection of future chapter plans.',
  seed: 35001,
  difficulty: 'standard',
  totalTicks: 70,
  steps: [
    // Future chapter plan rejection checks (HUD hotkeys + net commands)
    { simTick: 2, kind: 'roster.hotkey_attempt', payload: { hotkey: 'techTree', targetPlanId: 'tech' } },
    { simTick: 2, kind: 'roster.hotkey_attempt', payload: { hotkey: 'build:factory', targetPlanId: 'factory' } },
    { simTick: 2, kind: 'roster.hotkey_attempt', payload: { hotkey: 'train:tank', targetPlanId: 'tank' } },
    {
      simTick: 2,
      kind: 'roster.hotkey_attempt',
      payload: { hotkey: 'power:emp_shockwave', targetPlanId: 'emp_shockwave' },
    },
    { simTick: 3, kind: 'roster.command_attempt', payload: { command: 'place_building', targetPlanId: 'factory' } },
    { simTick: 3, kind: 'roster.command_attempt', payload: { command: 'train_unit', targetPlanId: 'tank' } },
    { simTick: 3, kind: 'roster.command_attempt', payload: { command: 'research', targetPlanId: 'upg_armor_hp' } },
    // Courier 101 collects mandatory cargo at B4
    { simTick: 6, kind: 'unit.move', payload: { unitId: 101, coord: 'B4' } },
    { simTick: 7, kind: 'cargo.pickup', payload: { objectId: 'sealed-dispatch-case', unitId: 101 } },
    // Escort 102 accepts optional side job at D4, then cleanly returns/abandons at D5 without claiming reward
    { simTick: 10, kind: 'unit.move', payload: { unitId: 102, coord: 'D4' } },
    { simTick: 11, kind: 'side_job.accept', payload: { sideJobId: 'side:lantern-row:tailor-parcel', unitId: 102 } },
    { simTick: 14, kind: 'unit.move', payload: { unitId: 102, coord: 'D5' } },
    {
      simTick: 15,
      kind: 'side_job.abandon',
      payload: { sideJobId: 'side:lantern-row:tailor-parcel', unitId: 102, reason: 'returned_to_bay' },
    },
    // Courier 101 witnesses discovery at C2 -> logs discovery & triggers Shutter Office telegraph/emerge
    {
      simTick: 20,
      kind: 'unit.move',
      payload: { unitId: 101, coord: 'C2', witnessDiscoveryId: 'disc:valve-booth-ledger' },
    },
    { simTick: 21, kind: 'checkpoint.save', payload: { checkpointId: 'cp:before-north-gate-delivery' } },
    // Escort 102 clears D2 alley entrance before north gate bell -> reverses alley flank patrol cleanly
    { simTick: 24, kind: 'unit.move', payload: { unitId: 102, coord: 'D2' } },
    { simTick: 25, kind: 'encounter.clear_entrance', payload: { entranceId: 'ent:north-alley-post', unitId: 102 } },
    { simTick: 27, kind: 'encounter.public_event', payload: { publicEventId: 'public:north-gate-bell' } },
    // Courier 101 moves onto standable C3 then falls over unstandable seep trench B3 -> safe drop on C3!
    { simTick: 34, kind: 'unit.move', payload: { unitId: 101, coord: 'C3' } },
    {
      simTick: 36,
      kind: 'unit.destroy',
      payload: { unitId: 101, reason: 'ambush_at_trench_edge', hazardCoord: 'B3' },
    },
    // Backup Escort 102 moves to C3, recovers dropped dispatch case, and delivers at North Receiver Gate C1
    { simTick: 42, kind: 'unit.move', payload: { unitId: 102, coord: 'C3' } },
    { simTick: 44, kind: 'cargo.pickup', payload: { objectId: 'sealed-dispatch-case', unitId: 102 } },
    { simTick: 52, kind: 'unit.move', payload: { unitId: 102, coord: 'C1' } },
    { simTick: 54, kind: 'cargo.deliver', payload: { objectId: 'sealed-dispatch-case', unitId: 102 } },
  ],
};

/**
 * Published negative example explicitly missing its exit handoff contract.
 * `validateIsolatedMissionPackage` MUST reject this with `MISSING_HANDOFF_CONTRACT`.
 */
export const FAILING_MISSING_HANDOFF_EXAMPLE: IsolatedMissionAuthoringPackage = createIsolatedMissionPackage({
  id: 'isolated-missing-handoff-example',
  title: 'Lantern Row (Missing Exit Handoff Example)',
  exitContract: null,
});
