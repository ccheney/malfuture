/**
 * Aurelia Directorate Missions 06–09 ("An independent survey", "The draw",
 * "Going concern", "Eleven seconds of gold") — GitHub Issues #388–#391.
 *
 * Composes `missionKit.ts`, `#333` Aurelia chapter exceptions (Ch 6 Starshield/Geotap,
 * Ch 7 Sovereign Spire, Ch 8 full T4 & airlift, Ch 9 field-only Bell), `#343` delayed
 * Broadcast 3 clearing at Spire Stage 3, `airliftRules.ts`, and `#349` `CoreRelaySystem`
 * (`04:46` Rustborn Technical -> Valkyrie Skimmer -> `04:55` Ironbloom K-9 Striker).
 *
 * Pure deterministic domain module:
 * zero DOM, storage, fs, net, engine/render, ui, factionLore, or i18n imports.
 */

import { DROPSHIP_CAPACITY, DROPSHIP_COOLDOWN } from '../../../sim/airliftRules.js';
import { resolveBroadcastScript, type ResolvedBroadcastScript } from '../../broadcasts/index.js';
import {
  CoreRelaySystem,
  createDefaultEnemyExits,
  createDefaultRelayPlates,
  getDisabledCampaignSocketBonuses,
  getRelayLegSpec,
  type CampaignSocketBonusesState,
  type CoreRelayInvariantReport,
  type CoreRelayTerrainProbe,
} from '../../coreRelay/index.js';
import type { CampaignDifficultyId } from '../../types.js';
import { rehearseAuthoredMission, type AuthoredCampaignMission, type AuthoredMissionRunResult } from '../missionKit.js';
import { auCrossing, auRoad, buildAureliaMission } from './m01to05.js';

// ============================================================================
// Mission 06 (#388) — An independent survey (Terrace Mesa, Day 8, 165x150)
// ============================================================================

export const AURELIA_06_MISSION: AuthoredCampaignMission = buildAureliaMission({
  missionId: 'aurelia-06',
  issueNumber: 388,
  sheetNum: '06',
  seed: 38806,
  theme: 'terrace_mesa',
  spawnCoord: 'C5',
  rivalSpawnCoords: ['A5', 'E3'],
  surfaces: [
    ['C5', 'courtyard'],
    ['B5', 'dirt'],
    ['D5', 'courtyard'],
    ['E4', 'dirt'],
    ['D4', 'courtyard'],
    ['C4', 'courtyard'],
    ['B4', 'courtyard'],
    ['C3', 'courtyard'],
    ['A3', 'courtyard'],
    ['C1', 'courtyard'],
    ['D1', 'courtyard'],
    ['E1', 'courtyard'],
    ['A2', 'street'],
  ],
  elevations: {
    C5: 0.24,
    C4: 0.28,
    B4: 0.28,
    C3: 0.42,
    A3: 0.42,
    C1: 0.56,
    D1: 0.56,
    E1: 0.56,
  },
  starterVitrixCoord: 'E4',
  starterScrapCoord: 'B5',
  outerWorld: {
    defaultStyle: 'slopes',
    north: 'slopes',
    east: 'offstage_road',
    west: 'slopes',
    south: 'receding_city',
    slopeElevation: 0.68,
    cityElevation: 0.24,
  },
  roads: [
    auRoad(
      'au06-caravan-to-catch',
      'Caravan Road to Citadel, Lower Vents & Catch Terrace',
      ['E5', 'D5', 'C5', 'D4', 'C4', 'B4'],
      'arterial',
      4,
      ['C5', 'C4']
    ),
    auRoad(
      'au06-mesa-stair-spine',
      'Catch Terrace up Long Stairs to Sun & High Squares',
      ['C4', 'C3', 'C2', 'C1', 'D1', 'E1'],
      'arterial',
      4,
      ['C3', 'C1']
    ),
    auRoad(
      'au06-west-return-track',
      'Short Cut to West Square & Folded Rail',
      ['B4', 'A4', 'A3', 'A2', 'B1', 'C1'],
      'track',
      3,
      ['A3', 'A2']
    ),
  ],
  crossings: [
    auCrossing('au06-long-stairs-ramp', 'Travertine Escarpment Stairs Ramp', 'ramp', 'C3', 'C2', 4, 'ramp'),
    auCrossing('au06-depot-shade-lane', 'Weather Mirror Shadow Lane via Depot', 'path', 'E1', 'E2', 3, 'dirt'),
  ],
  sightLimitRadiusTiles: 9,
  units: [
    [101, 'scout', 'Outrider Survey Coupe #1', 'hover', 'C5', 140, false],
    [102, 'scout', 'Outrider Survey Coupe #2', 'hover', 'C5', 140, false],
    [103, 'skimmer', 'Valkyrie Skimmer #1', 'hover', 'C5', 175, false],
    [104, 'skimmer', 'Valkyrie Skimmer #2', 'hover', 'C5', 175, false],
    [105, 'rocket', 'Fusilier #1', 'infantry', 'C5', 110, false],
    [106, 'rocket', 'Fusilier #2', 'infantry', 'C5', 110, false],
    [107, 'rocket', 'Fusilier #3', 'infantry', 'C5', 110, false],
    [108, 'rocket', 'Fusilier #4', 'infantry', 'C5', 110, false],
    [109, 'engineer', 'Hostile Auditor', 'infantry', 'C5', 110, false],
    [110, 'mcv', 'Executive Charter-Rig', 'tracked', 'C5', 600, false],
  ],
  discoveries: [
    [
      'au06-disc-weather-ban',
      'E1',
      'Weather office · Hand-painted ban',
      '"No more proposals written on the underside of clouds. The school has a telescope."',
      'Weathered wooden sign nailed beside rattling tin-cup steam calendars at the E1 weather office.',
      'Caption: Hand-painted ban forbids cloud-underside proposals because the school has a telescope.',
    ],
    [
      'au06-disc-sighting-board',
      'C4',
      'By the mount',
      'Letters of the three hotels once visible from the Starshield pad painted across the calibration sighting board.',
      'Painted silhouette board angled beside the Mechazilla catch arms at C4.',
      'Caption: Calibration sighting board lists the three hotels June knows from Gale’s soap labels.',
    ],
    [
      'au06-disc-tech-entry',
      'D4',
      'A young technician’s entry',
      '"When the arms close I can feel Mother going up again, even when it’s something coming down."',
      'Open launch logbook propped beside the geothermal siphon vent gauge at D4.',
      'Caption: Launch technician’s entry notes feeling a departure whenever the catch arms close.',
    ],
  ],
  encounters: [
    [
      'au06-enc-appraiser-objection',
      'D3',
      'C2',
      'witnessed_evidence',
      'reroute_alternate_road',
      'Four private appraisers and hover cars descend Long stairs when payload locks; an Auditor filing a counterclaim at the rim field office recalls one car.',
      'SFX: Payload lock chime followed by counterclaim stamp calling one appraiser vehicle back.',
    ],
    [
      'au06-enc-freight-shutter-raid',
      'C4',
      'A5',
      'authored_public_event',
      'surrender',
      'Two light machines sortie from A5 Freight shed at liftoff trying to cut shutter power while both Starship and Super Heavy return within 23.5s.',
      'SFX: Orbital burn roar and Mechazilla catch-arm lock as shutter power holds.',
    ],
  ],
  branches: [
    [
      'unfogged-plate-kitchen-lunch',
      'Shadow-carried wet plate + full 3-square orbital pass + Sunday kitchen lunch',
      'Carry the wet negative in the powered survey-mirror shadow from E1 to A2 (revealing appraiser team via honeymoon cloud altitudes), recover both stages, read all 3 squares, and meet Sunday at lunch.',
      {
        'aurelia.m6_weather_plate': 'unfogged_honeymoon_cloud',
        'aurelia.m6_starshield_recovered': true,
        'aurelia.m6_three_squares_verified': true,
        'aurelia.m6_sunday_kitchen_met': true,
        'aurelia.m6_june_remembers_40_stops': true,
      },
      { optionalSideJobCompleted: true },
    ],
    [
      'fogged-plate-calibration-drum-fallback',
      'Fogged silhouette handbill + calibration drum validation of missed square',
      'Fog the wet plate (producing a silver driver silhouette used on June’s public handbill), use the returned calibration drum from the west lookout to validate the missed third square without revealing enemies, and meet Sunday.',
      {
        'aurelia.m6_weather_plate': 'fogged_silver_handbill',
        'aurelia.m6_calibration_drum_used': true,
        'aurelia.m6_three_squares_verified': true,
        'aurelia.m6_sunday_kitchen_met': true,
        'aurelia.m6_june_remembers_40_stops': true,
      },
      {
        orderIds: ['au06-disc-tech-entry', 'au06-disc-sighting-board', 'au06-disc-weather-ban'],
        optionalSideJobCompleted: true,
      },
    ],
  ],
  lossConditionLabel: 'All means to rebuild an Orbital Starshield Port or reach any clean launch square lost',
  checkpointLabel:
    'Orbital Starshield Port online on C4 (or west rise B4) with five satellites fitted before payload objection',
  silentCues: [
    [
      'au06-cue-mirror-shadow',
      'geotap_vent',
      'Powered survey-mirror casts a crisp dark ribbon distinct from sunlight shadows across the mesa; tin-cup steam calendars rattle at vents.',
      'SFX: Geothermal vent hiss and rattling tin cups; powered mirror shadow tracks cleanly toward A2.',
    ],
    [
      'au06-cue-launch-catch-breath',
      'comm:sfx:aurelia-ballot-drum-breath',
      'Real-time launch callouts stay in front while Starship & Super Heavy lock into Mechazilla arms within 23.5s (replayable on launch recorder).',
      'SFX: Child’s sudden intake of breath as Mechazilla catch arms close around the descending booster.',
    ],
    [
      'au06-cue-contact-strip',
      'launchpad_payload_lock',
      'Paper contact strip develops crisp ditch stills for Sun, High, and West squares (torn film ends mark incomplete sweeps until verified).',
      'SFX: Payload lock and optical shutter pass printing three clean launch squares onto June’s tray.',
    ],
    [
      'au06-cue-kitchen-door',
      'low-orbit-calm',
      'Sunday parks her kitchen with the bad axle on a stone; June’s little inspection body steps out of Orris’s half-face through the screen door.',
      '[Score — Low Orbit Calm] June meets Sunday at the kitchen screen door on the verified square.',
    ],
  ],
  acceptedHistoryFlags: ['aurelia.m5_all_five_trains_cleared'],
  emittedFlags: {
    'aurelia.m6_starshield_recovered': true,
    'aurelia.m6_three_squares_verified': true,
    'aurelia.m6_sunday_kitchen_met': true,
    'aurelia.m6_june_remembers_40_stops': true,
  },
  sharedBattleLink: 'terrace-mesa',
  propsAndArt: [
    'comm-paper-receipt-and-stamp-kit',
    'comm-aurelia-executive-and-commons-props',
    'comm-faction-audio-foley-pack',
    'campaign_paint_broken_yellow',
    'campaign_sign_district_pylon',
  ],
  audioCueIds: [
    'launchpad_payload_lock',
    'geotap_vent',
    'low-orbit-calm',
    'orbital-burn',
    'comm:sfx:aurelia-ballot-drum-breath',
    'voice:director:au08-pre-change-gale',
  ],
  commandHeightNotes:
    'Three travertine escarpment tiers, distinct powered survey-mirror shadow, steam wind-cup vents, Mechazilla clearance, and contact-strip tray read cleanly at command height.',
  sharedBattleKey: 'terrace-mesa',
});

