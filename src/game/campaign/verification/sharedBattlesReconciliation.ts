/**
 * Cross-Faction Shared-Battle, Day 12 Radio-Order Relay, Ten-Manifest Ending,
 * Post-Fracture Archive-Date, and Multi-Profile Isolation Reconciliation Suite (#411).
 *
 * Pure deterministic domain module:
 * zero DOM, storage, fs, net, engine/render, ui, factionLore, or i18n imports.
 */

import { CIVILIAN_ARCHIVE_COLLECTION_BY_ID, CIVILIAN_ARCHIVE_ITEM_BY_ID } from '../archive/catalog.js';
import {
  createArchiveLedger,
  findAuthorNoteLeaks,
  projectArchiveReaderView,
  recordArchiveEncounter,
} from '../archive/reader.js';
import { getCampaignMission } from '../catalog.js';
import {
  AURELIA_03_MISSION,
  AURELIA_04_MISSION,
  rehearseAurelia03VitrixBasin,
  rehearseAurelia04HarborExchange,
} from '../content/aurelia/m01to05.js';
import {
  AURELIA_06_MISSION,
  AURELIA_09_MISSION,
  rehearseAurelia06TerraceMesa,
  rehearseAurelia09ElevenSeconds,
} from '../content/aurelia/m06to09.js';
import {
  CHITIN_MISSION_03,
  CHITIN_MISSION_06,
  CHITIN_MISSION_09,
  rehearseChitin03MilkTeeth,
  rehearseChitin06WeightOfShip,
  rehearseChitin09LengthOfBreath,
} from '../content/chitin/missions.js';
import {
  GLASSBONE_04_MISSION,
  GLASSBONE_09_MISSION,
  evaluateGlassbone04Mechanics,
  evaluateGlassbone09Mechanics,
} from '../content/glassbone/missions.js';
import {
  IRONBLOOM_03_MISSION,
  IRONBLOOM_04_MISSION,
  IRONBLOOM_06_MISSION,
  IRONBLOOM_09_MISSION,
  simulateIronbloom03Bridgehead,
  simulateIronbloom04Picket,
  simulateIronbloom06SlagDelta,
  simulateIronbloom09GatesWork,
} from '../content/ironbloom/index.js';
import { buildAuthoredMissionMap, type AuthoredCampaignMission } from '../content/missionKit.js';
import {
  RUSTBORN_MISSION_03,
  RUSTBORN_MISSION_04,
  RUSTBORN_MISSION_06,
  RUSTBORN_MISSION_09,
  rehearseRustborn09CoreRelay,
} from '../content/rustborn/missions.js';
import {
  CORE_RELAY_CARRIER_SPEED_MULT,
  CoreRelaySystem,
  ORIGINAL_CORE_ID,
  createDefaultDockingLine,
  createDefaultEnemyExits,
  createDefaultRelayPlates,
  getCanonicalRelaySchedule,
  getDisabledCampaignSocketBonuses,
} from '../coreRelay/index.js';
import { CAMPAIGN_ENDING } from '../ending.js';
import {
  FRACTURE_SEQUENCE_STAGE_ORDER,
  FRACTURE_THREE_NOTE_CHIME_CUE_ID,
  FractureStageController,
  LAST_LIFT_ASCENT_DURATION_MS,
  LAST_LIFT_CLOSING_BEATS,
  LAST_LIFT_EPILOGUE_STAGE_ORDER,
  LAST_LIFT_PICTURE_REST_MS,
  LAST_LIFT_REFLECTION_HOLD_MS,
  LastLiftDeliveryController,
  buildJointYardStageLayout,
  buildWitnessedDispatchesForCommand,
  resolveLastLiftCarryover,
  validateFractureStageContracts,
  validateLastLiftDeliveryContracts,
  type LastLiftClosingBeatKind,
} from '../finale/index.js';
import {
  createCampaignKnowledgeViewer,
  getCampaignEntityInspectorView,
  projectCampaignAudioObservation,
  projectCampaignCaptionObservation,
  projectCampaignHudObservation,
  projectCampaignWebMcpObservation,
  type CampaignKnowledgeWorld,
} from '../knowledgeGate.js';
import { SHARED_BATTLE_RECONCILIATIONS } from '../narrative/continuity.js';
import { parseAndMigrateCampaignProfiles, serializeCampaignProfileEnvelope } from '../profileMigrations.js';
import {
  createFreshCampaignProfileStore,
  declineHomeVisit,
  recordCampaignArchiveItems,
  recordHomeVisitChoice,
  recordMissionVictory,
  resolvePlaySessionPlans,
  startCampaignRun,
  type CampaignProfileStore,
} from '../profiles.js';
import { computeCanonicalHash } from '../runtime/scenarioEngine.js';
import {
  CAMPAIGN_COMMAND_ORDER,
  CAMPAIGN_ENDING_ID,
  makeMissionId,
  type CampaignCommandId,
  type CampaignMissionId,
  type CampaignMissionIndex,
  type SurveyGridCoord,
} from '../types.js';

// ============================================================================
// Part 1 — Six Shared Battles Side-by-Side Reconciliation
// ============================================================================

export type SharedBattleId =
  | 'acid-bridgehead'
  | 'vitrix-basin'
  | 'maglev-ringline'
  | 'harbor-exchange'
  | 'slag-delta'
  | 'terrace-mesa';

export interface SharedLandmarkAnchorSpec {
  readonly feature: string;
  readonly coordA: SurveyGridCoord;
  readonly labelA: string;
  readonly coordB: SurveyGridCoord;
  readonly labelB: string;
}

export interface SharedSoundPairSpec {
  readonly label: string;
  readonly cueA: string;
  readonly cueB: string;
  readonly relation: 'exact_cue' | 'prefix_normalized' | 'perspective_variant';
}

export interface SharedBattlePairSpec {
  readonly id: SharedBattleId;
  readonly locationName: string;
  readonly day: number;
  readonly missionA: AuthoredCampaignMission;
  readonly missionB: AuthoredCampaignMission;
  readonly canonicalPairingNote: string | null;
  readonly sharedSounds: readonly SharedSoundPairSpec[];
  readonly landmarkAlignmentNote: string;
  readonly landmarkAnchors: readonly SharedLandmarkAnchorSpec[];
  readonly archiveItemIds: readonly string[];
  readonly continuityLinkIds: readonly string[];
  readonly requiredFixedCanonFlagsA: readonly string[];
  readonly requiredFixedCanonFlagsB: readonly string[];
  readonly runLiveEvaluators: () => { readonly passed: boolean; readonly summary: string };
}

export interface SharedBranchPairCompatibility {
  readonly branchAId: string;
  readonly branchBId: string;
  readonly sharedFlagKeyConflicts: readonly string[];
  readonly fixedCanonPreserved: boolean;
  readonly compatible: boolean;
}

export interface SharedBattleReconciliationRow {
  readonly id: SharedBattleId;
  readonly locationName: string;
  readonly day: number;
  readonly missionAId: CampaignMissionId;
  readonly missionBId: CampaignMissionId;
  readonly titleA: string;
  readonly titleB: string;
  readonly footprintA: string;
  readonly footprintB: string;
  readonly skirmishEchoA: string | null;
  readonly skirmishEchoB: string | null;
  readonly canonicalPairingNote: string | null;
  readonly continuityRecordMatched: boolean;
  readonly soundCheck: {
    readonly passed: boolean;
    readonly verifiedPairs: readonly SharedSoundPairSpec[];
    readonly silentCuesCountA: number;
    readonly silentCuesCountB: number;
    readonly bothHaveSilentCaptions: boolean;
    readonly collectedCueIdsA: readonly string[];
    readonly collectedCueIdsB: readonly string[];
  };
  readonly landmarkCheck: {
    readonly passed: boolean;
    readonly alignmentNote: string;
    readonly matchedAnchorsCount: number;
    readonly totalAnchorsCount: number;
    readonly mapAValid: boolean;
    readonly mapBValid: boolean;
    readonly skirmishEchoMatches: boolean;
  };
  readonly paperworkCheck: {
    readonly passed: boolean;
    readonly discoveryLabelsA: readonly string[];
    readonly discoveryLabelsB: readonly string[];
    readonly verifiedArchiveItemIds: readonly string[];
    readonly verifiedContinuityLinkIds: readonly string[];
    readonly authorNoteLeaks: number;
  };
  readonly branchCheck: {
    readonly passed: boolean;
    readonly branchesACount: number;
    readonly branchesBCount: number;
    readonly combinationsTested: number;
    readonly allCompatible: boolean;
    readonly matrix: readonly SharedBranchPairCompatibility[];
    readonly liveEvaluatorPassed: boolean;
    readonly liveEvaluatorSummary: string;
  };
  readonly passed: boolean;
  readonly errors: readonly string[];
}

export interface SixSharedBattlesReport {
  readonly battles: readonly SharedBattleReconciliationRow[];
  readonly totalBranchCombinationsVerified: number;
  readonly passed: boolean;
  readonly errors: readonly string[];
}

function normalizeAudioStem(cueId: string): string {
  return cueId.replace(/^(?:sfx|music):/, '');
}

function missionHasAudioCue(mission: AuthoredCampaignMission, targetCue: string): boolean {
  const allCues = [...mission.localProduction.audioCueIds, ...mission.silentCues.map((c) => c.audioCueId)];
  const targetStem = normalizeAudioStem(targetCue);
  return allCues.some((c) => c === targetCue || normalizeAudioStem(c) === targetStem);
}

function missionGridCellMatches(missionId: CampaignMissionId, coord: SurveyGridCoord, expectedLabel: string): boolean {
  const catalog = getCampaignMission(missionId);
  if (!catalog) return false;
  const actual = catalog.map.grid[coord];
  return actual.trim().toLowerCase() === expectedLabel.trim().toLowerCase();
}

function makeAnchor(
  feature: string,
  coordA: SurveyGridCoord,
  labelA: string,
  coordB: SurveyGridCoord,
  labelB: string
): SharedLandmarkAnchorSpec {
  return Object.freeze({ feature, coordA, labelA, coordB, labelB });
}

