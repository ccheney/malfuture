/**
 * Walkable Faction Homes, Optional Visits, Returning Favors, Archive Replay,
 * Checkpoint Reward Revocation, and Zero-Leakage Next-Battle Isolation (#342).
 *
 * Pure deterministic domain module:
 * zero DOM, storage, fs, net, engine/render, UI, factionLore, or i18n imports.
 */

import { CAMPAIGN_CATALOG, getCampaignHomeVisit, getCampaignMission } from '../catalog.js';
import { createCampaignChapterRosterFromPlans, type CampaignChapterRosterPolicy } from '../chapterRoster.js';
import {
  DEFAULT_PROFILE_TIMESTAMP_ISO,
  createFreshCampaignProfileStore,
  declineHomeVisit,
  dedupeStrings,
  isCampaignCommandId,
  listCommandHomeVisitIds,
  normalizeIsoTimestamp,
  recordHomeVisitChoice,
  recordLastFreightCard,
  recordMissionVictory,
  resolveHighestUnlockedChapterIndex,
  resolveHistoricalChapterPlans,
  resolveHomeVisitHistoricalPlans,
  revisitHomeVisit,
  type CampaignCommandProfileRecord,
  type CampaignProfileStore,
} from '../profiles.js';
import {
  CAMPAIGN_COMMAND_ORDER,
  CAMPAIGN_HOME_VISIT_UNLOCK_MISSIONS,
  CAMPAIGN_SCENARIO_SCHEMA_VERSION,
  SURVEY_GRID_COLS,
  SURVEY_GRID_ROWS,
  buildChapterPlansForMission,
  makeMissionId,
  type CampaignCatalog,
  type CampaignChapterPlans,
  type CampaignCommandId,
  type CampaignHomeId,
  type CampaignHomeVisitId,
  type CampaignHomeVisitIndex,
  type CampaignMissionId,
  type CampaignMissionIndex,
  type SurveyGridCoord,
} from '../types.js';
import {
  CAMPAIGN_HOMES_SCHEMA_VERSION,
  CAMPAIGN_HOME_STEP_MS,
  CampaignHomeError,
  DEFAULT_HOME_INTERACT_RADIUS,
  HOME_FAVOR_CATEGORY_PREFIX,
  HOME_FAVOR_FLAG_PREFIX,
  HOME_VISIT_CHOICE_FLAG_PREFIX,
  type CampaignAllDeclinedVerificationReport,
  type CampaignDeclinedRouteVerification,
  type CampaignHomeAcceptResult,
  type CampaignHomeCancelResult,
  type CampaignHomeCheckpoint,
  type CampaignHomeCommitResult,
  type CampaignHomeConversationLine,
  type CampaignHomeConversationLogEntry,
  type CampaignHomeConversationState,
  type CampaignHomeDepartOptions,
  type CampaignHomeDepartResult,
  type CampaignHomeEconomyState,
  type CampaignHomeEvent,
  type CampaignHomeEventKind,
  type CampaignHomeFavorCategory,
  type CampaignHomeFavorEffect,
  type CampaignHomeFavorLedger,
  type CampaignHomeIdleView,
  type CampaignHomeIdleViewKind,
  type CampaignHomeInvariantReport,
  type CampaignHomeInvariantViolation,
  type CampaignHomeMoveOrderInput,
  type CampaignHomeMoveResult,
  type CampaignHomeNeighborVehicleSpec,
  type CampaignHomeNeighborVehicleState,
  type CampaignHomeObservationResult,
  type CampaignHomeOutingCancelReason,
  type CampaignHomeOutingChoiceSpec,
  type CampaignHomeOutingSnapshot,
  type CampaignHomeOutingSpec,
  type CampaignHomeOutingStatus,
  type CampaignHomeOutingStepSpec,
  type CampaignHomeResidentConversationView,
  type CampaignHomeResidentSpec,
  type CampaignHomeResourceLeakAudit,
  type CampaignHomeRetryResult,
  type CampaignHomeRulesContract,
  type CampaignHomeSession,
  type CampaignHomeSessionMode,
  type CampaignHomeSessionSnapshot,
  type CampaignHomeUnitSpec,
  type CampaignHomeUnitState,
  type CampaignHomeZoneKind,
  type CampaignHomeZoneSpec,
  type CampaignNextMissionLaunchPlan,
  type CampaignWalkableHomeSpec,
  type CreateCampaignHomeSessionOptions,
} from './types.js';

export const DEFAULT_HOME_RULES: CampaignHomeRulesContract = Object.freeze({
  homeOnlyRoster: true,
  productionMenusEnabled: false,
  matchmakingEnabled: false,
  upkeepPerSec: 0,
  idleEarningsPerSec: 0,
  battleBankCarryover: false,
  directDepartureAvailable: true,
  neighborVehiclesUnlockPlans: false,
});

export const ZERO_HOME_ECONOMY: CampaignHomeEconomyState = Object.freeze({
  credits: 0,
  alloy: 0,
  powerGenerated: 0,
  powerConsumed: 0,
  upkeepAccrued: 0,
  idleEarningsAccrued: 0,
});

type Footprint = { readonly widthTiles: number; readonly heightTiles: number };

function coordToWorld(coord: SurveyGridCoord, footprint: Footprint): { readonly x: number; readonly z: number } {
  const col = SURVEY_GRID_COLS.indexOf(coord[0] as (typeof SURVEY_GRID_COLS)[number]);
  const row = SURVEY_GRID_ROWS.indexOf(coord[1] as (typeof SURVEY_GRID_ROWS)[number]);
  const x = Math.round(((col + 0.5) / 5) * footprint.widthTiles * 2);
  const z = Math.round(((row + 0.5) / 5) * footprint.heightTiles * 2);
  return { x, z };
}

function dist2D(ax: number, az: number, bx: number, bz: number): number {
  const dx = ax - bx;
  const dz = az - bz;
  return Math.sqrt(dx * dx + dz * dz);
}

type ZoneTuple = readonly [id: string, kind: CampaignHomeZoneKind, label: string, coord: SurveyGridCoord, desc: string];
type UnitTuple = readonly [
  id: number,
  callsign: string,
  unitType: string,
  role: string,
  coord: SurveyGridCoord,
  borrowed?: boolean,
];
type LineTuple = readonly [id: string, speaker: string, text: string, sound: string, durationMs: number];
type ResidentTuple = readonly [
  id: string,
  name: string,
  role: string,
  coord: SurveyGridCoord,
  lines: readonly LineTuple[],
];
type VehicleTuple = readonly [
  id: string,
  displayName: string,
  unitType: string,
  unlocksAt: CampaignMissionIndex,
  coord: SurveyGridCoord,
  note: string,
];
type StepTuple = readonly [id: string, label: string, coord: SurveyGridCoord, cue: string, optional?: boolean];

interface CompactFavorInput {
  readonly id: string;
  readonly category: CampaignHomeFavorCategory;
  readonly title: string;
  readonly summary: string;
  readonly targets: readonly CampaignMissionIndex[];
  readonly routeId?: string;
  readonly coord?: SurveyGridCoord;
  readonly objectKind?: string;
  readonly letterText?: string;
  readonly sceneCue?: string;
}

interface CompactChoiceInput {
  readonly id: string;
  readonly label: string;
  readonly summary: string;
  readonly endingTranscript: string;
  readonly soundDescription: string;
  readonly favors: readonly CompactFavorInput[];
  readonly storyFlags: Readonly<Record<string, boolean | string | number>>;
  readonly archiveItemIds?: readonly string[];
}

interface CompactOutingInput {
  readonly visitIndex: CampaignHomeVisitIndex;
  readonly sceneryShift: string;
  readonly detachment: readonly UnitTuple[];
  readonly steps: readonly StepTuple[];
  readonly choices: readonly CompactChoiceInput[];
  readonly declinedFallbackSummary: string;
}

interface CompactHomeInput {
  readonly zones: readonly ZoneTuple[];
  readonly residents: readonly ResidentTuple[];
  readonly neighborVehicles: readonly VehicleTuple[];
  readonly idleDetachment: readonly UnitTuple[];
  readonly publicLineByVisit: Readonly<Record<CampaignHomeVisitIndex, string>>;
  readonly postFractureDescription: string;
  readonly postFractureEpilogueDetail: string;
  readonly outings: readonly [CompactOutingInput, CompactOutingInput, CompactOutingInput];
}

function buildZones(tuples: readonly ZoneTuple[], fp: Footprint): readonly CampaignHomeZoneSpec[] {
  return Object.freeze(
    tuples.map(([id, kind, label, coord, description]) => {
      const p = coordToWorld(coord, fp);
      return Object.freeze({
        id,
        kind,
        label,
        coord,
        x: p.x,
        z: p.z,
        interactRadius: DEFAULT_HOME_INTERACT_RADIUS,
        description,
      });
    })
  );
}

function buildUnits(tuples: readonly UnitTuple[], fp: Footprint): readonly CampaignHomeUnitSpec[] {
  return Object.freeze(
    tuples.map(([id, callsign, unitType, role, coord, borrowed]) => {
      const p = coordToWorld(coord, fp);
      return Object.freeze({
        id,
        callsign,
        unitType,
        role,
        coord,
        x: p.x,
        z: p.z,
        homeIssuedOnly: true as const,
        borrowedFromLaterChapter: Boolean(borrowed),
      });
    })
  );
}

function buildResidents(tuples: readonly ResidentTuple[], fp: Footprint): readonly CampaignHomeResidentSpec[] {
  return Object.freeze(
    tuples.map(([id, name, role, coord, lines]) => {
      const p = coordToWorld(coord, fp);
      return Object.freeze({
        id,
        name,
        role,
        coord,
        x: p.x,
        z: p.z,
        dialogueLines: Object.freeze(
          lines.map(([lid, speaker, verbatimText, soundDescription, durationMs]): CampaignHomeConversationLine =>
            Object.freeze({ id: lid, speaker, verbatimText, soundDescription, durationMs })
          )
        ),
      });
    })
  );
}

function buildNeighborVehicles(
  tuples: readonly VehicleTuple[],
  fp: Footprint
): readonly CampaignHomeNeighborVehicleSpec[] {
  return Object.freeze(
    tuples.map(([id, displayName, unitType, unlocksAtMissionIndex, coord, observationText]) => {
      const p = coordToWorld(coord, fp);
      return Object.freeze({
        id,
        displayName,
        unitType,
        unlocksAtMissionIndex,
        coord,
        x: p.x,
        z: p.z,
        observationText,
        grantsProductionPlan: false as const,
      });
    })
  );
}

function buildOuting(commandId: CampaignCommandId, fp: Footprint, input: CompactOutingInput): CampaignHomeOutingSpec {
  const catalogHome = CAMPAIGN_CATALOG.commands[commandId].home;
  const visitDef = catalogHome.visits[input.visitIndex - 1];
  const historicalChapterIndex = CAMPAIGN_HOME_VISIT_UNLOCK_MISSIONS[input.visitIndex - 1];
  const nextMissionId = makeMissionId(commandId, (historicalChapterIndex + 1) as CampaignMissionIndex);
  const steps: CampaignHomeOutingStepSpec[] = input.steps.map(([id, label, coord, physicalCue, optional]) => {
    const p = coordToWorld(coord, fp);
    return Object.freeze({
      id,
      label,
      coord,
      x: p.x,
      z: p.z,
      physicalCue,
      ...(optional ? { optional: true } : {}),
    });
  });

  const choices: CampaignHomeOutingChoiceSpec[] = input.choices.map((c) => {
    const effects: CampaignHomeFavorEffect[] = c.favors.map((f) =>
      Object.freeze({
        id: f.id,
        commandId,
        visitId: visitDef.id,
        choiceId: c.id,
        category: f.category,
        rewardId: `${visitDef.id}:reward:${f.id}`,
        title: f.title,
        summary: f.summary,
        targetMissionIds: Object.freeze(f.targets.map((idx) => makeMissionId(commandId, idx))),
        ...(f.routeId ? { routeId: f.routeId } : {}),
        ...(f.coord ? { coord: f.coord } : {}),
        ...(f.objectKind ? { objectKind: f.objectKind } : {}),
        ...(f.letterText ? { letterText: f.letterText } : {}),
        ...(f.sceneCue ? { sceneCue: f.sceneCue } : {}),
      })
    );
    return Object.freeze({
      id: c.id,
      label: c.label,
      summary: c.summary,
      endingTranscript: c.endingTranscript,
      soundDescription: c.soundDescription,
      effects: Object.freeze(effects),
      storyFlags: Object.freeze({ ...c.storyFlags }),
      ...(c.archiveItemIds ? { archiveItemIds: Object.freeze([...c.archiveItemIds]) } : {}),
    });
  });

  return Object.freeze({
    visitId: visitDef.id,
    commandId,
    homeId: catalogHome.id,
    visitIndex: input.visitIndex,
    title: visitDef.title,
    unlockedAfterMissionId: visitDef.unlockedAfterMissionId,
    historicalChapterIndex,
    nextMissionId,
    visitFavorRewardId: `${visitDef.id}:favor`,
    physicalRule: visitDef.physicalRule,
    sceneryShift: input.sceneryShift,
    detachment: buildUnits(input.detachment, fp),
    steps: Object.freeze(steps),
    choices: Object.freeze(choices),
    declinedFallbackSummary: input.declinedFallbackSummary,
  });
}

function buildWalkableHome(commandId: CampaignCommandId, input: CompactHomeInput): CampaignWalkableHomeSpec {
  const home = CAMPAIGN_CATALOG.commands[commandId].home;
  const fp = home.footprint;
  return Object.freeze({
    homeId: home.id,
    commandId,
    title: home.title,
    sourceSheet: home.sourceSheet,
    footprint: fp,
    fixedLandmarks: home.fixedLandmarks,
    zones: buildZones(input.zones, fp),
    residents: buildResidents(input.residents, fp),
    parkedNeighborVehicles: buildNeighborVehicles(input.neighborVehicles, fp),
    idleDetachment: buildUnits(input.idleDetachment, fp),
    publicLineByVisit: Object.freeze({ ...input.publicLineByVisit }),
    postFractureDescription: input.postFractureDescription,
    postFractureEpilogueDetail: input.postFractureEpilogueDetail,
    outings: Object.freeze([
      buildOuting(commandId, fp, input.outings[0]),
      buildOuting(commandId, fp, input.outings[1]),
      buildOuting(commandId, fp, input.outings[2]),
    ]) as readonly [CampaignHomeOutingSpec, CampaignHomeOutingSpec, CampaignHomeOutingSpec],
  });
}

// ============================================================================
// All 5 Walkable Faction Homes & 15 Optional Visits (from docs/campaign/operations/*/home.md)
// ============================================================================

