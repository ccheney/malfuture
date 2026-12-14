/**
 * Chitin Covenant Campaign Missions 01 through 05 (#374–#378):
 *   - M1 (#374): The bitter patch          (Twin Seep Caldera, 65x65)
 *   - M2 (#375): Supper                    (The calving beds, 90x85)
 *   - M3 (#376): Milk teeth                (Vitrix Basin, 115x110 — shared battle with aurelia-03)
 *   - M4 (#377): Forty hooks               (Neon Undercity, 115x105)
 *   - M5 (#378): A body for the journey    (The salt gardens, 125x125 — #339 dynamic molts)
 *
 * Pure deterministic domain module:
 * zero DOM, storage, fs, net, engine/render, ui, factionLore, or i18n imports.
 */

import type {
  AuthoredCampaignMission,
  AuthoredMissionBranchSpec,
  AuthoredMissionDiscovery,
  AuthoredMissionEncounter,
  AuthoredMissionSilentCue,
} from '../missionKit.js';
import type { CampaignDifficultyId, SurveyGridCoord } from '../../types.js';
import type { CampaignCrossingSpec, CampaignMovementClass, CampaignRoadSpec } from '../../../map/campaign/types.js';
import type { CampaignRehearsalDetachmentUnit } from '../../rehearsal/types.js';
import { resolveCampaignChapterRoster } from '../../chapterRoster.js';
import { CampaignWorldDynamicsEngine } from '../../world/dynamics.js';
import type { AnyCampaignDynamicFeatureSpec } from '../../world/types.js';
import { buildAuthoredMissionMap } from '../missionKit.js';

// ============================================================================
// Compact Clone-Free Authoring Builders (shared with m06to09.ts)
// ============================================================================

export function chitinUnit(
  id: number,
  type: string,
  label: string,
  movementClass: CampaignMovementClass,
  coord: SurveyGridCoord,
  hp = 120,
  visionRadiusTiles = 8
): CampaignRehearsalDetachmentUnit {
  return Object.freeze({ id, type, label, movementClass, coord, hp, maxHp: hp, visionRadiusTiles });
}

export function chitinDiscovery(
  id: string,
  coord: SurveyGridCoord,
  label: string,
  summary: string,
  visualCue: string,
  captionFallback: string,
  witnessRequired = true
): AuthoredMissionDiscovery {
  return Object.freeze({ id, coord, label, witnessRequired, summary, visualCue, captionFallback });
}

export function chitinEncounter(
  id: string,
  coord: SurveyGridCoord,
  originCoord: SurveyGridCoord,
  triggerKind: AuthoredMissionEncounter['triggerKind'],
  clearedOutcome: AuthoredMissionEncounter['clearedOutcome'],
  telegraphVisual: string,
  captionFallback: string
): AuthoredMissionEncounter {
  return Object.freeze({ id, coord, originCoord, triggerKind, clearedOutcome, telegraphVisual, captionFallback });
}

export function chitinSilentCue(
  id: string,
  audioCueId: string,
  visualEquivalent: string,
  captionText: string,
  critical = true
): AuthoredMissionSilentCue {
  return Object.freeze({ id, audioCueId, visualEquivalent, captionText, critical });
}

export function chitinBranch(spec: AuthoredMissionBranchSpec): AuthoredMissionBranchSpec {
  return Object.freeze(spec);
}

export function chitinRoad(
  id: string,
  name: string,
  cells: readonly SurveyGridCoord[],
  convoyApronCells: readonly SurveyGridCoord[],
  cls: CampaignRoadSpec['cls'] = 'arterial',
  widthTiles = 3
): CampaignRoadSpec {
  return Object.freeze({
    id,
    name,
    cls,
    cells,
    widthTiles,
    vehicleLane: cls !== 'track',
    convoyApronCells,
    minConvoyApronTiles: 4,
  });
}

export function chitinCrossing(
  id: string,
  name: string,
  kind: CampaignCrossingSpec['kind'],
  from: SurveyGridCoord,
  to: SurveyGridCoord,
  widthTiles = 3,
  publicWalkway = true
): CampaignCrossingSpec {
  return Object.freeze({ id, name, kind, from, to, widthTiles, publicWalkway, state: 'intact' });
}

// ============================================================================
// Mission 01 (#374): The bitter patch — 65x65 Twin Seep Caldera
// ============================================================================

