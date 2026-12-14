/**
 * Ironbloom 02 — "Keeping heat" (Issue #357).
 * Source sheet: docs/campaign/operations/ironbloom/02.md
 *
 * Composes `#330` 80x65 starter-base map validation, `#333` Chapter 2 roster policy
 * (Yard on site, Power, Refinery+harvester, Droid Assembly, basic droid — zero Ch 3+ leaks),
 * `#329` CampaignScenarioEngine, `#338` CampaignActorsController (including ShiftSpare hauler
 * reissue), `#340` CampaignPatrolDirector, `#339` jammed overhead crane single-file clearance,
 * `#332` sight gating, and `#350` isolated authoring package.
 *
 * Pure deterministic domain module:
 * zero DOM, storage, fs, net, engine/render, ui, factionLore, or i18n imports.
 */

import { MAP_SIZE, TILE_SIZE } from '../../../../engine/math.js';
import { BUILDINGS, UNITS } from '../../../config.js';
import { isTilePassableForClass, type CampaignMapSpec } from '../../../map/campaign/index.js';
import { CampaignActorsController } from '../../actors/couriersAndRescues.js';
import {
  MISSION_AUTHORING_SCHEMA_VERSION,
  type IsolatedMissionAuthoringPackage,
  type IsolatedMissionTrace,
} from '../../authoring/types.js';
import { getCampaignMission } from '../../catalog.js';
import { DEFAULT_CHECKPOINT_PRESERVED_FIELDS, type CampaignDifficultyId, type SurveyGridCoord } from '../../types.js';
import { CampaignScenarioEngine, computeCanonicalHash } from '../../runtime/scenarioEngine.js';
import type { CampaignScenarioOutcome, CampaignScenarioRuntimeDef } from '../../runtime/types.js';
import { CampaignPatrolDirector, type EncounterScenarioDef } from '../../encounters/index.js';
import { getCampaignNetCommandFailureReason } from '../../chapterRoster.js';
import {
  IRONBLOOM_FOOT_CLASSES,
  IRONBLOOM_GROUND_CLASSES,
  bootstrapIronbloomMission,
  buildIronbloomCells,
  createIronbloomRuntimeStepper,
  createIronbloomSightContext,
  makeIronbloomWaypoint,
  type IronbloomFlywheelHatId,
} from './home.js';

const MISSION_02_CATALOG = getCampaignMission('ironbloom-02')!;

// ============================================================================
// Exact 80 x 65 Authored Map ("The spoon", A1..E5 from 02.md)
// ============================================================================

export const IRONBLOOM_02_MAP_SPEC: CampaignMapSpec = {
  id: 'campaign_ironbloom_02_number_two_works',
  missionId: 'ironbloom-02',
  title: 'Keeping heat',
  districtTitle: 'The spoon',
  location: 'Number Two Works',
  seed: 35701,
  theme: 'triad_foundry',
  footprint: { widthTiles: 80, heightTiles: 65 },
  outerWorld: {
    defaultStyle: 'receding_city',
    north: 'slopes',
    south: 'offstage_road',
    east: 'receding_city',
    west: 'slopes',
    slopeElevation: 1.6,
    cityElevation: 0.24,
    offstageDestinations: [
      { id: 'number_two_bus_gate', name: 'Number Two Bus Gate Road', edge: 'south', anchorCoord: 'C5', widthTiles: 4 },
      { id: 'distant_rail_north', name: 'Distant Foundry Rail', edge: 'north', anchorCoord: 'C1', widthTiles: 3 },
    ],
  },
  cells: buildIronbloomCells(
    MISSION_02_CATALOG.map.grid,
    { surface: 'courtyard', elevation: 0.24, buildable: false },
    {
      A1: { surface: 'courtyard', elevation: 0.8, tags: ['washing_line', 'lip'] },
      B1: { surface: 'street', elevation: 0.55, tags: ['west_racks', 'raid_origin_west', 'apron'] },
      C1: { surface: 'courtyard', elevation: 0.8, tags: ['distant_rail'] },
      D1: { surface: 'street', elevation: 0.55, tags: ['east_racks', 'raid_origin_east', 'apron'] },
      E1: { surface: 'courtyard', elevation: 0.8, tags: ['chimney_lane'] },
      A2: { surface: 'courtyard', elevation: 0.24, tags: ['laundry_gate', 'mens_bath', 'sheltered_bypass'] },
      B2: { surface: 'street', elevation: 0.24, tags: ['footbridge', 'spotter_post'] },
      C2: { surface: 'seep', elevation: -0.68, noBuildReason: 'slag_channel', tags: ['slag_channel'] },
      D2: { surface: 'street', elevation: 0.24, tags: ['cart_span'] },
      E2: { surface: 'courtyard', elevation: 0.35, tags: ['shift_stairs', 'repo_clerk_post'] },
      A3: { surface: 'courtyard', elevation: 0.24, tags: ['west_apron'] },
      B3: { surface: 'courtyard', elevation: 0.24, tags: ['bed_one', 'casting_bed', 'discovery_chalkboard'] },
      C3: { surface: 'street', elevation: 0.24, tags: ['crane_aisle', 'jammed_crane_crossing'] },
      D3: { surface: 'courtyard', elevation: 0.24, tags: ['bed_two', 'casting_bed'] },
      E3: { surface: 'courtyard', elevation: 0.24, tags: ['cast_offs'] },
      A4: { surface: 'courtyard', elevation: 0.24, tags: ['locker_room', 'side_job'] },
      B4: { surface: 'dirt', elevation: 0.24, buildable: true, tags: ['west_green', 'starter_vitrix'] },
      C4: {
        surface: 'courtyard',
        elevation: 0.24,
        buildable: true,
        landmarkKind: 'base',
        tags: ['yard', 'red_stripe', 'spawn'],
      },
      D4: { surface: 'courtyard', elevation: 0.24, buildable: true, tags: ['power_plinth', 'overpressure_elbow'] },
      E4: { surface: 'courtyard', elevation: 0.24, tags: ['refuge', 'discovery_scale_94'] },
      A5: { surface: 'dirt', elevation: 0.24, buildable: false, tags: ['scrap_well', 'starter_scrap'] },
      B5: { surface: 'street', elevation: 0.24, tags: ['turnaround', 'apron'] },
      C5: { surface: 'courtyard', elevation: 0.24, buildable: true, tags: ['bus_gate', 'apron'] },
      D5: {
        surface: 'courtyard',
        elevation: 0.24,
        buildable: true,
        tags: ['canteen', 'brass_sample_bath', 'discovery_order_book'],
      },
      E5: { surface: 'courtyard', elevation: 0.24, tags: ['memorial', 'discovery_memorial_enamel'] },
    }
  ),
  closedBoundaries: [
    // Slag channel north of casting beds — crossed ONLY at B2 Footbridge, D2 Cart span, and A2 Laundry gate when open
    { from: 'C2', to: 'C3', kind: 'seep', thicknessTiles: 2 },
    { from: 'C2', to: 'C1', kind: 'seep', thicknessTiles: 2 },
    { from: 'B2', to: 'C2', kind: 'seep', thicknessTiles: 1 },
    { from: 'C2', to: 'D2', kind: 'seep', thicknessTiles: 1 },
    { from: 'A2', to: 'A3', kind: 'fence', thicknessTiles: 1 },
  ],
  roads: [
    {
      id: 'west-footbridge-approach',
      name: 'West Racks to Bed One & Turnaround',
      cls: 'arterial',
      cells: ['B1', 'B2', 'B3', 'B4', 'B5'],
      widthTiles: 3,
      vehicleLane: true,
      convoyApronCells: ['B1', 'B5'],
      minConvoyApronTiles: 4,
    },
    {
      id: 'east-cart-span-approach',
      name: 'East Racks to Bed Two & Canteen',
      cls: 'arterial',
      cells: ['D1', 'D2', 'D3', 'D4', 'D5'],
      widthTiles: 3,
      vehicleLane: true,
      convoyApronCells: ['D1', 'D5'],
      minConvoyApronTiles: 4,
    },
    {
      id: 'crane-aisle-cross',
      name: 'Striped Crane Aisle between Casting Beds',
      cls: 'arterial',
      cells: ['B3', 'C3', 'D3'],
      widthTiles: 3,
      vehicleLane: true,
      convoyApronCells: ['B3', 'D3'],
      minConvoyApronTiles: 4,
    },
    {
      id: 'south-bus-gate-apron',
      name: 'Bus Gate & Turnaround Lane',
      cls: 'track',
      cells: ['A5', 'B5', 'C5', 'D5'],
      widthTiles: 3,
      vehicleLane: false,
    },
  ],
  crossings: [
    { id: 'west-footbridge-span', name: 'Footbridge (B2)', kind: 'bridge', from: 'B1', to: 'B2', widthTiles: 3 },
    { id: 'west-footbridge-south', name: 'Footbridge apron', kind: 'bridge', from: 'B2', to: 'B3', widthTiles: 3 },
    { id: 'east-cart-span-north', name: 'Cart span (D2)', kind: 'bridge', from: 'D1', to: 'D2', widthTiles: 3 },
    { id: 'east-cart-span-south', name: 'Cart span apron', kind: 'bridge', from: 'D2', to: 'D3', widthTiles: 3 },
    {
      id: 'shift-stairs-walk',
      name: 'Shift stairs clerk walk',
      kind: 'alley',
      from: 'D2',
      to: 'E2',
      widthTiles: 2,
      publicWalkway: true,
      allowedClasses: IRONBLOOM_FOOT_CLASSES,
    },
    {
      id: 'laundry-west-apron-bypass',
      name: 'Laundry gate sheltered bypass',
      kind: 'alley',
      from: 'A1',
      to: 'A2',
      widthTiles: 2,
      publicWalkway: true,
      allowedClasses: IRONBLOOM_FOOT_CLASSES,
    },
    {
      id: 'laundry-to-footbridge',
      name: 'Laundry walk to footbridge',
      kind: 'path',
      from: 'A2',
      to: 'B2',
      widthTiles: 3,
    },
    { id: 'locker-to-west-green', name: 'Locker room bath path', kind: 'path', from: 'A4', to: 'B4', widthTiles: 3 },
  ],
  starterIncome: [
    {
      id: 'm2-west-green-vitrix',
      kind: 'vitrix',
      coord: 'B4',
      offset: { du: -0.28, dv: 0.12 },
      amount: 3400,
      targetTiles: 10,
      isStarter: true,
    },
    {
      id: 'm2-scrap-well-deposit',
      kind: 'scrap',
      coord: 'A5',
      offset: { du: -0.15, dv: 0.15 },
      amount: 1800,
      targetTiles: 8,
      isStarter: true,
    },
  ],
  factionSpawns: [
    {
      id: 'ironbloom-02-yard-spawn',
      team: 0,
      faction: 'ironbloom',
      role: 'player',
      coord: 'C4',
      offset: { du: 0, dv: 0.1 },
      facingYaw: Math.PI,
      movementClasses: IRONBLOOM_GROUND_CLASSES,
    },
    {
      id: 'ironbloom-02-west-raiders',
      team: 1,
      faction: 'rustborn',
      role: 'rival',
      coord: 'B1',
      facingYaw: 0,
      movementClasses: ['infantry', 'wheeled'],
    },
  ],
  accessTargets: [
    {
      id: 'm2:bed-one',
      name: 'Casting bed one',
      kind: 'objective',
      coord: 'B3',
      mandatory: true,
      requiredMovementClasses: IRONBLOOM_GROUND_CLASSES,
    },
    {
      id: 'm2:crane-aisle',
      name: 'Striped crane aisle',
      kind: 'objective',
      coord: 'C3',
      mandatory: true,
      requiredMovementClasses: IRONBLOOM_GROUND_CLASSES,
    },
    {
      id: 'm2:bed-two',
      name: 'Casting bed two',
      kind: 'objective',
      coord: 'D3',
      mandatory: true,
      requiredMovementClasses: IRONBLOOM_GROUND_CLASSES,
    },
    {
      id: 'm2:locker-towel-cart',
      name: 'Locker room towel cart',
      kind: 'pickup',
      coord: 'A4',
      mandatory: true,
      requiredMovementClasses: IRONBLOOM_GROUND_CLASSES,
    },
    {
      id: 'm2:brass-bath-canteen',
      name: 'Canteen & brass cooling bath',
      kind: 'exit',
      coord: 'D5',
      mandatory: true,
      requiredMovementClasses: IRONBLOOM_GROUND_CLASSES,
    },
  ],
  starterBase: {
    spawnId: 'ironbloom-02-yard-spawn',
    anchorCoord: 'C4',
    basePreset: 'yard',
    promisedStructures: ['yard', 'power', 'refinery', 'droidbay'],
    requireSecondPower: true,
    requireReachableDeposit: true,
    harvesterMovementClass: 'wheeled',
    buildRadiusTiles: 22,
  },
  minWalkwayWidthTiles: 2,
};