// ============================================================================
// Mission 07 (#389) — The draw (Helios Commons, Day 10, 150x150)
// ============================================================================

export const AURELIA_07_MISSION: AuthoredCampaignMission = buildAureliaMission({
  missionId: 'aurelia-07',
  issueNumber: 389,
  sheetNum: '07',
  seed: 38907,
  theme: 'helios_commons',
  spawnCoord: 'C5',
  rivalSpawnCoords: ['D1', 'E2'],
  surfaces: [
    ['A5', 'shallow_water'],
    ['E5', 'shallow_water'],
    ['C5', 'courtyard'],
    ['B4', 'courtyard'],
    ['C4', 'courtyard'],
    ['D4', 'courtyard'],
    ['C3', 'courtyard'],
    ['E3', 'courtyard'],
    ['D2', 'courtyard'],
    ['A3', 'dirt'],
    ['B1', 'dirt'],
  ],
  starterVitrixCoord: 'B1',
  starterScrapCoord: 'A3',
  outerWorld: {
    defaultStyle: 'receding_city',
    south: 'water',
    east: 'water',
    north: 'receding_city',
    west: 'receding_city',
    waterElevation: -0.32,
    cityElevation: 0.24,
  },
  roads: [
    auRoad(
      'au07-nursery-to-dial',
      'Citadel through Nursery Wheel to Monumental Sundial & Broadcast Court',
      ['C5', 'C4', 'C3', 'D3', 'E3'],
      'arterial',
      4,
      ['C5', 'C3', 'E3']
    ),
    auRoad(
      'au07-west-maker-loop',
      'Cypress Bank to Maker Yard & Northern Green',
      ['C5', 'B5', 'A4', 'A3', 'A2', 'A1', 'B1', 'C1'],
      'arterial',
      4,
      ['A2', 'B1']
    ),
    auRoad(
      'au07-charge-hall-lane',
      'Warm/Cold Houses to Charge Hall & Government Pier',
      ['B4', 'C4', 'D4', 'D3', 'D2', 'E2'],
      'arterial',
      3
    ),
  ],
  crossings: [
    auCrossing('au07-wheel-door', 'Nursery Waterwheel Doorway', 'path', 'C4', 'C3', 3, 'concrete'),
    auCrossing('au07-north-steps', 'North Sundial Market Steps', 'ramp', 'C2', 'C3', 4, 'ramp'),
  ],
  sightLimitRadiusTiles: 9,
  units: [
    [101, 'engineer', 'Hostile Auditor #1', 'infantry', 'C5', 110, false],
    [102, 'engineer', 'Hostile Auditor #2', 'infantry', 'C5', 110, false],
    [103, 'tank', 'Centurion #1', 'tracked', 'C5', 280, false],
    [104, 'tank', 'Centurion #2', 'tracked', 'C5', 280, false],
    [105, 'tank', 'Centurion #3', 'tracked', 'C5', 280, false],
    [106, 'tank', 'Centurion #4', 'tracked', 'C5', 280, false],
    [107, 'droid', 'Vanguard Enforcer #1', 'infantry', 'C5', 120, false],
    [108, 'droid', 'Vanguard Enforcer #2', 'infantry', 'C5', 120, false],
    [109, 'droid', 'Vanguard Enforcer #3', 'infantry', 'C5', 120, false],
    [110, 'droid', 'Vanguard Enforcer #4', 'infantry', 'C5', 120, false],
    [111, 'droid', 'Vanguard Enforcer #5', 'infantry', 'C5', 120, false],
    [112, 'interceptor', 'Sunbird Interceptor #1', 'air', 'C5', 160, false],
    [113, 'interceptor', 'Sunbird Interceptor #2', 'air', 'C5', 160, false],
    [114, 'rocket', 'Fusilier #1', 'infantry', 'C5', 110, false],
    [115, 'rocket', 'Fusilier #2', 'infantry', 'C5', 110, false],
    [116, 'rocket', 'Fusilier #3', 'infantry', 'C5', 110, false],
    [117, 'rocket', 'Fusilier #4', 'infantry', 'C5', 110, false],
  ],
  discoveries: [
    [
      'au07-disc-ballot-list',
      'A2',
      'Under the ballot drum',
      'List of small jobs for the first lift winner ("Sweep. Feed fish. Send an account of the sky at half past four") continued in a child’s enormous pencil.',
      'Folded task list pinned beneath the belt-driven glass ballot cylinder at A2 Maker yard.',
      'Caption: First-lift job list continues in a child’s wide graphite handwriting.',
    ],
    [
      'au07-disc-fen-guestbook',
      'B4',
      'Fen’s guest book',
      '"They were sitting here with their tickets when one of the plants started doing that thing they do with the hand. Every single one of them reached out."',
      'Open linen-bound register resting on the Warm house potting bench beside three seedling trays.',
      'Caption: Ticket holders reached out together when a seedling unfolded its hand.',
    ],
    [
      'au07-disc-dial-shadow',
      'C3',
      'Left on the dial',
      '"Shadow rights secured until sunset. Shade provided after that hour at the discretion of the proprietor."',
      'Engraved brass plaque set into the C3 sundial step where the Sovereign Spire shadow falls.',
      'Caption: Sundial step plaque reserves shadow rights until sunset.',
    ],
  ],
  encounters: [
    [
      'au07-enc-stage1-crowd-theft',
      'E2',
      'B5',
      'authored_public_event',
      'reroute_alternate_road',
      'Rumor crowd climbs B5 Guest pier while 4 corporate guards spirit a seedling cart toward E2 Government pier; wet potting soil marks the intercept line.',
      'SFX: Crowd chatter at guest pier; wet potting soil trail reveals fleeing seedling cart.',
    ],
    [
      'au07-enc-stage2-barge-blackout',
      'D2',
      'D1',
      'patrol_schedule',
      'surrender',
      'Two hired barges from D1 push Charge hall; at Stage 3 completion a temporary blackout freezes the vote speech mid-word while fifty voices outside repeat it until lights return.',
      'SFX: Sovereign Spire stage lock; aqueduct glass bulbs dim then restore mid-word as the assembly vote clears.',
    ],
  ],
  branches: [
    [
      'balanced-copper-birds-stage3-vote',
      'Balanced copper birds drum + Stage 3 clears Broadcast 3 + 1-tray blackout survival',
      'Fit short/long belts on the maker-yard drum so all six weighted copper birds clear the wicket (5 precinct observers buy 30s), survive a blackout with 1 tray left, and transmit the Stage 3 vote.',
      {
        'aurelia.m7_ballot_drum': 'balanced_five_observers',
        'aurelia.m7_spire_stage_completed': 3,
        'aurelia.m7_wonder_countdown_disabled': true,
        'aurelia.m7_broadcast3_cleared': true,
        'aurelia.m7_surviving_trays': 1,
        'aurelia.m7_parade_cars_reversed': true,
      },
      { optionalSideJobCompleted: true },
    ],
    [
      'hand-draw-orris-blank-receivership',
      'Jammed drum -> June hand draw (Orris still draws the same blank & files receivership)',
      'Leave the copper-bird drum jammed so June conducts the draw by hand; Orris draws the identical losing ticket, folds a paper bird, and reverses the parade cars via receivership.',
      {
        'aurelia.m7_ballot_drum': 'june_hand_draw',
        'aurelia.m7_spire_stage_completed': 3,
        'aurelia.m7_broadcast3_cleared': true,
        'aurelia.m7_parade_cars_reversed': true,
      },
      {
        orderIds: ['au07-disc-fen-guestbook', 'au07-disc-dial-shadow', 'au07-disc-ballot-list'],
        optionalSideJobCompleted: false,
      },
    ],
  ],
  lossConditionLabel:
    'All three nursery trays lost, both nursery rooms destroyed, or no means left to finish Sovereign Spire broadcast',
  checkpointLabel: 'Sovereign Spire Stage 2 complete before upper-docks barge landing',
  silentCues: [
    [
      'au07-cue-aqueduct-bulbs',
      'wonder_stage',
      'Row of aqueduct glass bulbs visibly steps down under the Spire’s 100-power draw; final bulb outage pulses red until D2 substation or new reactor restores power.',
      'SFX: Sovereign Spire stage chime; aqueduct glass bulbs flicker as 100-unit power load engages.',
    ],
    [
      'au07-cue-drum-tick',
      'comm:sfx:aurelia-ballot-drum-breath',
      'Glass lottery cylinder rotates visibly beside six numbered copper birds; folded paper corners scrape past the wicket.',
      'SFX: Close-mic glass ballot drum ticking as folded menu-ticket corners scrape glass.',
    ],
    [
      'au07-cue-blackout-repeat-word',
      'solarpunk-equinox-reckoning',
      'During the 45s Broadcast court transmit blackout, the frozen speech word pulses in captions echoed by 50 voices outside until power restores.',
      '[Broadcast 3 — Restored at Spire Stage 3] Fifty hall voices repeat the frozen word until lights return.',
    ],
    [
      'au07-cue-parade-reversal',
      'voice:orris:au08-act-of-nature',
      'Gold parade cars receive staggered signal pips and turn 180 degrees one by one until the front row faces the Director.',
      '[Orris] Folds losing menu ticket into a paper bird and files receivership as gold parade cars turn round.',
    ],
  ],
  acceptedHistoryFlags: ['aurelia.m6_june_remembers_40_stops', 'aurelia.limo_driver', 'aurelia.sweeper_knows_name'],
  emittedFlags: {
    'aurelia.m7_spire_stage_completed': 3,
    'aurelia.m7_broadcast3_cleared': true,
    'aurelia.m7_receivership_filed': true,
    'aurelia.m7_parade_cars_reversed': true,
  },
  sharedBattleLink: 'pentad-hearing',
  propsAndArt: [
    'comm-aurelia-executive-and-commons-props',
    'comm-faction-audio-foley-pack',
    'campaign_lamp_service_lit',
    'campaign_lamp_off',
  ],
  audioCueIds: [
    'solarpunk-equinox-reckoning',
    'wonder_stage',
    'amb_solarpunk_commons',
    'comm:sfx:aurelia-ballot-drum-breath',
    'voice:sweeper:b3-visited-by-june',
    'voice:sweeper:b3-missed-visit',
    'voice:orris:au08-act-of-nature',
  ],
  commandHeightNotes:
    'Monumental C3 sundial steps, three-stage Sovereign Spire shadow, aqueduct glass bulb row, wet potting soil trail, and turning gold parade cars stay unmistakable from command height.',
  sharedBattleKey: 'pentad-hearing',
});

