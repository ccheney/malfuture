/**
 * Reusable campaign patrol & reversible surprise encounter fixtures grounded in
 * `docs/campaign/operations/glassbone/04.md` ("Signed in passing") and
 * `docs/campaign/operations/rustborn/02.md` ("Roadside attractions").
 *
 * Pure deterministic module: zero DOM, storage, fs, net, engine/render, ui, or i18n imports.
 */

import { getCampaignMission } from '../catalog.js';
import type { CampaignMissionId, SurveyGridCoord } from '../types.js';
import type {
  EncounterEntranceDef,
  EncounterOriginKind,
  EncounterPerceptionSpec,
  EncounterScenarioDef,
  EncounterStreetDef,
  EncounterWaypoint,
} from './types.js';

const COL_X: Readonly<Record<string, number>> = { A: 20, B: 60, C: 100, D: 140, E: 180 };
const ROW_Z: Readonly<Record<string, number>> = { '1': 20, '2': 50, '3': 80, '4': 110, '5': 140 };

function gridPoint(coord: SurveyGridCoord, dx = 0, dz = 0): { readonly x: number; readonly z: number } {
  return { x: COL_X[coord[0]] + dx, z: ROW_Z[coord[1]] + dz };
}

function missionCellLabel(missionId: CampaignMissionId, coord: SurveyGridCoord): string {
  const mission = getCampaignMission(missionId);
  return mission?.map.grid[coord] ?? coord;
}

function wp(
  missionId: CampaignMissionId,
  id: string,
  coord: SurveyGridCoord,
  opts: { readonly dx?: number; readonly dz?: number; readonly dwellMs?: number } = {}
): EncounterWaypoint {
  const pt = gridPoint(coord, opts.dx ?? 0, opts.dz ?? 0);
  return {
    id,
    coord,
    label: missionCellLabel(missionId, coord),
    x: pt.x,
    z: pt.z,
    ...(opts.dwellMs !== undefined ? { dwellMs: opts.dwellMs } : {}),
  };
}

function ent(
  missionId: CampaignMissionId,
  id: string,
  kind: EncounterOriginKind,
  coord: SurveyGridCoord,
  streetId: string,
  opts: {
    readonly dx?: number;
    readonly dz?: number;
    readonly witnessRadius?: number;
    readonly clearRadius?: number;
    readonly hasShutterOrSign?: boolean;
    readonly defaultSignText?: string;
  } = {}
): EncounterEntranceDef {
  const pt = gridPoint(coord, opts.dx ?? 0, opts.dz ?? 0);
  return {
    id,
    label: missionCellLabel(missionId, coord),
    kind,
    coord,
    streetId,
    x: pt.x,
    z: pt.z,
    witnessRadius: opts.witnessRadius ?? 14,
    clearRadius: opts.clearRadius ?? 5,
    ...(opts.hasShutterOrSign ? { hasShutterOrSign: true, initialState: 'shutter_closed' as const } : {}),
    ...(opts.defaultSignText ? { defaultSignText: opts.defaultSignText } : {}),
  };
}

function street(
  id: string,
  label: string,
  waypoints: readonly EncounterWaypoint[],
  opts: {
    readonly isPublicLane?: boolean;
    readonly isAlternateRoute?: boolean;
    readonly alternateForStreetId?: string;
    readonly surveyChanceMs?: number;
  } = {}
): EncounterStreetDef {
  return {
    id,
    label,
    coords: waypoints.map((w) => w.coord),
    waypoints,
    ...(opts.isPublicLane ? { isPublicLane: true } : {}),
    ...(opts.isAlternateRoute ? { isAlternateRoute: true } : {}),
    ...(opts.alternateForStreetId ? { alternateForStreetId: opts.alternateForStreetId } : {}),
    ...(opts.surveyChanceMs !== undefined ? { surveyChanceMs: opts.surveyChanceMs } : {}),
  };
}

