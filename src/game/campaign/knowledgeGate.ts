/**
 * Pure, zero-mutation campaign knowledge-gating model for MALFUTURE · The Last District (#332).
 *
 * Enforces the five "Who saw what" rules from `docs/campaign/operations/field-guide.md` and
 * "What a witness can know" from `docs/campaign/notes.md`:
 *
 * 1. Four distinct observation tiers:
 *    - `current_sight`: live allied vision (stealth & shutter rules still apply).
 *    - `remembered_scene`: previously seen static structures & bridges frozen at last-seen memory;
 *      unseen ownership flips, moving units, hidden sounds, and unseen bridge changes NEVER update it.
 *    - `known_address_or_rumor`: surveyed briefing points, public destination names, and phone/caller
 *      reports tagged with `reportedAtTick` / `stale` / `source`; out-of-sight reality changes NEVER
 *      overwrite a caller's stale rumor or leak whether it is still true.
 *    - `public_dispatch`: district-wide emergency broadcasts that NEVER leak hidden squad telemetry.
 *
 * 2. Scan vs. Witness separation:
 *    - Radar / sensor scan yields `shape_contact` (coarse silhouette / exposed patrol only) and NEVER
 *      reads papers, identifies named passengers, or inspects parcels.
 *    - Named discoveries (`witnessed_discovery`) require a specified friendly witness with live sight
 *      (obeying stealth and proximity/type requirements).
 *
 * 3. Read-only purity across all 6 consumer surfaces:
 *    HUD, audio, captions (with verbatim + sound description silent-playthrough parity), entity
 *    inspectors, observer views, and WebMCP readouts NEVER mutate simulation or ledger state and
 *    produce bit-identical outputs when only unobserved hidden state differs.
 *
 * 100% deterministic & browser-safe: zero DOM, storage, fs, net, engine, i18n, or RNG calls.
 */

import { DEFAULT_KNOWLEDGE_BOUNDARY, type CampaignKnowledgeBoundary, type SurveyGridCoord } from './types.js';
import {
  isEnemySleeperHiddenToViewer,
  isEnemyUnitConcealedToViewer,
  type VisibilityBuildingLike,
  type VisibilitySimLike,
  type VisibilityUnitLike,
} from '../visibilityHelpers.js';

const DEFAULT_TILE_SIZE = 2;
const FOG_VISIBLE_LEVEL = 2;
const LOCAL_RUMOR_VERIFY_RADIUS = 12;

export type CampaignObservationTier =
  | 'current_sight'
  | 'remembered_scene'
  | 'known_address_or_rumor'
  | 'public_dispatch';

export const CAMPAIGN_OBSERVATION_TIERS = [
  'current_sight',
  'remembered_scene',
  'known_address_or_rumor',
  'public_dispatch',
] as const satisfies readonly CampaignObservationTier[];

export type CampaignDiscoveryMode = 'hidden' | 'shape_contact' | 'witnessed_discovery';
export type CampaignViewerMode = 'player' | 'observer_pov' | 'observer_all';
export type CampaignRumorVerification = 'unverified' | 'confirmed' | 'contradicted';

export interface CampaignKnowledgeViewer {
  readonly viewerTeam: number;
  readonly ignoreFog: boolean;
  readonly mode: CampaignViewerMode;
  readonly isAllyTeam?: (teamA: number, teamB: number) => boolean;
}

export interface CampaignKnowledgeViewerInput {
  readonly viewerTeam?: number;
  readonly ignoreFog?: boolean;
  readonly mode?: CampaignViewerMode;
  readonly isAllyTeam?: (teamA: number, teamB: number) => boolean;
}

export function createCampaignKnowledgeViewer(input: CampaignKnowledgeViewerInput = {}): CampaignKnowledgeViewer {
  const rawTeam = input.viewerTeam ?? 0;
  const teamValid = Number.isInteger(rawTeam) && rawTeam >= 0;
  const omniscient = input.mode === 'observer_all' || Boolean(input.ignoreFog) || !teamValid;
  if (omniscient) {
    return {
      viewerTeam: -1,
      ignoreFog: true,
      mode: 'observer_all',
      ...(input.isAllyTeam ? { isAllyTeam: input.isAllyTeam } : {}),
    };
  }
  return {
    viewerTeam: rawTeam,
    ignoreFog: false,
    mode: input.mode === 'observer_pov' ? 'observer_pov' : 'player',
    ...(input.isAllyTeam ? { isAllyTeam: input.isAllyTeam } : {}),
  };
}

export interface CampaignFogLike {
  readonly size?: number;
  readonly grid?: ArrayLike<number> | null;
  readonly isVisible?: (tx: number, tz: number) => boolean;
  readonly isWorldVisible?: (wx: number, wz: number) => boolean;
  readonly isExplored?: (tx: number, tz: number) => boolean;
  readonly isWorldExplored?: (wx: number, wz: number) => boolean;
}

export interface CampaignUnitLike extends VisibilityUnitLike {
  readonly id: number;
  readonly type: string;
  readonly team: number;
  readonly x: number;
  readonly z: number;
  readonly hp: number;
  readonly maxHp?: number;
  readonly sight?: number;
  readonly state?: string;
}

export interface CampaignBuildingLike extends VisibilityBuildingLike {
  readonly id: number;
  readonly type: string;
  readonly team: number;
  readonly tx?: number;
  readonly tz?: number;
  readonly w?: number;
  readonly h?: number;
  readonly x: number;
  readonly z: number;
  readonly hp: number;
  readonly maxHp?: number;
  readonly constructing?: boolean;
}

export interface CampaignScanZoneLike {
  readonly id?: string;
  readonly team: number;
  readonly x: number;
  readonly z: number;
  readonly radius?: number;
  readonly radiusTiles?: number;
  readonly life?: number;
  readonly startedAtTick?: number;
  readonly expiresAtTick?: number;
  readonly detectsStealth?: boolean;
  readonly canExposePatrol?: boolean;
}

export interface CampaignKnowledgeSimLike extends VisibilitySimLike {
  readonly tick?: number;
  readonly time?: number;
  readonly tileSize?: number;
  readonly map?: {
    readonly size?: number;
    readonly width?: number;
    readonly tileSize?: number;
    readonly worldToTile?: (wx: number, wz: number) => { readonly tx: number; readonly tz: number };
  } | null;
  readonly fog?: CampaignFogLike | null;
  readonly teamFogs?: ArrayLike<CampaignFogLike | null | undefined> | null;
  readonly getTeamFog?: (team: number) => CampaignFogLike | null | undefined;
  readonly teams?: ArrayLike<
    | {
        readonly id?: number;
        readonly name?: string;
        readonly faction?: string;
        readonly allianceTeam?: number;
      }
    | null
    | undefined
  > | null;
  readonly units?: ReadonlyArray<CampaignUnitLike | null | undefined> | null;
  readonly buildings?: ReadonlyArray<CampaignBuildingLike | null | undefined> | null;
  readonly reconZones?: ReadonlyArray<CampaignScanZoneLike | null | undefined> | null;
  readonly campaignKnowledge?: CampaignKnowledgeWorld | null;
}

export interface CampaignWitnessRequirement {
  readonly requiresCurrentSight: true;
  readonly maxDistance?: number;
  readonly requiredUnitTypes?: readonly string[];
  readonly requiredUnitIds?: readonly number[];
}

export interface CampaignConcealableFields {
  readonly stealthed?: boolean;
  readonly cloaked?: boolean;
  readonly concealed?: boolean;
  readonly inStealthPark?: boolean;
  readonly inSteamCloud?: boolean;
  readonly exposedTimer?: number;
  readonly firingRevealTimer?: number;
  readonly behindClosedShutter?: boolean;
}

export interface CampaignClueTruth extends CampaignConcealableFields {
  readonly id: string;
  readonly kind: 'note' | 'passenger' | 'parcel' | 'sign_mark' | 'patrol' | 'contact' | 'archive';
  readonly coord: SurveyGridCoord;
  readonly x: number;
  readonly z: number;
  readonly entityId?: number | string;
  readonly team?: number;
  readonly moving?: boolean;
  readonly shapeLabel: string;
  readonly shapeClass?: 'silhouette' | 'structure' | 'vehicle' | 'patrol' | 'beacon';
  readonly scanCanRevealShape: boolean;
  readonly scanExposesPatrol?: boolean;
  readonly witnessedTitle: string;
  readonly witnessedSummary: string;
  readonly noteText?: string;
  readonly passengerIdentity?: string;
  readonly parcelId?: string;
  readonly parcelSummary?: string;
  readonly witnessRequirement: CampaignWitnessRequirement;
}

export interface CampaignContactTruth extends CampaignConcealableFields {
  readonly id: string;
  readonly entityId?: number;
  readonly callsign: string;
  readonly shapeLabel: string;
  readonly team: number;
  readonly coord: SurveyGridCoord;
  readonly x: number;
  readonly z: number;
  readonly alive: boolean;
  readonly moving: boolean;
  readonly scanCanRevealShape?: boolean;
  readonly scanExposesPatrol?: boolean;
  readonly passengerIdentity?: string;
  readonly noteText?: string;
  readonly parcelSummary?: string;
  readonly witnessRequirement?: CampaignWitnessRequirement;
}

export type CampaignStructureStatus =
  | 'intact'
  | 'damaged'
  | 'destroyed'
  | 'occupied'
  | 'sealed'
  | 'shutter_closed'
  | 'shutter_latch_moving'
  | 'shutter_open';

export interface CampaignStructureCore {
  readonly id: string;
  readonly entityId?: number;
  readonly label: string;
  readonly coord: SurveyGridCoord;
  readonly x: number;
  readonly z: number;
  readonly ownerTeam: number;
  readonly status: CampaignStructureStatus;
  readonly hp?: number;
  readonly maxHp?: number;
  readonly signText?: string;
}