export const SIX_SHARED_BATTLE_SPECS: readonly SharedBattlePairSpec[] = Object.freeze([
  Object.freeze<SharedBattlePairSpec>({
    id: 'acid-bridgehead',
    locationName: 'Acid Bridgehead',
    day: 3,
    missionA: IRONBLOOM_03_MISSION,
    missionB: RUSTBORN_MISSION_03,
    canonicalPairingNote: null,
    sharedSounds: Object.freeze([
      Object.freeze({
        label: 'Suspended bridge piano plank chord (above vs. underneath)',
        cueA: 'comm:sfx:suspended-piano-plank',
        cueB: 'comm:sfx:suspended-piano-plank',
        relation: 'exact_cue' as const,
      }),
      Object.freeze({
        label: 'Tow-hook recovery winch',
        cueA: 'sfx:tow_hook',
        cueB: 'sfx:tow_hook',
        relation: 'exact_cue' as const,
      }),
      Object.freeze({
        label: 'Smelter slag arc pour',
        cueA: 'sfx:smelter_arc_pour',
        cueB: 'sfx:smelter_arc_pour',
        relation: 'exact_cue' as const,
      }),
    ]),
    landmarkAlignmentNote:
      'Exact 2-row north/south physical shift: Ironbloom rows 3–5 correspond to Rustborn rows 1–3.',
    landmarkAnchors: Object.freeze([
      makeAnchor('Broken road', 'A3', 'Broken road', 'A1', 'Broken road'),
      makeAnchor('Cart bridge', 'B3', 'Cart bridge', 'B1', 'Cart bridge'),
      makeAnchor('Weigh / Scale house', 'C3', 'Scale house', 'C1', 'Weigh office'),
      makeAnchor('Footbridge', 'D3', 'Footbridge', 'D1', 'Footbridge'),
      makeAnchor('River wrecks', 'A4', 'River wrecks', 'A2', 'River wrecks'),
      makeAnchor('South loop', 'B4', 'South loop', 'B2', 'South loop'),
      makeAnchor('Crane rail / Magnet', 'C4', 'Crane rail', 'C2', 'Magnet'),
      makeAnchor('Mold shed', 'D4', 'Mold shed', 'D2', 'Mold shed'),
      makeAnchor('Shears', 'B5', 'Shears', 'B3', 'Shears'),
      makeAnchor("Clerk's car", 'C5', "Clerk's car", 'C3', "Clerk's car"),
      makeAnchor('Paint oven', 'D5', 'Paint oven', 'D3', 'Paint oven'),
    ]),
    archiveItemIds: Object.freeze(['seven-rooms-02-sella', 'press-day-03']),
    continuityLinkIds: Object.freeze(['acid-bridgehead', 'link-prince-of-the-sea']),
    requiredFixedCanonFlagsA: Object.freeze(['ironbloom.mold_half_recovered']),
    requiredFixedCanonFlagsB: Object.freeze(['rustborn.m3_contract_12t_delivered', 'rustborn.m3_mold_excluded']),
    runLiveEvaluators: () => {
      const ibStanding = simulateIronbloom03Bridgehead({ pianoAttempt: 'first_try_save' });
      const ibCollapsed = simulateIronbloom03Bridgehead({
        collapseCartBridge: true,
        pianoAttempt: 'missed_office_lost',
        officeElapsedSec: 95,
      });
      return {
        passed: ibStanding.passed && ibCollapsed.passed && ibStanding.sharedBattleKey === 'acid-bridgehead',
        summary: `Ironbloom standing=${ibStanding.crossingMode}, collapsed=${ibCollapsed.crossingMode}`,
      };
    },
  }),
  Object.freeze<SharedBattlePairSpec>({
    id: 'vitrix-basin',
    locationName: 'Vitrix Basin',
    day: 4,
    missionA: CHITIN_MISSION_03,
    missionB: AURELIA_03_MISSION,
    canonicalPairingNote:
      'Canonical Day 4 pair is chitin-03 ("Milk teeth") <-> aurelia-03 ("The second column") per docs/campaign/notes.md & continuity.ts (glassbone-03 is Day 3 Quadrant Megaplex).',
    sharedSounds: Object.freeze([
      Object.freeze({
        label: 'Aurelia harvester polite reversing announcement (heard by Chitin & Aurelia)',
        cueA: 'comm:voice:aurelia-cast',
        cueB: 'market_trade',
        relation: 'perspective_variant' as const,
      }),
      Object.freeze({
        label: 'Basin scrap/wreck salvage foley',
        cueA: 'sfx:scrap_sift',
        cueB: 'scrap_sift_v2',
        relation: 'perspective_variant' as const,
      }),
    ]),
    landmarkAlignmentNote:
      'North-facing Chitin basin overlaps south-facing Aurelia assay basin across Reserve Gate & White Shelf.',
    landmarkAnchors: Object.freeze([
      makeAnchor('Reserve gate / cells', 'C1', 'Reserve gate', 'C1', 'Reserve cells'),
      makeAnchor('Fleet scales', 'B1', 'Fleet scales', 'B3', 'Scales'),
      makeAnchor('Lost fourth white clutch', 'E1', 'White bed', 'E3', 'White shelf'),
      makeAnchor('Hatching trays / Troughs', 'D2', 'Hatching trays', 'D4', 'Troughs'),
      makeAnchor('Convoy stops', 'C2', 'First stop', 'E4', 'Last stop'),
      makeAnchor('Braid channel', 'B3', 'Braid', 'A5', 'Braid'),
    ]),
    archiveItemIds: Object.freeze(['press-day-04', 'inside-tooth-agreement']),
    continuityLinkIds: Object.freeze(['vitrix-basin']),
    requiredFixedCanonFlagsA: Object.freeze(['chitin.m3_white_clutch_already_lost']),
    requiredFixedCanonFlagsB: Object.freeze([
      'aurelia.m3_reserve_cells_filled',
      'aurelia.m3_white_clutch_already_lost',
    ]),
    runLiveEvaluators: () => {
      const ch = rehearseChitin03MilkTeeth({ reedAction: 'stop_on_wet_stone' });
      const auEarly = rehearseAurelia03VitrixBasin({ recallMode: 'early_before_D4' });
      const auFull = rehearseAurelia03VitrixBasin({ recallMode: 'finish_at_last_garden' });
      return {
        passed:
          ch.sharedBattleKey === 'vitrix-basin' &&
          ch.fourthBedRemainsWhiteAlreadyLost &&
          ch.aureliaDisputeMatched &&
          ch.victory &&
          auEarly.chitinReconciliation.whiteClutchAlreadyLost &&
          auFull.chitinReconciliation.sharedBattleKey === 'vitrix-basin' &&
          auFull.cellsFilled === 6,
        summary: `Chitin clutches=${ch.livingClutchesSaved}, Aurelia recall=${auEarly.recallMode}, cells=${auFull.cellsFilled}`,
      };
    },
  }),
  Object.freeze<SharedBattlePairSpec>({
    id: 'maglev-ringline',
    locationName: 'Maglev Ringline',
    day: 5,
    missionA: IRONBLOOM_04_MISSION,
    missionB: GLASSBONE_04_MISSION,
    canonicalPairingNote:
      'Canonical Day 5 pair is ironbloom-04 ("Picket") <-> glassbone-04 ("Signed in passing") per docs/campaign/notes.md & continuity.ts (glassbone-05 is Day 6 Neon Undercity).',
    sharedSounds: Object.freeze([
      Object.freeze({
        label: 'Matching clockwise Maglev freight horn',
        cueA: 'sfx:maglev_horn',
        cueB: 'sfx:maglev_horn',
        relation: 'exact_cue' as const,
      }),
      Object.freeze({
        label: 'Bond Waystation tannoy through metal platform lid',
        cueA: 'comm:sfx:maglev-tannoy-lid',
        cueB: 'comm:sfx:maglev-tannoy-lid',
        relation: 'exact_cue' as const,
      }),
    ]),
    landmarkAlignmentNote:
      'Camera shift (+2 cols / +2 rows) frames Ironbloom central stations inside Glassbone southeast quadrant.',
    landmarkAnchors: Object.freeze([
      makeAnchor('Records office', 'B1', 'Records', 'D3', 'Records'),
      makeAnchor('North bend', 'C1', 'North bend', 'E3', 'North bend'),
      makeAnchor('West fence gap', 'A2', 'West gap', 'B4', 'West gap'),
      makeAnchor('West station office', 'B2', 'West office', 'C4', 'West office'),
      makeAnchor('Fountain square', 'C2', 'Fountain', 'E4', 'Fountain'),
      makeAnchor('Night crew solidarity', 'A3', 'Night crew', 'A5', 'Night crew'),
      makeAnchor('West platform stop', 'B3', 'West stop', 'C5', 'West stop'),
      makeAnchor('Track underpass', 'B4', 'Underpass', 'D4', 'Underpass'),
    ]),
    archiveItemIds: Object.freeze(['press-day-05', 'exchange-brass-child']),
    continuityLinkIds: Object.freeze(['maglev-ringline']),
    requiredFixedCanonFlagsA: Object.freeze([
      'ironbloom.hospital_receipt_obtained',
      'ironbloom.bell_weight_shared_with_pell',
      'ironbloom.west_gap_striker_seated',
    ]),
    requiredFixedCanonFlagsB: Object.freeze([
      'glassbone.m4.weigh_slip_31kg',
      'glassbone.m4.ironbloom_receipt_exchanged',
    ]),
    runLiveEvaluators: () => {
      const ib = simulateIronbloom04Picket({ bastSurvivedM03: true, pianoSavedM03: true });
      const gb = evaluateGlassbone04Mechanics('standard');
      return {
        passed: ib.passed && gb.passed && ib.sharedBattleKey === 'maglev-ringline' && gb.ironbloomReceiptAndHornMatched,
        summary: `Ironbloom passed=${ib.passed}, Glassbone hornMatch=${gb.ironbloomReceiptAndHornMatched}`,
      };
    },
  }),
  Object.freeze<SharedBattlePairSpec>({
    id: 'harbor-exchange',
    locationName: 'The Harbor Exchange',
    day: 5,
    missionA: AURELIA_04_MISSION,
    missionB: RUSTBORN_MISSION_04,
    canonicalPairingNote: null,
    sharedSounds: Object.freeze([
      Object.freeze({
        label: 'Impact deed printer (upper dance beat vs. concrete-muffled downstairs)',
        cueA: 'comm:score:rustborn-dance-printer',
        cueB: 'comm:sfx:rustborn-printer-concrete',
        relation: 'perspective_variant' as const,
      }),
      Object.freeze({
        label: 'Estuary highway gantry ambient',
        cueA: 'amb_highway',
        cueB: 'sfx:amb_highway',
        relation: 'prefix_normalized' as const,
      }),
    ]),
    landmarkAlignmentNote:
      'Identical estuary spine (E1 Free exit, C2 Intake, D4 Bridge wheel) with vertical upper-pier vs. lower free-span framing.',
    landmarkAnchors: Object.freeze([
      makeAnchor('East free-span exit', 'E1', 'Free exit', 'E1', 'Free exit'),
      makeAnchor('Harbor intake', 'C2', 'Intake', 'C2', 'Intake'),
      makeAnchor('Bridge wheel', 'D4', 'Bridge wheel', 'D4', 'Bridge wheel'),
      makeAnchor('Fish toll booth', 'C3', 'Fish toll', 'C1', 'Fish toll'),
      makeAnchor('Church toll booth', 'E3', 'Church toll', 'D1', 'Church toll'),
      makeAnchor('Last toll booth', 'E4', 'Last booth', 'D2', 'Last booth'),
      makeAnchor('Lower free span', 'C4', 'Free span', 'C3', 'Free span'),
      makeAnchor('Cold rooms', 'C5', 'Cold rooms', 'E4', 'Cold rooms'),
      makeAnchor('Wet market', 'D5', 'Wet market', 'E5', 'Market'),
    ]),
    archiveItemIds: Object.freeze(['press-day-05', 'after-month-08-kitchen']),
    continuityLinkIds: Object.freeze(['harbor-exchange', 'link-road-accounts']),
    requiredFixedCanonFlagsA: Object.freeze(['aurelia.m4_deed_office_printed', 'aurelia.m4_sunday_escaped_free_span']),
    requiredFixedCanonFlagsB: Object.freeze(['rustborn.m4_town_crossed_free_span']),
    runLiveEvaluators: () => {
      const au = rehearseAurelia04HarborExchange({ stopBoarded: 4, cheesesRoutedCleanly: true });
      return {
        passed:
          au.rustbornReconciliation.sharedBattleKey === 'harbor-exchange' &&
          au.rustbornReconciliation.sundayEscapesFreeSpan &&
          au.rustbornReconciliation.upperDeckImpactPressVsConcreteBelow &&
          au.usablePrintSeconds === 90,
        summary: `Aurelia printSec=${au.usablePrintSeconds}, SundayEscaped=${au.rustbornReconciliation.sundayEscapesFreeSpan}`,
      };
    },
  }),
  Object.freeze<SharedBattlePairSpec>({
    id: 'slag-delta',
    locationName: 'Slag Delta',
    day: 8,
    missionA: IRONBLOOM_06_MISSION,
    missionB: CHITIN_MISSION_06,
    canonicalPairingNote: null,
    sharedSounds: Object.freeze([
      Object.freeze({
        label: 'Synchronized second subsidence double quarry whistle',
        cueA: 'comm:sfx:quarry-whistle-dual-mic',
        cueB: 'comm:sfx:quarry-whistle-dual-mic',
        relation: 'exact_cue' as const,
      }),
      Object.freeze({
        label: 'Open coast harbor ambient as scales uncouple',
        cueA: 'sfx:amb_harbor',
        cueB: 'sfx:amb_harbor',
        relation: 'exact_cue' as const,
      }),
    ]),
    landmarkAlignmentNote:
      'North instrument block (Ironbloom) mirrors south instrument camera (Chitin) across matching 115-tile height & E5 High ground.',
    landmarkAnchors: Object.freeze([
      makeAnchor('North instrument / ford', 'C2', 'North scale', 'B1', 'North ford'),
      makeAnchor('South scale / gauge', 'D5', 'South gauge', 'B3', 'South scale'),
      makeAnchor('High safe limestone', 'E5', 'High shelf', 'E5', 'High limestone'),
      makeAnchor('Brine intake', 'A4', 'Intake', 'E2', 'Low intake'),
      makeAnchor('Spillway / Sluice ramp', 'C4', 'Spillway', 'E4', 'Sluice ramp'),
    ]),
    archiveItemIds: Object.freeze(['press-day-08']),
    continuityLinkIds: Object.freeze(['slag-delta', 'link-survey-test']),
    requiredFixedCanonFlagsA: Object.freeze([
      'ironbloom.slag_delta_scales_independent',
      'ironbloom.tik_blue_square_drawn',
      'ironbloom.tack_volunteered_for_bearing',
    ]),
    requiredFixedCanonFlagsB: Object.freeze([
      'chitin.m6_wards_evacuated',
      'chitin.m6_blue_square_sent',
      'chitin.m6_scales_decoupled',
    ]),
    runLiveEvaluators: () => {
      const ib = simulateIronbloom06SlagDelta({ replyMode: 'both_halves_through_mud' });
      const ch = rehearseChitin06WeightOfShip({ barrowChoice: 'returned_d2_shutter' });
      return {
        passed:
          ib.passed &&
          ib.sharedBattleKey === 'slag-delta' &&
          ch.sharedBattleKey === 'slag-delta' &&
          ch.synchronizedWhistleCueId === 'comm:sfx:quarry-whistle-dual-mic' &&
          ch.tackVisibleOnNorthBlock &&
          ch.tikBlueSquareTracedByNorthArm &&
          ch.victory,
        summary: `Ironbloom passed=${ib.passed}, Chitin whistle=${ch.synchronizedWhistleCueId}, wards=${ch.wardsEvacuatedToE5Limestone}`,
      };
    },
  }),
  Object.freeze<SharedBattlePairSpec>({
    id: 'terrace-mesa',
    locationName: 'Terrace Mesa',
    day: 8,
    missionA: AURELIA_06_MISSION,
    missionB: RUSTBORN_MISSION_06,
    canonicalPairingNote: null,
    sharedSounds: Object.freeze([
      Object.freeze({
        label: 'Thermal rim/whistling mesa vent',
        cueA: 'geotap_vent',
        cueB: 'sfx:geotap_vent',
        relation: 'prefix_normalized' as const,
      }),
      Object.freeze({
        label: 'Survey capture breath vs. graphite floor trace',
        cueA: 'comm:sfx:aurelia-ballot-drum-breath',
        cueB: 'comm:sfx:rustborn-printer-concrete',
        relation: 'perspective_variant' as const,
      }),
    ]),
    landmarkAlignmentNote: 'Eight identical grid coordinates shared across matching 150-tile mesa escarpment.',
    landmarkAnchors: Object.freeze([
      makeAnchor('High launch square', 'C1', 'High square', 'C1', 'High square'),
      makeAnchor('Rim / Whistling vent', 'D1', 'Rim vent', 'D1', 'Whistling vent'),
      makeAnchor('West launch square', 'A3', 'West square', 'A3', 'West square'),
      makeAnchor('Black mesa ridge', 'B3', 'Black mesa', 'B3', 'Black mesa'),
      makeAnchor('Sun launch square', 'C3', 'Sun square', 'C3', 'Sun square'),
      makeAnchor('Cracked road', 'D3', 'Cracked road', 'D3', 'Cracked road'),
      makeAnchor('East green patch', 'E4', 'Green', 'E4', 'Green'),
      makeAnchor('Orbital catch terrace / Distant pad', 'C4', 'Catch terrace', 'C4', 'Distant pad'),
      makeAnchor('Folded rail', 'A2', 'Folded rail', 'B2', 'Folded rail'),
    ]),
    archiveItemIds: Object.freeze(['press-day-08', 'commons-library']),
    continuityLinkIds: Object.freeze(['terrace-mesa']),
    requiredFixedCanonFlagsA: Object.freeze([
      'aurelia.m6_three_squares_verified',
      'aurelia.m6_sunday_kitchen_met',
      'aurelia.m6_june_remembers_40_stops',
    ]),
    requiredFixedCanonFlagsB: Object.freeze([
      'rustborn.m6_three_squares_verified',
      'rustborn.m6_june_met_at_lunch',
      'rustborn.m6_floor_chart_preserved',
    ]),
    runLiveEvaluators: () => {
      const au = rehearseAurelia06TerraceMesa({ weatherPlateOutcome: 'unfogged_honeymoon_cloud' });
      return {
        passed:
          au.rustbornReconciliation.sharedBattleKey === 'terrace-mesa' &&
          au.rustbornReconciliation.metSundayAtLunch &&
          au.squaresVerified.length === 3,
        summary: `Aurelia squares=${au.squaresVerified.join(',')}, metSunday=${au.rustbornReconciliation.metSundayAtLunch}`,
      };
    },
  }),
]);