function perception(
  visionRange: number,
  leashRadius: number,
  maxPursuitDistance: number,
  searchTimeoutMs: number,
  visionHalfAngleRad = Math.PI / 3
): EncounterPerceptionSpec {
  return { visionRange, visionHalfAngleRad, leashRadius, maxPursuitDistance, searchTimeoutMs };
}

/**
 * Glassbone 04 ("Signed in passing" · Maglev Ringline) encounter scenario fixture.
 * Covers all 6 archetypes, wait-through-patrol, maglev sightline occlusion, reverse-crossing
 * cleared-entrance surrender/reroute, gentle trial-gating, and hard surveyed alternate route.
 */
export function createGlassbone04EncounterScenario(): EncounterScenarioDef {
  const m: CampaignMissionId = 'glassbone-04';

  const breweryRoute = [
    wp(m, 'gb04_wp_a3', 'A3'),
    wp(m, 'gb04_wp_b3', 'B3', { dwellMs: 800 }),
    wp(m, 'gb04_wp_c3', 'C3', { dwellMs: 1600 }),
  ] as const;

  const westGapRoute = [
    wp(m, 'gb04_wp_b4', 'B4'),
    wp(m, 'gb04_wp_c4', 'C4', { dwellMs: 600 }),
    wp(m, 'gb04_wp_d3', 'D3', { dwellMs: 900 }),
  ] as const;

  const nightBankRoute = [
    wp(m, 'gb04_wp_e2', 'E2'),
    wp(m, 'gb04_wp_d2', 'D2', { dwellMs: 500 }),
    wp(m, 'gb04_wp_d3_nb', 'D3'),
  ] as const;

  const fountainBackAlley = [
    wp(m, 'gb04_wp_e4', 'E4'),
    wp(m, 'gb04_wp_e3', 'E3', { dwellMs: 400 }),
    wp(m, 'gb04_wp_e2_alt', 'E2'),
    wp(m, 'gb04_wp_d2_alt', 'D2'),
  ] as const;

  const maglevRoute = [
    wp(m, 'gb04_rail_c5', 'C5', { dwellMs: 1000 }),
    wp(m, 'gb04_rail_d5', 'D5'),
    wp(m, 'gb04_rail_e3', 'E3'),
    wp(m, 'gb04_rail_d3', 'D3', { dwellMs: 600 }),
    wp(m, 'gb04_rail_c2', 'C2'),
    wp(m, 'gb04_rail_b4_pass', 'B4', { dz: -8 }),
  ] as const;

  const breadCartRoute = [
    wp(m, 'gb04_cart_b2', 'B2'),
    wp(m, 'gb04_cart_c2', 'C2', { dwellMs: 400 }),
    wp(m, 'gb04_cart_d2', 'D2'),
    wp(m, 'gb04_cart_d3', 'D3', { dwellMs: 500 }),
  ] as const;

  const breadCartDetour = [
    wp(m, 'gb04_detour_b2', 'B2'),
    wp(m, 'gb04_detour_b3', 'B3'),
    wp(m, 'gb04_detour_c3', 'C3'),
    wp(m, 'gb04_detour_d3', 'D3'),
  ] as const;

  const skyPostRetreat = [wp(m, 'gb04_ret_d2', 'D2'), wp(m, 'gb04_ret_d1', 'D1'), wp(m, 'gb04_ret_e1', 'E1')] as const;

  return {
    id: 'enc:glassbone-04:maglev-ringline',
    missionId: m,
    commandId: 'glassbone',
    title: 'Signed in passing — Maglev Ringline encounters',
    defaultSeed: 34004,
    entrances: [
      ent(m, 'ent_brewery_gate', 'map_entrance', 'A3', 'st_brewery_lane'),
      ent(m, 'ent_broken_gate', 'yard_gate', 'B3', 'st_brewery_lane', { clearRadius: 6 }),
      ent(m, 'ent_parcel_arcade_post', 'guard_post', 'C3', 'st_brewery_lane'),
      ent(m, 'ent_west_gap_fence', 'building_shutter', 'B4', 'st_west_gap_approach', {
        hasShutterOrSign: true,
        defaultSignText: 'MAINTENANCE CART · CLAMPED',
        clearRadius: 5,
      }),
      ent(m, 'ent_night_bank_shutter', 'building_shutter', 'E2', 'st_night_bank_strip', {
        hasShutterOrSign: true,
        defaultSignText: 'CLOSED · NIGHT VAULT',
        clearRadius: 5,
      }),
      ent(m, 'ent_west_stop_platform', 'transit_depot', 'C5', 'st_maglev_loop'),
      ent(m, 'ent_wax_press_door', 'shopfront', 'B2', 'st_bread_cart_lane'),
      ent(m, 'ent_sky_post_exit', 'map_entrance', 'E1', 'st_night_bank_strip'),
      ent(m, 'ent_fountain_arch', 'map_entrance', 'E4', 'st_fountain_back_alley', { clearRadius: 5 }),
    ],
    streets: [
      street('st_brewery_lane', 'Brewery & Broken Gate lane', breweryRoute),
      street('st_west_gap_approach', 'West gap fence approach', westGapRoute),
      street('st_night_bank_strip', 'Night bank to Records strip', nightBankRoute),
      street('st_maglev_loop', 'Maglev ringline track', maglevRoute, { isPublicLane: true }),
      street('st_bread_cart_lane', 'Wax press bread cart lane', breadCartRoute, { isPublicLane: true }),
      street('st_fountain_back_alley', 'Fountain & North bend back alley', fountainBackAlley, {
        isAlternateRoute: true,
        alternateForStreetId: 'st_night_bank_strip',
        surveyChanceMs: 3000,
      }),
    ],
    groups: [
      {
        id: 'gb04_arcade_sentry',
        label: 'Parcel arcade mounted sentry',
        archetype: 'stationed_group',
        affiliation: 'hostile',
        unitTypes: ['droid', 'droid'],
        originEntranceId: 'ent_parcel_arcade_post',
        destinationCoord: 'C3',
        streetId: 'st_brewery_lane',
        routeWaypoints: [wp(m, 'gb04_sentry_c3', 'C3')],
        speedUnitsPerSec: 8,
        initialHeadingRad: Math.PI,
        perception: perception(14, 12, 12, 2500),
      },
      {
        id: 'gb04_brewery_guards',
        label: 'Brewery coffee-break patrol',
        archetype: 'patrol',
        affiliation: 'hostile',
        unitTypes: ['droid', 'droid'],
        originEntranceId: 'ent_brewery_gate',
        destinationCoord: 'C3',
        streetId: 'st_brewery_lane',
        routeWaypoints: breweryRoute,
        loopMode: 'ping_pong',
        speedUnitsPerSec: 12,
        dwellJitterMs: 150,
        perception: perception(14, 16, 16, 2500),
      },
      {
        id: 'gb04_debt_collectors',
        label: 'Fake maintenance cart debt collectors',
        archetype: 'conditional_reinforcement',
        affiliation: 'hostile',
        unitTypes: ['scout', 'droid'],
        originEntranceId: 'ent_west_gap_fence',
        destinationCoord: 'D3',
        streetId: 'st_west_gap_approach',
        routeWaypoints: westGapRoute,
        loopMode: 'one_way',
        speedUnitsPerSec: 11,
        initialHeadingRad: -Math.PI * 0.5,
        perception: perception(16, 18, 18, 2800),
        isFirstCompetingForce: true,
        gentleHoldUntilTrialId: 'trial:gb04_first_rehearsal_scan',
        surpriseTrigger: {
          kind: 'witnessed_evidence',
          evidenceId: 'ev_fence_clamps_lifted',
          coord: 'B4',
          x: 46,
          z: 110,
          witnessRadius: 12,
          description: 'Night crew lifts the loosened fence panel beside the fake maintenance cart.',
        },
        telegraph: {
          kind: 'shutter_latch_moving',
          entranceId: 'ent_west_gap_fence',
          leadTimeMs: 1200,
          visualCue: 'Fence clamps rattle upward and white cloth dips at West gap.',
          soundDescription: 'Metallic latch clicks twice as the fence panel rises.',
        },
        clearedByEntranceIds: ['ent_broken_gate'],
        clearedEntranceBranch: {
          outcome: 'surrender',
          summary:
            'With the rear gate behind the brewery already secured, the debt collectors drop their tags and surrender.',
          testimonyNote: 'Collectors admit Index paid for the fake maintenance cart.',
        },
        retreatPlan: {
          strengthRatioThreshold: 0.5,
          rallyEntranceId: 'ent_sky_post_exit',
          rallyCoord: 'E1',
          rallyWaypoints: skyPostRetreat,
          exitMapOnArrival: true,
        },
      },
      {
        id: 'gb04_night_bank_armored',
        label: 'Night bank armored interceptor',
        archetype: 'conditional_reinforcement',
        affiliation: 'hostile',
        unitTypes: ['tank', 'scout'],
        originEntranceId: 'ent_night_bank_shutter',
        destinationCoord: 'D3',
        streetId: 'st_night_bank_strip',
        routeWaypoints: nightBankRoute,
        loopMode: 'one_way',
        speedUnitsPerSec: 13,
        perception: perception(16, 20, 18, 3000),
        surpriseTrigger: {
          kind: 'authored_public_event',
          publicEventId: 'public:gb04_confirming_circuit_horn',
          headline: 'Confirming circuit maglev horn echoes across the Ringline.',
          soundDescription: 'Low maglev horn mixed through a vibrating metal lid.',
        },
        telegraph: {
          kind: 'shop_sign_flip',
          entranceId: 'ent_night_bank_shutter',
          leadTimeMs: 1500,
          signTextBefore: 'CLOSED · NIGHT VAULT',
          signTextAfter: 'DISPATCH ACTIVE',
          visualCue: 'Night bank brass sign flips to DISPATCH ACTIVE as shutter chains engage.',
          soundDescription: 'Heavy shutter ratchet and pneumatic latch release at Night bank.',
        },
        clearedEntranceBranch: {
          outcome: 'reroute_alternate_road',
          summary: 'With Night bank frontage secured, the armored car diverts through the Fountain back alley.',
          alternateStreetId: 'st_fountain_back_alley',
          alternateEntranceId: 'ent_fountain_arch',
          alternateWaypoints: fountainBackAlley,
        },
      },
      {
        id: 'gb04_records_clerk_escort',
        label: 'Bridge to Records escort detachment',
        archetype: 'retreat',
        affiliation: 'hostile',
        unitTypes: ['droid', 'droid'],
        originEntranceId: 'ent_night_bank_shutter',
        destinationCoord: 'D2',
        streetId: 'st_night_bank_strip',
        routeWaypoints: [wp(m, 'gb04_escort_d2', 'D2')],
        speedUnitsPerSec: 10,
        initialHeadingRad: Math.PI,
        perception: perception(12, 12, 12, 2200),
        retreatPlan: {
          strengthRatioThreshold: 0.5,
          moraleThreshold: 40,
          retreatWhenEntranceCutOff: true,
          rallyEntranceId: 'ent_sky_post_exit',
          rallyCoord: 'E1',
          rallyWaypoints: skyPostRetreat,
          exitMapOnArrival: true,
        },
      },
      {
        id: 'gb04_maglev_train',
        label: 'Maglev ringline archive train',
        archetype: 'neutral_traffic',
        affiliation: 'neutral',
        unitTypes: ['harvester'],
        originEntranceId: 'ent_west_stop_platform',
        destinationCoord: 'C5',
        streetId: 'st_maglev_loop',
        routeWaypoints: maglevRoute,
        loopMode: 'loop',
        speedUnitsPerSec: 18,
        occludesSightRadius: 6,
      },
      {
        id: 'gb04_bread_cart',
        label: 'Ghost Railway portable screen bread cart',
        archetype: 'neutral_traffic',
        affiliation: 'neutral',
        unitTypes: ['harvester'],
        originEntranceId: 'ent_wax_press_door',
        destinationCoord: 'D3',
        streetId: 'st_bread_cart_lane',
        routeWaypoints: breadCartRoute,
        combatDetourWaypoints: breadCartDetour,
        combatAvoidanceRadius: 12,
        loopMode: 'loop',
        speedUnitsPerSec: 9,
      },
      {
        id: 'gb04_roving_eye_flanker',
        label: 'Night bank second roving optical eye',
        archetype: 'bounded_alternate_route',
        affiliation: 'hostile',
        unitTypes: ['scout'],
        originEntranceId: 'ent_fountain_arch',
        destinationCoord: 'D2',
        streetId: 'st_fountain_back_alley',
        primaryStreetId: 'st_night_bank_strip',
        alternateStreetId: 'st_fountain_back_alley',
        alternateActivationMode: 'hard_after_survey',
        requiresSurveyChance: true,
        routeWaypoints: fountainBackAlley,
        loopMode: 'ping_pong',
        speedUnitsPerSec: 13,
        perception: perception(16, 18, 16, 2500),
        clearedEntranceBranch: {
          outcome: 'quiet_stretch',
          summary: 'Fountain back alley is already secured; the roving eye stands down.',
        },
      },
    ],
    trialIds: ['trial:gb04_first_rehearsal_scan'],
    testimonyIds: ['gb04:wax_sleeve', 'gb04:first_night_list', 'gb04:conveyor_height_marks', 'gb04:weigh_slip_31kg'],
    storyChoices: [
      {
        id: 'gb04:ghost_railway_ending',
        label: 'Ghost Railway fairground ticket resolution',
        options: ['buy_ticket_queue_lane', 'project_monster_credit_depot'],
      },
    ],
    retainsAllTestimonyAndChoices: true,
  };
}

