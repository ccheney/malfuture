/**
 * Authored campaign map fixtures grounded in MALFUTURE · The Last District operation sheets:
 *  - Narrow street: `campaign_narrow_street` (`glassbone-01`, 55x75, Blackout Megaplex)
 *  - Flooded harbor: `campaign_flooded_harbor` (`aurelia-01`, 75x65, Sunken Harbor)
 *  - Hillside starter base: `campaign_night_pharmacy` (`glassbone-02`, 75x90, The pink steps)
 *  - Negative validation fixture: `INACCESSIBLE_PICKUP_FIXTURE_SPEC` (sealed mandatory pickup)
 */

import { getCampaignMission } from '../../campaign/catalog.js';
import {
  SURVEY_GRID_COORDS,
  type CampaignMissionId,
  type SurveyGrid,
  type SurveyGridCoord,
} from '../../campaign/types.js';
import type { CampaignCellBlockerSpec, CampaignCellSpec, CampaignCellSurface, CampaignMapSpec } from './types.js';

interface CompactCellOverride {
  readonly surface?: CampaignCellSurface;
  readonly elevation?: number;
  readonly buildable?: boolean;
  readonly noBuildReason?: string;
  readonly infantryOnly?: boolean;
  readonly landmarkKind?: CampaignCellSpec['landmarkKind'];
  readonly tags?: readonly string[];
  readonly blockers?: readonly CampaignCellBlockerSpec[];
  readonly props?: CampaignCellSpec['props'];
}

function missionGridOrThrow(missionId: CampaignMissionId): SurveyGrid {
  const mission = getCampaignMission(missionId);
  if (!mission) {
    throw new Error(`Campaign catalog missing mission "${missionId}".`);
  }
  return mission.map.grid;
}

function buildSurveyCells(
  grid: SurveyGrid,
  defaults: { readonly surface: CampaignCellSurface; readonly elevation: number; readonly buildable: boolean },
  overrides: Readonly<Partial<Record<SurveyGridCoord, CompactCellOverride>>>
): Readonly<Record<SurveyGridCoord, CampaignCellSpec>> {
  const out: Record<string, CampaignCellSpec> = {};
  for (const coord of SURVEY_GRID_COORDS) {
    const ov = overrides[coord];
    out[coord] = {
      coord,
      name: grid[coord],
      surface: ov?.surface ?? defaults.surface,
      elevation: ov?.elevation ?? defaults.elevation,
      buildable: ov?.buildable ?? defaults.buildable,
      ...(ov?.noBuildReason !== undefined ? { noBuildReason: ov.noBuildReason } : {}),
      ...(ov?.infantryOnly !== undefined ? { infantryOnly: ov.infantryOnly } : {}),
      ...(ov?.landmarkKind !== undefined ? { landmarkKind: ov.landmarkKind } : {}),
      ...(ov?.tags !== undefined ? { tags: ov.tags } : {}),
      ...(ov?.blockers !== undefined ? { blockers: ov.blockers } : {}),
      ...(ov?.props !== undefined ? { props: ov.props } : {}),
    };
  }
  return out as Readonly<Record<SurveyGridCoord, CampaignCellSpec>>;
}

const SHOPFRONT_ALLEY_WALLS: readonly CampaignCellBlockerSpec[] = [
  { minU: 0, maxU: 0.36, minV: 0, maxV: 1, kind: 'building' },
  { minU: 0.64, maxU: 1, minV: 0, maxV: 1, kind: 'building' },
];