export interface CampaignStructureTruth extends CampaignStructureCore {
  readonly type?: string;
  readonly stealthed?: boolean;
  readonly sleeperState?: string;
}

export type CampaignBridgeState =
  | 'intact'
  | 'damaged'
  | 'collapsed'
  | 'destroyed'
  | 'raised'
  | 'lowered'
  | 'holo'
  | 'blocked'
  | 'open';

export interface CampaignBridgeCore {
  readonly id: string;
  readonly bridgeId?: string | number;
  readonly label: string;
  readonly coord: SurveyGridCoord;
  readonly x: number;
  readonly z: number;
  readonly state: CampaignBridgeState;
  readonly ownerTeam?: number;
}

export interface CampaignBridgeTruth extends CampaignBridgeCore {
  readonly spanPoints?: ReadonlyArray<{ readonly x: number; readonly z: number }>;
  readonly hp?: number;
  readonly maxHp?: number;
}

export interface CampaignRumorOrAddress {
  readonly id: string;
  readonly kind: 'briefing_survey' | 'public_destination' | 'phone_report' | 'caller_rumor' | 'dispatcher_note';
  readonly label: string;
  readonly coord: SurveyGridCoord;
  readonly x?: number;
  readonly z?: number;
  readonly source: string;
  readonly reportedAtTick: number;
  readonly reportedAtSimSec: number;
  readonly claim: string;
  readonly stale?: boolean;
  readonly staleAfterTicks?: number;
  readonly claimedSubjectId?: string;
  readonly verificationStatus?: CampaignRumorVerification;
  readonly verifiedAtTick?: number;
}

export interface CampaignPublicDispatch {
  readonly id: string;
  readonly channel: string;
  readonly scope: 'district';
  readonly issuedAtTick: number;
  readonly issuedAtSimSec: number;
  readonly headline: string;
  readonly verbatimText: string;
  readonly soundDescription?: string;
  readonly districtArea?: string;
}

export type CampaignSensoryChannel =
  | 'local_audio'
  | 'local_light'
  | 'sign_change'
  | 'shutter_latch'
  | 'voice_line'
  | 'public_broadcast'
  | 'phone_call';

export interface CampaignSensoryCue {
  readonly id: string;
  readonly channel: CampaignSensoryChannel;
  readonly emittedAtTick: number;
  readonly emittedAtSimSec: number;
  readonly x?: number;
  readonly z?: number;
  readonly coord?: SurveyGridCoord;
  readonly sourceEntityId?: number | string;
  readonly sourceTeam?: number;
  readonly sourceStealthed?: boolean;
  readonly audioCueId?: string;
  readonly soundDescription: string;
  readonly verbatimText?: string;
  readonly speaker?: string;
  readonly phoneReportId?: string;
  readonly dispatchId?: string;
  readonly districtArea?: string;
}

export interface RememberedCampaignStructure extends CampaignStructureCore {
  readonly observedAtTick: number;
  readonly observedAtSimSec: number;
}

export interface RememberedCampaignBridge extends CampaignBridgeCore {
  readonly observedAtTick: number;
  readonly observedAtSimSec: number;
}

export interface WitnessedCampaignClueRecord {
  readonly id: string;
  readonly kind: CampaignClueTruth['kind'];
  readonly coord: SurveyGridCoord;
  readonly witnessedAtTick: number;
  readonly witnessedAtSimSec: number;
  readonly witnessUnitId: number | null;
  readonly witnessUnitType: string | null;
  readonly witnessedTitle: string;
  readonly witnessedSummary: string;
  readonly noteText?: string;
  readonly passengerIdentity?: string;
  readonly parcelId?: string;
  readonly parcelSummary?: string;
}

export interface CampaignTeamKnowledgeLedger {
  readonly team: number;
  readonly rememberedStructures: Readonly<Record<string, RememberedCampaignStructure>>;
  readonly rememberedBridges: Readonly<Record<string, RememberedCampaignBridge>>;
  readonly witnessedClues: Readonly<Record<string, WitnessedCampaignClueRecord>>;
  readonly knownRumors: readonly CampaignRumorOrAddress[];
  readonly receivedPhoneCallIds?: readonly string[];
  readonly receivedDispatchIds?: readonly string[];
}

export interface CampaignKnowledgeWorld {
  readonly scenarioId: string;
  readonly boundary?: CampaignKnowledgeBoundary;
  readonly clues: readonly CampaignClueTruth[];
  readonly contacts: readonly CampaignContactTruth[];
  readonly structures: readonly CampaignStructureTruth[];
  readonly bridges: readonly CampaignBridgeTruth[];
  readonly publicDispatches: readonly CampaignPublicDispatch[];
  readonly sensoryCues: readonly CampaignSensoryCue[];
  readonly activeScans?: readonly CampaignScanZoneLike[];
  readonly teamLedgers: Readonly<Record<number, CampaignTeamKnowledgeLedger>>;
}

export interface CampaignProjectedClue {
  readonly id: string;
  readonly tier: 'current_sight' | 'remembered_scene';
  readonly discoveryMode: 'shape_contact' | 'witnessed_discovery';
  readonly kind: CampaignClueTruth['kind'];
  readonly coord: SurveyGridCoord;
  readonly x: number | null;
  readonly z: number | null;
  readonly shapeLabel: string;
  readonly shapeClass: NonNullable<CampaignClueTruth['shapeClass']>;
  readonly patrolExposed: boolean;
  readonly witnessUnitId: number | null;
  readonly witnessUnitType: string | null;
  readonly witnessedTitle: string | null;
  readonly witnessedSummary: string | null;
  readonly noteText: string | null;
  readonly passengerIdentity: string | null;
  readonly parcelId: string | null;
  readonly parcelSummary: string | null;
  readonly observedAtTick: number;
}

export interface CampaignProjectedContact {
  readonly id: string;
  readonly tier: 'current_sight';
  readonly discoveryMode: 'shape_contact' | 'witnessed_discovery';
  readonly entityId: number | null;
  readonly coord: SurveyGridCoord;
  readonly x: number;
  readonly z: number;
  readonly displayLabel: string;
  readonly shapeLabel: string;
  readonly ownerTeam: number | null;
  readonly moving: boolean;
  readonly patrolExposed: boolean;
  readonly witnessUnitId: number | null;
  readonly passengerIdentity: string | null;
  readonly noteText: string | null;
  readonly parcelSummary: string | null;
}

export interface CampaignProjectedStructure {
  readonly id: string;
  readonly entityId: number | null;
  readonly tier: 'current_sight' | 'remembered_scene';
  readonly label: string;
  readonly coord: SurveyGridCoord;
  readonly x: number;
  readonly z: number;
  readonly ownerTeam: number;
  readonly status: CampaignStructureStatus;
  readonly hp: number | null;
  readonly maxHp: number | null;
  readonly signText: string | null;
  readonly observedAtTick: number;
}

export interface CampaignProjectedBridge {
  readonly id: string;
  readonly bridgeId: string | number | null;
  readonly tier: 'current_sight' | 'remembered_scene';
  readonly label: string;
  readonly coord: SurveyGridCoord;
  readonly x: number;
  readonly z: number;
  readonly state: CampaignBridgeState;
  readonly ownerTeam: number | null;
  readonly observedAtTick: number;
}

export interface CampaignProjectedRumor {
  readonly id: string;
  readonly tier: 'known_address_or_rumor';
  readonly kind: CampaignRumorOrAddress['kind'];
  readonly label: string;
  readonly coord: SurveyGridCoord;
  readonly x: number | null;
  readonly z: number | null;
  readonly source: string;
  readonly reportedAtTick: number;
  readonly reportedAtSimSec: number;
  readonly claim: string;
  readonly stale: boolean;
  readonly verificationStatus: CampaignRumorVerification;
  readonly verifiedAtTick: number | null;
}

export interface CampaignProjectedDispatch {
  readonly id: string;
  readonly tier: 'public_dispatch';
  readonly channel: string;
  readonly scope: 'district';
  readonly issuedAtTick: number;
  readonly issuedAtSimSec: number;
  readonly headline: string;
  readonly verbatimText: string;
  readonly soundDescription: string | null;
  readonly districtArea: string | null;
}

export interface CampaignHudMarker {
  readonly id: string;
  readonly tier: CampaignObservationTier;
  readonly discoveryMode: CampaignDiscoveryMode | 'remembered' | 'rumor' | 'dispatch';
  readonly label: string;
  readonly coord: SurveyGridCoord | null;
  readonly x: number | null;
  readonly z: number | null;
}

export interface CampaignHudObservation {
  readonly scenarioId: string;
  readonly viewer: {
    readonly mode: CampaignViewerMode;
    readonly viewerTeam: number;
    readonly ignoreFog: boolean;
  };
  readonly tick: number;
  readonly timeSec: number;
  readonly boundary: CampaignKnowledgeBoundary;
  readonly currentSight: {
    readonly contacts: readonly CampaignProjectedContact[];
    readonly clues: readonly CampaignProjectedClue[];
    readonly structures: readonly CampaignProjectedStructure[];
    readonly bridges: readonly CampaignProjectedBridge[];
  };
  readonly rememberedScene: {
    readonly structures: readonly CampaignProjectedStructure[];
    readonly bridges: readonly CampaignProjectedBridge[];
    readonly witnessedClues: readonly CampaignProjectedClue[];
  };
  readonly knownAddressesAndRumors: readonly CampaignProjectedRumor[];
  readonly publicDispatches: readonly CampaignProjectedDispatch[];
  readonly markers: readonly CampaignHudMarker[];
}

export interface CampaignGatedAudioCue {
  readonly id: string;
  readonly tier: CampaignObservationTier;
  readonly channel: CampaignSensoryChannel;
  readonly audioCueId: string;
  readonly soundDescription: string;
  readonly emittedAtTick: number;
  readonly emittedAtSimSec: number;
  readonly x: number | null;
  readonly z: number | null;
  readonly coord: SurveyGridCoord | null;
  readonly source: string | null;
  readonly stale: boolean;
}