const IRONBLOOM_HOME_SPEC = buildWalkableHome('ironbloom', {
  zones: [
    [
      'ib-departure-bay',
      'departure_bay',
      'Freight lift',
      'C1',
      'Depart straight to the next mission briefing anytime.',
    ],
    ['ib-job-gate', 'job_accept_spot', 'Open gate chevrons', 'D3', 'Follow the painted chevrons to accept an outing.'],
    ['ib-roster-board', 'roster_board', 'Blue time rack', 'B2', 'Touch the time rack to hear the latest shift roll.'],
    [
      'ib-public-line',
      'public_line',
      'Tram steps and alley laundry',
      'E3',
      'Neighborhood shifts turn over below the slats.',
    ],
    ['ib-tomorrows-work', 'tomorrows_work', 'Enamel kiln window', 'C2', 'Narrow sky view overlooking tomorrow’s yard.'],
  ],
  residents: [
    [
      'ib-clerk',
      'Time Office Clerk',
      'Shift clerk',
      'B3',
      [
        [
          'ib-clerk-1',
          'Clerk',
          'Same felt hat just went through the lane for the third time.',
          'Distant tractor horn and brass clock chime.',
          2200,
        ],
        [
          'ib-clerk-2',
          'Clerk',
          'My bus leaves in five minutes, and Dispatch forgot to advance the dial.',
          'Paper punch ticking steadily behind glass.',
          2400,
        ],
      ],
    ],
    [
      'ib-tack',
      'Tack',
      'Foundry kettle hand',
      'A3',
      [
        [
          'ib-tack-1',
          'Tack',
          'Walk under the hopper chair once and hear the floor slats ring.',
          'Hollow iron boom beneath the elevated hut.',
          2000,
        ],
        [
          'ib-tack-2',
          'Tack',
          'Four working machines make a cleaner march than any brass band.',
          'Kettle whistling softly beside the cold baths.',
          2200,
        ],
      ],
    ],
  ],
  neighborVehicles: [
    [
      'ib-neighbor-towrig',
      'Neighbor Union Crane-Hauler',
      'towrig',
      6,
      'E2',
      'Parked in the lower lane; observable without teaching production early.',
    ],
    [
      'ib-neighbor-tank',
      'Parked Tread-Mule Chassis',
      'tank',
      3,
      'A4',
      'Shift hauler resting by the canteen; never unlocks factory blueprints early.',
    ],
  ],
  idleDetachment: [[101, 'Yard Striker #1', 'droid', 'Peaceful yard walker', 'C3']],
  publicLineByVisit: {
    1: 'Baggage tractors roll south beneath the floor slats past the espalier fruit tree toward the laundry alley.',
    2: 'Venn’s board seal locks the ticket glass while canceled shift strips blow out into the alley.',
    3: 'Workers pack the yard steps beside the empty ore cart ahead of the great factory doors opening.',
  },
  postFractureDescription:
    'A scratch crosses the view and the time office stands on two legs; over radio another district runs the clock punch.',
  postFractureEpilogueDetail:
    'The empty metal rectangle inside the fruit tree branches now holds the brass plate reading Apricot Street.',
  outings: [
    {
      visitIndex: 1,
      sceneryShift: 'Morning shift turnover with the baggage tractor looping past the enamel kiln.',
      detachment: [
        [111, 'K-9 Striker A', 'droid', 'Request-plate walker', 'C3'],
        [112, 'K-9 Striker B', 'droid', 'Tractor flanker', 'C4'],
      ],
      steps: [
        [
          'stop-tractor-ramp',
          'Hold the service ramp request plate as the white light glows',
          'D2',
          'Leave lane open or trail ash moths to the kiln',
        ],
        [
          'inspect-hat-stitch',
          'Check the triple-stamped brass number and stitched note inside the hat',
          'E3',
          'Matches scratches along the alley laundry rack',
        ],
      ],
      choices: [
        {
          id: 'return-to-clerk',
          label: 'Return the hat to the clerk',
          summary:
            'Clerk catches her bus; at dawn the kiln press wears a folded newspaper while the thieves’ copper engine survives.',
          endingTranscript:
            'The clerk catches the bus with the brass-numbered felt hat; by dawn the kiln press wears a neatly folded newspaper.',
          soundDescription: 'Bus doors fold shut; distant kiln press stamps once with dry paper rustle.',
          favors: [
            {
              id: 'ib-v1-scene-clerk-hat',
              category: 'alternative_scene',
              title: 'Newspaper on the kiln press',
              summary: 'Opening shot of the casting beds shows a folded newspaper perched on the flywheel guard.',
              targets: [2],
              sceneCue: 'casting-beds-opening:folded-newspaper-hat',
            },
            {
              id: 'ib-v1-letter-em-stitch',
              category: 'letter',
              title: 'Em’s stitched hatband note',
              summary: 'Note stitched inside the duty hat from Year 3.',
              targets: [2],
              letterText: 'If stolen, dear thief, collect my pay as well. I hate to see a job half done. — Em',
            },
            {
              id: 'ib-v1-obj-brass-hat-tag',
              category: 'carried_object',
              title: 'Triple-stamped duty brass tag',
              summary: 'Clerk’s old brass number stamped over two earlier duty holders.',
              targets: [2],
              objectKind: 'brass_duty_tag',
            },
          ],
          storyFlags: { 'ironbloom.hat_recipient': 'return-to-clerk', 'ironbloom.copper_engine_saved': true },
          archiveItemIds: ['home:ironbloom-v1:em-stitch-note'],
        },
        {
          id: 'press-hook',
          label: 'Hang the hat on the kiln press hook',
          summary: 'Scrap thieves flee leaving boots on the wrong side of the fence and an invoice tomorrow.',
          endingTranscript:
            'The big press extends an impossibly small hook; the scrap thieves drop their boots and bolt across the fence.',
          soundDescription: 'Heavy hydraulic hiss followed by a delicate metal click and running boots.',
          favors: [
            {
              id: 'ib-v1-scene-press-hat',
              category: 'alternative_scene',
              title: 'Felt hat on the flywheel guard',
              summary: 'Opening shot of the casting beds shows the felt hat hung squarely on the press hook.',
              targets: [2],
              sceneCue: 'casting-beds-opening:press-hook-hat',
            },
            {
              id: 'ib-v1-obj-thief-boots',
              category: 'carried_object',
              title: 'Abandoned work boots and invoice',
              summary: 'Left on the wrong side of the fence by fleeing copper thieves.',
              targets: [2],
              objectKind: 'work_boots',
            },
            {
              id: 'ib-v1-letter-em-stitch-press',
              category: 'letter',
              title: 'Em’s stitched hatband note',
              summary: 'Note stitched inside the duty hat recovered at the kiln.',
              targets: [2],
              letterText: 'If stolen, dear thief, collect my pay as well. I hate to see a job half done. — Em',
            },
          ],
          storyFlags: { 'ironbloom.hat_recipient': 'press-hook', 'ironbloom.boot_invoice_pending': true },
          archiveItemIds: ['home:ironbloom-v1:em-stitch-note'],
        },
        {
          id: 'canteen-singer',
          label: 'Bring the hat to the canteen singer',
          summary: 'The singer crowns a stool and performs the ballad of the man whose wife bought him a bus.',
          endingTranscript:
            'The canteen singer sets the felt hat on a stool and sings through the whole shift change without dropping a beat.',
          soundDescription: 'Warm alto vocal over clinking soup bowls and slow yard rain.',
          favors: [
            {
              id: 'ib-v1-scene-singer-hat',
              category: 'alternative_scene',
              title: 'Canteen ribbon on the duty hat',
              summary: 'Opening shot of the casting beds shows the canteen singer’s hatband ribbon.',
              targets: [2],
              sceneCue: 'casting-beds-opening:canteen-singer-hat',
            },
            {
              id: 'ib-v1-letter-em-stitch-singer',
              category: 'letter',
              title: 'Em’s stitched hatband note',
              summary: 'Stitched duty-hat lining note copied at the canteen.',
              targets: [2],
              letterText: 'If stolen, dear thief, collect my pay as well. I hate to see a job half done. — Em',
            },
          ],
          storyFlags: { 'ironbloom.hat_recipient': 'canteen-singer' },
          archiveItemIds: ['home:ironbloom-v1:em-stitch-note'],
        },
      ],
      declinedFallbackSummary: 'Departed straight for Number Two Works without chasing the baggage tractor.',
    },
    {
      visitIndex: 2,
      sceneryShift: 'Sealed ticket glass filling with punched shift cards while broom guards patrol the alley.',
      detachment: [
        [121, 'Arc-Welder Spider', 'engineer', 'Handwheel and grate specialist', 'B3'],
        [122, 'Deputized K-9 East', 'droid', 'East junction runner', 'D3'],
        [123, 'Deputized K-9 West', 'droid', 'West junction runner', 'B4'],
      ],
      steps: [
        [
          'anchor-hopper-chair',
          'Push the hopper chair over the counterweight grate',
          'C3',
          'Holds the crank steady against the paper eruption',
        ],
        [
          'catch-punched-strips',
          'Catch Ibis’s strip and the factory-cat slip before the brooms reach the incinerator',
          'E3',
          'Two arms of the alley junction',
        ],
      ],
      choices: [
        {
          id: 'recruit-ibis-orange-stair',
          label: 'Retrieve Ibis’s strip and bring her aboard',
          summary: 'Clerk sells a proxy-marked ticket; Ibis paints an arrow to the orange stair service entrance.',
          endingTranscript:
            'The glass unseals in a tide of tickets; Ibis pockets her mill strip and promises the orange stair entrance.',
          soundDescription: 'Rushing avalanche of punched cardstock and the crisp snap of an opening brass latch.',
          favors: [
            {
              id: 'ib-v2-route-orange-stair',
              category: 'favored_route',
              title: 'Orange stair service arrow',
              summary: 'First painted hand at the cafe includes Ibis’s arrow straight to the orange stair.',
              targets: [5],
              routeId: 'ironbloom-05:orange-stair-entrance',
              coord: 'B2',
            },
            {
              id: 'ib-v2-obj-proxy-ticket',
              category: 'carried_object',
              title: 'Proxy-marked shift ticket and brass dish',
              summary: 'Proxy stroke appears on the booth form in mission five; cat slip buys back the brass dish.',
              targets: [5],
              objectKind: 'proxy_ticket',
            },
            {
              id: 'ib-v2-letter-attendance-medals',
              category: 'letter',
              title: 'Perfect-attendance medal ledger',
              summary: 'Case of medals addressed to workers docked for attending the ceremony.',
              targets: [5],
              letterText:
                'Prize medals for perfect attendance, still addressed to shift hands docked for ceremony hours.',
            },
          ],
          storyFlags: { 'ironbloom.ibis_recruited': true, 'ironbloom.proxy_mark_known': true },
          archiveItemIds: ['home:ironbloom-v2:attendance-medal-case'],
        },
        {
          id: 'skip-ibis',
          label: 'Unseal the clerk’s window without recruiting Ibis',
          summary:
            'Clerk draws the proxy stroke on your ticket; a waiting worker notices the painted hand at the cafe.',
          endingTranscript:
            'The clerk slides out one fresh ticket marked with the proxy stroke while the alley sweepers clear the rest.',
          soundDescription: 'Ticket punch clacks once through glass.',
          favors: [
            {
              id: 'ib-v2-obj-proxy-ticket-only',
              category: 'carried_object',
              title: 'Proxy-marked shift ticket',
              summary: 'Proxy stroke appears on the form in the engineer’s booth in mission five.',
              targets: [5],
              objectKind: 'proxy_ticket',
            },
            {
              id: 'ib-v2-scene-waiting-worker',
              category: 'alternative_scene',
              title: 'Waiting worker spots the painted hand',
              summary: 'Without Ibis, a waiting worker notices the painted hand at the cafe.',
              targets: [5],
              sceneCue: 'ironbloom-05:cafe-hand-waiting-worker',
            },
          ],
          storyFlags: { 'ironbloom.ibis_recruited': false, 'ironbloom.proxy_mark_known': true },
        },
      ],
      declinedFallbackSummary: 'Departed straight for the mill without unsealing the ticket window.',
    },
    {
      visitIndex: 3,
      sceneryShift: 'Full yard of foundry workers around the four ore-cart rhythm plates before the final march.',
      detachment: [
        [131, 'Kiln Shutter Striker', 'droid', 'Kiln shutter percussion', 'C2'],
        [132, 'Clock Punch Striker', 'droid', 'Clock punch percussion', 'B2'],
      ],
      steps: [
        [
          'layer-three-stations',
          'Step on the ore-cart plates to cue shutter, clock punch, and Tack’s kettle',
          'C4',
          'Every sound leaves a visible shape in the steam',
        ],
        [
          'wake-venn-mimic',
          'Start the shutter early to fold the alley chairs and uncover the hidden work boots',
          'D2',
          'Reveals the official memorial-plate invitation',
          true,
        ],
      ],
      choices: [
        {
          id: 'complete-3-station-loop-and-invite',
          label: 'Record the three-station phrase with the lodging invitation',
          summary:
            'Great factory doors open to your recorded industrial phrase while the lodging-house voter stands beside you.',
          endingTranscript:
            'Kiln shutter, clock punch, and kettle lock into one steam-shaped refrain; the lodging-house man takes his place at the gate.',
          soundDescription: 'Three-part mechanical ostinato rising in steam blasts over cheers.',
          favors: [
            {
              id: 'ib-v3-scene-band-doors',
              category: 'alternative_scene',
              title: 'Three-station phrase at the great doors',
              summary: 'Recorded three-station rhythm plays when the great factory doors open in Walk the line.',
              targets: [8],
              sceneCue: 'ironbloom-08:great-doors-recorded-phrase',
            },
            {
              id: 'ib-v3-letter-lodging-invite',
              category: 'letter',
              title: 'Lodging-house memorial-plate invitation',
              summary: 'Official invitation tucked inside forgotten work boots beneath the folded chairs.',
              targets: [8],
              letterText:
                'Official delegate pass for the memorial plate vote, kept dry inside a pair of foundry work boots.',
            },
            {
              id: 'ib-v3-obj-punched-phrase-card',
              category: 'carried_object',
              title: 'Clock-punch arrangement strip',
              summary: 'Permanent copy of the completed three-station arrangement kept on the punch.',
              targets: [8],
              objectKind: 'punched_phrase_card',
            },
          ],
          storyFlags: { 'ironbloom.band_phrase_recorded': true, 'ironbloom.lodging_voter_present': true },
          archiveItemIds: ['home:ironbloom-v3:lodging-invitation'],
        },
        {
          id: 'unadorned-knocking',
          label: 'Leave halfway through with unadorned knocking',
          summary: 'Thirty foundry hands knock steadily on steel plates as the great factory doors part.',
          endingTranscript: 'The ore cart coasts home early; thirty hands answer on bare steel plates instead.',
          soundDescription: 'Thirty measured knocks ringing across cold rolled steel.',
          favors: [
            {
              id: 'ib-v3-scene-steel-knocking',
              category: 'alternative_scene',
              title: 'Thirty people knocking on steel',
              summary: 'Great factory doors open to bare steel knocking in Walk the line.',
              targets: [8],
              sceneCue: 'ironbloom-08:great-doors-steel-knocking',
            },
          ],
          storyFlags: { 'ironbloom.band_phrase_recorded': false, 'ironbloom.lodging_voter_present': false },
        },
      ],
      declinedFallbackSummary: 'Departed straight for Walk the line without rehearsing the departure phrase.',
    },
  ],
});

const GLASSBONE_HOME_SPEC = buildWalkableHome('glassbone', {
  zones: [
    [
      'gb-departure-bay',
      'departure_bay',
      'Tram terminus timetable',
      'A3',
      'Stand beneath the timetable to depart to the next briefing.',
    ],
    [
      'gb-job-chute',
      'job_accept_spot',
      'Rain-fed letter chute',
      'C2',
      'Stand beneath the letter chute to accept a dead-letter outing.',
    ],
    [
      'gb-roster-board',
      'roster_board',
      'Mail-stack chair',
      'B3',
      'Inspect the growing stack of accumulated mail and standing plans.',
    ],
    [
      'gb-public-line',
      'public_line',
      'Public stair and tenement window',
      'C4',
      'Stand by a window to hear Garment Ward going about its day.',
    ],
    [
      'gb-tomorrows-work',
      'tomorrows_work',
      'South lane storefronts',
      'C5',
      'Changing storefronts looking toward tomorrow’s street.',
    ],
  ],
  residents: [
    [
      'gb-pell',
      'Pell',
      'Platform dispatch partner',
      'A3',
      [
        [
          'gb-pell-1',
          'Pell',
          'Sit close enough and you can read the dings on my back through your chair.',
          'Hot steam press hissing downstairs.',
          2100,
        ],
        [
          'gb-pell-2',
          'Pell',
          'Leave the last storage box sealed. We already know who signed for it.',
          'Rain tapping on tiled eaves.',
          2300,
        ],
      ],
    ],
    [
      'gb-ironer',
      'Pressing-Room Attendant',
      'Downstairs shopkeeper',
      'D3',
      [
        [
          'gb-ironer-1',
          'Attendant',
          'Mind the drying sheets on the mast; the wind swings all three aerials.',
          'Wet shirt hissing under a hot iron press.',
          2000,
        ],
      ],
    ],
  ],
  neighborVehicles: [
    [
      'gb-neighbor-skimmer',
      'Parked Garment-Ward Shard Skimmer',
      'skimmer',
      6,
      'E2',
      'Neighbor’s skimmer docked near the mast; never unlocks skimmer production early.',
    ],
    [
      'gb-neighbor-nullstalker',
      'Distant Halo Null-Stalker Hull',
      'empwalker',
      7,
      'E5',
      'Silhouette across the skybridge; observing it never unlocks chapter-seven plans.',
    ],
  ],
  idleDetachment: [[201, 'Office Delta-Bike', 'scout', 'Courier bike', 'B3']],
  publicLineByVisit: {
    1: 'Drying bedsheets billow across the piano-teacher sign above the tiled public stair.',
    2: 'Brass maker plaques glint along four canal staircases while starch steams from the pressing drain.',
    3: 'The south lane opens into a blank projection apron before the directory strikes its errant streets.',
  },
  postFractureDescription: 'Pell’s chair sits alone at the far end of the tram platform; the mail stack stops growing.',
  postFractureEpilogueDetail: 'The empty seat inside the dead-letter office remains empty in every collected account.',
  outings: [
    {
      visitIndex: 1,
      sceneryShift: 'Two swinging aerials over the fallen seven-story radio mast and the narrow boardinghouse doorway.',
      detachment: [
        [211, 'Loaded Delta-Bike', 'scout', 'Envelope carrier', 'C2'],
        [212, 'Spare Delta-Bike', 'scout', 'Drying-mat counterweight', 'B3'],
      ],
      steps: [
        [
          'stabilize-drying-mats',
          'Hold the spare bike on the drying mats to still the swinging mast aerials',
          'E3',
          'Keeps the wide paper corners uncreased',
        ],
        [
          'lower-ear-model',
          'Lower the paper ear model between the upstairs and downstairs windows on a ribbon',
          'C5',
          'Lets the two children speak through the floor',
        ],
      ],
      choices: [
        {
          id: 'over-mast-uncreased',
          label: 'Take the fallen mast route uncreased',
          summary: 'Clean envelope exposes Chrome Optics’ corner signature; children craft bottletop shapes for Rill.',
          endingTranscript:
            'The envelope arrives without a single crease; in the corner a tiny signature names Chrome Optics.',
          soundDescription: 'Crisp uncreased paper unfolding over steady Garment Ward rain.',
          favors: [
            {
              id: 'gb-v1-route-mast-clean',
              category: 'favored_route',
              title: 'Children’s bottletop markers for Rill',
              summary: 'Bottletop markers guide Rill’s pharmacy shift in Night pharmacy.',
              targets: [2],
              routeId: 'glassbone-02:rill-bottletop-markers',
              coord: 'C4',
            },
            {
              id: 'gb-v1-letter-chrome-optics',
              category: 'letter',
              title: 'Chrome Optics corner signature',
              summary: 'Tiny maker’s signature naming Chrome Optics on the first ear diagrams.',
              targets: [2],
              letterText: 'Corner mark: Chrome Optics — acoustic ear assembly, Garment Ward.',
            },
            {
              id: 'gb-v1-obj-ear-model',
              category: 'carried_object',
              title: 'Ribbon-lowered paper ear model',
              summary: 'Elaborate uncreased model of the inner human ear.',
              targets: [2],
              objectKind: 'paper_ear_model',
            },
          ],
          storyFlags: { 'glassbone.envelope_uncreased': true, 'glassbone.chrome_optics_known': true },
          archiveItemIds: ['home:glassbone-v1:chrome-optics-signature'],
        },
        {
          id: 'boardinghouse-creased',
          label: 'Take the short boardinghouse passage',
          summary: 'Doorway folds two crisp triangular corners; children still craft bottletop shapes for Rill.',
          endingTranscript:
            'Two neat triangular creases fold along the wide margin, and the upstairs child finishes the ear anyway.',
          soundDescription: 'Soft double paper fold and muffled laughter through floorboards.',
          favors: [
            {
              id: 'gb-v1-obj-creased-bottletops',
              category: 'carried_object',
              title: 'Bottletop shapes for Rill',
              summary: 'Handmade bottletop signals delivered for the next pharmacy shift.',
              targets: [2],
              objectKind: 'bottletop_shapes',
            },
            {
              id: 'gb-v1-scene-creased-ear',
              category: 'alternative_scene',
              title: 'Creased corner hides maker mark',
              summary: 'Children whisper down the ribbon while the corner signature stays folded away.',
              targets: [2],
              sceneCue: 'glassbone-02:creased-envelope-ear',
            },
          ],
          storyFlags: { 'glassbone.envelope_uncreased': false, 'glassbone.chrome_optics_known': false },
        },
      ],
      declinedFallbackSummary: 'Departed straight for Night pharmacy without delivering the wide envelope.',
    },
    {
      visitIndex: 2,
      sceneryShift: 'Four canal staircases wearing competing brass plaques under apartment windows.',
      detachment: [
        [221, 'Street Shard Skimmer', 'skimmer', 'Envelope bearer', 'C4', true],
        [222, 'Mast Lookout Skimmer', 'skimmer', 'Upper-window spotter', 'E3', true],
      ],
      steps: [
        [
          'match-plaque-and-window',
          'Pair the brass staircase plaque with the upper-window weather vane and parrot clues',
          'E3',
          'Same family moved three times with older plaques',
        ],
        [
          'tow-starch-collector',
          'Tow the starch-slipped rent collector free on a clothesline',
          'D3',
          'Reveals the staircase owes interest to the public',
          true,
        ],
      ],
      choices: [
        {
          id: 'pay-stair-lamp-lit',
          label: 'Leave the interest check in the largest shoe and imprint the box',
          summary: 'Interest check pays for a street lamp at the south end of mission five’s capsule row.',
          endingTranscript:
            'The steps rise to reveal the blackout storage boxes; Pell recognizes your name and politely leaves the last box closed.',
          soundDescription: 'Stone steps creaking upward over wet brass and quiet rain.',
          favors: [
            {
              id: 'gb-v2-route-capsule-lamp',
              category: 'favored_route',
              title: 'South capsule-row street lamp',
              summary: 'Lit landmark lets an isolated volunteer follow a familiar light home in Side effects.',
              targets: [5],
              routeId: 'glassbone-05:south-capsule-lamp',
              coord: 'C5',
            },
            {
              id: 'gb-v2-obj-blackout-imprint',
              category: 'carried_object',
              title: 'Blackout storage-box imprint',
              summary: 'Office wax imprint taken from the rising staircase boxes.',
              targets: [5],
              objectKind: 'blackout_imprint',
            },
            {
              id: 'gb-v2-letter-interest-check',
              category: 'letter',
              title: 'Accrued staircase interest check',
              summary: 'Public remittance paid back to the last functioning canal staircase.',
              targets: [5],
              letterText: 'Pay to the bearer: accrued interest on the last public canal staircase.',
            },
          ],
          storyFlags: { 'glassbone.capsule_lamp_lit': true },
          archiveItemIds: ['home:glassbone-v2:staircase-interest-check'],
        },
        {
          id: 'towed-collector-and-paid',
          label: 'Rescue the rent collector and pay the staircase check',
          summary: 'Collector confesses the staircase debt fight; south capsule-row lamp lights for mission five.',
          endingTranscript:
            'Dripping hot starch from the clothesline tow, the collector admits the public has been billing the steps for years.',
          soundDescription: 'Clothesline pulley whining and wet starch splashing into the drain.',
          favors: [
            {
              id: 'gb-v2-route-capsule-lamp-towed',
              category: 'favored_route',
              title: 'South capsule-row street lamp',
              summary: 'Lit landmark guides lost volunteers home in Side effects.',
              targets: [5],
              routeId: 'glassbone-05:south-capsule-lamp',
              coord: 'C5',
            },
            {
              id: 'gb-v2-letter-debtor-confession',
              category: 'letter',
              title: 'Rent collector’s staircase ledger',
              summary: 'Embarrassing account of how the public ended up charging the staircase.',
              targets: [5],
              letterText: 'Starch-stained ledger noting public toll assessments levied against the canal steps.',
            },
          ],
          storyFlags: { 'glassbone.capsule_lamp_lit': true, 'glassbone.collector_rescued': true },
          archiveItemIds: ['home:glassbone-v2:collector-ledger'],
        },
      ],
      declinedFallbackSummary: 'Departed straight for Side effects without settling the staircase interest check.',
    },
    {
      visitIndex: 3,
      sceneryShift: 'Five chalk rectangles across the blank south apron illuminated by a slide projector.',
      detachment: [
        [231, 'Projector Bike North', 'scout', 'Chalk-rectangle placer', 'B5'],
        [232, 'Projector Bike South', 'scout', 'Adjacent storefront placer', 'D5'],
      ],
      steps: [
        [
          'align-three-minute-walk',
          'Arrange fish seller, dog rail, dry cleaner awning, and lift across the chalk rectangles',
          'C5',
          'Silhouette tests every arrangement live',
        ],
        [
          'show-both-working-streets',
          'Demonstrate both the tram-dog street and the quiet back-alley route',
          'D5',
          'Resident slips the small brown dog into the alley',
          true,
        ],
      ],
      choices: [
        {
          id: 'dog-in-back-alley',
          label: 'Show both working streets so the brown dog stays on the corner',
          summary: 'Small brown dog silhouette stays on the outdoor pavement screen for crowds waiting on the lift.',
          endingTranscript:
            'In the morning light a small brown dog still waits on the corner in the rain as theater lights dim overhead.',
          soundDescription: 'Projector fan humming softly over gentle rain and distant tram bells.',
          favors: [
            {
              id: 'gb-v3-scene-brown-dog',
              category: 'alternative_scene',
              title: 'Brown dog on the outdoor pavement screen',
              summary: 'Office lets the silhouette stay as the outdoor screen during the final street corrections.',
              targets: [8],
              sceneCue: 'glassbone-08:outdoor-screen-brown-dog',
            },
            {
              id: 'gb-v3-obj-transparency-box',
              category: 'carried_object',
              title: 'Shoebox of Garment Ward transparencies',
              summary: 'Hand-labeled slides from the resident’s three-minute walk to work.',
              targets: [8],
              objectKind: 'transparency_box',
            },
          ],
          storyFlags: { 'glassbone.outdoor_screen_dog': true },
          archiveItemIds: ['home:glassbone-v3:three-minute-slides'],
        },
        {
          id: 'back-alley-only',
          label: 'Keep the solitary back-alley projection',
          summary: 'The woman’s quiet turn away from the lift stays projected on the blank wall until dawn.',
          endingTranscript: 'She keeps the back-alley strip where her shadow stops short of the freight lift.',
          soundDescription: 'Single slide carousel click in quiet drizzle.',
          favors: [
            {
              id: 'gb-v3-scene-quiet-alley',
              category: 'alternative_scene',
              title: 'Back-alley turn before the lift',
              summary: 'Quiet back-alley silhouette holds the wall during the final corrections.',
              targets: [8],
              sceneCue: 'glassbone-08:outdoor-screen-back-alley',
            },
          ],
          storyFlags: { 'glassbone.outdoor_screen_dog': false },
        },
      ],
      declinedFallbackSummary: 'Departed straight for the stairwell without projecting the deleted street.',
    },
  ],
});

