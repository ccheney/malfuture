/**
 * Rustborn Nomads authored missions 06 through 09 (#397–#400):
 *   06 · A house call (Terrace Mesa, 160x150 · shared with aurelia-06)
 *   07 · No fixed address (Fivefold Estuary, 160x160 · Pentad blockade & minted street name)
 *   08 · School's out (The uphill lane, 175x145 · #341 9-tractor convoy + #327 TRACTOR_COUNT_RULES)
 *   09 · On the front seat (The mine road, 165x120 · #349 CoreRelaySystem 04:31 Chitin -> 04:46 Aurelia)
 *
 * Pure deterministic domain module: zero DOM, storage, fs, net, engine/render, ui,
 * factionLore, or i18n imports.
 */

import { runSchoolConvoyLastTractorRehearsal, type SchoolConvoyRehearsalReport } from '../../convoys/index.js';
import {
  CORE_RELAY_CARRIER_SPEED_MULT,
  CoreRelaySystem,
  ORIGINAL_CORE_ID,
  createDefaultDockingLine,
  createDefaultEnemyExits,
  createDefaultRelayPlates,
  getCanonicalRelaySchedule,
  getDisabledCampaignSocketBonuses,
  type CampaignSocketBonusesState,
  type CoreRelayHandoffRecord,
  type CoreRelayInvariantReport,
  type CoreRelayTerrainProbe,
} from '../../coreRelay/index.js';
import { createCampaignEventBus } from '../../events.js';
import { TRACTOR_COUNT_RULES } from '../../narrative/continuity.js';
import type { AuthoredCampaignMission } from '../missionKit.js';
import { rbBranch, rbCrossing, rbDisc, rbEnc, rbMission, rbOuter, rbRoad, rbSilent, rbUnit } from './m01to05.js';

// ============================================================================
// Mission 06 (#397) — A house call · Terrace Mesa (160x150, shared w/ aurelia-06)
// ============================================================================

export const RUSTBORN_MISSION_06: AuthoredCampaignMission = rbMission({
  missionId: 'rustborn-06',
  issueNumber: 397,
  sourceSheet: 'docs/campaign/operations/rustborn/06.md',
  seed: 39706,
  mapOverrides: {
    theme: 'terrace_mesa',
    outerWorld: rbOuter(
      ['slopes', 'offstage_road', 'slopes', 'slopes'],
      [
        { id: 'rb06-caravan-east', name: 'East Caravan Road', edge: 'east', anchorCoord: 'E3', widthTiles: 4 },
        { id: 'rb06-school-exit', name: 'Valley School Exit', edge: 'west', anchorCoord: 'A5', widthTiles: 4 },
      ]
    ),
    spawnCoord: 'E3',
    rivalSpawnCoords: ['E1', 'E2'],
    starterVitrixCoord: 'E4',
    starterScrapCoord: 'E5',
    sightLimitRadiusTiles: 8,
    cellSurfaces: {
      A1: 'dirt',
      B1: 'street',
      C1: 'courtyard',
      D1: 'dirt',
      E1: 'street',
      A2: 'street',
      B2: 'street',
      C2: 'street',
      D2: 'street',
      E2: 'courtyard',
      A3: 'courtyard',
      B3: 'dirt',
      C3: 'courtyard',
      D3: 'street',
      E3: 'courtyard',
      A4: 'dirt',
      B4: 'street',
      C4: 'dirt',
      D4: 'street',
      E4: 'dirt',
      A5: 'street',
      B5: 'street',
      C5: 'courtyard',
      D5: 'street',
      E5: 'dirt',
    },
    cellElevations: {
      A1: 0.56,
      B1: 0.54,
      C1: 0.54,
      D1: 0.54,
      E1: 0.54,
      A2: 0.44,
      B2: 0.44,
      C2: 0.44,
      D2: 0.44,
      E2: 0.44,
      A3: 0.34,
      B3: 0.36,
      C3: 0.34,
      D3: 0.34,
      E3: 0.34,
    },
    roads: [
      rbRoad(
        'rb06-mesa-staircase',
        'East Citadel to Sun and High Squares',
        ['E3', 'D3', 'C3', 'C2', 'C1'],
        ['E3', 'C3', 'C1']
      ),
      rbRoad(
        'rb06-west-square-loop',
        'West Square and Folded Rail',
        ['C3', 'B3', 'A3', 'A2', 'B2', 'C2'],
        ['A3', 'B2']
      ),
      rbRoad(
        'rb06-valley-school-loop',
        'Valley School Scale Wading Loop',
        ['E3', 'D4', 'D5', 'C5', 'B5', 'A5', 'A4', 'B4', 'C3'],
        ['B5', 'C5']
      ),
      rbRoad('rb06-chin-road', 'Chin Road Bidder Switchback', ['E1', 'D1', 'C1', 'B1', 'A1'], ['C1']),
    ],
    crossings: [
      rbCrossing('rb06-sun-disconnect-spur', 'Sun Square Disconnect Ramp', 'ramp', 'C3', 'B4', 4),
      rbCrossing('rb06-valley-chalk-ramp', 'Lower Bend Chalk Road Ramp', 'ramp', 'D4', 'D5', 4),
    ],
  },
  startingDetachment: Object.freeze([
    rbUnit(1, 'siege', 'Crated Thunderhead Howitzer Pair', 'tracked', 'D2', { hp: 310, visionRadiusTiles: 9 }),
    rbUnit(2, 'towrig', 'Mesa Lift Tow-Rig', 'tracked', 'E3', { hp: 260 }),
    rbUnit(3, 'tank', 'Brawler Diesel-Tank', 'tracked', 'E3', { hp: 340 }),
    rbUnit(4, 'scout', 'Griddle-Rim Technical', 'wheeled', 'C5', { hp: 120 }),
    rbUnit(5, 'droid', 'Disconnect Switch Gunner', 'infantry', 'C3', { hp: 105 }),
  ]),
  discoveries: Object.freeze([
    rbDisc(
      'rb06-sun-square-disconnect',
      'C3',
      'Sun square disconnect and clean pencil trace',
      'Opening the Sun square disconnect removes the center bump while the school crosses B5 Valley scale cleanly.',
      'White painted square feet frame Sunday’s straight graphite trace once the Gunner pulls the disconnect.',
      'Visual: Sun square disconnect open — straight pencil strip pinned to the map.'
    ),
    rbDisc(
      'rb06-june-kitchen-door',
      'C5',
      'June interrupts lunch at the kitchen screen door',
      'Aurelia’s fleet officer arrives mid-lunch and realizes forty clean squares can take turns on one road to orbit.',
      'Gold face framed in Sunday’s kitchen screen door watching the school pass B5 scale.',
      'Caption: June steps to the screen door mid-lunch — both survey paths converge on the clean square.'
    ),
    rbDisc(
      'rb06-griddle-pancake-gasket',
      'C5',
      'Six holes in a surveyor’s pancake',
      'Rotating the highway-sized griddle aligns six cooling holes over brass pegs to cut a paper steam-tap gasket.',
      'Narrow Technical spins the giant griddle rim until six holes drop neatly onto six brass pegs.',
      'Visual: paper gasket slipped beneath the pancake for the leaking D1 Whistling vent.'
    ),
    rbDisc(
      'rb06-whistling-vent-retest',
      'D1',
      'Thermal vent dirty trace and clean retest',
      'Sand plume causes a dirty chop (never a lost pencil); gasket or Borehole Steam Rig clears High square C1 for retest.',
      'Thermal sand cone clears after capping D1 vent, allowing Sunday a second straight graphite strip.',
      'SFX: high-pressure steam vent capped so High square retest runs straight.'
    ),
    rbDisc(
      'rb06-west-square-waiter',
      'A3',
      'Fifty-year passenger on the West square edge',
      'Old woman waiting for her weather-office pilot husband rides on the Tow-Rig hood to Folded rail B2.',
      'Parked sedan clears West square rim while woman waves from the Tow-Rig hood toward B2.',
      'Visual: West square cleared cleanly without harming the parked witness car.'
    ),
  ]),
  encounters: Object.freeze([
    rbEnc(
      'rb06-chin-road-bidders',
      'B1',
      'E1',
      'authored_public_event',
      'surrender',
      'Three bidder vehicles descend Chin road whenever a tested strip enters auction; Thunderheads cover opposite turns.',
      'Visual: bidder convoy enters Chin road switchback under Thunderhead overwatch.'
    ),
    rbEnc(
      'rb06-survey-office-stamp',
      'E2',
      'E2',
      'patrol_schedule',
      'reroute_alternate_road',
      'Survey office sends two tanks and a mobile garage to stamp the active square; holding the original chart wins.',
      'Visual: rival survey clerk convoy converges on the remaining untested foundation.'
    ),
  ]),
  branches: Object.freeze([
    rbBranch(
      'high-then-west-gasket-vent-retest',
      'Sun -> High (dirty vent + gasket retest) -> West',
      'Verify Sun, meet June at lunch, suffer dirty vent chop at High, fit pancake gasket on D1 for clean retest, then finish West.',
      {
        'rustborn.m6_square_order': 'sun_high_west',
        'rustborn.m6_dirty_reading_retested': true,
        'rustborn.m6_pancake_outcome': 'gasket_sealed_vent',
        'rustborn.m6_june_met_at_lunch': true,
        'shared.terrace_mesa_clean_square_agreed': true,
      },
      {
        optionalSideJobCompleted: true,
        orderIds: [
          'rb06-sun-square-disconnect',
          'rb06-june-kitchen-door',
          'rb06-griddle-pancake-gasket',
          'rb06-whistling-vent-retest',
          'rb06-west-square-waiter',
        ],
      }
    ),
    rbBranch(
      'west-then-high-keep-pancake',
      'Sun -> West -> High (Borehole retest) + keep pancake',
      'Complete West square before High, cap Whistling vent with Borehole Steam Rig after dirty reading, and keep pancake for Sunday.',
      {
        'rustborn.m6_square_order': 'sun_west_high',
        'rustborn.m6_dirty_reading_retested': true,
        'rustborn.m6_pancake_outcome': 'kept_surveyor_secret',
        'rustborn.m6_june_met_at_lunch': true,
        'shared.terrace_mesa_clean_square_agreed': true,
      },
      {
        optionalSideJobCompleted: true,
        orderIds: [
          'rb06-sun-square-disconnect',
          'rb06-june-kitchen-door',
          'rb06-west-square-waiter',
          'rb06-griddle-pancake-gasket',
          'rb06-whistling-vent-retest',
        ],
      }
    ),
  ]),
  lossConditionLabel:
    'Kitchen floor chart destroyed, entire school scale convoy lost, or last escort lost with no replacement',
  checkpointLabel: 'sun-strip-saved',
  silentCues: Object.freeze([
    rbSilent(
      'rb06-howitzer-anchor',
      'sfx:siege_anchor',
      'Thunderhead Howitzer earth spades lock into the switchback ledge with dual shock rings.',
      'SFX: Thunderhead Howitzers anchoring onto the mesa switchback.'
    ),
    rbSilent(
      'rb06-vent-plume-and-cap',
      'sfx:geotap_vent',
      'Sand plume erupts across High square corner until gasket or Borehole Steam Rig seals D1.',
      'SFX: whistling thermal vent roaring and dropping silent once capped.'
    ),
    rbSilent(
      'rb06-pencil-trace-line',
      'comm:sfx:rustborn-printer-concrete',
      'Graphite trace ribbon runs straight under Sunday matching June’s orbital survey camera.',
      'SFX: steady pencil pressure line tracing a clean foundation under full load.'
    ),
  ]),
  carryover: Object.freeze({
    acceptedHistoryFlags: Object.freeze(['rustborn.m5_oasis_skunkworks_online', 'rustborn.m5_missing_garden_revealed']),
    emittedFlags: Object.freeze({
      'rustborn.m6_three_squares_verified': true,
      'rustborn.m6_june_met_at_lunch': true,
      'rustborn.m6_floor_chart_preserved': true,
    }),
    sharedBattleLink: 'aurelia-06',
  }),
  localProduction: Object.freeze({
    sharedBattleKey: 'terrace_mesa',
    propsAndArt: Object.freeze([
      'campaign_paint_loading_bay',
      'campaign_plate_armed',
      'comm-sunday-mobile-convoy-structures',
      'comm-faction-audio-foley-pack',
    ]),
    audioCueIds: Object.freeze([
      'music:copper-horizon',
      'sfx:siege_anchor',
      'sfx:geotap_vent',
      'comm:sfx:rustborn-printer-concrete',
      'comm:voice:rustborn-cast',
    ]),
    commandHeightNotes:
      'Three painted lift squares (Sun C3, High C1, West A3) step across terraced mesa benches above the valley school wading loop at B5-C5.',
  }),
});