export interface CampaignAudioObservation {
  readonly scenarioId: string;
  readonly viewer: CampaignHudObservation['viewer'];
  readonly tick: number;
  readonly cues: readonly CampaignGatedAudioCue[];
}

export interface CampaignGatedCaption {
  readonly voiceCueId?: string;
  readonly id: string;
  readonly tier: CampaignObservationTier;
  readonly channel: CampaignSensoryChannel;
  readonly speaker: string | null;
  readonly verbatimText: string | null;
  readonly soundDescription: string;
  readonly emittedAtTick: number;
  readonly emittedAtSimSec: number;
  readonly coord: SurveyGridCoord | null;
  readonly x: number | null;
  readonly z: number | null;
  readonly source: string | null;
  readonly reportedAtTick: number | null;
  readonly stale: boolean;
}

export interface CampaignCaptionObservation {
  readonly scenarioId: string;
  readonly viewer: CampaignHudObservation['viewer'];
  readonly tick: number;
  readonly captions: readonly CampaignGatedCaption[];
}

export interface CampaignInspectableEntity {
  readonly id: number | string;
  readonly kind?: 'unit' | 'building' | 'bridge' | 'clue' | string;
  readonly type?: string;
  readonly team?: number;
  readonly owner?: number;
  readonly tx?: number;
  readonly tz?: number;
  readonly w?: number;
  readonly h?: number;
  readonly x?: number;
  readonly z?: number;
  readonly hp?: number;
  readonly maxHp?: number;
  readonly state?: string;
  readonly stealthed?: boolean;
  readonly cloaked?: boolean;
  readonly concealed?: boolean;
  readonly inStealthPark?: boolean;
  readonly inSteamCloud?: boolean;
  readonly sleeperState?: string;
  readonly firingRevealTimer?: number;
  readonly exposedTimer?: number;
}

export interface CampaignEntityInspectorView {
  readonly visible: boolean;
  readonly tier: CampaignObservationTier | 'hidden';
  readonly discoveryMode: CampaignDiscoveryMode | 'remembered' | 'live_unit' | 'live_structure';
  readonly entityId: number | string;
  readonly entityKind: 'unit' | 'building' | 'bridge' | 'clue';
  readonly displayName: string | null;
  readonly ownerTeam: number | null;
  readonly status: string | null;
  readonly hp: number | null;
  readonly maxHp: number | null;
  readonly signText: string | null;
  readonly observedAtTick: number | null;
  readonly clues: readonly CampaignProjectedClue[];
  readonly passengerIdentity: string | null;
  readonly noteText: string | null;
  readonly parcelSummary: string | null;
}

export interface CampaignWebMcpObservation extends CampaignHudObservation {
  readonly audioCues: readonly CampaignGatedAudioCue[];
  readonly captions: readonly CampaignGatedCaption[];
}

function getTileSize(sim: CampaignKnowledgeSimLike | null | undefined): number {
  const ts = sim?.map?.tileSize ?? sim?.tileSize;
  return typeof ts === 'number' && Number.isFinite(ts) && ts > 0 ? ts : DEFAULT_TILE_SIZE;
}

function resolveTileCoords(
  sim: CampaignKnowledgeSimLike | null | undefined,
  wx: number,
  wz: number
): { tx: number; tz: number } {
  if (typeof sim?.map?.worldToTile === 'function') {
    const t = sim.map.worldToTile(wx, wz);
    return { tx: Math.floor(t.tx), tz: Math.floor(t.tz) };
  }
  const tileSize = getTileSize(sim);
  return { tx: Math.floor(wx / tileSize), tz: Math.floor(wz / tileSize) };
}

function isAlly(
  sim: CampaignKnowledgeSimLike | null | undefined,
  viewer: CampaignKnowledgeViewer,
  team: number | null | undefined
): boolean {
  if (team == null || !Number.isInteger(team) || team < 0) return false;
  if (viewer.viewerTeam < 0) return true;
  if (team === viewer.viewerTeam) return true;
  if (typeof viewer.isAllyTeam === 'function') return Boolean(viewer.isAllyTeam(viewer.viewerTeam, team));
  if (typeof sim?.isAllyTeam === 'function') return Boolean(sim.isAllyTeam(viewer.viewerTeam, team));
  const a = sim?.teams?.[viewer.viewerTeam]?.allianceTeam;
  const b = sim?.teams?.[team]?.allianceTeam;
  return a != null && b != null && a === b;
}

function isPointVisibleInFog(
  fog: CampaignFogLike | null | undefined,
  sim: CampaignKnowledgeSimLike | null | undefined,
  wx: number,
  wz: number
): boolean {
  if (!fog || !Number.isFinite(wx) || !Number.isFinite(wz)) return false;
  if (typeof fog.isWorldVisible === 'function') return Boolean(fog.isWorldVisible(wx, wz));
  const { tx, tz } = resolveTileCoords(sim, wx, wz);
  if (typeof fog.isVisible === 'function') return Boolean(fog.isVisible(tx, tz));
  if (fog.grid && fog.grid.length > 0) {
    const size =
      typeof fog.size === 'number' && fog.size > 0
        ? fog.size
        : sim?.map?.size || sim?.map?.width || Math.round(Math.sqrt(fog.grid.length));
    if (size <= 0 || tx < 0 || tz < 0 || tx >= size || tz >= size) return false;
    return (fog.grid[tz * size + tx] ?? 0) >= FOG_VISIBLE_LEVEL;
  }
  return false;
}

function collectAlliedFogs(
  sim: CampaignKnowledgeSimLike | null | undefined,
  viewer: CampaignKnowledgeViewer
): CampaignFogLike[] {
  if (!sim || viewer.viewerTeam < 0) return [];
  const out: CampaignFogLike[] = [];
  const pushUnique = (f: CampaignFogLike | null | undefined): void => {
    if (f && !out.includes(f)) out.push(f);
  };
  const lt = sim.localTeam ?? sim.playerTeam ?? 0;
  if (viewer.viewerTeam === lt && sim.fog) {
    pushUnique(sim.fog);
  }
  if (typeof sim.getTeamFog === 'function') {
    pushUnique(sim.getTeamFog(viewer.viewerTeam));
  }
  if (sim.teamFogs) {
    pushUnique(sim.teamFogs[viewer.viewerTeam]);
    for (let t = 0; t < sim.teamFogs.length; t++) {
      if (t !== viewer.viewerTeam && isAlly(sim, viewer, t)) {
        pushUnique(sim.teamFogs[t]);
      }
    }
  }
  if (out.length === 0 && sim.fog && viewer.viewerTeam === lt) {
    pushUnique(sim.fog);
  }
  return out;
}

/** Pure, zero-mutation allied sight check for a world point. */
export function isCampaignPointInCurrentSight(
  sim: CampaignKnowledgeSimLike | null | undefined,
  wx: number,
  wz: number,
  viewer: CampaignKnowledgeViewer
): boolean {
  if (viewer.ignoreFog) return true;
  if (!Number.isFinite(wx) || !Number.isFinite(wz)) return false;
  const fogs = collectAlliedFogs(sim, viewer);
  for (let i = 0; i < fogs.length; i++) {
    if (isPointVisibleInFog(fogs[i], sim, wx, wz)) return true;
  }
  return false;
}

function isBridgeInCurrentSight(
  sim: CampaignKnowledgeSimLike | null | undefined,
  bridge: CampaignBridgeTruth,
  viewer: CampaignKnowledgeViewer
): boolean {
  if (viewer.ignoreFog) return true;
  if (isCampaignPointInCurrentSight(sim, bridge.x, bridge.z, viewer)) return true;
  if (bridge.spanPoints) {
    for (let i = 0; i < bridge.spanPoints.length; i++) {
      const pt = bridge.spanPoints[i];
      if (isCampaignPointInCurrentSight(sim, pt.x, pt.z, viewer)) return true;
    }
  }
  return false;
}

function isBuildingFootprintInCurrentSight(
  sim: CampaignKnowledgeSimLike | null | undefined,
  entity: CampaignInspectableEntity,
  viewer: CampaignKnowledgeViewer
): boolean {
  if (viewer.ignoreFog) return true;
  const tileSize = getTileSize(sim);
  if (typeof entity.tx === 'number' && typeof entity.tz === 'number') {
    const w = Math.max(1, Math.floor(entity.w ?? 1));
    const h = Math.max(1, Math.floor(entity.h ?? 1));
    for (let dz = 0; dz < h; dz++) {
      for (let dx = 0; dx < w; dx++) {
        const wx = (entity.tx + dx + 0.5) * tileSize;
        const wz = (entity.tz + dz + 0.5) * tileSize;
        if (isCampaignPointInCurrentSight(sim, wx, wz, viewer)) return true;
      }
    }
    return false;
  }
  return typeof entity.x === 'number' && typeof entity.z === 'number'
    ? isCampaignPointInCurrentSight(sim, entity.x, entity.z, viewer)
    : false;
}

function findLiveUnitById(
  sim: CampaignKnowledgeSimLike | null | undefined,
  entityId: number | string | undefined
): CampaignUnitLike | null {
  if (entityId == null || !sim?.units) return null;
  for (let i = 0; i < sim.units.length; i++) {
    const u = sim.units[i];
    if (u && u.id === entityId) return u;
  }
  return null;
}

function findLiveBuildingById(
  sim: CampaignKnowledgeSimLike | null | undefined,
  entityId: number | string | undefined
): CampaignBuildingLike | null {
  if (entityId == null || !sim?.buildings) return null;
  for (let i = 0; i < sim.buildings.length; i++) {
    const b = sim.buildings[i];
    if (b && b.id === entityId) return b;
  }
  return null;
}

interface StealthTargetLike extends VisibilityUnitLike {
  /** Campaign contacts may have a scripted cloak independent of a unit's stealth. */
  readonly cloaked?: boolean;
  readonly entityId?: number | string;
  readonly behindClosedShutter?: boolean;
  readonly sleeperState?: string;
  readonly type?: string;
}

