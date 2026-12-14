/**
 * Authored Day-12 Pentad Joint Yard Map (`id: 'last-lift'`, 55 x 50).
 * Source sheets: docs/campaign/operations/last-lift.md, docs/campaign/fracture.md
 *
 * Converges all five command approach roads (Foundry road E5, Signal road E3,
 * Mine road A4, Fleet road E2, School road B1) onto the White line (C3),
 * Joint Yard socket (C2), and Upper line Freight lift (C1), while keeping
 * `spec.id === 'last-lift'` so `livingSurface.ts` drives `'intact'` -> `'rising'` -> `'fractured'`
 * horizon transitions seamlessly.
 *
 * Pure deterministic domain module:
 * zero DOM, storage, fs, net, engine/render, ui, factionLore, or i18n imports.
 */

import { loadCampaignMap } from '../../map/campaign/loader.js';
import {
  CAMPAIGN_MOVEMENT_CLASSES,
  type CampaignCellSpec,
  type CampaignFactionSpawnSpec,
  type CampaignGameMap,
  type CampaignMapLoadOptions,
  type CampaignMapSpec,
  type CampaignMovementClass,
} from '../../map/campaign/types.js';
import { CAMPAIGN_ENDING } from '../ending.js';
import { CAMPAIGN_COMMAND_ORDER, SURVEY_GRID_COORDS, type CampaignCommandId, type SurveyGridCoord } from '../types.js';

export const LAST_LIFT_MAP_ID = 'last-lift' as const;
export const LAST_LIFT_MAP_SEED = 40212 as const;

const ALL_CLASSES: readonly CampaignMovementClass[] = CAMPAIGN_MOVEMENT_CLASSES;
const FOOT_AND_HOVER_CLASSES: readonly CampaignMovementClass[] = ['infantry', 'hover', 'air'];

export interface LastLiftCommandApproachSpec {
  readonly commandId: CampaignCommandId;
  readonly roadId: string;
  readonly roadName: string;
  readonly entryCoord: SurveyGridCoord;
  readonly facingYaw: number;
  readonly routeCells: readonly SurveyGridCoord[];
}

export const LAST_LIFT_COMMAND_APPROACH_SPECS: Readonly<Record<CampaignCommandId, LastLiftCommandApproachSpec>> =
  Object.freeze({
    ironbloom: Object.freeze({
      commandId: 'ironbloom',
      roadId: 'last-lift-foundry-road',
      roadName: 'The foundry road',
      entryCoord: 'E5',
      facingYaw: -Math.PI * 0.75,
      routeCells: Object.freeze(['E5', 'D5', 'C5', 'C4', 'C3', 'C2', 'C1'] as const),
    }),
    glassbone: Object.freeze({
      commandId: 'glassbone',
      roadId: 'last-lift-signal-road',
      roadName: 'The signal road',
      entryCoord: 'E3',
      facingYaw: -Math.PI * 0.5,
      routeCells: Object.freeze(['E3', 'D3', 'C3', 'C2', 'C1'] as const),
    }),
    chitin: Object.freeze({
      commandId: 'chitin',
      roadId: 'last-lift-mine-road',
      roadName: 'The mine road',
      entryCoord: 'A4',
      facingYaw: Math.PI * 0.5,
      routeCells: Object.freeze(['A4', 'B4', 'C4', 'C3', 'C2', 'C1'] as const),
    }),
    aurelia: Object.freeze({
      commandId: 'aurelia',
      roadId: 'last-lift-fleet-road',
      roadName: 'The fleet road',
      entryCoord: 'E2',
      facingYaw: -Math.PI * 0.5,
      routeCells: Object.freeze(['E2', 'D2', 'D3', 'C3', 'C2', 'C1'] as const),
    }),
    rustborn: Object.freeze({
      commandId: 'rustborn',
      roadId: 'last-lift-school-road',
      roadName: 'The school road',
      entryCoord: 'B1',
      facingYaw: Math.PI * 0.25,
      routeCells: Object.freeze(['B1', 'B2', 'B3', 'C3', 'C2', 'C1'] as const),
    }),
  });

type CellPatch = Omit<Partial<CampaignCellSpec>, 'coord' | 'name'>;