// ============================================================================
// Mission 07 (#398) — No fixed address · Fivefold Estuary (160x160)
// ============================================================================

export const RUSTBORN_MISSION_07: AuthoredCampaignMission = rbMission({
  missionId: 'rustborn-07',
  issueNumber: 398,
  sourceSheet: 'docs/campaign/operations/rustborn/07.md',
  seed: 39807,
  mapOverrides: {
    theme: 'fivefold_estuary',
    outerWorld: rbOuter(
      ['water', 'water', 'offstage_road', 'water'],
      [
        {
          id: 'rb07-citadel-causeway',
          name: 'Southwest Highway Entry',
          edge: 'south',
          anchorCoord: 'A5',
          widthTiles: 4,
        },
        {
          id: 'rb07-toll-fleet-channel',
          name: 'East Estuary Toll Channel',
          edge: 'east',
          anchorCoord: 'E4',
          widthTiles: 4,
        },
      ]
    ),
    spawnCoord: 'A5',
    rivalSpawnCoords: ['E4', 'E5'],
    starterVitrixCoord: 'C4',
    starterScrapCoord: 'E5',
    sightLimitRadiusTiles: 9,
    cellSurfaces: {
      A1: 'courtyard',
      B1: 'shallow_water',
      C1: 'street',
      D1: 'courtyard',
      E1: 'dirt',
      A2: 'street',
      B2: 'street',
      C2: 'street',
      D2: 'street',
      E2: 'street',
      A3: 'dirt',
      B3: 'street',
      C3: 'courtyard',
      D3: 'courtyard',
      E3: 'dirt',
      A4: 'dirt',
      B4: 'street',
      C4: 'dirt',
      D4: 'street',
      E4: 'street',
      A5: 'courtyard',
      B5: 'street',
      C5: 'shallow_water',
      D5: 'street',
      E5: 'courtyard',
    },
    cellElevations: {
      B1: 0.04,
      C5: 0.04,
      C1: 0.34,
      C2: 0.34,
    },
    roads: [
      rbRoad(
        'rb07-tin-mud-causeway',
        'Tin Plate and Mud Bridge Causeway',
        ['A5', 'B5', 'B4', 'C4', 'C3'],
        ['A5', 'B5', 'C3']
      ),
      rbRoad(
        'rb07-net-rope-causeway',
        'Net Plate and Rope Bridge Causeway',
        ['C3', 'B3', 'B2', 'A2', 'A1'],
        ['A2', 'C3']
      ),
      rbRoad('rb07-bell-high-causeway', 'Bell Plate and High Bridge Causeway', ['C3', 'C2', 'C1', 'D1'], ['C1', 'C3']),
      rbRoad(
        'rb07-coal-rail-causeway',
        'Coal Plate and Rail Bridge Causeway',
        ['C3', 'D3', 'D2', 'E2', 'E1'],
        ['E2', 'C3']
      ),
      rbRoad(
        'rb07-salt-glass-causeway',
        'Salt Plate and Glass Bridge Causeway',
        ['C3', 'D4', 'D5', 'E5', 'E4'],
        ['D5', 'C3']
      ),
    ],
    crossings: [
      rbCrossing('rb07-mud-bridge', 'Mud Bridge Causeway', 'bridge', 'B4', 'C3', 4),
      rbCrossing('rb07-rope-bridge', 'Sagging Rope Bridge', 'bridge', 'B2', 'A2', 4),
      rbCrossing('rb07-high-bridge', 'Automated Toll High Bridge', 'bridge', 'C2', 'C1', 4),
      rbCrossing('rb07-rail-bridge', 'Coal Rail Bridge', 'bridge', 'D2', 'E2', 4),
      rbCrossing('rb07-glass-bridge', 'Holo-Span Glass Bridge', 'bridge', 'D4', 'D5', 4),
    ],
  },
  startingDetachment: Object.freeze([
    rbUnit(1, 'mcv', 'Spare Nomad Land-Train (Middle Island Yard)', 'tracked', 'A5', {
      hp: 650,
      visionRadiusTiles: 9,
    }),
    rbUnit(2, 'scout', 'Tin Plate Technical', 'wheeled', 'B5', { hp: 120 }),
    rbUnit(3, 'scout', 'Net Plate Technical', 'wheeled', 'A5', { hp: 120 }),
    rbUnit(4, 'towrig', 'Bell & Coal Sweep Heavy Tow-Rig', 'tracked', 'A5', { hp: 260 }),
    rbUnit(5, 'engineer', 'Holiday-Pass Wrench-Rat', 'infantry', 'A5', { hp: 90 }),
    rbUnit(6, 'dropship', 'Skybus Estuary Ferry', 'air', 'A5', { hp: 240 }),
  ]),
  discoveries: Object.freeze([
    rbDisc(
      'rb07-tin-plate-emboss',
      'B5',
      'Tin plate residence stamp lesson',
      'Parking all wheels on Tin plate embosses the first column; Scrap-Dish Ping spots guards but never certifies residence.',
      'First brass receipt lamp illuminates on the Registry ledger as embossed fish treads take weight.',
      'Visual: Tin plate certified by physical tires — 4 estuary lamps remaining.'
    ),
    rbDisc(
      'rb07-boat-lift-condenser',
      'B3',
      'Tidal condenser pallet and Registry island Yard',
      'Floating condenser parts under Boat lift restore the clerk’s printer beside the second Yard at C3.',
      'Land-Train unfolds at C3 Registry beside the humming brass-column street-address printer.',
      'Visual: second Yard operational on Registry island; printing press humming.'
    ),
    rbDisc(
      'rb07-four-bridges-quirks',
      'C1',
      'Net, Bell, Coal, and Salt causeway fixes',
      'Single-file/Skybus Net bridge, Bell holiday pass, Coal swept mat, and repaired Salt holo-span bring all five plates live.',
      'Five distinct estuary spans light green simultaneously across the palm-print island.',
      'Visual: all five causeway plates occupied; 45-second cumulative street stamp begins.'
    ),
    rbDisc(
      'rb07-storefront-type-drawer',
      'D3',
      'Salvaged storefront metal type',
      'Assembling O’s from Lost depot, N’s from Fish camp, and END from Lighthouse lets the clerk print NO END or END INN.',
      'Brass composing stone locks salvaged storefront letters onto the traveling office door plate.',
      'Visual: storefront letters set on composing stone — custom street name minted.'
    ),
    rbDisc(
      'rb07-coil-lamp-brick',
      'C3',
      'One-coin certificate and bricked white lamp switch',
      'Coil pays one coin (from your tongue or a fishing boy), bricks the white lamp switch down, and ridge lights answer.',
      'Heavy brick wedges the cab white lamp switch; distant ridge lamps flash back across the water.',
      'Caption: Coil buys the street certificate for one coin and takes the whole office down the road.'
    ),
  ]),
  encounters: Object.freeze([
    rbEnc(
      'rb07-pentad-toll-fleet-blockade',
      'E4',
      'E4',
      'authored_public_event',
      'surrender',
      'Pentad road blockade launches armored truck on plate 3, Skimmer pair on plate 4, and tow dislodger in Hard.',
      'Visual: Toll fleet raiders converge from E4; replace any dislodged custodian within 5s line rollback.'
    ),
    rbEnc(
      'rb07-five-stationary-rigs-hook-rule',
      'D5',
      'E5',
      'witnessed_evidence',
      'quiet_stretch',
      'Stationary Tow-Rig grappling a passing hostile never counts the hostile as a valid plate occupant.',
      'Visual: hooked hostile rejected by plate sensor; only friendly wheeled/tracked custodians stamp ink.'
    ),
  ]),
  branches: Object.freeze([
    rbBranch(
      'mint-no-end-replace-dislodged',
      'Mint custom street NO END + replace dislodged custodian',
      'Unfold second Yard on C3, recover storefront letters for NO END, replace a dislodged Salt-plate truck, and finish 45s print.',
      {
        'rustborn.street_name': 'NO END',
        'rustborn-07.street_name': 'NO END',
        'rb-07-custom-street': 'NO END',
        'rustborn.m7_dislodged_custodian_replaced': true,
        'rustborn.m7_second_yard_on_island': true,
        'rustborn.m7_pentad_blockade_broken': true,
      },
      { optionalSideJobCompleted: true }
    ),
    rbBranch(
      'mint-end-inn-dual-ns',
      'Mint custom street END INN from both Fish camp N tiles',
      'Bring both N letters from Fish camp with Lighthouse END and door IN brass plate to register END INN.',
      {
        'rustborn.street_name': 'END INN',
        'rustborn-07.street_name': 'END INN',
        'rb-07-custom-street': 'END INN',
        'rustborn.m7_second_yard_on_island': true,
        'rustborn.m7_pentad_blockade_broken': true,
      },
      { optionalSideJobCompleted: true }
    ),
    rbBranch(
      'accept-default-route-04',
      'Accept default company street name Route 04',
      'Skip storefront lettering; hold all five plates with island Yard until clerk issues Route 04 for future mail and Kite earth.',
      {
        'rustborn.street_name': 'Route 04',
        'rustborn-07.street_name': 'Route 04',
        'rustborn.m7_second_yard_on_island': true,
      },
      { optionalSideJobCompleted: false }
    ),
  ]),
  lossConditionLabel: 'Both Yards lost without a mobile survivor or last estuary bridge permanently cut',
  checkpointLabel: 'island-landfall',
  silentCues: Object.freeze([
    rbSilent(
      'rb07-toll-plate-lamps',
      'stinger:discover-toll-checkpoint',
      'Five vertical brass receipt columns light one by one as wheels settle onto Tin, Net, Bell, Coal, and Salt plates.',
      'Stinger: estuary toll plate certified on the Registry desk.'
    ),
    rbSilent(
      'rb07-fifth-wheel-bell',
      'comm:sfx:rustborn-tin-pavement-bell',
      'Fifth lamp blinks solid amber with a subtle bell ripple as the 45-second ink pass completes.',
      'SFX: satisfied little bell tone as the fifth scale wheel locks down.'
    ),
    rbSilent(
      'rb07-salt-holo-span',
      'sfx:bridge_holo',
      'Flickering cyan holo-span stabilizes across the broken Salt causeway pier.',
      'SFX: holo-bridge emitters locking solid across Salt causeway.'
    ),
    rbSilent(
      'rb07-sunday-hearing-address',
      'voice:sunday:b3-ticket-601',
      'Registry broadcast transcript confirms Sunday’s eighty-three-year residency at thirty on the flat.',
      'Mayor Sunday: "Eighty-three years. My present address does about thirty on the flat."'
    ),
  ]),
  carryover: Object.freeze({
    acceptedHistoryFlags: Object.freeze([
      'rustborn.m4_one_coin_carried',
      'rustborn.m4_spent_coin_at_fish_booth',
      'rustborn.m6_three_squares_verified',
    ]),
    emittedFlags: Object.freeze({
      'rustborn.street_name': 'NO END',
      'rustborn-07.street_name': 'NO END',
      'rustborn.m7_street_registered': true,
      'rustborn.m7_second_yard_on_island': true,
      'rustborn.m7_white_lamp_bricked': true,
    }),
  }),
  localProduction: Object.freeze({
    sharedBattleKey: 'pentad_road_blockade',
    propsAndArt: Object.freeze([
      'campaign_plate_handover',
      'campaign_lamp_cut_answering',
      'campaign_sign_district_pylon',
      'comm-paper-receipt-and-stamp-kit',
      'comm-sunday-mobile-convoy-structures',
      'comm-faction-audio-foley-pack',
    ]),
    audioCueIds: Object.freeze([
      'music:rustwind-relay',
      'stinger:discover-toll-checkpoint',
      'sfx:bridge_holo',
      'comm:sfx:rustborn-tin-pavement-bell',
      'comm:voice:rustborn-cast',
    ]),
    commandHeightNotes:
      'Five distinct bridge architectures radiate out from C3 Registry island with generous queue space for one Rig and two passing vehicles at every scale.',
  }),
});