function isTargetConcealed(
  target: StealthTargetLike,
  sim: CampaignKnowledgeSimLike | null | undefined,
  viewer: CampaignKnowledgeViewer
): boolean {
  if (viewer.ignoreFog) return false;
  if (target.behindClosedShutter) return true;
  const liveUnit = findLiveUnitById(sim, target.entityId);
  if (liveUnit) {
    if (isEnemyUnitConcealedToViewer(liveUnit, sim, viewer.viewerTeam, false)) return true;
  }
  const liveBldg = findLiveBuildingById(sim, target.entityId);
  if (liveBldg) {
    if (isEnemySleeperHiddenToViewer(liveBldg, sim, viewer.viewerTeam, false)) return true;
  }
  if (target.type === 'sleeper') {
    if (isEnemySleeperHiddenToViewer(target as VisibilityBuildingLike, sim, viewer.viewerTeam, false)) return true;
  }
  if (target.team != null && isAlly(sim, viewer, target.team)) return false;
  if ((target.firingRevealTimer ?? 0) > 0 || (target.exposedTimer ?? 0) > 0) return false;
  if (target.cloaked || target.stealthed || target.concealed) return true;
  return isEnemyUnitConcealedToViewer(target, sim, viewer.viewerTeam, false);
}

function findQualifyingFriendlyWitness(
  sim: CampaignKnowledgeSimLike | null | undefined,
  x: number,
  z: number,
  req: CampaignWitnessRequirement,
  viewer: CampaignKnowledgeViewer
): CampaignUnitLike | null {
  if (!sim?.units) return null;
  const tileSize = getTileSize(sim);
  for (let i = 0; i < sim.units.length; i++) {
    const u = sim.units[i];
    if (!u || u.hp <= 0) continue;
    if (!viewer.ignoreFog && !isAlly(sim, viewer, u.team)) continue;
    if (req.requiredUnitIds && req.requiredUnitIds.length > 0 && !req.requiredUnitIds.includes(u.id)) continue;
    if (req.requiredUnitTypes && req.requiredUnitTypes.length > 0 && !req.requiredUnitTypes.includes(u.type)) continue;
    const maxDist = req.maxDistance ?? (u.sight ?? 8) * tileSize;
    const dist = Math.hypot(u.x - x, u.z - z);
    if (dist <= maxDist) return u;
  }
  return null;
}

function findAlliedScanCovering(
  sim: CampaignKnowledgeSimLike | null | undefined,
  world: CampaignKnowledgeWorld,
  x: number,
  z: number,
  viewer: CampaignKnowledgeViewer,
  targetConcealed: boolean
): CampaignScanZoneLike | null {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return null;
  const tick = sim?.tick ?? 0;
  const tileSize = getTileSize(sim);
  const sources: Array<ReadonlyArray<CampaignScanZoneLike | null | undefined> | null | undefined> = [
    sim?.reconZones,
    world.activeScans,
  ];
  for (let s = 0; s < sources.length; s++) {
    const list = sources[s];
    if (!list) continue;
    for (let i = 0; i < list.length; i++) {
      const scan = list[i];
      if (!scan) continue;
      if (!viewer.ignoreFog && !isAlly(sim, viewer, scan.team)) continue;
      if (typeof scan.life === 'number' && scan.life <= 0) continue;
      if (typeof scan.expiresAtTick === 'number' && tick > scan.expiresAtTick) continue;
      if (typeof scan.startedAtTick === 'number' && tick < scan.startedAtTick) continue;
      if (targetConcealed && !scan.detectsStealth) continue;
      const radius =
        typeof scan.radius === 'number' && Number.isFinite(scan.radius)
          ? scan.radius
          : typeof scan.radiusTiles === 'number' && Number.isFinite(scan.radiusTiles)
            ? scan.radiusTiles * tileSize
            : 0;
      if (radius <= 0) continue;
      if (Math.hypot(scan.x - x, scan.z - z) <= radius) return scan;
    }
  }
  return null;
}

function getTeamLedger(
  world: CampaignKnowledgeWorld,
  viewer: CampaignKnowledgeViewer
): CampaignTeamKnowledgeLedger | null {
  if (viewer.viewerTeam < 0) return null;
  return world.teamLedgers[viewer.viewerTeam] ?? null;
}

function viewerMeta(viewer: CampaignKnowledgeViewer): CampaignHudObservation['viewer'] {
  return {
    mode: viewer.mode,
    viewerTeam: viewer.viewerTeam,
    ignoreFog: viewer.ignoreFog,
  };
}

function buildClueShapeProjection(
  clue: CampaignClueTruth,
  tick: number,
  patrolExposed: boolean
): CampaignProjectedClue {
  return {
    id: clue.id,
    tier: 'current_sight',
    discoveryMode: 'shape_contact',
    kind: clue.kind,
    coord: clue.coord,
    x: clue.x,
    z: clue.z,
    shapeLabel: clue.shapeLabel,
    shapeClass: clue.shapeClass ?? 'silhouette',
    patrolExposed,
    witnessUnitId: null,
    witnessUnitType: null,
    witnessedTitle: null,
    witnessedSummary: null,
    noteText: null,
    passengerIdentity: null,
    parcelId: null,
    parcelSummary: null,
    observedAtTick: tick,
  };
}

function buildClueWitnessedProjection(
  clue: CampaignClueTruth,
  tier: 'current_sight' | 'remembered_scene',
  witnessUnitId: number | null,
  witnessUnitType: string | null,
  observedAtTick: number,
  exposeLivePos: boolean
): CampaignProjectedClue {
  return {
    id: clue.id,
    tier,
    discoveryMode: 'witnessed_discovery',
    kind: clue.kind,
    coord: clue.coord,
    x: exposeLivePos ? clue.x : null,
    z: exposeLivePos ? clue.z : null,
    shapeLabel: clue.shapeLabel,
    shapeClass: clue.shapeClass ?? 'silhouette',
    patrolExposed: false,
    witnessUnitId,
    witnessUnitType,
    witnessedTitle: clue.witnessedTitle,
    witnessedSummary: clue.witnessedSummary,
    noteText: clue.noteText ?? null,
    passengerIdentity: clue.passengerIdentity ?? null,
    parcelId: clue.parcelId ?? null,
    parcelSummary: clue.parcelSummary ?? null,
    observedAtTick,
  };
}

function buildRememberedClueProjection(
  remembered: WitnessedCampaignClueRecord,
  clue: CampaignClueTruth,
  tier: 'current_sight' | 'remembered_scene',
  exposeLivePos: boolean
): CampaignProjectedClue {
  return {
    id: remembered.id,
    tier,
    discoveryMode: 'witnessed_discovery',
    kind: remembered.kind,
    coord: remembered.coord,
    x: exposeLivePos ? clue.x : null,
    z: exposeLivePos ? clue.z : null,
    shapeLabel: clue.shapeLabel,
    shapeClass: clue.shapeClass ?? 'silhouette',
    patrolExposed: false,
    witnessUnitId: remembered.witnessUnitId,
    witnessUnitType: remembered.witnessUnitType,
    witnessedTitle: remembered.witnessedTitle,
    witnessedSummary: remembered.witnessedSummary,
    noteText: remembered.noteText ?? null,
    passengerIdentity: remembered.passengerIdentity ?? null,
    parcelId: remembered.parcelId ?? null,
    parcelSummary: remembered.parcelSummary ?? null,
    observedAtTick: remembered.witnessedAtTick,
  };
}

/**
 * Resolves a single campaign clue under strict scan-vs-witness and stealth rules.
 * - Radar/sensor scans yield ONLY `shape_contact` (never note text, passenger identity, or parcel contents).
 * - Specified friendly witnesses with live sight unlock `witnessed_discovery`.
 * - Previously witnessed clues remain in the team's remembered notebook without tracking moving coords out of sight.
 */
export function resolveCampaignClueObservation(
  sim: CampaignKnowledgeSimLike | null | undefined,
  world: CampaignKnowledgeWorld,
  clue: CampaignClueTruth,
  viewer: CampaignKnowledgeViewer
): CampaignProjectedClue | null {
  const tick = sim?.tick ?? 0;
  if (viewer.ignoreFog) {
    return buildClueWitnessedProjection(clue, 'current_sight', null, null, tick, true);
  }

  const concealed = isTargetConcealed(clue, sim, viewer);
  const inSight = isCampaignPointInCurrentSight(sim, clue.x, clue.z, viewer);
  const remembered = getTeamLedger(world, viewer)?.witnessedClues[clue.id];

  if (inSight && !concealed) {
    const witness = findQualifyingFriendlyWitness(sim, clue.x, clue.z, clue.witnessRequirement, viewer);
    if (witness) {
      return buildClueWitnessedProjection(clue, 'current_sight', witness.id, witness.type, tick, true);
    }
    if (remembered) {
      return buildRememberedClueProjection(remembered, clue, 'current_sight', true);
    }
    return buildClueShapeProjection(clue, tick, Boolean(clue.scanExposesPatrol));
  }

  // Out of live sight (or concealed): previously witnessed clues stay in the team's remembered record
  // WITHOUT leaking live coordinates of moving targets.
  if (remembered) {
    return buildRememberedClueProjection(remembered, clue, 'remembered_scene', !clue.moving);
  }

  // Allied radar / sensor scan: yields shape_contact ONLY, never reads papers or identifies passengers.
  if (clue.scanCanRevealShape) {
    const scan = findAlliedScanCovering(sim, world, clue.x, clue.z, viewer, concealed);
    if (scan) {
      return buildClueShapeProjection(clue, tick, Boolean(clue.scanExposesPatrol && scan.canExposePatrol !== false));
    }
  }

  return null;
}