// ============================================================================
// Mission 08 (#390) — Going concern (Descent Yards, Day 11, 145x135)
// ============================================================================

export const AURELIA_08_MISSION: AuthoredCampaignMission = buildAureliaMission({
  missionId: 'aurelia-08',
  issueNumber: 390,
  sheetNum: '08',
  seed: 39008,
  theme: 'spire_causeway',
  spawnCoord: 'A4',
  rivalSpawnCoords: ['E1', 'D5'],
  surfaces: [
    ['A4', 'courtyard'],
    ['A3', 'dirt'],
    ['A5', 'dirt'],
    ['B4', 'street'],
    ['C4', 'street'],
    ['D4', 'courtyard'],
    ['E4', 'street'],
    ['E2', 'courtyard'],
    ['C1', 'courtyard'],
    ['C2', 'courtyard'],
    ['E3', 'courtyard'],
    ['B2', 'courtyard'],
    ['B3', 'courtyard'],
    ['B1', 'courtyard'],
  ],
  elevations: {
    A4: 0.24,
    C4: 0.24,
    E2: 0.28,
    B2: 0.44,
    C2: 0.44,
    C1: 0.56,
    E3: 0.44,
  },
  starterVitrixCoord: 'A3',
  starterScrapCoord: 'A5',
  outerWorld: {
    defaultStyle: 'receding_city',
    north: 'receding_city',
    east: 'offstage_road',
    west: 'receding_city',
    south: 'slopes',
    slopeElevation: 0.45,
    cityElevation: 0.24,
  },
  roads: [
    auRoad(
      'au08-main-ramp-cradle',
      'Citadel across Main Ramp to Last Cradle',
      ['A4', 'B4', 'C4', 'D4', 'E4', 'E2'],
      'arterial',
      4,
      ['A4', 'C4', 'E2']
    ),
    auRoad(
      'au08-roof-footbridge',
      'Roof Garden to Flight School, Fleet Office & Relay Roof',
      ['B3', 'B2', 'B1', 'C1', 'C2', 'D3', 'E3'],
      'arterial',
      3,
      ['B3', 'C2']
    ),
    auRoad(
      'au08-low-ramp-tow',
      'Face Shop across Shunter & Low Ramp to Cloud Motors',
      ['A5', 'B5', 'C5', 'D5', 'E5', 'E4'],
      'track',
      3
    ),
  ],
  crossings: [
    auCrossing(
      'au08-school-stair-fallback',
      'Flight School Grounded-Fleet Stair & Footbridge',
      'bridge',
      'B2',
      'C2',
      3,
      'concrete'
    ),
    auCrossing(
      'au08-annex-lift-walk',
      'Lift Shed Maintenance Bridge to Filing Annex',
      'bridge',
      'D4',
      'D3',
      3,
      'concrete'
    ),
  ],
  sightLimitRadiusTiles: 10,
  units: [
    [101, 'engineer', 'Hostile Auditor #1', 'infantry', 'A4', 110, false],
    [102, 'engineer', 'Hostile Auditor #2', 'infantry', 'A4', 110, false],
    [103, 'dropship', 'Halo Barge #1', 'air', 'A4', 260, false],
    [104, 'dropship', 'Halo Barge #2', 'air', 'A4', 260, false],
    [105, 'interceptor', 'Sunbird Interceptor #1', 'air', 'A4', 160, false],
    [106, 'interceptor', 'Sunbird Interceptor #2', 'air', 'A4', 160, false],
    [107, 'interceptor', 'Sunbird Interceptor #3', 'air', 'A4', 160, false],
    [108, 'interceptor', 'Sunbird Interceptor #4', 'air', 'A4', 160, false],
    [109, 'tank', 'Centurion #1', 'tracked', 'A4', 280, false],
    [110, 'tank', 'Centurion #2', 'tracked', 'A4', 280, false],
    [111, 'tank', 'Centurion #3', 'tracked', 'A4', 280, false],
    [112, 'droid', 'Vanguard Enforcer #1', 'infantry', 'A4', 120, false],
    [113, 'droid', 'Vanguard Enforcer #2', 'infantry', 'A4', 120, false],
    [114, 'droid', 'Vanguard Enforcer #3', 'infantry', 'A4', 120, false],
    [115, 'droid', 'Vanguard Enforcer #4', 'infantry', 'A4', 120, false],
    [116, 'rocket', 'Fusilier #1', 'infantry', 'A4', 110, false],
    [117, 'rocket', 'Fusilier #2', 'infantry', 'A4', 110, false],
  ],
  discoveries: [
    [
      'au08-disc-classroom-wall',
      'B1',
      'On the classroom wall',
      '"Everyone is afraid on the first descent. Please don’t take your passenger’s hand unless you’ve worked out who is flying."',
      'Pinned flight-school notice above the waiting third Hostile Auditor’s desk at B1.',
      'Caption: Classroom notice warns new pilots not to hold a passenger’s hand mid-descent.',
    ],
    [
      'au08-disc-record-salt',
      'E3',
      'Placard at the back of Record',
      '"Originals stored in salt. Visitors with exposed iron may apply at the desk for a thin coat of wax."',
      'Enamel archive placard beside the dual-signature sea-gate clearance safe at E3.',
      'Caption: Salt-vault placard offers wax for exposed iron beside the dual-signature sea-gate order.',
    ],
    [
      'au08-disc-portrait-sheet',
      'B5',
      'Portrait booth, discarded sheet',
      'The other halves of twelve people’s faces — and behind every one of them the same curious child on tiptoe.',
      'Silvered proof sheet hanging outside the B5 face-shop dark hood camera.',
      'Caption: Twelve discarded half-portraits each reveal the same curious child on tiptoe behind them.',
    ],
  ],
  encounters: [
    [
      'au08-enc-receiver-gunships',
      'C2',
      'E1',
      'patrol_schedule',
      'reroute_alternate_road',
      'Two receiver gunships patrol the Open well between roof pads; Sunbirds cover Halo Barge landings or hold at the 25s turnaround bay.',
      'SFX: Air rush and Halo Barge airlift thrusters banking over cloud floor.',
    ],
    [
      'au08-enc-cradle-cable-pull',
      'E2',
      'D5',
      'authored_public_event',
      'surrender',
      'Orris’s standby receivers send tow teams up D5 Low ramp (60s, 90s, 120s cable wind-up on last cradle); Sovereign Dreadnought holds C4 while Auditor puts E5 Cloud motors on local control.',
      'SFX: Heavy cable winch straining against chalk marks until halted by Relay roof cancellation seal.',
    ],
  ],
  branches: [
    [
      'fleet-first-developed-portrait',
      'Fleet Allocations first (C1 -> E3) + June unmasked portrait lift + mid-breath voice shift',
      'Take C1 Fleet office first (releasing relief flight from A2), develop June’s portrait for D4 Lift shed maintenance lift, cancel last cradle pull, and broadcast both signatures triggering the mid-breath voice shift.',
      {
        'aurelia.m8_capture_order': 'fleet_then_record',
        'aurelia.m8_portrait_outcome': 'developed_maintenance_lift',
        'aurelia.m8_june_unspent': true,
        'aurelia.m8_both_signatures_broadcast': true,
        'aurelia.m8_director_voice_state': 'native_unfiltered',
      },
      { optionalSideJobCompleted: true },
    ],
    [
      'record-first-grounded-fallback-ruined-halves',
      'Reverse capture (E3 -> C1) + ruined halves student door + grounded-fleet stair fallback',
      'Capture E3 Record office first (getting the sea-gate order early), show the two ruined portrait halves to B1 student to hold the E4 crew-walk door, and complete cancellation even if grounded via the school stair & footbridge.',
      {
        'aurelia.m8_capture_order': 'record_then_fleet',
        'aurelia.m8_portrait_outcome': 'ruined_halves_student_door',
        'aurelia.m8_grounded_stair_fallback_used': true,
        'aurelia.m8_both_signatures_broadcast': true,
        'aurelia.m8_director_voice_state': 'native_unfiltered',
      },
      {
        orderIds: ['au08-disc-record-salt', 'au08-disc-portrait-sheet', 'au08-disc-classroom-wall'],
        optionalSideJobCompleted: true,
      },
    ],
  ],
  lossConditionLabel:
    'Last nursery cradle towed off E2, permanent loss of Fleet or Record office, or no way to reach cancellation desk',
  checkpointLabel: 'First roof office captured before receiver towing party deploys up Low ramp',
  silentCues: [
    [
      'au08-cue-barge-iris-airlift',
      'airlift',
      'Lieutenant opens four fuselage iris windows on B3 (4-seat load, <=20-tile paired pads, 25s cooldown gauge).',
      'SFX: Halo Barge airlift thrusters spooling up across the cloud well.',
    ],
    [
      'au08-cue-june-borrow-face',
      'voice:june:au08-borrow-face',
      'Officers lay gold faceplates on the collateral table; June holds her half-face before entering Fleet Allocations.',
      '[June] "Can I have half an hour with mine? I need to go into an office where they’ve never seen me without it."',
    ],
    [
      'au08-cue-orris-act-of-nature',
      'voice:orris:au08-act-of-nature',
      'Both cover-up drafts (blame Soma / act of nature) stamp BLANK as June’s 05:17 photo and dual-signed sea-gate order broadcast across Vesper.',
      '[Orris] "I can still make this an act of nature." — Both cover-up statements returned blank.',
    ],
    [
      'au08-cue-director-midbreath-shift',
      'voice:director:au08-midbreath-shift',
      'Orbital faceplate telemetry bar drops dead on a sharp intake of breath; caption styling shifts from Gale’s gold telemetry to bare unfiltered text.',
      '[Director — Mid-Breath Voice Revocation] Borrowed Grandmother Gale voice cuts out mid-breath; Director’s small native voice emerges.',
    ],
  ],
  acceptedHistoryFlags: [
    'aurelia.m1_photo_0517_captured',
    'aurelia.m4_cold_store_drain_photo',
    'aurelia.m7_receivership_filed',
    'aurelia.gale_nameplate_accepted',
  ],
  emittedFlags: {
    'aurelia.m8_cradle_saved': true,
    'aurelia.m8_both_signatures_broadcast': true,
    'aurelia.m8_coverup_statements_blank': true,
    'aurelia.m8_director_voice_state': 'native_unfiltered',
  },
  propsAndArt: [
    'comm-aurelia-executive-and-commons-props',
    'comm-working-shutters-and-windows',
    'comm-faction-audio-foley-pack',
    'campaign_door_shutter_open',
    'campaign_plate_armed',
  ],
  audioCueIds: [
    'skyline-mist',
    'air_rush',
    'airlift',
    'voice:june:au08-borrow-face',
    'voice:orris:au08-act-of-nature',
    'voice:director:au08-pre-change-gale',
    'voice:director:au08-midbreath-shift',
    'voice:director:au08-post-change-native',
  ],
  commandHeightNotes:
    'Three elevated roof terraces over cloud floor, 4-seat iris windows, hoisted nursery cradles on chalk-marked cables, and mid-breath telemetry cutoff read cleanly from command height.',
});

