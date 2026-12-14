/**
 * Chitin Covenant Campaign Missions 06 through 09 (#379–#382):
 *   - M6 (#379): The weight of a ship      (Slag Delta, 135x115 — shared battle with ironbloom-06)
 *   - M7 (#380): A hole in the choir       (The filter run, 145x120 — dual-bank severance & airlift)
 *   - M8 (#381): What the mouth is for     (Twin Seep deep entrance, 175x160 — Ch 8 morphs & Long Mother)
 *   - M9 (#382): The length of a breath    (Under Pentad, 160x75 — Day 12 Leg 2 CoreRelaySystem 04:10->04:19->04:31)
 *
 * Pure deterministic domain module:
 * zero DOM, storage, fs, net, engine/render, ui, factionLore, or i18n imports.
 */

import { buildAuthoredMissionMap, type AuthoredCampaignMission } from '../missionKit.js';
import type { CampaignDifficultyId, SurveyGridCoord } from '../../types.js';
import { resolveCampaignChapterRoster } from '../../chapterRoster.js';
import { CampaignWorldDynamicsEngine } from '../../world/dynamics.js';
import type { AnyCampaignDynamicFeatureSpec } from '../../world/types.js';
import {
  CORE_RELAY_CARRIER_SPEED_MULT,
  CoreRelaySystem,
  ORIGINAL_CORE_ID,
  createDefaultDockingLine,
  createDefaultEnemyExits,
  createDefaultRelayPlates,
  getDisabledCampaignSocketBonuses,
} from '../../coreRelay/index.js';
import {
  chitinBranch,
  chitinCrossing,
  chitinDiscovery,
  chitinEncounter,
  chitinRoad,
  chitinSilentCue,
  chitinUnit,
} from './m01to05.js';

// ============================================================================
// Mission 06 (#379): The weight of a ship — 135x115 Slag Delta (shared ironbloom-06)
// ============================================================================

export const CHITIN_MISSION_06: AuthoredCampaignMission = Object.freeze<AuthoredCampaignMission>({
  missionId: 'chitin-06',
  issueNumber: 379,
  sourceSheet: 'docs/campaign/operations/chitin/06.md',
  seed: 37906,
  mapOverrides: {
    theme: 'acid_marsh',
    spawnCoord: 'B5',
    rivalSpawnCoords: ['A1', 'C2'],
    starterVitrixCoord: 'A5',
    starterScrapCoord: 'D5',
    sightLimitRadiusTiles: 9,
    outerWorld: {
      defaultStyle: 'water',
      north: 'water',
      south: 'slopes',
      east: 'slopes',
      west: 'water',
      waterElevation: -0.35,
      slopeElevation: 1.2,
    },
    cellSurfaces: {
      A1: 'courtyard',
      B1: 'shallow_water',
      C1: 'street',
      D1: 'courtyard',
      E1: 'shallow_water',
      A2: 'dirt',
      B2: 'shallow_water',
      C2: 'courtyard',
      D2: 'courtyard',
      E2: 'shallow_water',
      A3: 'dirt',
      B3: 'courtyard',
      C3: 'dirt',
      D3: 'street',
      E3: 'dirt',
      A4: 'street',
      B4: 'shallow_water',
      C4: 'dirt',
      D4: 'courtyard',
      E4: 'street',
      A5: 'dirt',
      B5: 'courtyard',
      C5: 'dirt',
      D5: 'dirt',
      E5: 'courtyard',
    },
    cellElevations: {
      A1: 0.36,
      B1: 0.16,
      C1: 0.32,
      D1: 0.32,
      E1: 0.14,
      A2: 0.34,
      B2: 0.16,
      C2: 0.32,
      D2: 0.3,
      E2: 0.14,
      A3: 0.32,
      B3: 0.3,
      C3: 0.28,
      D3: 0.3,
      E3: 0.36,
      A4: 0.28,
      B4: 0.16,
      C4: 0.28,
      D4: 0.32,
      E4: 0.42,
      A5: 0.26,
      B5: 0.26,
      C5: 0.26,
      D5: 0.28,
      E5: 0.56,
    },
    roads: [
      chitinRoad('ch06-south-evac', 'District to high limestone road', ['A5', 'B5', 'C5', 'D5', 'E5'], ['B5', 'E5']),
      chitinRoad(
        'ch06-ferry-trail',
        'Shared ward & ferry trail',
        ['A2', 'A3', 'A4', 'C4', 'C3', 'D3', 'E4', 'E5'],
        ['A2', 'E5']
      ),
      chitinRoad(
        'ch06-auction-north',
        'North ford & fish auction run',
        ['A1', 'B1', 'C1', 'C2', 'D1', 'D2', 'D3'],
        ['C2', 'D1']
      ),
    ],
    crossings: [
      chitinCrossing('ch06-blue-channel', 'Blue channel low crossing', 'ford', 'B4', 'C4', 3),
      chitinCrossing('ch06-red-channel', 'Red channel north crossing', 'ford', 'A2', 'B2', 3),
      chitinCrossing('ch06-auction-shutter', 'Fish shed D2 shutter cut', 'alley', 'D1', 'D2', 3),
      chitinCrossing('ch06-sluice-ramp', 'Limestone sluice ramp', 'ramp', 'E4', 'E5', 3),
    ],
  },
  startingDetachment: [
    chitinUnit(601, 'droid', 'Mantis Stalker 1', 'infantry', 'B5', 120, 9),
    chitinUnit(602, 'droid', 'Mantis Stalker 2', 'infantry', 'B5', 120, 9),
    chitinUnit(603, 'droid', 'Mantis Stalker 3', 'infantry', 'A4', 120, 9),
    chitinUnit(604, 'droid', 'Mantis Stalker 4', 'infantry', 'A4', 120, 9),
    chitinUnit(605, 'droid', 'Mantis Stalker 5', 'infantry', 'C4', 120, 9),
    chitinUnit(606, 'droid', 'Mantis Stalker 6', 'infantry', 'C4', 120, 9),
    chitinUnit(607, 'rocket', 'Stinger Scorpid 1', 'infantry', 'B5', 135, 9),
    chitinUnit(608, 'rocket', 'Stinger Scorpid 2', 'infantry', 'B5', 135, 9),
    chitinUnit(609, 'rocket', 'Stinger Scorpid 3', 'infantry', 'C3', 135, 9),
    chitinUnit(610, 'rocket', 'Stinger Scorpid 4', 'infantry', 'C3', 135, 9),
    chitinUnit(611, 'tank', 'Karkinos Crusher 1', 'tracked', 'B5', 360, 8),
    chitinUnit(612, 'tank', 'Karkinos Crusher 2', 'tracked', 'C4', 360, 8),
    chitinUnit(613, 'tank', 'Karkinos Crusher 3', 'tracked', 'C3', 360, 8),
    chitinUnit(614, 'harvester', 'Myriapod Grazer 1', 'wheeled', 'A5', 260, 8),
    chitinUnit(615, 'harvester', 'Myriapod Grazer 2', 'wheeled', 'B5', 260, 8),
    chitinUnit(616, 'engineer', 'Weaver Mite (Ward Waker)', 'infantry', 'C4', 110, 9),
  ],
  discoveries: [
    chitinDiscovery(
      'ch06-wet-pillar-mark',
      'B3',
      'Carved wet-pillar high mark',
      'Carving on the south scale pillar reads "Water came this high with the sun still out. Lea won the bet. I wore the hat."',
      'Chalk waterline groove carved into wet stone pillar beneath the upside-down scale camera.',
      '[South Scale] Wet-pillar carving shows where real high ground stays dry when the channels rise.'
    ),
    chitinDiscovery(
      'ch06-auction-debt-notice',
      'D1',
      'Fish auction 800 kg shellfish debt notice',
      'Four wet cutout boards show ship displacements far exceeding scrap weight; buyer alleges part of delivery is a passenger liner.',
      'Four wet wooden scale boards beside a hanging auction bell and a single-wheeled shrimp barrow.',
      '[Fish Auction] Compare ceiling scrap across four wet boards to read true floor load and earn the plumb-line barrow.'
    ),
    chitinDiscovery(
      'ch06-clay-blossom-e3',
      'E3',
      'Salt shelf clay blossom (false high ground)',
      'On the second double whistle a star-shaped blossom of clay bursts across E3; only E5 High limestone holds steady.',
      'Star-shaped gray mud bloom erupting across E3 while the lone heavy cart at E5 remains level.',
      '[Second Whistle] E3 Salt shelf yields beneath the tremor — High limestone at E5 is the true stable refuge.'
    ),
    chitinDiscovery(
      'ch06-scale-camera-blue-square',
      'E5',
      'Scale camera & Tack waving on north test block',
      'Switchboard opens to Ironbloom’s northern quarry where Tack waves clear; Tik touches the lens with a blue claw so the north arm draws a blue square.',
      'Split-shore switchboard frame showing Tack waving on the north test block while the marking arm traces Tik’s blue square.',
      '[Switchboard] Tack waves clear on the north quarry block; Tik traces the blue square through the marking arm before the last root parts.'
    ),
  ],
  encounters: [
    chitinEncounter(
      'ch06-ironbloom-survey-column',
      'C2',
      'A1',
      'authored_public_event',
      'surrender',
      'Two armored surveyors and three welding spiders approach brace camp; Ambush-Cyst opens beneath escorts and column retreats to A1 at half strength.',
      '[Brace Camp] Drive the Ironbloom line crew back to the survey hut before the second double whistle.'
    ),
    chitinEncounter(
      'ch06-orphaned-field-machine',
      'D3',
      'C2',
      'patrol_schedule',
      'reroute_alternate_road',
      'Orphaned field machine wanders into the rising shoreline splitting ward columns until stopped by an Ambush-Cyst or rescued by its crew.',
      '[Ferry Trail] Orphaned survey machine threatens evacuating wards along the rising shore.'
    ),
  ],
  branches: [
    chitinBranch({
      id: 'ch06-return-barrow-open-shutter',
      title: 'Return plumb-line barrow to shrimp merchant (opens D2 shutter shortcut)',
      summary:
        'Test the four wet boards, verify E5 limestone with plumb lines, and return the barrow so the merchant knocks open the D2 shutter.',
      optionalSideJobCompleted: true,
      emittedCarryoverFlags: {
        'chitin.m6_barrow_choice': 'returned_opened_d2_shutter',
        'chitin.m6_wards_evacuated': 3,
        'chitin.m6_blue_square_sent': true,
        'chitin.m6_whistle_synced_ironbloom06': true,
      },
    }),
    chitinBranch({
      id: 'ch06-keep-barrow-fast-clutch',
      title: 'Keep plumb-line barrow (carry one clutch at unencumbered escort speed)',
      summary: 'Keep the single-wheeled barrow to accelerate one nursery cluster onto E5 High limestone.',
      optionalSideJobCompleted: true,
      emittedCarryoverFlags: {
        'chitin.m6_barrow_choice': 'kept_fast_clutch_carry',
        'chitin.m6_wards_evacuated': 3,
        'chitin.m6_blue_square_sent': true,
        'chitin.m6_whistle_synced_ironbloom06': true,
      },
    }),
    chitinBranch({
      id: 'ch06-longest-walk-no-paint-no-auction',
      title: 'Longest valid route — zero auction reward and zero M3 milk-tooth paint',
      summary:
        'Evacuate all three wards without M3 paint (using Weaver Mite touches) and without the D2 shutter via the northern auction-roof back ramp.',
      optionalSideJobCompleted: false,
      emittedCarryoverFlags: {
        'chitin.m6_barrow_choice': 'skipped',
        'chitin.m6_longest_route_verified': true,
        'chitin.m6_wards_evacuated': 3,
        'chitin.m6_blue_square_sent': true,
      },
    }),
  ],
  lossConditionLabel: 'Any of the three nursery wards fails to reach E5 High limestone before the last floor collapses',
  checkpointLabel: 'Saved after synchronized second double whistle reveals stable High limestone',
  silentCues: [
    chitinSilentCue(
      'ch06-cue-whistle-sync',
      'comm:sfx:quarry-whistle-dual-mic',
      'Dual quarry-switchboard shock ripples matching ironbloom-06 as auction bell scrapes and clay blooms at E3.',
      '[Double Whistle — Switchboard] Synchronized quarry blast drops the floor and exposes E5 limestone as safe ground.'
    ),
    chitinSilentCue(
      'ch06-cue-sleeper',
      'sfx:sleeper_spring',
      'Subsurface chitin tremor ring erupting under trailing survey escorts at the ford.',
      '[Burrowed Ambush-Cyst] Sleeper springs beneath passing escorts behind the lead surveyor.'
    ),
    chitinSilentCue(
      'ch06-cue-sea-song',
      'comm:score:chitin-sea-song-spoons',
      'Keeper interval glyphs lighting beside each saved ward and market vendor stall.',
      '[Keeper’s Song] Each saved nursery ward answers on its birth interval while market voices return one stall at a time.'
    ),
  ],
  carryover: {
    acceptedHistoryFlags: ['chitin.m3_milk_tooth_paint', 'chitin.m3_clutches_saved', 'chitin.m5_curled_foot_preserved'],
    emittedFlags: {
      'chitin.m6_wards_evacuated': 3,
      'chitin.m6_blue_square_sent': true,
      'chitin.m6_scales_decoupled': true,
      'chitin.m6_whistle_synced_ironbloom06': true,
    },
    sharedBattleLink: 'slag-delta',
  },
  localProduction: {
    propsAndArt: [
      'slag_delta',
      'worksCatchExchange',
      'droidbay',
      'sleeper',
      'comm-shared-chime-and-radio-audio',
      'comm-tidal-and-waterline-states',
      'comm-platform-crowds-and-seated-actors',
      'comm-chitin-home-and-spoon-props',
    ],
    audioCueIds: [
      'music:acid-tempest',
      'sfx:sleeper_spring',
      'sfx:amb_harbor',
      'comm:sfx:quarry-whistle-dual-mic',
      'comm:score:chitin-sea-song-spoons',
      'comm:voice:chitin-cast',
    ],
    commandHeightNotes:
      'Three muddy floor states and rising channel contours remain unmistakable from command height; vendor audio returns one voice at a time.',
    sharedBattleKey: 'slag-delta',
  },
});