function checkSharedBattlePair(spec: SharedBattlePairSpec): SharedBattleReconciliationRow {
  const errors: string[] = [];
  const catA = getCampaignMission(spec.missionA.missionId);
  const catB = getCampaignMission(spec.missionB.missionId);
  if (!catA || !catB) {
    throw new Error(`Missing catalog spec for ${spec.missionA.missionId} or ${spec.missionB.missionId}`);
  }
  const contRec = SHARED_BATTLE_RECONCILIATIONS.find((r) => r.id === spec.id);

  const continuityRecordMatched = Boolean(
    contRec &&
    contRec.day === spec.day &&
    contRec.chapters.includes(spec.missionA.missionId) &&
    contRec.chapters.includes(spec.missionB.missionId)
  );
  if (!continuityRecordMatched) {
    errors.push(
      `${spec.id}: missing or mismatched continuity.ts entry for ${spec.missionA.missionId} <-> ${spec.missionB.missionId}`
    );
  }
  if (catA.day !== spec.day || catB.day !== spec.day) {
    errors.push(`${spec.id}: calendar day mismatch (${catA.day} vs ${catB.day}, expected ${spec.day})`);
  }

  // 1. Sound reconciliation
  const verifiedSoundPairs: SharedSoundPairSpec[] = [];
  for (const soundPair of spec.sharedSounds) {
    const okA = missionHasAudioCue(spec.missionA, soundPair.cueA);
    const okB = missionHasAudioCue(spec.missionB, soundPair.cueB);
    if (!okA || !okB) {
      errors.push(`${spec.id}: sound pair "${soundPair.label}" missing (A=${okA}, B=${okB})`);
    } else {
      verifiedSoundPairs.push(soundPair);
    }
  }
  const bothHaveSilentCaptions =
    spec.missionA.silentCues.length >= 2 &&
    spec.missionB.silentCues.length >= 2 &&
    spec.missionA.silentCues.every((c) => c.visualEquivalent.length > 0 && c.captionText.length > 0) &&
    spec.missionB.silentCues.every((c) => c.visualEquivalent.length > 0 && c.captionText.length > 0);
  if (!bothHaveSilentCaptions) {
    errors.push(`${spec.id}: missing silent visual/caption equivalents`);
  }

  // 2. Landmarks reconciliation
  let matchedAnchorsCount = 0;
  for (const anchor of spec.landmarkAnchors) {
    const aOk = missionGridCellMatches(spec.missionA.missionId, anchor.coordA, anchor.labelA);
    const bOk = missionGridCellMatches(spec.missionB.missionId, anchor.coordB, anchor.labelB);
    if (aOk && bOk) {
      matchedAnchorsCount += 1;
    } else {
      errors.push(
        `${spec.id}: landmark "${anchor.feature}" mismatch (${spec.missionA.missionId} ${anchor.coordA}=${aOk}, ${spec.missionB.missionId} ${anchor.coordB}=${bOk})`
      );
    }
  }
  const mapAValid = buildAuthoredMissionMap(spec.missionA).validation.valid;
  const mapBValid = buildAuthoredMissionMap(spec.missionB).validation.valid;
  const skirmishEchoA = catA.map.skirmishEchoMapId ?? null;
  const skirmishEchoB = catB.map.skirmishEchoMapId ?? null;
  const skirmishEchoMatches = skirmishEchoA === skirmishEchoB;
  if (!mapAValid || !mapBValid || !skirmishEchoMatches) {
    errors.push(
      `${spec.id}: map validity/skirmish echo failure (mapA=${mapAValid}, mapB=${mapBValid}, echo=${skirmishEchoA}/${skirmishEchoB})`
    );
  }

  // 3. Paperwork reconciliation
  const verifiedArchiveItemIds: string[] = [];
  let authorNoteLeaks = 0;
  for (const archiveId of spec.archiveItemIds) {
    const item = CIVILIAN_ARCHIVE_ITEM_BY_ID.get(archiveId);
    if (!item) {
      errors.push(`${spec.id}: missing archive paperwork "${archiveId}"`);
    } else {
      verifiedArchiveItemIds.push(archiveId);
      authorNoteLeaks += findAuthorNoteLeaks(item.silentTranscriptText).length;
    }
  }
  const verifiedContinuityLinkIds: string[] = [];
  for (const linkId of spec.continuityLinkIds) {
    if (SHARED_BATTLE_RECONCILIATIONS.some((r) => r.id === linkId)) {
      verifiedContinuityLinkIds.push(linkId);
    } else {
      errors.push(`${spec.id}: missing continuity record "${linkId}"`);
    }
  }
  if (spec.missionA.discoveries.length < 3 || spec.missionB.discoveries.length < 3) {
    errors.push(`${spec.id}: expected >= 3 field paperwork/discoveries on both views`);
  }

  // 4. Optional branches cross-faction compatibility matrix
  const matrix: SharedBranchPairCompatibility[] = [];
  for (const branchA of spec.missionA.branches) {
    const mergedA = { ...spec.missionA.carryover.emittedFlags, ...branchA.emittedCarryoverFlags };
    for (const branchB of spec.missionB.branches) {
      const mergedB = { ...spec.missionB.carryover.emittedFlags, ...branchB.emittedCarryoverFlags };
      const conflicts: string[] = [];
      for (const [k, vA] of Object.entries(mergedA)) {
        if (k in mergedB && mergedB[k] !== vA) {
          conflicts.push(`${k}: ${String(vA)} vs ${String(mergedB[k])}`);
        }
      }
      const fixedAOk = spec.requiredFixedCanonFlagsA.every((k) => Boolean(mergedA[k]));
      const fixedBOk = spec.requiredFixedCanonFlagsB.every((k) => Boolean(mergedB[k]));
      const fixedCanonPreserved = fixedAOk && fixedBOk;
      const compatible = conflicts.length === 0 && fixedCanonPreserved;
      if (!compatible) {
        errors.push(
          `${spec.id}: branch incompatibility ${branchA.id} x ${branchB.id} (conflicts=${conflicts.join(',')}, fixed=${fixedCanonPreserved})`
        );
      }
      matrix.push(
        Object.freeze({
          branchAId: branchA.id,
          branchBId: branchB.id,
          sharedFlagKeyConflicts: Object.freeze(conflicts),
          fixedCanonPreserved,
          compatible,
        })
      );
    }
  }

  const liveEval = spec.runLiveEvaluators();
  if (!liveEval.passed) {
    errors.push(`${spec.id}: live mission evaluators failed (${liveEval.summary})`);
  }

  return Object.freeze({
    id: spec.id,
    locationName: spec.locationName,
    day: spec.day,
    missionAId: spec.missionA.missionId,
    missionBId: spec.missionB.missionId,
    titleA: catA.title,
    titleB: catB.title,
    footprintA: `${catA.map.footprint.widthTiles}x${catA.map.footprint.heightTiles}`,
    footprintB: `${catB.map.footprint.widthTiles}x${catB.map.footprint.heightTiles}`,
    skirmishEchoA,
    skirmishEchoB,
    canonicalPairingNote: spec.canonicalPairingNote,
    continuityRecordMatched,
    soundCheck: Object.freeze({
      passed: verifiedSoundPairs.length === spec.sharedSounds.length && bothHaveSilentCaptions,
      verifiedPairs: Object.freeze(verifiedSoundPairs),
      silentCuesCountA: spec.missionA.silentCues.length,
      silentCuesCountB: spec.missionB.silentCues.length,
      bothHaveSilentCaptions,
      collectedCueIdsA: Object.freeze([...spec.missionA.localProduction.audioCueIds]),
      collectedCueIdsB: Object.freeze([...spec.missionB.localProduction.audioCueIds]),
    }),
    landmarkCheck: Object.freeze({
      passed: matchedAnchorsCount === spec.landmarkAnchors.length && mapAValid && mapBValid && skirmishEchoMatches,
      alignmentNote: spec.landmarkAlignmentNote,
      matchedAnchorsCount,
      totalAnchorsCount: spec.landmarkAnchors.length,
      mapAValid,
      mapBValid,
      skirmishEchoMatches,
    }),
    paperworkCheck: Object.freeze({
      passed:
        verifiedArchiveItemIds.length === spec.archiveItemIds.length &&
        verifiedContinuityLinkIds.length === spec.continuityLinkIds.length &&
        authorNoteLeaks === 0 &&
        spec.missionA.discoveries.length >= 3 &&
        spec.missionB.discoveries.length >= 3,
      discoveryLabelsA: Object.freeze(spec.missionA.discoveries.map((d) => `${d.coord}: ${d.label}`)),
      discoveryLabelsB: Object.freeze(spec.missionB.discoveries.map((d) => `${d.coord}: ${d.label}`)),
      verifiedArchiveItemIds: Object.freeze(verifiedArchiveItemIds),
      verifiedContinuityLinkIds: Object.freeze(verifiedContinuityLinkIds),
      authorNoteLeaks,
    }),
    branchCheck: Object.freeze({
      passed: matrix.every((m) => m.compatible) && liveEval.passed,
      branchesACount: spec.missionA.branches.length,
      branchesBCount: spec.missionB.branches.length,
      combinationsTested: matrix.length,
      allCompatible: matrix.every((m) => m.compatible),
      matrix: Object.freeze(matrix),
      liveEvaluatorPassed: liveEval.passed,
      liveEvaluatorSummary: liveEval.summary,
    }),
    passed: errors.length === 0,
    errors: Object.freeze(errors),
  });
}