// ============================================================================
// Mission 08 (#399) — School's out · The uphill lane (175x145)
// ============================================================================

export const RUSTBORN_MISSION_08: AuthoredCampaignMission = rbMission({
  missionId: 'rustborn-08',
  issueNumber: 399,
  sourceSheet: 'docs/campaign/operations/rustborn/08.md',
  seed: 39908,
  mapOverrides: {
    theme: 'canyon_pentad',
    outerWorld: rbOuter(
      ['slopes', 'slopes', 'receding_city', 'slopes'],
      [
        { id: 'rb08-school-tunnel', name: 'Northwest School Tunnel', edge: 'north', anchorCoord: 'A1', widthTiles: 4 },
        { id: 'rb08-mine-door', name: 'Mine Retaining Wall Gate', edge: 'east', anchorCoord: 'E1', widthTiles: 4 },
      ]
    ),
    spawnCoord: 'B4',
    rivalSpawnCoords: ['E4', 'D5'],
    starterVitrixCoord: 'A4',
    starterScrapCoord: 'A5',
    sightLimitRadiusTiles: 9,
    cellSurfaces: {
      A1: 'street',
      B1: 'street',
      C1: 'dirt',
      D1: 'street',
      E1: 'courtyard',
      A2: 'courtyard',
      B2: 'street',
      C2: 'street',
      D2: 'street',
      E2: 'street',
      A3: 'street',
      B3: 'street',
      C3: 'street',
      D3: 'street',
      E3: 'dirt',
      A4: 'dirt',
      B4: 'courtyard',
      C4: 'street',
      D4: 'dirt',
      E4: 'courtyard',
      A5: 'dirt',
      B5: 'street',
      C5: 'street',
      D5: 'courtyard',
      E5: 'courtyard',
    },
    cellElevations: {
      A1: 0.64,
      B1: 0.6,
      C1: 0.62,
      D1: 0.64,
      E1: 0.66,
      A2: 0.5,
      B2: 0.5,
      C2: 0.5,
      D2: 0.52,
      E2: 0.54,
      A3: 0.36,
      B3: 0.36,
      C3: 0.36,
      D3: 0.4,
      E3: 0.42,
    },
    roads: [
      rbRoad(
        'rb08-school-descent',
        'School Tunnel to Cheap Lane and Payroll',
        ['A1', 'B1', 'B2', 'C2', 'C3', 'C4', 'C5', 'D5'],
        ['A1', 'C3', 'C5']
      ),
      rbRoad(
        'rb08-uphill-climb',
        'Decision Roundabout to Mine Door',
        ['C3', 'D3', 'D2', 'D1', 'E1'],
        ['C3', 'D2', 'E1']
      ),
      rbRoad('rb08-steep-coil-cut', 'Citadel Steep Scout Cut', ['B4', 'B3', 'C2', 'B1'], ['B4', 'B3']),
      rbRoad('rb08-employee-intercept', 'Employee Lane Payroll Intercept', ['B4', 'B5', 'C5', 'C4', 'C3'], ['B5']),
    ],
    crossings: [
      rbCrossing('rb08-cheap-lane-bulwark', 'Cheap Lane Bulwark Foundation', 'path', 'C3', 'C4', 4),
      rbCrossing('rb08-steep-cut-ramp', 'Highway Coil Scout Cut', 'ramp', 'B3', 'C2', 3),
    ],
  },
  startingDetachment: Object.freeze([
    rbUnit(1, 'leviathan', 'Rust-Crown War-Rig (Spectacles on Dash)', 'tracked', 'B4', {
      hp: 900,
      visionRadiusTiles: 9,
    }),
    rbUnit(2, 'towrig', 'Pullout Heavy Tow-Rig 1', 'tracked', 'B3', { hp: 260 }),
    rbUnit(3, 'towrig', 'Pullout Heavy Tow-Rig 2', 'tracked', 'C3', { hp: 260 }),
    rbUnit(4, 'scout', 'Steep-Cut Scout Technical', 'wheeled', 'B3', { hp: 120 }),
    rbUnit(5, 'engineer', 'Driver-Lounge Wrench-Rat', 'infantry', 'B4', { hp: 90 }),
  ]),
  discoveries: Object.freeze([
    rbDisc(
      'rb08-nine-tractor-gauges',
      'B1',
      'Nine blackboard tractor gauges',
      'Reaching First turnout lights all nine axle gauges as the attendant jumps off and Coil pulls toward Decision.',
      'Nine independent tractor sockets articulate like a centipede exiting A1 School tunnel.',
      'Visual: all nine school tractor gauges live; three minutes to Decision roundabout C3.'
    ),
    rbDisc(
      'rb08-cheap-lane-bulwark-deflect',
      'C4',
      'Scrap-Plate Bulwark deflection off Payroll',
      'Closing C4 Cheap lane forces the articulated school around C3 roundabout onto the uphill climbing lane.',
      'Scrap-Plate Bulwarks span C4 while the school swings wide, swingset trailing in the gutter.',
      'SFX: bulwark plates lock across Cheap lane — school diverted away from Money house.'
    ),
    rbDisc(
      'rb08-absent-class-roll-call',
      'A2',
      'Attendance roll-call voices wake mechanics',
      'Crossing guard matches pupil show-and-tell recordings (teapot, furious goose, model classroom) to wake old mechanics.',
      'Classroom window spotlights light matching pupil portraits; retired mechanics sprint down in sleepwear.',
      'Caption: Grown-up pupil roll-call matched — retired mechanic mends lost drive assembly.'
    ),
    rbDisc(
      'rb08-war-rig-toll-apron',
      'D2',
      'War-Rig parks on Upper toll apron',
      'Rust-Crown War-Rig is too wide for the final turn and anchors on D2 toll apron to cover smaller escorts.',
      'War-Rig halts cleanly on the D2 apron overhang while Tow-Rigs escort the school onto E1.',
      'Visual: War-Rig anchored on Upper toll apron covering the final climb to Mine door.'
    ),
    rbDisc(
      'rb08-coil-maker-plate-axle',
      'E1',
      'Locker axle stamped A. COIL. ONLY ONE MADE',
      'School locker holds the exact right axle cut from Coil’s own rear end, engraved with the wheelless house and garden.',
      'Mirror-polished replacement axle gleams inside locker beside Coil’s belt made of bell rope.',
      'Caption: Maker plate reads A. COIL. ONLY ONE MADE — Coil machined the axle from herself.'
    ),
  ]),
  encounters: Object.freeze([
    rbEnc(
      'rb08-six-collectors-climb',
      'D3',
      'E4',
      'authored_public_event',
      'surrender',
      'Six collectors split between head tractor and rear axle along D3 climbing lane; foreman wrecks cleared by Rigs or Wrench-Rat.',
      'Visual: six collectors target front and rear tractor sockets along the uphill lane.'
    ),
    rbEnc(
      'rb08-payroll-last-chance-intercept',
      'C5',
      'D5',
      'patrol_schedule',
      'reroute_alternate_road',
      'If late to C4, two trucks cut down B5 Employees lane to deflect the school after one Payroll circuit (two in Gentle).',
      'Visual: clerk holds ledger wire in window; intercept trucks steer nose back toward C3.'
    ),
  ]),
  branches: Object.freeze([
    rbBranch(
      'one-surviving-tractor-climb',
      'Reach Mine door with 1 surviving tractor (90s / 1 bell)',
      'Deflect school off Payroll, endure eight tractor losses down to one working axle, preserve 1-tractor count for Day 12, and reveal Coil’s axle.',
      {
        'rustborn.surviving_tractors': 1,
        'rustborn.m8_surviving_tractors': 1,
        'rustborn.m8_bell_count': 1,
        'rustborn.m8_day12_crossing_window_sec': 90,
        'rustborn.m8_coil_axle_revealed': true,
        'rustborn.coil_departed': true,
      },
      { optionalSideJobCompleted: false }
    ),
    rbBranch(
      'mechanic-match-five-tractors',
      'Match attendance voices, wake mechanics, finish with 5 tractors (114s)',
      'Pick up crossing guard at Bus yard, match teapot/goose/classroom recordings to restore disabled drive assemblies, arrive with 5 tractors.',
      {
        'rustborn.surviving_tractors': 5,
        'rustborn.m8_surviving_tractors': 5,
        'rustborn.m8_bell_count': 5,
        'rustborn.m8_day12_crossing_window_sec': 114,
        'rustborn.m8_absent_class_matched': true,
        'rustborn.m8_coil_axle_revealed': true,
        'rustborn.coil_departed': true,
      },
      { optionalSideJobCompleted: true }
    ),
    rbBranch(
      'all-nine-tractors-full-bell',
      'Deliver all 9 working tractors to Mine door (138s / 9 bells)',
      'Block Cheap lane immediately, clear foremen’s wrecks via driver’s lounge, keep every tractor alive for maximum Day 12 crossing window.',
      {
        'rustborn.surviving_tractors': 9,
        'rustborn.m8_surviving_tractors': 9,
        'rustborn.m8_bell_count': 9,
        'rustborn.m8_day12_crossing_window_sec': 138,
        'rustborn.m8_absent_class_matched': true,
        'rustborn.m8_coil_axle_revealed': true,
        'rustborn.coil_departed': true,
      },
      { optionalSideJobCompleted: true }
    ),
  ]),
  lossConditionLabel: 'School collides with Money house or all nine tractors disabled with no mechanic available',
  checkpointLabel: 'nose-uphill',
  silentCues: Object.freeze([
    rbSilent(
      'rb08-bulwark-slam',
      'sfx:wall_upgrade',
      'Heavy steel Scrap-Plate Bulwark panels drop across C4 Cheap lane blocking the downhill cut.',
      'SFX: Scrap-Plate Bulwarks sealing the downhill shortcut.'
    ),
    rbSilent(
      'rb08-articulated-school-turn',
      'sfx:vehicle_move',
      'Nine articulated axle indicators pivot together around C3 roundabout; cast-iron bell swings on dock.',
      'SFX: nine tractor drives grinding uphill and cast-iron bell ringing once per surviving axle.'
    ),
    rbSilent(
      'rb08-mechanic-repair',
      'sfx:repair_weld',
      'Pullout Tow-Rigs and sleepwear mechanics spark-weld disabled tractor sockets back to green.',
      'SFX: drive-assembly arc repair restoring a dead school tractor on the climbing lane.'
    ),
  ]),
  carryover: Object.freeze({
    acceptedHistoryFlags: Object.freeze([
      'rustborn.street_name',
      'rustborn.coil_departed',
      'rustborn.collector_joined_school',
    ]),
    emittedFlags: Object.freeze({
      'rustborn.m8_school_at_mine_door': true,
      'rustborn.surviving_tractors': 1,
      'rustborn.m8_surviving_tractors': 1,
      'rustborn.m8_bell_count': 1,
      'rustborn.m8_day12_crossing_window_sec': 90,
      'rustborn.m8_coil_axle_revealed': true,
      'rustborn.coil_departed': true,
    }),
  }),
  localProduction: Object.freeze({
    propsAndArt: Object.freeze([
      'campaign_door_shutter_closed',
      'campaign_paint_broken_yellow',
      'campaign_sign_warning_shutter',
      'comm-sunday-mobile-convoy-structures',
      'comm-faction-audio-foley-pack',
    ]),
    audioCueIds: Object.freeze([
      'music:nomad-convoy',
      'sfx:vehicle_move',
      'sfx:wall_upgrade',
      'sfx:repair_weld',
      'comm:voice:rustborn-cast',
    ]),
    commandHeightNotes:
      'Descending northwest spiral into C3 Decision fork clearly separates downhill Cheap lane (C4 -> D5 Money house) from uphill climbing lane (D3 -> D2 -> E1 Mine door).',
  }),
});