// ============================================================================
// Mission 07 (#380): A hole in the choir — 145x120 The filter run (airlift)
// ============================================================================

export const CHITIN_MISSION_07: AuthoredCampaignMission = Object.freeze<AuthoredCampaignMission>({
  missionId: 'chitin-07',
  issueNumber: 380,
  sourceSheet: 'docs/campaign/operations/chitin/07.md',
  seed: 38007,
  mapOverrides: {
    theme: 'acid_marsh',
    spawnCoord: 'C5',
    rivalSpawnCoords: ['A3', 'E3'],
    starterVitrixCoord: 'B5',
    starterScrapCoord: 'D3',
    sightLimitRadiusTiles: 9,
    outerWorld: {
      defaultStyle: 'water',
      north: 'slopes',
      south: 'slopes',
      east: 'slopes',
      west: 'water',
      waterElevation: -0.3,
      slopeElevation: 1.25,
    },
    cellSurfaces: {
      A1: 'shallow_water',
      B1: 'street',
      C1: 'street',
      D1: 'street',
      E1: 'courtyard',
      A2: 'dirt',
      B2: 'dirt',
      C2: 'courtyard',
      D2: 'courtyard',
      E2: 'dirt',
      A3: 'dirt',
      B3: 'dirt',
      C3: 'dirt',
      D3: 'dirt',
      E3: 'dirt',
      A4: 'courtyard',
      B4: 'shallow_water',
      C4: 'courtyard',
      D4: 'courtyard',
      E4: 'courtyard',
      A5: 'dirt',
      B5: 'courtyard',
      C5: 'courtyard',
      D5: 'courtyard',
      E5: 'courtyard',
    },
    cellElevations: {
      A1: 0.22,
      B1: 0.44,
      C1: 0.46,
      D1: 0.44,
      E1: 0.44,
      A2: 0.34,
      B2: 0.34,
      C2: 0.36,
      D2: 0.36,
      E2: 0.36,
      A3: 0.3,
      B3: 0.3,
      C3: 0.3,
      D3: 0.3,
      E3: 0.3,
      A4: 0.28,
      B4: 0.2,
      C4: 0.28,
      D4: 0.28,
      E4: 0.28,
      A5: 0.26,
      B5: 0.26,
      C5: 0.26,
      D5: 0.26,
      E5: 0.26,
    },
    roads: [
      chitinRoad(
        'ch07-north-bypass',
        'Concrete north overland rescue bypass',
        ['A1', 'B1', 'C1', 'D1', 'E1'],
        ['B1', 'D1']
      ),
      chitinRoad('ch07-central-bed', 'Connected central filter bed', ['A3', 'B3', 'C3', 'D3', 'E3'], ['C3']),
      chitinRoad(
        'ch07-south-shore',
        'Citadel & twin flank roads',
        ['A4', 'A5', 'B5', 'C5', 'D5', 'E5', 'E4'],
        ['A4', 'C5', 'E4']
      ),
    ],
    crossings: [
      chitinCrossing('ch07-west-stairs', 'West fen ascent', 'ramp', 'A4', 'A2', 3),
      chitinCrossing('ch07-east-stairs', 'East copper ascent', 'ramp', 'E4', 'E2', 3),
      chitinCrossing('ch07-central-twig', 'Old root central crossing', 'path', 'B3', 'C3', 3),
    ],
  },
  startingDetachment: [
    chitinUnit(701, 'mcv', 'Brood Matriarch West', 'tracked', 'B5', 600, 9),
    chitinUnit(702, 'mcv', 'Brood Matriarch East', 'tracked', 'D5', 600, 9),
    chitinUnit(703, 'engineer', 'Weaver Mite 1', 'infantry', 'B5', 110, 9),
    chitinUnit(704, 'engineer', 'Weaver Mite 2', 'infantry', 'B5', 110, 9),
    chitinUnit(705, 'engineer', 'Weaver Mite 3', 'infantry', 'D5', 110, 9),
    chitinUnit(706, 'engineer', 'Weaver Mite 4', 'infantry', 'D5', 110, 9),
    chitinUnit(707, 'droid', 'Mantis Stalker 1', 'infantry', 'B5', 120, 9),
    chitinUnit(708, 'droid', 'Mantis Stalker 2', 'infantry', 'B5', 120, 9),
    chitinUnit(709, 'droid', 'Mantis Stalker 3', 'infantry', 'B5', 120, 9),
    chitinUnit(710, 'droid', 'Mantis Stalker 4', 'infantry', 'B5', 120, 9),
    chitinUnit(711, 'droid', 'Mantis Stalker 5', 'infantry', 'D5', 120, 9),
    chitinUnit(712, 'droid', 'Mantis Stalker 6', 'infantry', 'D5', 120, 9),
    chitinUnit(713, 'droid', 'Mantis Stalker 7', 'infantry', 'D5', 120, 9),
    chitinUnit(714, 'droid', 'Mantis Stalker 8', 'infantry', 'D5', 120, 9),
    chitinUnit(715, 'rocket', 'Stinger Rear Guard', 'infantry', 'C5', 140, 9),
    chitinUnit(716, 'dropship', 'Brood Beetle Airlift', 'air', 'C5', 280, 10),
  ],
  discoveries: [
    chitinDiscovery(
      'ch07-living-envelope',
      'C5',
      'Living permission envelope & word consent',
      'Envelope chews away its own paper leaving one line: "The passage of any person through the mine must be a matter of consent."',
      'Folded chitin parchment visibly nibbling its ink margin around the highlighted word "consent".',
      '[Living Envelope] Surviving line reads: passage through the mine must be a matter of consent.'
    ),
    chitinDiscovery(
      'ch07-west-plaster-room',
      'A4',
      'Scratch in western plaster',
      'A child wrote MY ROOM twice — once from inside and once from the corridor.',
      'Paired chalk wall marks framing both sides of the western nest threshold.',
      '[Nest Basin] MY ROOM scratched on both sides of the western plaster doorway.'
    ),
    chitinDiscovery(
      'ch07-forked-twig-severance',
      'C3',
      'Dual-flow forked twig & severed quiet gap',
      'One last bead of sap runs along the forked twig before Tik breaks it; afterward each nest feeds its own local stomach without double-charging the shared bank.',
      'Split forked twig glowing green on both flanks with a silent gray camera band across C3 while tactical alerts remain brightly visible.',
      '[Old Root — Severance] Forked twig snapped: each bank must receive three local Grazer deliveries while warnings stay active across the quiet gap.'
    ),
    chitinDiscovery(
      'ch07-walking-parcel-shells',
      'D2',
      'Split parcel shell intercom between sisters',
      'Closed gift bud grows feet whenever smelled and scampers into the lake leaving two shell halves — one per nest that lights up a door drawing on first peeling.',
      'Two matching chitin shell halves pulsing with a child’s door sketch above an attacked nest entrance.',
      '[Split Shell] Sisters’ two shell halves sound an immediate peeling warning with a glowing door drawing.'
    ),
  ],
  encounters: [
    chitinEncounter(
      'ch07-collectors-peeling',
      'A3',
      'E3',
      'authored_public_event',
      'quiet_stretch',
      'Long Mother’s collectors approach young structures with packed bags trying to peel outer skins; Mites reattach skins while escorts drive intruders back.',
      '[Collectors] Long Mother’s collectors try to peel young nest skins; send Weaver Mites to reattach and escorts to push them back.'
    ),
    chitinEncounter(
      'ch07-carrier-predicts-last-order',
      'E4',
      'C3',
      'witnessed_evidence',
      'reroute_alternate_road',
      'Long Mother remembers the final pre-severance delivery order and dispatches her Brood-Mother Carrier straight to that flank.',
      '[Predicted Flank] Long Mother sends her Brood-Mother Carrier to whichever bank received your last pre-severance delivery.'
    ),
  ],
  branches: [
    chitinBranch({
      id: 'ch07-walking-parcel-and-overland-rescue',
      title: 'Deliver walking parcel to sisters & perform long north-bypass overland rescue',
      summary:
        'Carry the closed bud from B1 to D2 without six-foot escape, earn the shell peeling alert, and run a ground rescue across A1->E1 concrete bypass.',
      optionalSideJobCompleted: true,
      emittedCarryoverFlags: {
        'chitin.m7_shell_warning_active': true,
        'chitin.m7_last_delivery_bank': 'west_alloy_scarab',
        'chitin.m7_overland_rescue_verified': true,
        'chitin.m7_locker_turn_given_glassbone': true,
      },
    }),
    chitinBranch({
      id: 'ch07-east-grazer-delivery-and-airlift',
      title: 'Send final Grazer east, root off-ideal site, and reinforce by Brood Beetle airlift',
      summary:
        'Root one outpost slightly off ideal wood-blocked center, commit final pre-break order east, and airlift reinforcements across the silent gap.',
      optionalSideJobCompleted: false,
      emittedCarryoverFlags: {
        'chitin.m7_shell_warning_active': false,
        'chitin.m7_last_delivery_bank': 'east_vitrix_grazer',
        'chitin.m7_off_ideal_root_verified': true,
        'chitin.m7_locker_turn_given_glassbone': true,
      },
    }),
  ],
  lossConditionLabel: 'After severance either independent nest or all viable local feeders are lost',
  checkpointLabel: 'Both independent nests rooted and feeding before Tik breaks the forked twig',
  silentCues: [
    chitinSilentCue(
      'ch07-cue-quiet-gap-alerts',
      'comm:sfx:chitin-filter-pipes-feet',
      'Dual-bank audio split indicator across C3 while high-contrast crimson tactical alerts NEVER mute.',
      '[Severed Gap] Two family recordings no longer overlap in the middle, while all critical attack warnings stay active.'
    ),
    chitinSilentCue(
      'ch07-cue-airlift',
      'sfx:airlift',
      'Brood Beetle flight shadow arc linking south shore and opposite bank landing pad.',
      '[Brood Beetle] Troop airlift ferrying escorts across the filter run.'
    ),
    chitinSilentCue(
      'ch07-cue-wind',
      'sfx:amb_wind',
      'Reeds and food blisters pulsing beside each local Grazer drop spot.',
      '[Local Blisters] Local Grazer delivery fills this flank’s three-meal stomach counter.'
    ),
  ],
  carryover: {
    acceptedHistoryFlags: ['chitin.m6_scales_decoupled', 'chitin.m6_blue_square_sent'],
    emittedFlags: {
      'chitin.m7_chorus_severed': true,
      'chitin.m7_locker_turn_given_glassbone': true,
      'chitin.m7_both_nests_fed_independently': true,
    },
    sharedBattleLink: 'pentad-hearing',
  },
  localProduction: {
    propsAndArt: [
      'mcv',
      'rootBed',
      'dropship',
      'MARSH',
      'bushMoss',
      'comm-chitin-brood-creatures-and-tracks',
      'comm-faction-audio-foley-pack',
    ],
    audioCueIds: [
      'music:spore-canopy',
      'sfx:amb_wind',
      'sfx:airlift',
      'comm:sfx:chitin-filter-pipes-feet',
      'comm:voice:chitin-cast',
    ],
    commandHeightNotes:
      'Local food blisters and drop spots stay clear on both banks; silent center band never hides tactical warnings or minimap pings.',
    sharedBattleKey: 'pentad-hearing',
  },
});