export function reconcileAllSixSharedBattles(): SixSharedBattlesReport {
  const battles = SIX_SHARED_BATTLE_SPECS.map(checkSharedBattlePair);
  const errors = battles.flatMap((b) => b.errors);
  const totalBranchCombinationsVerified = battles.reduce((sum, b) => sum + b.branchCheck.combinationsTested, 0);
  return Object.freeze({
    battles: Object.freeze(battles),
    totalBranchCombinationsVerified,
    passed: errors.length === 0 && battles.length === 6,
    errors: Object.freeze(errors),
  });
}

// ============================================================================
// Part 2 — Five Final Approaches in Radio Order (Day 12 Relay -> Joint Yard)
// ============================================================================

export const RADIO_ORDER_APPROACH_COMMANDS: readonly CampaignCommandId[] = Object.freeze([
  'glassbone',
  'chitin',
  'rustborn',
  'aurelia',
  'ironbloom',
]);

export interface FinalApproachLegVerification {
  readonly order: 1 | 2 | 3 | 4 | 5;
  readonly commandId: CampaignCommandId;
  readonly missionId: CampaignMissionId;
  readonly startTime: string;
  readonly handoffTime: string;
  readonly carrierUnitType: string;
  readonly carrierDisplayName: string;
  readonly senderPlateId: string;
  readonly senderExitCoord: SurveyGridCoord;
  readonly receiverEntryCoord: SurveyGridCoord;
  readonly nextCommandId: CampaignCommandId | 'joint';
  readonly missionEvaluatorPassed: boolean;
  readonly continuousChainHandoffOk: boolean;
  readonly singleCoreCount: number;
  readonly speedReducedTo65Pct: boolean;
  readonly stealthBlocked: boolean;
  readonly noThreeNoteChimeInMission09: boolean;
  readonly offMapSightBlocked: boolean;
  readonly fractureDispatchAligned: boolean;
}

export interface CommandFractureStageParityRow {
  readonly commandId: CampaignCommandId;
  readonly activeRoadName: string;
  readonly activeRoadCoord: SurveyGridCoord;
  readonly otherLegDispatchCount: number;
  readonly zeroRemoteSightOnDispatches: boolean;
  readonly indefiniteWhiteLineWaitVerified: boolean;
  readonly implicitDockRejected: boolean;
  readonly explicitDockFiredAllSixStages: boolean;
  readonly horizonTransitionExact: boolean;
  readonly threeNoteChimeFiredExactlyOnce: boolean;
  readonly passed: boolean;
}

export interface FiveFinalApproachesReport {
  readonly timestamps: readonly string[];
  readonly timestampsStrictlyMonotonic: boolean;
  readonly coreId: typeof ORIGINAL_CORE_ID;
  readonly duplicateCoreBlocked: boolean;
  readonly transportBypassBlocked: boolean;
  readonly socketBonusesDisabled: boolean;
  readonly coreRelayContractsOk: boolean;
  readonly fractureContractsOk: boolean;
  readonly legs: readonly FinalApproachLegVerification[];
  readonly fractureParityByCommand: readonly CommandFractureStageParityRow[];
  readonly continuousChainInvariantsOk: boolean;
  readonly continuousChainHash: string;
  readonly passed: boolean;
  readonly errors: readonly string[];
}