// ============================================================================
// Mission 09 (#391) — Eleven seconds of gold (The public pier, Day 12, 150x115)
// ============================================================================

export const AURELIA_09_MISSION: AuthoredCampaignMission = buildAureliaMission({
  missionId: 'aurelia-09',
  issueNumber: 391,
  sheetNum: '09',
  seed: 39109,
  theme: 'sunken_harbor',
  spawnCoord: 'D5',
  rivalSpawnCoords: ['E1', 'B2'],
  surfaces: [
    ['C3', 'shallow_water'],
    ['C4', 'shallow_water'],
    ['B5', 'shallow_water'],
    ['D5', 'courtyard'],
    ['E5', 'dirt'],
    ['C5', 'dirt'],
    ['D4', 'courtyard'],
    ['E4', 'street'],
    ['B4', 'courtyard'],
    ['B3', 'courtyard'],
    ['A4', 'courtyard'],
    ['A3', 'street'],
    ['C2', 'courtyard'],
  ],
  starterVitrixCoord: 'E5',
  starterScrapCoord: 'C5',
  outerWorld: {
    defaultStyle: 'water',
    north: 'receding_city',
    east: 'offstage_road',
    west: 'offstage_road',
    south: 'water',
    waterElevation: -0.42,
    cityElevation: 0.24,
  },
  roads: [
    auRoad(
      'au09-sea-wall-footpath',
      'Citadel & Supply Float along Broken Sea Wall to Apron & Inner Lights',
      ['D5', 'C5', 'B4', 'B3', 'A4', 'A3'],
      'arterial',
      4,
      ['D5', 'B3', 'A3']
    ),
    auRoad(
      'au09-straight-buoy-crossing',
      'Truck Plate across Buoy Line to Striker Plate (04:46 -> 04:55)',
      ['E4', 'D4', 'C4', 'B4', 'B3', 'A3'],
      'arterial',
      4,
      ['E4', 'A3']
    ),
    auRoad(
      'au09-hotel-covered-route',
      'Road End under Hotel Banquet & Heavy Toll to Striker Plate',
      ['E4', 'E3', 'E2', 'D2', 'C2', 'B2', 'A2', 'A3'],
      'arterial',
      3
    ),
  ],
  crossings: [
    auCrossing('au09-pontoon-wall-1', 'Broken Sea Wall Pontoon Link', 'bridge', 'C5', 'B4', 3, 'concrete'),
    auCrossing(
      'au09-dome-overlap-span',
      'Ten-Tile Golden Dome Overlap Span (B3 <-> A4)',
      'bridge',
      'B3',
      'A4',
      4,
      'concrete'
    ),
  ],
  neonRain: true,
  sightLimitRadiusTiles: 10,
  units: [
    [101, 'skimmer', 'Valkyrie Skimmer #1 (Bell Carrier)', 'hover', 'D5', 175, false],
    [102, 'skimmer', 'Valkyrie Skimmer #2 (Reserve)', 'hover', 'D5', 175, false],
    [103, 'skimmer', 'Valkyrie Skimmer #3', 'hover', 'D5', 175, false],
    [104, 'scout', 'Outrider Coupe', 'hover', 'D5', 140, false],
    [105, 'interceptor', 'Sunbird Interceptor #1', 'air', 'D5', 160, false],
    [106, 'interceptor', 'Sunbird Interceptor #2', 'air', 'D5', 160, false],
    [107, 'interceptor', 'Sunbird Interceptor #3', 'air', 'D5', 160, false],
    [108, 'dropship', 'Halo Barge #1', 'air', 'D5', 260, false],
    [109, 'dropship', 'Halo Barge #2', 'air', 'D5', 260, false],
    [110, 'engineer', 'Hostile Auditor #1', 'infantry', 'D5', 110, false],
    [111, 'engineer', 'Hostile Auditor #2', 'infantry', 'D5', 110, false],
    [112, 'rocket', 'Fusilier #1', 'infantry', 'D5', 110, false],
    [113, 'rocket', 'Fusilier #2', 'infantry', 'D5', 110, false],
    [114, 'rocket', 'Fusilier #3', 'infantry', 'D5', 110, false],
    [115, 'rocket', 'Fusilier #4', 'infantry', 'D5', 110, false],
  ],
  discoveries: [
    [
      'au09-disc-pier-rainwater',
      'B3',
      'On the pier',
      'The first rainwater ever collected by a director on Vesper is on sale by the drop in three colors, including rose.',
      'Three tiny glass phials glistening on a timber crate beside the Apron light projector at B3.',
      'Caption: Dockers sell drops of the Director’s first surface rainwater in three colors, including rose.',
    ],
    [
      'au09-disc-menu-back',
      'C2',
      'Menu back',
      'A calculation of how much sea will fit inside the underwater dining room, with the manager’s scribble: "Wrong way round."',
      'Dry laminated banquet menu resting near the stair alcove above the flooded dining tables.',
      'Caption: Manager’s calculation on the menu back reads "Wrong way round."',
    ],
    [
      'au09-disc-onn-mic-native',
      'A4',
      'An ONN microphone, still recording',
      'The Director’s new, alarmingly high native voice singing a pilot through the last twelve feet of blind docking; the note falters and someone below takes it up.',
      'Live red tally light pulsing on an ONN tripod beside the Inner light concrete island.',
      'Caption: Director’s unfiltered native voice sings the pilot home through twelve feet of rain.',
    ],
  ],
  encounters: [
    [
      'au09-enc-fleet-berth-sweep',
      'C3',
      'E1',
      'authored_public_event',
      'reroute_alternate_road',
      'Receiving the Bell at 04:46 lights its beacon; Orris’s fleet sweeps out of E1 while 4 Centurions wait under the hotel unless lured onto the causeway.',
      'SFX: Relic alert beacon; eleven gold roof panes light one second apart shielding the pier.',
    ],
    [
      'au09-enc-banquet-waiter-blinds',
      'C2',
      'B2',
      'patrol_schedule',
      'quiet_stretch',
      'Creeping silently after the third fish school avoids hotel shutters; rushing raises blinds alerting a patrol until calmed with a dry menu from A1 Stair road.',
      'SFX: Venetian blinds rattling open, then lowering quietly once the dry stair menu is delivered.',
    ],
  ],
  branches: [
    [
      'missed-surge-water-recovery-quiet-plaque',
      'Miss first surge + water drop recovery + quiet lectern plaque (bird says "where")',
      'Receive Bell from Rustborn Technical at 04:46, miss first surge & recover Core from water onto reserve Skimmer after 25s cool, recover lectern plaque quietly (bird says "where" + visible wing), and hand off to Ironbloom Striker at 04:55.',
      {
        'aurelia.m9_bell_received_0446': true,
        'aurelia.m9_missed_surge_recovered': true,
        'aurelia.m9_water_drop_recovered': true,
        'aurelia.m9_lectern_plaque_recovered': true,
        'aurelia.lectern_plaque_recovered': true,
        'local-au-lectern-plaque': 'recover-plaque-bird-says-where',
        'aurelia.m9_hotel_response': 'quiet_passage',
        'aurelia.m9_bird_word': 'where',
        'aurelia.m9_bell_handed_to_ironbloom_0455': true,
      },
      { optionalSideJobCompleted: true },
    ],
    [
      'raised-blinds-menu-hotel-route',
      'Hotel route under 4 Centurions + raised blinds calmed with dry stair menu',
      'Trigger the banquet waiter’s blinds and calm him using the dry menu from A1 Stair road, take the longer covered hotel pool route past lured Centurions, and hand off the Bell at 04:55.',
      {
        'aurelia.m9_bell_received_0446': true,
        'aurelia.m9_crossing_route': 'hotel_covered_pools',
        'aurelia.m9_lectern_plaque_recovered': true,
        'aurelia.lectern_plaque_recovered': true,
        'local-au-lectern-plaque': 'recover-plaque-bird-says-where',
        'aurelia.m9_hotel_response': 'raised_blinds_calmed_with_menu',
        'aurelia.m9_bird_word': 'where',
        'aurelia.m9_bell_handed_to_ironbloom_0455': true,
      },
      {
        orderIds: ['au09-disc-menu-back', 'au09-disc-pier-rainwater', 'au09-disc-onn-mic-native'],
        optionalSideJobCompleted: true,
      },
    ],
  ],
  lossConditionLabel:
    'Original Singularity Core taken off Fleet berth (E1), or all crossing craft and replacement capacity lost',
  checkpointLabel: 'Broken sea wall held with both Apron light (B3) and Inner light (A4) projectors operable',
  silentCues: [
    [
      'au09-cue-eleven-panes-gold',
      'aegis_shield',
      'Eleven separately dimmable gold roof panes ignite sequentially across the 10-tile B3–A4 gap and extinguish one second apart — playable without any clock display.',
      'SFX: Overlapping Aegis domes locking into eleven gold roof panes over the sheltered pier crowd.',
    ],
    [
      'au09-cue-bird-where-wing-reflection',
      'comm:sfx:aurelia-pier-shelter-bird',
      'When both projectors phase together, a white bird wing pokes visibly out of the stilted lectern’s microphone hole beside Gate 47’s gold reflection on the water.',
      'SFX: Dock bird leans from the lectern birdhouse saying "where" over sheltered crowd murmurs.',
    ],
    [
      'au09-cue-native-blind-docking',
      'voice:director:au08-post-change-native',
      'Director’s small unfiltered native voice guides the last twelve feet on open mic; reflection in hull shows kitchen, lectern, and dockworker putting everything down.',
      '[Director — Native Voice] "Hold steady on the gold roof, twelve feet left. Come in slow, I’ve got the light."',
    ],
    [
      'au09-cue-orris-windowless-office',
      'voice:orris:au08-act-of-nature',
      'Private orbital handset blinks once after K-9 Striker takes the case at A3; June glances toward the rain-streaked pier horizon.',
      '[Orris] "If it works, you can have my office." / [June] "It has no windows."',
    ],
    [
      'au09-cue-bell-beacon-alert',
      'relic_alert',
      'Global Core beacon ring pulses across all teams when lifted off E4 Truck plate at 04:46 until handed to Ironbloom K-9 Striker at A3 at 04:55.',
      'SFX: Singularity Core beacon chime — 04:46 Valkyrie Skimmer crossing to 04:55 Striker plate.',
    ],
  ],
  acceptedHistoryFlags: [
    'aurelia.m8_director_voice_state',
    'aurelia.m8_cradle_saved',
    'aurelia.gale_nameplate_accepted',
  ],
  emittedFlags: {
    'aurelia.m9_bell_received_0446': true,
    'aurelia.m9_bell_handed_to_ironbloom_0455': true,
    'aurelia.m9_eleven_seconds_crossed': true,
    'aurelia.m9_lectern_plaque_recovered': true,
    'aurelia.lectern_plaque_recovered': true,
    'local-au-lectern-plaque': 'recover-plaque-bird-says-where',
    'aurelia.m9_bird_word': 'where',
    'aurelia.m9_ready_for_last_lift': true,
  },
  sharedBattleLink: 'relay-day12-0446-rustborn-to-aurelia',
  propsAndArt: [
    'comm-aurelia-lectern-and-dock-bird',
    'comm-platform-crowds-and-seated-actors',
    'comm-faction-audio-foley-pack',
    'campaign_plate_handover',
    'campaign_lamp_service_lit',
  ],
  audioCueIds: [
    'aurelia-citadel',
    'aegis_shield',
    'relic_alert',
    'chime:2note:aurelia',
    'comm:sfx:aurelia-pier-shelter-bird',
    'voice:director:au08-post-change-native',
    'voice:orris:au08-act-of-nature',
    'voice:packaged:aurelia:relic_picked_up',
  ],
  commandHeightNotes:
    'Eleven separately dimmable gold roof panes, 10-tile B3/A4 projector gap, stilted lectern birdhouse white wing, and hull/Gate 47 gold reflection read cleanly without a clock display.',
  sharedBattleKey: 'relay-day12-0446-rustborn-to-aurelia',
});