// =============================================================================
// 1. NARROW STREET — Glassbone 01: "The long way round" (55x75, Blackout Megaplex)
// =============================================================================
export const NARROW_STREET_CAMPAIGN_SPEC: CampaignMapSpec = {
  id: 'campaign_narrow_street',
  missionId: 'glassbone-01',
  title: 'The long way round',
  districtTitle: 'Six blocks, one missing',
  location: 'Blackout Megaplex',
  seed: 33001,
  theme: 'megacity',
  forceNight: true,
  neonRain: true,
  footprint: { widthTiles: 55, heightTiles: 75 },
  outerWorld: {
    defaultStyle: 'receding_city',
    north: 'receding_city',
    south: 'offstage_road',
    east: 'receding_city',
    west: 'receding_city',
    cityElevation: 0.24,
    offstageDestinations: [
      { id: 'west_dispatch_avenue', name: 'West Dispatch Avenue', edge: 'south', anchorCoord: 'C5', widthTiles: 3 },
      { id: 'saint_orra_ring', name: 'Saint Orra Ring Road', edge: 'north', anchorCoord: 'B1', widthTiles: 3 },
    ],
  },
  cells: buildSurveyCells(
    missionGridOrThrow('glassbone-01'),
    { surface: 'street', elevation: 0.24, buildable: false },
    {
      A1: {
        surface: 'courtyard',
        elevation: 1.85,
        buildable: false,
        noBuildReason: 'hospital_switchyard',
        tags: ['plinth'],
      },
      B1: {
        surface: 'courtyard',
        elevation: 1.85,
        buildable: false,
        noBuildReason: 'ambulance_apron',
        tags: ['plinth', 'apron'],
      },
      C1: {
        surface: 'courtyard',
        elevation: 1.85,
        buildable: false,
        noBuildReason: 'hospital_forecourt',
        tags: ['plinth', 'landmark'],
      },
      D1: {
        surface: 'courtyard',
        elevation: 1.85,
        buildable: false,
        noBuildReason: 'night_intake',
        landmarkKind: 'scene',
        tags: ['plinth', 'exit'],
      },
      E1: {
        surface: 'courtyard',
        elevation: 1.85,
        buildable: false,
        noBuildReason: 'hospital_wards',
        tags: ['plinth'],
      },
      A2: { surface: 'dirt', elevation: 0.24, buildable: false, noBuildReason: 'power_kiosk', tags: ['income'] },
      B2: {
        surface: 'street',
        elevation: 0.24,
        buildable: false,
        noBuildReason: 'ramen_arcade_frontage',
        props: [{ type: 'ramenArcade', u: 0.15, v: 0.15, yaw: 0 }],
      },
      C2: { surface: 'street', elevation: 0.24, buildable: false, noBuildReason: 'tram_stop' },
      D2: {
        surface: 'courtyard',
        elevation: 0.24,
        buildable: false,
        noBuildReason: 'service_approach',
        tags: ['apron'],
      },
      E2: { surface: 'courtyard', elevation: 0.24, buildable: false, noBuildReason: 'roof_tanks' },
      A3: {
        surface: 'courtyard',
        elevation: 0.24,
        buildable: false,
        infantryOnly: true,
        noBuildReason: 'pedestrian_stairs',
        blockers: SHOPFRONT_ALLEY_WALLS,
        tags: ['walkway'],
      },
      B3: {
        surface: 'seep',
        elevation: -0.72,
        buildable: false,
        noBuildReason: 'fallen_avenue_trench',
        tags: ['trench'],
      },
      C3: {
        surface: 'seep',
        elevation: -0.72,
        buildable: false,
        noBuildReason: 'fallen_avenue_trench',
        tags: ['trench'],
      },
      D3: { surface: 'seep', elevation: -0.72, buildable: false, noBuildReason: 'hinge_deck_gap', tags: ['crossing'] },
      E3: {
        surface: 'courtyard',
        elevation: 0.24,
        buildable: false,
        infantryOnly: true,
        noBuildReason: 'rear_stair',
        blockers: SHOPFRONT_ALLEY_WALLS,
        tags: ['walkway'],
      },
      A4: {
        surface: 'courtyard',
        elevation: 0.24,
        buildable: false,
        infantryOnly: true,
        noBuildReason: 'low_alley',
        blockers: SHOPFRONT_ALLEY_WALLS,
        tags: ['walkway'],
      },
      B4: { surface: 'street', elevation: 0.24, buildable: false, noBuildReason: 'torn_lamps' },
      C4: { surface: 'street', elevation: 0.24, buildable: false, noBuildReason: 'deck_ramp' },
      D4: {
        surface: 'courtyard',
        elevation: 0.24,
        buildable: true,
        landmarkKind: 'junction',
        tags: ['apron', 'relay'],
      },
      E4: {
        surface: 'courtyard',
        elevation: 0.24,
        buildable: false,
        noBuildReason: 'capsule_hotel',
        props: [{ type: 'neonCapsuleHotel', u: 0.85, v: 0.18, yaw: Math.PI * 0.5 }],
        tags: ['side_job'],
      },
      A5: { surface: 'dirt', elevation: 0.24, buildable: true, tags: ['income'] },
      B5: { surface: 'courtyard', elevation: 0.24, buildable: false, noBuildReason: 'records_booth', tags: ['pickup'] },
      C5: { surface: 'courtyard', elevation: 0.24, buildable: true, landmarkKind: 'base', tags: ['spawn', 'apron'] },
      D5: { surface: 'courtyard', elevation: 0.24, buildable: false, noBuildReason: 'washhouse_plume' },
      E5: {
        surface: 'street',
        elevation: 0.24,
        buildable: false,
        infantryOnly: true,
        noBuildReason: 'salt_alley',
        tags: ['walkway'],
      },
    }
  ),
  closedBoundaries: [
    // Hospital plinth retaining cliff separating Row 1 from Row 2 except at authored ramps B2->B1 & D2->D1
    { from: 'A1', to: 'A2', kind: 'cliff', thicknessTiles: 2 },
    { from: 'B1', to: 'B2', kind: 'cliff', thicknessTiles: 2 },
    { from: 'C1', to: 'C2', kind: 'cliff', thicknessTiles: 2 },
    { from: 'D1', to: 'D2', kind: 'cliff', thicknessTiles: 2 },
    { from: 'E1', to: 'E2', kind: 'cliff', thicknessTiles: 2 },
    // Trench cuts isolating B3 and C3 (impassable to infantry/wheeled/tracked/amphibious; hover glides over)
    { from: 'B2', to: 'B3', kind: 'seep', thicknessTiles: 2 },
    { from: 'C2', to: 'C3', kind: 'seep', thicknessTiles: 2 },
    { from: 'B3', to: 'B4', kind: 'seep', thicknessTiles: 2 },
    { from: 'C3', to: 'C4', kind: 'seep', thicknessTiles: 2 },
    { from: 'A3', to: 'B3', kind: 'seep', thicknessTiles: 2 },
    { from: 'C3', to: 'D3', kind: 'seep', thicknessTiles: 2 },
    // Shopfronts separating side alleys from the central vehicle avenue
    { from: 'A4', to: 'B4', kind: 'building', thicknessTiles: 2 },
    { from: 'D4', to: 'E4', kind: 'building', thicknessTiles: 2 },
    { from: 'D3', to: 'E3', kind: 'building', thicknessTiles: 2 },
  ],
  roads: [
    {
      id: 'dispatch-avenue',
      name: 'Dispatch Avenue',
      cls: 'arterial',
      cells: ['C5', 'B5', 'B4', 'C4', 'D4'],
      widthTiles: 3,
      vehicleLane: true,
      convoyApronCells: ['C5', 'D4'],
      minConvoyApronTiles: 4,
    },
    {
      id: 'mid-avenue',
      name: 'Mid Avenue',
      cls: 'arterial',
      cells: ['D2', 'C2', 'B2'],
      widthTiles: 3,
      vehicleLane: true,
      convoyApronCells: ['D2', 'B2'],
      minConvoyApronTiles: 4,
    },
    {
      id: 'hospital-plinth-lane',
      name: 'Hospital Plinth Lane',
      cls: 'arterial',
      cells: ['B1', 'C1', 'D1'],
      widthTiles: 3,
      vehicleLane: true,
      convoyApronCells: ['B1', 'D1'],
      minConvoyApronTiles: 4,
    },
    {
      id: 'south-curb',
      name: 'South Curb',
      cls: 'track',
      cells: ['A5', 'B5', 'C5', 'D5'],
      widthTiles: 3,
    },
    {
      id: 'kiosk-spur',
      name: 'Power Kiosk Spur',
      cls: 'track',
      cells: ['A2', 'B2'],
      widthTiles: 3,
    },
  ],
  crossings: [
    { id: 'hinge-deck-south', name: 'Hinge deck south approach', kind: 'bridge', from: 'D4', to: 'D3', widthTiles: 3 },
    { id: 'hinge-deck-north', name: 'Hinge deck north span', kind: 'bridge', from: 'D3', to: 'D2', widthTiles: 3 },
    { id: 'service-ramp', name: 'Service ramp', kind: 'ramp', from: 'D2', to: 'D1', widthTiles: 4 },
    { id: 'ambulance-ramp', name: 'Ambulance ramp', kind: 'ramp', from: 'B2', to: 'B1', widthTiles: 4 },
    {
      id: 'low-alley-south',
      name: 'Low alley entrance',
      kind: 'alley',
      from: 'A5',
      to: 'A4',
      widthTiles: 2,
      allowedClasses: ['infantry', 'hover', 'air'],
      publicWalkway: true,
    },
    {
      id: 'low-alley-stairs',
      name: 'Down stairs',
      kind: 'alley',
      from: 'A4',
      to: 'A3',
      widthTiles: 2,
      allowedClasses: ['infantry', 'hover', 'air'],
      publicWalkway: true,
    },
    {
      id: 'low-alley-north',
      name: 'Power kiosk steps',
      kind: 'alley',
      from: 'A3',
      to: 'A2',
      widthTiles: 2,
      allowedClasses: ['infantry', 'hover', 'air'],
      publicWalkway: true,
    },
    {
      id: 'salt-alley-entry',
      name: 'Salt alley entry',
      kind: 'alley',
      from: 'D5',
      to: 'E5',
      widthTiles: 2,
      allowedClasses: ['infantry', 'hover', 'air'],
      publicWalkway: true,
    },
    {
      id: 'salt-alley-baths',
      name: 'Salt alley hotel cut',
      kind: 'alley',
      from: 'E5',
      to: 'E4',
      widthTiles: 2,
      allowedClasses: ['infantry', 'hover', 'air'],
      publicWalkway: true,
    },
    {
      id: 'rear-stair-south',
      name: 'Rear stair',
      kind: 'alley',
      from: 'E4',
      to: 'E3',
      widthTiles: 2,
      allowedClasses: ['infantry', 'hover', 'air'],
      publicWalkway: true,
    },
    {
      id: 'rear-stair-north',
      name: 'Roof tanks walk',
      kind: 'alley',
      from: 'E3',
      to: 'E2',
      widthTiles: 2,
      allowedClasses: ['infantry', 'hover', 'air'],
      publicWalkway: true,
    },
    { id: 'roof-tanks-link', name: 'Roof tanks path', kind: 'path', from: 'E2', to: 'D2', widthTiles: 3 },
  ],
  noBuildZones: [
    { id: 'nb-glass-doors', reason: 'hospital_forecourt', coord: 'C1' },
    { id: 'nb-washhouse', reason: 'steam_vent_plume', coord: 'D5' },
  ],
  starterIncome: [
    {
      id: 'dispatch-scrap',
      kind: 'scrap',
      coord: 'A5',
      offset: { du: -0.15, dv: 0.15 },
      amount: 1200,
      isStarter: true,
    },
    {
      id: 'kiosk-vitrix',
      kind: 'vitrix',
      coord: 'A2',
      offset: { du: -0.1, dv: -0.1 },
      amount: 1800,
      targetTiles: 8,
      isStarter: true,
    },
  ],
  factionSpawns: [
    {
      id: 'glassbone-dispatch',
      team: 0,
      faction: 'glassbone',
      role: 'player',
      coord: 'C5',
      facingYaw: Math.PI,
      movementClasses: ['infantry', 'wheeled', 'hover'],
    },
    {
      id: 'marshal-oval',
      team: 1,
      faction: 'ironbloom',
      role: 'rival',
      coord: 'C2',
      facingYaw: 0,
      movementClasses: ['infantry', 'wheeled'],
    },
  ],
  accessTargets: [
    {
      id: 'sealed-medicine-packet',
      name: 'Sealed medicine packet',
      kind: 'pickup',
      coord: 'B5',
      mandatory: true,
      requiredMovementClasses: ['infantry', 'wheeled', 'tracked', 'hover', 'amphibious', 'air'],
    },
    {
      id: 'street-eye-deck',
      name: 'Deck street-eye relay',
      kind: 'objective',
      coord: 'D4',
      mandatory: true,
      requiredMovementClasses: ['infantry', 'wheeled', 'tracked', 'hover', 'air'],
    },
    {
      id: 'night-intake-door',
      name: 'Saint Orra night intake',
      kind: 'exit',
      coord: 'D1',
      mandatory: true,
      requiredMovementClasses: ['infantry', 'wheeled', 'tracked', 'hover', 'amphibious', 'air'],
    },
    {
      id: 'cassette-baths-errand',
      name: 'Cassette baths wax pressing',
      kind: 'side_job',
      coord: 'E4',
      mandatory: false,
      requiredMovementClasses: ['infantry', 'hover', 'air'],
    },
  ],
  minWalkwayWidthTiles: 2,
};