function verifyOffMapSightBlockedForLeg(legOrder: 1 | 2 | 3 | 4 | 5, commandId: CampaignCommandId): boolean {
  const viewer = createCampaignKnowledgeViewer({ viewerTeam: 0, mode: 'player' });
  const localFog = {
    size: 100,
    isVisible: (tx: number, tz: number) => tx < 20 && tz < 20,
    isWorldVisible: (wx: number, wz: number) => wx < 40 && wz < 40,
    isExplored: (tx: number, tz: number) => tx < 20 && tz < 20,
    isWorldExplored: (wx: number, wz: number) => wx < 40 && wz < 40,
  };
  const sim = {
    tick: 100 + legOrder * 10,
    time: 5 + legOrder,
    fog: localFog,
    units: [{ id: 10 + legOrder, type: 'scout', team: 0, x: 12, z: 12, hp: 100, maxHp: 100, sight: 10 }],
    buildings: [],
  };
  const offMapUnitId = 900 + legOrder;
  const world: CampaignKnowledgeWorld = {
    scenarioId: `${commandId}-09-offmap-check`,
    clues: [
      {
        id: `offmap-clue-${legOrder}`,
        kind: 'note',
        coord: 'E5',
        x: 160,
        z: 160,
        shapeLabel: 'Unseen handoff plate',
        scanCanRevealShape: false,
        witnessedTitle: 'Hidden off-map receipt',
        witnessedSummary: 'Must never appear across districts.',
        witnessRequirement: { requiresCurrentSight: true },
      },
    ],
    contacts: [
      {
        id: `offmap-carrier-${legOrder}`,
        entityId: offMapUnitId,
        callsign: 'Off-map relay carrier',
        coord: 'E5',
        x: 160,
        z: 160,
        team: 1,
        shapeLabel: 'Unseen silhouette',
        alive: true,
        moving: true,
      },
    ],
    structures: [],
    bridges: [],
    publicDispatches: [
      {
        id: `dispatch-leg-${legOrder}`,
        channel: 'day12_relay_radio',
        scope: 'district',
        issuedAtTick: 100 + legOrder * 10,
        issuedAtSimSec: 5 + legOrder,
        headline: `Day 12 leg ${legOrder} public radio dispatch`,
        verbatimText: 'Bell transferred; zero tactical coordinates transmitted.',
        soundDescription: 'Two unfinished relay tones over radio static.',
      },
    ],
    sensoryCues: [
      {
        id: `offmap-sfx-${legOrder}`,
        channel: 'local_audio',
        emittedAtTick: 100 + legOrder * 10,
        emittedAtSimSec: 5 + legOrder,
        x: 160,
        z: 160,
        coord: 'E5',
        sourceEntityId: offMapUnitId,
        sourceTeam: 1,
        audioCueId: 'sfx:relic_pickup',
        soundDescription: 'Unseen off-map footsteps',
      },
      {
        id: `public-dispatch-cue-${legOrder}`,
        channel: 'public_broadcast',
        emittedAtTick: 100 + legOrder * 10,
        emittedAtSimSec: 5 + legOrder,
        dispatchId: `dispatch-leg-${legOrder}`,
        audioCueId: 'comm:voice:day12-relay-last-lift',
        soundDescription: 'Public Day 12 radio relay dispatch',
        verbatimText: 'Bell transferred; zero tactical coordinates transmitted.',
      },
    ],
    teamLedgers: {
      0: {
        team: 0,
        rememberedStructures: {},
        rememberedBridges: {},
        witnessedClues: {},
        knownRumors: [],
        receivedDispatchIds: [`dispatch-leg-${legOrder}`],
      },
    },
  };

  const hud = projectCampaignHudObservation(sim, world, viewer);
  const audio = projectCampaignAudioObservation(sim, world, viewer);
  const captions = projectCampaignCaptionObservation(sim, world, viewer);
  const inspector = getCampaignEntityInspectorView(
    sim,
    { id: offMapUnitId, kind: 'unit', team: 1, x: 160, z: 160, type: 'droid', hp: 180, maxHp: 180 },
    world,
    viewer
  );
  const webmcp = projectCampaignWebMcpObservation(sim, world, viewer);

  const publicAudioOnly =
    audio.cues.length === 1 && audio.cues[0].id === `public-dispatch-cue-${legOrder}` && audio.cues[0].x === null;
  const publicCaptionOnly =
    captions.captions.length === 1 &&
    captions.captions[0].id === `public-dispatch-cue-${legOrder}` &&
    captions.captions[0].coord === null;

  return (
    hud.currentSight.contacts.length === 0 &&
    hud.currentSight.clues.length === 0 &&
    hud.publicDispatches.length === 1 &&
    publicAudioOnly &&
    publicCaptionOnly &&
    inspector.visible === false &&
    webmcp.currentSight.contacts.length === 0
  );
}

export function verifyFiveFinalApproachesInRadioOrder(): FiveFinalApproachesReport {
  const errors: string[] = [];
  const schedule = getCanonicalRelaySchedule();
  const plates = createDefaultRelayPlates();
  const coreRelayContractsOk = schedule.length === 6 && plates.length === 5 && createDefaultEnemyExits().length === 5;
  const fractureContractsOk = validateFractureStageContracts().ok;
  if (!coreRelayContractsOk) errors.push('CoreRelaySystem contract validation failed');
  if (!fractureContractsOk) errors.push('FractureStage contract validation failed');

  // 1. Run each individual Mission 09 evaluator strictly in radio order
  const m9Evaluators: Readonly<
    Record<
      CampaignCommandId,
      { readonly mission: AuthoredCampaignMission; readonly passed: boolean; readonly entryCoord: SurveyGridCoord }
    >
  > = {
    glassbone: {
      mission: GLASSBONE_09_MISSION,
      passed: evaluateGlassbone09Mechanics().passed,
      entryCoord: 'A4',
    },
    chitin: {
      mission: CHITIN_MISSION_09,
      passed:
        rehearseChitin09LengthOfBreath().victory &&
        CHITIN_MISSION_09.carryover.emittedFlags['chitin.m9_bell_received_from_glassbone_0419'] === true,
      entryCoord: 'A3',
    },
    rustborn: {
      mission: RUSTBORN_MISSION_09,
      passed: rehearseRustborn09CoreRelay({ survivingTractorsFromM8: 5 }).passed,
      entryCoord: 'A5',
    },
    aurelia: {
      mission: AURELIA_09_MISSION,
      passed: rehearseAurelia09ElevenSeconds({ simulateMissedSurgeAndWaterDrop: true }).relayInvariants.ok,
      entryCoord: 'E4',
    },
    ironbloom: {
      mission: IRONBLOOM_09_MISSION,
      passed: simulateIronbloom09GatesWork({ dropAndRecoverSouthSide: true, dropAndRecoverNorthSide: true }).passed,
      entryCoord: 'E5',
    },
  };

  // 2. Execute ONE continuous single-Bell CoreRelaySystem across all 5 legs (04:10 -> 05:02)
  const relay = new CoreRelaySystem({
    scenarioId: 'day-12-five-leg-radio-order-chain',
    playerCommandId: 'ironbloom',
    playerTeam: 0,
    initialCoreX: 10,
    initialCoreZ: 20,
    initialCoreCoord: 'A4',
    plates,
    enemyExits: createDefaultEnemyExits(),
    dockingLine: createDefaultDockingLine(),
    units: [
      {
        id: 101,
        callsign: 'Prism Gyro-Node',
        type: 'engineer',
        factionId: 'glassbone',
        team: 0,
        x: 10,
        z: 20,
        coord: 'A4',
        hp: 200,
        baseSpeed: 5,
      },
      {
        id: 201,
        callsign: 'Mantis Stalker',
        type: 'droid',
        factionId: 'chitin',
        team: 0,
        x: 40,
        z: 20,
        coord: 'E4',
        hp: 220,
        baseSpeed: 6,
      },
      {
        id: 301,
        callsign: 'Dune-Ripper Technical',
        type: 'scout',
        factionId: 'rustborn',
        team: 0,
        x: 80,
        z: 20,
        coord: 'E3',
        hp: 200,
        baseSpeed: 7,
      },
      {
        id: 401,
        callsign: 'Valkyrie Skimmer',
        type: 'skimmer',
        factionId: 'aurelia',
        team: 0,
        x: 120,
        z: 20,
        coord: 'A1',
        hp: 180,
        baseSpeed: 7,
      },
      {
        id: 501,
        callsign: 'K-9 Striker',
        type: 'droid',
        factionId: 'ironbloom',
        team: 0,
        x: 160,
        z: 20,
        coord: 'A3',
        hp: 200,
        baseSpeed: 6,
      },
      {
        id: 950,
        callsign: 'Forbidden Dropship',
        type: 'dropship',
        factionId: 'aurelia',
        team: 0,
        x: 120,
        z: 20,
        coord: 'A1',
        hp: 260,
        baseSpeed: 9,
        flying: true,
        isTransport: true,
      },
    ],
  });

  const duplicateCoreBlocked = !relay.attemptCreateDuplicateCore('second-bell-illegal').ok;
  const pickup0410 = relay.pickUpCore(101);
  if (!pickup0410.ok) errors.push('Leg 1 (04:10) Glassbone Prism Gyro-Node initial Bell pickup failed');
  const transportBypassBlocked =
    !relay.attemptBoardTransport(950, 101).ok && !relay.attemptAirliftBearer('mule-1', 101).ok;
  const socketBonusesDisabled = getDisabledCampaignSocketBonuses(0).campaignSocketBonusesDisabled;

  const legSpecs: ReadonlyArray<{
    readonly order: 1 | 2 | 3 | 4 | 5;
    readonly commandId: CampaignCommandId;
    readonly carrierId: number;
    readonly receiverId: number | null;
    readonly plateId: string;
    readonly targetX: number;
    readonly targetZ: number;
    readonly receiverEntryCoord: SurveyGridCoord;
  }> = [
    {
      order: 1,
      commandId: 'glassbone',
      carrierId: 101,
      receiverId: 201,
      plateId: 'plate-glassbone-to-chitin',
      targetX: 40,
      targetZ: 20,
      receiverEntryCoord: 'A3',
    },
    {
      order: 2,
      commandId: 'chitin',
      carrierId: 201,
      receiverId: 301,
      plateId: 'plate-chitin-to-rustborn',
      targetX: 80,
      targetZ: 20,
      receiverEntryCoord: 'A5',
    },
    {
      order: 3,
      commandId: 'rustborn',
      carrierId: 301,
      receiverId: 401,
      plateId: 'plate-rustborn-to-aurelia',
      targetX: 120,
      targetZ: 20,
      receiverEntryCoord: 'E4',
    },
    {
      order: 4,
      commandId: 'aurelia',
      carrierId: 401,
      receiverId: 501,
      plateId: 'plate-aurelia-to-ironbloom',
      targetX: 160,
      targetZ: 20,
      receiverEntryCoord: 'E5',
    },
    {
      order: 5,
      commandId: 'ironbloom',
      carrierId: 501,
      receiverId: null,
      plateId: 'plate-ironbloom-to-joint',
      targetX: 200,
      targetZ: 20,
      receiverEntryCoord: 'C3',
    },
  ];

  const legs: FinalApproachLegVerification[] = [];
  for (const spec of legSpecs) {
    const legSchedule = schedule[spec.order - 1];
    const nextSchedule = schedule[spec.order];
    const plate = plates.find((p) => p.id === spec.plateId)!;
    const evalInfo = m9Evaluators[spec.commandId];

    const carrierUnit = relay.getUnit(spec.carrierId)!;
    const speedReducedTo65Pct =
      Math.abs(carrierUnit.effectiveSpeed - carrierUnit.baseSpeed * CORE_RELAY_CARRIER_SPEED_MULT) < 1e-6;
    const stealthBlocked = !relay.tryEnableStealth(spec.carrierId).ok;

    relay.moveUnit(spec.carrierId, spec.targetX, spec.targetZ, plate.coord);
    relay.step(0.05);

    let continuousChainHandoffOk = false;
    if (spec.receiverId !== null) {
      const ho = relay.executeRelayHandoff({
        plateId: spec.plateId,
        outgoingCarrierUnitId: spec.carrierId,
        incomingReceiverUnitId: spec.receiverId,
      });
      continuousChainHandoffOk = ho.ok && ho.handoff?.localTime === nextSchedule.localTime;
    } else {
      const joint = relay.acceptGateCallForJointControl({
        playerCommandId: 'ironbloom',
        currentSelectionIds: [spec.carrierId],
        carrierUnitId: spec.carrierId,
      });
      continuousChainHandoffOk = joint.ok && joint.jointControl.granted && relay.getDockingState().atWhiteLine;
    }

    const noThreeNoteChimeInMission09 = !evalInfo.mission.localProduction.audioCueIds.some((c) => c.includes('3note'));
    const offMapSightBlocked = verifyOffMapSightBlockedForLeg(spec.order, spec.commandId);
    const dispatches = buildWitnessedDispatchesForCommand(spec.commandId);
    const fractureDispatchAligned =
      dispatches.activeCommandLeg.order === spec.order &&
      dispatches.activeCommandLeg.localTime === legSchedule.localTime &&
      dispatches.activeCommandLeg.carrierUnitType === legSchedule.carrierUnitType &&
      dispatches.otherLegDispatches.length === 4 &&
      dispatches.otherLegDispatches.every(
        (d) => !d.grantsRemoteSight && !d.revealsTacticalFog && d.liveTacticalSightCoords.length === 0
      );

    const singleCoreCount = relay.getCoreCount();
    if (
      !evalInfo.passed ||
      !continuousChainHandoffOk ||
      singleCoreCount !== 1 ||
      !speedReducedTo65Pct ||
      !stealthBlocked ||
      !noThreeNoteChimeInMission09 ||
      !offMapSightBlocked ||
      !fractureDispatchAligned
    ) {
      errors.push(`Day 12 Leg ${spec.order} (${spec.commandId}) verification failed`);
    }

    legs.push(
      Object.freeze({
        order: spec.order,
        commandId: spec.commandId,
        missionId: evalInfo.mission.missionId,
        startTime: legSchedule.localTime,
        handoffTime: nextSchedule.localTime,
        carrierUnitType: legSchedule.carrierUnitType,
        carrierDisplayName: legSchedule.carrierDisplayName,
        senderPlateId: plate.id,
        senderExitCoord: plate.coord,
        receiverEntryCoord: spec.receiverEntryCoord,
        nextCommandId: nextSchedule.commandId,
        missionEvaluatorPassed: evalInfo.passed,
        continuousChainHandoffOk,
        singleCoreCount,
        speedReducedTo65Pct,
        stealthBlocked,
        noThreeNoteChimeInMission09,
        offMapSightBlocked,
        fractureDispatchAligned,
      })
    );
  }

  // 3. Verify FractureStageController parity for EVERY one of the 5 commands
  const fractureParityByCommand: CommandFractureStageParityRow[] = [];
  for (const commandId of RADIO_ORDER_APPROACH_COMMANDS) {
    const cues: string[] = [];
    const fracture = new FractureStageController({
      playerCommandId: commandId,
      onAudioCue: (ids) => cues.push(...ids),
    });
    const layout = buildJointYardStageLayout(commandId);
    const otherDispatches = fracture.getOtherLegDispatches();
    const zeroRemoteSightOnDispatches = otherDispatches.every(
      (d) => !d.grantsRemoteSight && !d.revealsTacticalFog && d.liveTacticalSightCoords.length === 0
    );

    fracture.playDispatches();
    fracture.skipDispatches();
    fracture.acceptGateCall();

    // Indefinite wait at white line never auto-docks
    fracture.advance(60_000);
    const indefiniteWhiteLineWaitVerified =
      fracture.phase === 'awaiting_explicit_order' && fracture.getSequenceProgress().fractureTriggerCount === 0;
    const implicitDockRejected = !fracture.issueExplicitDockOrder({ explicitReturnOrder: false }).ok;
    const explicitDock = fracture.issueExplicitDockOrder({ explicitReturnOrder: true });
    for (let i = 0; i < 6; i++) fracture.advance(10_000);

    const progress = fracture.getSequenceProgress();
    const explicitDockFiredAllSixStages =
      explicitDock.ok &&
      fracture.phase === 'fractured_complete' &&
      progress.firedStageOrder.join(',') === FRACTURE_SEQUENCE_STAGE_ORDER.join(',');
    const horizonTransitionExact = progress.horizonHistory.join('->') === 'intact->rising->fractured';
    const threeNoteChimeFiredExactlyOnce =
      progress.threeNoteChimeSounded && cues.filter((c) => c === FRACTURE_THREE_NOTE_CHIME_CUE_ID).length === 1;
    const passed =
      otherDispatches.length === 4 &&
      zeroRemoteSightOnDispatches &&
      indefiniteWhiteLineWaitVerified &&
      implicitDockRejected &&
      explicitDockFiredAllSixStages &&
      horizonTransitionExact &&
      threeNoteChimeFiredExactlyOnce &&
      fracture.auditInvariants().ok;
    if (!passed) {
      errors.push(`FractureStageController parity failed for command "${commandId}"`);
    }

    fractureParityByCommand.push(
      Object.freeze({
        commandId,
        activeRoadName: layout.activeCommandRoadName,
        activeRoadCoord: layout.activeCommandRoadCoord,
        otherLegDispatchCount: otherDispatches.length,
        zeroRemoteSightOnDispatches,
        indefiniteWhiteLineWaitVerified,
        implicitDockRejected,
        explicitDockFiredAllSixStages,
        horizonTransitionExact,
        threeNoteChimeFiredExactlyOnce,
        passed,
      })
    );
  }

  const timestamps = schedule.map((l) => l.localTime);
  const expectedTimestamps = ['04:10', '04:19', '04:31', '04:46', '04:55', '05:02'];
  const timestampsStrictlyMonotonic = timestamps.join(',') === expectedTimestamps.join(',');
  if (!timestampsStrictlyMonotonic) {
    errors.push(`Relay timestamp sequence mismatch: ${timestamps.join(',')}`);
  }
  const continuousChainInvariantsOk = relay.auditInvariants().ok && relay.getCoreCount() === 1;
  if (!continuousChainInvariantsOk || !duplicateCoreBlocked || !transportBypassBlocked || !socketBonusesDisabled) {
    errors.push('Continuous 5-leg CoreRelaySystem invariants failed');
  }

  return Object.freeze({
    timestamps: Object.freeze(timestamps),
    timestampsStrictlyMonotonic,
    coreId: ORIGINAL_CORE_ID,
    duplicateCoreBlocked,
    transportBypassBlocked,
    socketBonusesDisabled,
    coreRelayContractsOk,
    fractureContractsOk,
    legs: Object.freeze(legs),
    fractureParityByCommand: Object.freeze(fractureParityByCommand),
    continuousChainInvariantsOk,
    continuousChainHash: relay.computeStateHash(),
    passed: errors.length === 0,
    errors: Object.freeze(errors),
  });
}