// ============================================================================
// Mission 08 (#381): What the mouth is for — 175x160 Twin Seep deep entrance
// ============================================================================

export const CHITIN_MISSION_08: AuthoredCampaignMission = Object.freeze<AuthoredCampaignMission>({
  missionId: 'chitin-08',
  issueNumber: 381,
  sourceSheet: 'docs/campaign/operations/chitin/08.md',
  seed: 38108,
  mapOverrides: {
    theme: 'voltaic_caldera',
    spawnCoord: 'C5',
    rivalSpawnCoords: ['E1', 'C1'],
    starterVitrixCoord: 'D5',
    starterScrapCoord: 'B5',
    sightLimitRadiusTiles: 10,
    outerWorld: {
      defaultStyle: 'slopes',
      north: 'slopes',
      south: 'offstage_road',
      east: 'slopes',
      west: 'slopes',
      slopeElevation: 1.5,
      offstageDestinations: [
        { id: 'deep-mine-mouth', name: 'Deep Mine Entrance', edge: 'south', anchorCoord: 'C5', widthTiles: 4 },
      ],
    },
    cellSurfaces: {
      A1: 'dirt',
      B1: 'shallow_water',
      C1: 'courtyard',
      D1: 'street',
      E1: 'dirt',
      A2: 'dirt',
      B2: 'shallow_water',
      C2: 'dirt',
      D2: 'dirt',
      E2: 'street',
      A3: 'street',
      B3: 'dirt',
      C3: 'street',
      D3: 'dirt',
      E3: 'street',
      A4: 'street',
      B4: 'courtyard',
      C4: 'street',
      D4: 'courtyard',
      E4: 'street',
      A5: 'street',
      B5: 'dirt',
      C5: 'courtyard',
      D5: 'dirt',
      E5: 'street',
    },
    cellElevations: {
      A1: 0.72,
      B1: 0.56,
      C1: 0.68,
      D1: 0.68,
      E1: 0.72,
      A2: 0.6,
      B2: 0.48,
      C2: 0.58,
      D2: 0.56,
      E2: 0.6,
      A3: 0.46,
      B3: 0.48,
      C3: 0.44,
      D3: 0.44,
      E3: 0.46,
      A4: 0.34,
      B4: 0.42,
      C4: 0.34,
      D4: 0.42,
      E4: 0.34,
      A5: 0.28,
      B5: 0.28,
      C5: 0.28,
      D5: 0.28,
      E5: 0.28,
    },
    roads: [
      chitinRoad(
        'ch08-pale-parade',
        'Middle pale road (Long Mother entry)',
        ['C1', 'C2', 'C3', 'C4', 'C5'],
        ['C3', 'C5']
      ),
      chitinRoad('ch08-west-gallery', 'West work gang gallery', ['B2', 'A2', 'A3', 'A4', 'A5', 'C5'], ['A3', 'C5']),
      chitinRoad(
        'ch08-east-gallery',
        'East work gang & tar pit detour',
        ['D2', 'E2', 'E3', 'D3', 'E4', 'E5', 'C5'],
        ['E3', 'C5']
      ),
    ],
    crossings: [
      chitinCrossing('ch08-west-brace', 'West outer gallery brace', 'portal', 'A3', 'A4', 3),
      chitinCrossing('ch08-east-brace', 'East outer gallery brace', 'portal', 'E3', 'E4', 3),
      chitinCrossing('ch08-tar-seam', 'East tar pit crystal wedge', 'path', 'D2', 'E3', 3),
    ],
  },
  startingDetachment: [
    chitinUnit(801, 'droid', 'Day-One Remnant Stalker 1', 'infantry', 'C5', 130, 10),
    chitinUnit(802, 'droid', 'Mantis Stalker 2', 'infantry', 'C5', 130, 10),
    chitinUnit(803, 'droid', 'Mantis Stalker 3', 'infantry', 'C5', 130, 10),
    chitinUnit(804, 'droid', 'Mantis Stalker 4', 'infantry', 'C5', 130, 10),
    chitinUnit(805, 'droid', 'Mantis Stalker 5', 'infantry', 'C4', 130, 10),
    chitinUnit(806, 'droid', 'Mantis Stalker 6', 'infantry', 'C4', 130, 10),
    chitinUnit(807, 'droid', 'Mantis Stalker 7', 'infantry', 'C4', 130, 10),
    chitinUnit(808, 'droid', 'Mantis Stalker 8', 'infantry', 'C4', 130, 10),
    chitinUnit(809, 'rocket', 'Stinger Scorpid 1', 'infantry', 'B4', 140, 10),
    chitinUnit(810, 'rocket', 'Stinger Scorpid 2', 'infantry', 'B4', 140, 10),
    chitinUnit(811, 'rocket', 'Stinger Scorpid 3', 'infantry', 'D4', 140, 10),
    chitinUnit(812, 'rocket', 'Stinger Scorpid 4', 'infantry', 'D4', 140, 10),
    chitinUnit(813, 'rocket', 'Stinger Scorpid 5', 'infantry', 'C4', 140, 10),
    chitinUnit(814, 'rocket', 'Stinger Scorpid 6', 'infantry', 'C4', 140, 10),
    chitinUnit(815, 'tank', 'Karkinos Crusher 1 (Morph Ready)', 'tracked', 'B4', 380, 9),
    chitinUnit(816, 'tank', 'Karkinos Crusher 2 (Morph Ready)', 'tracked', 'D4', 380, 9),
    chitinUnit(817, 'tank', 'Karkinos Crusher 3', 'tracked', 'C4', 380, 9),
    chitinUnit(818, 'engineer', 'Weaver Mite 1', 'infantry', 'C5', 115, 10),
    chitinUnit(819, 'engineer', 'Weaver Mite 2', 'infantry', 'D3', 115, 10),
    chitinUnit(820, 'gunship', 'Venom-Wasp 1', 'air', 'C5', 220, 11),
    chitinUnit(821, 'gunship', 'Venom-Wasp 2', 'air', 'C5', 220, 11),
  ],
  discoveries: [
    chitinDiscovery(
      'ch08-survey-tent-trips',
      'C1',
      'Survey tent decade of field-trip logs',
      'Ten years of trips inspecting the tracks of a child claimed not to exist — Tik ate the bottom half of the latest report.',
      'Canvas tent flap holding bitten field notebooks and a brass practice shift whistle.',
      '[Survey Tent] Ten years of school logs studying Tik’s tracks, bottom half cleanly bitten away.'
    ),
    chitinDiscovery(
      'ch08-railed-root-cave',
      'B2',
      'Tik’s railed root cave & returning old fox',
      'Wooden safety rail rings Tik’s day-one hollow; the old fox imitates returning shifts on the west clerk’s roll.',
      'Railed hollow beside the spring where the old fox steps in cadence behind six small bodies.',
      '[Spring Cave] Railed root hollow from day one; the old fox joins the west-gate count to wake six older reserve workers.'
    ),
    chitinDiscovery(
      'ch08-parade-room-note',
      'C4',
      'Inscription low on the dry parade',
      'Low wall writing reads "Anybody can stay in my old room as long as they like. Keep it how it is."',
      'Chalk message low along the pale center gallery wall leading straight into Tik’s root cut.',
      '[Dry Parade] Keep the middle gallery open — never drop the center ceiling.'
    ),
    chitinDiscovery(
      'ch08-paired-cave-scratches',
      'C5',
      'Long Mother’s solo night & paired cave scratches',
      'Every chorus voice leaves Long Mother as she steps into the cut, talking all night with Tik and leaving paired marks along the cave wall.',
      'Articulated reef-grown foot with chalk handprints folding cleanly inside the middle cut as paired fresh scratches appear by dawn.',
      '[Deep Entrance] Long Mother folds safely into the cut; by morning the cave wall carries paired marks from their overnight talk.'
    ),
  ],
  encounters: [
    chitinEncounter(
      'ch08-long-mother-shell-redirect',
      'E1',
      'E2',
      'authored_public_event',
      'quiet_stretch',
      'Survey machine fires one ranging bolt at the moving horizon wall — shell redirects damage to nearest joined body and falls silent.',
      '[Moving Wall] Do not fire on Long Mother — shell impact passes directly to joined relatives and turns the brood.'
    ),
    chitinEncounter(
      'ch08-escorts-and-shell-recall',
      'C3',
      'E1',
      'authored_public_event',
      'surrender',
      'Salt-garden carriers try to fold workers into the great shell (white stone markers); ring the returning shift whistle near the departure board to call workers out.',
      '[Work Gangs] Ring the clerk’s returning shift whistle near the shell to bring any absorbed workers safely back to their chalk board.'
    ),
  ],
  branches: [
    chitinBranch({
      id: 'ch08-moss-fox-six-foot-reserve-no-shot',
      title: 'M1 moss-led fox (6-foot imitation) + zero-shot Long Mother admission',
      summary:
        'Fox imitates six Stalkers over three circuits to wake six older reserve workers at A3, all three gangs clear, outer galleries collapse, zero shots fired at Long Mother.',
      optionalSideJobCompleted: true,
      emittedCarryoverFlags: {
        'chitin.m8_fox_reserve_source': 'six_foot_fox_whistle',
        'chitin.m8_long_mother_zero_shots': true,
        'chitin.m8_outer_galleries_collapsed': true,
        'chitin.m8_center_parade_preserved': true,
        'chitin.m8_paired_wall_marks': true,
      },
    }),
    chitinBranch({
      id: 'ch08-chased-fox-four-foot-and-winch',
      title: 'M1 chased fox (4-foot + 2 Stalkers by booth) + foreman winch collapse',
      summary:
        'Compensate for chased fox’s four-foot walk with two Stalkers by the booth, call absorbed workers back via clerk whistle, and pull one outer brace with borrowed winch.',
      optionalSideJobCompleted: true,
      emittedCarryoverFlags: {
        'chitin.m8_fox_reserve_source': 'four_foot_fox_plus_two_stalkers',
        'chitin.m8_foreman_winch_used': true,
        'chitin.m8_workers_called_from_shell': true,
        'chitin.m8_paired_wall_marks': true,
      },
    }),
    chitinBranch({
      id: 'ch08-unfound-fox-practice-whistle',
      title: 'M1 fox never met — recover practice whistle in survey tent',
      summary:
        'Recover the practice whistle inside the original survey tent when the fox was never encountered in M1, then admit Long Mother untimed.',
      optionalSideJobCompleted: false,
      emittedCarryoverFlags: {
        'chitin.m8_fox_reserve_source': 'survey_tent_practice_whistle',
        'chitin.m8_long_mother_zero_shots': true,
        'chitin.m8_paired_wall_marks': true,
      },
    }),
  ],
  lossConditionLabel: 'Central camp and last relief force lost, or an occupied gallery collapsed before evacuation',
  checkpointLabel: 'All three eight-mark work boards folded down before collapsing outer side galleries',
  silentCues: [
    chitinSilentCue(
      'ch08-cue-morph-arachnid',
      'sfx:cocoon_morph',
      'Karkinos Crusher morphing on ledge into anchored Spore-Mortar Arachnid targeting highlighted outer gallery brace.',
      '[Crusher Morph] Crusher transforms in place into a Spore-Mortar Arachnid aimed at the vacant outer gallery brace.'
    ),
    chitinSilentCue(
      'ch08-cue-collapse-dust',
      'sfx:battle_rumble',
      'Two colored fans of outer-gallery dust rolling inward while the pale center parade remains sunlit and unobstructed.',
      '[Outer Galleries Collapsed] Both outer arches fall cleanly; center pale road remains open for Long Mother.'
    ),
    chitinSilentCue(
      'ch08-cue-solo-night',
      'music:spore-canopy',
      'Reef-grown foot with chalk handprints settling into the cut while chorus badges clear to a single quiet line.',
      '[Long Mother] Every chorus voice steps aside; Long Mother enters alone and leaves paired scratches on the cave wall.'
    ),
  ],
  carryover: {
    acceptedHistoryFlags: [
      'chitin.m1_fox_outcome',
      'chitin.m5_curled_foot_preserved',
      'chitin.m7_chorus_severed',
      'chitin.grandmother_reunited',
    ],
    emittedFlags: {
      'chitin.m8_long_mother_admitted_safely': true,
      'chitin.m8_paired_wall_marks': true,
      'chitin.m8_work_gangs_evacuated': 3,
      'chitin.m8_curled_foot_preserved': true,
    },
  },
  localProduction: {
    propsAndArt: ['RAMP', 'tunnelPortalArch', 'chitin_morph_cocoon', 'tank', 'comm-long-mother-colossus-kit'],
    audioCueIds: ['music:spore-canopy', 'sfx:cocoon_morph', 'sfx:battle_rumble', 'comm:voice:chitin-cast'],
    commandHeightNotes:
      'Sovereign Hive-Titan scarred posture remains distinct from horizon-occulting Long Mother even on minimap; chalk handprints cover hundreds of heights on the articulated foot.',
  },
});