// ============================================================================
// Mission 09 (#400) — On the front seat · The mine road (165x120)
// ============================================================================

export const RUSTBORN_MISSION_09: AuthoredCampaignMission = rbMission({
  missionId: 'rustborn-09',
  issueNumber: 400,
  sourceSheet: 'docs/campaign/operations/rustborn/09.md',
  seed: 40009,
  mapOverrides: {
    theme: 'sunken_harbor',
    outerWorld: rbOuter(
      ['water', 'slopes', 'slopes', 'water'],
      [
        {
          id: 'rb09-tide-plate-inlet',
          name: 'Aurelia Tide Plate Inlet',
          edge: 'north',
          anchorCoord: 'A1',
          widthTiles: 4,
        },
        {
          id: 'rb09-collector-exit',
          name: 'Collector Camp High Gate Exit',
          edge: 'east',
          anchorCoord: 'E2',
          widthTiles: 4,
        },
      ]
    ),
    spawnCoord: 'E4',
    rivalSpawnCoords: ['E2', 'D4'],
    starterVitrixCoord: 'E5',
    starterScrapCoord: 'D5',
    sightLimitRadiusTiles: 9,
    cellSurfaces: {
      A1: 'street',
      B1: 'street',
      C1: 'street',
      D1: 'street',
      E1: 'courtyard',
      A2: 'shallow_water',
      B2: 'street',
      C2: 'courtyard',
      D2: 'street',
      E2: 'courtyard',
      A3: 'deep_water',
      B3: 'street',
      C3: 'street',
      D3: 'street',
      E3: 'street',
      A4: 'shallow_water',
      B4: 'street',
      C4: 'street',
      D4: 'courtyard',
      E4: 'courtyard',
      A5: 'street',
      B5: 'street',
      C5: 'dirt',
      D5: 'dirt',
      E5: 'dirt',
    },
    cellElevations: {
      E4: 0.5,
      E5: 0.5,
      D5: 0.5,
      E3: 0.48,
      E1: 0.48,
      D2: 0.36,
      C2: 0.36,
      C3: 0.36,
      D3: 0.36,
      D4: 0.36,
      C1: 0.36,
      D1: 0.36,
      A4: 0.06,
      A2: 0.04,
      A3: -0.25,
    },
    roads: [
      rbRoad(
        'rb09-mine-hairpin-ascent',
        'Mine Plate Hairpin to Tide Plate',
        ['A5', 'B5', 'B4', 'C4', 'C3', 'D2', 'D1', 'C1', 'B1', 'A1'],
        ['A5', 'C3', 'A1']
      ),
      rbRoad(
        'rb09-citadel-gantry',
        'Citadel Incline to Tow Shop and Passing Bay',
        ['E4', 'E3', 'D3', 'C2', 'C3'],
        ['E4', 'C2']
      ),
      rbRoad(
        'rb09-lookout-pigeon-road',
        'Lookout and Collector Ridge Road',
        ['D1', 'E1', 'E2', 'E3', 'E4'],
        ['E1', 'E2']
      ),
      rbRoad('rb09-wet-edge-shelf', 'Wet Road Emergency Cable Verge', ['A5', 'A4', 'B4'], ['B4'], 'track', 3),
    ],
    crossings: [
      rbCrossing('rb09-passing-bay-recess', 'Passing Bay Lay-By Recess', 'path', 'C4', 'C3', 4),
      rbCrossing('rb09-high-gate-booth', 'High Gate Landward Booth', 'portal', 'C1', 'B1', 4),
      rbCrossing('rb09-wet-edge-causeway', 'Wet Edge Emergency Cable Shelf', 'ford', 'A5', 'A4', 4),
    ],
  },
  startingDetachment: Object.freeze([
    rbUnit(1, 'scout', 'Bell-Carrier Dune-Ripper Technical', 'wheeled', 'A5', { hp: 140, visionRadiusTiles: 9 }),
    rbUnit(2, 'towrig', 'Passing-Bay Heavy Tow-Rig 1', 'tracked', 'C3', { hp: 260 }),
    rbUnit(3, 'towrig', 'Mine-Foot Heavy Tow-Rig 2', 'tracked', 'B5', { hp: 260 }),
    rbUnit(4, 'leviathan', 'Incline Defense Rust-Crown War-Rig', 'tracked', 'D3', { hp: 900 }),
    rbUnit(5, 'engineer', 'High-Gate Booth Wrench-Rat', 'infantry', 'C2', { hp: 90 }),
  ]),
  discoveries: Object.freeze([
    rbDisc(
      'rb09-passing-bay-survey',
      'C3',
      'Passing bay wreck tape and live mine radio',
      'Dead bus radio reports mine leak; receiver half-trailer carries an old classmate; tape confirms two truck widths plus school length.',
      'Survey tape unspools across C3 lay-by as Tow-Rigs and yellow shop crane clear dead bus and half-trailer.',
      'Visual: Passing bay measured clear — two truck widths plus school length.'
    ),
    rbDisc(
      'rb09-homing-pigeon-bus',
      'B4',
      'Eight homing pigeons and Bus on the windshield',
      'Best pigeon Bus rides the windshield to Lookout E1, lighting the emergency tow berth and lighthouse winch.',
      'Pigeon Bus lands on Technical windshield and launches across the harbor gap from E1 Lookout.',
      'Visual: pigeon Bus reaches harbor lamp — emergency tow berth and lighthouse winch lit.'
    ),
    rbDisc(
      'rb09-chitin-handoff-0431',
      'A5',
      '04:31 Core custody handoff from Chitin Mantis Stalker',
      'Technical takes the 31 kg original Bell at 04:31; engine drops an octave; school commits downhill with tractor governor.',
      'Original Bell settles on the front seat; speed drops 35% and global beacon ring flares at Mine plate.',
      'SFX: Technical diesel drops a full octave under 31 kg Bell — 04:31 transfer from Chitin complete.'
    ),
    rbDisc(
      'rb09-school-classroom-crossing',
      'C3',
      'Classroom window crossing and 30s emergency brake',
      'Technical clears white post inside C3 recess (using 30s red-board brake if tight); school slides past frame-by-frame to fetch miners.',
      'Lit classroom windows glide past the swivel chair as the descending school clears C3 toward the mine.',
      'Visual: school clears C3 passing bay; mine lights file aboard and depart via dry freight lift.'
    ),
    rbDisc(
      'rb09-aurelia-handoff-0446',
      'A1',
      '04:46 Tide plate handoff and chair scrape to Aurelia',
      'Gold Valkyrie Skimmer pulls alongside at 04:46 reflecting Sunday’s curtains; chair scrapes red tram rubber onto Sunday’s apron.',
      'Gold Skimmer flanks the Technical at Tide plate A1 as the Bell transfers cleanly across the waterline.',
      'Caption: 04:46 transfer to Aurelia complete — "Bet you a tire that’s the first time that thing’s had curtains."'
    ),
  ]),
  encounters: Object.freeze([
    rbEnc(
      'rb09-receiver-classmate-collector',
      'D2',
      'E2',
      'witnessed_evidence',
      'surrender',
      'Blacked-out collector descends when receiver half-trailer is hooked; holding hook reveals an attendance-register classmate.',
      'Visual: collector steps out recognizing his old school hat from the attendance roll.'
    ),
    rbEnc(
      'rb09-last-company-collection-run',
      'E2',
      'E2',
      'authored_public_event',
      'reroute_alternate_road',
      'Two Brawlers and rival Tow-Rig rush from E2 Collector camp to haul the Bell out through High gate / E2 exit.',
      'Visual: last company collection detail closes on the Bell beacon — block exit E2.'
    ),
  ]),
  branches: Object.freeze([
    rbBranch(
      'min-window-1-tractor-emergency-brake-booth',
      'Minimum 1-tractor window (90s), emergency brake, wet-edge rescue, Wrench-Rat booth',
      'Clear C3 in 90s minimum window without lighthouse pigeon, pull 30s red-board brake, rescue dropped case at Wet road A4, take High gate booth C1 with Wrench-Rat, account for all miners, hand off at 04:46.',
      {
        'rustborn.m9_surviving_tractors_used': 1,
        'rustborn.m9_crossing_window_sec': 90,
        'rustborn.m9_emergency_brake_used': true,
        'rustborn.m9_wet_edge_case_rescued': true,
        'rustborn.m9_high_gate_method': 'wrench_rat_booth',
        'rustborn.m9_miners_accounted': true,
        'rustborn.m9_chitin_handoff_0431': true,
        'rustborn.m9_aurelia_handoff_0446': true,
      },
      { optionalSideJobCompleted: false }
    ),
    rbBranch(
      'pigeon-bus-lighthouse-winch',
      'Send pigeon Bus to Lookout for lighthouse winch + dry verge',
      'Carry pigeon Bus from Gate house B4 to Lookout E1 before 04:31 pickup, clear C3 cleanly, open High gate via lighthouse winch, and complete 04:46 Tide plate handoff.',
      {
        'rustborn.m9_pigeon_bus_sent': true,
        'rustborn.m9_high_gate_method': 'lighthouse_winch',
        'rustborn.m9_miners_accounted': true,
        'rustborn.m9_chitin_handoff_0431': true,
        'rustborn.m9_aurelia_handoff_0446': true,
      },
      { optionalSideJobCompleted: true }
    ),
  ]),
  lossConditionLabel:
    'Impassable hairpin after emergency brake, occupied school lost, or original Core exits via Collector camp E2',
  checkpointLabel: 'mine-plate-pickup',
  silentCues: Object.freeze([
    rbSilent(
      'rb09-octave-drop-pickup',
      'sfx:relic_pickup',
      'Technical suspension dips visibly and carrier beacon flares gold when the 31 kg Bell hits the front seat.',
      'SFX: diesel engine note drops a full octave as the 31-kilo Bell lands on the front seat.'
    ),
    rbSilent(
      'rb09-bay-wreck-tow',
      'sfx:tow_hook',
      'Tow-Rigs and yellow shop crane haul dead bus and half-trailer clear of the C3 chalk tape.',
      'SFX: heavy tow chains and shop crane clearing the passing bay recess.'
    ),
    rbSilent(
      'rb09-school-miners-bell',
      'comm:sfx:rustborn-tin-pavement-bell',
      'Each lit classroom window rings once per surviving tractor as mine workers board the dry freight lift.',
      'SFX: school bell answering once for every working tractor carried from School’s out.'
    ),
    rbSilent(
      'rb09-two-note-handoff',
      'chime:2note:rustborn',
      'Two-note Rustborn relay chime ripples across Tide plate A1 (reserving the third note strictly for Fracture).',
      '[Chime — 2 notes, Rustborn] 04:46 Tide plate handoff to Aurelia Valkyrie complete.'
    ),
    rbSilent(
      'rb09-sunday-curtains',
      'voice:sunday:day12-making-room',
      'Kitchen curtains reflect across the gold Valkyrie flank alongside Sunday’s transcript line.',
      'Mayor Sunday: "Bet you a tire that’s the first time that gold boat’s had curtains."'
    ),
  ]),
  carryover: Object.freeze({
    acceptedHistoryFlags: Object.freeze([
      'rustborn.street_name',
      'rustborn.m8_surviving_tractors',
      'rustborn.m8_bell_count',
      'rustborn.m8_day12_crossing_window_sec',
      'rustborn.coil_departed',
    ]),
    emittedFlags: Object.freeze({
      'rustborn.m9_chitin_handoff_0431': true,
      'rustborn.m9_aurelia_handoff_0446': true,
      'rustborn.m9_miners_accounted': true,
      'rustborn.m9_red_rubber_kept': true,
      'rustborn.m9_ready_for_last_lift': true,
    }),
    sharedBattleLink: 'chitin-09 -> rustborn-09 -> aurelia-09',
  }),
  localProduction: Object.freeze({
    sharedBattleKey: 'day12_mine_road_relay',
    propsAndArt: Object.freeze([
      'campaign_plate_handover',
      'campaign_door_shutter_open',
      'campaign_lamp_service_lit',
      'comm-sunday-mobile-convoy-structures',
      'comm-rustborn-roadside-and-garage-props',
      'comm-faction-audio-foley-pack',
    ]),
    audioCueIds: Object.freeze([
      'music:rust-twilight',
      'sfx:tow_hook',
      'sfx:relic_pickup',
      'chime:2note:rustborn',
      'comm:sfx:rustborn-tin-pavement-bell',
      'voice:sunday:day12-making-room',
      'voice:packaged:rustborn:relic_picked_up',
    ]),
    commandHeightNotes:
      'Sea-cliff hairpin links Mine plate A5 through C3 Passing bay and C1 High gate to Tide plate A1; quiet braided sea edge and E2 Collector exit stay clearly readable from command height.',
  }),
});