function buildPentadJointYardCells(): Readonly<Record<SurveyGridCoord, CampaignCellSpec>> {
  const grid = CAMPAIGN_ENDING.map.grid;
  const patches: Readonly<Partial<Record<SurveyGridCoord, CellPatch>>> = {
    // Row 1: Milky windows | School road | Upper line | Roof gardens | Ward light
    A1: {
      surface: 'courtyard',
      elevation: 0.28,
      tags: ['milky_windows', 'laundromat_glass', 'reduced_motion_view'],
      blockers: [{ minU: 0.0, maxU: 0.34, minV: 0.0, maxV: 0.36, kind: 'building', elevation: 2.3 }],
      props: [{ type: 'latePharmacy', u: 0.16, v: 0.18, yaw: 0 }],
    },
    B1: {
      surface: 'street',
      elevation: 0.24,
      tags: ['school_road', 'rustborn_entry', 'apron'],
    },
    C1: {
      surface: 'street',
      elevation: 0.26,
      landmarkKind: 'portal',
      tags: ['upper_line', 'freight_lift', 'exit', 'apron'],
      props: [{ type: 'highwayGantrySpan', u: 0.5, v: 0.22, yaw: 0 }],
    },
    D1: {
      surface: 'courtyard',
      elevation: 0.28,
      tags: ['roof_gardens', 'aurelia_pots'],
      blockers: [{ minU: 0.66, maxU: 1.0, minV: 0.0, maxV: 0.34, kind: 'building', elevation: 2.2 }],
      props: [
        { type: 'spTerracedPlanter', u: 0.24, v: 0.24, yaw: 0 },
        { type: 'spPergolaBench', u: 0.48, v: 0.24, yaw: 0 },
      ],
    },
    E1: {
      surface: 'courtyard',
      elevation: 0.3,
      tags: ['ward_light', 'daylight_lamps'],
      blockers: [{ minU: 0.64, maxU: 1.0, minV: 0.0, maxV: 0.36, kind: 'building', elevation: 2.3 }],
      props: [
        { type: 'campaign_lamp_service_lit', u: 0.82, v: 0.18, yaw: Math.PI },
        { type: 'stringLightPole', u: 0.22, v: 0.22, yaw: 0 },
      ],
    },

    // Row 2: Bath road | Clock | Joint Yard | Cutting shop | Fleet road
    A2: {
      surface: 'street',
      elevation: 0.24,
      tags: ['bath_road', 'west_approach'],
    },
    B2: {
      surface: 'street',
      elevation: 0.24,
      tags: ['clock', 'price_booth', 'operating_booth'],
      props: [{ type: 'crosswalkSignalArch', u: 0.2, v: 0.22, yaw: 0 }],
    },
    C2: {
      surface: 'courtyard',
      elevation: 0.26,
      landmarkKind: 'base',
      tags: ['joint_yard', 'yard_socket', 'green_ring', 'apron'],
      props: [{ type: 'campaign_paint_loading_bay', u: 0.5, v: 0.48, yaw: 0 }],
    },
    D2: {
      surface: 'courtyard',
      elevation: 0.26,
      tags: ['cutting_shop', 'workshops'],
      props: [{ type: 'palletStack', u: 0.2, v: 0.2, yaw: 0 }],
    },
    E2: {
      surface: 'street',
      elevation: 0.24,
      tags: ['fleet_road', 'aurelia_entry', 'apron'],
    },

    // Row 3: Wash room | Inspector | White line | Lathe | Signal road
    A3: {
      surface: 'courtyard',
      elevation: 0.24,
      tags: ['wash_room', 'steam'],
      blockers: [{ minU: 0.0, maxU: 0.32, minV: 0.0, maxV: 0.34, kind: 'building', elevation: 2.2 }],
      props: [
        { type: 'alleyWashCourt', u: 0.15, v: 0.16, yaw: Math.PI * 0.5 },
        { type: 'steamVentGrate', u: 0.72, v: 0.24, yaw: 0 },
      ],
    },
    B3: {
      surface: 'street',
      elevation: 0.24,
      tags: ['inspector', 'freight_cards'],
      props: [{ type: 'campaign_door_shutter_open', u: 0.18, v: 0.18, yaw: Math.PI * 0.5 }],
    },
    C3: {
      surface: 'street',
      elevation: 0.24,
      landmarkKind: 'scene',
      tags: ['white_line', 'explicit_return_order', 'apron'],
      props: [{ type: 'campaign_paint_broken_yellow', u: 0.5, v: 0.24, yaw: 0 }],
    },
    D3: {
      surface: 'street',
      elevation: 0.24,
      landmarkKind: 'scene',
      tags: ['lathe', 'paused_work_order', 'shop_radio'],
      props: [
        { type: 'cableSpool', u: 0.82, v: 0.18, yaw: 0 },
        { type: 'steamVentGrate', u: 0.18, v: 0.82, yaw: 0 },
      ],
    },
    E3: {
      surface: 'street',
      elevation: 0.24,
      tags: ['signal_road', 'glassbone_entry', 'apron'],
    },

    // Row 4: Mine road | Blue arch | Striker | Newspaper stall | Cold trays
    A4: {
      surface: 'street',
      elevation: 0.24,
      tags: ['mine_road', 'chitin_entry', 'apron'],
    },
    B4: {
      surface: 'street',
      elevation: 0.24,
      tags: ['blue_arch', 'mine_connector'],
      props: [{ type: 'neonLanternArch', u: 0.5, v: 0.5, yaw: Math.PI * 0.5 }],
    },
    C4: {
      surface: 'street',
      elevation: 0.24,
      tags: ['striker', 'joint_carrier_halt', 'apron'],
    },
    D4: {
      surface: 'courtyard',
      elevation: 0.24,
      tags: ['newspaper_stall'],
      props: [{ type: 'reflectorPostRow', u: 0.22, v: 0.8, yaw: 0 }],
    },
    E4: {
      surface: 'courtyard',
      elevation: 0.26,
      tags: ['cold_trays'],
      blockers: [{ minU: 0.66, maxU: 1.0, minV: 0.64, maxV: 1.0, kind: 'building', elevation: 2.2 }],
      props: [{ type: 'worksLadleYard', u: 0.84, v: 0.82, yaw: -Math.PI * 0.5 }],
    },

    // Row 5: Outbound tracks | Back of gate | Fallen gate | Scale lamp | Foundry road
    A5: {
      surface: 'courtyard',
      elevation: 0.24,
      tags: ['outbound_tracks', 'rail_spur'],
      blockers: [{ minU: 0.0, maxU: 0.34, minV: 0.64, maxV: 1.0, kind: 'building', elevation: 2.3 }],
      props: [{ type: 'axleServiceBay', u: 0.16, v: 0.82, yaw: Math.PI * 0.5 }],
    },
    B5: {
      surface: 'courtyard',
      elevation: 0.24,
      tags: ['back_of_gate'],
      props: [{ type: 'barrelCluster', u: 0.22, v: 0.78, yaw: 0 }],
    },
    C5: {
      surface: 'street',
      elevation: 0.24,
      tags: ['fallen_gate', 'lowered_leaf', 'apron'],
      props: [{ type: 'chevronPostRow', u: 0.2, v: 0.82, yaw: 0 }],
    },
    D5: {
      surface: 'street',
      elevation: 0.24,
      tags: ['scale_lamp', 'weigh_scale'],
      props: [{ type: 'stringLightPole', u: 0.82, v: 0.82, yaw: Math.PI }],
    },
    E5: {
      surface: 'street',
      elevation: 0.24,
      tags: ['foundry_road', 'ironbloom_entry', 'apron'],
    },
  };

  const entries = SURVEY_GRID_COORDS.map((coord): readonly [SurveyGridCoord, CampaignCellSpec] => {
    const patch = patches[coord] ?? {};
    const cell: CampaignCellSpec = {
      ...patch,
      coord,
      name: grid[coord],
      surface: patch.surface ?? 'courtyard',
      elevation: patch.elevation ?? 0.24,
      buildable: false,
      noBuildReason: 'Pentad Joint Yard final handover precinct (zero base production)',
    };
    return [coord, cell];
  });
  return Object.fromEntries(entries) as Readonly<Record<SurveyGridCoord, CampaignCellSpec>>;
}