function buildContactWitnessedProjection(
  contact: CampaignContactTruth,
  witnessUnitId: number | null
): CampaignProjectedContact {
  return {
    id: contact.id,
    tier: 'current_sight',
    discoveryMode: 'witnessed_discovery',
    entityId: contact.entityId ?? null,
    coord: contact.coord,
    x: contact.x,
    z: contact.z,
    displayLabel: contact.callsign,
    shapeLabel: contact.shapeLabel,
    ownerTeam: contact.team,
    moving: contact.moving,
    patrolExposed: false,
    witnessUnitId,
    passengerIdentity: contact.passengerIdentity ?? null,
    noteText: contact.noteText ?? null,
    parcelSummary: contact.parcelSummary ?? null,
  };
}

function buildContactShapeProjection(
  contact: CampaignContactTruth,
  exposeLiveOwner: boolean,
  patrolExposed: boolean
): CampaignProjectedContact {
  return {
    id: contact.id,
    tier: 'current_sight',
    discoveryMode: 'shape_contact',
    entityId: exposeLiveOwner ? (contact.entityId ?? null) : null,
    coord: contact.coord,
    x: contact.x,
    z: contact.z,
    displayLabel: contact.shapeLabel,
    shapeLabel: contact.shapeLabel,
    ownerTeam: exposeLiveOwner ? contact.team : null,
    moving: contact.moving,
    patrolExposed,
    witnessUnitId: null,
    passengerIdentity: null,
    noteText: null,
    parcelSummary: null,
  };
}

/**
 * Resolves a scripted/moving campaign contact under strict sight, stealth, and scan-vs-witness rules.
 * Moving contacts NEVER populate `remembered_scene` when out of sight.
 */
export function resolveCampaignContactObservation(
  sim: CampaignKnowledgeSimLike | null | undefined,
  world: CampaignKnowledgeWorld,
  contact: CampaignContactTruth,
  viewer: CampaignKnowledgeViewer
): CampaignProjectedContact | null {
  if (!contact.alive) return null;

  if (viewer.ignoreFog) {
    return buildContactWitnessedProjection(contact, null);
  }

  const concealed = isTargetConcealed(contact, sim, viewer);
  const inSight = isCampaignPointInCurrentSight(sim, contact.x, contact.z, viewer);

  if (inSight && !concealed) {
    const req: CampaignWitnessRequirement = contact.witnessRequirement ?? { requiresCurrentSight: true };
    const witness = findQualifyingFriendlyWitness(sim, contact.x, contact.z, req, viewer);
    if (witness) return buildContactWitnessedProjection(contact, witness.id);
    return buildContactShapeProjection(contact, true, Boolean(contact.scanExposesPatrol));
  }

  if (contact.scanCanRevealShape) {
    const scan = findAlliedScanCovering(sim, world, contact.x, contact.z, viewer, concealed);
    if (scan) {
      return buildContactShapeProjection(
        contact,
        false,
        Boolean(contact.scanExposesPatrol && scan.canExposePatrol !== false)
      );
    }
  }

  return null;
}

function projectStructure(
  sim: CampaignKnowledgeSimLike | null | undefined,
  structure: CampaignStructureTruth,
  ledger: CampaignTeamKnowledgeLedger | null,
  viewer: CampaignKnowledgeViewer
): CampaignProjectedStructure | null {
  const tick = sim?.tick ?? 0;
  const concealed = isTargetConcealed(structure, sim, viewer);
  const visible =
    viewer.ignoreFog || (!concealed && isCampaignPointInCurrentSight(sim, structure.x, structure.z, viewer));

  if (visible) {
    return {
      id: structure.id,
      entityId: structure.entityId ?? null,
      tier: 'current_sight',
      label: structure.label,
      coord: structure.coord,
      x: structure.x,
      z: structure.z,
      ownerTeam: structure.ownerTeam,
      status: structure.status,
      hp: structure.hp ?? null,
      maxHp: structure.maxHp ?? null,
      signText: structure.signText ?? null,
      observedAtTick: tick,
    };
  }

  const mem = ledger?.rememberedStructures[structure.id];
  if (!mem) return null;
  return {
    id: mem.id,
    entityId: mem.entityId ?? null,
    tier: 'remembered_scene',
    label: mem.label,
    coord: mem.coord,
    x: mem.x,
    z: mem.z,
    ownerTeam: mem.ownerTeam,
    status: mem.status,
    hp: mem.hp ?? null,
    maxHp: mem.maxHp ?? null,
    signText: mem.signText ?? null,
    observedAtTick: mem.observedAtTick,
  };
}

function projectBridge(
  sim: CampaignKnowledgeSimLike | null | undefined,
  bridge: CampaignBridgeTruth,
  ledger: CampaignTeamKnowledgeLedger | null,
  viewer: CampaignKnowledgeViewer
): CampaignProjectedBridge | null {
  const tick = sim?.tick ?? 0;
  if (isBridgeInCurrentSight(sim, bridge, viewer)) {
    return {
      id: bridge.id,
      bridgeId: bridge.bridgeId ?? null,
      tier: 'current_sight',
      label: bridge.label,
      coord: bridge.coord,
      x: bridge.x,
      z: bridge.z,
      state: bridge.state,
      ownerTeam: bridge.ownerTeam ?? null,
      observedAtTick: tick,
    };
  }

  const mem = ledger?.rememberedBridges[bridge.id];
  if (!mem) return null;
  return {
    id: mem.id,
    bridgeId: mem.bridgeId ?? null,
    tier: 'remembered_scene',
    label: mem.label,
    coord: mem.coord,
    x: mem.x,
    z: mem.z,
    state: mem.state,
    ownerTeam: mem.ownerTeam ?? null,
    observedAtTick: mem.observedAtTick,
  };
}

function verifyRumorAtVisibleLocation(
  sim: CampaignKnowledgeSimLike | null | undefined,
  world: CampaignKnowledgeWorld,
  rumor: CampaignRumorOrAddress,
  viewer: CampaignKnowledgeViewer
): CampaignRumorVerification {
  if (!rumor.claimedSubjectId || rumor.x == null || rumor.z == null) {
    return rumor.verificationStatus ?? 'unverified';
  }
  const contact = world.contacts.find((c) => c.id === rumor.claimedSubjectId);
  if (contact) {
    const visibleHere =
      contact.alive &&
      !isTargetConcealed(contact, sim, viewer) &&
      Math.hypot(contact.x - rumor.x, contact.z - rumor.z) <= LOCAL_RUMOR_VERIFY_RADIUS &&
      isCampaignPointInCurrentSight(sim, contact.x, contact.z, viewer);
    return visibleHere ? 'confirmed' : 'contradicted';
  }
  const structure = world.structures.find((s) => s.id === rumor.claimedSubjectId);
  if (structure) {
    const visibleHere =
      !isTargetConcealed(structure, sim, viewer) &&
      Math.hypot(structure.x - rumor.x, structure.z - rumor.z) <= LOCAL_RUMOR_VERIFY_RADIUS &&
      isCampaignPointInCurrentSight(sim, structure.x, structure.z, viewer);
    return visibleHere ? 'confirmed' : 'contradicted';
  }
  return rumor.verificationStatus ?? 'unverified';
}

function projectRumor(
  sim: CampaignKnowledgeSimLike | null | undefined,
  world: CampaignKnowledgeWorld,
  rumor: CampaignRumorOrAddress,
  viewer: CampaignKnowledgeViewer
): CampaignProjectedRumor {
  const tick = sim?.tick ?? 0;
  const locVisible =
    !viewer.ignoreFog &&
    rumor.x != null &&
    rumor.z != null &&
    isCampaignPointInCurrentSight(sim, rumor.x, rumor.z, viewer);

  // CRITICAL FoW INVARIANT: Never inspect live unseen truth to compute `stale` or `verificationStatus`.
  // When the rumored location is out of sight, only age (`staleAfterTicks`), explicit `rumor.stale`,
  // or prior viewer verification may mark a rumor stale.
  let verificationStatus: CampaignRumorVerification = rumor.verificationStatus ?? 'unverified';
  let verifiedAtTick: number | null = rumor.verifiedAtTick ?? null;
  if (locVisible && rumor.claimedSubjectId) {
    verificationStatus = verifyRumorAtVisibleLocation(sim, world, rumor, viewer);
    verifiedAtTick = tick;
  }

  const agedOut =
    typeof rumor.staleAfterTicks === 'number' &&
    Number.isFinite(rumor.staleAfterTicks) &&
    tick - rumor.reportedAtTick >= rumor.staleAfterTicks;
  const stale =
    verificationStatus === 'contradicted' || (verificationStatus !== 'confirmed' && (Boolean(rumor.stale) || agedOut));

  return {
    id: rumor.id,
    tier: 'known_address_or_rumor',
    kind: rumor.kind,
    label: rumor.label,
    coord: rumor.coord,
    x: rumor.x ?? null,
    z: rumor.z ?? null,
    source: rumor.source,
    reportedAtTick: rumor.reportedAtTick,
    reportedAtSimSec: rumor.reportedAtSimSec,
    claim: rumor.claim,
    stale,
    verificationStatus,
    verifiedAtTick,
  };
}

function collectRumorsForViewer(
  sim: CampaignKnowledgeSimLike | null | undefined,
  world: CampaignKnowledgeWorld,
  viewer: CampaignKnowledgeViewer
): CampaignProjectedRumor[] {
  const ledger = getTeamLedger(world, viewer);
  if (ledger) {
    return ledger.knownRumors.map((r) => projectRumor(sim, world, r, viewer));
  }
  if (!viewer.ignoreFog) return [];
  // Omniscient observer sees team 0's (or first team's) known addresses/rumors as read-only reference.
  const firstLedger = world.teamLedgers[0] ?? Object.values(world.teamLedgers)[0] ?? null;
  return firstLedger ? firstLedger.knownRumors.map((r) => projectRumor(sim, world, r, viewer)) : [];
}