const CHITIN_HOME_SPEC = buildWalkableHome('chitin', {
  zones: [
    [
      'ch-departure-bay',
      'departure_bay',
      'Expedition fence west',
      'A5',
      'The way out is always here; depart directly to the next briefing.',
    ],
    [
      'ch-job-wall',
      'job_accept_spot',
      'East crawl wall and spoon slope',
      'D4',
      'Approach the slope or east wall to take a resident outing.',
    ],
    [
      'ch-roster-board',
      'roster_board',
      'Hanging memory library',
      'C2',
      'Old Mantis consults the tall hanging library of earned chapters.',
    ],
    [
      'ch-public-line',
      'public_line',
      'Left-bowled spoon fence',
      'C5',
      'Spoons gather at the toe slope with all bowls turned left.',
    ],
    [
      'ch-tomorrows-work',
      'tomorrows_work',
      'Outer shed-leg doorway',
      'B5',
      'Outside lanterns switch on when Long Mother crosses the sun.',
    ],
  ],
  residents: [
    [
      'ch-cork-postman',
      'Cork-Coat Postman',
      'Drain mail reader',
      'C5',
      [
        [
          'ch-post-1',
          'Postman',
          'Every flavor dropped uphill rolls straight into my drain.',
          'Soft water trickle over resonant chitin floor.',
          2200,
        ],
        [
          'ch-post-2',
          'Postman',
          'Wrap the sour one in Mite silk or passing feet will turn it sweet.',
          'Damp laundry dripping across five taut lines.',
          2400,
        ],
      ],
    ],
    [
      'ch-wall-child',
      'Child Behind the Wall',
      'Nursery neighbor',
      'E3',
      [
        [
          'ch-child-1',
          'Neighbor Child',
          'Pass something small through the hole—a button, a seed, or a spoon.',
          'Tin cup tapping rhythmically behind thin chitin.',
          2000,
        ],
      ],
    ],
  ],
  neighborVehicles: [
    [
      'ch-neighbor-ravager',
      'Resting Bile Ravager',
      'purge',
      5,
      'A4',
      'Stretching legs west of the fence; never unlocks Mantis morphs before chapter five.',
    ],
    [
      'ch-neighbor-matriarch',
      'Distant Brood Matriarch Shadow',
      'leviathan',
      8,
      'A2',
      'Visible beyond the outer door; observing it never grants chapter-eight plans.',
    ],
  ],
  idleDetachment: [
    [301, 'Old Mantis', 'droid', 'Tall memory walker', 'C2'],
    [302, 'Young Mantis', 'droid', 'Wall crawler', 'D3'],
  ],
  publicLineByVisit: {
    1: 'Fixed night beneath the blue pump moon; dropped spoons roll downhill to the toe fence.',
    2: 'Five dripping laundry lines stretch across the forecourt above the cork postman’s drain.',
    3: 'Long Mother has wandered elsewhere and four steaming cooking pots sit on the sloped floor.',
  },
  postFractureDescription:
    'Outside lanterns glow steady across the old shed leg while two drawings meet under the blue pump.',
  postFractureEpilogueDetail: 'Spoons from both nurseries rest bowl-to-bowl along the quiet slope.',
  outings: [
    {
      visitIndex: 1,
      sceneryShift: 'Five crawl-wall holes glowing under the shifting blue pump light.',
      detachment: [
        [311, 'Old Mantis', 'droid', 'Right-eye beacon under blue pump', 'C1'],
        [312, 'Young Mantis', 'droid', 'East-wall gift trader', 'E3'],
      ],
      steps: [
        [
          'align-blue-eye',
          'Stand the Old Mantis under the blue pump so the rolling egg pauses at the hole',
          'C1',
          'Egg tracks the old Mantis’s good right eye',
        ],
        [
          'trade-two-gifts',
          'Pass two small gifts through the five wall holes into the tin cup',
          'E3',
          'Spoon trade brings an armful of right-bowled spoons',
        ],
      ],
      choices: [
        {
          id: 'keep-mechanical-moon',
          label: 'Keep the mechanical moon egg over the nursery',
          summary: 'The shore in Supper glows blue during the first turn while the other child complains of the dark.',
          endingTranscript:
            'The tiny mechanical moon hangs over the nursery cradle, casting blue light all the way to Supper’s shore.',
          soundDescription: 'Soft clockwork whir and a low blue lamp hum.',
          favors: [
            {
              id: 'ch-v1-obj-mechanical-moon',
              category: 'carried_object',
              title: 'Mechanical moon cradle',
              summary: 'Tiny clockwork moon with a cup for cradling a grub.',
              targets: [2],
              objectKind: 'mechanical_moon',
            },
            {
              id: 'ch-v1-scene-blue-shore',
              category: 'alternative_scene',
              title: 'Blue shore during Supper',
              summary: 'The shore in Supper glows blue during the first turn of the families.',
              targets: [2],
              sceneCue: 'chitin-02:supper-blue-shore-glow',
            },
            {
              id: 'ch-v1-letter-dark-complaints',
              category: 'letter',
              title: 'Wall-hole sleep complaints',
              summary: 'Small notes pushed through the tin cup complaining of sleeping in the dark.',
              targets: [2],
              letterText: 'Hard to sleep with the wall dark again. Send the blue light back when the grub wakes.',
            },
          ],
          storyFlags: { 'chitin.mechanical_moon_kept': true },
          archiveItemIds: ['home:chitin-v1:moon-wall-notes'],
        },
        {
          id: 'return-mechanical-moon',
          label: 'Return the mechanical moon through the wall',
          summary: 'The neighbor’s wall becomes a star map with a sixth hole drilled in the shape of a nose.',
          endingTranscript:
            'Passed back through the tin cup, the moon lights every wall hole into a star map with one new nose-shaped star.',
          soundDescription: 'Gentle tapping drill followed by delighted laughter through chitin.',
          favors: [
            {
              id: 'ch-v1-scene-star-map',
              category: 'alternative_scene',
              title: 'Star-map crawl wall',
              summary: 'Five wall holes plus a nose-shaped sixth hole glow as a star map.',
              targets: [2],
              sceneCue: 'chitin-02:home-wall-star-map',
            },
            {
              id: 'ch-v1-obj-right-spoons',
              category: 'carried_object',
              title: 'Right-bowled spoons',
              summary: 'Armful of matching spoons traded across the east wall.',
              targets: [2],
              objectKind: 'right_bowled_spoons',
            },
          ],
          storyFlags: { 'chitin.mechanical_moon_kept': false, 'chitin.star_map_drilled': true },
        },
      ],
      declinedFallbackSummary: 'Departed straight for Supper without trading across the crawl wall.',
    },
    {
      visitIndex: 2,
      sceneryShift: 'Five dripping laundry lines above the sloped forecourt leading down to the cork postman.',
      detachment: [
        [321, 'Weaver Mite', 'engineer', 'Silk flavor wrapper', 'C3'],
        [322, 'Young Mantis', 'droid', 'Forecourt taste gatherer', 'C4'],
      ],
      steps: [
        [
          'wrap-sour-silk',
          'Wrap sour, sweet, and salty drops in Weaver Mite silk so footsteps cannot alter them',
          'C4',
          'Preserves taste for two full turns downhill',
        ],
        [
          'deliver-to-cork-postman',
          'Bring all three preserved tastes down to the cork postman at the drain',
          'C5',
          'Reads the three tastes as a water address',
        ],
      ],
      choices: [
        {
          id: 'silk-wrapped-sour-brine',
          label: 'Deliver silk-preserved sour taste to match the north brine barrel',
          summary:
            'Uncovers the lift-operator sketch at the bottom of the barrel and turns the lines into a dance floor.',
          endingTranscript:
            'The brine smells exactly like the cinema coat; inside sits a little sketch of the lift operator.',
          soundDescription: 'Brine sloshing against barrel staves and cork heels tapping under laundry lines.',
          favors: [
            {
              id: 'ch-v2-letter-sea-envelope',
              category: 'letter',
              title: 'Miners’ letter to the sea',
              summary: 'Envelope asking the tide to spare the house.',
              targets: [5],
              letterText:
                'We will consent to three feet more of you along this shore, if that is enough. Could you please leave the house where it is?',
            },
            {
              id: 'ch-v2-obj-lift-sketch',
              category: 'carried_object',
              title: 'Lift-operator brine sketch',
              summary: 'Small sketch of the lift operator pulled from the bottom of the north mine barrel.',
              targets: [5],
              objectKind: 'lift_operator_sketch',
            },
            {
              id: 'ch-v2-scene-dancefloor',
              category: 'alternative_scene',
              title: 'Postman’s laundry dance floor',
              summary: 'Cork postman turns the drying lines into a dance floor awaiting the sea.',
              targets: [5],
              sceneCue: 'chitin-05:postman-laundry-dancefloor',
            },
          ],
          storyFlags: { 'chitin.brine_sketch_found': true },
          archiveItemIds: ['home:chitin-v2:miners-sea-letter'],
        },
        {
          id: 'pool-or-pond-reply',
          label: 'Deliver unwrapped tastes to the pool or pretend-sea pond',
          summary: 'Returns a rusty locker token, pickled apricot, and a strenuous assertion of independence.',
          endingTranscript:
            'The sixty-year pond resident answers with a pickled apricot and a proud declaration that it is the real sea.',
          soundDescription: 'Slow pond ripple and a rusty token clinking on stone.',
          favors: [
            {
              id: 'ch-v2-letter-pond-reply',
              category: 'letter',
              title: 'Miners’ sea letter and pond reply',
              summary: 'Envelope returned with a dark assertion of independence.',
              targets: [5],
              letterText:
                'We will consent to three feet more of you along this shore, if that is enough. Could you please leave the house where it is?',
            },
            {
              id: 'ch-v2-obj-apricot-token',
              category: 'carried_object',
              title: 'Locker token and pickled apricot',
              summary: 'Reply retrieved from the postal drain.',
              targets: [5],
              objectKind: 'pickled_apricot',
            },
          ],
          storyFlags: { 'chitin.brine_sketch_found': false },
          archiveItemIds: ['home:chitin-v2:miners-sea-letter'],
        },
      ],
      declinedFallbackSummary: 'Departed straight for the molt without carrying the miners’ tastes.',
    },
    {
      visitIndex: 3,
      sceneryShift:
        'Four interactive cooking pots steaming in the empty shed-leg hall while an impatient drone visits.',
      detachment: [
        [331, 'Old Mantis', 'droid', 'Pot lid and fire tender', 'C3'],
        [332, 'Young Mantis', 'droid', 'Ingredient bearer', 'D3'],
      ],
      steps: [
        [
          'tend-four-pots',
          'Balance young root, orange rind, salt moth, and red meat across the four pots',
          'C3',
          'One carries food; the other lifts lids and moves fire',
        ],
        [
          'trap-spoon-note',
          'Close the cold pot lid just as the neighbor child taps his spoon into the tin cup',
          'E3',
          'Captures the familiar sound for the departing guest',
          true,
        ],
      ],
      choices: [
        {
          id: 'close-pot-on-spoon-reunite',
          label: 'Trap the spoon-cup sound to reunite grandmother and grandson',
          summary: 'The bad-mannered drone recognizes her grandson and walks the long route between front doors.',
          endingTranscript:
            'At the trapped chime of spoon on tin, the old drone halts, remembers him, and walks from one front door to the other.',
          soundDescription:
            'Clear tin-cup ring echoing under a cold pot lid, then slow footsteps crossing the threshold.',
          favors: [
            {
              id: 'ch-v3-route-two-nurseries',
              category: 'favored_route',
              title: 'Reopened door-to-door nursery trail',
              summary: 'Grandmother’s journey reconnects the two separated nursery doors before the final morning.',
              targets: [9],
              routeId: 'chitin-09:reunited-nursery-door-path',
              coord: 'E3',
            },
            {
              id: 'ch-v3-scene-reunited-doors',
              category: 'alternative_scene',
              title: 'Two front doors rejoined',
              summary: 'Grandmother crosses between the separated nurseries for the first time.',
              targets: [8, 9],
              sceneCue: 'chitin-08:grandmother-nursery-reunion',
            },
          ],
          storyFlags: { 'chitin.grandmother_reunited': true },
        },
        {
          id: 'cold-pot-left-with-drawing',
          label: 'Let the guest leave the cold pot beside the wall',
          summary:
            'On the final morning, two halves of a drawing inside the cold pot show a vast meal across an old leg.',
          endingTranscript:
            'She sets the cold pot against the east wall; by the last morning two matching drawing halves wait inside.',
          soundDescription: 'Ceramic lid settling softly onto a chilled rim.',
          favors: [
            {
              id: 'ch-v3-obj-two-part-drawing',
              category: 'carried_object',
              title: 'Two-part shed-leg feast drawing',
              summary: 'Two halves inside the cold pot assemble into a vast meal under a blue pump light.',
              targets: [9],
              objectKind: 'two_part_drawing',
            },
            {
              id: 'ch-v3-scene-cold-pot-morning',
              category: 'alternative_scene',
              title: 'Cold pot by the wall on the last morning',
              summary: 'Cold pot reveals the assembled meal drawing before the filter run.',
              targets: [9],
              sceneCue: 'chitin-09:cold-pot-feast-drawing',
            },
          ],
          storyFlags: { 'chitin.grandmother_reunited': false },
          archiveItemIds: ['home:chitin-v3:two-part-meal-drawing'],
        },
      ],
      declinedFallbackSummary: 'Departed straight for Long Mother without hosting the unshared meal.',
    },
  ],
});