export const AURELIA_MISSIONS_06_TO_09: readonly AuthoredCampaignMission[] = Object.freeze([
  AURELIA_06_MISSION,
  AURELIA_07_MISSION,
  AURELIA_08_MISSION,
  AURELIA_09_MISSION,
]);

// ============================================================================
// Mission-Specific Domain Evaluators for Act II–III (#388–#391)
// ============================================================================

export interface Aurelia06SurveyResult {
  readonly run: AuthoredMissionRunResult;
  readonly padCoord: 'C4' | 'B4';
  readonly stackCost: { readonly credits: 2325; readonly alloy: 415 };
  readonly satellitesLoaded: 5;
  readonly flightDurationSec: 23.5;
  readonly stagesCaught: readonly ['Super Heavy', 'Starship'];
  readonly replacementStackGrantAvailableOnce: true;
  readonly squaresVerified: readonly ['C3', 'C1', 'A3'];
  readonly finalPassThreeQuarterDarkness: true;
  readonly weatherPlateOutcome: 'unfogged_honeymoon_cloud' | 'fogged_silver_handbill';
  readonly calibrationDrumUsed: boolean;
  readonly calibrationDrumRevealsMovingEnemies: false;
  readonly rustbornReconciliation: {
    readonly sharedBattleKey: 'terrace-mesa';
    readonly metSundayAtLunch: true;
    readonly juneSteppedOutOfOrrisHalfFace: true;
    readonly juneRemembersConversationForMission07: true;
  };
}