// =============================================================================
// 2. FLOODED HARBOR — Aurelia 01: "Welcome home" (75x65, Sunken Harbor)
// =============================================================================
export const FLOODED_HARBOR_CAMPAIGN_SPEC: CampaignMapSpec = {
  id: 'campaign_flooded_harbor',
  missionId: 'aurelia-01',
  title: 'Welcome home',
  districtTitle: 'The grand entrance',
  location: 'Sunken Harbor',
  seed: 33002,
  theme: 'acid_marsh',
  footprint: { widthTiles: 75, heightTiles: 65 },
  outerWorld: {
    defaultStyle: 'water',
    west: 'water',
    south: 'water',
    east: 'receding_city',
    north: 'slopes',
    waterElevation: -0.88,
    slopeElevation: 1.7,
    cityElevation: 0.35,
    offstageDestinations: [
      { id: 'harbor_south_causeway', name: 'Harbor South Causeway', edge: 'south', anchorCoord: 'C5', widthTiles: 4 },
      {
        id: 'outer_sea_channel',
        name: 'Outer Sea Channel',
        edge: 'west',
        anchorCoord: 'A2',
        surface: 'water',
        widthTiles: 5,
      },
      { id: 'vesper_lock_promenade', name: 'Vesper Lock Promenade', edge: 'north', anchorCoord: 'C1', widthTiles: 3 },
    ],
  },
  cells: buildSurveyCells(
    missionGridOrThrow('aurelia-01'),
    { surface: 'deep_water', elevation: -0.88, buildable: false },
    {
      A1: { surface: 'cliff', elevation: 2.0, buildable: false, noBuildReason: 'harbor_seawall' },
      B1: { surface: 'deep_water', elevation: -0.88, buildable: false, noBuildReason: 'number_nine_cut' },
      C1: {
        surface: 'courtyard',
        elevation: 1.45,
        buildable: false,
        noBuildReason: 'sea_gate_house',
        landmarkKind: 'scene',
        tags: ['exit'],
      },
      D1: { surface: 'courtyard', elevation: 0.35, buildable: false, noBuildReason: 'fair_steps' },
      E1: { surface: 'courtyard', elevation: 0.35, buildable: false, noBuildReason: 'market_roofs' },
      A2: { surface: 'deep_water', elevation: -0.88, buildable: false, noBuildReason: 'rescue_basin' },
      B2: {
        surface: 'shallow_water',
        elevation: -0.22,
        buildable: false,
        infantryOnly: true,
        noBuildReason: 'floating_quay',
      },
      C2: { surface: 'courtyard', elevation: 0.35, buildable: false, noBuildReason: 'sluice_apron', tags: ['apron'] },
      D2: { surface: 'deep_water', elevation: -0.88, buildable: false, noBuildReason: 'berth_six' },
      E2: {
        surface: 'courtyard',
        elevation: 0.35,
        buildable: false,
        noBuildReason: 'crane_seat',
        tags: ['side_job', 'apron'],
      },
      A3: { surface: 'marsh', elevation: 0.08, buildable: false, noBuildReason: 'tidal_mud' },
      B3: {
        surface: 'shallow_water',
        elevation: -0.22,
        buildable: false,
        infantryOnly: true,
        noBuildReason: 'bridge_pillars',
        blockers: [{ minU: 0.05, maxU: 0.25, minV: 0.1, maxV: 0.3, kind: 'cliff', elevation: 1.2 }],
      },
      C3: {
        surface: 'deep_water',
        elevation: -0.88,
        buildable: false,
        noBuildReason: 'open_harbor_water',
        tags: ['hover_lane'],
      },
      D3: { surface: 'courtyard', elevation: 0.32, buildable: false, noBuildReason: 'empty_pier' },
      E3: { surface: 'dirt', elevation: 0.35, buildable: false, noBuildReason: 'hotel_ramp' },
      A4: { surface: 'marsh', elevation: 0.08, buildable: false, noBuildReason: 'submerged_lectern' },
      B4: { surface: 'dirt', elevation: 0.28, buildable: false, noBuildReason: 'near_ramp' },
      C4: { surface: 'street', elevation: 0.35, buildable: false, noBuildReason: 'last_bridge_span', tags: ['pickup'] },
      D4: {
        surface: 'deep_water',
        elevation: -0.88,
        buildable: false,
        noBuildReason: 'broken_span_gap',
        tags: ['severed'],
      },
      E4: { surface: 'courtyard', elevation: 0.35, buildable: false, noBuildReason: 'slip_hotel' },
      A5: {
        surface: 'courtyard',
        elevation: 0.32,
        buildable: true,
        landmarkKind: 'district',
        tags: ['apron', 'income'],
      },
      B5: {
        surface: 'shallow_water',
        elevation: -0.22,
        buildable: false,
        noBuildReason: 'gold_launch_ramp',
        landmarkKind: 'base',
        tags: ['spawn'],
      },
      C5: { surface: 'street', elevation: 0.35, buildable: false, noBuildReason: 'bridge_standards', tags: ['apron'] },
      D5: { surface: 'deep_water', elevation: -0.88, buildable: false, noBuildReason: 'hotel_moorings' },
      E5: { surface: 'courtyard', elevation: 0.35, buildable: true, tags: ['apron', 'income'] },
    }
  ),
  closedBoundaries: [
    { from: 'A1', to: 'A2', kind: 'cliff', thicknessTiles: 2 },
    { from: 'A1', to: 'B1', kind: 'cliff', thicknessTiles: 2 },
    { from: 'C1', to: 'C2', kind: 'cliff', thicknessTiles: 2 },
    { from: 'E1', to: 'E2', kind: 'cliff', thicknessTiles: 2 },
  ],
  roads: [
    {
      id: 'south-shore-quay',
      name: 'South Bridge & Freight Quay',
      cls: 'arterial',
      cells: ['C5', 'C4', 'B4', 'B5', 'A5'],
      widthTiles: 3,
      vehicleLane: true,
      convoyApronCells: ['C5', 'A5'],
      minConvoyApronTiles: 4,
    },
    {
      id: 'east-hotel-slip',
      name: 'Hotel Slip Rampway',
      cls: 'arterial',
      cells: ['E5', 'E4', 'E3', 'E2'],
      widthTiles: 4,
      vehicleLane: true,
      convoyApronCells: ['E5', 'E2'],
      minConvoyApronTiles: 4,
    },
  ],
  crossings: [
    { id: 'sluice-ramp', name: 'Sea-gate sluice ramp', kind: 'ramp', from: 'C2', to: 'C1', widthTiles: 4 },
    { id: 'fair-steps-ramp', name: 'Fair steps', kind: 'ramp', from: 'C1', to: 'D1', widthTiles: 3 },
    { id: 'market-roof-walk', name: 'Market roofs walk', kind: 'path', from: 'D1', to: 'E1', widthTiles: 3 },
    {
      id: 'pilot-quay-ford',
      name: 'Pilot floating quay',
      kind: 'ford',
      from: 'B2',
      to: 'C2',
      widthTiles: 3,
      allowedClasses: ['infantry', 'hover', 'amphibious', 'air'],
      publicWalkway: true,
    },
    {
      id: 'pillar-shoal-ford',
      name: 'Pillar shoal wake',
      kind: 'ford',
      from: 'B4',
      to: 'B3',
      widthTiles: 3,
      allowedClasses: ['infantry', 'hover', 'amphibious', 'air'],
      publicWalkway: true,
    },
    {
      id: 'pilot-light-ford',
      name: 'Pilot light approach',
      kind: 'ford',
      from: 'B3',
      to: 'B2',
      widthTiles: 3,
      allowedClasses: ['infantry', 'hover', 'amphibious', 'air'],
      publicWalkway: true,
    },
    { id: 'near-ramp', name: 'Near ramp', kind: 'ramp', from: 'C4', to: 'B4', widthTiles: 3 },
    {
      id: 'broken-span-d4',
      name: 'Broken harbor span',
      kind: 'bridge',
      from: 'C4',
      to: 'D4',
      widthTiles: 3,
      state: 'severed',
    },
    { id: 'hotel-ramp', name: 'Hotel ramp', kind: 'ramp', from: 'E4', to: 'E3', widthTiles: 4 },
  ],
  noBuildZones: [
    { id: 'nb-sluice', reason: 'lock_control_apron', coord: 'C2' },
    { id: 'nb-last-span', reason: 'damaged_bridge_deck', coord: 'C4' },
  ],
  starterIncome: [
    {
      id: 'freight-shed-salvage',
      kind: 'scrap',
      coord: 'A5',
      offset: { du: -0.25, dv: -0.2 },
      amount: 1400,
      isStarter: true,
    },
    {
      id: 'steam-quay-vitrix',
      kind: 'vitrix',
      coord: 'E5',
      offset: { du: 0.2, dv: 0.2 },
      amount: 1600,
      targetTiles: 8,
      isStarter: true,
    },
  ],
  factionSpawns: [
    {
      id: 'aurelia-gold-launch',
      team: 0,
      faction: 'aurelia',
      role: 'player',
      coord: 'B5',
      facingYaw: Math.PI,
      movementClasses: ['hover', 'amphibious', 'infantry', 'air'],
    },
    {
      id: 'shore-survey-carts',
      team: 0,
      faction: 'aurelia',
      role: 'ally',
      coord: 'C4',
      facingYaw: -Math.PI * 0.5,
      movementClasses: ['wheeled', 'infantry'],
    },
    {
      id: 'harbor-salvage-raiders',
      team: 1,
      faction: 'rustborn',
      role: 'rival',
      coord: 'E4',
      facingYaw: Math.PI,
      movementClasses: ['wheeled', 'tracked'],
    },
  ],
  accessTargets: [
    {
      id: 'shore-party-soma',
      name: 'Inspector Soma & survey carts',
      kind: 'pickup',
      coord: 'C4',
      mandatory: true,
      requiredMovementClasses: ['hover', 'amphibious', 'infantry', 'wheeled', 'air'],
    },
    {
      id: 'freight-shed-transfer',
      name: 'Freight shed transfer bay',
      kind: 'objective',
      coord: 'A5',
      mandatory: true,
      requiredMovementClasses: ['hover', 'amphibious', 'infantry', 'wheeled', 'air'],
    },
    {
      id: 'sea-gate-control',
      name: 'Gate house control sluice',
      kind: 'exit',
      coord: 'C1',
      mandatory: true,
      requiredMovementClasses: ['hover', 'amphibious', 'infantry', 'air'],
    },
    {
      id: 'crane-flag-photo',
      name: 'Crane seat telescope',
      kind: 'side_job',
      coord: 'E2',
      mandatory: false,
      requiredMovementClasses: ['hover', 'amphibious', 'air'],
    },
  ],
  minWalkwayWidthTiles: 2,
};