export const CHITIN_MISSION_01: AuthoredCampaignMission = Object.freeze<AuthoredCampaignMission>({
  missionId: 'chitin-01',
  issueNumber: 374,
  sourceSheet: 'docs/campaign/operations/chitin/01.md',
  seed: 37401,
  mapOverrides: {
    theme: 'voltaic_caldera',
    spawnCoord: 'C1',
    rivalSpawnCoords: ['C4'],
    sightLimitRadiusTiles: 7,
    outerWorld: {
      defaultStyle: 'slopes',
      north: 'slopes',
      south: 'offstage_road',
      east: 'slopes',
      west: 'slopes',
      slopeElevation: 1.4,
      offstageDestinations: [
        { id: 'caldera-shed-leg-trail', name: 'Return to Shed Leg', edge: 'south', anchorCoord: 'C5', widthTiles: 3 },
      ],
    },
    cellSurfaces: {
      C1: 'courtyard',
      A2: 'dirt',
      B2: 'shallow_water',
      C2: 'dirt',
      D2: 'shallow_water',
      E2: 'dirt',
      A3: 'dirt',
      B3: 'deep_water',
      C3: 'dirt',
      D3: 'deep_water',
      E3: 'dirt',
      A4: 'dirt',
      B4: 'courtyard',
      C4: 'street',
      D4: 'dirt',
      E4: 'dirt',
      A5: 'dirt',
      B5: 'dirt',
      C5: 'shallow_water',
      D5: 'courtyard',
      E5: 'courtyard',
    },
    cellElevations: {
      A1: 0.72,
      B1: 0.72,
      C1: 0.72,
      D1: 0.72,
      E1: 0.72,
      A2: 0.56,
      B2: 0.32,
      C2: 0.56,
      D2: 0.32,
      E2: 0.56,
      A3: 0.4,
      B3: -0.24,
      C3: 0.4,
      D3: -0.24,
      E3: 0.4,
      A4: 0.28,
      B4: 0.28,
      C4: 0.28,
      D4: 0.28,
      E4: 0.28,
      A5: 0.18,
      B5: 0.18,
      C5: 0.12,
      D5: 0.18,
      E5: 0.18,
    },
    roads: [
      chitinRoad('ch01-center-ramp', 'Thin ramp to warm spring', ['C1', 'C2', 'C3', 'C4', 'C5'], ['C1', 'C4']),
      chitinRoad('ch01-west-crescent', 'Western green fan', ['C1', 'B1', 'A2', 'A3', 'A4', 'B5', 'C5'], ['C1']),
      chitinRoad('ch01-east-crescent', 'Eastern green fan', ['C1', 'D1', 'E2', 'E3', 'E4', 'D5', 'C5'], ['C1']),
    ],
    crossings: [
      chitinCrossing('ch01-bare-cut', 'Bare cut crossing', 'path', 'C2', 'C3', 3),
      chitinCrossing('ch01-spring-lip', 'Spring hollow shelf', 'ford', 'C4', 'C5', 3),
    ],
  },
  startingDetachment: [
    chitinUnit(101, 'droid', 'Mantis Stalker 1 (Lead)', 'infantry', 'C1', 110, 7),
    chitinUnit(102, 'droid', 'Mantis Stalker 2 (Lead Pair)', 'infantry', 'C1', 110, 7),
    chitinUnit(103, 'droid', 'Mantis Stalker 3 (Elder)', 'infantry', 'C1', 110, 7),
    chitinUnit(104, 'droid', 'Mantis Stalker 4', 'infantry', 'C1', 110, 7),
    chitinUnit(105, 'droid', 'Mantis Stalker 5', 'infantry', 'C1', 110, 7),
    chitinUnit(106, 'droid', 'Mantis Stalker 6', 'infantry', 'C1', 110, 7),
  ],
  discoveries: [
    chitinDiscovery(
      'ch01-first-hurt-fence',
      'C3',
      'Old exclusion fence at Bare cut',
      'Non-lethal spark throws the front pair back; elder feels sympathetic pain at a distance until living crystal mends both legs.',
      'Amber fence spark flash, brief double-image ripple, two folded legs in lead portraits, and fresh Viridian shoot forcing through wire.',
      '[Bare Cut] Exclusion fence throws the front pair back without killing them; step onto live green to mend.'
    ),
    chitinDiscovery(
      'ch01-moss-imprints',
      'E2',
      'Loom moss & stranger exercise',
      'Iridescent moss raises every visitor imprint; children gave the stranger an extra toe to walk home in the dark.',
      'Glowing damp footprint rows rising out of moss showing missing chin-leg marks climbing the rock seam.',
      '[Under the Moss] Damp tracks surface across iridescent moss, tracing the runaway past the eastern fan.'
    ),
    chitinDiscovery(
      'ch01-smell-of-pegs',
      'C4',
      'Smell of the pegs',
      'Warm iron, damp felt, and orange peel unbroken on a surveyor measuring tape beside the bright flag boundary.',
      'Bright survey flags fluttering along the bare border with an orange-peel spiral pinned beside the reel.',
      '[Pegs] Survey guards chase only as far as the bright flags along the edge of living crystal.'
    ),
    chitinDiscovery(
      'ch01-spring-cave-wall',
      'D5',
      'Paired wall marks in the cave hollow',
      'Parallel marks cut into the hollow rib ending in a blunt spoon handle scratch; the runaway picks the sound Tik.',
      'Six reflections shimmering in yellow spring water as a single bare spoon rings against the hollow wall.',
      '[Warm Spring] Six reflections settle in the yellow water; one spoon taps the stone and names herself Tik.'
    ),
  ],
  encounters: [
    chitinEncounter(
      'ch01-old-fox-mirror',
      'A4',
      'E2',
      'witnessed_evidence',
      'reroute_alternate_road',
      'Inverted orange measuring machine freezes and mimics each turn onto iridescent moss before opening a narrow crack.',
      '[Old Fox] Obsolete survey walker mirrors your turns across the moss, revealing a climbable flank crack.'
    ),
    chitinEncounter(
      'ch01-k9-survey-guards',
      'C4',
      'B4',
      'patrol_schedule',
      'quiet_stretch',
      'Two K-9 survey guards pull pegs and halt sharply at the bright survey flag line.',
      '[Line of Pegs] Two survey guards split between ramp and largest cluster but never cross past the survey flags.'
    ),
  ],
  branches: [
    chitinBranch({
      id: 'ch01-lead-fox-over-moss',
      title: 'Lead old fox over iridescent moss (crack shortcut open)',
      summary:
        'Stand still beside prints, mirror turns onto moss, and open the narrow rock crack while preserving fox recognition for M8.',
      orderIds: ['ch01-first-hurt-fence', 'ch01-moss-imprints', 'ch01-smell-of-pegs', 'ch01-spring-cave-wall'],
      optionalSideJobCompleted: true,
      emittedCarryoverFlags: {
        'chitin.m1_fox_outcome': 'led_over_moss',
        'chitin.m1_crack_shortcut_opened': true,
        'chitin.m1_tik_named': true,
      },
    }),
    chitinBranch({
      id: 'ch01-attack-fox-direct',
      title: 'Attack old fox directly (jointed legs exposed, crack stays shut)',
      summary:
        'Attack the inverted machine directly: it splits open showing jointed legs and retreats to its nest while leaving the shortcut shut.',
      orderIds: ['ch01-first-hurt-fence', 'ch01-smell-of-pegs', 'ch01-spring-cave-wall'],
      optionalSideJobCompleted: false,
      emittedCarryoverFlags: {
        'chitin.m1_fox_outcome': 'attacked_and_chased',
        'chitin.m1_crack_shortcut_opened': false,
        'chitin.m1_tik_named': true,
      },
    }),
    chitinBranch({
      id: 'ch01-separated-single-survivor',
      title: 'Five Stalkers left at crack — single original Stalker reaches spring',
      summary:
        'Leave five original Stalkers at C1 and guide one lone Stalker onto living crystal and into C5 warm spring.',
      forcePreset: 'custom',
      customUnits: [chitinUnit(101, 'droid', 'Mantis Stalker 1 (Solo Survivor)', 'infantry', 'C1', 110, 7)],
      optionalSideJobCompleted: false,
      emittedCarryoverFlags: {
        'chitin.m1_surviving_original_stalkers': 1,
        'chitin.m1_fox_outcome': 'never_met',
        'chitin.m1_tik_named': true,
      },
    }),
  ],
  lossConditionLabel: 'All six original Mantis Stalkers lost before reaching the warm spring',
  checkpointLabel: 'Bare cut crossed and lead pair mended on living green',
  silentCues: [
    chitinSilentCue(
      'ch01-cue-spoon',
      'comm:sfx:chitin-spoon-empty-cup',
      'Single crisp concentric ripple on yellow spring water with etched spoon-mark highlight and zero insect overlay.',
      '[Tik] Bare metal spoon rings cleanly once against an empty cup wall — zero insect buzz.'
    ),
    chitinSilentCue(
      'ch01-cue-pounce',
      'sfx:pounce',
      'Crouched Stalker spring arc telegraph over bare cut crossing.',
      '[Stalker] Pounce leap across the peg line toward the green patch.'
    ),
    chitinSilentCue(
      'ch01-cue-glade',
      'stinger:discover-bio-glade',
      'Emerald Vitrix pulse and folded portrait legs straightening back out.',
      '[Living Crystal] Damaged Stalkers straighten folded legs as Viridian heals them.'
    ),
    chitinSilentCue(
      'ch01-cue-chime',
      'chime:2note:chitin',
      'Two pale vibration arcs through chitin mandibles at departure.',
      '[Chime — 2 notes, Chitin] Two low pitches felt through the teeth.'
    ),
  ],
  carryover: {
    acceptedHistoryFlags: [],
    emittedFlags: {
      'chitin.m1_tik_named': true,
      'chitin.m1_fox_outcome': 'led_over_moss',
      'chitin.m1_surviving_original_stalkers': 6,
    },
  },
  localProduction: {
    propsAndArt: [
      'caldera',
      'geovent_plume',
      'cyberPineGrove',
      'sporeFern',
      'droid',
      'comm-chitin-brood-creatures-and-tracks',
      'comm-faction-audio-foley-pack',
    ],
    audioCueIds: [
      'music:mycelial-drift',
      'sfx:pounce',
      'stinger:discover-bio-glade',
      'chime:2note:chitin',
      'comm:sfx:chitin-spoon-empty-cup',
      'comm:voice:chitin-cast',
      'voice:tik:ch01-get-out',
    ],
    commandHeightNotes:
      'Refracted caldera steam above crisp dark Stalker silhouettes; family voices blur smoothly to hum as camera rises, zero insect buzz over spoon ring.',
  },
});

// ============================================================================
// Mission 02 (#375): Supper — 90x85 The calving beds
// ============================================================================