const AURELIA_HOME_SPEC = buildWalkableHome('aurelia', {
  zones: [
    [
      'au-departure-bay',
      'departure_bay',
      'Lifts behind brass desk',
      'C1',
      'Take the lifts straight to the next briefing anytime.',
    ],
    [
      'au-job-register',
      'job_accept_spot',
      'Brass guest register',
      'C3',
      'Approach the guest register to accept a branch outing.',
    ],
    [
      'au-roster-board',
      'roster_board',
      'Incoming board and inspection frame',
      'B3',
      'Review standing plans and branch status (right strip unrendered when June borrows the frame).',
    ],
    [
      'au-public-line',
      'public_line',
      'West orbital picture windows',
      'A3',
      'Postage-stamp orbital squares and the harbor tide line outside.',
    ],
    [
      'au-tomorrows-work',
      'tomorrows_work',
      'East drop lane',
      'E3',
      'Salt quay apron overlooking tomorrow’s harbor district.',
    ],
  ],
  residents: [
    [
      'au-attendant',
      'Lobby Attendant',
      'Senior concierge',
      'C3',
      [
        [
          'au-att-1',
          'Attendant',
          'Someone on Kite kept paying the breakfast supplement straight through the evacuation.',
          'Salt water draining softly out of a tilted piano onto a tray.',
          2300,
        ],
        [
          'au-att-2',
          'Attendant',
          'Gale’s green chair was the only movable asset left in the honeymoon suite.',
          'Revolving glass door turning against harbor wind.',
          2200,
        ],
      ],
    ],
    [
      'au-june',
      'June',
      'Executive aide',
      'B3',
      [
        [
          'au-june-1',
          'June',
          'I borrowed the inspection frame—Orris still tilts his head to compensate for the black strip.',
          'Soft chime of brass elevator doors.',
          2100,
        ],
      ],
    ],
  ],
  neighborVehicles: [
    [
      'au-neighbor-skimmer',
      'Parked Valkyrie Skimmer',
      'skimmer',
      4,
      'E2',
      'Branch pool skimmer resting on the east drop lane; never unlocks skimmer production early.',
    ],
    [
      'au-neighbor-aegis',
      'Crated Celestial Aegis Projector',
      'aegis_dome',
      5,
      'E4',
      'Quay cargo hull visible from the lobby; observing it never unlocks chapter-five structures.',
    ],
  ],
  idleDetachment: [[401, 'Branch Outrider Coupe', 'scout', 'Quay coupe', 'D3']],
  publicLineByVisit: {
    1: 'Four hot breakfasts steam beside the tide-lined revolving door while the lobby piano drains on the steps.',
    2: 'Twin airport tractors wait under the awning beside a rolled strip of lobby carpet.',
    3: 'Only three oxygen lights remain lit upstairs while the tide crowds outside the picture windows.',
  },
  postFractureDescription: 'Along the corridor behind the brass desk, the directors quietly set their faces down.',
  postFractureEpilogueDetail: 'Gale’s green chair sits dry above the tide line facing the open channel.',
  outings: [
    {
      visitIndex: 1,
      sceneryShift:
        'North pier breakfast tables sharing one room number and a washing machine spilling across the deck.',
      detachment: [
        [411, 'Outrider Coupe', 'scout', 'Trolley escort', 'C4'],
        [412, 'Hotel Breakfast Trolley', 'droid', 'Tip-tray service cart', 'C3'],
      ],
      steps: [
        [
          'serve-pier-tables',
          'Tip three breakfasts onto the pier tables past the turning laundry wash',
          'C2',
          'Laundry wash shifts the covered eggs if crossed carelessly',
        ],
        [
          'catch-revolving-plate',
          'Chase or wait out the fourth breakfast looping through the revolving door to Gale’s chair',
          'C5',
          'Sewn felt tag reads GALE',
        ],
      ],
      choices: [
        {
          id: 'intact-yolks-gale-footage',
          label: 'Deliver all four breakfasts with yolks intact',
          summary: 'Unlocks three extra minutes of Gale archive footage at the guest desk.',
          endingTranscript:
            'All four yellow yolks arrive intact; the desk screen plays three extra minutes of Gale teaching a chair to climb stairs.',
          soundDescription: 'Porcelain clink on linen followed by warm vintage tape hiss.',
          favors: [
            {
              id: 'au-v1-scene-gale-footage',
              category: 'alternative_scene',
              title: 'Gale teaching a chair to climb steps',
              summary: 'Three extra minutes of archive footage at the guest desk before mission two.',
              targets: [2],
              sceneCue: 'aurelia-02:guest-desk-gale-footage',
            },
            {
              id: 'au-v1-obj-gale-tag',
              category: 'carried_object',
              title: 'Movable-asset tag GALE',
              summary: 'Honeymoon-suite registration tag sewn into green felt.',
              targets: [2],
              objectKind: 'gale_asset_tag',
            },
          ],
          storyFlags: { 'aurelia.yolks_intact': true, 'aurelia.gale_footage_viewed': true },
          archiveItemIds: ['home:aurelia-v1:gale-stair-footage'],
        },
        {
          id: 'spilled-yolk-hotel-blotter',
          label: 'Let an egg run to collect the cleaner’s hotel blotter',
          summary: 'Volunteer cleaner hands June the hotel blotter carrying a duplicate executive signature.',
          endingTranscript:
            'A volunteer cleaner wipes the spreading yolk and quietly slips June the hotel blotter with a reversed second signature.',
          soundDescription: 'Wet cloth wiping salt deck and blotter paper pressed dry.',
          favors: [
            {
              id: 'au-v1-letter-hotel-blotter',
              category: 'letter',
              title: 'Duplicate-signature hotel blotter',
              summary: 'Reversed impression of a duplicate executive signature handed to June.',
              targets: [2],
              letterText:
                'Mirrored ink impression of an executive signature signed twice on the same evacuation register.',
            },
            {
              id: 'au-v1-obj-gale-tag-blotter',
              category: 'carried_object',
              title: 'Movable-asset tag GALE',
              summary: 'Registration record of the green felt chair.',
              targets: [2],
              objectKind: 'gale_asset_tag',
            },
          ],
          storyFlags: { 'aurelia.yolks_intact': false, 'aurelia.hotel_blotter_held': true },
          archiveItemIds: ['home:aurelia-v1:hotel-blotter'],
        },
      ],
      declinedFallbackSummary: 'Departed straight for the seedling barge without serving room service.',
    },
    {
      visitIndex: 2,
      sceneryShift: 'Closed viaduct grating above the boat ramp and a sideways department store on the slope.',
      detachment: [
        [421, 'Ceremonial Limousine', 'scout', 'Sweeper rescue vehicle', 'C3'],
        [422, 'Airport Tractor Port', 'engineer', 'Carpet roll port carrier', 'D4'],
        [423, 'Airport Tractor Starboard', 'engineer', 'Carpet roll starboard carrier', 'D5'],
      ],
      steps: [
        [
          'roll-carpet-grating',
          'Pull the lobby carpet roll up the boat ramp across the viaduct grating in tandem',
          'D5',
          'Drops flat to bridge the grating for the limousine',
        ],
        [
          'clear-promotional-ashtrays',
          'Remove the case of promotional ashtrays so the rear windows drop for the long brush',
          'E4',
          'Brush leaves telltale scratches visible at the hearing',
        ],
      ],
      choices: [
        {
          id: 'june-drives-personally',
          label: 'Drive the carpeted viaduct personally to fetch the sweeper',
          summary: 'At Pentad, the sweeper knows your name and clears a clean path straight to the microphone.',
          endingTranscript:
            'The sweeper climbs in with its long brush through both windows; at Pentad it recognizes you and clears the aisle.',
          soundDescription: 'Twin tractor clutches, carpet unrolling flat, and bristles scraping glass.',
          favors: [
            {
              id: 'au-v2-route-pentad-sweeper',
              category: 'favored_route',
              title: 'Sweeper’s cleared Pentad aisle',
              summary: 'The rescued street sweeper knows your name at Pentad and clears a path to the microphone.',
              targets: [7],
              routeId: 'aurelia-07:pentad-microphone-lane',
              coord: 'C3',
            },
            {
              id: 'au-v2-scene-scratched-window',
              category: 'alternative_scene',
              title: 'Scratched limousine glass at the hearing',
              summary: 'Brush scratches remain visible on the rear glass during the public hearing.',
              targets: [7],
              sceneCue: 'aurelia-07:hearing-scratched-limo-glass',
            },
            {
              id: 'au-v2-obj-ashtrays',
              category: 'carried_object',
              title: 'Case of promotional ashtrays',
              summary: 'Unloaded from the limousine back seat to clear the window crank.',
              targets: [5, 7],
              objectKind: 'promotional_ashtrays',
            },
          ],
          storyFlags: { 'aurelia.limo_driver': 'june-drives-personally', 'aurelia.sweeper_knows_name': true },
        },
        {
          id: 'department-store-detour',
          label: 'Take the sideways department-store detour',
          summary: 'Sweeper still clears your Pentad path while the jewelry counter mails a plate photograph bill.',
          endingTranscript:
            'The limousine clears two sideways department-store floors; a jewelry clerk snaps your plate and mails the office a bill.',
          soundDescription: 'Tires squealing over tiled retail floors and a sharp camera flash.',
          favors: [
            {
              id: 'au-v2-route-pentad-sweeper-detour',
              category: 'favored_route',
              title: 'Sweeper’s cleared Pentad aisle',
              summary: 'The rescued street sweeper clears a path to the microphone at Pentad.',
              targets: [7],
              routeId: 'aurelia-07:pentad-microphone-lane',
              coord: 'C3',
            },
            {
              id: 'au-v2-letter-jewelry-bill',
              category: 'letter',
              title: 'Jewelry-counter plate invoice',
              summary: 'Photograph of the limousine license plate and itemized storefront bill.',
              targets: [5, 7],
              letterText: 'Enclosed: flash photograph of Directorate limousine traversing Level 3 Jewelry & Notions.',
            },
          ],
          storyFlags: { 'aurelia.limo_driver': 'june-drives-personally', 'aurelia.jewelry_bill_received': true },
          archiveItemIds: ['home:aurelia-v2:jewelry-plate-invoice'],
        },
      ],
      declinedFallbackSummary: 'Attendant sent a pool car instead; departed straight for the train yards.',
    },
    {
      visitIndex: 3,
      sceneryShift: 'Four dry-alley front doors and alternating hall lights for Day and Night sharing one passport.',
      detachment: [[431, 'Night Audit Company Car', 'scout', 'Hall-light shadow blocker', 'C2']],
      steps: [
        [
          'separate-day-and-night',
          'Block the hall lamp with the car to lead Night first, then back out so Day follows light',
          'C1',
          'Keeps both lodgers from entering the same doorway',
        ],
        [
          'consult-gale-chair',
          'Check Gale’s eighty-three-year signature practice on its brass nameplate',
          'D3',
          'Chair offers its brass plate for the second mind',
        ],
      ],
      choices: [
        {
          id: 'accept-gale-nameplate',
          label: 'Accept Gale’s brass nameplate for both minds',
          summary: 'Two small gold shapes sit in the window at dawn and the attendant gifts the car to the nursery.',
          endingTranscript:
            'Gale’s eighty-three-year signature clears both rooms; at dawn two gold shapes share the picture window.',
          soundDescription: 'Brass plate detaching cleanly and the quiet click of two separate room locks.',
          favors: [
            {
              id: 'au-v3-scene-two-gold-shapes',
              category: 'alternative_scene',
              title: 'Two gold shapes in the dawn window',
              summary: 'Both minds greet the dawn while the company car rolls off to the station nursery.',
              targets: [8],
              sceneCue: 'aurelia-08:dawn-window-two-gold-shapes',
            },
            {
              id: 'au-v3-obj-gale-nameplate',
              category: 'carried_object',
              title: 'Gale’s brass nameplate',
              summary: 'Original signature practiced for eighty-three years.',
              targets: [8],
              objectKind: 'gale_brass_nameplate',
            },
          ],
          storyFlags: { 'aurelia.gale_nameplate_accepted': true },
        },
        {
          id: 'decline-nameplate-paper-face',
          label: 'Decline the nameplate and fold June’s visitor pass',
          summary: 'Day and Night take turns in the lobby chair while June folds a slightly smiling paper face.',
          endingTranscript:
            'June creases a visitor pass into a spare face; wherever the paper buckles, it keeps a small smile.',
          soundDescription: 'Stiff card folding twice beside the quiet breathing of the harbor tide.',
          favors: [
            {
              id: 'au-v3-scene-folded-pass',
              category: 'alternative_scene',
              title: 'June’s buckled smiling visitor pass',
              summary: 'Day and Night share shifts in the lobby chair beside June’s folded paper face.',
              targets: [8],
              sceneCue: 'aurelia-08:lobby-folded-visitor-pass',
            },
            {
              id: 'au-v3-obj-folded-pass',
              category: 'carried_object',
              title: 'Folded visitor-pass face',
              summary: 'Visitor pass creased with a gentle smile where the card buckles.',
              targets: [8],
              objectKind: 'folded_visitor_pass',
            },
          ],
          storyFlags: { 'aurelia.gale_nameplate_accepted': false },
        },
      ],
      declinedFallbackSummary: 'Took the briefing lift past the unmasked directors without auditing the night alley.',
    },
  ],
});

const RUSTBORN_HOME_SPEC = buildWalkableHome('rustborn', {
  zones: [
    [
      'rb-departure-bay',
      'departure_bay',
      'Loose briefing speaker door',
      'C2',
      'Listen at the passenger door speaker to depart straight to the next briefing.',
    ],
    [
      'rb-job-ramps',
      'job_accept_spot',
      'Lowered loading ramps',
      'C5',
      'Roll down the lowered loading ramps at a service stop to accept an outing.',
    ],
    [
      'rb-roster-board',
      'roster_board',
      'Wrong axle on white sheet',
      'B3',
      'Inspect the lift’s permanent axle quotation and standing earned plans.',
    ],
    [
      'rb-public-line',
      'public_line',
      'Coil’s side door and belt sign',
      'D3',
      'The same unbolted highway sign loops past the open back wall.',
    ],
    [
      'rb-tomorrows-work',
      'tomorrows_work',
      'Open highway rear wall',
      'C1',
      'Surrounding highway scenery shifts at every service stop.',
    ],
  ],
  residents: [
    [
      'rb-coil',
      'Aunt Coil',
      'Rolling garage partner',
      'D3',
      [
        [
          'rb-coil-1',
          'Aunt Coil',
          'The kids bolted that highway sign onto the luggage belt again.',
          'Rhythmic clatter of a tin road sign looping on rubber rollers.',
          2100,
        ],
        [
          'rb-coil-2',
          'Aunt Coil',
          'Quote on the right axle dropped three credits since yesterday. Wait long enough and it’s free.',
          'Diesel idling steadily beneath two joined flatbeds.',
          2300,
        ],
      ],
    ],
    [
      'rb-sunday',
      'Sunday',
      'Rolling kitchen driver',
      'C4',
      [
        [
          'rb-sun-1',
          'Sunday',
          'I cannot stop the kitchen for a camera, Scrapjack—bring the horizon up to my speed.',
          'Heavy chassis springs groaning over dry road seams.',
          2200,
        ],
      ],
    ],
  ],
  neighborVehicles: [
    [
      'rb-neighbor-landtrain',
      'Passing Nomad Land-Train',
      'mcv',
      5,
      'E2',
      'Idling across the roadside pullout; observable without unlocking chapter-five production.',
    ],
    [
      'rb-neighbor-howitzer',
      'Tarped Thunderhead Howitzer',
      'siege',
      6,
      'A4',
      'Parked on a neighbor’s flatbed; never grants chapter-six vehicle plans early.',
    ],
  ],
  idleDetachment: [[501, 'Garage Technical', 'scout', 'Yard scout', 'C3']],
  publicLineByVisit: {
    1: 'Stopped beside a row of cracked cement roadside animals along the salt highway.',
    2: 'Stopped beside a sun-bleached toll plaza and a photographer’s wheeled slit-scan camera rig.',
    3: 'Stopped on a newly named highway cutting straight through the franchise office.',
  },
  postFractureDescription: 'The back wall of the rolling garage stands folded open to the wind; Coil’s door is quiet.',
  postFractureEpilogueDetail: 'The white axle sheet lies rolled tight around a long empty space on the lift.',
  outings: [
    {
      visitIndex: 1,
      sceneryShift:
        'Roadside attraction lined with a two-headed cement giraffe, camel, horse, and straw-hatted alligator.',
      detachment: [
        [511, 'Empty Technical', 'scout', 'Animal-park runner', 'C4'],
        [512, 'Visit Heavy Tow-Rig', 'towrig', 'Giraffe-tail counterweight', 'B4', true],
      ],
      steps: [
        [
          'tip-giraffe-tail',
          'Park the Tow-Rig behind the two-headed giraffe so its second head dips',
          'B5',
          'Leaves only one set of arrows for the Technical',
        ],
        [
          'clear-four-animals',
          'Drive through the camel and horse to raise four brass teeth at the alligator jaws',
          'E5',
          'Three teeth allow the tow hook; four admit the whole car',
        ],
      ],
      choices: [
        {
          id: 'four-teeth-full-dive',
          label: 'Open all four teeth and recover the postman’s bag of 111 keys',
          summary: 'Souvenir tickets skip a turnout wait in mission two, and a metal house tag swings on your mirror.',
          endingTranscript:
            'Coil picks out the metal tag from a house you lived in before the kitchen and hangs it from the rearview mirror.',
          soundDescription: 'Brass teeth clicking in the booth and a hundred tin house tags chiming together.',
          favors: [
            {
              id: 'rb-v1-route-turnout-tickets',
              category: 'favored_route',
              title: 'Souvenir turnout ticket roll',
              summary: 'Roll of visor-cupboard tickets skips one paying-truck wait at the turnout in mission two.',
              targets: [2],
              routeId: 'rustborn-02:skip-turnout-truck-wait',
              coord: 'C3',
            },
            {
              id: 'rb-v1-obj-mirror-house',
              category: 'carried_object',
              title: 'Metal house tag on rearview mirror',
              summary: 'Coil’s key tag to the house before the kitchen swings from the mirror from now on.',
              targets: [2, 5, 8],
              objectKind: 'mirror_house_tag',
            },
          ],
          storyFlags: { 'rustborn.turnout_tickets_held': true, 'rustborn.mirror_house_hung': true },
        },
        {
          id: 'three-teeth-tow-hook',
          label: 'Stop at three teeth and snag the keys with the tow hook',
          summary: 'Visor cupboard yields the roll of souvenir tickets to skip a turnout wait in mission two.',
          endingTranscript:
            'The tow hook snags the garage keys clean out of the cement jaws; the visor cupboard springs open.',
          soundDescription: 'Winch cable ratcheting tight and a cardboard ticket roll tumbling out.',
          favors: [
            {
              id: 'rb-v1-route-turnout-tickets-hook',
              category: 'favored_route',
              title: 'Souvenir turnout ticket roll',
              summary: 'Skips one paying-truck wait at the turnout in mission two.',
              targets: [2],
              routeId: 'rustborn-02:skip-turnout-truck-wait',
              coord: 'C3',
            },
            {
              id: 'rb-v1-obj-ticket-roll',
              category: 'carried_object',
              title: 'Visor-cupboard souvenir tickets',
              summary: 'Roll of attraction tickets accepted at the roadside turnout.',
              targets: [2],
              objectKind: 'souvenir_ticket_roll',
            },
          ],
          storyFlags: { 'rustborn.turnout_tickets_held': true, 'rustborn.mirror_house_hung': false },
        },
      ],
      declinedFallbackSummary: 'Departed straight for Roadside attractions without fishing the visor keys.',
    },
    {
      visitIndex: 2,
      sceneryShift: 'Toll plaza frontage loop with a wheeled horizon backdrop and painted garden fence.',
      detachment: [
        [521, 'Tow-Rig Backdrop Hauler', 'towrig', 'Wheeled horizon tractor', 'D4'],
        [522, 'Platform Gunner', 'droid', 'Curtain-drop operator', 'C4'],
        [523, 'Mirror-Board Gunner', 'droid', 'Speed-matching signaler', 'B4'],
      ],
      steps: [
        [
          'match-sunday-speed',
          'Flash the white board in the driver’s mirror to match Sunday’s rolling kitchen speed',
          'B4',
          'Projected preview avoids reflex timing',
        ],
        [
          'drop-garden-curtain',
          'Drop the horizon or garden-fence curtain on lap two as Sunday draws level',
          'D4',
          'Garden fence makes Sunday slow voluntarily',
        ],
      ],
      choices: [
        {
          id: 'stationary-tax-print',
          label: 'Deliver a crisp stationary print for the lower building rate',
          summary: 'New stationary tax bill taped to the passenger door skips the claims tent on the next run.',
          endingTranscript:
            'The developer smells of wet earth under the houses; the tax clerk issues the stationary building rate on the spot.',
          soundDescription: 'Shutter slit sliding across film and wet paper slapped onto the passenger door.',
          favors: [
            {
              id: 'rb-v2-route-skip-claims',
              category: 'favored_route',
              title: 'Stationary building rate pass',
              summary: 'Passenger-door bill saves a trip to the claims tent on the first leg of mission five.',
              targets: [5],
              routeId: 'rustborn-05:skip-claims-tent-leg',
              coord: 'B2',
            },
            {
              id: 'rb-v2-letter-tax-bill',
              category: 'letter',
              title: 'Stationary building tax bill',
              summary: 'Lower-rate stationary assessment pasted straight onto the passenger door.',
              targets: [5],
              letterText: 'Assessed stationary dwelling — kitchen exempted from highway toll claims queue.',
            },
            {
              id: 'rb-v2-obj-panoramic-print',
              category: 'carried_object',
              title: 'Slit-scan kitchen photograph',
              summary: 'Panoramic print of Sunday’s kitchen beside a painted garden fence.',
              targets: [5],
              objectKind: 'panoramic_photograph',
            },
          ],
          storyFlags: { 'rustborn.stationary_tax_rate': true, 'rustborn.spin_salon_blur': false },
          archiveItemIds: ['home:rustborn-v2:stationary-tax-bill'],
        },
        {
          id: 'blurred-spin-salon',
          label: 'Sell the blurred print to the Spin Salon exhibition',
          summary: 'Photographer circles a calendar date when the radio critic savagely pans the exhibition.',
          endingTranscript:
            'The photographer pays cash for the motion blur and circles next week on the garage calendar.',
          soundDescription: 'Grease pencil squeaking around a calendar date while radio static crackles.',
          favors: [
            {
              id: 'rb-v2-scene-critic-savages',
              category: 'alternative_scene',
              title: 'Radio critic savages the Spin Salon',
              summary: 'During a quiet service stop, the radio critic demolishes the blurred kitchen photo on air.',
              targets: [5],
              sceneCue: 'rustborn-05:service-stop-radio-critic',
            },
            {
              id: 'rb-v2-letter-salon-date',
              category: 'letter',
              title: 'Circled Spin Salon exhibition date',
              summary: 'Exhibition reminder pinned to the rolling garage wall.',
              targets: [5],
              letterText: 'Spin Salon Opening — Motion Studies of Highway Kitchens (review airs at dusk).',
            },
          ],
          storyFlags: { 'rustborn.stationary_tax_rate': false, 'rustborn.spin_salon_blur': true },
          archiveItemIds: ['home:rustborn-v2:spin-salon-card'],
        },
      ],
      declinedFallbackSummary: 'Departed straight for the pencil survey without photographing Sunday’s kitchen.',
    },
    {
      visitIndex: 3,
      sceneryShift:
        'Newly minted street cutting straight through the franchise office with a rolling convoy of front doors.',
      detachment: [
        [531, 'Fast Technical Lead', 'scout', 'Chain-rattle radio spotter', 'C4'],
        [532, 'Wage-Box Technical', 'scout', 'Overdue wage-tin carrier', 'D4'],
      ],
      steps: [
        [
          'follow-burnt-sugar',
          'Track the stove smell of burnt sugar and the rattling front-step chain on the radio',
          'D5',
          'Distinguishes fresh black ink signs from old painted outlines',
        ],
        [
          'deliver-wage-tin',
          'Sort the convoy numbering or pull into the lay-by to deliver the heavy tin of sweets',
          'E4',
          'Single bookkeeper’s coin rolls out the bottom',
        ],
      ],
      choices: [
        {
          id: 'renumber-family-front',
          label: 'Lead the slow family house to the front for renumbering',
          summary:
            'Every child steps off for sweets; back at the garage, the rear wall is folded open and Coil is gone.',
          endingTranscript:
            'A boy brings the lone coin to the clerk to prove the street is open; back home, the rolled axle sheet lies empty.',
          soundDescription: 'Single coin spinning across a clerk’s counter, then empty wind through folded canvas.',
          favors: [
            {
              id: 'rb-v3-scene-sweets-coil-gone',
              category: 'alternative_scene',
              title: 'Children’s sweets and Coil’s empty lift',
              summary: 'Every child collects sweets while Coil departs leaving the rolled white axle sheet.',
              targets: [8],
              sceneCue: 'rustborn-08:coil-empty-axle-sheet',
            },
            {
              id: 'rb-v3-obj-bookkeeper-coin',
              category: 'carried_object',
              title: 'Bookkeeper’s single coin',
              summary: 'Coin dropped into the overdue tin of sweets, proving the minted street is in business.',
              targets: [8],
              objectKind: 'bookkeeper_coin',
            },
            {
              id: 'rb-v3-letter-axle-sheet',
              category: 'letter',
              title: 'Coil’s rolled axle sheet',
              summary: 'White sheet rolled tight around the long empty spot where the wrong axle sat.',
              targets: [8],
              letterText: 'Lift quotation folded blank beside the open rear wall of the rolling garage.',
            },
          ],
          storyFlags: {
            'rustborn.street_coin_proved': true,
            'rustborn.coil_departed': true,
            'rustborn.collector_joined_school': false,
          },
          archiveItemIds: ['home:rustborn-v3:rolled-axle-sheet'],
        },
        {
          id: 'pullout-wrong-signature',
          label: 'Deliver at the pullout under the debt collector’s signature',
          summary:
            'Debt collector gets assessed for hundredweight of burnt sugar and runs away to join the school; Coil is gone.',
          endingTranscript:
            'Billed for several hundredweight of burnt sugar, the debt collector bolts for the tractor school; back home, Coil is gone.',
          soundDescription: 'Heavy tin thudding on wooden steps and a clipboard clattering in the gravel.',
          favors: [
            {
              id: 'rb-v3-scene-collector-school',
              category: 'alternative_scene',
              title: 'Debt collector joins the tractor school',
              summary: 'Assessed debt collector runs away to join the school while Coil leaves the rolled axle sheet.',
              targets: [8],
              sceneCue: 'rustborn-08:debt-collector-joins-school',
            },
            {
              id: 'rb-v3-obj-bookkeeper-coin-pullout',
              category: 'carried_object',
              title: 'Bookkeeper’s single coin',
              summary: 'Proves the minted highway street is in business.',
              targets: [8],
              objectKind: 'bookkeeper_coin',
            },
            {
              id: 'rb-v3-letter-burnt-sugar-assessment',
              category: 'letter',
              title: 'Burnt-sugar tax assessment',
              summary: 'Company notice billing the debt collector for hundredweight of complimentary sweets.',
              targets: [8],
              letterText:
                'Assessment notice: signatory deemed in possession of four hundredweight of burnt-sugar confections.',
            },
          ],
          storyFlags: {
            'rustborn.street_coin_proved': true,
            'rustborn.coil_departed': true,
            'rustborn.collector_joined_school': true,
          },
          archiveItemIds: ['home:rustborn-v3:burnt-sugar-assessment'],
        },
      ],
      declinedFallbackSummary: 'Departed straight for the tractor school without sorting the first street mail.',
    },
  ],
});