/**
 * Builds the authored 55 x 50 Pentad Joint Yard `CampaignMapSpec` (`id: 'last-lift'`).
 * Places `team: 0` (`role: 'player'`) on `commandId`'s canon approach road and registers
 * friendly witness delegations on the remaining four command approach roads.
 */
export function buildLastLiftJointYardMapSpec(commandId: CampaignCommandId = 'ironbloom'): CampaignMapSpec {
  const activeApproach = LAST_LIFT_COMMAND_APPROACH_SPECS[commandId];
  const factionSpawns: CampaignFactionSpawnSpec[] = [
    {
      id: `last-lift-player-${commandId}`,
      team: 0,
      faction: commandId,
      role: 'player',
      coord: activeApproach.entryCoord,
      facingYaw: activeApproach.facingYaw,
      movementClasses: ALL_CLASSES,
    },
  ];

  for (const otherCmd of CAMPAIGN_COMMAND_ORDER) {
    if (otherCmd === commandId) continue;
    const approach = LAST_LIFT_COMMAND_APPROACH_SPECS[otherCmd];
    factionSpawns.push({
      id: `last-lift-witness-${otherCmd}`,
      team: 0,
      faction: otherCmd,
      role: 'ally',
      coord: approach.entryCoord,
      facingYaw: approach.facingYaw,
      movementClasses: ALL_CLASSES,
    });
  }

  return {
    id: LAST_LIFT_MAP_ID,
    title: CAMPAIGN_ENDING.title,
    districtTitle: CAMPAIGN_ENDING.map.districtTitle,
    location: CAMPAIGN_ENDING.map.location,
    seed: LAST_LIFT_MAP_SEED,
    theme: 'triad_foundry',
    footprint: {
      widthTiles: CAMPAIGN_ENDING.map.footprint.widthTiles,
      heightTiles: CAMPAIGN_ENDING.map.footprint.heightTiles,
    },
    outerWorld: {
      defaultStyle: 'receding_city',
      north: 'offstage_road',
      south: 'offstage_road',
      east: 'offstage_road',
      west: 'offstage_road',
      cityElevation: 0.24,
      offstageDestinations: [
        { id: 'offstage-school-road', name: 'School Road North', edge: 'north', anchorCoord: 'B1', widthTiles: 4 },
        { id: 'offstage-upper-line', name: 'Upper Freight Line', edge: 'north', anchorCoord: 'C1', widthTiles: 4 },
        { id: 'offstage-fleet-road', name: 'Fleet Road East', edge: 'east', anchorCoord: 'E2', widthTiles: 4 },
        { id: 'offstage-signal-road', name: 'Signal Road East', edge: 'east', anchorCoord: 'E3', widthTiles: 4 },
        { id: 'offstage-mine-road', name: 'Mine Road West', edge: 'west', anchorCoord: 'A4', widthTiles: 4 },
        { id: 'offstage-foundry-road', name: 'Foundry Road South', edge: 'south', anchorCoord: 'E5', widthTiles: 4 },
      ],
    },
    cells: buildPentadJointYardCells(),
    closedBoundaries: [
      { from: 'A1', to: 'B1', kind: 'building', thicknessTiles: 1, elevation: 2.2 },
      { from: 'D1', to: 'E1', kind: 'building', thicknessTiles: 2, elevation: 2.3 },
      { from: 'D4', to: 'E4', kind: 'building', thicknessTiles: 2, elevation: 2.2 },
      { from: 'A5', to: 'B5', kind: 'fence', thicknessTiles: 2, elevation: 1.5 },
    ],
    roads: CAMPAIGN_COMMAND_ORDER.map((cmd) => {
      const app = LAST_LIFT_COMMAND_APPROACH_SPECS[cmd];
      return {
        id: app.roadId,
        name: app.roadName,
        cls: 'arterial' as const,
        cells: app.routeCells,
        widthTiles: 4,
        vehicleLane: true,
        convoyApronCells: [app.entryCoord, 'C3'],
        minConvoyApronTiles: 4,
      };
    }),
    crossings: [
      {
        id: 'bath-to-wash-walkway',
        name: 'Bath road to wash room walkway',
        kind: 'alley',
        from: 'A2',
        to: 'A3',
        widthTiles: 2,
        publicWalkway: true,
        allowedClasses: FOOT_AND_HOVER_CLASSES,
      },
      {
        id: 'wash-to-inspector-walkway',
        name: 'Wash room to inspector walkway',
        kind: 'alley',
        from: 'A3',
        to: 'B3',
        widthTiles: 2,
        publicWalkway: true,
        allowedClasses: FOOT_AND_HOVER_CLASSES,
      },
      {
        id: 'roof-garden-terrace-walk',
        name: 'Upper line to roof gardens walk',
        kind: 'path',
        from: 'C1',
        to: 'D1',
        widthTiles: 3,
        publicWalkway: true,
      },
      {
        id: 'back-of-gate-walk',
        name: 'Back of gate to fallen gate apron',
        kind: 'path',
        from: 'B5',
        to: 'C5',
        widthTiles: 3,
        publicWalkway: true,
      },
    ],
    starterIncome: [],
    factionSpawns,
    accessTargets: [
      {
        id: 'last-lift:striker-staging',
        name: 'Striker',
        kind: 'objective',
        coord: 'C4',
        mandatory: true,
        requiredMovementClasses: ALL_CLASSES,
      },
      {
        id: 'last-lift:white-line',
        name: 'White line',
        kind: 'objective',
        coord: 'C3',
        mandatory: true,
        requiredMovementClasses: ALL_CLASSES,
      },
      {
        id: 'last-lift:joint-yard-socket',
        name: 'Joint Yard',
        kind: 'objective',
        coord: 'C2',
        mandatory: true,
        requiredMovementClasses: ALL_CLASSES,
      },
      {
        id: 'last-lift:freight-lift',
        name: 'Freight lift',
        kind: 'exit',
        coord: 'C1',
        mandatory: true,
        requiredMovementClasses: ALL_CLASSES,
      },
    ],
    minWalkwayWidthTiles: 2,
  };
}

export const LAST_LIFT_JOINT_YARD_MAP_SPEC: CampaignMapSpec = buildLastLiftJointYardMapSpec('ironbloom');

export function loadLastLiftCampaignMap(
  commandId: CampaignCommandId = 'ironbloom',
  options?: CampaignMapLoadOptions
): CampaignGameMap {
  return loadCampaignMap(buildLastLiftJointYardMapSpec(commandId), options);
}