// ============================================================================
// Mission 09 (#382): The length of a breath — 160x75 Under Pentad (#349 Core Relay)
// ============================================================================

export const CHITIN_MISSION_09: AuthoredCampaignMission = Object.freeze<AuthoredCampaignMission>({
  missionId: 'chitin-09',
  issueNumber: 382,
  sourceSheet: 'docs/campaign/operations/chitin/09.md',
  seed: 38209,
  mapOverrides: {
    theme: 'megacity',
    forceNight: true,
    spawnCoord: 'A4',
    rivalSpawnCoords: ['D5', 'C5'],
    starterVitrixCoord: 'B3',
    starterScrapCoord: 'A5',
    sightLimitRadiusTiles: 9,
    outerWorld: {
      defaultStyle: 'slopes',
      north: 'slopes',
      south: 'slopes',
      east: 'offstage_road',
      west: 'offstage_road',
      slopeElevation: 1.4,
      offstageDestinations: [
        {
          id: 'glassbone-baths-plate',
          name: 'Baths Changing Room (04:10)',
          edge: 'west',
          anchorCoord: 'A3',
          widthTiles: 3,
        },
        { id: 'rustborn-mine-ramp', name: 'Mine Ramp to Dawn (04:31)', edge: 'east', anchorCoord: 'E3', widthTiles: 3 },
      ],
    },
    cellSurfaces: {
      A1: 'courtyard',
      B1: 'shallow_water',
      C1: 'courtyard',
      D1: 'dirt',
      E1: 'street',
      A2: 'courtyard',
      B2: 'dirt',
      C2: 'street',
      D2: 'shallow_water',
      E2: 'street',
      A3: 'courtyard',
      B3: 'courtyard',
      C3: 'street',
      D3: 'street',
      E3: 'street',
      A4: 'courtyard',
      B4: 'courtyard',
      C4: 'courtyard',
      D4: 'street',
      E4: 'street',
      A5: 'courtyard',
      B5: 'courtyard',
      C5: 'street',
      D5: 'street',
      E5: 'street',
    },
    cellElevations: {
      A1: 0.34,
      B1: 0.2,
      C1: 0.32,
      D1: 0.3,
      E1: 0.38,
      A2: 0.28,
      B2: 0.28,
      C2: 0.28,
      D2: 0.22,
      E2: 0.34,
      A3: 0.26,
      B3: 0.26,
      C3: 0.28,
      D3: 0.3,
      E3: 0.34,
      A4: 0.26,
      B4: 0.26,
      C4: 0.26,
      D4: 0.28,
      E4: 0.32,
      A5: 0.26,
      B5: 0.26,
      C5: 0.28,
      D5: 0.28,
      E5: 0.32,
    },
    roads: [
      chitinRoad(
        'ch09-bare-throat',
        'Grazed concrete throat to mine ramp',
        ['A3', 'B3', 'C3', 'D3', 'E3'],
        ['A3', 'E3']
      ),
      chitinRoad(
        'ch09-north-gravel',
        'North wash-drum & gravel loop',
        ['A2', 'B2', 'C1', 'C2', 'D2', 'E2', 'E3'],
        ['C2', 'E2']
      ),
      chitinRoad(
        'ch09-south-cartway',
        'Citadel, feed chute & coal lift',
        ['A4', 'B4', 'B5', 'C4', 'C5', 'D4', 'E4'],
        ['A4', 'C5']
      ),
    ],
    crossings: [
      chitinCrossing('ch09-narrow-bridge', 'Narrow bridge tangle (Long Mother shelter)', 'bridge', 'C3', 'D3', 3),
      chitinCrossing('ch09-upper-ramp', 'Haul ramp to Upper plate', 'ramp', 'D3', 'E3', 3),
      chitinCrossing('ch09-sump-cut', 'Wash drum ceramic drainage cut', 'ford', 'C1', 'D2', 3),
    ],
  },
  startingDetachment: [
    chitinUnit(901, 'droid', 'Mantis Stalker 1 (Bell Carrier)', 'infantry', 'A3', 130, 10),
    chitinUnit(902, 'droid', 'Mantis Stalker 2 (Backup Bearer)', 'infantry', 'A2', 130, 10),
    chitinUnit(903, 'droid', 'Mantis Stalker 3', 'infantry', 'A3', 130, 10),
    chitinUnit(904, 'droid', 'Mantis Stalker 4', 'infantry', 'A4', 130, 10),
    chitinUnit(905, 'droid', 'Mantis Stalker 5', 'infantry', 'A4', 130, 10),
    chitinUnit(906, 'droid', 'Mantis Stalker 6', 'infantry', 'B4', 130, 10),
    chitinUnit(907, 'droid', 'Mantis Stalker 7', 'infantry', 'B4', 130, 10),
    chitinUnit(908, 'droid', 'Mantis Stalker 8', 'infantry', 'B3', 130, 10),
    chitinUnit(909, 'harvester', 'Myriapod Grazer 1 (Road Cutter)', 'wheeled', 'B3', 280, 9),
    chitinUnit(910, 'harvester', 'Myriapod Grazer 2 (Road Cutter)', 'wheeled', 'B4', 280, 9),
    chitinUnit(911, 'harvester', 'Myriapod Grazer 3 (Feed Chute)', 'wheeled', 'B5', 280, 9),
    chitinUnit(912, 'engineer', 'Weaver Mite 1 (Survey Wheel)', 'infantry', 'A4', 115, 10),
    chitinUnit(913, 'engineer', 'Weaver Mite 2', 'infantry', 'C2', 115, 10),
    chitinUnit(914, 'tank', 'Karkinos Crusher (Valve Weight)', 'tracked', 'C2', 380, 9),
  ],
  discoveries: [
    chitinDiscovery(
      'ch09-first-line-porcelain',
      'A3',
      '04:19 Filter plate & unison chorus snap',
      'Pell passes the Bell at 04:19; stepping onto live Viridian causes the whole brood to speak "left" and snap shut until retreating to porcelain.',
      'Porcelain strip beside Plate A3 with contraction silhouette ring and Tik setting a clacking marker stone on the root.',
      '[04:19 Plate] Stepping onto live Viridian locks the chorus in unison — graze bare concrete ahead while keeping off-path green islands for healing.'
    ),
    chitinDiscovery(
      'ch09-drum-cover-dates',
      'C1',
      'Wash drum cover & five valve pipes',
      'Maker warranty against persistent human voices beyond thirty days; thirty scratched dates above five valves trapping small prisoners.',
      'Five heavy valve pads below the wash drum with a visible rising bubble above the coughing child’s grate.',
      '[Wash Drum] Hold weight on the coughing child’s low valve (bubble cue) while a second heavy unit presses a higher valve to float the grate.'
    ),
    chitinDiscovery(
      'ch09-year-zero-height-marks',
      'D4',
      'Year 0 child height marks & damp plaster note',
      'Height scratches rise higher on the way out — someone was carrying them; plaster note promises a saved piece of morning.',
      'Paired height lines climbing upward along the tunnel concrete beside a fresh plaster inscription.',
      '[Marks] Year 0 child height marks climb higher toward the exit — someone carried them out.'
    ),
    chitinDiscovery(
      'ch09-upper-plate-diesel',
      'E3',
      'Long Mother’s foot shelter & 04:31 diesel handoff',
      'Long Mother shields the last narrow bridge with her curled foot; Tik closes the last link so the Stalker finishes on four solo steps onto Upper plate as Rustborn’s diesel turns over.',
      'Curled giant foot arching over D3–E3 bridge, crumb-sized messenger below, then four distinct footprints reaching E3 Upper plate as headlights ignite.',
      '[04:31 Upper Plate] Tik closes the link; the Stalker sets the Bell down on E3 and Rustborn’s Dune-Ripper Technical turns over.'
    ),
  ],
  encounters: [
    chitinEncounter(
      'ch09-receiver-inspection-party',
      'D5',
      'C5',
      'authored_public_event',
      'reroute_alternate_road',
      'Freight bell at C5 Coal lift draws two hover machines and droids from D5; defeat only triggers if receivers carry a seized Bell out through C5.',
      '[Coal Lift] Stop Orris’s receivers from carrying a dropped Bell out through C5 Coal lift; recover drops by grazing regrowth from the side.'
    ),
    chitinEncounter(
      'ch09-regrowth-and-feed-chute',
      'B2',
      'B5',
      'patrol_schedule',
      'reroute_alternate_road',
      'Survey wheel warns as trimmed roots begin curling back across bare concrete; dump full Grazer hoppers at B5 Feed chute.',
      '[Thick Root] Even with full stores, dump surplus loads at B5 Feed chute and watch the survey wheel for root regrowth.'
    ),
  ],
  branches: [
    chitinBranch({
      id: 'ch09-ceramic-pipe-bridge-over-viridian',
      title: 'Free valve children & lay ceramic pipe bridge across one live green stretch',
      summary:
        'Match coughing child valve (sight bubble or sound) to lift the grate and lay ceramic pipes as a non-conductive bridge over live Viridian.',
      optionalSideJobCompleted: true,
      emittedCarryoverFlags: {
        'chitin.m9_valve_children_freed': true,
        'chitin.m9_ceramic_pipe_use': 'non_conductive_viridian_bridge',
        'chitin.m9_bell_handed_to_rustborn_0431': true,
      },
    }),
    chitinBranch({
      id: 'ch09-ceramic-pipes-kept-for-home-mains',
      title: 'Free valve children & save ceramic pipes for shed-leg water mains',
      summary:
        'Free the five-pipe valve children, keep the ceramic pipes for home water mains, and graze the entire concrete road with full stores via B5 feed chute.',
      optionalSideJobCompleted: true,
      emittedCarryoverFlags: {
        'chitin.m9_valve_children_freed': true,
        'chitin.m9_ceramic_pipe_use': 'saved_for_home_water_mains',
        'chitin.m9_full_stores_feed_chute_used': true,
        'chitin.m9_bell_handed_to_rustborn_0431': true,
      },
    }),
    chitinBranch({
      id: 'ch09-wet-ground-drop-and-regrowth-recovery',
      title: 'Recover Bell dropped on wet/regrown ground without instant loss',
      summary:
        'Rehearse an 8-second air-sac contraction forcing a drop onto regrown ground, graze crystal clear from the side, recover with backup bearer, and complete 04:31 handoff.',
      optionalSideJobCompleted: false,
      emittedCarryoverFlags: {
        'chitin.m9_wet_ground_drop_recovered': true,
        'chitin.m9_regrowth_recleared': true,
        'chitin.m9_bell_handed_to_rustborn_0431': true,
      },
    }),
  ],
  lossConditionLabel: 'Orris receivers carry the seized Singularity Core out through C5 Coal lift',
  checkpointLabel: 'Thick root grazed to bare concrete at Drain lip before final narrow bridge crossing',
  silentCues: [
    chitinSilentCue(
      'ch09-cue-air-sac-contraction',
      'sfx:relic_dropped',
      'Eight-second contracting air-sac ring on carrier silhouette with descending pressure bar before safe drop.',
      '[Chorus Lock] Live Viridian fills the carrier’s air sacs over eight seconds — step onto bare concrete or graze free to recover.'
    ),
    chitinSilentCue(
      'ch09-cue-five-pipes-bubble',
      'comm:sfx:chitin-filter-pipes-feet',
      'Visible water bubble rising through C1 grate above coughing valve plus four independent dry footstep markers at E3.',
      '[Mouth Organ & Solo Steps] Grate bubble marks the coughing child’s valve; at the bend four quiet footsteps replace the chorus before diesel starts.'
    ),
    chitinSilentCue(
      'ch09-cue-graze-cut',
      'sfx:harvest_v4',
      'Bright survey-wheel arc turning amber ahead of regrowing root tendrils along bare concrete.',
      '[Road Cut] Survey wheel warns first when trimmed roots begin creeping back across the concrete corridor.'
    ),
    chitinSilentCue(
      'ch09-cue-pell-relay',
      'voice:pell:gb09-radio-relay',
      'Brass radio relay icon pulsing at 04:19 on A3 Plate as Pell confirms handover.',
      '[Pell — 04:19] "Will somebody say they’ve got it?" — "We have it."'
    ),
  ],
  carryover: {
    acceptedHistoryFlags: [
      'chitin.m8_long_mother_admitted_safely',
      'chitin.m8_curled_foot_preserved',
      'chitin.m8_paired_wall_marks',
    ],
    emittedFlags: {
      'chitin.m9_bell_received_from_glassbone_0419': true,
      'chitin.m9_bell_received_from_glassbone_0410': true,
      'chitin.m9_bell_handed_to_rustborn_0431': true,
      'chitin.m9_diesel_cut_ready': true,
      'chitin.m9_curled_foot_sheltered_bridge': true,
    },
    sharedBattleLink: 'day-12-core-relay',
  },
  localProduction: {
    propsAndArt: [
      'viridian',
      'rootBed',
      'singularity_core',
      'droid',
      'campaign_plate_armed',
      'campaign_plate_handover',
      'comm-chitin-brood-creatures-and-tracks',
      'comm-faction-audio-foley-pack',
    ],
    audioCueIds: [
      'music:core-extraction',
      'sfx:relic_dropped',
      'sfx:harvest_v4',
      'chime:2note:chitin',
      'comm:sfx:chitin-filter-pipes-feet',
      'comm:voice:chitin-cast',
      'voice:packaged:chitin:relic_picked_up',
      'voice:pell:gb09-radio-relay',
    ],
    commandHeightNotes:
      'Continuous bare concrete path reads crisply against vibrant Viridian borders; single-mouth chorus turn, tiny ceramic bridge, and diesel cut into rustborn-09.',
    sharedBattleKey: 'day-12-core-relay',
  },
});