/**
 * Rustborn 02 ("Roadside attractions" · Nomad Badlands) encounter scenario fixture.
 * Covers scheduled neutral tourist/freight trucks with combat reroute/pause, gentle third-engine
 * disablement & first-force trial gating, witnessed two-truck queue recovery car, cleared-entrance
 * quiet_stretch/surrender branches, and hard-mode furniture trailer second attempt up top.
 */
export function createRustborn02EncounterScenario(): EncounterScenarioDef {
  const m: CampaignMissionId = 'rustborn-02';

  const upperBendLane = [
    wp(m, 'rb02_up_a2', 'A2'),
    wp(m, 'rb02_up_b2', 'B2', { dwellMs: 500 }),
    wp(m, 'rb02_up_c2', 'C2'),
    wp(m, 'rb02_up_d2', 'D2'),
    wp(m, 'rb02_up_e3', 'E3', { dwellMs: 400 }),
    wp(m, 'rb02_up_e4', 'E4'),
  ] as const;

  const coldBypassLane = [
    wp(m, 'rb02_byp_a2', 'A2'),
    wp(m, 'rb02_byp_a3', 'A3', { dwellMs: 400 }),
    wp(m, 'rb02_byp_a4', 'A4'),
    wp(m, 'rb02_byp_d4', 'D4'),
    wp(m, 'rb02_byp_e4', 'E4'),
  ] as const;

  const repoCorridor = [
    wp(m, 'rb02_repo_e5', 'E5'),
    wp(m, 'rb02_repo_d5', 'D5', { dwellMs: 600 }),
    wp(m, 'rb02_repo_a4', 'A4', { dwellMs: 1100 }),
    wp(m, 'rb02_repo_b2', 'B2', { dwellMs: 700 }),
  ] as const;

  const highBackRoad = [
    wp(m, 'rb02_alt_e1', 'E1'),
    wp(m, 'rb02_alt_d1', 'D1', { dwellMs: 400 }),
    wp(m, 'rb02_alt_c2', 'C2'),
    wp(m, 'rb02_alt_b2', 'B2'),
  ] as const;

  const oldExitRetreat = [wp(m, 'rb02_ret_b2', 'B2'), wp(m, 'rb02_ret_d2', 'D2'), wp(m, 'rb02_ret_e2', 'E2')] as const;

  return {
    id: 'enc:rustborn-02:roadside-attractions',
    missionId: m,
    commandId: 'rustborn',
    title: 'Roadside attractions — Nomad Badlands encounters',
    defaultSeed: 34002,
    entrances: [
      ent(m, 'ent_west_turnout', 'map_entrance', 'A2', 'st_upper_bend'),
      ent(m, 'ent_east_gate', 'yard_gate', 'E4', 'st_upper_bend'),
      ent(m, 'ent_toll_cabin', 'building_shutter', 'E3', 'st_upper_bend', {
        hasShutterOrSign: true,
        defaultSignText: 'SEMAPHORE HELD',
        clearRadius: 5,
      }),
      ent(m, 'ent_tow_office', 'building_shutter', 'D5', 'st_repo_service_road', {
        hasShutterOrSign: true,
        defaultSignText: 'TOW DISPATCH · OFF DUTY',
        clearRadius: 5,
      }),
      ent(m, 'ent_collector_yard', 'yard_gate', 'E5', 'st_repo_service_road', {
        hasShutterOrSign: true,
        defaultSignText: 'COLLECTOR YARD · LOCKED',
        clearRadius: 5,
      }),
      ent(m, 'ent_back_road_north', 'map_entrance', 'E1', 'st_high_back_road', { clearRadius: 5 }),
      ent(m, 'ent_old_exit', 'map_entrance', 'E2', 'st_upper_bend'),
    ],
    streets: [
      street('st_upper_bend', 'Upper bend scenic loop', upperBendLane, { isPublicLane: true }),
      street('st_cold_bypass', 'Cold southbound bypass', coldBypassLane, { isPublicLane: true }),
      street('st_repo_service_road', 'Collector yard repo road', repoCorridor),
      street('st_high_back_road', 'High ridge back road', highBackRoad, {
        isAlternateRoute: true,
        alternateForStreetId: 'st_repo_service_road',
        surveyChanceMs: 2500,
      }),
    ],
    groups: [
      {
        id: 'rb02_toll_guards',
        label: 'Toll cabin semaphore crew',
        archetype: 'stationed_group',
        affiliation: 'hostile',
        unitTypes: ['droid', 'droid'],
        originEntranceId: 'ent_toll_cabin',
        destinationCoord: 'E3',
        streetId: 'st_upper_bend',
        routeWaypoints: [wp(m, 'rb02_toll_e3', 'E3')],
        speedUnitsPerSec: 8,
        initialHeadingRad: Math.PI,
        perception: perception(14, 12, 12, 2400),
      },
      {
        id: 'rb02_outrider_patrol',
        label: 'Road company outrider patrol',
        archetype: 'patrol',
        affiliation: 'hostile',
        unitTypes: ['scout', 'scout'],
        originEntranceId: 'ent_collector_yard',
        destinationCoord: 'B2',
        streetId: 'st_repo_service_road',
        routeWaypoints: repoCorridor,
        loopMode: 'ping_pong',
        speedUnitsPerSec: 13,
        dwellJitterMs: 120,
        perception: perception(15, 16, 16, 2500),
        isFirstCompetingForce: true,
        gentleHoldUntilTrialId: 'trial:rb02_open_board_flipped',
      },
      {
        id: 'rb02_tow_office_crane',
        label: 'Second repo crane & furniture trailer',
        archetype: 'conditional_reinforcement',
        affiliation: 'hostile',
        unitTypes: ['tank', 'scout'],
        originEntranceId: 'ent_tow_office',
        destinationCoord: 'A4',
        streetId: 'st_repo_service_road',
        routeWaypoints: [wp(m, 'rb02_crane_d5', 'D5'), wp(m, 'rb02_crane_a4', 'A4'), wp(m, 'rb02_crane_b2', 'B2')],
        loopMode: 'one_way',
        speedUnitsPerSec: 11,
        perception: perception(15, 18, 16, 2800),
        surpriseTrigger: {
          kind: 'authored_public_event',
          publicEventId: 'public:rb02_repo_whistle_2',
          headline: 'Second repo whistle sounds down the canyon.',
          soundDescription: 'Twin brass whistle blast echoing off the volcanic chimney.',
        },
        telegraph: {
          kind: 'shop_sign_flip',
          entranceId: 'ent_tow_office',
          leadTimeMs: 1400,
          signTextBefore: 'TOW DISPATCH · OFF DUTY',
          signTextAfter: 'REPO ACTIVE',
          visualCue: 'Tow office door placard flips to REPO ACTIVE and crane chain clanks.',
          soundDescription: 'Enamel placard claps against shutter frame; diesel winch primes.',
        },
        clearedEntranceBranch: {
          outcome: 'quiet_stretch',
          summary: 'Tow office bays were already cleared; the low bend stays a quiet stretch.',
        },
      },
      {
        id: 'rb02_recovery_car',
        label: 'Licensed company recovery car',
        archetype: 'conditional_reinforcement',
        affiliation: 'hostile',
        unitTypes: ['tank'],
        originEntranceId: 'ent_collector_yard',
        destinationCoord: 'A3',
        streetId: 'st_repo_service_road',
        routeWaypoints: [wp(m, 'rb02_rec_e5', 'E5'), wp(m, 'rb02_rec_d5', 'D5'), wp(m, 'rb02_rec_a3', 'A3')],
        loopMode: 'one_way',
        speedUnitsPerSec: 12,
        perception: perception(15, 18, 16, 2600),
        surpriseTrigger: {
          kind: 'witnessed_evidence',
          evidenceId: 'ev_queue_two_trucks',
          coord: 'A3',
          x: 20,
          z: 80,
          witnessRadius: 14,
          description: 'A queue of two waiting vehicles at Visitor bay draws out the licensed recovery car.',
        },
        telegraph: {
          kind: 'shutter_latch_moving',
          entranceId: 'ent_collector_yard',
          leadTimeMs: 1200,
          visualCue: 'Collector yard gate bolt slides back and amber beacon begins turning.',
          soundDescription: 'Heavy yard bolt slides clear with a dry hydraulic hiss.',
        },
        clearedByEntranceIds: ['ent_tow_office'],
        clearedEntranceBranch: {
          outcome: 'surrender',
          summary: 'With Tow office cut off first, the recovery crew surrenders its tow slip at the yard gate.',
        },
      },
      {
        id: 'rb02_toll_third_engine',
        label: 'Third repo engine at Toll cabin',
        archetype: 'conditional_reinforcement',
        affiliation: 'hostile',
        unitTypes: ['scout', 'droid'],
        originEntranceId: 'ent_toll_cabin',
        destinationCoord: 'B2',
        streetId: 'st_upper_bend',
        routeWaypoints: [wp(m, 'rb02_eng3_e3', 'E3'), wp(m, 'rb02_eng3_d2', 'D2'), wp(m, 'rb02_eng3_b2', 'B2')],
        loopMode: 'one_way',
        speedUnitsPerSec: 12,
        perception: perception(14, 16, 15, 2500),
        disabledOnDifficulties: ['gentle'],
        surpriseTrigger: {
          kind: 'authored_public_event',
          publicEventId: 'public:rb02_repo_whistle_3',
          headline: 'Third repo whistle sounds from Toll cabin.',
          soundDescription: 'Three short steam whistles over the ridge.',
        },
        telegraph: {
          kind: 'shutter_latch_moving',
          entranceId: 'ent_toll_cabin',
          leadTimeMs: 1200,
          visualCue: 'Toll cabin semaphore drops and service shutter latch slides upward.',
          soundDescription: 'Semaphore counterweight drops; garage latch clicks open.',
        },
        clearedEntranceBranch: {
          outcome: 'quiet_stretch',
          summary: 'Toll cabin bay is already secured; third repo engine stays sidelined.',
        },
      },
      {
        id: 'rb02_sign_snatcher',
        label: 'Dustbin sign repo crew',
        archetype: 'retreat',
        affiliation: 'hostile',
        unitTypes: ['droid', 'droid'],
        originEntranceId: 'ent_collector_yard',
        destinationCoord: 'B2',
        streetId: 'st_repo_service_road',
        routeWaypoints: [wp(m, 'rb02_snatch_b2', 'B2')],
        speedUnitsPerSec: 10,
        initialHeadingRad: Math.PI,
        perception: perception(13, 12, 12, 2200),
        retreatPlan: {
          strengthRatioThreshold: 0.5,
          moraleThreshold: 40,
          retreatWhenEntranceCutOff: true,
          rallyEntranceId: 'ent_old_exit',
          rallyCoord: 'E2',
          rallyWaypoints: oldExitRetreat,
          exitMapOnArrival: true,
        },
      },
      {
        id: 'rb02_paying_trucks',
        label: 'Scheduled paying turnout trucks',
        archetype: 'neutral_traffic',
        affiliation: 'neutral',
        unitTypes: ['harvester'],
        originEntranceId: 'ent_west_turnout',
        destinationCoord: 'E4',
        streetId: 'st_upper_bend',
        routeWaypoints: upperBendLane,
        combatDetourWaypoints: coldBypassLane,
        combatAvoidanceRadius: 12,
        loopMode: 'scheduled_departures',
        departureIntervalMs: 4000,
        maxDepartures: 3,
        speedUnitsPerSec: 16,
      },
      {
        id: 'rb02_hard_trailer_flank',
        label: 'Furniture trailer second attempt up top',
        archetype: 'bounded_alternate_route',
        affiliation: 'hostile',
        unitTypes: ['tank', 'scout'],
        originEntranceId: 'ent_back_road_north',
        destinationCoord: 'B2',
        streetId: 'st_high_back_road',
        primaryStreetId: 'st_repo_service_road',
        alternateStreetId: 'st_high_back_road',
        alternateActivationMode: 'hard_after_survey',
        requiresSurveyChance: true,
        routeWaypoints: highBackRoad,
        loopMode: 'one_way',
        speedUnitsPerSec: 12,
        perception: perception(15, 18, 16, 2600),
        clearedEntranceBranch: {
          outcome: 'quiet_stretch',
          summary: 'Back road crest is already held; the furniture trailer abandons the upper attempt.',
        },
      },
    ],
    trialIds: ['trial:rb02_open_board_flipped'],
    testimonyIds: [
      'rb02:souvenir_brass_spoon',
      'rb02:fog_receipt',
      'rb02:payphone_digits',
      'rb02:upside_down_house_numbers',
    ],
    storyChoices: [
      {
        id: 'rb02:lookout_photo_handover',
        label: 'Lookout painted-cutout photograph handover',
        options: ['give_print_to_pleasure_coach', 'keep_print_sunday_note'],
      },
    ],
    retainsAllTestimonyAndChoices: true,
  };
}