/**
 * Projects public dispatches strictly through an allowlist of district-wide fields.
 * Any non-district or hidden-squad properties are never exposed.
 */
function projectPublicDispatches(
  sim: CampaignKnowledgeSimLike | null | undefined,
  world: CampaignKnowledgeWorld,
  viewer: CampaignKnowledgeViewer
): CampaignProjectedDispatch[] {
  const tick = sim?.tick ?? 0;
  const ledger = getTeamLedger(world, viewer);
  const allowedIds = ledger?.receivedDispatchIds ? new Set(ledger.receivedDispatchIds) : null;
  const out: CampaignProjectedDispatch[] = [];
  for (let i = 0; i < world.publicDispatches.length; i++) {
    const d = world.publicDispatches[i];
    if (!d || d.scope !== 'district') continue;
    if (!viewer.ignoreFog && d.issuedAtTick > tick) continue;
    if (!viewer.ignoreFog && allowedIds && !allowedIds.has(d.id)) continue;
    out.push({
      id: d.id,
      tier: 'public_dispatch',
      channel: d.channel,
      scope: 'district',
      issuedAtTick: d.issuedAtTick,
      issuedAtSimSec: d.issuedAtSimSec,
      headline: d.headline,
      verbatimText: d.verbatimText,
      soundDescription: d.soundDescription ?? null,
      districtArea: d.districtArea ?? null,
    });
  }
  return out;
}

interface ResolvedSensoryGate {
  readonly permitted: boolean;
  readonly tier: CampaignObservationTier;
  readonly exposeCoords: boolean;
  readonly source: string | null;
  readonly reportedAtTick: number | null;
  readonly stale: boolean;
}

function evaluateSensoryCueGate(
  cue: CampaignSensoryCue,
  sim: CampaignKnowledgeSimLike | null | undefined,
  world: CampaignKnowledgeWorld,
  viewer: CampaignKnowledgeViewer
): ResolvedSensoryGate {
  const denied: ResolvedSensoryGate = {
    permitted: false,
    tier: 'current_sight',
    exposeCoords: false,
    source: null,
    reportedAtTick: null,
    stale: false,
  };
  const tick = sim?.tick ?? 0;
  if (!viewer.ignoreFog && cue.emittedAtTick > tick) return denied;

  if (cue.channel === 'public_broadcast') {
    const ledger = getTeamLedger(world, viewer);
    if (!viewer.ignoreFog && cue.dispatchId && ledger?.receivedDispatchIds) {
      if (!ledger.receivedDispatchIds.includes(cue.dispatchId)) return denied;
    }
    return {
      permitted: true,
      tier: 'public_dispatch',
      exposeCoords: false,
      source: cue.speaker ?? 'Public Broadcast',
      reportedAtTick: cue.emittedAtTick,
      stale: false,
    };
  }

  if (cue.channel === 'phone_call') {
    const ledger = getTeamLedger(world, viewer);
    if (!viewer.ignoreFog) {
      const receivedIds = ledger?.receivedPhoneCallIds ?? [];
      const hasRumor = Boolean(cue.phoneReportId && ledger?.knownRumors.some((r) => r.id === cue.phoneReportId));
      const pickedUp = receivedIds.includes(cue.id) || hasRumor;
      if (!pickedUp) return denied;
    }
    const matchingRumor = cue.phoneReportId
      ? (ledger?.knownRumors.find((r) => r.id === cue.phoneReportId) ?? null)
      : null;
    const projectedRumor = matchingRumor ? projectRumor(sim, world, matchingRumor, viewer) : null;
    return {
      permitted: true,
      tier: 'known_address_or_rumor',
      exposeCoords: false,
      source: projectedRumor?.source ?? cue.speaker ?? 'Phone Caller',
      reportedAtTick: projectedRumor?.reportedAtTick ?? cue.emittedAtTick,
      stale: projectedRumor?.stale ?? false,
    };
  }

  // Local audio, lights, sign changes, shutter latches, and voice lines obey the EXACT sight & stealth rules.
  if (viewer.ignoreFog) {
    return {
      permitted: true,
      tier: 'current_sight',
      exposeCoords: true,
      source: cue.speaker ?? null,
      reportedAtTick: cue.emittedAtTick,
      stale: false,
    };
  }

  if (typeof cue.x !== 'number' || typeof cue.z !== 'number' || !Number.isFinite(cue.x) || !Number.isFinite(cue.z)) {
    return denied;
  }
  if (!isCampaignPointInCurrentSight(sim, cue.x, cue.z, viewer)) return denied;

  const linkedContact =
    cue.sourceEntityId != null
      ? (world.contacts.find((c) => c.id === cue.sourceEntityId || c.entityId === cue.sourceEntityId) ?? null)
      : null;
  const linkedClue =
    cue.sourceEntityId != null
      ? (world.clues.find((c) => c.id === cue.sourceEntityId || c.entityId === cue.sourceEntityId) ?? null)
      : null;
  const linkedStructure =
    cue.sourceEntityId != null
      ? (world.structures.find((s) => s.id === cue.sourceEntityId || s.entityId === cue.sourceEntityId) ?? null)
      : null;

  const concealed =
    isTargetConcealed(
      {
        entityId: cue.sourceEntityId,
        team: cue.sourceTeam,
        stealthed: cue.sourceStealthed,
      },
      sim,
      viewer
    ) ||
    Boolean(linkedContact && isTargetConcealed(linkedContact, sim, viewer)) ||
    Boolean(linkedClue && isTargetConcealed(linkedClue, sim, viewer)) ||
    Boolean(linkedStructure && isTargetConcealed(linkedStructure, sim, viewer));
  if (concealed) return denied;

  return {
    permitted: true,
    tier: 'current_sight',
    exposeCoords: true,
    source: cue.speaker ?? null,
    reportedAtTick: cue.emittedAtTick,
    stale: false,
  };
}

/** Pure predicate checking whether a campaign sensory cue may reach the given viewer. */
export function isCampaignSensoryCueVisible(
  cue: CampaignSensoryCue,
  sim: CampaignKnowledgeSimLike | null | undefined,
  world: CampaignKnowledgeWorld,
  viewer: CampaignKnowledgeViewer
): boolean {
  return evaluateSensoryCueGate(cue, sim, world, viewer).permitted;
}

/** Pure, zero-mutation HUD projection separating all four observation tiers cleanly. */
export function projectCampaignHudObservation(
  sim: CampaignKnowledgeSimLike | null | undefined,
  world: CampaignKnowledgeWorld,
  viewer: CampaignKnowledgeViewer
): CampaignHudObservation {
  const tick = sim?.tick ?? 0;
  const timeSec = sim?.time ?? 0;
  const ledger = getTeamLedger(world, viewer);

  const currentContacts: CampaignProjectedContact[] = [];
  for (let i = 0; i < world.contacts.length; i++) {
    const projected = resolveCampaignContactObservation(sim, world, world.contacts[i], viewer);
    if (projected) currentContacts.push(projected);
  }

  const currentClues: CampaignProjectedClue[] = [];
  const rememberedClues: CampaignProjectedClue[] = [];
  for (let i = 0; i < world.clues.length; i++) {
    const projected = resolveCampaignClueObservation(sim, world, world.clues[i], viewer);
    if (!projected) continue;
    if (projected.tier === 'current_sight') currentClues.push(projected);
    else rememberedClues.push(projected);
  }

  const currentStructures: CampaignProjectedStructure[] = [];
  const rememberedStructures: CampaignProjectedStructure[] = [];
  for (let i = 0; i < world.structures.length; i++) {
    const projected = projectStructure(sim, world.structures[i], ledger, viewer);
    if (!projected) continue;
    if (projected.tier === 'current_sight') currentStructures.push(projected);
    else rememberedStructures.push(projected);
  }

  const currentBridges: CampaignProjectedBridge[] = [];
  const rememberedBridges: CampaignProjectedBridge[] = [];
  for (let i = 0; i < world.bridges.length; i++) {
    const projected = projectBridge(sim, world.bridges[i], ledger, viewer);
    if (!projected) continue;
    if (projected.tier === 'current_sight') currentBridges.push(projected);
    else rememberedBridges.push(projected);
  }

  const knownAddressesAndRumors = collectRumorsForViewer(sim, world, viewer);
  const publicDispatches = projectPublicDispatches(sim, world, viewer);

  const markers: CampaignHudMarker[] = [];
  for (const c of currentContacts) {
    markers.push({
      id: `contact:${c.id}`,
      tier: 'current_sight',
      discoveryMode: c.discoveryMode,
      label: c.displayLabel,
      coord: c.coord,
      x: c.x,
      z: c.z,
    });
  }
  for (const clue of currentClues) {
    markers.push({
      id: `clue:${clue.id}`,
      tier: 'current_sight',
      discoveryMode: clue.discoveryMode,
      label: clue.witnessedTitle ?? clue.shapeLabel,
      coord: clue.coord,
      x: clue.x,
      z: clue.z,
    });
  }
  for (const s of [...currentStructures, ...rememberedStructures]) {
    markers.push({
      id: `structure:${s.id}`,
      tier: s.tier,
      discoveryMode: s.tier === 'current_sight' ? 'witnessed_discovery' : 'remembered',
      label: s.label,
      coord: s.coord,
      x: s.x,
      z: s.z,
    });
  }
  for (const b of [...currentBridges, ...rememberedBridges]) {
    markers.push({
      id: `bridge:${b.id}`,
      tier: b.tier,
      discoveryMode: b.tier === 'current_sight' ? 'witnessed_discovery' : 'remembered',
      label: b.label,
      coord: b.coord,
      x: b.x,
      z: b.z,
    });
  }
  for (const r of knownAddressesAndRumors) {
    markers.push({
      id: `rumor:${r.id}`,
      tier: 'known_address_or_rumor',
      discoveryMode: 'rumor',
      label: r.label,
      coord: r.coord,
      x: r.x,
      z: r.z,
    });
  }
  for (const d of publicDispatches) {
    markers.push({
      id: `dispatch:${d.id}`,
      tier: 'public_dispatch',
      discoveryMode: 'dispatch',
      label: d.headline,
      coord: null,
      x: null,
      z: null,
    });
  }

  return {
    scenarioId: world.scenarioId,
    viewer: viewerMeta(viewer),
    tick,
    timeSec,
    boundary: world.boundary ?? DEFAULT_KNOWLEDGE_BOUNDARY,
    currentSight: {
      contacts: currentContacts,
      clues: currentClues,
      structures: currentStructures,
      bridges: currentBridges,
    },
    rememberedScene: {
      structures: rememberedStructures,
      bridges: rememberedBridges,
      witnessedClues: rememberedClues,
    },
    knownAddressesAndRumors,
    publicDispatches,
    markers,
  };
}