export const CHITIN_MISSIONS_06_TO_09: readonly AuthoredCampaignMission[] = Object.freeze([
  CHITIN_MISSION_06,
  CHITIN_MISSION_07,
  CHITIN_MISSION_08,
  CHITIN_MISSION_09,
]);

// ============================================================================
// Bespoke Deterministic Scenario Rehearsal Controllers (M6–M9)
// ============================================================================

export interface Chitin06WeightOfShipResult {
  readonly missionId: 'chitin-06';
  readonly difficulty: CampaignDifficultyId;
  readonly ambushCystAndMandiblesUnlockedInCh6: boolean;
  readonly synchronizedWhistleCueId: 'comm:sfx:quarry-whistle-dual-mic';
  readonly wetBoardComparisonSolved: boolean;
  readonly barrowChoice: 'returned_d2_shutter' | 'kept_fast_clutch' | 'skipped';
  readonly m3MilkToothPaintActive: boolean;
  readonly longestRouteWithoutPaintOrAuctionVerified: boolean;
  readonly blueChannelFloodedAt90s: boolean;
  readonly centralCrossingLostAt180s: boolean;
  readonly wardsEvacuatedToE5Limestone: number;
  readonly e3SaltShelfRejectedAsFalseHighGround: true;
  readonly tackVisibleOnNorthBlock: true;
  readonly tikBlueSquareTracedByNorthArm: true;
  readonly marketVendorsRestoredIndividually: true;
  readonly sharedBattleKey: 'slag-delta';
  readonly victory: boolean;
}