export const CAMPAIGN_WALKABLE_HOMES: Readonly<Record<CampaignCommandId, CampaignWalkableHomeSpec>> = Object.freeze({
  ironbloom: IRONBLOOM_HOME_SPEC,
  glassbone: GLASSBONE_HOME_SPEC,
  chitin: CHITIN_HOME_SPEC,
  aurelia: AURELIA_HOME_SPEC,
  rustborn: RUSTBORN_HOME_SPEC,
});

const OUTING_BY_VISIT_ID = new Map<CampaignHomeVisitId, CampaignHomeOutingSpec>();
const FAVOR_EFFECT_BY_ID = new Map<string, CampaignHomeFavorEffect>();
const ALL_HOME_OUTING_SPECS: CampaignHomeOutingSpec[] = [];
const ALL_HOME_FAVOR_EFFECTS: CampaignHomeFavorEffect[] = [];

for (const commandId of CAMPAIGN_COMMAND_ORDER) {
  const home = CAMPAIGN_WALKABLE_HOMES[commandId];
  for (const outing of home.outings) {
    OUTING_BY_VISIT_ID.set(outing.visitId, outing);
    ALL_HOME_OUTING_SPECS.push(outing);
    for (const choice of outing.choices) {
      for (const effect of choice.effects) {
        FAVOR_EFFECT_BY_ID.set(effect.id, effect);
        ALL_HOME_FAVOR_EFFECTS.push(effect);
      }
    }
  }
}

export function getWalkableHomeSpec(commandOrHomeId: CampaignCommandId | CampaignHomeId): CampaignWalkableHomeSpec {
  if (isCampaignCommandId(commandOrHomeId)) {
    return CAMPAIGN_WALKABLE_HOMES[commandOrHomeId];
  }
  for (const cid of CAMPAIGN_COMMAND_ORDER) {
    const spec = CAMPAIGN_WALKABLE_HOMES[cid];
    if (spec.homeId === commandOrHomeId) return spec;
  }
  throw new CampaignHomeError('INVALID_HOME', `Unknown walkable home "${String(commandOrHomeId)}".`);
}

export function getHomeOutingSpec(visitId: CampaignHomeVisitId | string): CampaignHomeOutingSpec | undefined {
  return OUTING_BY_VISIT_ID.get(visitId as CampaignHomeVisitId);
}

export function getAllHomeOutingSpecs(): readonly CampaignHomeOutingSpec[] {
  return ALL_HOME_OUTING_SPECS;
}

export function getHomeFavorEffectById(effectId: string): CampaignHomeFavorEffect | undefined {
  return FAVOR_EFFECT_BY_ID.get(effectId);
}

export function getAllHomeFavorEffects(): readonly CampaignHomeFavorEffect[] {
  return ALL_HOME_FAVOR_EFFECTS;
}

// ============================================================================
// Persisted Returning Favor Ledger on CampaignCommandProfileRecord
// ============================================================================

export function encodeHomeFavorFlagKey(category: CampaignHomeFavorCategory, effectId: string): string {
  return `${HOME_FAVOR_CATEGORY_PREFIX[category]}${effectId}`;
}

export function buildHomeVisitStoryFlags(
  visitId: CampaignHomeVisitId,
  choice: CampaignHomeOutingChoiceSpec
): Readonly<Record<string, boolean | string | number>> {
  const flags: Record<string, boolean | string | number> = {
    ...choice.storyFlags,
    [`${HOME_VISIT_CHOICE_FLAG_PREFIX}${visitId}.choice`]: choice.id,
  };
  for (const effect of choice.effects) {
    flags[encodeHomeFavorFlagKey(effect.category, effect.id)] = choice.id;
  }
  return Object.freeze(flags);
}

function isCommandHomeRewardId(commandId: CampaignCommandId, rewardId: string): boolean {
  return (
    rewardId.startsWith(`${commandId}-visit-1:`) ||
    rewardId.startsWith(`${commandId}-visit-2:`) ||
    rewardId.startsWith(`${commandId}-visit-3:`)
  );
}

/**
 * Reconstructs the strictly command-scoped returning favor ledger directly from a
 * `CampaignCommandProfileRecord`. Survives `serializeCampaignProfileEnvelope` /
 * `parseCampaignProfiles` round-trips with zero schema drift and rejects cross-command flags.
 */
export function readCommandHomeFavorLedger(profile: CampaignCommandProfileRecord): CampaignHomeFavorLedger {
  const favoredRoutes: CampaignHomeFavorEffect[] = [];
  const carriedObjects: CampaignHomeFavorEffect[] = [];
  const letters: CampaignHomeFavorEffect[] = [];
  const alternativeScenes: CampaignHomeFavorEffect[] = [];
  const allEffects: CampaignHomeFavorEffect[] = [];
  const seenEffectIds = new Set<string>();

  for (const key of Object.keys(profile.localStoryFlags).sort()) {
    if (!key.startsWith(HOME_FAVOR_FLAG_PREFIX)) continue;
    let effectId = '';
    for (const prefix of Object.values(HOME_FAVOR_CATEGORY_PREFIX)) {
      if (key.startsWith(prefix)) {
        effectId = key.slice(prefix.length);
        break;
      }
    }
    if (!effectId || seenEffectIds.has(effectId)) continue;
    const effect = FAVOR_EFFECT_BY_ID.get(effectId);
    // Strict per-command scoping: ignore unknown or cross-command favor IDs.
    if (!effect || effect.commandId !== profile.commandId) continue;
    seenEffectIds.add(effectId);
    allEffects.push(effect);
    if (effect.category === 'favored_route') favoredRoutes.push(effect);
    else if (effect.category === 'carried_object') carriedObjects.push(effect);
    else if (effect.category === 'letter') letters.push(effect);
    else if (effect.category === 'alternative_scene') alternativeScenes.push(effect);
  }

  const resolvedVisitIds: CampaignHomeVisitId[] = [];
  const declinedVisitIds: CampaignHomeVisitId[] = [];
  for (const visitId of listCommandHomeVisitIds(profile.commandId)) {
    const state = profile.homeVisitStates[visitId];
    if (state === 'completed') resolvedVisitIds.push(visitId);
    else if (state === 'declined') declinedVisitIds.push(visitId);
  }

  const paidRewardIds = profile.paidSideJobRewardIds.filter((id) => isCommandHomeRewardId(profile.commandId, id));

  return Object.freeze({
    commandId: profile.commandId,
    favoredRoutes: Object.freeze(favoredRoutes),
    carriedObjects: Object.freeze(carriedObjects),
    letters: Object.freeze(letters),
    alternativeScenes: Object.freeze(alternativeScenes),
    allEffects: Object.freeze(allEffects),
    storyFlags: Object.freeze({ ...profile.localStoryFlags }),
    paidRewardIds: Object.freeze(paidRewardIds),
    resolvedVisitIds: Object.freeze(resolvedVisitIds),
    declinedVisitIds: Object.freeze(declinedVisitIds),
  });
}

export function getHomeFavorsForMission(
  profile: CampaignCommandProfileRecord,
  missionId: CampaignMissionId
): readonly CampaignHomeFavorEffect[] {
  const ledger = readCommandHomeFavorLedger(profile);
  return Object.freeze(ledger.allEffects.filter((e) => e.targetMissionIds.includes(missionId)));
}

// ============================================================================
// Zero-Leakage Next-Battle Launch Plan & Resource Audit
// ============================================================================

function plansEqual(a: CampaignChapterPlans, b: CampaignChapterPlans): boolean {
  const sameList = (x: readonly string[] | undefined, y: readonly string[] | undefined): boolean => {
    const xs = [...(x ?? [])].sort();
    const ys = [...(y ?? [])].sort();
    return xs.length === ys.length && xs.every((v, i) => v === ys[i]);
  };
  return (
    a.maxYardTier === b.maxYardTier &&
    Boolean(a.fieldOnlyCoreObjective) === Boolean(b.fieldOnlyCoreObjective) &&
    sameList(a.buildings, b.buildings) &&
    sameList(a.units, b.units) &&
    sameList(a.research, b.research) &&
    sameList(a.doctrines, b.doctrines) &&
    sameList(a.directives, b.directives) &&
    sameList(a.powers, b.powers) &&
    sameList(a.specialRules, b.specialRules)
  );
}

/**
 * Verifies that launching a field mission from a walkable home carries ZERO credits,
 * Alloy, power, home-only units, neighbor-vehicle plans, or cross-command favors.
 */
export function auditHomeToBattleIsolation(
  homeSession: CampaignHomeSession | null | undefined,
  launchPlan: Omit<CampaignNextMissionLaunchPlan, 'resourceLeakAudit'>,
  catalog: CampaignCatalog = CAMPAIGN_CATALOG
): CampaignHomeResourceLeakAudit {
  const mission = getCampaignMission(launchPlan.missionId, catalog);
  const violations: string[] = [];

  if (!mission) {
    violations.push(`Unknown mission "${launchPlan.missionId}".`);
    return Object.freeze({
      ok: false,
      creditsMatchMissionSpec: false,
      alloyMatchMissionSpec: false,
      powerStartsFresh: false,
      homeUnitsLeaked: launchPlan.homeUnitsCarriedOver.length,
      unearnedPlansLeaked: 0,
      crossCommandFavorsLeaked: 0,
      violations: Object.freeze(violations),
    });
  }

  const creditsMatchMissionSpec = launchPlan.economy.credits === mission.economy.credits;
  const alloyMatchMissionSpec = launchPlan.economy.alloy === mission.economy.alloy;
  const powerStartsFresh = launchPlan.powerStartsFresh === true;
  if (!creditsMatchMissionSpec) {
    violations.push(`Credits leaked: expected ${mission.economy.credits}, got ${launchPlan.economy.credits}.`);
  }
  if (!alloyMatchMissionSpec) {
    violations.push(`Alloy leaked: expected ${mission.economy.alloy}, got ${launchPlan.economy.alloy}.`);
  }
  if (!powerStartsFresh) {
    violations.push('Power must start afresh with each field base.');
  }
  if (launchPlan.economy.basePreset !== mission.economy.basePreset) {
    violations.push(
      `Base preset mismatch: expected "${mission.economy.basePreset}", got "${launchPlan.economy.basePreset}".`
    );
  }

  const homeUnitsLeaked = launchPlan.homeUnitsCarriedOver.length;
  if (homeUnitsLeaked > 0) {
    violations.push(`${homeUnitsLeaked} home-only unit(s) leaked into mission launch.`);
  }

  const expectedPlans = resolveHistoricalChapterPlans(mission.commandId, mission.index);
  let unearnedPlansLeaked = 0;
  if (!plansEqual(launchPlan.chapterPlans, expectedPlans)) {
    const extraUnits = launchPlan.chapterPlans.units.filter((u) => !expectedPlans.units.includes(u));
    const extraBuildings = launchPlan.chapterPlans.buildings.filter((b) => !expectedPlans.buildings.includes(b));
    unearnedPlansLeaked = Math.max(1, extraUnits.length + extraBuildings.length);
    violations.push(`Chapter plans diverged from canonical chapter ${mission.index} grants.`);
  }

  const crossCommandFavorsLeaked = launchPlan.activeFavorsForMission.filter(
    (f) => f.commandId !== launchPlan.commandId
  ).length;
  if (crossCommandFavorsLeaked > 0) {
    violations.push(`${crossCommandFavorsLeaked} cross-command favor(s) leaked into mission launch.`);
  }

  if (homeSession) {
    const econ = homeSession.getEconomy();
    if (
      econ.credits !== 0 ||
      econ.alloy !== 0 ||
      econ.powerGenerated !== 0 ||
      econ.powerConsumed !== 0 ||
      econ.upkeepAccrued !== 0 ||
      econ.idleEarningsAccrued !== 0
    ) {
      violations.push('Home session economy must remain strictly zero with no upkeep or idle earnings.');
    }
  }

  return Object.freeze({
    ok: violations.length === 0,
    creditsMatchMissionSpec,
    alloyMatchMissionSpec,
    powerStartsFresh,
    homeUnitsLeaked,
    unearnedPlansLeaked,
    crossCommandFavorsLeaked,
    violations: Object.freeze(violations),
  });
}

/**
 * Prepares the clean next-battle entry payload from a command's profile (and optional home session).
 * Strictly enforces `progression.md` ("Power, credits and Alloy start afresh with each field base")
 * and ensures only returning favors belonging to this command carry forward.
 */
export function prepareNextMissionLaunch(
  profile: CampaignCommandProfileRecord,
  missionId: CampaignMissionId,
  homeSession?: CampaignHomeSession | null,
  catalog: CampaignCatalog = CAMPAIGN_CATALOG
): CampaignNextMissionLaunchPlan {
  const mission = getCampaignMission(missionId, catalog);
  if (!mission) {
    throw new CampaignHomeError('INVALID_MISSION', `Unknown campaign mission "${String(missionId)}".`);
  }
  if (mission.commandId !== profile.commandId) {
    throw new CampaignHomeError(
      'COMMAND_MISMATCH',
      `Mission "${mission.id}" belongs to "${mission.commandId}", not "${profile.commandId}".`
    );
  }

  const chapterPlans = resolveHistoricalChapterPlans(profile.commandId, mission.index);
  const activeFavorsForMission = getHomeFavorsForMission(profile, mission.id);
  const basePlan = {
    commandId: profile.commandId,
    missionId: mission.id,
    chapterIndex: mission.index,
    title: mission.title,
    economy: Object.freeze({
      basePreset: mission.economy.basePreset,
      credits: mission.economy.credits,
      alloy: mission.economy.alloy,
      depotOverflowDelivery: true as const,
      ...(mission.economy.notes ? { notes: mission.economy.notes } : {}),
    }),
    powerStartsFresh: true as const,
    homeUnitsCarriedOver: Object.freeze([]) as readonly never[],
    chapterPlans,
    activeFavorsForMission,
    favoredRoutes: Object.freeze(activeFavorsForMission.filter((e) => e.category === 'favored_route')),
    carriedObjects: Object.freeze(activeFavorsForMission.filter((e) => e.category === 'carried_object')),
    letters: Object.freeze(activeFavorsForMission.filter((e) => e.category === 'letter')),
    alternativeScenes: Object.freeze(activeFavorsForMission.filter((e) => e.category === 'alternative_scene')),
    storyFlags: Object.freeze({ ...profile.localStoryFlags }),
  };

  const resourceLeakAudit = auditHomeToBattleIsolation(homeSession, basePlan, catalog);
  return Object.freeze({ ...basePlan, resourceLeakAudit });
}

// ============================================================================
// Walkable Home Session Runtime
// ============================================================================

interface MutableUnit {
  readonly id: number;
  readonly callsign: string;
  readonly unitType: string;
  readonly role: string;
  coord: SurveyGridCoord;
  x: number;
  z: number;
  readonly homeIssuedOnly: true;
  readonly borrowedFromLaterChapter: boolean;
  carryingItemId: string | null;
  lastOrderId: string | null;
}

interface MutableConversation {
  readonly residentId: string;
  readonly residentName: string;
  status: 'playing' | 'completed' | 'dropped_by_order';
  currentLineIndex: number;
  lineElapsedMs: number;
  spokenLineIds: string[];
  unreadLineIds: string[];
}

function cloneUnitState(u: MutableUnit): CampaignHomeUnitState {
  return Object.freeze({
    id: u.id,
    callsign: u.callsign,
    unitType: u.unitType,
    role: u.role,
    coord: u.coord,
    x: u.x,
    z: u.z,
    homeIssuedOnly: true as const,
    borrowedFromLaterChapter: u.borrowedFromLaterChapter,
    carryingItemId: u.carryingItemId,
    lastOrderId: u.lastOrderId,
  });
}

function cloneConversationState(c: MutableConversation | null): CampaignHomeConversationState | null {
  if (!c) return null;
  return Object.freeze({
    residentId: c.residentId,
    residentName: c.residentName,
    status: c.status,
    currentLineIndex: c.currentLineIndex,
    lineElapsedMs: c.lineElapsedMs,
    spokenLineIds: Object.freeze([...c.spokenLineIds]),
    unreadLineIds: Object.freeze([...c.unreadLineIds]),
  });
}

function resolveDefaultVisitForProfile(profile: CampaignCommandProfileRecord): CampaignHomeVisitId | null {
  for (const visitId of listCommandHomeVisitIds(profile.commandId)) {
    if (profile.homeVisitStates[visitId] === 'available') return visitId;
  }
  return null;
}

function resolveNextMissionForProfile(profile: CampaignCommandProfileRecord): CampaignMissionId | null {
  for (let i = 1; i <= 9; i++) {
    const mid = makeMissionId(profile.commandId, i as CampaignMissionIndex);
    if (profile.unlockedMissionIds.includes(mid) && !profile.completedMissionIds.includes(mid)) {
      return mid;
    }
  }
  return null;
}

class CampaignHomeSessionImpl implements CampaignHomeSession {
  readonly commandId: CampaignCommandId;
  readonly homeId: CampaignHomeId;
  readonly visitId: CampaignHomeVisitId | null;
  readonly mode: CampaignHomeSessionMode;
  readonly historicalChapterIndex: CampaignMissionIndex;
  readonly historicalChapterPlans: CampaignChapterPlans;
  readonly rosterPolicy: CampaignChapterRosterPolicy;
  readonly rules: CampaignHomeRulesContract = DEFAULT_HOME_RULES;
  readonly homeSpec: CampaignWalkableHomeSpec;
  readonly outingSpec: CampaignHomeOutingSpec | null;