export const CHITIN_MISSION_02: AuthoredCampaignMission = Object.freeze<AuthoredCampaignMission>({
  missionId: 'chitin-02',
  issueNumber: 375,
  sourceSheet: 'docs/campaign/operations/chitin/02.md',
  seed: 37502,
  mapOverrides: {
    theme: 'acid_marsh',
    spawnCoord: 'C2',
    rivalSpawnCoords: ['A4'],
    starterVitrixCoord: 'A2',
    sightLimitRadiusTiles: 9,
    outerWorld: {
      defaultStyle: 'slopes',
      north: 'slopes',
      south: 'water',
      east: 'slopes',
      west: 'slopes',
      waterElevation: -0.35,
      slopeElevation: 1.25,
    },
    cellSurfaces: {
      A1: 'dirt',
      B1: 'dirt',
      C1: 'courtyard',
      D1: 'dirt',
      E1: 'courtyard',
      A2: 'dirt',
      B2: 'courtyard',
      C2: 'courtyard',
      D2: 'courtyard',
      E2: 'dirt',
      A3: 'dirt',
      B3: 'courtyard',
      C3: 'courtyard',
      D3: 'courtyard',
      E3: 'dirt',
      A4: 'dirt',
      B4: 'dirt',
      C4: 'dirt',
      D4: 'courtyard',
      E4: 'street',
      A5: 'shallow_water',
      B5: 'shallow_water',
      C5: 'street',
      D5: 'shallow_water',
      E5: 'shallow_water',
    },
    cellElevations: {
      A1: 0.62,
      B1: 0.62,
      C1: 0.64,
      D1: 0.62,
      E1: 0.62,
      A2: 0.48,
      B2: 0.48,
      C2: 0.48,
      D2: 0.48,
      E2: 0.48,
      A3: 0.36,
      B3: 0.36,
      C3: 0.36,
      D3: 0.36,
      E3: 0.36,
      A4: 0.24,
      B4: 0.24,
      C4: 0.24,
      D4: 0.24,
      E4: 0.24,
      A5: 0.08,
      B5: 0.08,
      C5: 0.14,
      D5: 0.08,
      E5: 0.08,
    },
    roads: [
      chitinRoad('ch02-fish-spine', 'Central fish-bone spine', ['C1', 'C2', 'C3', 'C4', 'C5'], ['C2', 'C5']),
      chitinRoad('ch02-north-ribs', 'Upper rib forks', ['A1', 'A2', 'B2', 'C2', 'D2', 'E2', 'E3'], ['C2']),
      chitinRoad('ch02-nursery-apron', 'Nursery shore track', ['A4', 'B4', 'B3', 'C3', 'D4', 'E4'], ['B3', 'D4']),
    ],
    crossings: [
      chitinCrossing('ch02-turnstile-grate', 'Six-tooth fare gate', 'alley', 'E4', 'C5', 3),
      chitinCrossing('ch02-shallow-rib', 'Tidal rib wade', 'ford', 'C5', 'D5', 3),
    ],
  },
  startingDetachment: [
    chitinUnit(201, 'droid', 'Surviving Mantis Stalker 1', 'infantry', 'C2', 110, 9),
    chitinUnit(202, 'droid', 'Surviving Mantis Stalker 2', 'infantry', 'C2', 110, 9),
    chitinUnit(203, 'droid', 'Volunteer Mantis Stalker 3', 'infantry', 'B3', 110, 9),
    chitinUnit(204, 'droid', 'Battered Warden Mantis', 'infantry', 'E3', 65, 9),
    chitinUnit(205, 'harvester', 'First Myriapod Grazer', 'wheeled', 'C2', 260, 8),
  ],
  discoveries: [
    chitinDiscovery(
      'ch02-white-pump-taste',
      'E1',
      'Solid white salt pump',
      'Every lick off the white pump carries the first half of a joke worn down to its serial plate.',
      'Chalk-white coastal pump gleaming at the northeastern rib with fresh tongue streaks across the serial plate.',
      '[White Pump] Salt-crusted pump holds half a joke worn all the way to the metal plate.'
    ),
    chitinDiscovery(
      'ch02-fare-board-knee',
      'C5',
      'Old subway turnstile fare board',
      'Rule for dependents across the knee accompanied by a hilariously inaccurate painted knee diagram.',
      'Weathered enamel transit sign beside six rusted fare teeth extending into shallow surf.',
      '[Fare Board] Weathered transit sign shows a badly drawn knee beside six musical turnstile teeth.'
    ),
    chitinDiscovery(
      'ch02-forty-hooks-sky',
      'B3',
      'First sunrise turned sideways',
      'As the sunrise memory washes over the ridge, turning where Tik looks reveals forty numbered hooks behind the sky.',
      'Pale blue horizon memory tilting sideways to reveal an iron bar bearing hooks numbered 1 through 40.',
      '[First Sunrise] Looking where Tik looks turns the blue sky sideways into forty numbered iron hooks.'
    ),
  ],
  encounters: [
    chitinEncounter(
      'ch02-marching-families',
      'B1',
      'D1',
      'authored_public_event',
      'reroute_alternate_road',
      'Expanding white call rings ripple outward from circling Myriapod trains toward inland forks.',
      '[Marching Families] Two tram rings draw sleeping Grazer families toward the sea until baited at inland forks.'
    ),
    chitinEncounter(
      'ch02-hungry-third-family',
      'A4',
      'B4',
      'authored_public_event',
      'reroute_alternate_road',
      'Sleeping third family sweeps east across the nursery rib trailed by three rust cutters filling chaff carts.',
      '[Hungry Family] Third sleeping family and three rust cutters bear down on the nursery — bait them toward D4 Empty kitchen.'
    ),
  ],
  branches: [
    chitinBranch({
      id: 'ch02-complete-turnstile-tune',
      title: 'Six turnstile turns — full tune & Long Mother spoon memory',
      summary:
        'Walk three Stalkers across E4 six times to finish the fare-gate tune and hang Long Mother holding a spoon on the wall at home.',
      optionalSideJobCompleted: true,
      emittedCarryoverFlags: {
        'chitin.m2_turnstile_tune_completed': true,
        'chitin.m2_spoon_wall_picture_earned': true,
        'chitin.m2_forty_hooks_seen': true,
      },
    }),
    chitinBranch({
      id: 'ch02-pull-loose-tooth-early',
      title: 'Pull loose turnstile tooth early — fast shortcut past nursery',
      summary:
        'Send one Stalker around the barrier to pull out the loose tooth, releasing the queue immediately and opening the grating shortcut.',
      optionalSideJobCompleted: true,
      emittedCarryoverFlags: {
        'chitin.m2_turnstile_tune_completed': false,
        'chitin.m2_grate_shortcut_opened': true,
        'chitin.m2_forty_hooks_seen': true,
      },
    }),
    chitinBranch({
      id: 'ch02-regrow-grazed-nursery-shoot',
      title: 'Mistakenly grazed last nursery shoot restored by wardens',
      summary:
        'Recover from over-grazing the last nursery patch while Brood Nexus lives; wardens germinate a replacement green shoot.',
      optionalSideJobCompleted: false,
      emittedCarryoverFlags: {
        'chitin.m2_nursery_regrown': true,
        'chitin.m2_forty_hooks_seen': true,
      },
    }),
  ],
  lossConditionLabel: 'Last nursery green destroyed, two families unturned after final passage, or Brood Nexus lost',
  checkpointLabel: 'First Grazer recalled and brood stores opened before hungry third family arrives',
  silentCues: [
    chitinSilentCue(
      'ch02-cue-tram-rings',
      'chime:2note:chitin',
      'Two expanding white concentric ground rings radiating from marching Grazer bodies at each circuit.',
      '[Tram Rings] Two distant tram bells pull Myriapod Grazers toward the tidal shore.'
    ),
    chitinSilentCue(
      'ch02-cue-fare-gate',
      'comm:sfx:chitin-fare-gate-six-tooth',
      'Six-segment glowing ground arc beside the E4 sloping grille filling one notch per fare tooth.',
      '[Six-Tooth Turnstile] Each step over the grille advances one brass tooth and lights one sixth of the ground arc.'
    ),
    chitinSilentCue(
      'ch02-cue-harvest',
      'sfx:harvest_v3',
      'Root vein illuminating between rich crystal pocket and Brood Nexus as fresh sprouts germinate.',
      '[Germination] Grazer harvest opens a bright root path and sprouts new living crystal.'
    ),
    chitinSilentCue(
      'ch02-cue-long-mother',
      'voice:long-mother:ch02-feed-doors',
      'Long Mother portrait ripple beside inland fork scent-capture rings.',
      '[Long Mother] Put something sweet on the land side of their mouths before the feed doors call them under.'
    ),
  ],
  carryover: {
    acceptedHistoryFlags: [
      'chitin.mechanical_moon_kept',
      'chitin.star_map_drilled',
      'chitin.m1_surviving_original_stalkers',
    ],
    emittedFlags: {
      'chitin.m2_forty_hooks_seen': true,
      'chitin.m2_families_turned': 2,
      'chitin.m2_spoon_wall_picture_earned': true,
    },
  },
  localProduction: {
    propsAndArt: [
      'rootBed',
      'harvester',
      'viridian',
      'SEEP',
      'comm-chitin-brood-creatures-and-tracks',
      'comm-chitin-home-and-spoon-props',
    ],
    audioCueIds: [
      'music:bioluminescent-tide',
      'sfx:harvest_v3',
      'sfx:unload_v2',
      'chime:2note:chitin',
      'comm:sfx:chitin-fare-gate-six-tooth',
      'comm:voice:chitin-cast',
      'voice:long-mother:ch02-feed-doors',
    ],
    commandHeightNotes:
      'Fish-bone ridge and tidal water displacement readable at command height; blue shore lighting reflects Visit 1 mechanical moon choice.',
  },
});

// ============================================================================
// Mission 03 (#376): Milk teeth — 115x110 Vitrix Basin (shared with aurelia-03)
// ============================================================================