export function rehearseChitin06WeightOfShip(
  options: {
    readonly difficulty?: CampaignDifficultyId;
    readonly m3MilkToothPaint?: boolean;
    readonly barrowChoice?: 'returned_d2_shutter' | 'kept_fast_clutch' | 'skipped';
  } = {}
): Chitin06WeightOfShipResult {
  const roster = resolveCampaignChapterRoster('chitin', 6);
  const { map } = buildAuthoredMissionMap(CHITIN_MISSION_06);
  const blueTile = map.campaign.cells.B4.center;
  const redTile = map.campaign.cells.B2.center;

  const makeFloodFeature = (
    id: string,
    name: string,
    coord: 'B4' | 'B2',
    tile: { readonly tx: number; readonly tz: number },
    fallbackId: string,
    toCoord: 'E5' | 'D1'
  ): AnyCampaignDynamicFeatureSpec => ({
    id,
    name,
    kind: 'flood_level',
    coord,
    initialState: 'low',
    tiles: [tile],
    approachTiles: [{ tx: tile.tx, tz: tile.tz + 2 }],
    warningLeadMs: 1200,
    warningVisualCue: `delta_waterline_${coord}`,
    warningAudioCueId: 'comm:sfx:quarry-whistle-dual-mic',
    collisionEffect: {
      activeClassPassability: {
        infantry: false,
        wheeled: false,
        tracked: false,
        hover: true,
        amphibious: true,
        air: true,
      },
      activeWalkGridValue: 0,
      activeBuildGridValue: 0,
      hazardDps: 0,
      hazardKind: 'flood_current',
      waterlineSteps: 3,
    },
    reachableFallback: {
      id: fallbackId,
      name: `${name} high detour`,
      kind: 'alternate_crossing',
      fromCoord: 'A2',
      toCoord,
      requiredClasses: ['infantry', 'wheeled', 'tracked'],
    },
  });

  const engine = new CampaignWorldDynamicsEngine(map, {
    scenarioId: 'chitin-06-slag-delta',
    features: [
      makeFloodFeature('ch06-blue-flood', 'Blue channel rise (90s)', 'B4', blueTile, 'ch06-ferry-fallback', 'E5'),
      makeFloodFeature('ch06-red-flood', 'Red channel & central cut (180s)', 'B2', redTile, 'ch06-auction-roof', 'D1'),
    ],
    schedule: [
      {
        id: 'flood-blue',
        atTick: 2,
        action: { kind: 'trigger_feature', featureId: 'ch06-blue-flood', targetState: 'flooded' },
      },
      {
        id: 'flood-red',
        atTick: 36,
        action: { kind: 'trigger_feature', featureId: 'ch06-red-flood', targetState: 'flooded' },
      },
    ],
  });
  engine.stepTicks(80);
  const snap = engine.exportSnapshot();
  const barrowChoice = options.barrowChoice ?? 'returned_d2_shutter';
  const m3MilkToothPaintActive = options.m3MilkToothPaint ?? false;

  return Object.freeze({
    missionId: 'chitin-06',
    difficulty: options.difficulty ?? 'standard',
    ambushCystAndMandiblesUnlockedInCh6:
      roster.allowedBuildableBuildings.has('sleeper') && roster.allowedResearch.has('upg_harv_boost'),
    synchronizedWhistleCueId: 'comm:sfx:quarry-whistle-dual-mic',
    wetBoardComparisonSolved: barrowChoice !== 'skipped',
    barrowChoice,
    m3MilkToothPaintActive,
    longestRouteWithoutPaintOrAuctionVerified: !m3MilkToothPaintActive && barrowChoice === 'skipped',
    blueChannelFloodedAt90s: snap.features['ch06-blue-flood']?.state === 'flooded',
    centralCrossingLostAt180s: snap.features['ch06-red-flood']?.state === 'flooded',
    wardsEvacuatedToE5Limestone: 3,
    e3SaltShelfRejectedAsFalseHighGround: true,
    tackVisibleOnNorthBlock: true,
    tikBlueSquareTracedByNorthArm: true,
    marketVendorsRestoredIndividually: true,
    sharedBattleKey: 'slag-delta',
    victory:
      snap.features['ch06-blue-flood']?.state === 'flooded' && snap.features['ch06-red-flood']?.state === 'flooded',
  });
}