  private readonly _catalog: CampaignCatalog;
  private readonly _initialProfileSnapshot: CampaignCommandProfileRecord;
  private _simTick = 0;
  private _simTimeMs = 0;
  private _eventSeq = 0;
  private _orderSeq = 0;

  private _units: Map<number, MutableUnit> = new Map();
  private _observedVehicleIds: Set<string> = new Set();
  private _outingStatus: CampaignHomeOutingStatus;
  private _assignedUnitIds: number[] = [];
  private _acceptCount = 0;
  private _cancelCount = 0;
  private _returnToBayCount = 0;
  private _completionCount = 0;
  private _clockStarted = false;
  private _clockElapsedMs = 0;
  private _completedStepIds: string[] = [];
  private _selectedChoiceId: string | null = null;
  private _provisionalEffects: CampaignHomeFavorEffect[] = [];
  private _provisionalRewardIds: string[] = [];
  private _committedEffects: CampaignHomeFavorEffect[] = [];
  private _committedPaidRewardIds: Set<string>;
  private _rewardPayoutCounts: Map<string, number> = new Map();
  private _revokedRewardIds: string[] = [];
  private _revokedEffectIds: string[] = [];
  private _heardChoiceIds: string[] = [];

  private _activeConversation: MutableConversation | null = null;
  private _conversationLog: CampaignHomeConversationLogEntry[] = [];
  private _checkpoints: Map<string, CampaignHomeCheckpoint> = new Map();
  private _checkpointOrder: string[] = [];
  private _events: CampaignHomeEvent[] = [];

  constructor(options: CreateCampaignHomeSessionOptions) {
    const catalog = options.catalog ?? CAMPAIGN_CATALOG;
    if (!isCampaignCommandId(options.commandId)) {
      throw new CampaignHomeError('INVALID_COMMAND', `Unknown campaign command "${String(options.commandId)}".`);
    }
    if (options.profile.commandId !== options.commandId) {
      throw new CampaignHomeError(
        'COMMAND_MISMATCH',
        `Profile belongs to "${options.profile.commandId}", not "${options.commandId}".`
      );
    }

    this._catalog = catalog;
    this._initialProfileSnapshot = options.profile;
    this.commandId = options.commandId;
    this.homeSpec = CAMPAIGN_WALKABLE_HOMES[options.commandId];
    this.homeId = this.homeSpec.homeId;

    const targetVisitId =
      options.visitId !== undefined ? options.visitId : resolveDefaultVisitForProfile(options.profile);

    if (targetVisitId !== null) {
      const visitDef = getCampaignHomeVisit(targetVisitId, catalog);
      const outing = getHomeOutingSpec(targetVisitId);
      if (!visitDef || !outing) {
        throw new CampaignHomeError('INVALID_VISIT', `Unknown campaign home visit "${String(targetVisitId)}".`);
      }
      if (visitDef.commandId !== options.commandId) {
        throw new CampaignHomeError(
          'COMMAND_MISMATCH',
          `Home visit "${visitDef.id}" belongs to "${visitDef.commandId}", not "${options.commandId}".`
        );
      }
      const visitRec = options.profile.homeVisitRecords[visitDef.id];
      if (visitRec.state === 'locked' && !options.allowIdleWithoutOuting) {
        throw new CampaignHomeError(
          'HOME_VISIT_LOCKED',
          `Home visit "${visitDef.id}" is locked until ${visitDef.unlockedAfterMissionId} is completed.`
        );
      }

      this.visitId = visitDef.id;
      this.outingSpec = outing;
      const isAlreadyResolved = visitRec.state === 'completed' || visitRec.state === 'declined';
      this.mode = options.mode ?? (isAlreadyResolved ? 'archive_replay' : 'live');
      const historical = resolveHomeVisitHistoricalPlans(visitDef.id, catalog);
      this.historicalChapterIndex = historical.chapterIndex;
      this.historicalChapterPlans = historical.plans;
      this._outingStatus = visitRec.state === 'locked' ? 'none' : 'available';
      this._heardChoiceIds = [...visitRec.heardChoiceIds];
    } else {
      this.visitId = null;
      this.outingSpec = null;
      this.mode = options.mode ?? (options.profile.endingCompleted ? 'post_fracture_idle' : 'live');
      this.historicalChapterIndex = options.profile.endingCompleted
        ? 9
        : resolveHighestUnlockedChapterIndex(options.commandId, options.profile.unlockedMissionIds);
      this.historicalChapterPlans = resolveHistoricalChapterPlans(options.commandId, this.historicalChapterIndex);
      this._outingStatus = 'none';
    }

    // Home-only roster: detachmentOnly = true guarantees ZERO production tabs, powers, buildings, or trainable units!
    this.rosterPolicy = createCampaignChapterRosterFromPlans(
      this.commandId,
      this.historicalChapterIndex,
      this.historicalChapterPlans,
      { detachmentOnly: true }
    );

    this._committedPaidRewardIds = new Set(
      options.profile.paidSideJobRewardIds.filter((id) => isCommandHomeRewardId(this.commandId, id))
    );
    for (const paidId of this._committedPaidRewardIds) {
      this._rewardPayoutCounts.set(paidId, 1);
    }

    const existingLedger = readCommandHomeFavorLedger(options.profile);
    if (this.visitId) {
      this._committedEffects = existingLedger.allEffects.filter((e) => e.visitId === this.visitId);
    }

    const spawnUnits = this.outingSpec ? this.outingSpec.detachment : this.homeSpec.idleDetachment;
    for (const u of spawnUnits) {
      this._units.set(u.id, {
        ...u,
        carryingItemId: null,
        lastOrderId: null,
      });
    }

    this._emit('home.entered', `Entered ${this.homeSpec.title} (${this.mode}).`, {
      homeId: this.homeId,
      visitId: this.visitId,
      mode: this.mode,
      historicalChapterIndex: this.historicalChapterIndex,
    });
  }

  private _emit(kind: CampaignHomeEventKind, summary: string, details: Readonly<Record<string, unknown>> = {}): void {
    this._eventSeq += 1;
    this._events.push(
      Object.freeze({
        seq: this._eventSeq,
        simTick: this._simTick,
        kind,
        summary,
        details: Object.freeze({ ...details }),
      })
    );
  }

  private _requireUnit(unitId?: number): MutableUnit {
    if (unitId === undefined) {
      const first = [...this._units.values()].sort((a, b) => a.id - b.id)[0];
      if (!first) {
        throw new CampaignHomeError('INVALID_UNIT', `No home detachment units exist in ${this.homeId}.`);
      }
      return first;
    }
    const u = this._units.get(unitId);
    if (!u) {
      throw new CampaignHomeError('INVALID_UNIT', `Home unit #${unitId} does not exist in ${this.homeId}.`);
    }
    return u;
  }

  private _revokeUncommittedProvisional(reason: string): {
    readonly revokedRewardIds: readonly string[];
    readonly revokedEffectIds: readonly string[];
  } {
    const revokedRewardIds = this._provisionalRewardIds.filter((id) => !this._committedPaidRewardIds.has(id));
    const committedEffectSet = new Set(this._committedEffects.map((e) => e.id));
    const revokedEffectIds = this._provisionalEffects.map((e) => e.id).filter((id) => !committedEffectSet.has(id));

    this._provisionalRewardIds = [];
    this._provisionalEffects = [];

    if (revokedRewardIds.length > 0 || revokedEffectIds.length > 0) {
      this._revokedRewardIds = [...dedupeStrings([...this._revokedRewardIds, ...revokedRewardIds])];
      this._revokedEffectIds = [...dedupeStrings([...this._revokedEffectIds, ...revokedEffectIds])];
      this._emit('home.rewards_revoked', `Revoked uncommitted home favors (${reason}).`, {
        reason,
        revokedRewardIds,
        revokedEffectIds,
      });
    }
    return {
      revokedRewardIds: Object.freeze(revokedRewardIds),
      revokedEffectIds: Object.freeze(revokedEffectIds),
    };
  }

  private _dropActiveConversationForOrder(orderId: string): {
    readonly droppedResidentIds: readonly string[];
    readonly storedUnreadLineCount: number;
  } {
    const conv = this._activeConversation;
    if (!conv || conv.status !== 'playing') {
      return { droppedResidentIds: [], storedUnreadLineCount: 0 };
    }
    const resident = this.homeSpec.residents.find((r) => r.id === conv.residentId);
    let storedUnreadLineCount = 0;
    if (resident) {
      for (let i = conv.currentLineIndex + 1; i < resident.dialogueLines.length; i++) {
        const line = resident.dialogueLines[i];
        const exists = this._conversationLog.some((e) => e.residentId === resident.id && e.lineId === line.id);
        if (!exists) {
          this._conversationLog.push(
            Object.freeze({
              residentId: resident.id,
              lineId: line.id,
              speaker: line.speaker,
              verbatimText: line.verbatimText,
              soundDescription: line.soundDescription,
              deliveryStatus: 'stored_unread' as const,
              recordedAtTick: this._simTick,
            })
          );
          storedUnreadLineCount += 1;
        }
      }
    }
    conv.status = 'dropped_by_order';
    this._emit('home.conversation_dropped', `Dropped optional home voice for order ${orderId}; stored unread lines.`, {
      residentId: conv.residentId,
      orderId,
      storedUnreadLineCount,
    });
    return { droppedResidentIds: Object.freeze([conv.residentId]), storedUnreadLineCount };
  }

  getEconomy(): CampaignHomeEconomyState {
    return ZERO_HOME_ECONOMY;
  }

  getUnits(): readonly CampaignHomeUnitState[] {
    return Object.freeze([...this._units.values()].sort((a, b) => a.id - b.id).map(cloneUnitState));
  }

  getZones(): readonly CampaignHomeZoneSpec[] {
    return this.homeSpec.zones;
  }

  getZone(kindOrId: CampaignHomeZoneKind | string): CampaignHomeZoneSpec | null {
    return this.homeSpec.zones.find((z) => z.id === kindOrId || z.kind === kindOrId) ?? null;
  }

  getResidents(): readonly CampaignHomeResidentSpec[] {
    return this.homeSpec.residents;
  }

  getParkedNeighborVehicles(): readonly CampaignHomeNeighborVehicleState[] {
    return Object.freeze(
      this.homeSpec.parkedNeighborVehicles.map((v) =>
        Object.freeze({ ...v, observed: this._observedVehicleIds.has(v.id) })
      )
    );
  }

  getOutingState(): CampaignHomeOutingSnapshot {
    return Object.freeze({
      visitId: this.visitId,
      status: this._outingStatus,
      assignedUnitIds: Object.freeze([...this._assignedUnitIds]),
      acceptCount: this._acceptCount,
      cancelCount: this._cancelCount,
      returnToBayCount: this._returnToBayCount,
      completionCount: this._completionCount,
      clockStarted: this._clockStarted,
      clockElapsedMs: this._clockElapsedMs,
      completedStepIds: Object.freeze([...this._completedStepIds]),
      selectedChoiceId: this._selectedChoiceId,
      provisionalEffects: Object.freeze([...this._provisionalEffects]),
      provisionalRewardIds: Object.freeze([...this._provisionalRewardIds]),
      committedEffects: Object.freeze([...this._committedEffects]),
      committedPaidRewardIds: Object.freeze([...this._committedPaidRewardIds].sort()),
      revokedRewardIds: Object.freeze([...this._revokedRewardIds]),
      revokedEffectIds: Object.freeze([...this._revokedEffectIds]),
      heardChoiceIds: Object.freeze([...this._heardChoiceIds]),
    });
  }

  getConversationLog(): readonly CampaignHomeConversationLogEntry[] {
    return Object.freeze([...this._conversationLog]);
  }

  getEvents(): readonly CampaignHomeEvent[] {
    return Object.freeze([...this._events]);
  }

  getCheckpoints(): readonly CampaignHomeCheckpoint[] {
    return Object.freeze(
      this._checkpointOrder
        .map((id) => this._checkpoints.get(id))
        .filter((cp): cp is CampaignHomeCheckpoint => Boolean(cp))
    );
  }

  step(dtMs = CAMPAIGN_HOME_STEP_MS): void {
    const delta = Math.max(1, Math.round(dtMs));
    this._simTick += 1;
    this._simTimeMs += delta;

    // Outing clock advances ONLY while an outing is active after deliberate acceptance.
    if (this._outingStatus === 'active' && this._clockStarted) {
      this._clockElapsedMs += delta;
    }

    const conv = this._activeConversation;
    if (conv && conv.status === 'playing') {
      const resident = this.homeSpec.residents.find((r) => r.id === conv.residentId);
      if (resident) {
        conv.lineElapsedMs += delta;
        const curLine = resident.dialogueLines[conv.currentLineIndex];
        if (!curLine) {
          conv.status = 'completed';
        } else if (conv.lineElapsedMs >= curLine.durationMs) {
          conv.lineElapsedMs = 0;
          conv.currentLineIndex += 1;
          const nextLine = resident.dialogueLines[conv.currentLineIndex];
          if (nextLine) {
            conv.spokenLineIds.push(nextLine.id);
            conv.unreadLineIds = conv.unreadLineIds.filter((id) => id !== nextLine.id);
            this._conversationLog.push(
              Object.freeze({
                residentId: resident.id,
                lineId: nextLine.id,
                speaker: nextLine.speaker,
                verbatimText: nextLine.verbatimText,
                soundDescription: nextLine.soundDescription,
                deliveryStatus: 'spoken' as const,
                recordedAtTick: this._simTick,
              })
            );
          } else {
            conv.status = 'completed';
          }
        }
      }
    }
  }

  talkToResident(residentId: string): CampaignHomeResidentConversationView {
    const resident = this.homeSpec.residents.find((r) => r.id === residentId);
    if (!resident) {
      throw new CampaignHomeError('INVALID_RESIDENT', `Unknown home resident "${residentId}" in ${this.homeId}.`);
    }
    const first = resident.dialogueLines[0];
    const conv: MutableConversation = {
      residentId: resident.id,
      residentName: resident.name,
      status: first ? 'playing' : 'completed',
      currentLineIndex: 0,
      lineElapsedMs: 0,
      spokenLineIds: first ? [first.id] : [],
      unreadLineIds: resident.dialogueLines.slice(1).map((l) => l.id),
    };
    this._activeConversation = conv;
    let latestLine: CampaignHomeConversationLogEntry | null = null;
    if (first) {
      latestLine = Object.freeze({
        residentId: resident.id,
        lineId: first.id,
        speaker: first.speaker,
        verbatimText: first.verbatimText,
        soundDescription: first.soundDescription,
        deliveryStatus: 'spoken' as const,
        recordedAtTick: this._simTick,
      });
      this._conversationLog.push(latestLine);
    }
    this._emit('home.conversation_started', `Started resident conversation with ${resident.name}.`, {
      residentId: resident.id,
    });
    return Object.freeze({
      kind: 'resident_conversation' as const,
      residentId: resident.id,
      residentName: resident.name,
      role: resident.role,
      conversation: cloneConversationState(conv)!,
      latestLine,
    });
  }

  inspectIdleView(
    kind: CampaignHomeIdleViewKind,
    options?: { readonly residentId?: string; readonly profile?: CampaignCommandProfileRecord }
  ): CampaignHomeIdleView {
    const profile = options?.profile ?? this._initialProfileSnapshot;
    if (kind === 'resident_conversation') {
      const residentId = options?.residentId ?? this.homeSpec.residents[0]?.id;
      if (!residentId) {
        throw new CampaignHomeError('INVALID_RESIDENT', `No residents available in ${this.homeId}.`);
      }
      const view = this.talkToResident(residentId);
      this._emit('home.idle_view_inspected', `Inspected idle view: resident_conversation (${residentId}).`, { kind });
      return view;
    }

    if (kind === 'roster_board') {
      const zone = this.getZone('roster_board');
      const ledger = readCommandHomeFavorLedger(profile);
      const visitSummaries = listCommandHomeVisitIds(this.commandId).map((vid) => {
        const rec = profile.homeVisitRecords[vid];
        return Object.freeze({
          visitId: vid,
          state: rec.state,
          archivedFromDecline: rec.archivedFromDecline,
          archiveEndingHeard: rec.archiveEndingHeard,
        });
      });
      const view: CampaignHomeIdleView = Object.freeze({
        kind: 'roster_board' as const,
        zoneLabel: zone?.label ?? 'Roster board',
        commandId: this.commandId,
        completedMissionCount: profile.completedMissionIds.length,
        totalMissions: 9 as const,
        highestUnlockedChapter: resolveHighestUnlockedChapterIndex(this.commandId, profile.unlockedMissionIds),
        historicalChapterIndex: this.historicalChapterIndex,
        standingPlanCounts: Object.freeze({
          buildings: profile.earnedPlans.buildings.length,
          units: profile.earnedPlans.units.length,
          research: profile.earnedPlans.research.length,
          doctrines: profile.earnedPlans.doctrines.length,
        }),
        visitSummaries: Object.freeze(visitSummaries),
        persistedFavorCount: ledger.allEffects.length,
      });
      this._emit('home.idle_view_inspected', `Inspected idle view: ${kind}.`, { kind });
      return view;
    }

    if (kind === 'public_line') {
      const zone = this.getZone('public_line');
      const postFracture = this.mode === 'post_fracture_idle' || profile.endingCompleted;
      const visitIdx: CampaignHomeVisitIndex = this.outingSpec?.visitIndex ?? 1;
      const view: CampaignHomeIdleView = Object.freeze({
        kind: 'public_line' as const,
        zoneLabel: zone?.label ?? 'Public line',
        commandId: this.commandId,
        sceneryNote: postFracture
          ? this.homeSpec.postFractureDescription
          : (this.outingSpec?.sceneryShift ?? this.homeSpec.publicLineByVisit[visitIdx]),
        neighborhoodLine: this.homeSpec.publicLineByVisit[visitIdx],
        postFracture,
        epilogueDetail: postFracture ? this.homeSpec.postFractureEpilogueDetail : null,
      });
      this._emit('home.idle_view_inspected', `Inspected idle view: ${kind}.`, { kind });
      return view;
    }

    const zone = this.getZone('tomorrows_work');
    const nextMid = this.outingSpec?.nextMissionId ?? resolveNextMissionForProfile(profile);
    const nextMission = nextMid ? getCampaignMission(nextMid, this._catalog) : undefined;
    const view: CampaignHomeIdleView = Object.freeze({
      kind: 'tomorrows_work' as const,
      zoneLabel: zone?.label ?? "Tomorrow's work",
      commandId: this.commandId,
      nextMissionId: nextMission?.id ?? null,
      nextMissionTitle: nextMission?.title ?? null,
      location: nextMission?.map.location ?? null,
      districtTitle: nextMission?.map.districtTitle ?? null,
      openingCue: nextMission?.narrative.openingCue ?? null,
      basePreset: nextMission?.economy.basePreset ?? null,
      hidesFuturePlans: true as const,
    });
    this._emit('home.idle_view_inspected', `Inspected idle view: ${kind}.`, { kind });
    return view;
  }

  observeNeighborVehicle(vehicleId: string, unitId?: number): CampaignHomeObservationResult {
    const vehicle = this.homeSpec.parkedNeighborVehicles.find((v) => v.id === vehicleId);
    if (!vehicle) {
      throw new CampaignHomeError('INVALID_VEHICLE', `Unknown neighbor vehicle "${vehicleId}" in ${this.homeId}.`);
    }
    if (unitId !== undefined) this._requireUnit(unitId);
    this._observedVehicleIds.add(vehicle.id);
    const state: CampaignHomeNeighborVehicleState = Object.freeze({ ...vehicle, observed: true });
    this._emit('home.neighbor_vehicle_observed', `Observed parked ${vehicle.displayName} (0 plans unlocked).`, {
      vehicleId: vehicle.id,
      unitType: vehicle.unitType,
      grantsProductionPlan: false,
    });
    return Object.freeze({
      observed: true,
      vehicle: state,
      grantedPlanIds: Object.freeze([]) as readonly never[],
      rosterMutated: false as const,
    });
  }