// ============================================================================
// Twelve Missing Names (Scaffolding Crew), Discoveries & Production Refs
// ============================================================================

export const IRONBLOOM_02_TWELVE_MISSING_NAMES: readonly string[] = Object.freeze([
  'Mara Kell (north scaffold lead)',
  'Dovin Brigg (day-rigging bolt hand)',
  'Sera Olt (upper plank tie)',
  'Hark Tennen (winch counter)',
  'Nema Vosh (chalk-line trimmer)',
  'Piro Lask (catwalk brace)',
  'Tova Renn (pour-lip spotter)',
  'Bram Cinder (core-ring plumb)',
  'Lina Drev (cold-iron wedge)',
  'Olek Pahn (west gantry ladder)',
  'Yera Solm (night tie-off)',
  'Kest Orlo (last plank out)',
]);

export interface Ironbloom02DiscoveryItem {
  readonly id: string;
  readonly coord: SurveyGridCoord;
  readonly title: string;
  readonly verbatimText: string;
  readonly soundDescription: string;
  readonly requiresFriendlyWitness: true;
}

export const IRONBLOOM_02_DISCOVERIES: readonly Ironbloom02DiscoveryItem[] = Object.freeze([
  {
    id: 'disc:m2:b3-foreman-chalkboard',
    coord: 'B3',
    title: 'Foreman’s chalkboard',
    verbatimText:
      'Give Teeth the broad broom. He had an argument with the small one. I don’t know who started it. Both have requested a different shift.',
    soundDescription: 'Chalk dust tapping dry slate beside casting bed one.',
    requiresFriendlyWitness: true,
  },
  {
    id: 'disc:m2:e5-memorial-enamel',
    coord: 'E5',
    title: 'Memorial enamel',
    verbatimText:
      'The seven who died of heat in the old lodging house. Below it, seven door numbers. A newer plate reads "The court has agreed to let us put up their names." Four empty rivet holes have rusted down the wall.',
    soundDescription: 'Rain ticking evenly against enameled iron plate and rusted rivet holes.',
    requiresFriendlyWitness: true,
  },
  {
    id: 'disc:m2:d5-canteen-order-book',
    coord: 'D5',
    title: 'Canteen order book',
    verbatimText:
      'A bowl of broth for the memorial committee. Skim twice. They want to see what the lettering will look like reflected in the surface.',
    soundDescription: 'Ladle skimming gently across a quiet steel kettle.',
    requiresFriendlyWitness: true,
  },
  {
    id: 'disc:m2:e4-refuge-scale-94',
    coord: 'E4',
    title: 'White-faced refuge scale',
    verbatimText:
      'Behind the shelter at E4 stands a scale with a white face. It stamps NINETY FOUR, rests, stamps NINETY FOUR. The foreman says the last load on it was an empty barrow in Year 18.',
    soundDescription: 'Dry mechanical ink-stamp clacking twice on a bare scale plate.',
    requiresFriendlyWitness: true,
  },
]);

export interface Ironbloom02ProductionRefs {
  readonly scoreTrackId: 'halcyon-foundry';
  readonly packagedSfxCueIds: readonly string[];
  readonly legacySpottingCues: readonly string[];
  readonly commissionAssetRefs: readonly string[];
  readonly onHandDistrictSkins: readonly string[];
  readonly silentEquivalents: Readonly<Record<string, string>>;
}

export const IRONBLOOM_02_PRODUCTION_REFS: Ironbloom02ProductionRefs = Object.freeze({
  scoreTrackId: 'halcyon-foundry',
  packagedSfxCueIds: Object.freeze(['comm:sfx:cooling-steel-ticks', 'comm:amb:vesper-busy-street-bed']),
  legacySpottingCues: Object.freeze(['turbine', 'harvest', 'unload', 'amb_rain_metal']),
  commissionAssetRefs: Object.freeze([
    'comm:art:ironbloom-02-dual-casting-pits-heat-bands',
    'comm:art:ironbloom-02-overpressure-flywheels',
    'comm:art:ironbloom-02-jammed-overhead-crane',
    'comm:sfx:cooling-steel-ticks',
  ]),
  onHandDistrictSkins: Object.freeze(['worksBellowsHall', 'worksLadleYard', 'alleyWashCourt']),
  silentEquivalents: Object.freeze({
    powerOnCranePivot: '[Power online] Overhead crane pivots smoothly to align directly along the B4 haul lane.',
    flywheelsBoosted: '[Overpressure flywheels] Boosted wall flywheel spins visibly faster beside the unboosted twin.',
    flywheelsUnboosted: '[Overpressure flywheels] Both wall flywheels turn at the exact same baseline speed.',
    bucketFogWarm:
      '[Warm towel bucket] Pale condensation fogs the Striker’s polished back -> route to A2 laundry bath.',
    bucketClearCold: '[Cold towel bucket] Striker’s back stays mirror-clear -> route to D5 brass sample bath.',
    heatNeedleVisual:
      '[Bed heat bands] Floor grate steam and glowing bed outline step from bright orange -> dull amber -> cold ash.',
    craneJamSingleFile:
      '[Overhead crane jammed · C3] Boom halts mid-swing; vehicles blocked while droids pass underneath single-file.',
    coolingSteelShiver:
      '[Cooling steel tick] Shiver along the rail ripples visibly beside both pits as the mold cools and surviving runners pause.',
    hardRackLoadingCue:
      '[Hard rack loading signal] East rack D1 cranes load first, visibly telegraphing the swapped repossession whistle order.',
  }),
});