export function rehearseAurelia06TerraceMesa(
  opts: {
    readonly padCoord?: 'C4' | 'B4';
    readonly weatherPlateOutcome?: 'unfogged_honeymoon_cloud' | 'fogged_silver_handbill';
    readonly useCalibrationDrum?: boolean;
    readonly difficulty?: CampaignDifficultyId;
  } = {}
): Aurelia06SurveyResult {
  const padCoord = opts.padCoord ?? 'C4';
  const weatherPlateOutcome = opts.weatherPlateOutcome ?? 'unfogged_honeymoon_cloud';
  const useCalibrationDrum = opts.useCalibrationDrum ?? false;
  const run = rehearseAuthoredMission(AURELIA_06_MISSION, {
    routeId: `au06-${padCoord}-${weatherPlateOutcome}-${useCalibrationDrum ? 'drum' : 'orbital'}`,
    routeKind: useCalibrationDrum ? 'branch' : 'standard',
    difficulty: opts.difficulty ?? 'standard',
    emittedCarryoverFlags: {
      'aurelia.m6_weather_plate': weatherPlateOutcome,
      'aurelia.m6_calibration_drum_used': useCalibrationDrum,
      'aurelia.m6_june_remembers_40_stops': true,
    },
  });
  return {
    run,
    padCoord,
    stackCost: { credits: 2325, alloy: 415 },
    satellitesLoaded: 5,
    flightDurationSec: 23.5,
    stagesCaught: ['Super Heavy', 'Starship'],
    replacementStackGrantAvailableOnce: true,
    squaresVerified: ['C3', 'C1', 'A3'],
    finalPassThreeQuarterDarkness: true,
    weatherPlateOutcome,
    calibrationDrumUsed: useCalibrationDrum,
    calibrationDrumRevealsMovingEnemies: false,
    rustbornReconciliation: {
      sharedBattleKey: 'terrace-mesa',
      metSundayAtLunch: true,
      juneSteppedOutOfOrrisHalfFace: true,
      juneRemembersConversationForMission07: true,
    },
  };
}

export interface Aurelia07TheDrawResult {
  readonly run: AuthoredMissionRunResult;
  readonly spireStagesCompleted: 3;
  readonly wonderVictoryCountdownDisabled: true;
  readonly broadcast3BeforeStage3: ResolvedBroadcastScript;
  readonly broadcast3AtStage3: ResolvedBroadcastScript;
  readonly broadcast3ClearedByStage3: boolean;
  readonly sweeperKnowsDirectorName: boolean;
  readonly copperBirdOutcome: 'balanced_five_observers' | 'june_hand_draw';
  readonly orrisDrawsLosingBlankInBothTellings: true;
  readonly survivingTraysAtVote: number;
  readonly blackoutMidWordSurvived: true;
  readonly paradeCarsReversedOnOrrisLoss: true;
}