// =============================================================================
// 3. HILLSIDE BASE — Glassbone 02: "Night pharmacy" (75x90, Starter Base + Runnel)
// =============================================================================
export const NIGHT_PHARMACY_BASE_CAMPAIGN_SPEC: CampaignMapSpec = {
  id: 'campaign_night_pharmacy',
  missionId: 'glassbone-02',
  title: 'Night pharmacy',
  districtTitle: 'The pink steps',
  location: 'The hospital steps',
  seed: 33003,
  theme: 'megacity',
  footprint: { widthTiles: 75, heightTiles: 90 },
  outerWorld: {
    defaultStyle: 'receding_city',
    north: 'slopes',
    south: 'offstage_road',
    east: 'receding_city',
    west: 'slopes',
    slopeElevation: 2.2,
    cityElevation: 0.25,
    offstageDestinations: [
      { id: 'north_temple_gate', name: 'Upper Temple Gate', edge: 'north', anchorCoord: 'E1', widthTiles: 3 },
      { id: 'hospital_foot_road', name: 'Hospital Steps Road', edge: 'south', anchorCoord: 'C5', widthTiles: 4 },
    ],
  },
  cells: buildSurveyCells(
    missionGridOrThrow('glassbone-02'),
    { surface: 'courtyard', elevation: 0.24, buildable: false },
    {
      A1: { surface: 'dirt', elevation: 1.5, buildable: false },
      B1: { surface: 'courtyard', elevation: 1.5, buildable: false },
      C1: { surface: 'deep_water', elevation: -0.45, buildable: false, noBuildReason: 'lotus_pool' },
      D1: { surface: 'courtyard', elevation: 1.5, buildable: false, noBuildReason: 'old_temple' },
      E1: { surface: 'street', elevation: 1.5, buildable: false, tags: ['apron'] },
      A2: { surface: 'courtyard', elevation: 0.9, buildable: false },
      B2: {
        surface: 'courtyard',
        elevation: 0.9,
        buildable: false,
        infantryOnly: true,
        blockers: SHOPFRONT_ALLEY_WALLS,
        noBuildReason: 'blind_alley',
      },
      C2: {
        surface: 'courtyard',
        elevation: 0.9,
        buildable: false,
        noBuildReason: 'third_eye_pharmacy',
        tags: ['pharmacy'],
      },
      D2: { surface: 'courtyard', elevation: 0.9, buildable: false },
      E2: { surface: 'street', elevation: 0.9, buildable: false },
      A3: { surface: 'dirt', elevation: 0.6, buildable: false },
      B3: {
        surface: 'courtyard',
        elevation: 0.6,
        buildable: false,
        noBuildReason: 'blue_dose_pharmacy',
        tags: ['pharmacy'],
      },
      C3: { surface: 'shallow_water', elevation: -0.18, buildable: false, noBuildReason: 'pink_landing_runnel' },
      D3: { surface: 'courtyard', elevation: 0.6, buildable: false },
      E3: {
        surface: 'courtyard',
        elevation: 0.6,
        buildable: false,
        noBuildReason: 'belladonna_pharmacy',
        tags: ['pharmacy'],
      },
      A4: { surface: 'dirt', elevation: 0.24, buildable: false, tags: ['income'] },
      B4: { surface: 'courtyard', elevation: 0.24, buildable: true },
      C4: { surface: 'shallow_water', elevation: -0.18, buildable: false, noBuildReason: 'overflow_channel' },
      D4: { surface: 'courtyard', elevation: 0.24, buildable: true },
      E4: { surface: 'street', elevation: 0.24, buildable: false },
      A5: { surface: 'courtyard', elevation: 0.24, buildable: false, noBuildReason: 'sump_pump' },
      B5: { surface: 'dirt', elevation: 0.24, buildable: true, tags: ['income'] },
      C5: { surface: 'courtyard', elevation: 0.24, buildable: true, landmarkKind: 'base', tags: ['spawn', 'base'] },
      D5: { surface: 'courtyard', elevation: 0.24, buildable: true, tags: ['base', 'apron'] },
      E5: { surface: 'street', elevation: 0.24, buildable: false, tags: ['apron'] },
    }
  ),
  closedBoundaries: [
    { from: 'A1', to: 'A2', kind: 'cliff', thicknessTiles: 2 },
    { from: 'B1', to: 'B2', kind: 'cliff', thicknessTiles: 2 },
    { from: 'D1', to: 'D2', kind: 'cliff', thicknessTiles: 2 },
  ],
  roads: [
    {
      id: 'east-service-climb',
      name: 'East Pharmacy Service Road',
      cls: 'arterial',
      cells: ['D5', 'E5', 'E4', 'E3', 'E2', 'E1'],
      widthTiles: 3,
      vehicleLane: true,
      convoyApronCells: ['E5', 'E1'],
      minConvoyApronTiles: 4,
    },
    {
      id: 'west-siphon-lane',
      name: 'Siphon Bay Approach',
      cls: 'track',
      cells: ['C5', 'B5', 'B4', 'B3'],
      widthTiles: 3,
    },
  ],
  crossings: [
    {
      id: 'blind-alley-cut',
      name: 'Blind alley shortcut',
      kind: 'alley',
      from: 'B3',
      to: 'B2',
      widthTiles: 2,
      allowedClasses: ['infantry', 'hover', 'air'],
      publicWalkway: true,
    },
    {
      id: 'third-eye-lane',
      name: 'Third Eye alley exit',
      kind: 'alley',
      from: 'B2',
      to: 'C2',
      widthTiles: 2,
      allowedClasses: ['infantry', 'hover', 'air'],
      publicWalkway: true,
    },
    { id: 'bathhouse-link', name: 'Bathhouse walk', kind: 'path', from: 'E2', to: 'D2', widthTiles: 3 },
    { id: 'bathhouse-third-eye', name: 'Third Eye rear', kind: 'path', from: 'D2', to: 'C2', widthTiles: 3 },
    { id: 'arcology-wing-link', name: 'Arcology east apron', kind: 'path', from: 'C5', to: 'D5', widthTiles: 3 },
    { id: 'runnel-ford', name: 'Overflow ford', kind: 'ford', from: 'C4', to: 'D4', widthTiles: 3 },
    { id: 'pink-landing-ford', name: 'Pink landing mouth', kind: 'ford', from: 'C3', to: 'C2', widthTiles: 3 },
    { id: 'found-steps-ramp', name: 'Upper temple ramp', kind: 'ramp', from: 'E2', to: 'E1', widthTiles: 4 },
  ],
  starterIncome: [
    {
      id: 'siphon-bay-vitrix',
      kind: 'vitrix',
      coord: 'B5',
      offset: { du: -0.22, dv: 0.2 },
      amount: 2600,
      targetTiles: 10,
      isStarter: true,
    },
    { id: 'cold-green-vitrix', kind: 'vitrix', coord: 'A4', amount: 3400, targetTiles: 12, isStarter: false },
    {
      id: 'back-court-scrap',
      kind: 'scrap',
      coord: 'B4',
      offset: { du: -0.25, dv: -0.25 },
      amount: 1600,
      isStarter: true,
    },
  ],
  factionSpawns: [
    {
      id: 'glassbone-arcology',
      team: 0,
      faction: 'glassbone',
      role: 'player',
      coord: 'C5',
      offset: { du: 0, dv: -0.2 },
      facingYaw: Math.PI,
      movementClasses: ['infantry', 'wheeled', 'tracked', 'hover', 'amphibious', 'air'],
    },
    {
      id: 'index-collectors',
      team: 1,
      faction: 'aurelia',
      role: 'rival',
      coord: 'E2',
      facingYaw: 0,
      movementClasses: ['infantry', 'wheeled'],
    },
  ],
  accessTargets: [
    {
      id: 'rill-bottle-pickup',
      name: 'Rill bottle signal',
      kind: 'pickup',
      coord: 'D4',
      mandatory: true,
      requiredMovementClasses: ['infantry', 'wheeled', 'tracked', 'hover', 'amphibious', 'air'],
    },
    {
      id: 'third-eye-counter',
      name: 'Third Eye pharmacy',
      kind: 'objective',
      coord: 'C2',
      mandatory: true,
      requiredMovementClasses: ['infantry', 'wheeled', 'tracked', 'hover', 'amphibious', 'air'],
    },
    {
      id: 'blue-dose-counter',
      name: 'Blue Dose pharmacy',
      kind: 'objective',
      coord: 'B3',
      mandatory: true,
      requiredMovementClasses: ['infantry', 'wheeled', 'tracked', 'hover', 'amphibious', 'air'],
    },
  ],
  starterBase: {
    spawnId: 'glassbone-arcology',
    anchorCoord: 'C5',
    basePreset: 'yard',
    promisedStructures: ['yard', 'power', 'refinery', 'droidbay'],
    requireSecondPower: true,
    requireReachableDeposit: true,
    harvesterMovementClass: 'wheeled',
    buildRadiusTiles: 22,
  },
  minWalkwayWidthTiles: 2,
};