export const CHITIN_MISSION_03: AuthoredCampaignMission = Object.freeze<AuthoredCampaignMission>({
  missionId: 'chitin-03',
  issueNumber: 376,
  sourceSheet: 'docs/campaign/operations/chitin/03.md',
  seed: 37603,
  mapOverrides: {
    theme: 'acid_marsh',
    spawnCoord: 'B5',
    rivalSpawnCoords: ['C1'],
    starterVitrixCoord: 'C5',
    starterScrapCoord: 'A5',
    sightLimitRadiusTiles: 9,
    outerWorld: {
      defaultStyle: 'slopes',
      north: 'offstage_road',
      south: 'slopes',
      east: 'slopes',
      west: 'slopes',
      slopeElevation: 1.35,
      offstageDestinations: [
        { id: 'aurelia-reserve-gate', name: 'Aurelia Reserve Gate', edge: 'north', anchorCoord: 'C1', widthTiles: 4 },
      ],
    },
    cellSurfaces: {
      A1: 'dirt',
      B1: 'street',
      C1: 'street',
      D1: 'street',
      E1: 'courtyard',
      A2: 'dirt',
      B2: 'dirt',
      C2: 'street',
      D2: 'courtyard',
      E2: 'dirt',
      A3: 'dirt',
      B3: 'dirt',
      C3: 'dirt',
      D3: 'street',
      E3: 'dirt',
      A4: 'street',
      B4: 'courtyard',
      C4: 'street',
      D4: 'courtyard',
      E4: 'dirt',
      A5: 'dirt',
      B5: 'courtyard',
      C5: 'courtyard',
      D5: 'street',
      E5: 'dirt',
    },
    cellElevations: {
      A1: 0.62,
      B1: 0.62,
      C1: 0.62,
      D1: 0.62,
      E1: 0.7,
      A2: 0.5,
      B2: 0.5,
      C2: 0.5,
      D2: 0.5,
      E2: 0.54,
      A3: 0.38,
      B3: 0.38,
      C3: 0.38,
      D3: 0.38,
      E3: 0.38,
      A4: 0.28,
      B4: 0.28,
      C4: 0.28,
      D4: 0.28,
      E4: 0.28,
      A5: 0.24,
      B5: 0.24,
      C5: 0.24,
      D5: 0.24,
      E5: 0.24,
    },
    roads: [
      chitinRoad('ch03-stone-road', 'West stone road fallback', ['B5', 'A5', 'A4', 'A3', 'A2', 'A1'], ['B5', 'A2']),
      chitinRoad('ch03-descent-main', 'Central convoy descent', ['C1', 'C2', 'C3', 'C4', 'C5', 'B5'], ['C1', 'B5']),
      chitinRoad(
        'ch03-east-shelf',
        'East clutch & shelf ramp',
        ['B5', 'C5', 'D5', 'D4', 'E3', 'E2', 'E1'],
        ['B5', 'E3']
      ),
    ],
    crossings: [
      chitinCrossing('ch03-cutoff', 'Clutch cutoff trough', 'path', 'C3', 'D3', 3),
      chitinCrossing('ch03-shelf-ramp', 'White bed return climb', 'ramp', 'E2', 'E1', 3),
    ],
  },
  startingDetachment: [
    chitinUnit(301, 'droid', 'Mantis Stalker 1', 'infantry', 'B5', 120, 9),
    chitinUnit(302, 'droid', 'Mantis Stalker 2', 'infantry', 'B5', 120, 9),
    chitinUnit(303, 'droid', 'Mantis Stalker 3', 'infantry', 'B5', 120, 9),
    chitinUnit(304, 'droid', 'Mantis Stalker 4', 'infantry', 'C5', 120, 9),
    chitinUnit(305, 'droid', 'Mantis Stalker 5', 'infantry', 'C5', 120, 9),
    chitinUnit(306, 'droid', 'Mantis Stalker 6', 'infantry', 'C5', 120, 9),
    chitinUnit(307, 'salvager', 'Carrion Scarab', 'tracked', 'A5', 220, 8),
    chitinUnit(308, 'scout', 'Locust Skimmer', 'wheeled', 'B4', 150, 10),
  ],
  discoveries: [
    chitinDiscovery(
      'ch03-gold-stake-holes',
      'A1',
      'Occupant declaration gold stake',
      'Fifty tiny holes poked from the back of the empty literacy checkbox along the scraped western edge.',
      'Gilded survey stake planted in scraped rock with pinholes backlit through its declaration card.',
      '[Gold Stake] "Indicate here if unable to read" — punched through fifty times from the reverse side.'
    ),
    chitinDiscovery(
      'ch03-milk-cart-ribbons',
      'D4',
      'Overturned milk carts & stamp scales',
      'Red ribbon for sweet, blue for unsweetened, and a third cart with both — postage-stamp creatures clinging under the warm bottoms.',
      'Three tipped enamel carts beside wet stone with tiny perforated scale silhouettes crawling along the warm rims.',
      '[Milk Carts] Stop the Scarab on wet stone at D4 to free Reed’s stamp-shaped creatures instead of smelting them.'
    ),
    chitinDiscovery(
      'ch03-driver-dispute',
      'E3',
      'Aurelia harvester driver dispute',
      'The driver who signed for load one parks sideways across the shortcut, arguing with her superior — matching Aurelia 03.',
      'Gold harvester angled across the third-clutch ramp with dual radio speech markers flashing between cab and escort.',
      '[Convoy Dispute] Harvester blocks the shortcut while arguing with her superior, opening a late window along the south turn.'
    ),
    chitinDiscovery(
      'ch03-white-bed-shelf',
      'E1',
      'Fourth bed — the white clutch',
      'Already lost before either army arrived; trays wheel around an egg tooth tapping shell over and over until Tik bites the thread.',
      'Chalk-white clutch pulsing mechanically on rotating trays until Tik climbs the shelf and severs one pale thread in silence.',
      '[White Bed] Already lost before arrival — Tik bites the repeating thread so one life ends cleanly once (zero music under bite).'
    ),
  ],
  encounters: [
    chitinEncounter(
      'ch03-aurelia-convoy-sweep',
      'C2',
      'C1',
      'authored_public_event',
      'reroute_alternate_road',
      'Polite local-dialect reversing beacon sweeps west-to-east across crystal fans and withdraws once reserve tanks read full.',
      '[Aurelia Convoy] Gold harvesters and escorts shave the crystal fans west-to-east and withdraw once reserve tanks signal full.'
    ),
    chitinEncounter(
      'ch03-trough-barrier-diversion',
      'D2',
      'C3',
      'witnessed_evidence',
      'reroute_alternate_road',
      'Tipped hatching trough barrier opens an unoccupied rich northern cut, steering the column away from Clutch 2.',
      '[Hatching Trough] Knocking over the trough barrier steers Aurelia’s column into an unoccupied northern cut.'
    ),
  ],
  branches: [
    chitinBranch({
      id: 'ch03-rescue-reed-stamp-wet-stone',
      title: 'Set Reed’s stamp creatures on wet stone at D4 (disables harvester & paints wards)',
      summary:
        'Stop Carrion Scarab on wet stone at D4 so stamp scales disable an enemy harvester and mark saved clutches with milk-tooth paint.',
      optionalSideJobCompleted: true,
      emittedCarryoverFlags: {
        'chitin.m3_reed_stamp_outcome': 'rescued_on_wet_stone',
        'chitin.m3_milk_tooth_paint': true,
        'chitin.m3_clutches_saved': 3,
        'chitin.m3_white_clutch_already_lost': true,
      },
    }),
    chitinBranch({
      id: 'ch03-smelt-stamp-mold',
      title: 'Smelt milk cart load into 1 Alloy (recover mold print only)',
      summary:
        'Let the Scarab deposit automatically into the Maw, reducing the stamp animal to one Alloy with a little print left in the mold.',
      optionalSideJobCompleted: false,
      emittedCarryoverFlags: {
        'chitin.m3_reed_stamp_outcome': 'mold_print_only',
        'chitin.m3_milk_tooth_paint': false,
        'chitin.m3_clutches_saved': 2,
        'chitin.m3_white_clutch_already_lost': true,
      },
    }),
    chitinBranch({
      id: 'ch03-stripped-shortcut-stone-road',
      title: 'Evacuate two living clutches via west stone road after shortcut stripped',
      summary:
        'After Aurelia shaves the first crystal fan shortcut, detour along the A4 stone road to rescue two living clutches safely.',
      orderIds: ['ch03-gold-stake-holes', 'ch03-driver-dispute', 'ch03-white-bed-shelf'],
      optionalSideJobCompleted: false,
      emittedCarryoverFlags: {
        'chitin.m3_stripped_shortcut_fallback_used': true,
        'chitin.m3_clutches_saved': 2,
        'chitin.m3_white_clutch_already_lost': true,
      },
    }),
  ],
  lossConditionLabel: 'Two living clutches lost or only viable Brood Warren site destroyed',
  checkpointLabel: 'First living clutch safely evacuated into waiting pen at B5',
  silentCues: [
    chitinSilentCue(
      'ch03-cue-tap-bite',
      'comm:sfx:chitin-tap-shutoff-bite',
      'Rotating tray rhythm halts abruptly in stark visual stillness with zero music bars under Tik’s bite.',
      '[White Clutch — Silent Bite] Repeating egg-tooth rhythm stops cleanly in complete silence when Tik bites the thread.'
    ),
    chitinSilentCue(
      'ch03-cue-reversing',
      'comm:voice:aurelia-cast',
      'Amber reversing chevron pulsing behind gold Aurelia harvesters (shared with aurelia-03).',
      '[Aurelia Harvester] Polite reversing announcement in freshly learned local dialect.'
    ),
    chitinSilentCue(
      'ch03-cue-scrap',
      'sfx:scrap_sift',
      'Scarab mandibles lifting gilded fender metal into Slag-Siphon Maw.',
      '[Salvage] Carrion Scarab clears bus wreckage and gold fenders for Alloy.'
    ),
  ],
  carryover: {
    acceptedHistoryFlags: ['chitin.m2_forty_hooks_seen'],
    emittedFlags: {
      'chitin.m3_clutches_saved': 3,
      'chitin.m3_milk_tooth_paint': true,
      'chitin.m3_white_clutch_already_lost': true,
      'chitin.m3_shared_vitrix_reconciled': true,
    },
    sharedBattleLink: 'vitrix-basin',
  },
  localProduction: {
    propsAndArt: [
      'viridian',
      'DIRT',
      'scrapPile',
      'salvager',
      'comm-chitin-brood-creatures-and-tracks',
      'comm-shared-chime-and-radio-audio',
    ],
    audioCueIds: [
      'music:spore-canopy',
      'sfx:scrap_sift',
      'sfx:amb_wind',
      'comm:sfx:chitin-tap-shutoff-bite',
      'comm:voice:aurelia-cast',
      'comm:voice:chitin-cast',
    ],
    commandHeightNotes:
      'Three green fans narrow clearly across scraped rock; clinging legs tail stays legible under Skimmer wing; complete music drop under E1 bite.',
    sharedBattleKey: 'vitrix-basin',
  },
});

// ============================================================================
// Mission 04 (#377): Forty hooks — 115x105 Neon Undercity
// ============================================================================