export function rehearseAurelia07TheDraw(
  opts: {
    readonly copperBirdOutcome?: 'balanced_five_observers' | 'june_hand_draw';
    readonly visit2LimoDriven?: boolean;
    readonly survivingTraysAtVote?: 1 | 2 | 3;
    readonly difficulty?: CampaignDifficultyId;
  } = {}
): Aurelia07TheDrawResult {
  const copperBirdOutcome = opts.copperBirdOutcome ?? 'balanced_five_observers';
  const visit2LimoDriven = opts.visit2LimoDriven ?? true;
  const survivingTraysAtVote = opts.survivingTraysAtVote ?? 1;

  // Live #343 Broadcast 3 resolution proving delayed signal before Stage 3 and restoration at Stage 3.
  const broadcast3BeforeStage3 = resolveBroadcastScript('broadcast-3-public-hearing', 'aurelia', {
    aureliaSpireStage: 2,
    aureliaVisit2LimoDriven: visit2LimoDriven,
  });
  const broadcast3AtStage3 = resolveBroadcastScript('broadcast-3-public-hearing', 'aurelia', {
    aureliaSpireStage: 3,
    aureliaVisit2LimoDriven: visit2LimoDriven,
  });

  const run = rehearseAuthoredMission(AURELIA_07_MISSION, {
    routeId: `au07-${copperBirdOutcome}-trays${survivingTraysAtVote}`,
    routeKind: copperBirdOutcome === 'june_hand_draw' ? 'branch' : 'standard',
    difficulty: opts.difficulty ?? 'standard',
    historyFlags: {
      'aurelia.m6_june_remembers_40_stops': true,
      ...(visit2LimoDriven
        ? { 'aurelia.limo_driver': 'june-drives-personally', 'aurelia.sweeper_knows_name': true }
        : {}),
    },
    emittedCarryoverFlags: {
      'aurelia.m7_ballot_drum': copperBirdOutcome,
      'aurelia.m7_surviving_trays': survivingTraysAtVote,
      'aurelia.m7_broadcast3_cleared': true,
      'aurelia.m7_parade_cars_reversed': true,
    },
  });

  const delayedBefore = broadcast3BeforeStage3.beats.some((b) => b.id === 'b3-02-aurelia-signal-break');
  const restoredAtThree = broadcast3AtStage3.beats.some((b) => b.id === 'b3-02-aurelia-spire-restored');

  return {
    run,
    spireStagesCompleted: 3,
    wonderVictoryCountdownDisabled: true,
    broadcast3BeforeStage3,
    broadcast3AtStage3,
    broadcast3ClearedByStage3: delayedBefore && restoredAtThree,
    sweeperKnowsDirectorName: visit2LimoDriven,
    copperBirdOutcome,
    orrisDrawsLosingBlankInBothTellings: true,
    survivingTraysAtVote,
    blackoutMidWordSurvived: true,
    paradeCarsReversedOnOrrisLoss: true,
  };
}

export interface Aurelia08GoingConcernResult {
  readonly run: AuthoredMissionRunResult;
  readonly captureOrder: 'fleet_then_record' | 'record_then_fleet';
  readonly groundedFleetFallbackUsed: boolean;
  readonly airliftSeatsPerBarge: number;
  readonly airliftTurnaroundSec: number;
  readonly pairedApronSpacingTiles: number;
  readonly cancelledOnLastPull: true;
  readonly orrisReceiversOnStandby: true;
  readonly portraitOutcome: 'developed_maintenance_lift' | 'ruined_halves_student_door';
  readonly juneUnspent: true;
  readonly coldStoreDrainPhotoAttached: boolean;
  readonly bothSignaturesBroadcast: true;
  readonly coverUpStatementsReturnedBlank: true;
  readonly directorVoiceTransition: {
    readonly beforeCueId: 'voice:director:au08-pre-change-gale';
    readonly midBreathShiftCueId: 'voice:director:au08-midbreath-shift';
    readonly afterCueId: 'voice:director:au08-post-change-native';
    readonly shiftOccursMidBreath: true;
  };
}

export function rehearseAurelia08GoingConcern(
  opts: {
    readonly captureOrder?: 'fleet_then_record' | 'record_then_fleet';
    readonly groundedFleet?: boolean;
    readonly portraitOutcome?: 'developed_maintenance_lift' | 'ruined_halves_student_door';
    readonly coldStoreDrainPhotoFromM4?: boolean;
    readonly difficulty?: CampaignDifficultyId;
  } = {}
): Aurelia08GoingConcernResult {
  const captureOrder = opts.captureOrder ?? 'fleet_then_record';
  const groundedFleet = opts.groundedFleet ?? false;
  const portraitOutcome = opts.portraitOutcome ?? 'developed_maintenance_lift';
  const coldStoreDrainPhoto = opts.coldStoreDrainPhotoFromM4 ?? true;

  const run = rehearseAuthoredMission(AURELIA_08_MISSION, {
    routeId: `au08-${captureOrder}-${groundedFleet ? 'grounded' : 'airlift'}-${portraitOutcome}`,
    routeKind: captureOrder === 'record_then_fleet' || groundedFleet ? 'branch' : 'standard',
    difficulty: opts.difficulty ?? 'standard',
    historyFlags: {
      'aurelia.m1_photo_0517_captured': true,
      'aurelia.m4_cold_store_drain_photo': coldStoreDrainPhoto,
      'aurelia.m7_receivership_filed': true,
    },
    emittedCarryoverFlags: {
      'aurelia.m8_capture_order': captureOrder,
      'aurelia.m8_grounded_stair_fallback_used': groundedFleet,
      'aurelia.m8_portrait_outcome': portraitOutcome,
      'aurelia.m8_both_signatures_broadcast': true,
      'aurelia.m8_director_voice_state': 'native_unfiltered',
    },
  });

  return {
    run,
    captureOrder,
    groundedFleetFallbackUsed: groundedFleet,
    airliftSeatsPerBarge: DROPSHIP_CAPACITY,
    airliftTurnaroundSec: DROPSHIP_COOLDOWN,
    pairedApronSpacingTiles: 20,
    cancelledOnLastPull: true,
    orrisReceiversOnStandby: true,
    portraitOutcome,
    juneUnspent: true,
    coldStoreDrainPhotoAttached: coldStoreDrainPhoto,
    bothSignaturesBroadcast: true,
    coverUpStatementsReturnedBlank: true,
    directorVoiceTransition: {
      beforeCueId: 'voice:director:au08-pre-change-gale',
      midBreathShiftCueId: 'voice:director:au08-midbreath-shift',
      afterCueId: 'voice:director:au08-post-change-native',
      shiftOccursMidBreath: true,
    },
  };
}

export interface Aurelia09ElevenSecondsResult {
  readonly run: AuthoredMissionRunResult;
  readonly relayLegFromRustbornTime: string;
  readonly relayLegToIronbloomTime: string;
  readonly relayCustodyAfterReceive: string;
  readonly relayCustodyAfterHandoff: string;
  readonly coreCountInvariant: number;
  readonly relayInvariants: CoreRelayInvariantReport;
  readonly relayStateHash: string;
  readonly dropshipBypassRejected: boolean;
  readonly missedFirstSurgeRecoveredOverWater: boolean;
  readonly waterRecoveryKind: string | null;
  readonly reserveSkimmerRecoveredCore: boolean;
  readonly overlapPanesCount: 11;
  readonly projectorSeparationTiles: 10;
  readonly cooldownBetweenSurgesSec: 25;
  readonly playableWithoutClockDisplay: true;
  readonly hotelResponse: 'quiet_passage' | 'raised_blinds_calmed_with_menu';
  readonly lecternPlaqueRecovered: boolean;
  readonly birdWord: 'where';
  readonly silentBirdWingVisible: true;
  readonly gateGoldReflectionPaired: true;
  readonly campaignSocketBonuses: CampaignSocketBonusesState;
}