export const RUSTBORN_MISSIONS_06_TO_09: readonly AuthoredCampaignMission[] = Object.freeze([
  RUSTBORN_MISSION_06,
  RUSTBORN_MISSION_07,
  RUSTBORN_MISSION_08,
  RUSTBORN_MISSION_09,
]);

// ============================================================================
// Mission 08 Composed #341 Convoy + #327 TRACTOR_COUNT_RULES Orchestrator
// ============================================================================

export interface Rustborn08SchoolPullResult {
  readonly passed: boolean;
  readonly convoyReport: SchoolConvoyRehearsalReport;
  readonly survivingTractors: number;
  readonly bellCount: number;
  readonly day12CrossingWindowSec: number;
  readonly matchesCanonicalTractorRules: boolean;
  readonly coilMakerPlateRevealed: true;
  readonly carryForwardFlags: Readonly<Record<string, boolean | number>>;
}

/**
 * Executes the live `#341` nine-tractor articulated school pull for Mission 08 ("School's out")
 * and verifies exact alignment with `#327` `TRACTOR_COUNT_RULES` (1..9 surviving tractors,
 * 90 + 6*(n-1) crossing seconds, bell count carried forward to M9 and The Last Lift).
 */
export function rehearseRustborn08SchoolPull(options?: {
  readonly survivingTractors?: number;
  readonly useMechanicRecovery?: boolean;
}): Rustborn08SchoolPullResult {
  const convoyReport = runSchoolConvoyLastTractorRehearsal({
    survivingTractors: options?.survivingTractors ?? 1,
    useMechanicRecovery: options?.useMechanicRecovery ?? false,
  });
  const expectedWindow = TRACTOR_COUNT_RULES.computeCrossingWindowSeconds(convoyReport.finalWorkingTractors);
  const expectedBells = TRACTOR_COUNT_RULES.computeBellCount(convoyReport.finalWorkingTractors);
  const matchesCanonicalTractorRules =
    convoyReport.finalWorkingTractors >= TRACTOR_COUNT_RULES.min &&
    convoyReport.finalWorkingTractors <= TRACTOR_COUNT_RULES.max &&
    convoyReport.finalCrossingWindowSec === expectedWindow &&
    convoyReport.finalBellCount === expectedBells;

  return Object.freeze({
    passed: convoyReport.passed && matchesCanonicalTractorRules,
    convoyReport,
    survivingTractors: convoyReport.finalWorkingTractors,
    bellCount: convoyReport.finalBellCount,
    day12CrossingWindowSec: convoyReport.finalCrossingWindowSec,
    matchesCanonicalTractorRules,
    coilMakerPlateRevealed: true as const,
    carryForwardFlags: Object.freeze({
      'rustborn.m8_school_at_mine_door': convoyReport.arrivedAtMineDoor,
      'rustborn.surviving_tractors': convoyReport.finalWorkingTractors,
      'rustborn.m8_surviving_tractors': convoyReport.finalWorkingTractors,
      'rustborn.m8_bell_count': convoyReport.finalBellCount,
      'rustborn.m8_day12_crossing_window_sec': convoyReport.finalCrossingWindowSec,
      'rustborn.m8_coil_axle_revealed': true,
      'rustborn.coil_departed': true,
    }),
  });
}