// ============================================================================
// Part 3 — All 10 Manifests, Private Endings, Archive Dates & Multi-Profile Isolation
// ============================================================================

export interface ManifestEndingVerificationRow {
  readonly commandId: CampaignCommandId;
  readonly roadName: string;
  readonly gridCoord: SurveyGridCoord;
  readonly optionIndex: 0 | 1;
  readonly optionId: string;
  readonly outcomeId: string;
  readonly closingBeatKind: LastLiftClosingBeatKind;
  readonly epilogueStageOrderMatched: boolean;
  readonly foreignRoadRejected: boolean;
  readonly reversibleReservationVerified: boolean;
  readonly brokenWorldRevealMethod: 'free_camera_pan' | 'window_reflection';
  readonly manifestCommittedOnce: boolean;
  readonly bothCallsRecorded: boolean;
  readonly tikHiddenDuringAscent: boolean;
  readonly skirmishRulesUntouched: boolean;
  readonly otherFourCommandsUntouched: boolean;
  readonly passed: boolean;
}

export interface CarryoverDefectRegressionCheck {
  readonly aureliaDeclinedVisit3NativeFalse: boolean;
  readonly chitinDeclinedVisit3NativeFalse: boolean;
  readonly chitinM3TwoClutchesNative: boolean;
  readonly glassboneM2KeptBribeNativeFalse: boolean;
  readonly glassboneDeclinedVisit2NativeFalse: boolean;
  readonly glassboneSettledVisit2NativeTrue: boolean;
  readonly glassboneVisit3BackAlleyNativeFalse: boolean;
  readonly glassboneDeclinedVisit3NativeFalse: boolean;
  readonly rustbornM7StreetAndM8TractorsNative: boolean;
  readonly passed: boolean;
}

export interface PostFractureArchiveDatesCheck {
  readonly preFractureAfterItemsBlocked: boolean;
  readonly postFractureAfterItemCount: number;
  readonly archiveDatesInOrder: readonly string[];
  readonly month11ContainmentAndHeistPresent: boolean;
  readonly anniversaryItemPresent: boolean;
  readonly earlyReplayRehidesAfterMail: boolean;
  readonly authorNoteLeakCount: number;
  readonly passed: boolean;
}

export interface CommandMultiProfileIsolationRow {
  readonly commandId: CampaignCommandId;
  readonly profileAOptionId: string;
  readonly profileBOptionId: string;
  readonly profileAOtherFourCommandsFresh: boolean;
  readonly profileBOtherFourCommandsFresh: boolean;
  readonly serializeRestorePreservesBothDistinct: boolean;
  readonly earlyChapterReplayPreservesEnding: boolean;
  readonly archiveReadPreservesEnding: boolean;
  readonly replayAlternateLiftPreservesOriginalChoice: boolean;
  readonly passed: boolean;
}

export interface TenManifestsAndIsolationReport {
  readonly lastLiftContractsOk: boolean;
  readonly manifests: readonly ManifestEndingVerificationRow[];
  readonly carryoverRegressionCheck: CarryoverDefectRegressionCheck;
  readonly postFractureArchiveDates: PostFractureArchiveDatesCheck;
  readonly multiProfileIsolation: readonly CommandMultiProfileIsolationRow[];
  readonly passed: boolean;
  readonly errors: readonly string[];
}

function unlockAllNineMissions(
  baseStore: CampaignProfileStore,
  commandId: CampaignCommandId,
  m2Flags?: Readonly<Record<string, boolean | string | number>>,
  m3Flags?: Readonly<Record<string, boolean | string | number>>
): CampaignProfileStore {
  let store = baseStore;
  for (let i = 1; i <= 9; i++) {
    const storyFlags = i === 2 ? m2Flags : i === 3 ? m3Flags : undefined;
    store = recordMissionVictory(store, {
      missionId: makeMissionId(commandId, i as CampaignMissionIndex),
      storyFlags,
      timestampIso: `2026-11-0${i}T08:00:00.000Z`,
    }).store;
  }
  return store;
}