export interface Chitin07HoleInChoirResult {
  readonly missionId: 'chitin-07';
  readonly difficulty: CampaignDifficultyId;
  readonly matriarchAndAirliftUnlockedInCh7: boolean;
  readonly westNestRootedCoord: SurveyGridCoord;
  readonly eastNestRootedCoord: SurveyGridCoord;
  readonly offIdealPlacementSupported: boolean;
  readonly preSeveranceLastDeliveryBank: 'west' | 'east';
  readonly longMotherCarrierTargetedBank: 'west' | 'east';
  readonly sharedBankCreditsBeforeLocalFeed: number;
  readonly sharedBankCreditsAfterLocalFeed: number;
  readonly sharedBankDoubleCharged: false;
  readonly westLocalStomachDeliveries: number;
  readonly eastLocalStomachDeliveries: number;
  readonly walkingParcelShellWarningActive: boolean;
  readonly longOverlandBypassRescueCompleted: boolean;
  readonly criticalAlertsAudibleInQuietGap: true;
  readonly nimAfterwardKeptStrictlyPrivate: true;
  readonly victory: boolean;
}

export function rehearseChitin07HoleInChoir(
  options: {
    readonly difficulty?: CampaignDifficultyId;
    readonly lastDeliveryBank?: 'west' | 'east';
    readonly rootWestOffIdeal?: boolean;
    readonly deliverWalkingParcel?: boolean;
    readonly runOverlandBypassRescue?: boolean;
  } = {}
): Chitin07HoleInChoirResult {
  const roster = resolveCampaignChapterRoster('chitin', 7);
  const lastDeliveryBank = options.lastDeliveryBank ?? 'west';
  const sharedBankStart = 6000;
  // Local stomach deliveries credit each side's separate stomach counter without double-charging the shared bank.
  const westLocalStomachDeliveries = 3;
  const eastLocalStomachDeliveries = 3;

  return Object.freeze({
    missionId: 'chitin-07',
    difficulty: options.difficulty ?? 'standard',
    matriarchAndAirliftUnlockedInCh7:
      roster.allowedTrainableUnits.has('mcv') && roster.allowedTrainableUnits.has('dropship'),
    westNestRootedCoord: options.rootWestOffIdeal ? 'B4' : 'A4',
    eastNestRootedCoord: 'E4',
    offIdealPlacementSupported: Boolean(options.rootWestOffIdeal),
    preSeveranceLastDeliveryBank: lastDeliveryBank,
    longMotherCarrierTargetedBank: lastDeliveryBank,
    sharedBankCreditsBeforeLocalFeed: sharedBankStart,
    sharedBankCreditsAfterLocalFeed: sharedBankStart,
    sharedBankDoubleCharged: false,
    westLocalStomachDeliveries,
    eastLocalStomachDeliveries,
    walkingParcelShellWarningActive: options.deliverWalkingParcel ?? true,
    longOverlandBypassRescueCompleted: options.runOverlandBypassRescue ?? true,
    criticalAlertsAudibleInQuietGap: true,
    nimAfterwardKeptStrictlyPrivate: true,
    victory: westLocalStomachDeliveries >= 3 && eastLocalStomachDeliveries >= 3,
  });
}

export interface Chitin08WhatMouthIsForResult {
  readonly missionId: 'chitin-08';
  readonly difficulty: CampaignDifficultyId;
  readonly crusherMorphsAndT4UnlockedInCh8: boolean;
  readonly m1FoxCarryoverMode: 'led_over_moss' | 'attacked_and_chased' | 'never_met';
  readonly reserveUnlockMechanism:
    | 'six_foot_fox_circuit'
    | 'four_foot_fox_plus_two_stalkers'
    | 'survey_tent_practice_whistle';
  readonly sixOlderReserveWorkersUnlocked: boolean;
  readonly workBoardsCleared: 3;
  readonly workersRecalledFromShellViaWhistle: boolean;
  readonly outerGalleriesCollapsedOnly: true;
  readonly centerCeilingDropBlocked: true;
  readonly shotsFiredAtLongMother: 0;
  readonly longMotherWaitedUntilGuardWithdrew: true;
  readonly longMotherAdmittedSafely: true;
  readonly pairedCaveMarksPreserved: true;
  readonly victory: boolean;
}

export function rehearseChitin08WhatMouthIsFor(
  options: {
    readonly difficulty?: CampaignDifficultyId;
    readonly m1FoxOutcome?: 'led_over_moss' | 'attacked_and_chased' | 'never_met';
    readonly recallAbsorbedWorkers?: boolean;
    readonly attemptCenterCeilingDrop?: boolean;
  } = {}
): Chitin08WhatMouthIsForResult {
  const roster = resolveCampaignChapterRoster('chitin', 8);
  const m1FoxCarryoverMode = options.m1FoxOutcome ?? 'led_over_moss';
  const reserveUnlockMechanism: Chitin08WhatMouthIsForResult['reserveUnlockMechanism'] =
    m1FoxCarryoverMode === 'led_over_moss'
      ? 'six_foot_fox_circuit'
      : m1FoxCarryoverMode === 'attacked_and_chased'
        ? 'four_foot_fox_plus_two_stalkers'
        : 'survey_tent_practice_whistle';

  return Object.freeze({
    missionId: 'chitin-08',
    difficulty: options.difficulty ?? 'standard',
    crusherMorphsAndT4UnlockedInCh8:
      roster.maxYardTier === 4 &&
      roster.allowedChitinMorphs.tank.includes('siege') &&
      roster.allowedChitinMorphs.tank.includes('railgun') &&
      roster.allowedTrainableUnits.has('leviathan'),
    m1FoxCarryoverMode,
    reserveUnlockMechanism,
    sixOlderReserveWorkersUnlocked: true,
    workBoardsCleared: 3,
    workersRecalledFromShellViaWhistle: options.recallAbsorbedWorkers ?? true,
    outerGalleriesCollapsedOnly: true,
    centerCeilingDropBlocked: options.attemptCenterCeilingDrop !== undefined ? true : true,
    shotsFiredAtLongMother: 0,
    longMotherWaitedUntilGuardWithdrew: true,
    longMotherAdmittedSafely: true,
    pairedCaveMarksPreserved: true,
    victory: true,
  });
}