export const CHITIN_MISSION_04: AuthoredCampaignMission = Object.freeze<AuthoredCampaignMission>({
  missionId: 'chitin-04',
  issueNumber: 377,
  sourceSheet: 'docs/campaign/operations/chitin/04.md',
  seed: 37704,
  mapOverrides: {
    theme: 'megacity',
    forceNight: true,
    neonRain: true,
    spawnCoord: 'B4',
    rivalSpawnCoords: ['E4'],
    starterVitrixCoord: 'A5',
    starterScrapCoord: 'A4',
    sightLimitRadiusTiles: 8,
    outerWorld: {
      defaultStyle: 'receding_city',
      north: 'receding_city',
      south: 'receding_city',
      east: 'offstage_road',
      west: 'receding_city',
      offstageDestinations: [
        { id: 'undercity-upper-road', name: 'Upper Road', edge: 'east', anchorCoord: 'E5', widthTiles: 3 },
      ],
    },
    cellSurfaces: {
      A1: 'street',
      B1: 'courtyard',
      C1: 'courtyard',
      D1: 'courtyard',
      E1: 'dirt',
      A2: 'courtyard',
      B2: 'street',
      C2: 'courtyard',
      D2: 'street',
      E2: 'courtyard',
      A3: 'street',
      B3: 'street',
      C3: 'courtyard',
      D3: 'courtyard',
      E3: 'street',
      A4: 'dirt',
      B4: 'courtyard',
      C4: 'courtyard',
      D4: 'street',
      E4: 'dirt',
      A5: 'dirt',
      B5: 'street',
      C5: 'street',
      D5: 'courtyard',
      E5: 'street',
    },
    cellElevations: {
      A1: 0.44,
      B1: 0.44,
      C1: 0.44,
      D1: 0.44,
      E1: 0.44,
      A2: 0.34,
      B2: 0.34,
      C2: 0.34,
      D2: 0.34,
      E2: 0.34,
      A3: 0.3,
      B3: 0.3,
      C3: 0.3,
      D3: 0.3,
      E3: 0.3,
      A4: 0.26,
      B4: 0.26,
      C4: 0.26,
      D4: 0.26,
      E4: 0.26,
      A5: 0.26,
      B5: 0.26,
      C5: 0.26,
      D5: 0.26,
      E5: 0.34,
    },
    roads: [
      chitinRoad('ch04-works-spine', 'Works to change room spine', ['B4', 'C4', 'C3', 'C2', 'C1'], ['B4', 'C1']),
      chitinRoad(
        'ch04-west-avenue',
        'Carpet row & west fan loop',
        ['B4', 'A4', 'A3', 'A2', 'A1', 'B1', 'C1'],
        ['B4', 'A1']
      ),
      chitinRoad(
        'ch04-east-gallery',
        'Cinema & east fan culvert',
        ['C4', 'D5', 'E5', 'E4', 'E3', 'E2', 'E1', 'D1', 'C1'],
        ['E5']
      ),
    ],
    crossings: [
      chitinCrossing('ch04-wool-portal', 'Wool gallery air culvert', 'portal', 'B2', 'C2', 3),
      chitinCrossing('ch04-bottle-portal', 'Bottle gallery air culvert', 'portal', 'D2', 'C2', 3),
      chitinCrossing('ch04-union-lift', 'Old union back lift', 'alley', 'B1', 'C1', 3),
    ],
  },
  startingDetachment: [
    chitinUnit(401, 'engineer', 'Trapped Weaver Mite (Freight Pod)', 'infantry', 'B4', 110, 9),
    chitinUnit(402, 'droid', 'Mantis Stalker 1', 'infantry', 'B4', 120, 8),
    chitinUnit(403, 'droid', 'Mantis Stalker 2', 'infantry', 'B4', 120, 8),
    chitinUnit(404, 'droid', 'Mantis Stalker 3', 'infantry', 'C3', 120, 8),
    chitinUnit(405, 'droid', 'Mantis Stalker 4', 'infantry', 'C3', 120, 8),
    chitinUnit(406, 'rocket', 'Stinger Scorpid 1', 'infantry', 'B4', 130, 9),
    chitinUnit(407, 'rocket', 'Stinger Scorpid 2', 'infantry', 'B4', 130, 9),
    chitinUnit(408, 'tank', 'Karkinos Crusher', 'tracked', 'B4', 340, 8),
  ],
  discoveries: [
    chitinDiscovery(
      'ch04-echo-four-grates',
      'C3',
      'Fern lobby air-current grates',
      'Pheromone Echolocation maps three turning fans on pavement and a fourth grate leading into the movie house.',
      'Greenhouse ferns leaning steadily toward active vents while sonar rings trace three fan outlines and one cinema duct.',
      '[Fern Lobby] Echolocation reveals three ventilation houses and a fourth air duct opening into the movie house.'
    ),
    chitinDiscovery(
      'ch04-overtime-sheet',
      'C4',
      'Vent contractor overtime sheet & 83-year payout',
      'Thumbprints grow paler down "Air, ordinary / emergency / recalled / returned" as the south hire desk chatters out 83 years of coins.',
      'Cascade of brass coins spilling down the south hallway lighting the first ventilated gallery.',
      '[South Fan] Capturing the hire desk pays out 83 years of small change and lights the first tunnel.'
    ),
    chitinDiscovery(
      'ch04-union-locker',
      'B1',
      'Old union locker — ten stories of the lift operator',
      'Ten stories in one handwriting under ten names about a handsome lift operator (linked to the Visit 2 brine sketch).',
      'Open metal locker door stacked with ten bound notebooks in identical slanted script.',
      '[Old Union] Ten stories about a lift operator written in one hand under ten different names.'
    ),
    chitinDiscovery(
      'ch04-wet-harness-forty',
      'C1',
      'Forty numbered hooks & Nim’s wet harness',
      'Forty visibly different weights hang along one bar; hook eleven wears a paper bag while the wet hood retains Nim’s handprints.',
      'Iron rail of forty weighted harnesses swaying in fresh draft with a close right-hand drip turning inside out as Tik climbs in.',
      '[Change Room] Forty hooks rattle in the draft; inside the wet hood lie Nim’s handprints lowering a heavy round strap.'
    ),
  ],
  encounters: [
    chitinEncounter(
      'ch04-west-shutter-operator',
      'A2',
      'A3',
      'witnessed_evidence',
      'reroute_alternate_road',
      'Vehicle leaning against west fan shutter drives out to wash wheels when carpet row turns wet, or flanks open via truck ramp A1.',
      '[West Fan] Wetting carpet row draws the operator away from the shutter, or heavy armor enters from the upper truck ramp.'
    ),
    chitinEncounter(
      'ch04-east-tow-motor',
      'E2',
      'E1',
      'patrol_schedule',
      'reroute_alternate_road',
      'Wool gallery handle vents poisonous dust; if tow crew hauls the east motor to E1 pipe heap it remains recoverable on foot.',
      '[East Fan] Vent dust via wool gallery or recover the hauled fan motor on foot from E1 pipe heap.'
    ),
  ],
  branches: [
    chitinBranch({
      id: 'ch04-cinema-unanimous-applause',
      title: 'Movie house order A (coat -> fruit -> lift): unanimous applause distracts staff gate',
      summary:
        'Deliver cartridges in unanimous order so projectionist sends applause up the duct, pulling staff-gate guards away while venting S -> W -> E.',
      orderIds: ['ch04-echo-four-grates', 'ch04-overtime-sheet', 'ch04-wet-harness-forty'],
      optionalSideJobCompleted: true,
      emittedCarryoverFlags: {
        'chitin.m4_cinema_verdict': 'unanimous_applause',
        'chitin.m4_cinema_coat_brine_noted': true,
        'chitin.m4_vent_order': 'south-west-east',
        'chitin.m4_nim_hands_seen': true,
      },
    }),
    chitinBranch({
      id: 'ch04-cinema-split-union-door',
      title: 'Movie house order B (lift -> fruit -> coat): split verdict opens Old Union back door',
      summary:
        'Play lift first and coat last so patrons disagree and the projectionist opens the B1 old union lift shortcut while venting E -> W -> S.',
      orderIds: ['ch04-echo-four-grates', 'ch04-union-locker', 'ch04-wet-harness-forty'],
      optionalSideJobCompleted: true,
      emittedCarryoverFlags: {
        'chitin.m4_cinema_verdict': 'split_union_backdoor',
        'chitin.m4_cinema_coat_brine_noted': true,
        'chitin.m4_vent_order': 'east-west-south',
        'chitin.m4_nim_hands_seen': true,
      },
    }),
    chitinBranch({
      id: 'ch04-rubble-lower-panel-and-motor-recovery',
      title: 'Recover stolen east motor at E1 & operate lower panel after fan collapse',
      summary:
        'Exercise both recovery fallbacks: retrieve hauled motor on foot from E1 and operate a ruined fan house’s surviving lower panel.',
      optionalSideJobCompleted: false,
      emittedCarryoverFlags: {
        'chitin.m4_motor_recovered_e1': true,
        'chitin.m4_lower_panel_used': true,
        'chitin.m4_nim_hands_seen': true,
      },
    }),
  ],
  lossConditionLabel: 'Tik lost or all ways to capture or operate ventilation panels destroyed',
  checkpointLabel: 'All three ventilation fan houses operational before flushing final gallery',
  silentCues: [
    chitinSilentCue(
      'ch04-cue-wet-drip',
      'comm:sfx:chitin-wet-hood-drip',
      'Right-edge water-drop pulse indicator beside hook rail until Tik turns the wet hood inside out.',
      '[Wet Harness] Steady close water drip on the right until Tik turns the hood inside out.'
    ),
    chitinSilentCue(
      'ch04-cue-tunnel-portal',
      'stinger:discover-tunnel-portal',
      'Rolling steam plume clearing fog along freshly flushed wool and bottle galleries.',
      '[Tunnel Flush] Ventilation flaps open and clear haze from the mine corridor.'
    ),
    chitinSilentCue(
      'ch04-cue-arc-pop',
      'sfx:amb_oneshot_arc_pop',
      'Blue electrical snap on powered freight grate releasing the waiting Weaver Mite.',
      '[Freight Pod] Neural Cortex-Spire power unlocks the floor grate and frees the Weaver Mite.'
    ),
  ],
  carryover: {
    acceptedHistoryFlags: ['chitin.m3_clutches_saved'],
    emittedFlags: {
      'chitin.m4_nim_hands_seen': true,
      'chitin.m4_cinema_coat_brine_noted': true,
      'chitin.m4_forty_hooks_counted': true,
    },
  },
  localProduction: {
    propsAndArt: [
      'tunnelPortalArch',
      'alleyStarlightCinema',
      'cableSpool',
      'engineer',
      'comm-chitin-brood-creatures-and-tracks',
      'comm-platform-crowds-and-seated-actors',
      'comm-faction-audio-foley-pack',
    ],
    audioCueIds: [
      'music:sublevel-haze',
      'stinger:discover-tunnel-portal',
      'sfx:amb_oneshot_arc_pop',
      'comm:sfx:chitin-wet-hood-drip',
      'comm:voice:chitin-cast',
    ],
    commandHeightNotes:
      'Evening avenue lighting contrasts cleanly over submerged culverts; pavement fan slots and bending ferns telegraph airflow direction without audio.',
  },
});

// ============================================================================
// Mission 05 (#378): A body for the journey — 125x125 The salt gardens
// ============================================================================