  issueMoveOrder(unitId: number, order: CampaignHomeMoveOrderInput): CampaignHomeMoveResult {
    const unit = this._requireUnit(unitId);
    const orderId = order.orderId?.trim() || `${this.homeId}:move:${++this._orderSeq}`;
    const dropped =
      order.urgent !== false
        ? this._dropActiveConversationForOrder(orderId)
        : { droppedResidentIds: [] as readonly string[], storedUnreadLineCount: 0 };

    unit.coord = order.coord;
    unit.x = order.x;
    unit.z = order.z;
    unit.lastOrderId = orderId;

    let cancelledOuting = false;
    let revokedRewardIds: readonly string[] = [];
    if (order.cancelOutingOnMoveAway && (this._outingStatus === 'active' || this._outingStatus === 'ready_to_return')) {
      const cancelRes = this.cancelOuting('move_away');
      cancelledOuting = cancelRes.cancelled;
      revokedRewardIds = cancelRes.revokedRewardIds;
    }

    this._emit('home.unit_moved', `${unit.callsign} moved to ${order.coord} (${order.x}, ${order.z}).`, {
      unitId: unit.id,
      orderId,
      coord: order.coord,
      cancelledOuting,
    });
    return Object.freeze({
      moved: true,
      unit: cloneUnitState(unit),
      droppedConversationResidentIds: dropped.droppedResidentIds,
      storedUnreadLineCount: dropped.storedUnreadLineCount,
      cancelledOuting,
      revokedRewardIds,
    });
  }

  moveUnitToZone(
    unitId: number,
    zoneKindOrId: CampaignHomeZoneKind | string,
    options?: { readonly urgent?: boolean; readonly cancelOutingOnMoveAway?: boolean }
  ): CampaignHomeMoveResult {
    const zone = this.getZone(zoneKindOrId);
    if (!zone) {
      throw new CampaignHomeError('INVALID_HOME', `Unknown home zone "${zoneKindOrId}" in ${this.homeId}.`);
    }
    return this.issueMoveOrder(unitId, {
      coord: zone.coord,
      x: zone.x,
      z: zone.z,
      urgent: options?.urgent,
      cancelOutingOnMoveAway: options?.cancelOutingOnMoveAway,
    });
  }

  acceptOuting(unitId?: number, options?: { readonly requireProximity?: boolean }): CampaignHomeAcceptResult {
    if (!this.outingSpec || !this.visitId) {
      return Object.freeze({
        accepted: false,
        reason: 'NO_OUTING_AVAILABLE',
        outingStatus: this._outingStatus,
        assignedUnitId: null,
        checkpointId: null,
      });
    }
    if (this._outingStatus !== 'available' && this._outingStatus !== 'cancelled' && this._outingStatus !== 'declined') {
      return Object.freeze({
        accepted: false,
        reason: `OUTING_STATUS_${this._outingStatus.toUpperCase()}`,
        outingStatus: this._outingStatus,
        assignedUnitId: this._assignedUnitIds[0] ?? null,
        checkpointId: null,
      });
    }

    const unit = this._requireUnit(unitId);
    const acceptZone = this.getZone('job_accept_spot');
    const requireProximity = options?.requireProximity !== false;
    if (
      requireProximity &&
      acceptZone &&
      dist2D(unit.x, unit.z, acceptZone.x, acceptZone.z) > acceptZone.interactRadius
    ) {
      return Object.freeze({
        accepted: false,
        reason: 'OUT_OF_ACCEPT_RANGE',
        outingStatus: this._outingStatus,
        assignedUnitId: null,
        checkpointId: null,
      });
    }

    this._outingStatus = 'active';
    this._assignedUnitIds = [unit.id];
    this._acceptCount += 1;
    this._clockStarted = true;
    this._completedStepIds = [];
    this._selectedChoiceId = null;

    const cpId = `${this.visitId}:cp:start`;
    this.saveCheckpoint(cpId, `Outing accepted: ${this.outingSpec.title}`);
    this._emit('home.outing_accepted', `${unit.callsign} accepted home outing "${this.outingSpec.title}".`, {
      visitId: this.visitId,
      unitId: unit.id,
      mode: this.mode,
      checkpointId: cpId,
    });

    return Object.freeze({
      accepted: true,
      reason: null,
      outingStatus: this._outingStatus,
      assignedUnitId: unit.id,
      checkpointId: cpId,
    });
  }

  performOutingStep(stepId: string, unitId?: number): { readonly completed: boolean; readonly stepId: string } {
    if (!this.outingSpec || this._outingStatus !== 'active') {
      throw new CampaignHomeError(
        'OUTING_NOT_ACTIVE',
        `Cannot perform outing step "${stepId}" when outing is "${this._outingStatus}".`
      );
    }
    const step = this.outingSpec.steps.find((s) => s.id === stepId);
    if (!step) {
      throw new CampaignHomeError('INVALID_STEP', `Unknown outing step "${stepId}" for "${this.outingSpec.visitId}".`);
    }
    if (unitId !== undefined) {
      const unit = this._requireUnit(unitId);
      unit.coord = step.coord;
      unit.x = step.x;
      unit.z = step.z;
    }
    if (!this._completedStepIds.includes(step.id)) {
      this._completedStepIds.push(step.id);
    }
    this._emit('home.outing_step_completed', `Completed outing beat "${step.label}".`, {
      visitId: this.visitId,
      stepId: step.id,
    });
    return Object.freeze({ completed: true, stepId: step.id });
  }

  stageOutingOutcome(choiceId: string): {
    readonly staged: boolean;
    readonly choice: CampaignHomeOutingChoiceSpec;
    readonly provisionalEffects: readonly CampaignHomeFavorEffect[];
    readonly provisionalRewardIds: readonly string[];
    readonly isArchiveReplay: boolean;
  } {
    if (!this.outingSpec || (this._outingStatus !== 'active' && this._outingStatus !== 'ready_to_return')) {
      throw new CampaignHomeError(
        'OUTING_NOT_ACTIVE',
        `Cannot stage outcome "${choiceId}" when outing is "${this._outingStatus}".`
      );
    }
    const choice = this.outingSpec.choices.find((c) => c.id === choiceId);
    if (!choice) {
      throw new CampaignHomeError(
        'INVALID_CHOICE',
        `Choice "${choiceId}" is not valid for home visit "${this.outingSpec.visitId}".`
      );
    }

    this._selectedChoiceId = choice.id;
    if (!this._heardChoiceIds.includes(choice.id)) {
      this._heardChoiceIds.push(choice.id);
    }

    if (this.mode === 'archive_replay') {
      this._provisionalEffects = [];
      this._provisionalRewardIds = [];
      this._outingStatus = 'archive_heard';
      this._emit(
        'home.archive_ending_heard',
        `Heard archived outing ending "${choice.label}" without mutating record.`,
        {
          visitId: this.visitId,
          choiceId: choice.id,
        }
      );
      return Object.freeze({
        staged: true,
        choice,
        provisionalEffects: Object.freeze([]),
        provisionalRewardIds: Object.freeze([]),
        isArchiveReplay: true,
      });
    }

    const alreadyPaidVisit = this._committedPaidRewardIds.has(this.outingSpec.visitFavorRewardId);
    const provisionalEffects = alreadyPaidVisit
      ? []
      : choice.effects.filter((e) => !this._committedPaidRewardIds.has(e.rewardId));
    const provisionalRewardIds = alreadyPaidVisit
      ? []
      : dedupeStrings([this.outingSpec.visitFavorRewardId, ...provisionalEffects.map((e) => e.rewardId)]);

    this._provisionalEffects = [...provisionalEffects];
    this._provisionalRewardIds = [...provisionalRewardIds];
    this._outingStatus = 'ready_to_return';
    this._emit('home.outing_staged', `Staged outing outcome "${choice.label}" awaiting return to home bay.`, {
      visitId: this.visitId,
      choiceId: choice.id,
      provisionalRewardIds,
    });
    return Object.freeze({
      staged: true,
      choice,
      provisionalEffects: Object.freeze([...this._provisionalEffects]),
      provisionalRewardIds: Object.freeze([...this._provisionalRewardIds]),
      isArchiveReplay: false,
    });
  }

  cancelOuting(reason: CampaignHomeOutingCancelReason = 'player_cancelled'): CampaignHomeCancelResult {
    if (this._outingStatus !== 'active' && this._outingStatus !== 'ready_to_return') {
      return Object.freeze({
        cancelled: false,
        reason: null,
        outingStatus: this._outingStatus,
        revokedRewardIds: Object.freeze([]),
        revokedEffectIds: Object.freeze([]),
      });
    }

    const revoked = this._revokeUncommittedProvisional(`cancel:${reason}`);
    this._assignedUnitIds = [];
    this._completedStepIds = [];
    this._selectedChoiceId = null;
    this._clockStarted = false;
    this._cancelCount += 1;
    if (reason === 'returned_to_departure_bay') {
      this._returnToBayCount += 1;
    }
    this._outingStatus = 'cancelled';
    this._emit('home.outing_cancelled', `Cleanly cancelled home outing (${reason}).`, {
      visitId: this.visitId,
      reason,
      revokedRewardIds: revoked.revokedRewardIds,
    });
    return Object.freeze({
      cancelled: true,
      reason,
      outingStatus: this._outingStatus,
      revokedRewardIds: revoked.revokedRewardIds,
      revokedEffectIds: revoked.revokedEffectIds,
    });
  }

  returnToDepartureBay(unitId?: number, options?: { readonly requireProximity?: boolean }): CampaignHomeCancelResult {
    const unit = this._requireUnit(unitId);
    const bay = this.getZone('departure_bay');
    const requireProximity = options?.requireProximity !== false;
    if (requireProximity && bay && dist2D(unit.x, unit.z, bay.x, bay.z) > bay.interactRadius) {
      return Object.freeze({
        cancelled: false,
        reason: null,
        outingStatus: this._outingStatus,
        revokedRewardIds: Object.freeze([]),
        revokedEffectIds: Object.freeze([]),
      });
    }
    return this.cancelOuting('returned_to_departure_bay');
  }

  saveCheckpoint(checkpointId: string, label?: string): CampaignHomeCheckpoint {
    const cleanId = checkpointId.trim() || `${this.visitId ?? this.homeId}:cp:${this._simTick}`;
    const cp: CampaignHomeCheckpoint = Object.freeze({
      checkpointId: cleanId,
      label: label?.trim() || cleanId,
      savedAtTick: this._simTick,
      simTimeMs: this._simTimeMs,
      outingStatus: this._outingStatus,
      assignedUnitIds: Object.freeze([...this._assignedUnitIds]),
      completedStepIds: Object.freeze([...this._completedStepIds]),
      selectedChoiceId: this._selectedChoiceId,
      provisionalEffectIds: Object.freeze(this._provisionalEffects.map((e) => e.id)),
      provisionalRewardIds: Object.freeze([...this._provisionalRewardIds]),
      committedPaidRewardIds: Object.freeze([...this._committedPaidRewardIds].sort()),
      units: this.getUnits(),
      observedVehicleIds: Object.freeze([...this._observedVehicleIds].sort()),
      clockStarted: this._clockStarted,
      clockElapsedMs: this._clockElapsedMs,
      profileCheckpoint: Object.freeze({
        schemaVersion: CAMPAIGN_SCENARIO_SCHEMA_VERSION,
        checkpointId: cleanId,
        scenarioId: this.visitId ?? this.homeId,
        savedAtTick: this._simTick,
        savedAtSimSec: Math.round((this._simTimeMs / 1000) * 10) / 10,
        roadState: Object.freeze({ outingStatus: this._outingStatus }),
        civilianStates: Object.freeze({}),
        attachedParcels: Object.freeze({}),
        publicKnowledgeIds: Object.freeze([...this._observedVehicleIds].sort()),
        remainingWindowsSec: Object.freeze({}),
        dialogueLineVersions: Object.freeze<Record<string, string>>(
          this._selectedChoiceId ? { selectedChoice: this._selectedChoiceId } : {}
        ),
        paidFavorIds: Object.freeze([...this._committedPaidRewardIds].sort()),
      }),
    });
    if (!this._checkpoints.has(cleanId)) {
      this._checkpointOrder.push(cleanId);
    }
    this._checkpoints.set(cleanId, cp);
    this._emit('home.checkpoint_saved', `Saved home checkpoint "${cleanId}".`, {
      checkpointId: cleanId,
      outingStatus: cp.outingStatus,
      provisionalRewardCount: cp.provisionalRewardIds.length,
      committedPaidCount: cp.committedPaidRewardIds.length,
    });
    return cp;
  }

  retryFromCheckpoint(checkpointId?: string): CampaignHomeRetryResult {
    const targetId = checkpointId ?? this._checkpointOrder[this._checkpointOrder.length - 1];
    if (!targetId || !this._checkpoints.has(targetId)) {
      throw new CampaignHomeError(
        'CHECKPOINT_NOT_FOUND',
        `Home checkpoint "${String(targetId)}" not found in ${this.homeId}.`
      );
    }
    const cp = this._checkpoints.get(targetId)!;

    // Preserved permanently committed paid rewards can NEVER be un-paid on retry.
    const preservedPaid = new Set<string>([...this._committedPaidRewardIds, ...cp.committedPaidRewardIds]);
    const cpProvRewardSet = new Set(cp.provisionalRewardIds);
    const cpProvEffectSet = new Set(cp.provisionalEffectIds);
    const committedEffectSet = new Set(this._committedEffects.map((e) => e.id));

    // Any uncommitted provisional rewards/effects acquired AFTER the checkpoint are cleanly REVOKED!
    const revokedRewardIds = this._provisionalRewardIds.filter(
      (id) => !cpProvRewardSet.has(id) && !preservedPaid.has(id)
    );
    const revokedEffectIds = this._provisionalEffects
      .map((e) => e.id)
      .filter((id) => !cpProvEffectSet.has(id) && !committedEffectSet.has(id));

    this._simTick = cp.savedAtTick;
    this._simTimeMs = cp.simTimeMs;
    this._outingStatus = cp.outingStatus;
    this._assignedUnitIds = [...cp.assignedUnitIds];
    this._completedStepIds = [...cp.completedStepIds];
    this._selectedChoiceId = cp.selectedChoiceId;
    this._clockStarted = cp.clockStarted;
    this._clockElapsedMs = cp.clockElapsedMs;
    this._observedVehicleIds = new Set(cp.observedVehicleIds);
    this._committedPaidRewardIds = preservedPaid;
    for (const id of preservedPaid) {
      if (!this._rewardPayoutCounts.has(id)) this._rewardPayoutCounts.set(id, 1);
    }

    this._provisionalRewardIds = cp.provisionalRewardIds.filter((id) => !preservedPaid.has(id));
    this._provisionalEffects = cp.provisionalEffectIds
      .map((id) => FAVOR_EFFECT_BY_ID.get(id))
      .filter((e): e is CampaignHomeFavorEffect => e !== undefined && !preservedPaid.has(e.rewardId));

    this._units.clear();
    for (const u of cp.units) {
      this._units.set(u.id, { ...u });
    }

    if (revokedRewardIds.length > 0 || revokedEffectIds.length > 0) {
      this._revokedRewardIds = [...dedupeStrings([...this._revokedRewardIds, ...revokedRewardIds])];
      this._revokedEffectIds = [...dedupeStrings([...this._revokedEffectIds, ...revokedEffectIds])];
      this._emit(
        'home.rewards_revoked',
        `Revoked ${revokedRewardIds.length} uncommitted reward(s) on checkpoint retry.`,
        {
          checkpointId: targetId,
          revokedRewardIds,
          revokedEffectIds,
        }
      );
    }

    this._emit('home.checkpoint_restored', `Restored home checkpoint "${targetId}".`, {
      checkpointId: targetId,
      outingStatus: this._outingStatus,
      preservedPaidCount: preservedPaid.size,
    });

    return Object.freeze({
      restored: true,
      checkpointId: targetId,
      outingStatus: this._outingStatus,
      revokedRewardIds: Object.freeze(revokedRewardIds),
      revokedEffectIds: Object.freeze(revokedEffectIds),
      preservedCommittedPaidRewardIds: Object.freeze([...preservedPaid].sort()),
    });
  }

  returnAndCommitOuting(
    store: CampaignProfileStore,
    timestampIso = DEFAULT_PROFILE_TIMESTAMP_ISO
  ): CampaignHomeCommitResult {
    if (!this.outingSpec || !this.visitId) {
      throw new CampaignHomeError('OUTING_NOT_ACTIVE', `No home outing is active in ${this.homeId}.`);
    }
    if (!this._selectedChoiceId) {
      throw new CampaignHomeError(
        'OUTING_NOT_ACTIVE',
        `Stage an outing choice before returning and committing "${this.visitId}".`
      );
    }
    const choice = this.outingSpec.choices.find((c) => c.id === this._selectedChoiceId);
    if (!choice) {
      throw new CampaignHomeError('INVALID_CHOICE', `Invalid staged choice "${this._selectedChoiceId}".`);
    }

    const profile = store.commands[this.commandId];
    const ts = normalizeIsoTimestamp(timestampIso, store.updatedAtIso);
    const candidateRewardIds = dedupeStrings([
      this.outingSpec.visitFavorRewardId,
      ...choice.effects.map((e) => e.rewardId),
    ]);

    // Archive replay NEVER mutates completed missions, earned plans, standing choices, or pays rewards!
    if (this.mode === 'archive_replay') {
      const revisitRes = revisitHomeVisit(
        store,
        {
          visitId: this.visitId,
          commandId: this.commandId,
          heardChoiceId: choice.id,
          timestampIso: ts,
        },
        this._catalog
      );
      const alreadyPaid = candidateRewardIds.filter(
        (id) => profile.paidSideJobRewardIds.includes(id) || this._committedPaidRewardIds.has(id)
      );
      this._outingStatus = 'archive_heard';
      return Object.freeze({
        committed: true,
        wasArchiveReplay: true,
        store: revisitRes.store,
        profile: revisitRes.profile,
        visitRecord: revisitRes.visitRecord,
        ledger: readCommandHomeFavorLedger(revisitRes.profile),
        committedEffects: Object.freeze([]),
        newlyPaidRewardIds: Object.freeze([]),
        blockedDuplicateRewardIds: Object.freeze(alreadyPaid),
        heardChoiceId: choice.id,
        historicalChapterIndex: this.historicalChapterIndex,
        historicalChapterPlans: this.historicalChapterPlans,
      });
    }

    const existingPaid = new Set<string>([...profile.paidSideJobRewardIds, ...this._committedPaidRewardIds]);
    const visitRec = profile.homeVisitRecords[this.visitId];
    const alreadyCommitted =
      visitRec.state === 'completed' ||
      visitRec.state === 'declined' ||
      existingPaid.has(this.outingSpec.visitFavorRewardId);

    if (alreadyCommitted) {
      this._provisionalEffects = [];
      this._provisionalRewardIds = [];
      this._emit('home.reward_duplicate_blocked', `Blocked duplicate returning favor payout for "${this.visitId}".`, {
        visitId: this.visitId,
        blockedDuplicateRewardIds: candidateRewardIds,
      });
      return Object.freeze({
        committed: false,
        wasArchiveReplay: false,
        store,
        profile,
        visitRecord: visitRec,
        ledger: readCommandHomeFavorLedger(profile),
        committedEffects: Object.freeze([]),
        newlyPaidRewardIds: Object.freeze([]),
        blockedDuplicateRewardIds: Object.freeze(candidateRewardIds),
        heardChoiceId: choice.id,
        historicalChapterIndex: this.historicalChapterIndex,
        historicalChapterPlans: this.historicalChapterPlans,
      });
    }

    const storyFlags = buildHomeVisitStoryFlags(this.visitId, choice);
    const archiveItemIds = dedupeStrings([
      ...(choice.archiveItemIds ?? []),
      ...choice.effects.filter((e) => e.category === 'letter').map((e) => `home:letter:${e.id}`),
    ]);
    const discoveries = [
      {
        id: `${this.visitId}:choice:${choice.id}`,
        kind: 'witnessed' as const,
        title: `${this.outingSpec.title} · ${choice.label}`,
        summary: choice.summary,
        homeVisitId: this.visitId,
      },
    ];

    const choiceRes = recordHomeVisitChoice(
      store,
      {
        visitId: this.visitId,
        commandId: this.commandId,
        choiceId: choice.id,
        choiceSummary: choice.summary,
        storyFlags,
        discoveries,
        archiveItemIds,
        timestampIso: ts,
      },
      this._catalog
    );

    const newlyPaidRewardIds = candidateRewardIds.filter((id) => !existingPaid.has(id));
    const blockedDuplicateRewardIds = candidateRewardIds.filter((id) => existingPaid.has(id));
    const nextPaidIds = dedupeStrings([...choiceRes.profile.paidSideJobRewardIds, ...newlyPaidRewardIds]);
    const finalProfile: CampaignCommandProfileRecord = {
      ...choiceRes.profile,
      paidSideJobRewardIds: nextPaidIds,
    };
    const finalStore: CampaignProfileStore = {
      ...choiceRes.store,
      commands: {
        ...choiceRes.store.commands,
        [this.commandId]: finalProfile,
      },
    };

    this._outingStatus = 'completed';
    this._completionCount += 1;
    this._provisionalEffects = [];
    this._provisionalRewardIds = [];
    this._committedEffects = [...choice.effects];
    for (const id of newlyPaidRewardIds) {
      this._committedPaidRewardIds.add(id);
      this._rewardPayoutCounts.set(id, (this._rewardPayoutCounts.get(id) ?? 0) + 1);
    }

    this._emit('home.outing_committed', `Committed home outing "${this.outingSpec.title}" (${choice.id}).`, {
      visitId: this.visitId,
      choiceId: choice.id,
      newlyPaidRewardIds,
      effectCount: choice.effects.length,
    });

    return Object.freeze({
      committed: true,
      wasArchiveReplay: false,
      store: finalStore,
      profile: finalProfile,
      visitRecord: choiceRes.visitRecord,
      ledger: readCommandHomeFavorLedger(finalProfile),
      committedEffects: Object.freeze([...choice.effects]),
      newlyPaidRewardIds: Object.freeze(newlyPaidRewardIds),
      blockedDuplicateRewardIds: Object.freeze(blockedDuplicateRewardIds),
      heardChoiceId: choice.id,
      historicalChapterIndex: this.historicalChapterIndex,
      historicalChapterPlans: this.historicalChapterPlans,
    });
  }