// ============================================================================
// Mission 09 Composed #349 CoreRelaySystem Orchestrator (04:31 -> 04:46)
// ============================================================================

export interface Rustborn09CoreRelayOptions {
  readonly survivingTractorsFromM8?: number;
  readonly simulateWetEdgeDrop?: boolean;
  readonly simulateEnemyCollectorIntercept?: boolean;
  readonly allowEnemyExitDefeat?: boolean;
  readonly highGateMethod?: 'lighthouse_winch' | 'wrench_rat_booth';
}

export interface Rustborn09CoreRelayResult {
  readonly passed: boolean;
  readonly coreId: typeof ORIGINAL_CORE_ID;
  readonly coreCount: 1;
  readonly chitinToRustbornTime: string;
  readonly rustbornToAureliaTime: string;
  readonly crossingWindowSec: number;
  readonly bellCount: number;
  readonly highGateMethod: 'lighthouse_winch' | 'wrench_rat_booth';
  readonly technicalSlowdownRatio: number;
  readonly beaconExposedGlobally: boolean;
  readonly stealthRejected: boolean;
  readonly transportBypassesRejected: readonly string[];
  readonly socketBonusesDisabled: CampaignSocketBonusesState;
  readonly wetEdgeDropRecoveredToDryShelf: boolean;
  readonly enemyCollectorInterceptedAndRecovered: boolean;
  readonly enemyExitDefeatTriggered: boolean;
  readonly missionOutcome: 'in_progress' | 'victory_docked' | 'defeat_enemy_exit';
  readonly departedExitId: string | null;
  readonly handoffs: readonly CoreRelayHandoffRecord[];
  readonly invariants: CoreRelayInvariantReport;
  readonly stateHash: string;
}