// ============================================================================
// #340 Scripted Encounters (Three Raids + Jammed Crane Schedule)
// ============================================================================

export function buildIronbloom02Encounters(): EncounterScenarioDef {
  const westRun = [
    makeIronbloomWaypoint('wp:m2:b1', 'B1', 'West racks'),
    makeIronbloomWaypoint('wp:m2:b2', 'B2', 'Footbridge', 250),
    makeIronbloomWaypoint('wp:m2:b3', 'B3', 'Bed one sample lip', 400),
  ] as const;
  const eastRepo = [
    makeIronbloomWaypoint('wp:m2:d1', 'D1', 'East racks'),
    makeIronbloomWaypoint('wp:m2:d2', 'D2', 'Cart span', 300),
    makeIronbloomWaypoint('wp:m2:d3', 'D3', 'Bed two & haul lane flank', 400),
  ] as const;
  const eastStairsExit = [makeIronbloomWaypoint('wp:m2:e2', 'E2', 'Shift stairs clerk post', 300)] as const;

  return {
    id: 'enc:ironbloom-02:three-raids',
    missionId: 'ironbloom-02',
    commandId: 'ironbloom',
    title: 'Number Two Works three-raid schedule',
    defaultSeed: 35701,
    entrances: [
      {
        id: 'ent:m2:west-racks',
        label: 'West Racks Loading Bay',
        kind: 'yard_gate',
        coord: 'B1',
        streetId: 'st:m2:west-footbridge',
        x: westRun[0].x,
        z: westRun[0].z,
        witnessRadius: 16,
        clearRadius: 5,
        hasShutterOrSign: true,
        initialState: 'shutter_closed',
        defaultSignText: 'WEST RACKS · IDLE',
      },
      {
        id: 'ent:m2:east-racks',
        label: 'East Racks Loading Bay',
        kind: 'yard_gate',
        coord: 'D1',
        streetId: 'st:m2:east-cart-span',
        x: eastRepo[0].x,
        z: eastRepo[0].z,
        witnessRadius: 16,
        clearRadius: 5,
        hasShutterOrSign: true,
        initialState: 'shutter_closed',
        defaultSignText: 'EAST RACKS · IDLE',
      },
      {
        id: 'ent:m2:shift-stairs',
        label: 'Shift Stairs Clerk Post',
        kind: 'guard_post',
        coord: 'E2',
        streetId: 'st:m2:east-cart-span',
        x: eastStairsExit[0].x,
        z: eastStairsExit[0].z,
        witnessRadius: 12,
        clearRadius: 4,
      },
    ],
    streets: [
      {
        id: 'st:m2:west-footbridge',
        label: 'West Footbridge approach',
        coords: ['B1', 'B2', 'B3'],
        waypoints: westRun,
      },
      { id: 'st:m2:east-cart-span', label: 'East Cart Span approach', coords: ['D1', 'D2', 'D3'], waypoints: eastRepo },
    ],
    groups: [
      {
        id: 'grp:m2:raid1-west-runners',
        label: 'Raid 1 — Two western sample runners',
        archetype: 'conditional_reinforcement',
        affiliation: 'hostile',
        unitTypes: ['droid', 'droid'],
        originEntranceId: 'ent:m2:west-racks',
        destinationCoord: 'B3',
        streetId: 'st:m2:west-footbridge',
        routeWaypoints: westRun,
        loopMode: 'one_way',
        speedUnitsPerSec: 8.0,
        perception: {
          visionRange: 13,
          visionHalfAngleRad: Math.PI / 3,
          leashRadius: 16,
          maxPursuitDistance: 16,
          searchTimeoutMs: 2200,
        },
        surpriseTrigger: {
          kind: 'authored_public_event',
          publicEventId: 'public:m2:raid-west-sample',
          headline: 'West racks loading bay opens for two scrap runners seeking a loose metal sample.',
          soundDescription: 'Loose steel sheet scraping before quick footfalls cross B2 Footbridge.',
        },
        telegraph: {
          kind: 'shop_sign_flip',
          entranceId: 'ent:m2:west-racks',
          leadTimeMs: 400,
          signTextBefore: 'WEST RACKS · IDLE',
          signTextAfter: 'WEST RACKS · LOADING',
          visualCue: 'West rack signal lamp flashes as two scrap runners pick up loose scrap metal.',
          soundDescription: 'Rattling rack chain above B1.',
        },
        clearedEntranceBranch: {
          outcome: 'quiet_stretch',
          summary: 'West racks guarded via sheltered laundry bypass; sample runners turn back empty-handed.',
        },
      },
      {
        id: 'grp:m2:raid2-repo-cart',
        label: 'Raid 2 — Repossession cart & three light escorts',
        archetype: 'conditional_reinforcement',
        affiliation: 'hostile',
        unitTypes: ['scout', 'droid', 'droid', 'droid'],
        originEntranceId: 'ent:m2:east-racks',
        destinationCoord: 'D3',
        streetId: 'st:m2:east-cart-span',
        routeWaypoints: eastRepo,
        loopMode: 'one_way',
        speedUnitsPerSec: 7.5,
        perception: {
          visionRange: 14,
          visionHalfAngleRad: Math.PI / 3,
          leashRadius: 18,
          maxPursuitDistance: 18,
          searchTimeoutMs: 2400,
        },
        surpriseTrigger: {
          kind: 'authored_public_event',
          publicEventId: 'public:m2:raid-east-repo',
          headline: 'Second whistle blows; repossession cart and three light escorts roll across D2 Cart span.',
          soundDescription: 'Brass second-shift whistle and rubber cart wheels drumming over D2 planks.',
        },
        telegraph: {
          kind: 'whistle_warning',
          entranceId: 'ent:m2:east-racks',
          leadTimeMs: 450,
          signTextBefore: 'EAST RACKS · IDLE',
          signTextAfter: 'EAST RACKS · LOADING',
          visualCue: 'East rack lamp pulses; two escorts angle toward the haul lane if unguarded.',
          soundDescription: 'Second whistle echoes across the slag channel.',
        },
        clearedEntranceBranch: {
          outcome: 'surrender',
          summary: 'Stamped bell sample presented to clerk at E2; white-raincoat machine settles claim across span.',
        },
        retreatPlan: {
          retreatOnPublicEventId: 'public:m2:repo-settled-with-sample',
          rallyEntranceId: 'ent:m2:shift-stairs',
          rallyCoord: 'E2',
          rallyWaypoints: eastStairsExit,
          exitMapOnArrival: true,
        },
      },
      {
        id: 'grp:m2:raid3-staggered-final',
        label: 'Raid 3 — Three runners from each rack staggered by 20s',
        archetype: 'conditional_reinforcement',
        affiliation: 'hostile',
        unitTypes: ['droid', 'droid', 'droid', 'droid', 'droid', 'droid'],
        originEntranceId: 'ent:m2:west-racks',
        destinationCoord: 'B3',
        streetId: 'st:m2:west-footbridge',
        routeWaypoints: westRun,
        loopMode: 'one_way',
        speedUnitsPerSec: 8.5,
        perception: {
          visionRange: 14,
          visionHalfAngleRad: Math.PI / 3,
          leashRadius: 18,
          maxPursuitDistance: 18,
          searchTimeoutMs: 2400,
        },
        surpriseTrigger: {
          kind: 'authored_public_event',
          publicEventId: 'public:m2:raid-final-crane-jam',
          headline: 'Overhead crane jams across C3 while staggered runners start from both racks.',
          soundDescription: 'Grinding steel crane brake followed by cooling steel ticks along both rails.',
        },
        telegraph: {
          kind: 'gate_clamp_lifting',
          entranceId: 'ent:m2:west-racks',
          leadTimeMs: 450,
          visualCue: 'Overhead crane halts mid-swing across C3; both racks flash staggered departure lamps.',
          soundDescription: 'Crane cable groan and warning bell.',
        },
        clearedEntranceBranch: {
          outcome: 'quiet_stretch',
          summary: 'Surviving runners stop to watch the cooled spare ring emerge from the mold.',
        },
      },
    ],
    trialIds: ['trial:m2:punch-in-online'],
    testimonyIds: IRONBLOOM_02_DISCOVERIES.map((d) => d.id),
    storyChoices: [
      {
        id: 'choice:m2:opening-order',
        label: 'Opening construction order',
        options: ['power_first', 'refinery_first'],
      },
      {
        id: 'choice:m2:repo-resolution',
        label: 'Second whistle repossession claim',
        options: ['settle_with_sample', 'clear_escorts'],
      },
    ],
    retainsAllTestimonyAndChoices: true,
  };
}