/** Pure, zero-mutation audio gating obeying exact sight, stealth, phone, and district-broadcast rules. */
export function projectCampaignAudioObservation(
  sim: CampaignKnowledgeSimLike | null | undefined,
  world: CampaignKnowledgeWorld,
  viewer: CampaignKnowledgeViewer
): CampaignAudioObservation {
  const cues: CampaignGatedAudioCue[] = [];
  for (let i = 0; i < world.sensoryCues.length; i++) {
    const cue = world.sensoryCues[i];
    if (!cue || !cue.audioCueId) continue;
    const gate = evaluateSensoryCueGate(cue, sim, world, viewer);
    if (!gate.permitted) continue;
    cues.push({
      id: cue.id,
      tier: gate.tier,
      channel: cue.channel,
      audioCueId: cue.audioCueId,
      soundDescription: cue.soundDescription,
      emittedAtTick: cue.emittedAtTick,
      emittedAtSimSec: cue.emittedAtSimSec,
      x: gate.exposeCoords ? (cue.x ?? null) : null,
      z: gate.exposeCoords ? (cue.z ?? null) : null,
      coord: gate.exposeCoords ? (cue.coord ?? null) : null,
      source: gate.source,
      stale: gate.stale,
    });
  }
  return {
    scenarioId: world.scenarioId,
    viewer: viewerMeta(viewer),
    tick: sim?.tick ?? 0,
    cues,
  };
}

/**
 * Pure, zero-mutation caption projection enforcing the exact same sight/stealth rules as audio,
 * while preserving verbatim text and plain-text sound descriptions for silent playthrough parity (Rule 5).
 */
export function projectCampaignCaptionObservation(
  sim: CampaignKnowledgeSimLike | null | undefined,
  world: CampaignKnowledgeWorld,
  viewer: CampaignKnowledgeViewer
): CampaignCaptionObservation {
  const captions: CampaignGatedCaption[] = [];
  for (let i = 0; i < world.sensoryCues.length; i++) {
    const cue = world.sensoryCues[i];
    if (!cue) continue;
    const gate = evaluateSensoryCueGate(cue, sim, world, viewer);
    if (!gate.permitted) continue;
    captions.push({
      ...(cue.audioCueId?.startsWith('voice:') ? { voiceCueId: cue.audioCueId } : {}),
      id: cue.id,
      tier: gate.tier,
      channel: cue.channel,
      speaker: cue.speaker ?? null,
      verbatimText: cue.verbatimText ?? null,
      soundDescription: cue.soundDescription,
      emittedAtTick: cue.emittedAtTick,
      emittedAtSimSec: cue.emittedAtSimSec,
      coord: gate.exposeCoords ? (cue.coord ?? null) : null,
      x: gate.exposeCoords ? (cue.x ?? null) : null,
      z: gate.exposeCoords ? (cue.z ?? null) : null,
      source: gate.source,
      reportedAtTick: gate.reportedAtTick,
      stale: gate.stale,
    });
  }
  return {
    scenarioId: world.scenarioId,
    viewer: viewerMeta(viewer),
    tick: sim?.tick ?? 0,
    captions,
  };
}

function hiddenInspectorView(
  entityId: number | string,
  entityKind: CampaignEntityInspectorView['entityKind']
): CampaignEntityInspectorView {
  return {
    visible: false,
    tier: 'hidden',
    discoveryMode: 'hidden',
    entityId,
    entityKind,
    displayName: null,
    ownerTeam: null,
    status: null,
    hp: null,
    maxHp: null,
    signText: null,
    observedAtTick: null,
    clues: [],
    passengerIdentity: null,
    noteText: null,
    parcelSummary: null,
  };
}

function inferEntityKind(
  entity: CampaignInspectableEntity,
  world: CampaignKnowledgeWorld | null | undefined
): CampaignEntityInspectorView['entityKind'] {
  if (entity.kind === 'bridge') return 'bridge';
  if (entity.kind === 'clue') return 'clue';
  if (entity.kind === 'building') return 'building';
  if (entity.kind === 'unit') return 'unit';
  if (world?.bridges.some((b) => b.id === entity.id || b.bridgeId === entity.id)) return 'bridge';
  if (world?.clues.some((c) => c.id === entity.id)) return 'clue';
  if (world?.structures.some((s) => s.id === entity.id || s.entityId === entity.id)) return 'building';
  return typeof entity.tx === 'number' && typeof entity.tz === 'number' ? 'building' : 'unit';
}

function projectedCluesForEntity(
  sim: CampaignKnowledgeSimLike | null | undefined,
  world: CampaignKnowledgeWorld | null | undefined,
  entityIds: readonly (number | string | undefined)[],
  viewer: CampaignKnowledgeViewer
): CampaignProjectedClue[] {
  if (!world) return [];
  const out: CampaignProjectedClue[] = [];
  for (let i = 0; i < world.clues.length; i++) {
    const clue = world.clues[i];
    if (!entityIds.some((eid) => eid !== undefined && (clue.entityId === eid || clue.id === eid))) continue;
    const projected = resolveCampaignClueObservation(sim, world, clue, viewer);
    if (projected) out.push(projected);
  }
  return out;
}

/**
 * Pure, zero-mutation entity inspector view gated by the viewer's campaign knowledge boundary.
 * - Hidden / stealthed / unseen moving units return the canonical redacted hidden stub.
 * - Unseen static structures & bridges return ONLY their frozen `remembered_scene` snapshot.
 * - Scan-only contacts return `shape_contact` without live stats, notes, passengers, or parcels.
 * - Live visible entities expose clues/passengers ONLY when a specified friendly witness qualifies.
 */