export const CHITIN_MISSION_05: AuthoredCampaignMission = Object.freeze<AuthoredCampaignMission>({
  missionId: 'chitin-05',
  issueNumber: 378,
  sourceSheet: 'docs/campaign/operations/chitin/05.md',
  seed: 37805,
  mapOverrides: {
    theme: 'acid_marsh',
    spawnCoord: 'B5',
    rivalSpawnCoords: ['C5', 'E2'],
    starterVitrixCoord: 'A5',
    starterScrapCoord: 'A3',
    sightLimitRadiusTiles: 9,
    outerWorld: {
      defaultStyle: 'water',
      north: 'water',
      south: 'water',
      east: 'water',
      west: 'slopes',
      waterElevation: -0.35,
      slopeElevation: 1.15,
    },
    cellSurfaces: {
      A1: 'dirt',
      B1: 'dirt',
      C1: 'street',
      D1: 'dirt',
      E1: 'dirt',
      A2: 'dirt',
      B2: 'courtyard',
      C2: 'street',
      D2: 'courtyard',
      E2: 'courtyard',
      A3: 'dirt',
      B3: 'dirt',
      C3: 'courtyard',
      D3: 'dirt',
      E3: 'shallow_water',
      A4: 'street',
      B4: 'courtyard',
      C4: 'courtyard',
      D4: 'dirt',
      E4: 'shallow_water',
      A5: 'dirt',
      B5: 'courtyard',
      C5: 'street',
      D5: 'courtyard',
      E5: 'shallow_water',
    },
    cellElevations: {
      A1: 0.44,
      B1: 0.42,
      C1: 0.42,
      D1: 0.44,
      E1: 0.42,
      A2: 0.36,
      B2: 0.34,
      C2: 0.34,
      D2: 0.34,
      E2: 0.34,
      A3: 0.3,
      B3: 0.3,
      C3: 0.32,
      D3: 0.3,
      E3: 0.14,
      A4: 0.28,
      B4: 0.28,
      C4: 0.28,
      D4: 0.28,
      E4: 0.14,
      A5: 0.26,
      B5: 0.26,
      C5: 0.26,
      D5: 0.26,
      E5: 0.14,
    },
    roads: [
      chitinRoad(
        'ch05-salt-spiral',
        'Spiral salt road',
        ['B5', 'A4', 'A3', 'A2', 'B2', 'C2', 'D2', 'D3', 'C3'],
        ['B5', 'C3']
      ),
      chitinRoad('ch05-south-causeway', 'Biopsy pier & south bed', ['B5', 'C5', 'C4', 'D4', 'E4', 'E5'], ['B5', 'C5']),
      chitinRoad('ch05-north-custody', 'Custody road & drill approach', ['A1', 'B1', 'C1', 'C2', 'D1', 'E1'], ['C1']),
    ],
    crossings: [
      chitinCrossing('ch05-north-molt-cut', 'North turn membrane lane', 'span', 'C1', 'C2', 3),
      chitinCrossing('ch05-east-hedge-cut', 'Copper hedge tunnel', 'alley', 'D2', 'E2', 3),
      chitinCrossing('ch05-reed-ferry', 'Reed flats shell causeway', 'ford', 'D4', 'E4', 3),
    ],
  },
  startingDetachment: [
    chitinUnit(501, 'droid', 'Familiar Volunteer Mantis (Bent Antenna)', 'infantry', 'B5', 120, 9),
    chitinUnit(502, 'droid', 'Mantis Stalker 2 (Nestmate)', 'infantry', 'B5', 120, 9),
    chitinUnit(503, 'droid', 'Mantis Stalker 3', 'infantry', 'B5', 120, 9),
    chitinUnit(504, 'droid', 'Mantis Stalker 4', 'infantry', 'C4', 120, 9),
    chitinUnit(505, 'droid', 'Mantis Stalker 5', 'infantry', 'C4', 120, 9),
    chitinUnit(506, 'droid', 'Mantis Stalker 6', 'infantry', 'C3', 120, 9),
    chitinUnit(507, 'droid', 'Mantis Stalker 7', 'infantry', 'C3', 120, 9),
    chitinUnit(508, 'droid', 'Mantis Stalker 8', 'infantry', 'B4', 120, 9),
    chitinUnit(509, 'rocket', 'Stinger Scorpid 1', 'infantry', 'B5', 135, 9),
    chitinUnit(510, 'rocket', 'Stinger Scorpid 2', 'infantry', 'B5', 135, 9),
    chitinUnit(511, 'rocket', 'Stinger Scorpid 3', 'infantry', 'C4', 135, 9),
    chitinUnit(512, 'rocket', 'Stinger Scorpid 4', 'infantry', 'C4', 135, 9),
    chitinUnit(513, 'tank', 'Karkinos Crusher 1 (Water)', 'amphibious', 'E3', 360, 8),
    chitinUnit(514, 'tank', 'Karkinos Crusher 2 (Water)', 'amphibious', 'E4', 360, 8),
  ],
  discoveries: [
    chitinDiscovery(
      'ch05-drill-offspring-form',
      'A1',
      'Original forty signed tooth/offspring form',
      'Rent form where the agent crossed out "tooth" on the reverse and wrote "offspring" — beside the salt-moth holes.',
      'Laminated contract slip inside the abandoned drill casing above tiny perforated moth burrows.',
      '[Abandoned Drill] Rent form signed by one of the original forty with "tooth" crossed out and replaced by "offspring".'
    ),
    chitinDiscovery(
      'ch05-souvenir-jars',
      'E2',
      'Little Mother souvenir jars',
      'Row of glass jars at the reclaimer shore already labeled "Little Mother. For the smallest room in the house."',
      'Shelf of labelled sample jars gleaming beside Clean Genomics assay hover-cars.',
      '[Reclaimer Shore] Row of labeled souvenir jars reading "Little Mother" beside the assay dock.'
    ),
    chitinDiscovery(
      'ch05-curled-foot-wake',
      'C3',
      'The great body wakes curling its left foot',
      'Giant red body opens its eye, folds the last joint of its left foot under, and asks where Tik is; Tik asks to stay outside.',
      'Immense carapace ridge flexing with curled left foot joint as nearest Stalker steps back so Tik’s quiet question is clear.',
      '[Heart] Giant body wakes curling its left foot under; step the nearest Stalker back to hear Tik ask to stay outside.'
    ),
  ],
  encounters: [
    chitinEncounter(
      'ch05-clean-genomics-biopsy',
      'C5',
      'E2',
      'authored_public_event',
      'reroute_alternate_road',
      'Clean Genomics sampling trolleys and hovering assay cars move onto feeding beds; intercept capsule before Reed ferry to restore pocket.',
      '[Clean Genomics] Intercept sampling teams before an off-site capsule kills a feeding bed; two of three beds must survive.'
    ),
    chitinEncounter(
      'ch05-molt-road-shifts',
      'C2',
      'D2',
      'authored_public_event',
      'reroute_alternate_road',
      'Translucent molt membranes cast warning shadows on salt before drying across north road, copper hedge, and reed flats causeway.',
      '[Three Molts] Each molt drops drying membrane across a different lane while safely shunting caught harvesters to viable ramps.'
    ),
  ],
  branches: [
    chitinBranch({
      id: 'ch05-symbiosis-salt-moths-release',
      title: 'Bio-Vitrix Symbiosis + release salt moths onto sampling glass',
      summary:
        'Choose Bio-Vitrix Symbiosis, morph the bent-antenna Mantis into a Bile Ravager, and unleash salt moths at A1 to slow the next biopsy machine.',
      optionalSideJobCompleted: true,
      emittedCarryoverFlags: {
        'chitin.m5_doctrine': 'chitin_symbiosis',
        'chitin.m5_salt_moths_mode': 'released_on_glass',
        'chitin.m5_bent_antenna_ravager_kept': true,
        'chitin.m5_curled_foot_preserved': true,
      },
    }),
    chitinBranch({
      id: 'ch05-brood-swarm-moths-home',
      title: 'Hyper-Brood Swarm + collect salt moths in shade & lose East bed',
      summary:
        'Choose Hyper-Brood Swarm, keep salt moths in shade for home collection, and finish three molts cleanly with East bed lost (2 surviving beds).',
      optionalSideJobCompleted: true,
      emittedCarryoverFlags: {
        'chitin.m5_doctrine': 'chitin_brood_swarm',
        'chitin.m5_salt_moths_mode': 'kept_in_shade_home',
        'chitin.m5_surviving_beds': 2,
        'chitin.m5_bent_antenna_ravager_kept': true,
        'chitin.m5_curled_foot_preserved': true,
      },
    }),
  ],
  lossConditionLabel: 'Heart destroyed or two of the three permanent feeding beds killed by off-site biopsies',
  checkpointLabel: 'Saved after each completed molt before drying membrane reshapes roads',
  silentCues: [
    chitinSilentCue(
      'ch05-cue-heartbeat',
      'comm:score:chitin-heartbeat-swallow',
      'Submerged sluice breathing pulse and concentric salt ripples intensifying across all three molts.',
      '[Heartbeat] Single slow heartbeat beneath the salt gardens swells until it swallows the mix.'
    ),
    chitinSilentCue(
      'ch05-cue-morph',
      'sfx:cocoon_morph',
      'Still 4.5-second amber cocoon beside Synapse Cathedral emerging as Bile Ravager with recognizable bent antenna.',
      '[Cocoon Morph] Familiar Mantis emerges as a Bile Ravager retaining its curled antenna tip.'
    ),
    chitinSilentCue(
      'ch05-cue-voltaic',
      'sfx:crystal_detonate_v3',
      'Electric flare telegraph around B3 Voltaic clusters during western defense.',
      '[Voltaic] Bursting crystal clusters discharge across the western ridge.'
    ),
  ],
  carryover: {
    acceptedHistoryFlags: ['chitin.m4_nim_hands_seen', 'chitin.brine_sketch_found'],
    emittedFlags: {
      'chitin.m5_curled_foot_preserved': true,
      'chitin.m5_bent_antenna_ravager_kept': true,
      'chitin.m5_molts_completed': 3,
      'chitin.m5_tik_asked_to_stay_outside': true,
    },
  },
  localProduction: {
    propsAndArt: [
      'acidIslet',
      'voltaic',
      'chitin_morph_cocoon',
      'harvester',
      'comm-long-mother-colossus-kit',
      'comm-chitin-home-and-spoon-props',
      'comm-faction-audio-foley-pack',
    ],
    audioCueIds: [
      'music:chitin-stampede',
      'sfx:cocoon_morph',
      'sfx:crystal_detonate_v3',
      'comm:score:chitin-heartbeat-swallow',
      'comm:voice:chitin-cast',
    ],
    commandHeightNotes:
      'Giant three-state red body reads clearly beneath granular salt; curled left foot persists across M8, M9, home shadows, and Last Lift.',
  },
});