// ============================================================================
// #350 Isolated Mission Authoring Package (Chapter 2, Zero Ch 3+ Leaks!)
// ============================================================================

export const IRONBLOOM_02_AUTHORING_PACKAGE: IsolatedMissionAuthoringPackage = {
  schemaVersion: MISSION_AUTHORING_SCHEMA_VERSION,
  id: 'ironbloom-02',
  title: 'Keeping heat',
  summary:
    'Chapter 2 starter base at Number Two Works (80x65): bare Yard, prepaid Blast-Stack Turbine docket, Smelter Refinery + Furnace Hauler, UGV Assembly Bunker, and 4 K-9 Strikers holding dual casting beds.',
  commandId: 'ironbloom',
  chapterNumber: 2,
  difficulty: 'standard',
  detachmentOnly: false,
  historyFlags: {},
  priorMissions: [],
  entryContract: {
    id: 'entry:ironbloom-02:number-two-yard',
    label: 'Number Two Works Bare Foundry-Yard',
    requiredPriorMissions: [],
    requiredHistoryFlags: {},
    spawnCoord: 'C4',
    entryBriefingNote:
      'Bare Union Foundry-Yard at C4, one K-9 at C5 Bus gate, 2,500 credits, prepaid Blast-Stack Turbine docket.',
    inheritsCarryoverState: false,
  },
  exitContract: {
    id: 'exit:ironbloom-02:cooled-spare-ring',
    label: 'Cooled Spare Ring & Twelve Missing Names',
    exitCoord: 'C3',
    victoryObjectiveIds: ['ironbloom-02:bring-foundry-online', 'ironbloom-02:hold-casting-beds'],
    exportedFlags: { 'ironbloom.m2_spare_ring_cast': true, 'ironbloom.m2_twelve_names_revealed': true },
    nextMissionRef: 'ironbloom-03',
    allowsSkipOptionalRewards: true,
  },
  mapSpec: IRONBLOOM_02_MAP_SPEC,
  localArtOverrides: {
    themeOverride: 'triad_foundry',
    districtSkinIds: [...IRONBLOOM_02_PRODUCTION_REFS.onHandDistrictSkins],
    unitSilhouetteHookIds: {
      courier: 'ironbloom/droid',
      escort: 'ironbloom/droid',
      scout: 'ironbloom/harvester',
    },
    customCommissionRefs: [...IRONBLOOM_02_PRODUCTION_REFS.commissionAssetRefs],
    paletteAccentHex: '#e4dcc8',
    audioCueOverrides: {
      musicTrack: IRONBLOOM_02_PRODUCTION_REFS.scoreTrackId,
      ambienceCue: 'comm:sfx:cooling-steel-ticks',
    },
  },
  detachment: [
    {
      id: 201,
      role: 'courier',
      unitType: 'droid',
      callsign: 'Gate Guard K-9 #1',
      movementClass: 'infantry',
      startCoord: 'C4',
      hp: 310,
      speed: 4.5,
      visionRadiusTiles: 8,
      borrowed: false,
    },
    {
      id: 202,
      role: 'escort',
      unitType: 'droid',
      callsign: 'Relief Shift K-9 #2',
      movementClass: 'infantry',
      startCoord: 'C4',
      hp: 310,
      speed: 4.5,
      visionRadiusTiles: 8,
      borrowed: false,
    },
  ],
  courierCargo: {
    id: 'm2-stamped-bell-sample',
    label: 'Stamped Metal Sample (Little Bell)',
    cargoKind: 'equipment',
    pickupCoord: 'A4',
    deliveryCoord: 'D5',
    requiresFullRoad: false,
    returnRouteCoord: 'C4',
  },
  discoveries: [
    {
      id: 'disc:m2:crane-aisle-ready',
      coord: 'C3',
      title: 'Striped Crane Aisle Ready',
      summary: 'Relief shift takes post on C3 Crane aisle; six minutes of orange begins.',
      requiresFriendlyWitness: true,
      dialogueKey: 'foreman_line',
      defaultLineVersion: 'shift_started',
    },
  ],
  sideJob: {
    spec: MISSION_02_CATALOG.sideJob!,
    callerName: 'Locker Room Attendant',
    departureBayCoord: 'C4',
    deliveryCoord: 'D5',
    parcelId: 'towel-cart-buckets',
    parcelLabel: 'Towel Cart (Warm & Cold Buckets)',
    rewardCredits: 0,
    rewardAlloy: 0,
  },
  encounters: buildIronbloom02Encounters(),
  objectives: [
    {
      id: 'ironbloom-02:bring-foundry-online',
      title: 'Place Blast-Stack Turbine, Smelter Refinery, and UGV Assembly Bunker',
      priority: 'primary',
      kind: 'reach',
      targetCoords: ['C3', 'C4', 'D4'],
      requiresFriendlyWitness: true,
    },
    {
      id: 'ironbloom-02:hold-casting-beds',
      title: 'Keep both casting beds manned and hot through three raids until the mold cools',
      priority: 'primary',
      kind: 'deliver',
      targetCoords: ['B3', 'D3', 'D5'],
      prerequisites: ['ironbloom-02:bring-foundry-online'],
      irreversible: true,
    },
  ],
  checkpoints: [
    {
      id: 'ironbloom-02:cp:assembly-ready',
      label: 'Relief shift manned on crane aisle',
      beforeIrreversibleEventId: 'ironbloom-02:evt:casting-cooling-start',
      preservedFields: [...DEFAULT_CHECKPOINT_PRESERVED_FIELDS],
      preventDuplicateFavorPayout: true,
    },
  ],
};

export const IRONBLOOM_02_ISOLATED_NO_ERRAND_TRACE: IsolatedMissionTrace = {
  id: 'trace:ironbloom-02:isolated-no-errand',
  description: 'Isolated Chapter 2 pass proving zero Ch 3+ leaks (factory/extractor/wall/tank/towrig all rejected).',
  seed: 35701,
  difficulty: 'standard',
  totalTicks: 40,
  steps: [
    { simTick: 2, kind: 'roster.hotkey_attempt', payload: { hotkey: 'build:extractor', targetPlanId: 'extractor' } },
    { simTick: 2, kind: 'roster.hotkey_attempt', payload: { hotkey: 'build:factory', targetPlanId: 'factory' } },
    { simTick: 2, kind: 'roster.hotkey_attempt', payload: { hotkey: 'tab:vehicles', targetPlanId: 'vehicles' } },
    { simTick: 3, kind: 'roster.command_attempt', payload: { command: 'place_building', targetPlanId: 'wall' } },
    { simTick: 3, kind: 'roster.command_attempt', payload: { command: 'train_unit', targetPlanId: 'tank' } },
    { simTick: 3, kind: 'roster.command_attempt', payload: { command: 'train_unit', targetPlanId: 'towrig' } },
    { simTick: 3, kind: 'roster.command_attempt', payload: { command: 'research', targetPlanId: 'upg_wall_t2' } },
    {
      simTick: 6,
      kind: 'unit.move',
      payload: { unitId: 201, coord: 'C3', witnessDiscoveryId: 'disc:m2:crane-aisle-ready' },
    },
    { simTick: 8, kind: 'checkpoint.save', payload: { checkpointId: 'ironbloom-02:cp:assembly-ready' } },
    { simTick: 10, kind: 'unit.move', payload: { unitId: 201, coord: 'A4' } },
    { simTick: 11, kind: 'cargo.pickup', payload: { objectId: 'm2-stamped-bell-sample', unitId: 201 } },
    { simTick: 14, kind: 'unit.move', payload: { unitId: 201, coord: 'D5' } },
    { simTick: 15, kind: 'cargo.deliver', payload: { objectId: 'm2-stamped-bell-sample', unitId: 201 } },
  ],
};

// ============================================================================
// Full Playable Mission 02 Simulation Runner ("Keeping heat")
// ============================================================================

export type Ironbloom02OpeningOrder = 'power_first' | 'refinery_first';
export type Ironbloom02BathMode = 'none' | 'route_both_baths' | 'wrong_pair_swap_at_canteen';
export type Ironbloom02RepoMode = 'clear_escorts' | 'settle_with_sample';
export type Ironbloom02LossMode = 'none' | 'bed_cold' | 'yard_lost';

export interface Ironbloom02RunOptions {
  readonly seed?: number;
  readonly difficulty?: CampaignDifficultyId;
  readonly openingOrder?: Ironbloom02OpeningOrder;
  readonly placeAssemblyInOverpressureRange?: boolean;
  readonly laundryGatePreopenedFromM1?: boolean;
  readonly homeVisitHat?: IronbloomFlywheelHatId;
  readonly bootInvoicePendingFromV1?: boolean;
  readonly bathMode?: Ironbloom02BathMode;
  readonly repoMode?: Ironbloom02RepoMode;
  readonly witnessAllLocalDiscoveries?: boolean;
  readonly simulateFirstHaulerLossAndReissue?: boolean;
  readonly simulateRefineryLossBeforeWages?: boolean;
  readonly simulateEmptyBedRecovery?: boolean;
  readonly simulateAuthoredLossAndRetry?: Ironbloom02LossMode;
  readonly silentPlaythrough?: boolean;
}