function areOtherCommandsFresh(store: CampaignProfileStore, activeCommand: CampaignCommandId): boolean {
  for (const other of CAMPAIGN_COMMAND_ORDER) {
    if (other === activeCommand) continue;
    const rec = store.commands[other];
    if (
      rec.completedMissionIds.length !== 0 ||
      rec.endingUnlocked ||
      rec.endingCompleted ||
      rec.chosenLiftOptionId !== null ||
      rec.lastFreightCard !== null ||
      Object.values(rec.homeVisitStates).some((s) => s !== 'locked')
    ) {
      return false;
    }
  }
  return true;
}

function verifyCarryoverDefectRegressions(): CarryoverDefectRegressionCheck {
  // 1. Aurelia declined Visit 3 -> hotelLodgersGaleNameplate resolves false natively!
  let auStore = createFreshCampaignProfileStore('2026-11-01T00:00:00.000Z');
  auStore = unlockAllNineMissions(auStore, 'aurelia');
  auStore = declineHomeVisit(auStore, { visitId: 'aurelia-visit-3', timestampIso: '2026-11-08T00:00:00.000Z' }).store;
  const auCarry = resolveLastLiftCarryover(undefined, auStore.commands.aurelia);

  // 2. Chitin declined Visit 3 + M03 saved 2 clutches -> native false & 2!
  let chStore = createFreshCampaignProfileStore('2026-11-01T00:00:00.000Z');
  chStore = unlockAllNineMissions(chStore, 'chitin', undefined, { 'chitin.m3_clutches_saved': 2 });
  chStore = declineHomeVisit(chStore, { visitId: 'chitin-visit-3', timestampIso: '2026-11-08T00:00:00.000Z' }).store;
  const chCarry = resolveLastLiftCarryover(undefined, chStore.commands.chitin);

  // 3. Glassbone M02 kept bribe + Visit 2 declined + Visit 3 back-alley vs Visit 2 settled + Visit 3 declined
  let gbDeclinedStore = createFreshCampaignProfileStore('2026-11-01T00:00:00.000Z');
  gbDeclinedStore = unlockAllNineMissions(gbDeclinedStore, 'glassbone', {
    'glassbone.m2.rill_choice': 'kept_bribe',
    'glassbone.m2.rill_released': false,
  });
  gbDeclinedStore = declineHomeVisit(gbDeclinedStore, {
    visitId: 'glassbone-visit-2',
    timestampIso: '2026-11-05T00:00:00.000Z',
  }).store;
  gbDeclinedStore = recordHomeVisitChoice(gbDeclinedStore, {
    visitId: 'glassbone-visit-3',
    choiceId: 'back-alley-only',
    storyFlags: { 'glassbone.outdoor_screen_dog': false },
    timestampIso: '2026-11-08T00:00:00.000Z',
  }).store;
  const gbDeclinedCarry = resolveLastLiftCarryover(undefined, gbDeclinedStore.commands.glassbone);

  let gbSettledV2DeclinedV3 = createFreshCampaignProfileStore('2026-11-01T00:00:00.000Z');
  gbSettledV2DeclinedV3 = unlockAllNineMissions(gbSettledV2DeclinedV3, 'glassbone');
  gbSettledV2DeclinedV3 = recordHomeVisitChoice(gbSettledV2DeclinedV3, {
    visitId: 'glassbone-visit-2',
    choiceId: 'pay-stair-lamp-lit',
    storyFlags: { 'glassbone.capsule_lamp_lit': true },
    timestampIso: '2026-11-05T00:00:00.000Z',
  }).store;
  gbSettledV2DeclinedV3 = declineHomeVisit(gbSettledV2DeclinedV3, {
    visitId: 'glassbone-visit-3',
    timestampIso: '2026-11-08T00:00:00.000Z',
  }).store;
  const gbSettledCarry = resolveLastLiftCarryover(undefined, gbSettledV2DeclinedV3.commands.glassbone);

  // 4. Rustborn M7 street name + M8 tractor count fallback keys
  let rbStore = createFreshCampaignProfileStore('2026-11-01T00:00:00.000Z');
  rbStore = unlockAllNineMissions(rbStore, 'rustborn', {
    'rustborn-07.street_name': 'NO END',
    'rustborn.m8_surviving_tractors': 7,
  });
  const rbCarry = resolveLastLiftCarryover(undefined, rbStore.commands.rustborn);

  const aureliaDeclinedVisit3NativeFalse = auCarry.hotelLodgersGaleNameplate === false;
  const chitinDeclinedVisit3NativeFalse = chCarry.grandmotherReunited === false;
  const chitinM3TwoClutchesNative = chCarry.clutchesSaved === 2;
  const glassboneM2KeptBribeNativeFalse = gbDeclinedCarry.rillKeptVoice === false;
  const glassboneDeclinedVisit2NativeFalse = gbDeclinedCarry.staircaseAccountSettled === false;
  const glassboneSettledVisit2NativeTrue = gbSettledCarry.staircaseAccountSettled === true;
  const glassboneVisit3BackAlleyNativeFalse = gbDeclinedCarry.dogSilhouetteKept === false;
  const glassboneDeclinedVisit3NativeFalse = gbSettledCarry.dogSilhouetteKept === false;
  const rustbornM7StreetAndM8TractorsNative =
    rbCarry.printedStreetName === 'NO END' && rbCarry.survivingTractorCount === 7;

  return Object.freeze({
    aureliaDeclinedVisit3NativeFalse,
    chitinDeclinedVisit3NativeFalse,
    chitinM3TwoClutchesNative,
    glassboneM2KeptBribeNativeFalse,
    glassboneDeclinedVisit2NativeFalse,
    glassboneSettledVisit2NativeTrue,
    glassboneVisit3BackAlleyNativeFalse,
    glassboneDeclinedVisit3NativeFalse,
    rustbornM7StreetAndM8TractorsNative,
    passed:
      aureliaDeclinedVisit3NativeFalse &&
      chitinDeclinedVisit3NativeFalse &&
      chitinM3TwoClutchesNative &&
      glassboneM2KeptBribeNativeFalse &&
      glassboneDeclinedVisit2NativeFalse &&
      glassboneSettledVisit2NativeTrue &&
      glassboneVisit3BackAlleyNativeFalse &&
      glassboneDeclinedVisit3NativeFalse &&
      rustbornM7StreetAndM8TractorsNative,
  });
}

function verifyPostFractureArchiveDates(): PostFractureArchiveDatesCheck {
  const afterCol = CIVILIAN_ARCHIVE_COLLECTION_BY_ID.get('city/after');
  const expectedIds = afterCol ? afterCol.itemIds : [];
  let ledger = createArchiveLedger('ironbloom');

  // Pre-Fracture Day 12 MUST reject every city/after discovery
  let preFractureAfterItemsBlocked = true;
  for (const itemId of expectedIds) {
    const preAttempt = recordArchiveEncounter(ledger, {
      itemId,
      context: { commandId: 'ironbloom', currentDay: 12, fractureCompleted: false },
      timestampIso: '2026-11-12T05:00:00.000Z',
    });
    if (preAttempt.added) preFractureAfterItemsBlocked = false;
  }

  // Post-Fracture MUST admit all 7 city/after items in exact chronological date order
  for (const itemId of expectedIds) {
    const res = recordArchiveEncounter(ledger, {
      itemId,
      context: { commandId: 'ironbloom', currentDay: 'post-fracture', fractureCompleted: true },
      timestampIso: '2026-11-13T05:00:00.000Z',
    });
    ledger = res.ledger;
  }

  const postView = projectArchiveReaderView(ledger, {
    commandId: 'ironbloom',
    currentDay: 'post-fracture',
    fractureCompleted: true,
    silentReadingMode: true,
  });
  const replayView = projectArchiveReaderView(ledger, {
    commandId: 'ironbloom',
    currentDay: 'post-fracture',
    fractureCompleted: true,
    replayMissionId: 'ironbloom-01',
    silentReadingMode: true,
  });

  const archiveDatesInOrder = postView.entries.map((e) => e.item.publicationDate);
  const month11ContainmentAndHeistPresent =
    postView.entries.some((e) => e.item.itemId === 'after-month-08-kitchen') &&
    postView.entries.some(
      (e) =>
        e.item.itemId === 'after-month-11-heist' &&
        e.silentReadingText.includes('Forge Dispatch') &&
        e.silentReadingText.includes('Sive Ort')
    );
  const anniversaryItemPresent = postView.entries.some(
    (e) => e.item.itemId === 'after-anniversary-service' && e.silentReadingText.includes('Blackout Megaplex')
  );
  const earlyReplayRehidesAfterMail =
    replayView.entries.length === 0 && replayView.hiddenFutureEncounterCount === expectedIds.length;
  const authorNoteLeakCount = postView.entries.reduce(
    (acc, e) => acc + findAuthorNoteLeaks(e.silentReadingText).length + findAuthorNoteLeaks(e.audioDescription).length,
    0
  );

  return Object.freeze({
    preFractureAfterItemsBlocked,
    postFractureAfterItemCount: postView.entries.length,
    archiveDatesInOrder: Object.freeze(archiveDatesInOrder),
    month11ContainmentAndHeistPresent,
    anniversaryItemPresent,
    earlyReplayRehidesAfterMail,
    authorNoteLeakCount,
    passed:
      preFractureAfterItemsBlocked &&
      postView.entries.length === 7 &&
      month11ContainmentAndHeistPresent &&
      anniversaryItemPresent &&
      earlyReplayRehidesAfterMail &&
      authorNoteLeakCount === 0,
  });
}