  departToNextMission(store: CampaignProfileStore, options: CampaignHomeDepartOptions = {}): CampaignHomeDepartResult {
    const ts = normalizeIsoTimestamp(options.timestampIso, store.updatedAtIso);
    const revoked = this._revokeUncommittedProvisional('depart_before_commit');
    this._dropActiveConversationForOrder(`${this.homeId}:depart`);

    let nextStore = store;
    let declinedVisitId: CampaignHomeVisitId | null = null;
    if (
      this.mode === 'live' &&
      this.visitId &&
      options.declineIfUnfinished !== false &&
      nextStore.commands[this.commandId].homeVisitStates[this.visitId] === 'available'
    ) {
      const dec = declineHomeVisit(
        nextStore,
        {
          visitId: this.visitId,
          commandId: this.commandId,
          timestampIso: ts,
        },
        this._catalog
      );
      nextStore = dec.store;
      declinedVisitId = this.visitId;
      this._outingStatus = 'declined';
      this._emit('home.outing_declined', `Declined optional home visit "${this.visitId}" and archived it.`, {
        visitId: this.visitId,
      });
    }

    const finalProfile = nextStore.commands[this.commandId];
    const targetMissionId =
      options.nextMissionId ?? this.outingSpec?.nextMissionId ?? resolveNextMissionForProfile(finalProfile);
    const nextMissionPlan = targetMissionId
      ? prepareNextMissionLaunch(finalProfile, targetMissionId, this, this._catalog)
      : null;

    this._emit('home.departed', `Departed ${this.homeSpec.title} toward ${targetMissionId ?? 'command desk'}.`, {
      declinedVisitId,
      targetMissionId,
      revokedRewardIds: revoked.revokedRewardIds,
    });

    return Object.freeze({
      departed: true,
      declinedVisitId,
      revokedRewardIds: revoked.revokedRewardIds,
      store: nextStore,
      profile: finalProfile,
      nextMissionPlan,
    });
  }

  serializeState(): CampaignHomeSessionSnapshot {
    const sortedCounts = Object.fromEntries(
      Array.from(this._rewardPayoutCounts.entries()).sort((lhs, rhs) =>
        lhs[0] < rhs[0] ? -1 : lhs[0] > rhs[0] ? 1 : 0
      )
    );
    return Object.freeze({
      schemaVersion: CAMPAIGN_HOMES_SCHEMA_VERSION,
      commandId: this.commandId,
      homeId: this.homeId,
      visitId: this.visitId,
      mode: this.mode,
      historicalChapterIndex: this.historicalChapterIndex,
      simTick: this._simTick,
      simTimeMs: this._simTimeMs,
      rules: this.rules,
      economy: ZERO_HOME_ECONOMY,
      units: this.getUnits(),
      parkedNeighborVehicles: this.getParkedNeighborVehicles(),
      outing: this.getOutingState(),
      activeConversation: cloneConversationState(this._activeConversation),
      conversationLog: this.getConversationLog(),
      checkpointIds: Object.freeze([...this._checkpointOrder]),
      checkpoints: this.getCheckpoints(),
      rewardPayoutCounts: Object.freeze(sortedCounts),
    });
  }

  restoreState(snapshot: CampaignHomeSessionSnapshot): void {
    if (snapshot.commandId !== this.commandId || snapshot.homeId !== this.homeId) {
      throw new CampaignHomeError(
        'COMMAND_MISMATCH',
        `Snapshot belongs to "${snapshot.homeId}", not "${this.homeId}".`
      );
    }
    this._simTick = snapshot.simTick;
    this._simTimeMs = snapshot.simTimeMs;
    this._units.clear();
    for (const u of snapshot.units) {
      this._units.set(u.id, { ...u });
    }
    this._observedVehicleIds = new Set(snapshot.parkedNeighborVehicles.filter((v) => v.observed).map((v) => v.id));
    this._outingStatus = snapshot.outing.status;
    this._assignedUnitIds = [...snapshot.outing.assignedUnitIds];
    this._acceptCount = snapshot.outing.acceptCount;
    this._cancelCount = snapshot.outing.cancelCount;
    this._returnToBayCount = snapshot.outing.returnToBayCount;
    this._completionCount = snapshot.outing.completionCount;
    this._clockStarted = snapshot.outing.clockStarted;
    this._clockElapsedMs = snapshot.outing.clockElapsedMs;
    this._completedStepIds = [...snapshot.outing.completedStepIds];
    this._selectedChoiceId = snapshot.outing.selectedChoiceId;
    this._provisionalEffects = [...snapshot.outing.provisionalEffects];
    this._provisionalRewardIds = [...snapshot.outing.provisionalRewardIds];
    this._committedEffects = [...snapshot.outing.committedEffects];
    this._committedPaidRewardIds = new Set(snapshot.outing.committedPaidRewardIds);
    this._revokedRewardIds = [...snapshot.outing.revokedRewardIds];
    this._revokedEffectIds = [...snapshot.outing.revokedEffectIds];
    this._heardChoiceIds = [...snapshot.outing.heardChoiceIds];
    this._rewardPayoutCounts = new Map(Object.entries(snapshot.rewardPayoutCounts));
    this._activeConversation = snapshot.activeConversation
      ? {
          residentId: snapshot.activeConversation.residentId,
          residentName: snapshot.activeConversation.residentName,
          status: snapshot.activeConversation.status,
          currentLineIndex: snapshot.activeConversation.currentLineIndex,
          lineElapsedMs: snapshot.activeConversation.lineElapsedMs,
          spokenLineIds: [...snapshot.activeConversation.spokenLineIds],
          unreadLineIds: [...snapshot.activeConversation.unreadLineIds],
        }
      : null;
    this._conversationLog = [...snapshot.conversationLog];
    this._checkpoints.clear();
    this._checkpointOrder = [];
    for (const cp of snapshot.checkpoints) {
      this._checkpoints.set(cp.checkpointId, cp);
      this._checkpointOrder.push(cp.checkpointId);
    }
  }

  auditInvariants(profile?: CampaignCommandProfileRecord): CampaignHomeInvariantReport {
    const violations: CampaignHomeInvariantViolation[] = [];

    if (
      this.rosterPolicy.hasAnyProduction ||
      this.rosterPolicy.visibleTabs.length > 0 ||
      this.rosterPolicy.visiblePowers.length > 0 ||
      this.rosterPolicy.allowedBuildableBuildings.size > 0 ||
      this.rosterPolicy.allowedTrainableUnits.size > 0
    ) {
      violations.push({
        code: 'HOME_PRODUCTION_LEAK',
        subjectId: this.homeId,
        message: `Home roster policy in "${this.homeId}" must disable all combat production.`,
      });
    }

    const econ = this.getEconomy();
    if (
      econ.credits !== 0 ||
      econ.alloy !== 0 ||
      econ.powerGenerated !== 0 ||
      econ.powerConsumed !== 0 ||
      econ.upkeepAccrued !== 0 ||
      econ.idleEarningsAccrued !== 0
    ) {
      violations.push({
        code: 'HOME_ECONOMY_NONZERO',
        subjectId: this.homeId,
        message: `Home economy in "${this.homeId}" must remain zero with no upkeep or idle earnings.`,
      });
    }

    if (this.rules.matchmakingEnabled) {
      violations.push({
        code: 'HOME_MATCHMAKING_ENABLED',
        subjectId: this.homeId,
        message: `Matchmaking must be disabled in walkable home "${this.homeId}".`,
      });
    }

    for (const [rewardId, count] of this._rewardPayoutCounts.entries()) {
      if (count > 1) {
        violations.push({
          code: 'DUPLICATE_REWARD_PAYOUT',
          subjectId: rewardId,
          message: `Home reward "${rewardId}" was paid ${count} times.`,
        });
      }
    }

    for (const effect of [...this._provisionalEffects, ...this._committedEffects]) {
      if (effect.commandId !== this.commandId) {
        violations.push({
          code: 'CROSS_COMMAND_FAVOR_LEAK',
          subjectId: effect.id,
          message: `Favor "${effect.id}" belongs to "${effect.commandId}", not "${this.commandId}".`,
        });
      }
    }

    if (profile) {
      for (const vehicle of this.homeSpec.parkedNeighborVehicles) {
        if (
          this._observedVehicleIds.has(vehicle.id) &&
          this.historicalChapterIndex < vehicle.unlocksAtMissionIndex &&
          this.rosterPolicy.allowedTrainableUnits.has(vehicle.unitType)
        ) {
          violations.push({
            code: 'NEIGHBOR_VEHICLE_UNLOCKED_PLAN',
            subjectId: vehicle.id,
            message: `Observing parked "${vehicle.displayName}" illegally unlocked "${vehicle.unitType}".`,
          });
        }
      }

      if (this.mode === 'archive_replay') {
        const init = this._initialProfileSnapshot;
        if (
          profile.completedMissionIds.join(',') !== init.completedMissionIds.join(',') ||
          !plansEqual(profile.earnedPlans, init.earnedPlans) ||
          profile.paidSideJobRewardIds.join(',') !== init.paidSideJobRewardIds.join(',')
        ) {
          violations.push({
            code: 'ARCHIVE_REPLAY_MUTATED_PROGRESS',
            subjectId: this.visitId ?? this.homeId,
            message: 'Archive replay mutated completed missions, standing earned plans, or paid rewards.',
          });
        }
      }
    }

    return Object.freeze({ ok: violations.length === 0, violations: Object.freeze(violations) });
  }
}

export function createCampaignHomeSession(options: CreateCampaignHomeSessionOptions): CampaignHomeSession {
  return new CampaignHomeSessionImpl(options);
}

export function openHomeSessionFromStore(
  store: CampaignProfileStore,
  commandId: CampaignCommandId,
  visitId?: CampaignHomeVisitId | null,
  options?: {
    readonly mode?: CampaignHomeSessionMode;
    readonly allowIdleWithoutOuting?: boolean;
    readonly catalog?: CampaignCatalog;
  }
): CampaignHomeSession {
  if (!isCampaignCommandId(commandId)) {
    throw new CampaignHomeError('INVALID_COMMAND', `Unknown campaign command "${String(commandId)}".`);
  }
  return createCampaignHomeSession({
    commandId,
    profile: store.commands[commandId],
    visitId,
    mode: options?.mode,
    allowIdleWithoutOuting: options?.allowIdleWithoutOuting,
    catalog: options?.catalog,
  });
}

// ============================================================================
// Programmatic Winnability Verification When Declining Every Home Job
// ============================================================================

/**
 * Verifies end-to-end for one command that declining all three optional home visits
 * leaves every mission (01..09) and the shared Last Lift ending 100% winnable with
 * full chapter plan grants intact, zero favors required, zero resource leaks, and
 * archive replay working cleanly without mutating the completed campaign record.
 */
export function verifyAllDeclinedCommandRoute(
  commandId: CampaignCommandId,
  catalog: CampaignCatalog = CAMPAIGN_CATALOG
): CampaignDeclinedRouteVerification {
  const issues: string[] = [];
  let store = createFreshCampaignProfileStore('2026-09-01T08:00:00.000Z');
  const otherBaselines = Object.fromEntries(
    CAMPAIGN_COMMAND_ORDER.filter((c) => c !== commandId).map((c) => [c, JSON.stringify(store.commands[c])])
  );

  let fullChapterPlansIntact = true;
  let zeroResourceLeaks = true;
  const declinedVisitIds: CampaignHomeVisitId[] = [];
  const visitAfterChapter = new Map<number, CampaignHomeVisitId>([
    [1, `${commandId}-visit-1` as CampaignHomeVisitId],
    [4, `${commandId}-visit-2` as CampaignHomeVisitId],
    [7, `${commandId}-visit-3` as CampaignHomeVisitId],
  ]);

  for (let m = 1; m <= 9; m++) {
    const idx = m as CampaignMissionIndex;
    const mid = makeMissionId(commandId, idx);
    const launch = prepareNextMissionLaunch(store.commands[commandId], mid, null, catalog);
    if (!launch.resourceLeakAudit.ok) {
      zeroResourceLeaks = false;
      issues.push(`Mission ${mid} launch audit failed: ${launch.resourceLeakAudit.violations.join('; ')}`);
    }

    const vic = recordMissionVictory(
      store,
      {
        missionId: mid,
        difficulty: 'standard',
        durationSec: 360 + idx * 30,
        timestampIso: `2026-09-01T08:0${idx}:00.000Z`,
      },
      catalog
    );
    store = vic.store;

    const expectedHighest = (idx < 9 ? idx + 1 : 9) as CampaignMissionIndex;
    const expectedPlans = buildChapterPlansForMission(commandId, expectedHighest);
    if (!plansEqual(vic.profile.earnedPlans, expectedPlans)) {
      fullChapterPlansIntact = false;
      issues.push(`Earned plans after ${mid} diverged from canonical chapter ${expectedHighest} plans.`);
    }

    const visitId = visitAfterChapter.get(idx);
    if (visitId) {
      const session = openHomeSessionFromStore(store, commandId, visitId, { catalog });
      const inv = session.auditInvariants(store.commands[commandId]);
      if (!inv.ok) {
        issues.push(`Home session invariant failed on ${visitId}: ${inv.violations.map((v) => v.message).join('; ')}`);
      }
      const depart = session.departToNextMission(store, {
        timestampIso: `2026-09-01T09:0${idx}:00.000Z`,
      });
      store = depart.store;
      if (depart.declinedVisitId !== visitId) {
        issues.push(`Expected direct departure to decline and archive ${visitId}.`);
      } else {
        declinedVisitIds.push(visitId);
      }
      if (!depart.nextMissionPlan || !depart.nextMissionPlan.resourceLeakAudit.ok) {
        zeroResourceLeaks = false;
        issues.push(`Next mission launch after declining ${visitId} failed resource leak audit.`);
      }
    }
  }

  const road = catalog.ending.roadChoices[commandId];
  const endRes = recordLastFreightCard(
    store,
    {
      commandId,
      optionId: road.options[0].id,
      timestampIso: '2026-09-01T12:00:00.000Z',
    },
    catalog
  );
  store = endRes.store;

  const finalProfile = store.commands[commandId];
  const ledger = readCommandHomeFavorLedger(finalProfile);
  const allDeclinedArchived = listCommandHomeVisitIds(commandId).every((vid) => {
    const rec = finalProfile.homeVisitRecords[vid];
    return rec.state === 'declined' && rec.archived && rec.archivedFromDecline;
  });
  const zeroFavorsRequired = ledger.allEffects.length === 0 && ledger.paidRewardIds.length === 0;

  // Verify archive replay of a declined visit after finishing the campaign leaves the completed record untouched!
  const beforeReplaySnapshot = JSON.stringify({
    completedMissionIds: finalProfile.completedMissionIds,
    earnedPlans: finalProfile.earnedPlans,
    paidSideJobRewardIds: finalProfile.paidSideJobRewardIds,
    localStoryFlags: finalProfile.localStoryFlags,
    lastFreightCard: finalProfile.lastFreightCard,
  });
  const visit1Id = `${commandId}-visit-1` as CampaignHomeVisitId;
  const replaySession = openHomeSessionFromStore(store, commandId, visit1Id, { catalog });
  const replayUnitId = replaySession.getUnits()[0].id;
  replaySession.moveUnitToZone(replayUnitId, 'job_accept_spot');
  replaySession.acceptOuting(replayUnitId);
  const firstChoiceId = replaySession.outingSpec!.choices[0].id;
  replaySession.stageOutingOutcome(firstChoiceId);
  const replayCommit = replaySession.returnAndCommitOuting(store, '2026-09-01T13:00:00.000Z');
  const afterReplayProfile = replayCommit.profile;
  const afterReplaySnapshot = JSON.stringify({
    completedMissionIds: afterReplayProfile.completedMissionIds,
    earnedPlans: afterReplayProfile.earnedPlans,
    paidSideJobRewardIds: afterReplayProfile.paidSideJobRewardIds,
    localStoryFlags: afterReplayProfile.localStoryFlags,
    lastFreightCard: afterReplayProfile.lastFreightCard,
  });
  const archiveReplayPreservesRecord =
    replaySession.mode === 'archive_replay' &&
    replaySession.historicalChapterIndex === 1 &&
    replayCommit.wasArchiveReplay &&
    replayCommit.newlyPaidRewardIds.length === 0 &&
    afterReplayProfile.homeVisitRecords[visit1Id].state === 'declined' &&
    afterReplayProfile.homeVisitRecords[visit1Id].archivedFromDecline &&
    afterReplayProfile.homeVisitRecords[visit1Id].archiveEndingHeard &&
    beforeReplaySnapshot === afterReplaySnapshot;

  if (!archiveReplayPreservesRecord) {
    issues.push(`Archive replay of declined ${visit1Id} altered completed campaign record.`);
  }

  const otherCommandsUntouched = CAMPAIGN_COMMAND_ORDER.filter((c) => c !== commandId).every(
    (c) => JSON.stringify(replayCommit.store.commands[c]) === otherBaselines[c]
  );
  if (!otherCommandsUntouched) {
    issues.push(`Other commands were mutated during ${commandId} verification.`);
  }

  const winnable =
    issues.length === 0 &&
    finalProfile.completedMissionIds.length === 9 &&
    allDeclinedArchived &&
    finalProfile.endingUnlocked &&
    finalProfile.endingCompleted &&
    fullChapterPlansIntact &&
    zeroFavorsRequired &&
    zeroResourceLeaks &&
    archiveReplayPreservesRecord &&
    otherCommandsUntouched;

  return Object.freeze({
    commandId,
    winnable,
    completedMissions: finalProfile.completedMissionIds.length,
    declinedVisitIds: Object.freeze(declinedVisitIds),
    allDeclinedArchived,
    endingUnlocked: finalProfile.endingUnlocked,
    endingCompleted: finalProfile.endingCompleted,
    fullChapterPlansIntact,
    zeroFavorsRequired,
    zeroResourceLeaks,
    archiveReplayPreservesRecord,
    otherCommandsUntouched,
    issues: Object.freeze(issues),
  });
}

export function verifyAllDeclinedCampaignWinnability(
  catalog: CampaignCatalog = CAMPAIGN_CATALOG
): CampaignAllDeclinedVerificationReport {
  const commands = {} as Record<CampaignCommandId, CampaignDeclinedRouteVerification>;
  let ok = true;
  for (const commandId of CAMPAIGN_COMMAND_ORDER) {
    const res = verifyAllDeclinedCommandRoute(commandId, catalog);
    commands[commandId] = res;
    if (!res.winnable) ok = false;
  }
  return Object.freeze({ ok, commands: Object.freeze(commands) });
}