function createMineRoadWetEdgeProbe(): CoreRelayTerrainProbe {
  const wetTx = 50;
  const wetTz = 10;
  return {
    tileSize: 2,
    mapWidthTiles: 165,
    mapHeightTiles: 120,
    isInsideBounds: (tx, tz) => tx >= 0 && tz >= 0 && tx < 165 && tz < 120,
    isWaterTile: (tx, tz) => tx === wetTx && tz === wetTz,
    isGroundStandable: (tx, tz) => !(tx === wetTx && tz === wetTz),
    getTileHazard: (tx, tz) =>
      tx === wetTx && tz === wetTz
        ? {
            kind: 'water',
            featureId: 'rb09-wet-road-tide-edge',
            featureState: 'flooded',
            approachTiles: [{ tx: wetTx - 1, tz: wetTz }],
          }
        : null,
  };
}

/**
 * Executes the live `#349` Day 12 CoreRelaySystem segment for Mission 09 ("On the front seat"):
 * receives the singleton Bell from Chitin's Mantis Stalker at `04:31` onto a Dune-Ripper Technical,
 * audits carrier slowdown (-35%), beacon exposure, bypass rejections, zero skirmish socket bonuses,
 * wet-edge drop recovery onto the dry shelf, Collector Camp (`E2`) intercept/defeat, and hands off
 * to Aurelia's Valkyrie Skimmer at `04:46` on Tide plate (`A1`).
 */