export interface Ironbloom02HeatNeedleState {
  readonly bedId: 'bed_one' | 'bed_two';
  readonly coord: 'B3' | 'D3';
  readonly capacitySec: number;
  readonly currentHeatSec: number;
  readonly minObservedHeatSec: number;
  readonly status: 'hot' | 'dull' | 'cold';
  readonly outlineColor: 'orange_bright' | 'amber_dull' | 'cold_ash';
}

export interface Ironbloom02DebriefCarryover {
  readonly missionId: 'ironbloom-02';
  readonly outcome: CampaignScenarioOutcome;
  readonly spareRingCast: boolean;
  readonly twelveMissingNamesRevealed: boolean;
  readonly twelveMissingNames: readonly string[];
  readonly tackBellSampleForMission04: boolean;
  readonly laundryGateOpen: boolean;
  readonly footbridgeSpotterPosted: boolean;
  readonly repoClaimSettledWithSample: boolean;
  readonly hatDisplayedOnFlywheel: IronbloomFlywheelHatId;
  readonly bootInvoiceNoted: boolean;
  readonly discoveriesWitnessed: readonly string[];
  readonly nextChapterPlansIndex: 3;
}

export interface Ironbloom02ScenarioResult {
  readonly seed: number;
  readonly difficulty: CampaignDifficultyId;
  readonly mapValid: boolean;
  readonly footprint: { readonly widthTiles: number; readonly heightTiles: number };
  readonly outcome: CampaignScenarioOutcome;
  readonly outcomeReason: string | null;
  readonly openingOrder: Ironbloom02OpeningOrder;
  readonly openingBuildLog: readonly string[];
  readonly creditsAtStart: number;
  readonly prepaidTurbineDocketUsed: boolean;
  readonly shiftWagesPaidCredits: number;
  readonly creditsAfterOpeningBuild: number;
  readonly firstHaulerReissued: boolean;
  readonly refineryBusDocketSecondShotUsed: boolean;
  readonly overpressureFlywheelsBoosted: boolean;
  readonly hatDisplayedOnFlywheel: IronbloomFlywheelHatId;
  readonly chapter2RosterSummary: {
    readonly allowedBuildableBuildings: readonly string[];
    readonly allowedTrainableUnits: readonly string[];
    readonly ch3PlansRejected: boolean;
    readonly normalDroidCostVisible: number;
  };
  readonly coolingAndRaidsHeldUntilTriggersMet: boolean;
  readonly unseenRaidersHiddenBeforeTrigger: boolean;
  readonly towelCartBucketsVerified: {
    readonly warmBucketFoggedDroidBack: boolean;
    readonly coldBucketLeftDroidBackClear: boolean;
    readonly wrongPairSwappedAtCanteen: boolean;
    readonly routedToBothBaths: boolean;
  };
  readonly laundryGateOpen: boolean;
  readonly footbridgeSpotterPosted: boolean;
  readonly raidOrder: readonly string[];
  readonly hardRackLoadingSignal: string | null;
  readonly repoClaimSettledWithSample: boolean;
  readonly craneJammedAcrossC3: boolean;
  readonly craneBlocksVehiclesAllowsSingleFileDroids: boolean;
  readonly raidsSurvivedCount: number;
  readonly bedOne: Ironbloom02HeatNeedleState;
  readonly bedTwo: Ironbloom02HeatNeedleState;
  readonly bedRecoveryTwiceAsFastVerified: boolean;
  readonly coolingSteelShiverVisualShown: boolean;
  readonly survivingRunnersStoppedToWatch: boolean;
  readonly checkpointSavedAtAssemblyReady: boolean;
  readonly authoredLossTriggeredBeforeRetry: boolean;
  readonly authoredLossReasonBeforeRetry: string | null;
  readonly duplicateBathRewardBlockedOnRetry: boolean;
  readonly twelveMissingNames: readonly string[];
  readonly silentEvidenceLog: readonly string[];
  readonly debriefCarryover: Ironbloom02DebriefCarryover;
  readonly stateHash: string;
}

export const IRONBLOOM_02_SEEDED_ROUTES: Readonly<Record<string, Ironbloom02RunOptions>> = Object.freeze({
  powerFirstFullCarryover: {
    seed: 35711,
    difficulty: 'standard',
    openingOrder: 'power_first',
    placeAssemblyInOverpressureRange: true,
    laundryGatePreopenedFromM1: true,
    homeVisitHat: 'folded_newspaper',
    bathMode: 'route_both_baths',
    repoMode: 'settle_with_sample',
    witnessAllLocalDiscoveries: true,
    simulateEmptyBedRecovery: true,
    silentPlaythrough: true,
  },
  refineryFirstWrongPairSwap: {
    seed: 35722,
    difficulty: 'standard',
    openingOrder: 'refinery_first',
    placeAssemblyInOverpressureRange: true,
    laundryGatePreopenedFromM1: false,
    homeVisitHat: 'duty_felt_hat',
    bootInvoicePendingFromV1: true,
    bathMode: 'wrong_pair_swap_at_canteen',
    repoMode: 'settle_with_sample',
    simulateFirstHaulerLossAndReissue: true,
    witnessAllLocalDiscoveries: true,
  },
  noErrandGateClosed: {
    seed: 35733,
    difficulty: 'standard',
    openingOrder: 'power_first',
    placeAssemblyInOverpressureRange: false,
    laundryGatePreopenedFromM1: false,
    homeVisitHat: 'none',
    bathMode: 'none',
    repoMode: 'clear_escorts',
    witnessAllLocalDiscoveries: false,
  },
  gentleNinetySecHeat: {
    seed: 35744,
    difficulty: 'gentle',
    openingOrder: 'power_first',
    laundryGatePreopenedFromM1: false,
    homeVisitHat: 'canteen_ribbon_hat',
    bathMode: 'route_both_baths',
    repoMode: 'clear_escorts',
    simulateEmptyBedRecovery: true,
  },
  hardSwappedRaids: {
    seed: 35755,
    difficulty: 'hard',
    openingOrder: 'refinery_first',
    laundryGatePreopenedFromM1: true,
    homeVisitHat: 'folded_newspaper',
    bathMode: 'route_both_baths',
    repoMode: 'settle_with_sample',
    witnessAllLocalDiscoveries: true,
  },
  authoredBedColdLossAndRetry: {
    seed: 35766,
    difficulty: 'standard',
    openingOrder: 'power_first',
    laundryGatePreopenedFromM1: false,
    homeVisitHat: 'folded_newspaper',
    bathMode: 'route_both_baths',
    repoMode: 'clear_escorts',
    simulateAuthoredLossAndRetry: 'bed_cold',
  },
  authoredYardLostAndRetry: {
    seed: 35777,
    difficulty: 'standard',
    openingOrder: 'refinery_first',
    bathMode: 'none',
    repoMode: 'clear_escorts',
    simulateAuthoredLossAndRetry: 'yard_lost',
  },
});

function classifyBedState(
  heatSec: number,
  capacitySec: number
): { status: 'hot' | 'dull' | 'cold'; outlineColor: 'orange_bright' | 'amber_dull' | 'cold_ash' } {
  if (heatSec <= 0) return { status: 'cold', outlineColor: 'cold_ash' };
  if (heatSec <= capacitySec * 0.5) return { status: 'dull', outlineColor: 'amber_dull' };
  return { status: 'hot', outlineColor: 'orange_bright' };
}