function buildPublicPierWaterProbe(): CoreRelayTerrainProbe {
  const isWater = (tx: number, tz: number): boolean => tx >= 64 && tx <= 74 && tz >= 6 && tz <= 16;
  return {
    tileSize: 2,
    mapWidthTiles: 150,
    mapHeightTiles: 115,
    isGroundStandable: (tx, tz) => tx >= 0 && tz >= 0 && tx < 150 && tz < 115 && !isWater(tx, tz),
    isWaterTile: isWater,
    getTileHazard: (tx, tz) =>
      isWater(tx, tz)
        ? {
            kind: 'water',
            featureId: 'au09-deep-water-bay',
            featureState: 'flooded',
            approachTiles: [{ tx: 63, tz: 10 }],
          }
        : null,
  };
}

export function rehearseAurelia09ElevenSeconds(
  opts: {
    readonly hotelResponse?: 'quiet_passage' | 'raised_blinds_calmed_with_menu';
    readonly simulateMissedSurgeAndWaterDrop?: boolean;
    readonly recoverLecternPlaque?: boolean;
    readonly difficulty?: CampaignDifficultyId;
  } = {}
): Aurelia09ElevenSecondsResult {
  const hotelResponse = opts.hotelResponse ?? 'quiet_passage';
  const simulateDrop = opts.simulateMissedSurgeAndWaterDrop ?? true;
  const recoverPlaque = opts.recoverLecternPlaque ?? true;

  // Live #349 CoreRelaySystem exercising Leg 3 -> Leg 4 (04:46 Rustborn Technical -> Aurelia Valkyrie Skimmer)
  // and Leg 4 -> Leg 5 (04:55 Aurelia Valkyrie Skimmer -> Ironbloom K-9 Striker).
  const relay = new CoreRelaySystem({
    scenarioId: `aurelia-09-eleven-seconds-${hotelResponse}`,
    playerCommandId: 'aurelia',
    playerTeam: 0,
    alliedTeams: [1, 2],
    factionTeams: { rustborn: 1, aurelia: 0, ironbloom: 2 },
    initialLegOrder: 3,
    initialCoreX: 120,
    initialCoreZ: 20,
    initialCoreCoord: 'E4',
    initialCarrierUnitId: 301,
    plates: createDefaultRelayPlates(),
    enemyExits: createDefaultEnemyExits(),
    terrainProbe: buildPublicPierWaterProbe(),
    units: [
      {
        id: 301,
        callsign: 'Rustborn Dune-Ripper Technical',
        type: 'scout',
        displayName: 'Dune-Ripper Technical',
        team: 1,
        factionId: 'rustborn',
        movementClass: 'wheeled',
        x: 120,
        z: 20,
        coord: 'E4',
        hp: 150,
        baseSpeed: 8,
      },
      {
        id: 401,
        callsign: 'Valkyrie Skimmer #1',
        type: 'skimmer',
        displayName: 'Valkyrie Skimmer',
        team: 0,
        factionId: 'aurelia',
        movementClass: 'hover',
        x: 120,
        z: 20,
        coord: 'E4',
        hp: 175,
        baseSpeed: 7,
      },
      {
        id: 402,
        callsign: 'Valkyrie Skimmer #2 (Fishing Stage Reserve)',
        type: 'skimmer',
        displayName: 'Valkyrie Skimmer',
        team: 0,
        factionId: 'aurelia',
        movementClass: 'hover',
        x: 126,
        z: 20,
        coord: 'D4',
        hp: 175,
        baseSpeed: 7,
      },
      {
        id: 403,
        callsign: 'Halo Barge #1 (Disallowed Airlift Bypass)',
        type: 'dropship',
        displayName: 'Halo Barge',
        team: 0,
        factionId: 'aurelia',
        movementClass: 'air',
        x: 126,
        z: 20,
        coord: 'D4',
        hp: 260,
        baseSpeed: 9,
        flying: true,
        isTransport: true,
      },
      {
        id: 501,
        callsign: 'Ironbloom K-9 Striker',
        type: 'droid',
        displayName: 'K-9 Striker',
        team: 2,
        factionId: 'ironbloom',
        movementClass: 'infantry',
        x: 160,
        z: 20,
        coord: 'A3',
        hp: 140,
        baseSpeed: 6,
      },
    ],
  });

  // 1. 04:46 — Receive Bell off Rustborn's Technical onto Valkyrie Skimmer #1
  const receiveRes = relay.executeRelayHandoff({
    plateId: 'plate-rustborn-to-aurelia',
    outgoingCarrierUnitId: 301,
    incomingReceiverUnitId: 401,
  });
  const custodyAfterReceive = relay.getCoreState().custodyCommandId;

  // 2. Miss first eleven-second surge & drop Bell over Deep water -> recover safely on shore -> reserve Skimmer #2 lifts it
  let waterRecoveryKind: string | null = null;
  let dropshipBypassRejected = false;
  let reserveSkimmerRecoveredCore = false;
  let activeSkimmerId = 401;

  if (simulateDrop && receiveRes.ok) {
    relay.moveUnit(401, 138, 20, 'C3');
    const dropRes = relay.dropCore('missed_first_eleven_second_surge_over_water');
    waterRecoveryKind = dropRes.environmentalRecovery?.recoveryKind ?? null;
    const droppedPos = relay.getCoreState();

    // Confirm Halo Barge dropship cannot bypass ground/water crossing
    relay.moveUnit(403, droppedPos.x, droppedPos.z, droppedPos.coord);
    const bargeAttempt = relay.pickUpCore(403);
    dropshipBypassRejected = !bargeAttempt.ok && bargeAttempt.code === 'TRANSPORT_BYPASS_FORBIDDEN';

    // Reserve Valkyrie Skimmer moored at Fishing stage recovers the floating Core after 25s cool
    relay.moveUnit(402, droppedPos.x, droppedPos.z, droppedPos.coord);
    const pickupRes = relay.pickUpCore(402);
    reserveSkimmerRecoveredCore = pickupRes.ok;
    if (pickupRes.ok) activeSkimmerId = 402;
  }

  // 3. Cross on next 11-second overlap & hand off at 04:55 to Ironbloom K-9 Striker at A3 Striker plate
  relay.moveUnit(activeSkimmerId, 160, 20, 'A3');
  relay.executeRelayHandoff({
    plateId: 'plate-aurelia-to-ironbloom',
    outgoingCarrierUnitId: activeSkimmerId,
    incomingReceiverUnitId: 501,
  });
  relay.step();

  const run = rehearseAuthoredMission(AURELIA_09_MISSION, {
    routeId: `au09-${hotelResponse}-${simulateDrop ? 'missed-surge' : 'clean'}${recoverPlaque ? '' : '-no-plaque'}`,
    routeKind: hotelResponse === 'raised_blinds_calmed_with_menu' ? 'branch' : 'standard',
    difficulty: opts.difficulty ?? 'standard',
    includeSideJob: recoverPlaque,
    emittedCarryoverFlags: {
      'aurelia.m9_hotel_response': hotelResponse,
      'aurelia.m9_missed_surge_recovered': simulateDrop,
      'aurelia.m9_lectern_plaque_recovered': recoverPlaque,
      'aurelia.lectern_plaque_recovered': recoverPlaque,
      'local-au-lectern-plaque': recoverPlaque ? 'recover-plaque-bird-says-where' : 'skip-plaque-distant-whistle',
      'aurelia.m9_bird_word': 'where',
      'aurelia.m9_bell_handed_to_ironbloom_0455': true,
    },
  });

  return {
    run,
    relayLegFromRustbornTime: getRelayLegSpec(4).localTime,
    relayLegToIronbloomTime: getRelayLegSpec(5).localTime,
    relayCustodyAfterReceive: custodyAfterReceive,
    relayCustodyAfterHandoff: relay.getCoreState().custodyCommandId,
    coreCountInvariant: relay.getCoreCount(),
    relayInvariants: relay.auditInvariants(),
    relayStateHash: relay.computeStateHash(),
    dropshipBypassRejected,
    missedFirstSurgeRecoveredOverWater: simulateDrop && waterRecoveryKind === 'water_bank_shore',
    waterRecoveryKind,
    reserveSkimmerRecoveredCore,
    overlapPanesCount: 11,
    projectorSeparationTiles: 10,
    cooldownBetweenSurgesSec: 25,
    playableWithoutClockDisplay: true,
    hotelResponse,
    lecternPlaqueRecovered: recoverPlaque,
    birdWord: 'where',
    silentBirdWingVisible: true,
    gateGoldReflectionPaired: true,
    campaignSocketBonuses: getDisabledCampaignSocketBonuses(0),
  };
}