export function verifyTenManifestsAndMultiProfileIsolation(): TenManifestsAndIsolationReport {
  const errors: string[] = [];
  const lastLiftContractsOk = validateLastLiftDeliveryContracts().ok;
  if (!lastLiftContractsOk) errors.push('LastLiftDelivery contract audit failed');

  const manifests: ManifestEndingVerificationRow[] = [];
  const multiProfileIsolation: CommandMultiProfileIsolationRow[] = [];

  for (const commandId of CAMPAIGN_COMMAND_ORDER) {
    const road = CAMPAIGN_ENDING.roadChoices[commandId];
    const foreignCommand = CAMPAIGN_COMMAND_ORDER.find((c) => c !== commandId)!;
    const foreignOptionId = CAMPAIGN_ENDING.roadChoices[foreignCommand].options[0].id;
    const storesByOption: CampaignProfileStore[] = [];

    for (const optionIndex of [0, 1] as const) {
      const option = road.options[optionIndex];
      const otherOption = road.options[optionIndex === 0 ? 1 : 0];
      let store = unlockAllNineMissions(createFreshCampaignProfileStore('2026-11-01T00:00:00.000Z'), commandId);
      store = startCampaignRun(store, {
        commandId,
        kind: 'ending',
        scenarioId: CAMPAIGN_ENDING_ID,
        runId: `reconcile-${commandId}-${optionIndex}`,
        timestampIso: '2026-11-12T05:05:00.000Z',
      }).store;

      const delivery = new LastLiftDeliveryController({
        playerCommandId: commandId,
        profile: store.commands[commandId],
        dockedAtIso: '2026-11-12T05:05:00.000Z',
      });

      const foreignRoadRejected = delivery.reserveGroup(foreignOptionId).code === 'WRONG_ROAD_OPTION';
      delivery.listenToGroup(road.options[0].id);
      delivery.listenToGroup(road.options[1].id);
      delivery.reserveGroup(otherOption.id);
      const rev = delivery.reserveGroup(option.id);
      const reversibleReservationVerified = rev.ok && rev.reversedFromOptionId === otherOption.id;

      const bell = delivery.ringFreightBell({
        optionId: option.id,
        explicitBellRing: true,
        profileStore: store,
        timestampIso: '2026-11-12T05:08:00.000Z',
      });
      const doubleBellRejected = delivery.ringFreightBell().code === 'ALREADY_COMMITTED';
      store = bell.profileStore ?? store;

      // Advance ascent -> broken world reveal (alternate free_camera_pan vs window_reflection)
      delivery.advance(LAST_LIFT_ASCENT_DURATION_MS);
      const revealMethod: 'free_camera_pan' | 'window_reflection' =
        optionIndex === 0 ? 'free_camera_pan' : 'window_reflection';
      if (revealMethod === 'free_camera_pan') {
        delivery.panCameraPastHighwaySign({ panYawDeg: 45, panDistanceTiles: 14 });
      } else {
        delivery.advance(LAST_LIFT_REFLECTION_HOLD_MS);
      }
      delivery.advance(LAST_LIFT_PICTURE_REST_MS);

      const epStages = delivery.getEpilogueStages() ?? [];
      for (const st of epStages) {
        delivery.advance(st.durationMs);
      }
      const epProgress = delivery.getEpilogueProgress();
      const menuRes = delivery.completeAndReturnToMenu({
        profileStore: store,
        timestampIso: '2026-11-12T05:25:00.000Z',
      });
      store = menuRes.profileStore ?? store;
      storesByOption.push(store);

      const outcome = bell.outcome;
      const profileAfter = store.commands[commandId];
      const epilogueStageOrderMatched =
        epProgress.allStagesCompleted &&
        epProgress.firedStageOrder.join(',') === LAST_LIFT_EPILOGUE_STAGE_ORDER.join(',');
      const closingBeatKind = epStages[2]?.closingBeatKind ?? 'name';
      const manifestCommittedOnce =
        bell.ok &&
        bell.bellRingCount === 1 &&
        doubleBellRejected &&
        profileAfter.chosenLiftOptionId === option.id &&
        profileAfter.lastFreightCard?.optionId === option.id;
      const bothCallsRecorded = profileAfter.lastFreightCard?.heardOptionIds.length === 2;
      const tikHiddenDuringAscent = commandId === 'chitin' ? outcome?.tikVisibleDuringAscent === false : true;
      const skirmishRulesUntouched = menuRes.ok && menuRes.skirmishRulesUntouched;
      const otherFourCommandsUntouched = areOtherCommandsFresh(store, commandId);

      const rowPassed =
        Boolean(outcome) &&
        foreignRoadRejected &&
        reversibleReservationVerified &&
        epilogueStageOrderMatched &&
        closingBeatKind === LAST_LIFT_CLOSING_BEATS[commandId] &&
        manifestCommittedOnce &&
        bothCallsRecorded &&
        tikHiddenDuringAscent &&
        skirmishRulesUntouched &&
        otherFourCommandsUntouched &&
        delivery.auditInvariants().ok;
      if (!rowPassed) {
        errors.push(`Last Lift manifest verification failed for ${commandId}/${option.id}`);
      }

      manifests.push(
        Object.freeze({
          commandId,
          roadName: road.roadName,
          gridCoord: road.gridCoord,
          optionIndex,
          optionId: option.id,
          outcomeId: outcome?.outcomeId ?? 'missing',
          closingBeatKind,
          epilogueStageOrderMatched,
          foreignRoadRejected,
          reversibleReservationVerified,
          brokenWorldRevealMethod: revealMethod,
          manifestCommittedOnce,
          bothCallsRecorded,
          tikHiddenDuringAscent,
          skirmishRulesUntouched,
          otherFourCommandsUntouched,
          passed: rowPassed,
        })
      );
    }

    // Multi-profile isolation + serialize/restore + earlier replay + archive read non-overwrite check
    const [storeA, storeB] = storesByOption;
    const rawA = serializeCampaignProfileEnvelope(storeA);
    const rawB = serializeCampaignProfileEnvelope(storeB);
    const restoredA = parseAndMigrateCampaignProfiles(rawA);
    const restoredB = parseAndMigrateCampaignProfiles(rawB);

    const optA = road.options[0].id;
    const optB = road.options[1].id;
    const serializeRestorePreservesBothDistinct =
      restoredA.status === 'loaded' &&
      restoredB.status === 'loaded' &&
      restoredA.store.commands[commandId].chosenLiftOptionId === optA &&
      restoredB.store.commands[commandId].chosenLiftOptionId === optB &&
      computeCanonicalHash(restoredA.store) === computeCanonicalHash(storeA) &&
      computeCanonicalHash(restoredB.store) === computeCanonicalHash(storeB);

    // Replay Chapter 1/2 + inspect archive on restored Store A -> canonical ending & manifest stay intact!
    const ch1ReplaySession = resolvePlaySessionPlans(restoredA.store.commands[commandId], {
      kind: 'mission',
      missionId: makeMissionId(commandId, 1),
    });
    const afterEarlierReplay = recordMissionVictory(restoredA.store, {
      missionId: makeMissionId(commandId, 2),
      storyFlags: { [`${commandId}.replay_probe`]: true },
      timestampIso: '2026-11-14T08:00:00.000Z',
    }).store;
    const earlyChapterReplayPreservesEnding =
      ch1ReplaySession.isReplay &&
      ch1ReplaySession.restrictedComparedToStanding &&
      afterEarlierReplay.commands[commandId].chosenLiftOptionId === optA &&
      afterEarlierReplay.commands[commandId].lastFreightCard?.optionId === optA &&
      afterEarlierReplay.commands[commandId].endingCompleted === true &&
      areOtherCommandsFresh(afterEarlierReplay, commandId);

    const afterArchiveRead = recordCampaignArchiveItems(afterEarlierReplay, commandId, ['after-month-11-heist']).store;
    const archiveReadPreservesEnding =
      afterArchiveRead.commands[commandId].chosenLiftOptionId === optA &&
      afterArchiveRead.commands[commandId].lastFreightCard?.optionId === optA &&
      areOtherCommandsFresh(afterArchiveRead, commandId);

    // Replay Last Lift choosing alternate Option B with isReplay: true -> original Option A preserved!
    const replayDelivery = new LastLiftDeliveryController({
      playerCommandId: commandId,
      profile: afterArchiveRead.commands[commandId],
    });
    replayDelivery.listenToGroup(optB);
    replayDelivery.reserveGroup(optB);
    const replayBell = replayDelivery.ringFreightBell({
      optionId: optB,
      explicitBellRing: true,
      profileStore: afterArchiveRead,
      isReplay: true,
      timestampIso: '2026-11-15T05:08:00.000Z',
    });
    const afterLiftReplay = replayBell.profileStore ?? afterArchiveRead;
    const replayAlternateLiftPreservesOriginalChoice =
      replayBell.ok &&
      replayBell.preservedOriginalChoice &&
      afterLiftReplay.commands[commandId].chosenLiftOptionId === optA &&
      afterLiftReplay.commands[commandId].lastFreightCard?.optionId === optA &&
      afterLiftReplay.commands[commandId].lastFreightCard?.replayCount === 1 &&
      areOtherCommandsFresh(afterLiftReplay, commandId);

    const isoPassed =
      areOtherCommandsFresh(storeA, commandId) &&
      areOtherCommandsFresh(storeB, commandId) &&
      serializeRestorePreservesBothDistinct &&
      earlyChapterReplayPreservesEnding &&
      archiveReadPreservesEnding &&
      replayAlternateLiftPreservesOriginalChoice;
    if (!isoPassed) {
      errors.push(`Multi-profile or replay isolation failed for command "${commandId}"`);
    }

    multiProfileIsolation.push(
      Object.freeze({
        commandId,
        profileAOptionId: optA,
        profileBOptionId: optB,
        profileAOtherFourCommandsFresh: areOtherCommandsFresh(storeA, commandId),
        profileBOtherFourCommandsFresh: areOtherCommandsFresh(storeB, commandId),
        serializeRestorePreservesBothDistinct,
        earlyChapterReplayPreservesEnding,
        archiveReadPreservesEnding,
        replayAlternateLiftPreservesOriginalChoice,
        passed: isoPassed,
      })
    );
  }

  const carryoverRegressionCheck = verifyCarryoverDefectRegressions();
  if (!carryoverRegressionCheck.passed) {
    errors.push('Last Lift carryover defect regression checks failed');
  }
  const postFractureArchiveDates = verifyPostFractureArchiveDates();
  if (!postFractureArchiveDates.passed) {
    errors.push('Post-Fracture civilian archive dates check failed');
  }

  return Object.freeze({
    lastLiftContractsOk,
    manifests: Object.freeze(manifests),
    carryoverRegressionCheck,
    postFractureArchiveDates,
    multiProfileIsolation: Object.freeze(multiProfileIsolation),
    passed: errors.length === 0 && manifests.length === 10,
    errors: Object.freeze(errors),
  });
}

// ============================================================================
// Master Deterministic Verification Runner (#411)
// ============================================================================

export interface SharedBattlesAndFinalApproachesReport411 {
  readonly issueNumber: 411;
  readonly sharedBattles: SixSharedBattlesReport;
  readonly fiveFinalApproaches: FiveFinalApproachesReport;
  readonly tenManifestsAndIsolation: TenManifestsAndIsolationReport;
  readonly summaryHash: string;
  readonly overallPassed: boolean;
  readonly errors: readonly string[];
}

export function verifySharedBattlesAndFinalApproaches411(): SharedBattlesAndFinalApproachesReport411 {
  const sharedBattles = reconcileAllSixSharedBattles();
  const fiveFinalApproaches = verifyFiveFinalApproachesInRadioOrder();
  const tenManifestsAndIsolation = verifyTenManifestsAndMultiProfileIsolation();
  const errors = [...sharedBattles.errors, ...fiveFinalApproaches.errors, ...tenManifestsAndIsolation.errors];
  const summaryHash = computeCanonicalHash({
    sharedBattles,
    fiveFinalApproaches,
    tenManifestsAndIsolation,
  });

  return Object.freeze({
    issueNumber: 411,
    sharedBattles,
    fiveFinalApproaches,
    tenManifestsAndIsolation,
    summaryHash,
    overallPassed:
      errors.length === 0 && sharedBattles.passed && fiveFinalApproaches.passed && tenManifestsAndIsolation.passed,
    errors: Object.freeze(errors),
  });
}