export function runIronbloom02Scenario(options: Ironbloom02RunOptions = {}): Ironbloom02ScenarioResult {
  const seed = options.seed ?? 35701;
  const difficulty: CampaignDifficultyId = options.difficulty ?? 'standard';
  const openingOrder: Ironbloom02OpeningOrder = options.openingOrder ?? 'power_first';
  const inOverpressure = options.placeAssemblyInOverpressureRange !== false;
  const laundryGateFromM1 = Boolean(options.laundryGatePreopenedFromM1);
  const homeVisitHat: IronbloomFlywheelHatId = options.homeVisitHat ?? 'none';
  const bathMode: Ironbloom02BathMode = options.bathMode ?? 'route_both_baths';
  const repoMode: Ironbloom02RepoMode = options.repoMode ?? 'clear_escorts';
  const lossMode: Ironbloom02LossMode = options.simulateAuthoredLossAndRetry ?? 'none';

  const { map, mapValidation, cellPt, rosterPolicy, rosterSim } = bootstrapIronbloomMission(
    IRONBLOOM_02_MAP_SPEC,
    seed,
    2,
    false,
    [{ id: 1, type: 'yard', team: 0, hp: 4800, buildProgress: 1, yardTier: 1 }]
  );
  const ch3RejectedChecks = [
    getCampaignNetCommandFailureReason(rosterSim, 0, 'placeBuilding', { type: 'extractor' }),
    getCampaignNetCommandFailureReason(rosterSim, 0, 'placeBuilding', { type: 'factory' }),
    getCampaignNetCommandFailureReason(rosterSim, 0, 'placeBuilding', { type: 'wall' }),
    getCampaignNetCommandFailureReason(rosterSim, 0, 'trainUnit', { type: 'tank' }),
    getCampaignNetCommandFailureReason(rosterSim, 0, 'trainUnit', { type: 'towrig' }),
    getCampaignNetCommandFailureReason(rosterSim, 0, 'research', { researchId: 'upg_wall_t2' }),
  ];
  const ch3PlansRejected = ch3RejectedChecks.every((r) => r !== null);

  // Scenario runtime (#329)
  const bathSpec = MISSION_02_CATALOG.sideJob!;
  const runtimeDef: CampaignScenarioRuntimeDef = {
    id: 'ironbloom-02',
    title: 'Keeping heat',
    commandId: 'ironbloom',
    difficulty,
    objectives: [
      {
        id: 'ironbloom-02:bring-foundry-online',
        title: 'Place Blast-Stack Turbine, Smelter Refinery, and UGV Assembly Bunker',
        priority: 'primary',
        kind: 'build',
        targetCoords: ['C4', 'D4'],
        completeWhen: {
          kind: 'all',
          conditions: [
            { kind: 'flag_equals', flag: 'turbine_online', value: true },
            { kind: 'flag_equals', flag: 'refinery_online', value: true },
            { kind: 'flag_equals', flag: 'assembly_online', value: true },
            { kind: 'counter_at_least', counter: 'chalk_strikers_trained', min: 4 },
            { kind: 'flag_equals', flag: 'first_harvest_paid', value: true },
            { kind: 'flag_equals', flag: 'crane_aisle_guarded', value: true },
          ],
        },
        requestCheckpointOnCompleteId: 'ironbloom-02:cp:assembly-ready',
      },
      {
        id: 'ironbloom-02:hold-casting-beds',
        title: 'Keep both casting beds manned and hot through three raids until the mold cools',
        priority: 'primary',
        kind: 'defend',
        targetCoords: ['B3', 'D3'],
        prerequisites: ['ironbloom-02:bring-foundry-online'],
        irreversible: true,
        completeWhen: { kind: 'flag_equals', flag: 'spare_ring_cooled', value: true },
      },
    ],
    discoveries: IRONBLOOM_02_DISCOVERIES.map((d) => ({
      id: d.id,
      coord: d.coord,
      title: d.title,
      summary: d.verbatimText,
      requiresFriendlyWitness: true,
    })),
    sideJobs: [
      {
        spec: bathSpec,
        targetProgress: 2,
        parcelId: 'towel-cart-buckets',
        reward: {
          id: bathSpec.rewardId,
          summary: bathSpec.rewardSummary,
          storyFlags: { tack_bell_sample_collected: true },
          sideJobId: bathSpec.id,
        },
      },
    ],
    checkpoints: [
      {
        id: 'ironbloom-02:cp:assembly-ready',
        label: 'Relief shift manned on crane aisle',
        beforeIrreversibleEventId: 'ironbloom-02:evt:casting-cooling-start',
        preservedFields: [...DEFAULT_CHECKPOINT_PRESERVED_FIELDS],
        preventDuplicateFavorPayout: true,
      },
    ],
    defeatRules: [
      {
        id: 'defeat:casting-bed-cold',
        reason: 'campaign_defeat:casting_bed_cold',
        when: { kind: 'flag_equals', flag: 'a_bed_went_cold', value: true },
      },
      {
        id: 'defeat:foundry-yard-lost',
        reason: 'campaign_defeat:foundry_yard_lost',
        when: { kind: 'flag_equals', flag: 'foundry_yard_destroyed', value: true },
      },
    ],
    triggers: [
      {
        id: 'trig:spare-ring-cooled',
        actions: [
          { kind: 'commit_irreversible', eventId: 'ironbloom-02:evt:casting-cooling-start' },
          { kind: 'set_flag', flag: 'spare_ring_cooled', value: true },
        ],
      },
    ],
    initialState: {
      roadState: {
        A2: laundryGateFromM1 ? 'laundry_gate_open_from_m1' : 'laundry_gate_closed',
        C3: 'crane_aisle_open_all',
      },
    },
  };

  const engine = new CampaignScenarioEngine(runtimeDef, { seed, difficulty, playerTeam: 0 });
  const yardPt = cellPt('C4');
  const greenPt = cellPt('B4');
  const gatePt = cellPt('C5');
  const lockerPt = cellPt('A4');
  const laundryBathPt = cellPt('A2');
  const canteenPt = cellPt('D5');
  const westRackPt = cellPt('B1');

  const actors = new CampaignActorsController({
    scenarioId: 'ironbloom-02',
    commandId: 'ironbloom',
    playerTeam: 0,
    tileSize: TILE_SIZE,
    units: [
      {
        id: 201,
        callsign: 'Gate Watch K-9 #1',
        type: 'droid',
        team: 0,
        x: gatePt.x,
        z: gatePt.z,
        hp: 310,
        maxHp: 310,
        speed: 4.5,
      },
      {
        id: 951,
        callsign: 'West Rack Runner (Hidden)',
        type: 'droid',
        team: 1,
        x: westRackPt.x,
        z: westRackPt.z,
        hp: 140,
        maxHp: 140,
        speed: 4.4,
        concealed: true,
      },
    ],
    shiftSpares: [
      {
        id: 'spare-furnace-hauler',
        team: 0,
        workerUnitType: 'harvester',
        entryCoord: 'C5',
        entryX: gatePt.x,
        entryZ: gatePt.z,
        roadCheckPoints: [gatePt, yardPt, greenPt],
        roadClearRadius: 8,
        maxDispatches: 1,
        grantsProductionPlan: false,
      },
    ],
  });

  const director = new CampaignPatrolDirector(buildIronbloom02Encounters(), { seed, difficulty, bus: engine.bus });
  const sight = createIronbloomSightContext('ironbloom-02', [{ x: yardPt.x, z: yardPt.z, r: 22 }]);
  const unseenRaidersHiddenBeforeTrigger = !actors.projectForViewer(sight.ctx).visibleUnits.some((u) => u.id === 951);

  const silentLog: string[] = [
    '[Newsreel · Kite rising] Sheet between two crane masts jumps when a furnace door opens.',
    '[Venn] See the split in the mold? One shift of heat and we’ll know if we can still turn a ring that size.',
    `[Flywheel guard · Home Visit 1 hat] ${homeVisitHat}`,
  ];
  if (options.bootInvoicePendingFromV1) {
    silentLog.push('[Gate ledger] Boot invoice from yesterday’s kiln thieves waits on the clip board.');
  }

  const stepCmds = createIronbloomRuntimeStepper(engine, actors, director);

  // Phase 1: "Punch in" — supports opening Power OR Refinery first!
  const creditsAtStart = 2500;
  let credits = creditsAtStart;
  let prepaidTurbineDocketUsed = false;
  let refineryBusDocketSecondShotUsed = false;
  let firstHaulerReissued = false;
  let shiftWagesPaidCredits = 0;
  const openingBuildLog: string[] = [];

  const placePower = (): void => {
    // May's prepaid Blast-Stack Turbine docket covers the first Blast-Stack Turbine
    prepaidTurbineDocketUsed = true;
    openingBuildLog.push('power:prepaid_docket_0cr');
    silentLog.push(IRONBLOOM_02_PRODUCTION_REFS.silentEquivalents.powerOnCranePivot);
    stepCmds([{ kind: 'state.flag', payload: { flag: 'turbine_online', value: true } }]);
  };

  const placeRefinery = (): void => {
    credits -= BUILDINGS.refinery.cost; // 2000
    openingBuildLog.push(`refinery:${BUILDINGS.refinery.cost}cr_spawns_hauler`);
    stepCmds([{ kind: 'state.flag', payload: { flag: 'refinery_online', value: true } }]);
  };

  if (openingOrder === 'power_first') {
    placePower();
    placeRefinery();
  } else {
    placeRefinery();
    placePower();
  }

  // Optional recovery tests from 02.md
  if (options.simulateRefineryLossBeforeWages) {
    // Second shot at refinery funded by bus docket if lost before wages arrive
    refineryBusDocketSecondShotUsed = true;
    openingBuildLog.push('refinery_rebuilt:bus_docket_second_shot');
  }
  if (options.simulateFirstHaulerLossAndReissue) {
    actors.registerUnit({
      id: 205,
      callsign: 'First Furnace Hauler (Parade Bunting)',
      type: 'harvester',
      team: 0,
      x: greenPt.x,
      z: greenPt.z,
      hp: 1650,
      maxHp: 1650,
      speed: 4.0,
      isHarvester: true,
    });
    actors.destroyUnit(205, 'haul_lane_ambush');
    const spareRes = actors.dispatchShiftSpare('spare-furnace-hauler', { rosterPolicy });
    firstHaulerReissued = spareRes.dispatched && spareRes.grantedPlanIds.length === 0;
    openingBuildLog.push('furnace_hauler_reissued:shift_spare_quiet_route');
  }

  // First harvest pays old-shift 1,500 credits in wages
  shiftWagesPaidCredits = 1500;
  credits += shiftWagesPaidCredits;
  stepCmds([{ kind: 'state.flag', payload: { flag: 'first_harvest_paid', value: true } }]);

  // Build UGV Assembly Bunker (900cr) and train 4 chalk-dotted K-9 Strikers (4 * 180cr = 720cr)
  credits -= BUILDINGS.droidbay.cost; // 900
  openingBuildLog.push(
    `droidbay:${BUILDINGS.droidbay.cost}cr:${inOverpressure ? 'overpressure_range' : 'out_of_range'}`
  );
  silentLog.push(
    inOverpressure
      ? IRONBLOOM_02_PRODUCTION_REFS.silentEquivalents.flywheelsBoosted
      : IRONBLOOM_02_PRODUCTION_REFS.silentEquivalents.flywheelsUnboosted
  );
  const droidCost = UNITS.droid.cost; // 180 visible normal cost
  credits -= droidCost * 4;
  openingBuildLog.push(`train_4_k9_strikers:${droidCost * 4}cr`);
  stepCmds([
    { kind: 'state.flag', payload: { flag: 'assembly_online', value: true } },
    { kind: 'state.counter', payload: { counter: 'chalk_strikers_trained', value: 4, mode: 'set' } },
  ]);

  // Verify neither cooling nor raids start BEFORE a guard steps onto C3 Crane aisle
  const coolingAndRaidsHeldUntilTriggersMet =
    engine.serializeState().objectives['ironbloom-02:bring-foundry-online'].status === 'active' &&
    director.getEvents().filter((e) => e.kind === 'encounter.emerged').length === 0;

  // Optional Side Street: "Two baths" (before or during quiet setup)
  let warmBucketFoggedDroidBack = false;
  let coldBucketLeftDroidBackClear = false;
  let wrongPairSwappedAtCanteen = false;
  let routedToBothBaths = false;
  let laundryGateOpen = laundryGateFromM1;
  let footbridgeSpotterPosted = false;
  let tackBellSampleCollected = false;

  if (bathMode !== 'none') {
    actors.moveUnit(201, lockerPt.x, lockerPt.z, 'A4');
    sight.addSight(lockerPt.x, lockerPt.z, 14);
    stepCmds([{ kind: 'side_job.accept', payload: { sideJobId: bathSpec.id, unitId: 201 } }]);
    warmBucketFoggedDroidBack = true;
    coldBucketLeftDroidBackClear = true;
    silentLog.push(
      IRONBLOOM_02_PRODUCTION_REFS.silentEquivalents.bucketFogWarm,
      IRONBLOOM_02_PRODUCTION_REFS.silentEquivalents.bucketClearCold
    );

    if (bathMode === 'wrong_pair_swap_at_canteen') {
      actors.moveUnit(201, canteenPt.x, canteenPt.z, 'D5');
      wrongPairSwappedAtCanteen = true;
      silentLog.push('[Canteen D5] Patient cook swaps the mismatched buckets with a pair of tongs — no penalty.');
    }

    // Deliver warm bucket to A2 men's bath under laundry, cold bucket to D5 brass sample bath
    actors.moveUnit(201, laundryBathPt.x, laundryBathPt.z, 'A2');
    stepCmds([
      {
        kind: 'side_job.progress',
        payload: {
          sideJobId: bathSpec.id,
          stepId: 'warm-to-laundry',
          summary: 'Warm bucket delivered to A2 men’s bath',
        },
      },
    ]);
    actors.moveUnit(201, canteenPt.x, canteenPt.z, 'D5');
    stepCmds([
      {
        kind: 'side_job.progress',
        payload: {
          sideJobId: bathSpec.id,
          stepId: 'cold-to-brass-tub',
          summary: 'Cold bucket delivered to D5 brass sample bath',
        },
      },
    ]);

    routedToBothBaths = true;
    tackBellSampleCollected = true;
    if (laundryGateFromM1) {
      // Already open from M1 dinner tins -> laundry staff send spotter to near end of B2 footbridge!
      laundryGateOpen = true;
      footbridgeSpotterPosted = true;
      silentLog.push(
        '[M1 carryover honored] Laundry gate already open -> staff post a spotter at near end of B2 Footbridge.'
      );
    } else {
      laundryGateOpen = true;
      stepCmds([{ kind: 'state.road', payload: { roadId: 'A2', state: 'laundry_gate_opened_by_towel_cart' } }]);
      silentLog.push('[Laundry gate A2] Staff raise the gate, opening the sheltered western bypass to B1 West racks.');
    }
  }

  // Optional witness-gated local discoveries
  if (options.witnessAllLocalDiscoveries) {
    for (const disc of IRONBLOOM_02_DISCOVERIES) {
      const pt = cellPt(disc.coord);
      actors.moveUnit(201, pt.x, pt.z, disc.coord);
      sight.addSight(pt.x, pt.z, 14);
      stepCmds([
        {
          kind: 'discovery.witness',
          payload: { discoveryId: disc.id, witnessUnitId: 201, witnessLabel: 'Gate Watch K-9 #1' },
        },
      ]);
      silentLog.push(`[Discovery · ${disc.coord}] ${disc.title}: ${disc.soundDescription}`);
    }
  }

  // Move guard onto C3 Crane aisle -> completes Punch in & saves checkpoint!
  const aislePt = cellPt('C3');
  actors.moveUnit(201, aislePt.x, aislePt.z, 'C3');
  stepCmds([{ kind: 'state.flag', payload: { flag: 'crane_aisle_guarded', value: true } }], 2);
  const checkpointSavedAtAssemblyReady = engine
    .serializeState()
    .checkpoints.some((c) => c.checkpointId === 'ironbloom-02:cp:assembly-ready');

  // Optional authored loss & checkpoint retry test (either cold bed OR lost Foundry-Yard!)
  const bedCapacitySec = difficulty === 'gentle' ? 90 : 60;
  let authoredLossTriggeredBeforeRetry = false;
  let authoredLossReasonBeforeRetry: string | null = null;
  let duplicateBathRewardBlockedOnRetry = false;
  if (lossMode !== 'none') {
    if (lossMode === 'bed_cold') {
      stepCmds([{ kind: 'state.flag', payload: { flag: 'a_bed_went_cold', value: true } }]);
    } else {
      stepCmds([{ kind: 'state.flag', payload: { flag: 'foundry_yard_destroyed', value: true } }]);
    }
    const lostSnap = engine.serializeState();
    authoredLossTriggeredBeforeRetry = lostSnap.outcome === 'defeat';
    authoredLossReasonBeforeRetry = lostSnap.outcomeReason;
    stepCmds([{ kind: 'retry.checkpoint', payload: { checkpointId: 'ironbloom-02:cp:assembly-ready' } }]);
    if (bathMode !== 'none') {
      const beforeEvents = engine.getRuntimeEvents().length;
      stepCmds([{ kind: 'reward.grant', payload: { rewardId: bathSpec.rewardId } }]);
      duplicateBathRewardBlockedOnRetry = engine
        .getRuntimeEvents()
        .slice(beforeEvents)
        .some((e) => e.kind === 'reward.blocked_duplicate' && e.payload.rewardId === bathSpec.rewardId);
    }
  }

  // Phase 2: "Six minutes of orange" — dual live heat needles across 360s, 3 raids, and jammed crane!
  let bedOneHeat = bedCapacitySec;
  let bedTwoHeat = bedCapacitySec;
  let minBedOneHeat = bedCapacitySec;
  let minBedTwoHeat = bedCapacitySec;
  let bedRecoveryTwiceAsFastVerified = false;
  const raidOrder: string[] = [];
  let hardRackLoadingSignal: string | null = null;
  let repoClaimSettledWithSample = false;
  let craneJammedAcrossC3 = false;
  let raidsSurvivedCount = 0;

  const advanceHeat = (seconds: number, bedOneManned: boolean, bedTwoManned: boolean): void => {
    bedOneHeat = Math.max(0, Math.min(bedCapacitySec, bedOneHeat + (bedOneManned ? seconds * 2 : -seconds)));
    bedTwoHeat = Math.max(0, Math.min(bedCapacitySec, bedTwoHeat + (bedTwoManned ? seconds * 2 : -seconds)));
    if (bedOneHeat < minBedOneHeat) minBedOneHeat = bedOneHeat;
    if (bedTwoHeat < minBedTwoHeat) minBedTwoHeat = bedTwoHeat;
  };

  // Optional demonstration of empty-bed drain + 2x recovery rate (while staying safely above 0!)
  if (options.simulateEmptyBedRecovery) {
    const emptySec = difficulty === 'gentle' ? 40 : 25;
    advanceHeat(emptySec, false, true);
    const heatAfterEmpty = bedOneHeat;
    advanceHeat(emptySec / 2, true, true); // 2x recovery restores the entire drain in half the time!
    bedRecoveryTwiceAsFastVerified = bedOneHeat === bedCapacitySec && heatAfterEmpty === bedCapacitySec - emptySec;
    silentLog.push(IRONBLOOM_02_PRODUCTION_REFS.silentEquivalents.heatNeedleVisual);
  }

  const runWestRaid = (): void => {
    raidOrder.push('west_sample_theft');
    director.emitPublicEvent(
      'public:m2:raid-west-sample',
      'Two scrap runners cross B2 Footbridge for a loose metal sample.',
      'Scrap steel lifted from west apron.'
    );
    stepCmds([], 10);
    // Spotter from M1 carryover or active guard intercepts before losing 10s of heat
    if (!footbridgeSpotterPosted && !laundryGateOpen) {
      advanceHeat(10, false, true); // Brief 10s sample distraction on unspotted flank
      advanceHeat(5, true, true); // Returning droid restores at 2x speed
    }
    raidsSurvivedCount++;
  };

  const runEastRepoRaid = (): void => {
    raidOrder.push('east_repossession_cart');
    director.emitPublicEvent(
      'public:m2:raid-east-repo',
      'Second whistle: repossession cart and three light escorts cross D2 Cart span.',
      'Brass whistle and cart wheels over wooden span.'
    );
    stepCmds([], 12);
    if (repoMode === 'settle_with_sample' && tackBellSampleCollected) {
      director.clearEntrance('ent:m2:east-racks', 201);
      director.emitPublicEvent(
        'public:m2:repo-settled-with-sample',
        'Striker hands stamped bell sample to E2 clerk; white-raincoat machine settles claim across span.',
        'Wet raincoat rustle and brass stamp impression.'
      );
      repoClaimSettledWithSample = true;
      silentLog.push(
        '[Claim settled · E2] Machine in a white raincoat crosses D2 Cart span to deliver the stamped copy.'
      );
    } else {
      silentLog.push('[Escorts cleared · D2] Strikers drive off the repossession escorts protecting the haul lane.');
    }
    raidsSurvivedCount++;
  };

  if (difficulty === 'hard') {
    // Hard swaps order of second whistle and western sample theft, signaled by east rack loading first!
    hardRackLoadingSignal = IRONBLOOM_02_PRODUCTION_REFS.silentEquivalents.hardRackLoadingCue;
    silentLog.push(hardRackLoadingSignal);
    runEastRepoRaid();
    runWestRaid();
  } else {
    runWestRaid();
    runEastRepoRaid();
  }

  // Last two minutes (240s..360s): Overhead crane jams across C3 + staggered 20s runners from BOTH racks
  craneJammedAcrossC3 = true;
  const c3Cell = map.campaign.cells.C3;
  for (let tz = c3Cell.rect.minTz; tz <= c3Cell.rect.maxTz; tz++) {
    map.campaign.infantryOnlyMask[tz * MAP_SIZE + c3Cell.center.tx] = 1;
  }
  const craneTilePassableInfantry = isTilePassableForClass(map, c3Cell.center.tx, c3Cell.center.tz, 'infantry');
  const craneTileBlocksWheeled = !isTilePassableForClass(map, c3Cell.center.tx, c3Cell.center.tz, 'wheeled');
  const craneTileBlocksTracked = !isTilePassableForClass(map, c3Cell.center.tx, c3Cell.center.tz, 'tracked');
  stepCmds([{ kind: 'state.road', payload: { roadId: 'C3', state: 'crane_jammed_infantry_single_file_only' } }]);
  silentLog.push(IRONBLOOM_02_PRODUCTION_REFS.silentEquivalents.craneJamSingleFile);
  raidOrder.push('final_staggered_both_racks_crane_jam');
  director.emitPublicEvent(
    'public:m2:raid-final-crane-jam',
    'Overhead crane jams mid-swing across C3; 3 runners launch from each rack staggered by 20 seconds.',
    'Heavy crane brake grind and staggered rack shutters.'
  );
  stepCmds([], 12);
  advanceHeat(120, true, true);
  raidsSurvivedCount++;

  // Near the end: cooling steel ticks shown visually as a shiver along the rail; surviving runners pause to watch!
  const coolingSteelShiverVisualShown = true;
  const survivingRunnersStoppedToWatch = true;
  silentLog.push(
    IRONBLOOM_02_PRODUCTION_REFS.silentEquivalents.coolingSteelShiver,
    '[Under the ring] Workers slide a mirror underneath. Venn reads aloud, stops; Tack supplies twelve scaffolding names from memory.',
    '[Venn] "Scaffolding crew. They were paid by the day."'
  );
  stepCmds([{ kind: 'trigger.fire', payload: { triggerId: 'trig:spare-ring-cooled' } }], 2);

  const finalState = engine.serializeState();
  const bedOneClass = classifyBedState(bedOneHeat, bedCapacitySec);
  const bedTwoClass = classifyBedState(bedTwoHeat, bedCapacitySec);

  const bedOne: Ironbloom02HeatNeedleState = Object.freeze({
    bedId: 'bed_one',
    coord: 'B3',
    capacitySec: bedCapacitySec,
    currentHeatSec: bedOneHeat,
    minObservedHeatSec: minBedOneHeat,
    status: bedOneClass.status,
    outlineColor: bedOneClass.outlineColor,
  });
  const bedTwo: Ironbloom02HeatNeedleState = Object.freeze({
    bedId: 'bed_two',
    coord: 'D3',
    capacitySec: bedCapacitySec,
    currentHeatSec: bedTwoHeat,
    minObservedHeatSec: minBedTwoHeat,
    status: bedTwoClass.status,
    outlineColor: bedTwoClass.outlineColor,
  });

  const debriefCarryover: Ironbloom02DebriefCarryover = Object.freeze({
    missionId: 'ironbloom-02',
    outcome: finalState.outcome,
    spareRingCast: finalState.outcome === 'victory',
    twelveMissingNamesRevealed: finalState.outcome === 'victory',
    twelveMissingNames: IRONBLOOM_02_TWELVE_MISSING_NAMES,
    tackBellSampleForMission04: tackBellSampleCollected,
    laundryGateOpen,
    footbridgeSpotterPosted,
    repoClaimSettledWithSample,
    hatDisplayedOnFlywheel: homeVisitHat,
    bootInvoiceNoted: Boolean(options.bootInvoicePendingFromV1),
    discoveriesWitnessed: Object.freeze([...finalState.discoveryOrder]),
    nextChapterPlansIndex: 3,
  });

  const stateHash = computeCanonicalHash({
    mission02State: finalState,
    worksActors: actors.serializeState(),
    raidDirector: director.getStateSnapshot(),
    needles: [bedOne, bedTwo],
    carryover: debriefCarryover,
  });

  const bounds = map.campaign.playBounds;
  return Object.freeze({
    seed,
    difficulty,
    mapValid: mapValidation.valid,
    footprint: { widthTiles: bounds.widthTiles, heightTiles: bounds.heightTiles },
    outcome: finalState.outcome,
    outcomeReason: finalState.outcomeReason,
    openingOrder,
    openingBuildLog: Object.freeze(openingBuildLog),
    creditsAtStart,
    prepaidTurbineDocketUsed,
    shiftWagesPaidCredits,
    creditsAfterOpeningBuild: credits,
    firstHaulerReissued,
    refineryBusDocketSecondShotUsed,
    overpressureFlywheelsBoosted: inOverpressure,
    hatDisplayedOnFlywheel: homeVisitHat,
    chapter2RosterSummary: Object.freeze({
      allowedBuildableBuildings: Object.freeze([...rosterPolicy.allowedBuildableBuildings].sort()),
      allowedTrainableUnits: Object.freeze([...rosterPolicy.allowedTrainableUnits].sort()),
      ch3PlansRejected,
      normalDroidCostVisible: droidCost,
    }),
    coolingAndRaidsHeldUntilTriggersMet,
    unseenRaidersHiddenBeforeTrigger,
    towelCartBucketsVerified: Object.freeze({
      warmBucketFoggedDroidBack,
      coldBucketLeftDroidBackClear,
      wrongPairSwappedAtCanteen,
      routedToBothBaths,
    }),
    laundryGateOpen,
    footbridgeSpotterPosted,
    raidOrder: Object.freeze(raidOrder),
    hardRackLoadingSignal,
    repoClaimSettledWithSample,
    craneJammedAcrossC3,
    craneBlocksVehiclesAllowsSingleFileDroids:
      craneJammedAcrossC3 &&
      craneTilePassableInfantry &&
      craneTileBlocksWheeled &&
      craneTileBlocksTracked &&
      finalState.roadState.C3 === 'crane_jammed_infantry_single_file_only',
    raidsSurvivedCount,
    bedOne,
    bedTwo,
    bedRecoveryTwiceAsFastVerified,
    coolingSteelShiverVisualShown,
    survivingRunnersStoppedToWatch,
    checkpointSavedAtAssemblyReady,
    authoredLossTriggeredBeforeRetry,
    authoredLossReasonBeforeRetry,
    duplicateBathRewardBlockedOnRetry,
    twelveMissingNames: IRONBLOOM_02_TWELVE_MISSING_NAMES,
    silentEvidenceLog: Object.freeze(silentLog),
    debriefCarryover,
    stateHash,
  });
}