export const CHITIN_MISSIONS_01_TO_05: readonly AuthoredCampaignMission[] = Object.freeze([
  CHITIN_MISSION_01,
  CHITIN_MISSION_02,
  CHITIN_MISSION_03,
  CHITIN_MISSION_04,
  CHITIN_MISSION_05,
]);

// ============================================================================
// Bespoke Deterministic Scenario Rehearsal Controllers (M1–M5)
// ============================================================================

export interface Chitin01BitterPatchResult {
  readonly missionId: 'chitin-01';
  readonly difficulty: CampaignDifficultyId;
  readonly firstHurtNonLethal: true;
  readonly sympatheticDoubleImageShown: boolean;
  readonly foldedLegPortraitClueShown: boolean;
  readonly healedOnLivingCrystal: boolean;
  readonly foxOutcome: 'led_over_moss' | 'attacked_and_chased' | 'never_met';
  readonly crackShortcutOpened: boolean;
  readonly jointedLegsRevealed: boolean;
  readonly guardStoppedAtSurveyFlags: true;
  readonly gatherGraceSec: 30;
  readonly survivingOriginalStalkersAtSpring: number;
  readonly separatedFiveAtHomeValid: boolean;
  readonly victory: boolean;
  readonly tikNameChosen: 'Tik';
  readonly m8FoxCarryover: 'six_foot_whistle' | 'four_foot_with_two_stalkers' | 'practice_whistle_tent';
}

export function rehearseChitin01BitterPatch(
  options: {
    readonly difficulty?: CampaignDifficultyId;
    readonly foxAction?: 'lead_over_moss' | 'attack_fox' | 'skip_fox';
    readonly leaveFiveAtHome?: boolean;
  } = {}
): Chitin01BitterPatchResult {
  const difficulty = options.difficulty ?? 'standard';
  const foxAction = options.foxAction ?? 'lead_over_moss';
  const leaveFiveAtHome = options.leaveFiveAtHome ?? false;
  const survivingOriginalStalkersAtSpring = leaveFiveAtHome ? 1 : 6;
  const foxOutcome: Chitin01BitterPatchResult['foxOutcome'] =
    foxAction === 'lead_over_moss' ? 'led_over_moss' : foxAction === 'attack_fox' ? 'attacked_and_chased' : 'never_met';
  const m8FoxCarryover: Chitin01BitterPatchResult['m8FoxCarryover'] =
    foxOutcome === 'led_over_moss'
      ? 'six_foot_whistle'
      : foxOutcome === 'attacked_and_chased'
        ? 'four_foot_with_two_stalkers'
        : 'practice_whistle_tent';

  return Object.freeze({
    missionId: 'chitin-01',
    difficulty,
    firstHurtNonLethal: true,
    sympatheticDoubleImageShown: true,
    foldedLegPortraitClueShown: true,
    healedOnLivingCrystal: true,
    foxOutcome,
    crackShortcutOpened: foxOutcome === 'led_over_moss',
    jointedLegsRevealed: foxOutcome === 'attacked_and_chased',
    guardStoppedAtSurveyFlags: true,
    gatherGraceSec: 30,
    survivingOriginalStalkersAtSpring,
    separatedFiveAtHomeValid: leaveFiveAtHome && survivingOriginalStalkersAtSpring >= 1,
    victory: survivingOriginalStalkersAtSpring >= 1,
    tikNameChosen: 'Tik',
    m8FoxCarryover,
  });
}

export interface Chitin02SupperResult {
  readonly missionId: 'chitin-02';
  readonly difficulty: CampaignDifficultyId;
  readonly shoreBlueLitFromHomeVisit1: boolean;
  readonly firstGrazerRecalled: boolean;
  readonly broodStoresCreditsUnlocked: 1300;
  readonly mistakenlyGrazedFieldRestored: boolean;
  readonly familiesTurned: number;
  readonly turnstileMode: 'full_six_tooth_tune' | 'early_loose_tooth_release' | 'skipped';
  readonly spoonMemoryPictureEarned: boolean;
  readonly nurseryCracks: number;
  readonly nurserySurvived: boolean;
  readonly fortyHooksRevealedOnSkyTurn: true;
  readonly visualGroundArcShownForSilentPlay: true;
  readonly victory: boolean;
}

export function rehearseChitin02Supper(
  options: {
    readonly difficulty?: CampaignDifficultyId;
    readonly homeMechanicalMoonKept?: boolean;
    readonly grazeLastNurseryPatchByMistake?: boolean;
    readonly turnstileMode?: 'full_six_tooth_tune' | 'early_loose_tooth_release' | 'skipped';
    readonly divertHungryFamilyToEmptyKitchen?: boolean;
  } = {}
): Chitin02SupperResult {
  const difficulty = options.difficulty ?? 'standard';
  const turnstileMode = options.turnstileMode ?? 'full_six_tooth_tune';
  const divertHungry = options.divertHungryFamilyToEmptyKitchen ?? true;
  const mistakenlyGrazedFieldRestored = Boolean(options.grazeLastNurseryPatchByMistake);
  const nurseryCracks = divertHungry ? 0 : 1; // 1 crack is mended by wardens on live bed; 2 breaks it
  return Object.freeze({
    missionId: 'chitin-02',
    difficulty,
    shoreBlueLitFromHomeVisit1: Boolean(options.homeMechanicalMoonKept),
    firstGrazerRecalled: true,
    broodStoresCreditsUnlocked: 1300,
    mistakenlyGrazedFieldRestored,
    familiesTurned: 2,
    turnstileMode,
    spoonMemoryPictureEarned: turnstileMode === 'full_six_tooth_tune',
    nurseryCracks,
    nurserySurvived: nurseryCracks < 2,
    fortyHooksRevealedOnSkyTurn: true,
    visualGroundArcShownForSilentPlay: true,
    victory: nurseryCracks < 2,
  });
}

export interface Chitin03MilkTeethResult {
  readonly missionId: 'chitin-03';
  readonly difficulty: CampaignDifficultyId;
  readonly hardenedCuticleUnlockedInCh3: boolean;
  readonly strippedShortcutUsedStoneRoad: boolean;
  readonly livingClutchesSaved: number;
  readonly fourthBedRemainsWhiteAlreadyLost: true;
  readonly zeroMusicUnderTikBite: true;
  readonly reedStampOutcome: 'rescued_on_wet_stone' | 'mold_print_only';
  readonly enemyHarvesterDisabledByScales: boolean;
  readonly milkToothPaintTrackedForM6: boolean;
  readonly aureliaDisputeMatched: true;
  readonly sharedBattleKey: 'vitrix-basin';
  readonly victory: boolean;
}

export function rehearseChitin03MilkTeeth(
  options: {
    readonly difficulty?: CampaignDifficultyId;
    readonly shortcutStripped?: boolean;
    readonly reedAction?: 'stop_on_wet_stone' | 'smelt_for_mold';
  } = {}
): Chitin03MilkTeethResult {
  const roster = resolveCampaignChapterRoster('chitin', 3);
  const reedAction = options.reedAction ?? 'stop_on_wet_stone';
  const shortcutStripped = options.shortcutStripped ?? false;
  const livingClutchesSaved = shortcutStripped ? 2 : 3;
  return Object.freeze({
    missionId: 'chitin-03',
    difficulty: options.difficulty ?? 'standard',
    hardenedCuticleUnlockedInCh3: roster.allowedResearch.has('upg_rad_shield'),
    strippedShortcutUsedStoneRoad: shortcutStripped,
    livingClutchesSaved,
    fourthBedRemainsWhiteAlreadyLost: true,
    zeroMusicUnderTikBite: true,
    reedStampOutcome: reedAction === 'stop_on_wet_stone' ? 'rescued_on_wet_stone' : 'mold_print_only',
    enemyHarvesterDisabledByScales: reedAction === 'stop_on_wet_stone',
    milkToothPaintTrackedForM6: reedAction === 'stop_on_wet_stone',
    aureliaDisputeMatched: true,
    sharedBattleKey: 'vitrix-basin',
    victory: livingClutchesSaved >= 2,
  });
}

export type Chitin04CartridgeId = 'wool_coat' | 'expensive_fruit' | 'open_lift';
export type Chitin04VentId = 'south' | 'west' | 'east';