export function rehearseRustborn09CoreRelay(options: Rustborn09CoreRelayOptions = {}): Rustborn09CoreRelayResult {
  const surviving = Math.max(1, Math.min(9, Math.floor(options.survivingTractorsFromM8 ?? 1)));
  const crossingWindowSec = TRACTOR_COUNT_RULES.computeCrossingWindowSeconds(surviving);
  const bellCount = TRACTOR_COUNT_RULES.computeBellCount(surviving);
  const highGateMethod = options.highGateMethod ?? 'wrench_rat_booth';

  const schedule = getCanonicalRelaySchedule();
  const rustbornLeg = schedule.find((l) => l.order === 3)!;
  const aureliaLeg = schedule.find((l) => l.order === 4)!;

  const plates = createDefaultRelayPlates();
  const chitinPlate = plates.find((p) => p.id === 'plate-chitin-to-rustborn')!;
  const aureliaPlate = plates.find((p) => p.id === 'plate-rustborn-to-aurelia')!;
  const rustbornExit = createDefaultEnemyExits().find((e) => e.id === 'exit-rustborn-collector-camp')!;

  const bus = createCampaignEventBus({ scenarioId: 'rustborn-09-mine-road-relay', commandId: 'rustborn' });
  const relay = new CoreRelaySystem({
    scenarioId: 'rustborn-09-mine-road-relay',
    playerCommandId: 'rustborn',
    playerTeam: 0,
    initialLegOrder: 2,
    initialCoreX: chitinPlate.x,
    initialCoreZ: chitinPlate.z,
    initialCoreCoord: 'A5',
    initialCarrierUnitId: 201,
    plates,
    enemyExits: createDefaultEnemyExits(),
    dockingLine: createDefaultDockingLine(),
    terrainProbe: createMineRoadWetEdgeProbe(),
    eventBus: bus,
    units: [
      {
        id: 201,
        callsign: 'chitin-mantis-stalker',
        type: 'droid',
        displayName: 'Mantis Stalker',
        team: 0,
        factionId: 'chitin',
        x: chitinPlate.x,
        z: chitinPlate.z,
        coord: 'A5',
        hp: 200,
        baseSpeed: 6,
      },
      {
        id: 301,
        callsign: 'rustborn-technical-lead',
        type: 'scout',
        displayName: 'Dune-Ripper Technical',
        team: 0,
        factionId: 'rustborn',
        x: chitinPlate.x,
        z: chitinPlate.z,
        coord: 'A5',
        hp: 140,
        baseSpeed: 8,
      },
      {
        id: 302,
        callsign: 'rustborn-technical-spare',
        type: 'scout',
        displayName: 'Spare Dune-Ripper Technical',
        team: 0,
        factionId: 'rustborn',
        x: 98,
        z: 20,
        coord: 'B4',
        hp: 140,
        baseSpeed: 8,
      },
      {
        id: 303,
        callsign: 'rustborn-towrig-forbidden',
        type: 'towrig',
        displayName: 'Heavy Salvage Tow-Rig',
        team: 0,
        factionId: 'rustborn',
        x: 98,
        z: 22,
        coord: 'C3',
        hp: 260,
        baseSpeed: 4,
        isSalvager: true,
      },
      {
        id: 304,
        callsign: 'rustborn-skybus-forbidden',
        type: 'dropship',
        displayName: 'Skybus Dropship',
        team: 0,
        factionId: 'rustborn',
        x: 98,
        z: 24,
        coord: 'C2',
        hp: 240,
        baseSpeed: 10,
        flying: true,
        isTransport: true,
      },
      {
        id: 401,
        callsign: 'aurelia-valkyrie-skimmer',
        type: 'skimmer',
        displayName: 'Valkyrie Skimmer',
        team: 0,
        factionId: 'aurelia',
        x: aureliaPlate.x,
        z: aureliaPlate.z,
        coord: 'A1',
        hp: 220,
        baseSpeed: 7,
      },
      {
        id: 901,
        callsign: 'company-collector-brawler',
        type: 'tank',
        displayName: 'Company Collector Brawler',
        team: 1,
        factionId: 'enemy',
        x: 104,
        z: 22,
        coord: 'E2',
        hp: 340,
        baseSpeed: 5,
      },
    ],
  });

  // 1. 04:31 handoff: Chitin Mantis Stalker -> Rustborn Dune-Ripper Technical at Mine plate.
  const h1 = relay.executeRelayHandoff({
    plateId: chitinPlate.id,
    outgoingCarrierUnitId: 201,
    incomingReceiverUnitId: 301,
    actingCommandId: 'chitin',
    actingTeam: 0,
  });
  relay.step();

  const carrier301 = relay.getUnit(301)!;
  const technicalSlowdownRatio = carrier301.effectiveSpeed / carrier301.baseSpeed;
  const beaconExposedGlobally = relay.getBeaconVisibility().visibleToAllTeams && relay.getBeaconVisibility().exposed;
  const stealthRejected = !relay.tryEnableStealth(301).ok;
  const transportBypassesRejected: string[] = [];
  if (!relay.attemptBoardTransport(304, 301).ok) transportBypassesRejected.push('dropship_board');
  if (!relay.attemptAirliftBearer('skybus-01', 301).ok) transportBypassesRejected.push('airlift_bearer');

  let activeCarrierId = 301;
  let wetEdgeDropRecoveredToDryShelf = false;
  let enemyCollectorInterceptedAndRecovered = false;
  let enemyExitDefeatTriggered = false;

  // 2. Optional wet-edge drop on Wet road (tx=50, tz=10 -> world 101, 21) -> auto recovery to dry shelf (tx=49, tz=10).
  if (options.simulateWetEdgeDrop) {
    relay.moveUnit(301, 98, 20, 'B4');
    relay.step();
    relay.moveUnit(301, 101, 21, 'A4');
    const drop = relay.destroyUnit(301, 'wet_road_tide_surge');
    wetEdgeDropRecoveredToDryShelf =
      Boolean(drop.environmentalRecovery?.relocated) && drop.environmentalRecovery?.recoveryKind === 'water_bank_shore';
    // Verify forbidden salvager Tow-Rig cannot pick up the dropped Bell!
    if (!relay.pickUpCore(303).ok) transportBypassesRejected.push('salvager_towrig_pickup');
    const rec = relay.getCoreState();
    relay.moveUnit(302, rec.x, rec.z, 'B4');
    const sparePick = relay.pickUpCore(302);
    if (sparePick.ok) activeCarrierId = 302;
    relay.step();
  }

  // 3. Optional Company Collector intercept at E2 (either recovered or allowed to exit for authored defeat).
  if (options.simulateEnemyCollectorIntercept || options.allowEnemyExitDefeat) {
    relay.moveUnit(activeCarrierId, 104, 22, 'C3');
    relay.dropCore('collector_ambush_drop');
    const steal = relay.pickUpCore(901);
    relay.step();
    if (options.allowEnemyExitDefeat && steal.ok) {
      relay.moveUnit(901, rustbornExit.x, rustbornExit.z, 'E2');
      relay.step();
      enemyExitDefeatTriggered = relay.getCoreState().state === 'departed_enemy_exit';
    } else if (steal.ok) {
      relay.destroyUnit(901, 'war_rig_counter_fire');
      const rec = relay.getCoreState();
      const rescuerId = relay.getUnit(302)?.hp ? 302 : activeCarrierId;
      relay.moveUnit(rescuerId, rec.x, rec.z, 'C3');
      const recovered = relay.pickUpCore(rescuerId);
      enemyCollectorInterceptedAndRecovered = recovered.ok;
      if (recovered.ok) activeCarrierId = rescuerId;
      relay.step();
    }
  }

  // 4. 04:46 handoff: Rustborn Technical -> Aurelia Valkyrie Skimmer at Tide plate (unless enemy exit defeat).
  let h2Ok = false;
  if (!enemyExitDefeatTriggered) {
    relay.moveUnit(activeCarrierId, aureliaPlate.x, aureliaPlate.z, 'A1');
    const h2 = relay.executeRelayHandoff({
      plateId: aureliaPlate.id,
      outgoingCarrierUnitId: activeCarrierId,
      incomingReceiverUnitId: 401,
      actingCommandId: 'rustborn',
      actingTeam: 0,
    });
    h2Ok = h2.ok;
    relay.step();
  }

  const invariants = relay.auditInvariants();
  const socketBonusesDisabled = getDisabledCampaignSocketBonuses(0);
  const passed =
    h1.ok &&
    (enemyExitDefeatTriggered
      ? relay.missionOutcome === 'defeat_enemy_exit' && relay.departedExitId === rustbornExit.id
      : h2Ok && invariants.ok) &&
    Math.abs(technicalSlowdownRatio - CORE_RELAY_CARRIER_SPEED_MULT) < 1e-6 &&
    beaconExposedGlobally &&
    stealthRejected &&
    transportBypassesRejected.length >= 2 &&
    relay.getCoreCount() === 1;

  return Object.freeze({
    passed,
    coreId: ORIGINAL_CORE_ID,
    coreCount: relay.getCoreCount(),
    chitinToRustbornTime: rustbornLeg.localTime,
    rustbornToAureliaTime: aureliaLeg.localTime,
    crossingWindowSec,
    bellCount,
    highGateMethod,
    technicalSlowdownRatio,
    beaconExposedGlobally,
    stealthRejected,
    transportBypassesRejected: Object.freeze(transportBypassesRejected),
    socketBonusesDisabled,
    wetEdgeDropRecoveredToDryShelf,
    enemyCollectorInterceptedAndRecovered,
    enemyExitDefeatTriggered,
    missionOutcome: relay.missionOutcome,
    departedExitId: relay.departedExitId,
    handoffs: relay.getHandoffHistory(),
    invariants,
    stateHash: relay.computeStateHash(),
  });
}