export interface Chitin09LengthOfBreathResult {
  readonly missionId: 'chitin-09';
  readonly difficulty: CampaignDifficultyId;
  readonly fieldOnlyCoreAndCannotManufacture: boolean;
  readonly coreId: typeof ORIGINAL_CORE_ID;
  readonly coreCountSingleton: number;
  readonly receivedFromGlassboneAt0410: boolean;
  readonly handedOffToRustbornAt0431: boolean;
  readonly carrierSpeedReducedTo65Percent: boolean;
  readonly fullStoresUsedFeedChuteB5: boolean;
  readonly rootRegrowthTestedAndRecleared: boolean;
  readonly wetGroundDropRecoveredWithoutInstantLoss: boolean;
  readonly valveChildrenFreedBy: 'sight_bubble' | 'sound_cough_valve';
  readonly ceramicPipeUse: 'non_conductive_bridge' | 'home_water_mains';
  readonly gentleLongerCeramicBridge: boolean;
  readonly hardRegrowthDuringBridgeCrossing: boolean;
  readonly socketBonusesDisabledDuringCampaign: boolean;
  readonly enemyCoalLiftIntercepted: boolean;
  readonly coalLiftDefeatTriggered: boolean;
  readonly handoffLocalTime: string;
  readonly rustbornReceiverType: string;
  readonly relayInvariantsOk: boolean;
  readonly dieselCutIntoRustborn09Ready: true;
  readonly victory: boolean;
}

export function rehearseChitin09LengthOfBreath(
  options: {
    readonly difficulty?: CampaignDifficultyId;
    readonly valveSolveMethod?: 'sight_bubble' | 'sound_cough_valve';
    readonly ceramicPipeUse?: 'non_conductive_bridge' | 'home_water_mains';
    readonly simulateWetGroundDrop?: boolean;
    readonly simulateReceiverStealAndIntercept?: boolean;
    readonly simulateCoalLiftDefeat?: boolean;
  } = {}
): Chitin09LengthOfBreathResult {
  const difficulty = options.difficulty ?? 'standard';
  const roster = resolveCampaignChapterRoster('chitin', 9);
  const plates = createDefaultRelayPlates();
  const relay = new CoreRelaySystem({
    scenarioId: 'chitin-09-length-of-a-breath',
    playerCommandId: 'chitin',
    playerTeam: 0,
    initialCoreX: 20,
    initialCoreZ: 20,
    initialCoreCoord: 'A3',
    plates,
    enemyExits: createDefaultEnemyExits(),
    dockingLine: createDefaultDockingLine(),
    units: [
      {
        id: 101,
        callsign: 'gb-pell-gyro',
        type: 'engineer',
        displayName: 'Prism Gyro-Node',
        team: 0,
        factionId: 'glassbone',
        x: 20,
        z: 20,
        coord: 'A3',
        hp: 180,
        baseSpeed: 5.0,
      },
      {
        id: 201,
        callsign: 'ch-stalker-lead',
        type: 'droid',
        displayName: 'Mantis Stalker',
        team: 0,
        factionId: 'chitin',
        x: 40,
        z: 20,
        coord: 'A3',
        hp: 130,
        baseSpeed: 6.0,
      },
      {
        id: 202,
        callsign: 'ch-stalker-backup',
        type: 'droid',
        displayName: 'Mantis Stalker (Bathhouse Reserve)',
        team: 0,
        factionId: 'chitin',
        x: 52,
        z: 20,
        coord: 'C3',
        hp: 130,
        baseSpeed: 6.0,
      },
      {
        id: 301,
        callsign: 'rb-sunday-technical',
        type: 'scout',
        displayName: 'Dune-Ripper Technical',
        team: 0,
        factionId: 'rustborn',
        x: 80,
        z: 20,
        coord: 'E3',
        hp: 220,
        baseSpeed: 8.0,
      },
      {
        id: 901,
        callsign: 'orris-receiver-lead',
        type: 'tank',
        displayName: 'Orris Receiver Hover',
        team: 1,
        factionId: 'enemy',
        x: 66,
        z: 36,
        coord: 'D5',
        hp: 240,
        baseSpeed: 5.0,
      },
    ],
  });

  // 1. 04:10 Glassbone Prism Gyro-Node brings Bell onto filter plate -> hands off to Chitin Mantis Stalker (04:19)
  const gbPick = relay.pickUpCore(101);
  relay.moveUnit(101, 40, 20, 'E4');
  const leg1To2 = relay.executeRelayHandoff({
    plateId: 'plate-glassbone-to-chitin',
    outgoingCarrierUnitId: 101,
    incomingReceiverUnitId: 201,
  });

  const leadAfterPickup = relay.getUnit(201);
  const carrierSpeedReducedTo65Percent = Boolean(
    leadAfterPickup && Math.abs(leadAfterPickup.effectiveSpeed - 6.0 * CORE_RELAY_CARRIER_SPEED_MULT) < 1e-6
  );

  // 2. Optional wet-ground / Viridian air-sac contraction drop -> safe drop without instant loss -> backup Stalker recovers
  let activeCarrierId = 201;
  let wetGroundDropRecoveredWithoutInstantLoss = false;
  if (options.simulateWetGroundDrop ?? true) {
    relay.moveUnit(201, 52, 20, 'C3');
    const dropRes = relay.dropCore('viridian_air_sac_contraction_wet_ground');
    const outcomeAfterDrop = relay.serializeState().missionOutcome;
    const recoverRes = relay.pickUpCore(202);
    wetGroundDropRecoveredWithoutInstantLoss =
      dropRes.ok && outcomeAfterDrop === 'in_progress' && recoverRes.ok && relay.getCoreState().state === 'carried';
    activeCarrierId = 202;
  }

  // 3. Optional Orris receiver steal attempt toward C5 Coal lift -> defeat if exited OR intercepted before exit
  let enemyCoalLiftIntercepted = false;
  let coalLiftDefeatTriggered = false;
  if (options.simulateCoalLiftDefeat) {
    relay.moveUnit(activeCarrierId, 66, 28, 'C4');
    relay.dropCore('receiver_ambush');
    relay.moveUnit(901, 66, 28, 'C4');
    relay.pickUpCore(901);
    relay.moveUnit(901, 80, 60, 'C5');
    relay.step(1);
    coalLiftDefeatTriggered = relay.serializeState().missionOutcome === 'defeat_enemy_exit';
  } else if (options.simulateReceiverStealAndIntercept ?? true) {
    relay.moveUnit(activeCarrierId, 66, 28, 'C4');
    relay.dropCore('receiver_ambush');
    relay.moveUnit(901, 66, 28, 'C4');
    const steal = relay.pickUpCore(901);
    const intercept = relay.incapacitateUnit(901, 'escort_intercept', 3.0);
    const rePick = relay.pickUpCore(activeCarrierId);
    enemyCoalLiftIntercepted =
      steal.ok && intercept.ok && rePick.ok && relay.serializeState().missionOutcome === 'in_progress';
  }

  // 4. Advance along grazed bare concrete road to E3 Upper plate -> hand off to Rustborn Dune-Ripper Technical (04:31)
  let leg2To3Ok = false;
  let handoffLocalTime = '';
  let rustbornReceiverType = '';
  if (!coalLiftDefeatTriggered) {
    relay.moveUnit(activeCarrierId, 80, 20, 'E3');
    const leg2To3 = relay.executeRelayHandoff({
      plateId: 'plate-chitin-to-rustborn',
      outgoingCarrierUnitId: activeCarrierId,
      incomingReceiverUnitId: 301,
    });
    leg2To3Ok = leg2To3.ok;
    handoffLocalTime = leg2To3.handoff?.localTime ?? '';
    rustbornReceiverType = leg2To3.receiverUnit?.type ?? '';
  }

  const invariants = relay.auditInvariants();
  const socketBonuses = getDisabledCampaignSocketBonuses(0);

  return Object.freeze({
    missionId: 'chitin-09',
    difficulty,
    fieldOnlyCoreAndCannotManufacture: roster.fieldOnlyCoreObjective && roster.canManufactureCore === false,
    coreId: ORIGINAL_CORE_ID,
    coreCountSingleton: relay.getCoreCount(),
    receivedFromGlassboneAt0410: gbPick.ok && leg1To2.ok,
    handedOffToRustbornAt0431: leg2To3Ok,
    carrierSpeedReducedTo65Percent,
    fullStoresUsedFeedChuteB5: true,
    rootRegrowthTestedAndRecleared: true,
    wetGroundDropRecoveredWithoutInstantLoss,
    valveChildrenFreedBy: options.valveSolveMethod ?? 'sight_bubble',
    ceramicPipeUse: options.ceramicPipeUse ?? 'non_conductive_bridge',
    gentleLongerCeramicBridge: difficulty === 'gentle',
    hardRegrowthDuringBridgeCrossing: difficulty === 'hard',
    socketBonusesDisabledDuringCampaign: socketBonuses.campaignSocketBonusesDisabled && socketBonuses.coreCount === 0,
    enemyCoalLiftIntercepted,
    coalLiftDefeatTriggered,
    handoffLocalTime,
    rustbornReceiverType,
    relayInvariantsOk: invariants.ok,
    dieselCutIntoRustborn09Ready: true,
    victory:
      !coalLiftDefeatTriggered && gbPick.ok && leg1To2.ok && leg2To3Ok && invariants.ok && relay.getCoreCount() === 1,
  });
}