export function getCampaignEntityInspectorView(
  sim: CampaignKnowledgeSimLike | null | undefined,
  entity: CampaignInspectableEntity | null | undefined,
  world: CampaignKnowledgeWorld | null | undefined,
  viewer: CampaignKnowledgeViewer
): CampaignEntityInspectorView {
  if (!entity) return hiddenInspectorView('', 'unit');
  const tick = sim?.tick ?? 0;
  const entityKind = inferEntityKind(entity, world);
  const ledger = world ? getTeamLedger(world, viewer) : null;

  if (entityKind === 'clue' && world) {
    const clue = world.clues.find((c) => c.id === entity.id);
    if (!clue) return hiddenInspectorView(entity.id, 'clue');
    const projected = resolveCampaignClueObservation(sim, world, clue, viewer);
    if (!projected) return hiddenInspectorView(entity.id, 'clue');
    return {
      visible: true,
      tier: projected.tier,
      discoveryMode: projected.discoveryMode,
      entityId: clue.id,
      entityKind: 'clue',
      displayName: projected.witnessedTitle ?? projected.shapeLabel,
      ownerTeam: null,
      status: projected.discoveryMode === 'witnessed_discovery' ? 'witnessed' : 'shape_contact',
      hp: null,
      maxHp: null,
      signText: null,
      observedAtTick: projected.observedAtTick,
      clues: [projected],
      passengerIdentity: projected.passengerIdentity,
      noteText: projected.noteText,
      parcelSummary: projected.parcelSummary,
    };
  }

  if (entityKind === 'bridge' && world) {
    const bridge = world.bridges.find((b) => b.id === entity.id || b.bridgeId === entity.id);
    if (!bridge) return hiddenInspectorView(entity.id, 'bridge');
    const projected = projectBridge(sim, bridge, ledger, viewer);
    if (!projected) return hiddenInspectorView(entity.id, 'bridge');
    return {
      visible: true,
      tier: projected.tier,
      discoveryMode: projected.tier === 'current_sight' ? 'live_structure' : 'remembered',
      entityId: bridge.id,
      entityKind: 'bridge',
      displayName: projected.label,
      ownerTeam: projected.ownerTeam,
      status: projected.state,
      hp: projected.tier === 'current_sight' ? (bridge.hp ?? null) : null,
      maxHp: projected.tier === 'current_sight' ? (bridge.maxHp ?? null) : null,
      signText: null,
      observedAtTick: projected.observedAtTick,
      clues: projectedCluesForEntity(sim, world, [bridge.id, bridge.bridgeId], viewer),
      passengerIdentity: null,
      noteText: null,
      parcelSummary: null,
    };
  }

  if (entityKind === 'building') {
    const structure = world?.structures.find((s) => s.id === entity.id || s.entityId === entity.id) ?? null;
    if (structure && world) {
      const projected = projectStructure(sim, structure, ledger, viewer);
      if (!projected) return hiddenInspectorView(entity.id, 'building');
      const clues = projectedCluesForEntity(sim, world, [structure.id, structure.entityId], viewer);
      const witnessedNote = clues.find((c) => c.noteText)?.noteText ?? null;
      const witnessedParcel = clues.find((c) => c.parcelSummary)?.parcelSummary ?? null;
      return {
        visible: true,
        tier: projected.tier,
        discoveryMode: projected.tier === 'current_sight' ? 'live_structure' : 'remembered',
        entityId: entity.id,
        entityKind: 'building',
        displayName: projected.label,
        ownerTeam: projected.ownerTeam,
        status: projected.status,
        hp: projected.hp,
        maxHp: projected.maxHp,
        signText: projected.signText,
        observedAtTick: projected.observedAtTick,
        clues,
        passengerIdentity: null,
        noteText: witnessedNote,
        parcelSummary: witnessedParcel,
      };
    }

    const liveOwner = entity.team ?? entity.owner ?? -1;
    if (
      !viewer.ignoreFog &&
      isEnemySleeperHiddenToViewer(entity as VisibilityBuildingLike, sim, viewer.viewerTeam, false)
    ) {
      return hiddenInspectorView(entity.id, 'building');
    }
    const visible =
      viewer.ignoreFog || isAlly(sim, viewer, liveOwner) || isBuildingFootprintInCurrentSight(sim, entity, viewer);
    if (!visible) return hiddenInspectorView(entity.id, 'building');
    const clues = projectedCluesForEntity(sim, world, [entity.id], viewer);
    return {
      visible: true,
      tier: 'current_sight',
      discoveryMode: 'live_structure',
      entityId: entity.id,
      entityKind: 'building',
      displayName: entity.type ?? String(entity.id),
      ownerTeam: liveOwner,
      status: entity.state ?? 'intact',
      hp: entity.hp ?? null,
      maxHp: entity.maxHp ?? null,
      signText: null,
      observedAtTick: tick,
      clues,
      passengerIdentity: null,
      noteText: clues.find((c) => c.noteText)?.noteText ?? null,
      parcelSummary: clues.find((c) => c.parcelSummary)?.parcelSummary ?? null,
    };
  }

  // Unit or linked campaign contact
  const contact = world?.contacts.find((c) => c.id === entity.id || c.entityId === entity.id) ?? null;
  if (contact && world) {
    const projected = resolveCampaignContactObservation(sim, world, contact, viewer);
    if (!projected) return hiddenInspectorView(entity.id, 'unit');
    const isScanOnly = projected.discoveryMode === 'shape_contact' && projected.ownerTeam === null;
    const clues = projectedCluesForEntity(sim, world, [contact.id, contact.entityId], viewer);
    return {
      visible: true,
      tier: 'current_sight',
      discoveryMode: projected.discoveryMode,
      entityId: entity.id,
      entityKind: 'unit',
      displayName: projected.displayLabel,
      ownerTeam: projected.ownerTeam,
      status: isScanOnly
        ? projected.patrolExposed
          ? 'patrol_contact'
          : 'unidentified_shape'
        : (entity.state ?? 'active'),
      hp: isScanOnly ? null : (entity.hp ?? null),
      maxHp: isScanOnly ? null : (entity.maxHp ?? null),
      signText: null,
      observedAtTick: tick,
      clues,
      passengerIdentity:
        projected.passengerIdentity ?? clues.find((c) => c.passengerIdentity)?.passengerIdentity ?? null,
      noteText: projected.noteText ?? clues.find((c) => c.noteText)?.noteText ?? null,
      parcelSummary: projected.parcelSummary ?? clues.find((c) => c.parcelSummary)?.parcelSummary ?? null,
    };
  }

  const unitTeam = entity.team ?? entity.owner ?? -1;
  if (!viewer.ignoreFog) {
    if (isEnemyUnitConcealedToViewer(entity as VisibilityUnitLike, sim, viewer.viewerTeam, false)) {
      return hiddenInspectorView(entity.id, 'unit');
    }
    const friendly = isAlly(sim, viewer, unitTeam);
    const inSight =
      typeof entity.x === 'number' &&
      typeof entity.z === 'number' &&
      isCampaignPointInCurrentSight(sim, entity.x, entity.z, viewer);
    if (!friendly && !inSight) return hiddenInspectorView(entity.id, 'unit');
  }

  const clues = projectedCluesForEntity(sim, world, [entity.id], viewer);
  return {
    visible: true,
    tier: 'current_sight',
    discoveryMode: 'live_unit',
    entityId: entity.id,
    entityKind: 'unit',
    displayName: entity.type ?? String(entity.id),
    ownerTeam: unitTeam,
    status: entity.state ?? 'active',
    hp: entity.hp ?? null,
    maxHp: entity.maxHp ?? null,
    signText: null,
    observedAtTick: tick,
    clues,
    passengerIdentity: clues.find((c) => c.passengerIdentity)?.passengerIdentity ?? null,
    noteText: clues.find((c) => c.noteText)?.noteText ?? null,
    parcelSummary: clues.find((c) => c.parcelSummary)?.parcelSummary ?? null,
  };
}

/** Pure, zero-mutation WebMCP campaign observation combining HUD tiers, audio cues, and captions. */
export function projectCampaignWebMcpObservation(
  sim: CampaignKnowledgeSimLike | null | undefined,
  world: CampaignKnowledgeWorld,
  viewer: CampaignKnowledgeViewer
): CampaignWebMcpObservation {
  const hud = projectCampaignHudObservation(sim, world, viewer);
  const audio = projectCampaignAudioObservation(sim, world, viewer);
  const captions = projectCampaignCaptionObservation(sim, world, viewer);
  return {
    ...hud,
    audioCues: audio.cues,
    captions: captions.captions,
  };
}

/**
 * Pure functional ledger update for simulation ticks: returns a brand-new immutable
 * `CampaignTeamKnowledgeLedger` without mutating `prevLedger`, `sim`, or `world`.
 * - Static structures & bridges update ONLY while in live `current_sight`.
 * - Clues record into `witnessedClues` ONLY when a specified friendly witness has `current_sight`.
 * - Rumors update verification ONLY when their location enters `current_sight`.
 * - Moving contacts NEVER enter remembered memory.
 */
export function advanceCampaignKnowledgeLedger(
  prevLedger: CampaignTeamKnowledgeLedger,
  sim: CampaignKnowledgeSimLike | null | undefined,
  world: CampaignKnowledgeWorld,
  viewer: CampaignKnowledgeViewer
): CampaignTeamKnowledgeLedger {
  const tick = sim?.tick ?? 0;
  const timeSec = sim?.time ?? 0;
  const rememberedStructures: Record<string, RememberedCampaignStructure> = { ...prevLedger.rememberedStructures };
  const rememberedBridges: Record<string, RememberedCampaignBridge> = { ...prevLedger.rememberedBridges };
  const witnessedClues: Record<string, WitnessedCampaignClueRecord> = { ...prevLedger.witnessedClues };

  for (let i = 0; i < world.structures.length; i++) {
    const s = world.structures[i];
    if (!isTargetConcealed(s, sim, viewer) && isCampaignPointInCurrentSight(sim, s.x, s.z, viewer)) {
      rememberedStructures[s.id] = {
        id: s.id,
        ...(s.entityId !== undefined ? { entityId: s.entityId } : {}),
        label: s.label,
        coord: s.coord,
        x: s.x,
        z: s.z,
        ownerTeam: s.ownerTeam,
        status: s.status,
        ...(s.hp !== undefined ? { hp: s.hp } : {}),
        ...(s.maxHp !== undefined ? { maxHp: s.maxHp } : {}),
        ...(s.signText !== undefined ? { signText: s.signText } : {}),
        observedAtTick: tick,
        observedAtSimSec: timeSec,
      };
    }
  }

  for (let i = 0; i < world.bridges.length; i++) {
    const b = world.bridges[i];
    if (isBridgeInCurrentSight(sim, b, viewer)) {
      rememberedBridges[b.id] = {
        id: b.id,
        ...(b.bridgeId !== undefined ? { bridgeId: b.bridgeId } : {}),
        label: b.label,
        coord: b.coord,
        x: b.x,
        z: b.z,
        state: b.state,
        ...(b.ownerTeam !== undefined ? { ownerTeam: b.ownerTeam } : {}),
        observedAtTick: tick,
        observedAtSimSec: timeSec,
      };
    }
  }

  for (let i = 0; i < world.clues.length; i++) {
    const c = world.clues[i];
    if (witnessedClues[c.id]) continue;
    if (isTargetConcealed(c, sim, viewer)) continue;
    if (!isCampaignPointInCurrentSight(sim, c.x, c.z, viewer)) continue;
    const witness = findQualifyingFriendlyWitness(sim, c.x, c.z, c.witnessRequirement, viewer);
    if (!witness) continue;
    witnessedClues[c.id] = {
      id: c.id,
      kind: c.kind,
      coord: c.coord,
      witnessedAtTick: tick,
      witnessedAtSimSec: timeSec,
      witnessUnitId: witness.id,
      witnessUnitType: witness.type,
      witnessedTitle: c.witnessedTitle,
      witnessedSummary: c.witnessedSummary,
      ...(c.noteText !== undefined ? { noteText: c.noteText } : {}),
      ...(c.passengerIdentity !== undefined ? { passengerIdentity: c.passengerIdentity } : {}),
      ...(c.parcelId !== undefined ? { parcelId: c.parcelId } : {}),
      ...(c.parcelSummary !== undefined ? { parcelSummary: c.parcelSummary } : {}),
    };
  }

  const knownRumors = prevLedger.knownRumors.map((r) => {
    if (r.x == null || r.z == null || !r.claimedSubjectId) return r;
    if (!isCampaignPointInCurrentSight(sim, r.x, r.z, viewer)) return r;
    const verificationStatus = verifyRumorAtVisibleLocation(sim, world, r, viewer);
    return {
      ...r,
      verificationStatus,
      verifiedAtTick: tick,
      stale: verificationStatus === 'contradicted',
    };
  });

  return {
    team: prevLedger.team,
    rememberedStructures,
    rememberedBridges,
    witnessedClues,
    knownRumors,
    ...(prevLedger.receivedPhoneCallIds ? { receivedPhoneCallIds: [...prevLedger.receivedPhoneCallIds] } : {}),
    ...(prevLedger.receivedDispatchIds ? { receivedDispatchIds: [...prevLedger.receivedDispatchIds] } : {}),
  };
}