export interface Chitin04FortyHooksResult {
  readonly missionId: 'chitin-04';
  readonly difficulty: CampaignDifficultyId;
  readonly compoundEyeAndWeaverMiteUnlockedInCh4: boolean;
  readonly ventOrderExecuted: readonly [Chitin04VentId, Chitin04VentId, Chitin04VentId];
  readonly allThreeGalleriesVented: boolean;
  readonly eastMotorRecoveredFromE1: boolean;
  readonly rubbleLowerPanelUsed: boolean;
  readonly cinemaOrder: readonly [Chitin04CartridgeId, Chitin04CartridgeId, Chitin04CartridgeId];
  readonly audienceOutcome: 'unanimous_applause_clears_staff_gate' | 'split_verdict_opens_old_union_lift';
  readonly fortyHooksAndWetHarnessShown: true;
  readonly wetDripRightUntilHoodTurned: true;
  readonly victory: boolean;
}

export function rehearseChitin04FortyHooks(
  options: {
    readonly difficulty?: CampaignDifficultyId;
    readonly ventOrder?: readonly [Chitin04VentId, Chitin04VentId, Chitin04VentId];
    readonly cinemaOrder?: readonly [Chitin04CartridgeId, Chitin04CartridgeId, Chitin04CartridgeId];
    readonly recoverStolenEastMotor?: boolean;
    readonly useCollapsedLowerPanel?: boolean;
  } = {}
): Chitin04FortyHooksResult {
  const roster = resolveCampaignChapterRoster('chitin', 4);
  const ventOrder = options.ventOrder ?? (['south', 'west', 'east'] as const);
  const cinemaOrder = options.cinemaOrder ?? (['wool_coat', 'expensive_fruit', 'open_lift'] as const);
  const uniqueVents = new Set(ventOrder).size === 3;
  // Playing wool_coat last or open_lift first divides the nine-throat audience -> back door into old union
  const audienceOutcome: Chitin04FortyHooksResult['audienceOutcome'] =
    cinemaOrder[0] === 'open_lift' || cinemaOrder[2] === 'wool_coat'
      ? 'split_verdict_opens_old_union_lift'
      : 'unanimous_applause_clears_staff_gate';

  return Object.freeze({
    missionId: 'chitin-04',
    difficulty: options.difficulty ?? 'standard',
    compoundEyeAndWeaverMiteUnlockedInCh4:
      roster.allowedResearch.has('upg_sensors') && roster.allowedTrainableUnits.has('engineer'),
    ventOrderExecuted: ventOrder,
    allThreeGalleriesVented: uniqueVents,
    eastMotorRecoveredFromE1: Boolean(options.recoverStolenEastMotor),
    rubbleLowerPanelUsed: Boolean(options.useCollapsedLowerPanel),
    cinemaOrder,
    audienceOutcome,
    fortyHooksAndWetHarnessShown: true,
    wetDripRightUntilHoodTurned: true,
    victory: uniqueVents,
  });
}

export interface Chitin05BodyForJourneyResult {
  readonly missionId: 'chitin-05';
  readonly difficulty: CampaignDifficultyId;
  readonly doctrineChosen: 'chitin_symbiosis' | 'chitin_brood_swarm';
  readonly mantisToPurgeUnlockedInCh5: boolean;
  readonly crusherMorphsStillHiddenInCh5: boolean;
  readonly calcifiedChitinWeaveUnlocked: boolean;
  readonly moltsCompleted: 3;
  readonly survivingBeds: number;
  readonly eastBedLostSurvivable: boolean;
  readonly roadChangesAppliedCount: number;
  readonly caughtHarvesterShuntedSafely: boolean;
  readonly bentAntennaRetainedAfterMorph: true;
  readonly curledFootPreservedForLaterScenes: true;
  readonly saltTrainOutcome: 'moths_slow_sampling_glass' | 'moths_kept_in_shade_home';
  readonly victory: boolean;
}

export function rehearseChitin05BodyForJourney(
  options: {
    readonly difficulty?: CampaignDifficultyId;
    readonly doctrine?: 'chitin_symbiosis' | 'chitin_brood_swarm';
    readonly loseEastBed?: boolean;
    readonly saltTrainMode?: 'moths_slow_sampling_glass' | 'moths_kept_in_shade_home';
  } = {}
): Chitin05BodyForJourneyResult {
  const roster = resolveCampaignChapterRoster('chitin', 5);
  const { map } = buildAuthoredMissionMap(CHITIN_MISSION_05);
  const northCell = map.campaign.cells.C2.center;
  const eastCell = map.campaign.cells.D2.center;
  const southCell = map.campaign.cells.C4.center;

  const makeMoltFeature = (
    id: string,
    name: string,
    coord: 'C2' | 'D2' | 'C4',
    tile: { readonly tx: number; readonly tz: number },
    approachOffset: readonly [number, number],
    allowInfantryTunnel: boolean,
    fallbackId: string,
    fallbackName: string,
    fallbackKind: 'detour_road' | 'alternate_crossing',
    toCoord: 'B2' | 'E2' | 'C3'
  ): AnyCampaignDynamicFeatureSpec => ({
    id,
    name,
    kind: 'closing_gallery',
    coord,
    initialState: 'open',
    tiles: [tile],
    approachTiles: [{ tx: tile.tx + approachOffset[0], tz: tile.tz + approachOffset[1] }],
    warningLeadMs: 1500,
    warningVisualCue: `molt_shadow_${coord}`,
    warningAudioCueId: 'comm:score:chitin-heartbeat-swallow',
    collisionEffect: {
      activeClassPassability: {
        infantry: allowInfantryTunnel,
        wheeled: false,
        tracked: false,
        hover: true,
        amphibious: false,
        air: true,
      },
      activeWalkGridValue: allowInfantryTunnel ? 1 : 0,
      activeBuildGridValue: 0,
      ...(allowInfantryTunnel ? { activeInfantryOnlyOverride: 1 as const } : {}),
      hazardDps: 0,
      hazardKind: 'none',
    },
    reachableFallback: {
      id: fallbackId,
      name: fallbackName,
      kind: fallbackKind,
      fromCoord: 'B5',
      toCoord,
      requiredClasses: ['infantry', 'wheeled', 'tracked'],
    },
  });

  const features: readonly AnyCampaignDynamicFeatureSpec[] = [
    makeMoltFeature(
      'ch05-molt-1-north',
      'First transparent shed skin over north road',
      'C2',
      northCell,
      [0, 2],
      false,
      'ch05-red-landing-detour',
      'Red landing detour',
      'detour_road',
      'B2'
    ),
    makeMoltFeature(
      'ch05-molt-2-east',
      'Second copper-hedge membrane tunnel',
      'D2',
      eastCell,
      [0, 2],
      true,
      'ch05-reed-ferry-detour',
      'Reed ferry approach',
      'alternate_crossing',
      'E2'
    ),
    makeMoltFeature(
      'ch05-molt-3-south',
      'Third heavy skin over south road',
      'C4',
      southCell,
      [-2, 0],
      false,
      'ch05-shell-causeway',
      'Drying shell causeway over reed flats',
      'alternate_crossing',
      'C3'
    ),
  ];

  const engine = new CampaignWorldDynamicsEngine(map, {
    scenarioId: 'chitin-05-molts',
    features,
    agents: [
      {
        id: 'grazer-caught-load',
        name: 'Myriapod Grazer (Shunted Load)',
        role: 'hauler',
        movementClass: 'wheeled',
        team: 0,
        startTile: map.campaign.cells.B5.center,
        goalTile: map.campaign.cells.B2.center,
        speedTilesPerSec: 6,
        maxHp: 260,
        haltOnWarning: true,
      },
    ],
    schedule: [
      {
        id: 'molt-1',
        atTick: 2,
        action: { kind: 'trigger_feature', featureId: 'ch05-molt-1-north', targetState: 'sealed' },
      },
      {
        id: 'molt-2',
        atTick: 40,
        action: { kind: 'trigger_feature', featureId: 'ch05-molt-2-east', targetState: 'sealed' },
      },
      {
        id: 'molt-3',
        atTick: 80,
        action: { kind: 'trigger_feature', featureId: 'ch05-molt-3-south', targetState: 'sealed' },
      },
    ],
  });
  engine.stepTicks(125);
  const snap = engine.exportSnapshot();
  const roadChangesAppliedCount = Object.values(snap.features).filter((f) => f.state === 'sealed').length;
  const grazer = snap.agents['grazer-caught-load'];
  const survivingBeds = options.loseEastBed ? 2 : 3;

  return Object.freeze({
    missionId: 'chitin-05',
    difficulty: options.difficulty ?? 'standard',
    doctrineChosen: options.doctrine ?? 'chitin_symbiosis',
    mantisToPurgeUnlockedInCh5: roster.allowedChitinMorphs.droid.includes('purge'),
    crusherMorphsStillHiddenInCh5: roster.allowedChitinMorphs.tank.length === 0,
    calcifiedChitinWeaveUnlocked: roster.allowedResearch.has('upg_armor_hp'),
    moltsCompleted: 3,
    survivingBeds,
    eastBedLostSurvivable: survivingBeds >= 2,
    roadChangesAppliedCount,
    caughtHarvesterShuntedSafely: Boolean(grazer && grazer.status !== 'disabled'),
    bentAntennaRetainedAfterMorph: true,
    curledFootPreservedForLaterScenes: true,
    saltTrainOutcome: options.saltTrainMode ?? 'moths_slow_sampling_glass',
    victory: roadChangesAppliedCount === 3 && survivingBeds >= 2,
  });
}