// =============================================================================
// 4. NEGATIVE TEST FIXTURE — Inaccessible Mandatory Pickup
// =============================================================================
export const INACCESSIBLE_PICKUP_FIXTURE_SPEC: CampaignMapSpec = {
  ...NARROW_STREET_CAMPAIGN_SPEC,
  id: 'campaign_invalid_inaccessible_pickup',
  title: 'Inaccessible Pickup Fixture',
  closedBoundaries: [
    ...NARROW_STREET_CAMPAIGN_SPEC.closedBoundaries,
    { from: 'D1', to: 'E1', kind: 'cliff', thicknessTiles: 3 },
  ],
  accessTargets: [
    ...NARROW_STREET_CAMPAIGN_SPEC.accessTargets,
    {
      id: 'sealed-vial-pickup',
      name: 'Sealed ward medicine vial',
      kind: 'pickup',
      coord: 'E1',
      mandatory: true,
      requiredMovementClasses: ['infantry', 'wheeled'],
    },
  ],
};

/**
 * Playable authored campaign map registry keyed by campaign map ID and mission ID.
 * (Negative validation fixtures are intentionally omitted from the playable registry.)
 */
export const CAMPAIGN_MAP_SPECS: Readonly<Record<string, CampaignMapSpec>> = {
  [NARROW_STREET_CAMPAIGN_SPEC.id]: NARROW_STREET_CAMPAIGN_SPEC,
  'glassbone-01': NARROW_STREET_CAMPAIGN_SPEC,
  [FLOODED_HARBOR_CAMPAIGN_SPEC.id]: FLOODED_HARBOR_CAMPAIGN_SPEC,
  'aurelia-01': FLOODED_HARBOR_CAMPAIGN_SPEC,
  [NIGHT_PHARMACY_BASE_CAMPAIGN_SPEC.id]: NIGHT_PHARMACY_BASE_CAMPAIGN_SPEC,
  'glassbone-02': NIGHT_PHARMACY_BASE_CAMPAIGN_SPEC,
};

export function isCampaignMapId(id: string): boolean {
  return Object.prototype.hasOwnProperty.call(CAMPAIGN_MAP_SPECS, id);
}

export function getCampaignMapSpec(id: string): CampaignMapSpec | undefined {
  return isCampaignMapId(id) ? CAMPAIGN_MAP_SPECS[id] : undefined;
}
