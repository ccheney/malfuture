/**
 * Campaign Briefing, Concise Live HUD, Briefing Book, Captioned Sound Strip,
 * Defeat Retry Choices, and Spoiler-Safe Debrief UI (#337).
 *
 * - Pre-play Briefing Panel shows objective order, explicit stakes, named
 *   irreversible losses (people, buildings, deadlines), and known surveyed
 *   addresses while pausing `CampaignScenarioEngine` until Deploy.
 * - Live Battlefield HUD stays strictly concise: status badges, numeric counts,
 *   active clocks, delivery/witness markers, and side-job strip with one-click
 *   Abandon — zero instructional copy.
 * - Briefing Book Drawer remains toggleable anytime during play and retains
 *   mandatory orders, stakes, addresses, clues, and caption logs even when an
 *   opening film or public broadcast was skipped (#343).
 * - Labels beyond color: every state pairs a geometric glyph, explicit text
 *   label, and distinct border/shape styling; cyan fills always use `#06121a`.
 * - Strict FoW compliance: live markers and sound captions consume ONLY
 *   `projectCampaignHudObservation` and `projectCampaignCaptionObservation` (#332).
 * - Spoiler-safe Debrief: displays ONLY newly earned next-chapter plans (#333).
 *
 * Zero runtime dependencies, direct DOM only, strict `.textContent` escaping.
 */

import type { PlayCampaignRecording } from '../engine/campaign/liveAudioBridge.js';
import { createCampaignFieldLog } from './campaignFieldLog.js';
import { streetNews } from '../game/campaign/runtime/streetNews.js';
import { jobDetails, jobReport, namedPlaces, type JobReport, type NamedPlace } from './campaignSideJobs.js';
import { createBriefingPages } from './campaignBriefing.js';
import { favorBenefits, type FavorBenefit } from './campaignFavors.js';
import { homeChoiceSummary } from './campaignHomeStories.js';
import { getHomeOutingSpec } from '../game/campaign/homes/index.js';
import { FACTION_BRIEF_META } from './frontCommanders.js';
import {
  CampaignBroadcastPlayer,
  type BroadcastBriefingRecord,
  type BroadcastKnownAddress,
} from '../game/campaign/broadcasts/index.js';
import { chapterEnding } from '../game/campaign/narrative/chapterEndings.js';
import { castingProgress, type CastingProgress } from './campaignCasting.js';
import { WATCHES, isDelivery } from '../game/campaign/runtime/fieldRules.js';
import { objectiveCoordVisitedFlag } from '../game/campaign/runtime/liveMissionBuilder.js';
import { getCampaignCommand, getCampaignHomeVisit, getCampaignMission } from '../game/campaign/catalog.js';
import { createCampaignChapterRosterFromPlans, type CampaignHudRosterView } from '../game/campaign/chapterRoster.js';
import {
  projectCampaignCaptionObservation,
  projectCampaignHudObservation,
  type CampaignCaptionObservation,
  type CampaignGatedCaption,
  type CampaignHudObservation,
  type CampaignKnowledgeSimLike,
  type CampaignKnowledgeViewer,
  type CampaignKnowledgeWorld,
  type CampaignObservationTier,
} from '../game/campaign/knowledgeGate.js';
import {
  computePlanGrantDelta,
  isPlanGrantDeltaEmpty,
  type CampaignPlanGrantDelta,
} from '../game/campaign/profiles.js';
import { CampaignScenarioEngine } from '../game/campaign/runtime/scenarioEngine.js';
import type {
  CampaignHoldStatus,
  CampaignObjectiveStatus,
  CampaignRuntimeStateSnapshot,
  CampaignScenarioOutcome,
  CampaignSideJobStatus,
  CampaignSimAdapter,
  CampaignTimerStatus,
} from '../game/campaign/runtime/types.js';
import {
  SURVEY_GRID_COORDS,
  buildChapterPlansForMission,
  makeMissionId,
  type CampaignCommandId,
  type CampaignDifficultyId,
  type CampaignMissionDef,
  type CampaignMissionIndex,
  type CampaignObjectiveKind,
  type CampaignObjectivePriority,
  type SurveyGridCoord,
} from '../game/campaign/types.js';
import { getDirectiveText, getFactionCallsign, getYardTierName, lookupFactionDefEntry } from '../game/factionLore.js';
import { DOCTRINES } from '../game/strategySystem.js';
import { campaignBackdrop } from './campaignGallery.js';
import { formatCeilClockMmSs, formatClockMmSs } from './domUtils.js';
import {
  bindRovingGroup,
  focusFirstInteractive,
  isElementDisabled,
  isElementHidden,
  syncRovingTabindex,
} from './frontKeyboard.js';
import { prefersReducedMotion } from './introSettings.js';

export type CampaignHudSurface = 'briefing' | 'live' | 'defeat' | 'debrief' | 'hidden';
export type CampaignBookTabId = 'orders' | 'discoveries' | 'log';
export type CampaignBadgeTone = 'info' | 'ok' | 'warn' | 'alert' | 'neutral' | 'cyan';
export type CampaignBadgeShape =
  | 'diamond'
  | 'hollow_diamond'
  | 'check'
  | 'cross'
  | 'triangle'
  | 'circle'
  | 'ring'
  | 'flag'
  | 'box'
  | 'clock'
  | 'pause'
  | 'slash';

export interface CampaignStatusBadge {
  readonly glyph: string;
  readonly label: string;
  readonly tone: CampaignBadgeTone;
  readonly shape: CampaignBadgeShape;
}

export type CampaignIrreversibleLossKind = 'person' | 'building' | 'deadline' | 'parcel' | 'condition';

export interface CampaignIrreversibleLossEntry {
  readonly id: string;
  readonly kind: CampaignIrreversibleLossKind;
  readonly name: string;
  readonly detail: string;
  readonly coord?: SurveyGridCoord;
}

export interface CampaignObjectiveView {
  readonly cooling?: CastingProgress;
  readonly cabRoute?: readonly NamedPlace[];
  readonly markedSites?: readonly (NamedPlace & { readonly label?: string })[];
  readonly id: string;
  readonly title: string;
  readonly priority: CampaignObjectivePriority;
  readonly kind: CampaignObjectiveKind;
  readonly status: CampaignObjectiveStatus;
  readonly badge: CampaignStatusBadge;
  readonly countText: string | null;
  readonly coord: SurveyGridCoord | null;
  readonly irreversible: boolean;
  readonly irreversibleBadge: CampaignStatusBadge | null;
}

export interface CampaignTimerView {
  readonly id: string;
  readonly label: string;
  readonly status: CampaignTimerStatus;
  readonly clockText: string;
  readonly remainingSec: number;
  readonly badge: CampaignStatusBadge;
  readonly defeatOnExpire: boolean;
  readonly irreversibleBadge: CampaignStatusBadge | null;
  readonly coord: SurveyGridCoord | null;
}

export interface CampaignHoldView {
  readonly id: string;
  readonly label: string;
  readonly status: CampaignHoldStatus;
  readonly percentText: string;
  readonly presenceText: string;
  readonly badge: CampaignStatusBadge;
  readonly coord: SurveyGridCoord;
}

export interface CampaignDeliveryMarkerView {
  readonly id: string;
  readonly category: 'depot' | 'parcel' | 'sight' | 'scan' | 'memory' | 'survey' | 'dispatch';
  readonly tier: CampaignObservationTier | 'depot';
  readonly badge: CampaignStatusBadge;
  readonly label: string;
  readonly coord: SurveyGridCoord | null;
  readonly stale: boolean;
  readonly detail: string | null;
}

export interface CampaignSideJobView {
  readonly id: string;
  readonly title: string;
  readonly status: CampaignSideJobStatus;
  readonly badge: CampaignStatusBadge;
  readonly countText: string | null;
  readonly coord: SurveyGridCoord;
  readonly returnCoord: SurveyGridCoord | null;
  readonly canAbandon: boolean;
  readonly rewardPaid: boolean;
  readonly report: JobReport;
}

export interface CampaignAddressView {
  readonly id: string;
  readonly label: string;
  readonly district: string | null;
  readonly coord: SurveyGridCoord | null;
  readonly source: string;
  readonly badge: CampaignStatusBadge;
  readonly stale: boolean;
  readonly claim: string | null;
}

export interface CampaignDiscoveryLogEntry {
  readonly id: string;
  readonly kind: 'witnessed' | 'archive' | 'dispatch';
  readonly title: string;
  readonly summary: string;
  readonly coord: SurveyGridCoord | null;
  readonly witnessLabel: string | null;
  readonly badge: CampaignStatusBadge;
}

export interface CampaignCaptionItemView {
  readonly voiceCueId?: string;
  readonly id: string;
  readonly tier: CampaignObservationTier;
  readonly channel: CampaignGatedCaption['channel'];
  readonly badge: CampaignStatusBadge;
  readonly staleBadge: CampaignStatusBadge | null;
  readonly speaker: string | null;
  readonly verbatimText: string | null;
  readonly soundDescription: string;
  readonly coord: SurveyGridCoord | null;
  readonly timeText: string;
}

export interface CampaignCheckpointChoiceView {
  readonly id: string;
  readonly label: string;
  readonly savedAtText: string;
  readonly paidFavorCount: number;
}

export interface CampaignEarnedPlanEntry {
  readonly id: string;
  readonly category: 'yard_tier' | 'building' | 'unit' | 'research' | 'doctrine' | 'directive' | 'power' | 'special';
  readonly badge: CampaignStatusBadge;
  readonly name: string;
}

export interface CampaignBriefingView {
  readonly commandId: CampaignCommandId;
  readonly commandName: string;
  readonly callsign: string;
  readonly missionTitle: string;
  readonly chapterLabel: string;
  readonly locationLabel: string;
  readonly difficulty: CampaignDifficultyId;
  readonly difficultyBadge: CampaignStatusBadge;
  readonly detachmentOnly: boolean;
  readonly order: string;
  readonly stakes: string;
  readonly irreversibleLosses: readonly (CampaignIrreversibleLossEntry & { readonly badge: CampaignStatusBadge })[];
  readonly objectives: readonly CampaignObjectiveView[];
  readonly knownAddresses: readonly CampaignAddressView[];
  readonly broadcastRecords: readonly BroadcastBriefingRecord[];
  readonly checkpointNote: string | null;
}

export interface CampaignLiveHudView {
  readonly missionTitle: string;
  readonly statusBadge: CampaignStatusBadge;
  readonly detachmentOnly: boolean;
  readonly objectives: readonly CampaignObjectiveView[];
  readonly timers: readonly CampaignTimerView[];
  readonly holds: readonly CampaignHoldView[];
  readonly deliveryMarkers: readonly CampaignDeliveryMarkerView[];
  readonly sideJob: CampaignSideJobView | null;
  readonly discoveryCountBadge: CampaignStatusBadge | null;
  readonly bookBadgeCount: number;
}

export interface CampaignDefeatView {
  readonly title: string;
  readonly badge: CampaignStatusBadge;
  readonly missionTitle: string;
  readonly reasonText: string;
  readonly attemptText: string;
  readonly elapsedText: string;
  readonly hasCheckpoint: boolean;
  readonly checkpoint: CampaignCheckpointChoiceView | null;
  readonly recoveryNotes: string | null;
}

const VISIT_RESULTS = {
  secured: 'Favor secured',
  declined: 'Left without a favor',
  unrecorded: 'No favor recorded',
  replay: 'Archive replay',
} as const;

interface CampaignVisitOutcome {
  readonly status: keyof typeof VISIT_RESULTS;
  readonly choice: string | null;
  readonly story: string | null;
  readonly benefits: readonly FavorBenefit[];
}

export interface CampaignDebriefView {
  readonly title: string;
  readonly visitOutcome: CampaignVisitOutcome | null;
  readonly missionTitle: string;
  readonly difficultyBadge: CampaignStatusBadge;
  readonly elapsedText: string;
  readonly attemptText: string;
  readonly objectives: readonly CampaignObjectiveView[];
  readonly discoveries: readonly CampaignDiscoveryLogEntry[];
  readonly sideJobOutcome: CampaignSideJobView | null;
  readonly earnedPlans: readonly CampaignEarnedPlanEntry[];
  readonly earnedPlansNote: string | null;
  readonly proceedLabel: string;
}

export interface CampaignHudKnowledgeContext {
  readonly sim: CampaignKnowledgeSimLike | null | undefined;
  readonly world: CampaignKnowledgeWorld;
  readonly viewer: CampaignKnowledgeViewer;
}

export interface CampaignHudViewModelInput {
  readonly engine: CampaignScenarioEngine;
  readonly mission?: CampaignMissionDef | null;
  readonly hudObservation?: CampaignHudObservation | null;
  readonly captionObservation?: CampaignCaptionObservation | null;
  readonly knowledgeContext?: CampaignHudKnowledgeContext | null;
  readonly broadcastBriefings?: readonly BroadcastBriefingRecord[];
  readonly stakes?: string;
  readonly irreversibleLosses?: readonly CampaignIrreversibleLossEntry[];
  readonly briefingAddresses?: readonly BroadcastKnownAddress[];
  readonly newlyGrantedPlans?: CampaignPlanGrantDelta | null;
  readonly isReplay?: boolean;
  readonly wasAlreadyCompleted?: boolean;
  readonly nextMissionTitle?: string | null;
  readonly rosterView?: CampaignHudRosterView | null;
  readonly surface?: CampaignHudSurface;
  readonly briefingBookOpen?: boolean;
  readonly captionsEnabled?: boolean;
}

export interface CampaignHudViewModel {
  readonly surface: CampaignHudSurface;
  readonly outcome: CampaignScenarioOutcome;
  readonly briefingPaused: boolean;
  readonly briefingBookOpen: boolean;
  readonly captionsEnabled: boolean;
  readonly briefing: CampaignBriefingView;
  readonly live: CampaignLiveHudView;
  readonly discoveries: readonly CampaignDiscoveryLogEntry[];
  readonly captions: readonly CampaignCaptionItemView[];
  readonly defeat: CampaignDefeatView;
  readonly debrief: CampaignDebriefView;
}

const BOOK_TAB_ORDER: readonly CampaignBookTabId[] = Object.freeze(['orders', 'discoveries', 'log']);
const MAX_LIVE_DELIVERY_MARKERS = 6;
const MAX_LIVE_CAPTIONS = 3;

function makeBadge(
  glyph: string,
  label: string,
  tone: CampaignBadgeTone,
  shape: CampaignBadgeShape
): CampaignStatusBadge {
  return Object.freeze({ glyph, label, tone, shape });
}

const BADGE_IRREVERSIBLE_FULL = makeBadge('▲', 'AT RISK', 'alert', 'triangle');
const BADGE_IRREVERSIBLE_LIVE = makeBadge('▲', 'DEADLINE', 'alert', 'triangle');
const BADGE_STALE = makeBadge('▲', 'STALE', 'alert', 'triangle');

const DIFFICULTY_BADGES: Readonly<Record<CampaignDifficultyId, CampaignStatusBadge>> = Object.freeze({
  gentle: makeBadge('◇', 'GENTLE', 'ok', 'hollow_diamond'),
  standard: makeBadge('◆', 'STANDARD', 'info', 'diamond'),
  hard: makeBadge('▲', 'HARD', 'warn', 'triangle'),
});

const IRREVERSIBLE_KIND_BADGES: Readonly<Record<CampaignIrreversibleLossKind, CampaignStatusBadge>> = Object.freeze({
  person: makeBadge('▲', 'PERSON', 'alert', 'triangle'),
  building: makeBadge('▲', 'BUILDING', 'alert', 'triangle'),
  deadline: makeBadge('◷', 'DEADLINE', 'warn', 'clock'),
  parcel: makeBadge('▣', 'CARGO', 'warn', 'box'),
  condition: BADGE_IRREVERSIBLE_FULL,
});

const PLAN_CATEGORY_BADGES: Readonly<Record<CampaignEarnedPlanEntry['category'], CampaignStatusBadge>> = Object.freeze({
  yard_tier: makeBadge('◆', 'YARD TIER', 'cyan', 'diamond'),
  building: makeBadge('▣', 'STRUCTURE', 'info', 'box'),
  unit: makeBadge('◉', 'UNIT', 'ok', 'circle'),
  research: makeBadge('◈', 'TECH', 'info', 'diamond'),
  doctrine: makeBadge('⚑', 'DOCTRINE', 'warn', 'flag'),
  directive: makeBadge('▲', 'DIRECTIVE', 'warn', 'triangle'),
  power: makeBadge('◎', 'POWER', 'cyan', 'ring'),
  special: makeBadge('◇', 'FIELD RULE', 'ok', 'hollow_diamond'),
});

const SPECIAL_RULE_LABELS: Readonly<Record<string, string>> = Object.freeze({
  chitin_mantis_to_purge_morph: 'Field Morph: Mantis → Bile Ravager',
  chitin_crusher_morphs_unlocked: 'Field Morph: Crusher → Spore-Mortar / Maw-Titan',
  rustborn_packable_barracks_garage_yard: 'Mobile Pack: Barracks, Garage & Yard',
});

function objectiveStatusBadge(
  status: CampaignObjectiveStatus,
  priority: CampaignObjectivePriority
): CampaignStatusBadge {
  switch (status) {
    case 'active':
      return priority === 'optional'
        ? makeBadge('◇', 'OPT', 'neutral', 'hollow_diamond')
        : makeBadge('◆', 'ACTIVE', 'info', 'diamond');
    case 'completed':
      return makeBadge('✓', 'DONE', 'ok', 'check');
    case 'failed':
      return makeBadge('✕', 'LOST', 'alert', 'cross');
    case 'superseded':
      return makeBadge('⊘', 'VOID', 'neutral', 'slash');
    case 'pending':
      return makeBadge('○', 'NEXT', 'neutral', 'ring');
  }
}

function timerStatusBadge(status: CampaignTimerStatus, remainingSec: number, hasWarning: boolean): CampaignStatusBadge {
  if (status === 'paused') return makeBadge('⏸', 'HELD', 'neutral', 'pause');
  if (status === 'expired') return makeBadge('✕', 'EXPIRED', 'alert', 'cross');
  if (status === 'completed') return makeBadge('✓', 'MET', 'ok', 'check');
  if (status === 'cancelled') return makeBadge('⊘', 'STOPPED', 'neutral', 'slash');
  if (remainingSec <= 15) return makeBadge('▲', 'CRIT', 'alert', 'triangle');
  if (hasWarning) return makeBadge('▲', 'WARN', 'warn', 'triangle');
  return makeBadge('◷', 'LIVE', 'info', 'clock');
}

function holdStatusBadge(status: CampaignHoldStatus): CampaignStatusBadge {
  switch (status) {
    case 'holding':
      return makeBadge('◆', 'HOLDING', 'info', 'diamond');
    case 'contested':
      return makeBadge('▲', 'CONTESTED', 'alert', 'triangle');
    case 'reverted':
      return makeBadge('⊘', 'REVERTED', 'warn', 'slash');
    case 'completed':
      return makeBadge('✓', 'HELD', 'ok', 'check');
    case 'paused':
      return makeBadge('⏸', 'PAUSED', 'neutral', 'pause');
    default:
      return makeBadge('○', 'IDLE', 'neutral', 'ring');
  }
}

function sideJobStatusBadge(status: CampaignSideJobStatus): CampaignStatusBadge {
  switch (status) {
    case 'active':
      return makeBadge('◆', 'SIDE LIVE', 'cyan', 'diamond');
    case 'completed':
      return makeBadge('✓', 'SIDE DONE', 'ok', 'check');
    case 'abandoned':
      return makeBadge('⊘', 'ABANDONED', 'warn', 'slash');
    default:
      return makeBadge('◇', 'OPTIONAL', 'neutral', 'hollow_diamond');
  }
}

function captionChannelBadge(channel: CampaignGatedCaption['channel']): CampaignStatusBadge {
  switch (channel) {
    case 'public_broadcast':
      return makeBadge('◈', 'BROADCAST', 'info', 'diamond');
    case 'phone_call':
      return makeBadge('⚑', 'PHONE', 'warn', 'flag');
    case 'voice_line':
      return makeBadge('◉', 'COMMS', 'ok', 'circle');
    case 'shutter_latch':
      return makeBadge('▲', 'LATCH', 'warn', 'triangle');
    case 'local_light':
      return makeBadge('◎', 'LIGHT', 'info', 'ring');
    case 'sign_change':
      return makeBadge('▣', 'SIGN', 'neutral', 'box');
    default:
      return makeBadge('♪', 'SOUND', 'neutral', 'circle');
  }
}

function captionItemBadge(c: CampaignGatedCaption): CampaignStatusBadge {
  if (c.channel === 'local_audio' && c.speaker && c.verbatimText) {
    return makeBadge('◈', 'COMMS', 'info', 'diamond');
  }
  return captionChannelBadge(c.channel);
}

function inferIrreversibleKind(text: string): CampaignIrreversibleLossKind {
  const lower = text.toLowerCase();
  if (/\b(lamp|timer|clock|window|deadline|fade|cool|minute|second|expire|tide|brine)\b/.test(lower)) {
    return 'deadline';
  }
  if (/\b(yard|foundry|refinery|facility|spire|cathedral|tower|power|building|bridge|depot)\b/.test(lower)) {
    return 'building';
  }
  if (/\b(core|bell|packet|parcel|bus|buses|cargo|freight|manifest)\b/.test(lower)) {
    return 'parcel';
  }
  if (/\b(unit|units|crew|driver|courier|bike|bikes|vehicle|vehicles|escort|squad|striker|rig|person)\b/.test(lower)) {
    return 'person';
  }
  return 'condition';
}

function formatParcelName(raw: string): string {
  return raw
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase())
    .trim();
}

export function formatCampaignOutcomeReason(
  reason: string | null,
  mission?: CampaignMissionDef | null,
  engine?: CampaignScenarioEngine
): string {
  if (!reason || reason === 'campaign_defeat') {
    if (engine?.definition.initialState?.phaseId === 'phase-live') return 'Operation ended before completion.';
    return mission?.retry.defeatConditions[0] ?? 'Objective failed.';
  }
  if (reason.startsWith('timer_expired:')) {
    const timerId = reason.slice('timer_expired:'.length);
    const timerDef = engine?.definition.timers?.find((t) => t.id === timerId);
    return timerDef ? `Deadline expired: ${timerDef.label}` : 'Operation deadline expired.';
  }
  if (reason.startsWith('objective_failed:')) {
    const objId = reason.slice('objective_failed:'.length);
    const objDef = engine?.definition.objectives.find((o) => o.id === objId);
    return objDef ? `Order failed: ${objDef.title}` : 'Primary order failed.';
  }
  if (reason === 'campaign_victory') {
    return 'All primary orders completed.';
  }
  return reason;
}

function resolvePlanItemName(
  commandId: CampaignCommandId,
  category: CampaignEarnedPlanEntry['category'],
  id: string
): string {
  if (category === 'directive') {
    return getDirectiveText(id, commandId).name;
  }
  if (category === 'doctrine') {
    const doc = (DOCTRINES as Record<string, { readonly name?: string }>)[id];
    return doc?.name ?? formatParcelName(id);
  }
  if (category === 'special') {
    return SPECIAL_RULE_LABELS[id] ?? formatParcelName(id);
  }
  return lookupFactionDefEntry(id, commandId)?.name ?? formatParcelName(id);
}

/**
 * Resolves ONLY the newly earned next-chapter plans for the Debrief Modal.
 * Strictly spoiler-safe (#333): never lists future chapters beyond `mission.index + 1`,
 * never displays locked silhouettes, and never leaks counts of unearned items.
 */
export function resolveNextChapterEarnedPlans(options: {
  readonly commandId: CampaignCommandId;
  readonly mission?: CampaignMissionDef | null;
  readonly newlyGrantedPlans?: CampaignPlanGrantDelta | null;
  readonly isReplay?: boolean;
  readonly wasAlreadyCompleted?: boolean;
}): { readonly items: readonly CampaignEarnedPlanEntry[]; readonly note: string | null } {
  if (options.isReplay || options.wasAlreadyCompleted) {
    return Object.freeze({
      items: Object.freeze([]),
      note: 'Replay complete — field book plans unchanged.',
    });
  }

  let delta: CampaignPlanGrantDelta | null = options.newlyGrantedPlans ?? null;
  let nextIndex: CampaignMissionIndex | null = null;

  if (!delta && options.mission) {
    if (options.mission.index >= 9) {
      return Object.freeze({
        items: Object.freeze([]),
        note: 'The Last Lift is now open at the Command Desk.',
      });
    }
    nextIndex = (options.mission.index + 1) as CampaignMissionIndex;
    const prevPlans = buildChapterPlansForMission(options.commandId, options.mission.index);
    const nextPlans = buildChapterPlansForMission(options.commandId, nextIndex);
    delta = computePlanGrantDelta(prevPlans, nextPlans);
  }

  if (!delta || isPlanGrantDeltaEmpty(delta)) {
    return Object.freeze({
      items: Object.freeze([]),
      note: options.mission?.index === 9 ? 'The Last Lift is now open at the Command Desk.' : null,
    });
  }

  // Validate against next chapter's roster policy when known so faction & prereq closures hold 100%.
  const nextRoster =
    nextIndex !== null
      ? createCampaignChapterRosterFromPlans(
          options.commandId,
          nextIndex,
          buildChapterPlansForMission(options.commandId, nextIndex)
        )
      : null;

  const entries: CampaignEarnedPlanEntry[] = [];
  const pushEntry = (category: CampaignEarnedPlanEntry['category'], id: string, name?: string) => {
    entries.push(
      Object.freeze({
        id: `${category}:${id}`,
        category,
        badge: PLAN_CATEGORY_BADGES[category],
        name: name ?? resolvePlanItemName(options.commandId, category, id),
      })
    );
  };

  if (delta.maxYardTierChanged && delta.nextMaxYardTier > 0) {
    pushEntry(
      'yard_tier',
      `tier-${delta.nextMaxYardTier}`,
      `${getYardTierName(delta.nextMaxYardTier, options.commandId)} (Tier ${delta.nextMaxYardTier})`
    );
  }
  for (const id of delta.buildings) {
    if (nextRoster && !nextRoster.allowedBuildings.has(id)) continue;
    pushEntry('building', id);
  }
  for (const id of delta.units) {
    if (nextRoster && !nextRoster.allowedUnits.has(id)) continue;
    pushEntry('unit', id);
  }
  for (const id of delta.research) {
    if (nextRoster && !nextRoster.allowedResearch.has(id)) continue;
    pushEntry('research', id);
  }
  for (const id of delta.doctrines) {
    if (nextRoster && !nextRoster.allowedDoctrines.has(id)) continue;
    pushEntry('doctrine', id);
  }
  for (const id of delta.directives) {
    if (nextRoster && !nextRoster.allowedDirectives.has(id)) continue;
    pushEntry('directive', id);
  }
  for (const id of delta.powers) {
    if (nextRoster && !nextRoster.allowedPowers.has(id)) continue;
    pushEntry('power', id);
  }
  for (const ruleId of delta.specialRules) {
    pushEntry('special', ruleId);
  }

  return Object.freeze({
    items: Object.freeze(entries),
    note: null,
  });
}

function buildIrreversibleLossList(
  input: CampaignHudViewModelInput,
  mission: CampaignMissionDef | null
): readonly (CampaignIrreversibleLossEntry & { readonly badge: CampaignStatusBadge })[] {
  const out: Array<CampaignIrreversibleLossEntry & { readonly badge: CampaignStatusBadge }> = [];
  const seen = new Set<string>();

  const add = (entry: CampaignIrreversibleLossEntry) => {
    const normKey = `${entry.kind}:${entry.name.trim().toLowerCase()}`;
    if (!entry.name.trim() || seen.has(normKey)) return;
    seen.add(normKey);
    out.push(Object.freeze({ ...entry, badge: IRREVERSIBLE_KIND_BADGES[entry.kind] }));
  };

  for (const explicit of input.irreversibleLosses ?? []) {
    add(explicit);
  }

  for (const timer of input.engine.definition.timers ?? []) {
    if (!timer.defeatOnExpire) continue;
    add({
      id: `timer:${timer.id}`,
      kind: 'deadline',
      name: timer.label,
      detail: formatCampaignOutcomeReason(
        timer.expireDefeatReason ?? `timer_expired:${timer.id}`,
        mission,
        input.engine
      ),
      ...(timer.coord ? { coord: timer.coord } : {}),
    });
  }

  for (const obj of input.engine.definition.objectives) {
    if (!obj.irreversible || obj.priority === 'hidden' || !obj.failDefeatReason) continue;
    add({
      id: `obj:${obj.id}`,
      kind: 'condition',
      name: obj.title,
      detail: formatCampaignOutcomeReason(obj.failDefeatReason, mission, input.engine),
      ...(obj.targetCoords?.[0] ? { coord: obj.targetCoords[0] } : {}),
    });
  }

  // A rehearsal can describe hazards that the playable chapter lets the
  // player recover from. Only the live rules can end that deployment.
  const conditions =
    input.engine.definition.initialState?.phaseId === 'phase-live' && mission
      ? (input.engine.definition.defeatRules?.map((rule) => rule.reason) ?? [])
      : (mission?.retry.defeatConditions ?? []);
  for (const [i, cond] of conditions.entries()) {
    add({
      id: `defeat:${i}`,
      kind: inferIrreversibleKind(cond),
      name: cond,
      detail: '',
    });
  }

  return Object.freeze(out);
}

function buildKnownAddresses(
  input: CampaignHudViewModelInput,
  mission: CampaignMissionDef | null,
  hudObs: CampaignHudObservation | null,
  broadcasts: readonly BroadcastBriefingRecord[]
): readonly CampaignAddressView[] {
  const out: CampaignAddressView[] = [];
  const seen = new Set<string>();

  const add = (entry: CampaignAddressView) => {
    const key = `${entry.coord ?? ''}:${entry.label.trim().toLowerCase()}`;
    if (!entry.label.trim() || seen.has(key)) return;
    seen.add(key);
    out.push(Object.freeze(entry));
  };

  for (let i = 0; i < (input.briefingAddresses?.length ?? 0); i++) {
    const a = input.briefingAddresses![i];
    add({
      id: `brief-addr:${i}`,
      label: a.label,
      district: a.district,
      coord: a.coord ?? null,
      source: a.visibility === 'public_destination' ? 'Public Directory' : 'Briefing Survey',
      badge: makeBadge('⚑', a.visibility === 'public_destination' ? 'PUBLIC' : 'SURVEY', 'info', 'flag'),
      stale: false,
      claim: null,
    });
  }

  for (const b of broadcasts) {
    for (let i = 0; i < b.knownAddresses.length; i++) {
      const a = b.knownAddresses[i];
      add({
        id: `bcast-addr:${b.broadcastId}:${i}`,
        label: a.label,
        district: a.district,
        coord: a.coord ?? null,
        source: b.title,
        badge: makeBadge('⚑', a.visibility === 'public_destination' ? 'PUBLIC' : 'SURVEY', 'info', 'flag'),
        stale: false,
        claim: null,
      });
    }
  }

  // Only expose rumors/addresses projected by the FoW knowledge gate (#332).
  for (const r of hudObs?.knownAddressesAndRumors ?? []) {
    const badge =
      r.verificationStatus === 'confirmed'
        ? makeBadge('✓', 'VERIFIED', 'ok', 'check')
        : r.stale || r.verificationStatus === 'contradicted'
          ? BADGE_STALE
          : r.kind === 'briefing_survey' || r.kind === 'public_destination'
            ? makeBadge('⚑', 'SURVEY', 'info', 'flag')
            : makeBadge('⚑', 'REPORT', 'warn', 'flag');
    add({
      id: `rumor:${r.id}`,
      label: r.label,
      district: null,
      coord: r.coord,
      source: r.source,
      badge,
      stale: r.stale,
      claim: r.claim,
    });
  }

  // Only resolve survey names for coords explicitly cited by visible (non-hidden) opening objectives.
  if (mission) {
    for (const obj of input.engine.definition.objectives) {
      if (obj.priority === 'hidden' || !obj.targetCoords) continue;
      for (const coord of obj.targetCoords) {
        const landmark = mission.map.grid[coord];
        if (!landmark) continue;
        add({
          id: `obj-coord:${coord}`,
          label: landmark,
          district: mission.map.districtTitle,
          coord,
          source: 'Briefing Survey',
          badge: makeBadge('⚑', 'SURVEY', 'info', 'flag'),
          stale: false,
          claim: null,
        });
      }
    }
  }

  return Object.freeze(out);
}

function buildDeliveryMarkers(
  state: CampaignRuntimeStateSnapshot,
  hudObs: CampaignHudObservation | null
): readonly CampaignDeliveryMarkerView[] {
  const markers: CampaignDeliveryMarkerView[] = [];
  const seen = new Set<string>();

  const pushUnique = (item: CampaignDeliveryMarkerView) => {
    if (seen.has(item.id)) return;
    seen.add(item.id);
    markers.push(Object.freeze(item));
  };

  // Depot overflow deliveries held safely at depot
  for (const d of state.pendingDepotDeliveries) {
    const parts: string[] = [];
    if (d.remainingCredits > 0) parts.push(`+${d.remainingCredits} VTX`);
    if (d.remainingAlloy > 0) parts.push(`+${d.remainingAlloy} ALLOY`);
    if (parts.length === 0) continue;
    pushUnique({
      id: `depot:${d.grantId}`,
      category: 'depot',
      tier: 'depot',
      badge: makeBadge('▣', 'DEPOT', 'cyan', 'box'),
      label: parts.join(' · '),
      coord: null,
      stale: false,
      detail: formatParcelName(d.grantId),
    });
  }

  // Attached parcels currently carried by units
  for (const [holderId, parcelId] of Object.entries(state.attachedParcels)) {
    // Generic side jobs reserve a carrier with a synthetic parcel ID. Their
    // actual cargo and destination appear together on the civilian request.
    if (!parcelId || parcelId.startsWith('parcel:')) continue;
    pushUnique({
      id: `parcel:${holderId}:${parcelId}`,
      category: 'parcel',
      tier: 'current_sight',
      badge: makeBadge('▣', 'PARCEL', 'cyan', 'box'),
      label: formatParcelName(parcelId),
      coord: null,
      stale: false,
      detail: formatParcelName(holderId),
    });
  }

  if (!hudObs) return Object.freeze(markers);

  // Strictly project ONLY FoW-approved contacts, clues, remembered scenes, rumors, and public dispatches.
  for (const c of hudObs.currentSight.contacts) {
    const isWitnessed = c.discoveryMode === 'witnessed_discovery';
    pushUnique({
      id: `contact:${c.id}`,
      category: isWitnessed ? 'sight' : 'scan',
      tier: 'current_sight',
      badge: isWitnessed ? makeBadge('◉', 'SIGHT', 'ok', 'circle') : makeBadge('◎', 'SCAN', 'info', 'ring'),
      label: isWitnessed ? c.displayLabel : c.shapeLabel,
      coord: c.coord,
      stale: false,
      detail: isWitnessed ? (c.parcelSummary ?? c.passengerIdentity ?? null) : null,
    });
  }

  for (const clue of hudObs.currentSight.clues) {
    const isWitnessed = clue.discoveryMode === 'witnessed_discovery';
    pushUnique({
      id: `clue:${clue.id}`,
      category: isWitnessed ? 'sight' : 'scan',
      tier: 'current_sight',
      badge: isWitnessed ? makeBadge('◉', 'WITNESS', 'ok', 'circle') : makeBadge('◎', 'SCAN', 'info', 'ring'),
      label: isWitnessed ? (clue.witnessedTitle ?? clue.shapeLabel) : clue.shapeLabel,
      coord: clue.coord,
      stale: false,
      detail: isWitnessed ? (clue.parcelSummary ?? clue.witnessedSummary ?? null) : null,
    });
  }

  for (const s of hudObs.rememberedScene.structures) {
    pushUnique({
      id: `mem-structure:${s.id}`,
      category: 'memory',
      tier: 'remembered_scene',
      badge: makeBadge('◇', 'MEMORY', 'neutral', 'hollow_diamond'),
      label: s.label,
      coord: s.coord,
      stale: false,
      detail: formatParcelName(s.status),
    });
  }

  for (const b of hudObs.rememberedScene.bridges) {
    pushUnique({
      id: `mem-bridge:${b.id}`,
      category: 'memory',
      tier: 'remembered_scene',
      badge: makeBadge('◇', 'MEMORY', 'neutral', 'hollow_diamond'),
      label: b.label,
      coord: b.coord,
      stale: false,
      detail: formatParcelName(b.state),
    });
  }

  for (const r of hudObs.knownAddressesAndRumors) {
    const isSurvey = r.kind === 'briefing_survey' || r.kind === 'public_destination';
    const badge =
      r.verificationStatus === 'confirmed'
        ? makeBadge('✓', 'VERIFIED', 'ok', 'check')
        : r.stale || r.verificationStatus === 'contradicted'
          ? BADGE_STALE
          : isSurvey
            ? makeBadge('⚑', 'SURVEY', 'info', 'flag')
            : makeBadge('⚑', 'REPORT', 'warn', 'flag');
    pushUnique({
      id: `rumor:${r.id}`,
      category: 'survey',
      tier: 'known_address_or_rumor',
      badge,
      label: r.label,
      coord: r.coord,
      stale: r.stale,
      detail: r.source,
    });
  }

  for (const d of hudObs.publicDispatches) {
    pushUnique({
      id: `dispatch:${d.id}`,
      category: 'dispatch',
      tier: 'public_dispatch',
      badge: makeBadge('◈', 'DISPATCH', 'info', 'diamond'),
      label: d.headline,
      coord: null,
      stale: false,
      detail: d.districtArea,
    });
  }

  return Object.freeze(markers);
}

function buildDiscoveryLog(
  engine: CampaignScenarioEngine,
  state: CampaignRuntimeStateSnapshot,
  hudObs: CampaignHudObservation | null
): readonly CampaignDiscoveryLogEntry[] {
  const entries: CampaignDiscoveryLogEntry[] = [];
  const seen = new Set<string>();
  const defById = new Map((engine.definition.discoveries ?? []).map((d) => [d.id, d]));

  const pushEntry = (entry: CampaignDiscoveryLogEntry) => {
    if (seen.has(entry.id)) return;
    seen.add(entry.id);
    entries.push(Object.freeze(entry));
  };

  for (const discId of state.discoveryOrder) {
    const st = state.discoveries[discId];
    const def = defById.get(discId);
    if (!st?.discovered || !def) continue;
    pushEntry({
      id: `disc:${discId}`,
      kind: 'witnessed',
      title: def.title,
      summary: def.summary,
      coord: def.coord,
      witnessLabel: st.witnessLabel,
      badge: makeBadge('◉', 'WITNESSED', 'ok', 'circle'),
    });
  }

  for (const clue of [...(hudObs?.currentSight.clues ?? []), ...(hudObs?.rememberedScene.witnessedClues ?? [])]) {
    if (clue.discoveryMode !== 'witnessed_discovery' || !clue.witnessedTitle) continue;
    const summaryParts = [clue.witnessedSummary, clue.noteText, clue.passengerIdentity, clue.parcelSummary].filter(
      (s): s is string => Boolean(s)
    );
    pushEntry({
      id: `clue:${clue.id}`,
      kind: 'witnessed',
      title: clue.witnessedTitle,
      summary: summaryParts.join(' · ') || clue.witnessedTitle,
      coord: clue.coord,
      witnessLabel: clue.witnessUnitType ? formatParcelName(clue.witnessUnitType) : null,
      badge: makeBadge('◉', 'WITNESSED', 'ok', 'circle'),
    });
  }

  for (const key of state.publicKnowledgeIds) {
    if (!key.startsWith('archive:')) continue;
    const archiveId = key.slice('archive:'.length);
    pushEntry({
      id: `archive:${archiveId}`,
      kind: 'archive',
      title: formatParcelName(archiveId),
      summary: 'Archived field record.',
      coord: null,
      witnessLabel: null,
      badge: makeBadge('▣', 'ARCHIVE', 'info', 'box'),
    });
  }

  for (const d of hudObs?.publicDispatches ?? []) {
    const cleanSound = d.soundDescription?.trim();
    pushEntry({
      id: `dispatch:${d.id}`,
      kind: 'dispatch',
      title: d.headline,
      summary: cleanSound ? `${d.verbatimText} [${cleanSound}]` : d.verbatimText,
      coord: null,
      witnessLabel: d.channel,
      badge: makeBadge('◈', 'DISPATCH', 'info', 'diamond'),
    });
  }

  return Object.freeze(entries);
}

function buildCaptionViews(captionObs: CampaignCaptionObservation | null): readonly CampaignCaptionItemView[] {
  if (!captionObs) return Object.freeze([]);
  return Object.freeze(
    captionObs.captions.map((c) =>
      Object.freeze({
        id: c.id,
        tier: c.tier,
        channel: c.channel,
        badge: captionItemBadge(c),
        voiceCueId: c.voiceCueId,
        staleBadge: c.stale ? BADGE_STALE : null,
        speaker: c.speaker ?? c.source,
        verbatimText: c.verbatimText,
        soundDescription: c.soundDescription,
        coord: c.coord,
        timeText: formatClockMmSs(c.emittedAtSimSec),
      })
    )
  );
}

function visitOutcome(visitId: string, selectedId: unknown, replay: boolean): CampaignVisitOutcome {
  const outing = getHomeOutingSpec(visitId);
  const choice = outing?.choices.find((item) => item.id === selectedId);
  const declined = selectedId === '__declined__';
  return Object.freeze({
    status: replay ? 'replay' : choice ? 'secured' : declined ? 'declined' : 'unrecorded',
    choice: choice?.label ?? null,
    story: choice ? homeChoiceSummary(choice) : declined && outing ? outing.declinedFallbackSummary : null,
    benefits: choice && !replay ? favorBenefits(choice) : [],
  });
}

/**
 * Pure, deterministic, zero-mutation view-model builder for the entire Campaign HUD (#337).
 * Consumes ONLY FoW-projected `CampaignHudObservation` / `CampaignCaptionObservation` when
 * knowledge-gated world data is supplied.
 */
export function buildCampaignHudViewModel(input: CampaignHudViewModelInput): CampaignHudViewModel {
  const { engine } = input;
  const state = engine.serializeState();
  const mission = input.mission ?? getCampaignMission(engine.scenarioId) ?? null;
  const commandDef = getCampaignCommand(engine.definition.commandId);
  const broadcasts = input.broadcastBriefings ?? [];

  const hudObs: CampaignHudObservation | null =
    input.hudObservation !== undefined
      ? input.hudObservation
      : input.knowledgeContext
        ? projectCampaignHudObservation(
            input.knowledgeContext.sim,
            input.knowledgeContext.world,
            input.knowledgeContext.viewer
          )
        : null;

  const captionObs: CampaignCaptionObservation | null =
    input.captionObservation !== undefined
      ? input.captionObservation
      : input.knowledgeContext
        ? projectCampaignCaptionObservation(
            input.knowledgeContext.sim,
            input.knowledgeContext.world,
            input.knowledgeContext.viewer
          )
        : null;

  const holdById = new Map((engine.definition.holds ?? []).map((h) => [h.id, h]));

  const objectives: CampaignObjectiveView[] = [];
  for (const def of engine.definition.objectives) {
    const st = state.objectives[def.id];
    if (!st) continue;
    // Never reveal hidden objectives while pending or active (only once resolved/discovered).
    if (def.priority === 'hidden' && (st.status === 'pending' || st.status === 'active')) continue;
    let countText: string | null = null;
    let cooling: CastingProgress | undefined;
    if (def.holdId && state.holds[def.holdId]) {
      const holdPct = Math.round(state.holds[def.holdId].progressRatio * 100);
      countText = `${holdPct}%`;
    } else if (st.target > 1) {
      countText = `${Math.min(st.target, Math.floor(st.progress))}/${st.target}`;
    }
    let coord = mission?.index === 2 && def.kind === 'build' ? null : (def.targetCoords?.[0] ?? null);
    let title = def.title;
    const stage = 'stage:' + def.id;
    const stageTitle = state.flags[stage];
    let markedSites: CampaignObjectiveView['markedSites'];
    let cabRoute: CampaignObjectiveView['cabRoute'];
    if (st.status === 'active' && typeof stageTitle === 'string') {
      // An authored stage replaces the entire generic route, including
      // special views such as the foundry clock and Venn’s cab choice.
      title = stageTitle;
      const metric = state.flags[stage + ':count'];
      countText = typeof metric === 'string' && metric ? metric : null;
      coord = null;
      if (mission && state.flags[stage + ':marked']) {
        markedSites = SURVEY_GRID_COORDS.flatMap((cell) => {
          const label = state.flags[stage + ':' + cell];
          return typeof label === 'string' && label ? [{ coord: cell, name: mission.map.grid[cell], label }] : [];
        });
      }
    } else if (def.id === 'ironbloom-08:shear-third-rod' && mission) {
      // Reaching the cab is optional. A 0/2 counter would falsely make it a
      // second order. A saved campaign flag isn't evidence of this run's choice.
      countText = null;
      coord = null;
      const saved = state.flags['ib08:secured'] === true;
      if (st.status === 'completed') {
        const alive = state.flags['ironbloom.venn_alive'];
        title =
          alive === true
            ? 'Venn survived. The crew reached the old cab before cutting the third rod.'
            : alive === false
              ? 'The third rod came down with Venn still in the cab. He died there.'
              : 'The third lock rod is free.';
      } else {
        title = saved
          ? 'Venn is safe. Only the third rod holds the gate shut.'
          : 'Venn won’t leave the old cab. Cutting the third rod before a Spider reaches him will kill him.';
        const stops: SurveyGridCoord[] = saved ? ['E3'] : ['E2', 'E3'];
        cabRoute = stops.map((stop) => ({
          coord: stop,
          name: mission.map.grid[stop],
          alternative: stop === 'E3' && !saved,
        }));
      }
    } else if (st.status === 'active' && state.phaseId === 'phase-live') {
      const targets = def.targetCoords ?? [];
      if (def.id === 'ironbloom-01:find-buses') {
        const found =
          Number(Boolean(state.flags['ib01:may_found'])) + Number(Boolean(state.flags['ib01:brother_found']));
        countText = found + '/2';
        coord = state.flags['ib01:may_found'] ? 'D4' : 'B3';
      } else if (def.id === 'aurelia-07:build-sovereign-spire') {
        countText = 'Stage ' + (state.counters['spire:stage'] ?? 0) + '/3';
      } else if (def.kind === 'research') {
        countText = (state.counters['workshop:tasks'] ?? 0) + '/4';
      } else if (def.kind === 'defend') {
        const watch = WATCHES[state.scenarioId];
        const duration = watch?.seconds ?? 12;
        const seconds = Math.ceil(Math.max(0, duration - (state.counters['hold_ms:' + def.id] ?? 0) / 1000));
        const held = state.counters['watch:staffed'] ?? 0;
        const needed = watch?.needed ?? 1;
        if (watch && mission) {
          coord = held < needed ? (watch.posts.find((c) => !state.flags['guard:' + c]) ?? null) : null;
          markedSites = watch.posts.map((cell) => ({ coord: cell, name: mission.map.grid[cell] }));
        }
        const paused = seconds < duration && held < needed;
        countText = held < needed ? (paused ? 'Paused · ' : '') + held + '/' + needed + ' guarded' : seconds + ' s';
        if (def.id === 'ironbloom-02:hold-casting-beds') {
          cooling = castingProgress(state.counters['hold_ms:' + def.id] ?? 0, held);
          countText = cooling.time;
          coord = null;
        }
      } else if (def.id === 'aurelia-01:recover-shore-party' && !state.flags[objectiveCoordVisitedFlag(def.id, 'C4')]) {
        countText = Math.floor((state.counters['soma:boarding'] ?? 0) / 3000) + '/3 carts';
        coord = 'C4';
      } else if (def.id === 'glassbone-01:deliver-medicine') {
        const left = Math.max(0, 150 - Math.floor((state.counters['gb:lamp_ms'] ?? 0) / 1000));
        countText = Math.ceil(left / 30) + '/5 · ' + left + ' s';
      } else if (targets.length > 1 && def.kind !== 'build' && def.kind !== 'clear') {
        const remaining = targets.filter((c) => !state.flags[objectiveCoordVisitedFlag(def.id, c)]);
        coord = remaining[0] ?? null;
        countText = targets.length - remaining.length + '/' + targets.length;
      }
      if (mission && isDelivery(state.scenarioId, def)) {
        // Delivery routes use the live stops in order. The exact drop
        // replaces the next stop on the map while a lamp timer keeps running.
        if (state.flags['cargo:dropped'] && state.flags['cargo:name']) {
          title = 'Recover ' + state.flags['cargo:name'] + ' at the drop';
          coord = null;
        }
        markedSites = coord ? [{ coord, name: mission.map.grid[coord] }] : [];
      }
    }
    objectives.push(
      Object.freeze({
        id: def.id,
        title,
        ...(cabRoute ? { cabRoute } : {}),
        ...(markedSites ? { markedSites } : {}),
        priority: def.priority,
        kind: def.kind,
        status: st.status,
        badge: objectiveStatusBadge(st.status, def.priority),
        countText,
        ...(cooling ? { cooling } : {}),
        coord,
        irreversible: Boolean(def.irreversible),
        irreversibleBadge: def.irreversible ? BADGE_IRREVERSIBLE_LIVE : null,
      })
    );
  }

  const timers: CampaignTimerView[] = [];
  for (const def of engine.definition.timers ?? []) {
    const st = state.timers[def.id];
    if (!st || st.status === 'dormant') continue;
    timers.push(
      Object.freeze({
        id: def.id,
        label: def.label,
        status: st.status,
        clockText: formatCeilClockMmSs(st.remainingSec),
        remainingSec: st.remainingSec,
        badge: timerStatusBadge(st.status, st.remainingSec, st.firedWarningThresholdsSec.length > 0),
        defeatOnExpire: Boolean(def.defeatOnExpire),
        irreversibleBadge: def.defeatOnExpire ? BADGE_IRREVERSIBLE_LIVE : null,
        coord: def.coord ?? null,
      })
    );
  }

  const holds: CampaignHoldView[] = [];
  for (const def of engine.definition.holds ?? []) {
    const st = state.holds[def.id];
    if (!st || st.status === 'idle') continue;
    const presenceText = st.hostileCount > 0 ? `${st.friendlyCount}F · ${st.hostileCount}H` : `${st.friendlyCount}`;
    holds.push(
      Object.freeze({
        id: def.id,
        label: holdById.get(def.id)?.label ?? def.label,
        status: st.status,
        percentText: `${Math.round(st.progressRatio * 100)}%`,
        presenceText,
        badge: holdStatusBadge(st.status),
        coord: def.coord,
      })
    );
  }

  const firstSideDef = engine.definition.sideJobs?.[0] ?? null;
  let sideJob: CampaignSideJobView | null = null;
  if (firstSideDef) {
    const st = state.sideJobs[firstSideDef.spec.id];
    if (st) {
      sideJob = Object.freeze({
        id: firstSideDef.spec.id,
        title: firstSideDef.spec.title,
        status: st.status,
        badge: sideJobStatusBadge(st.status),
        countText: st.targetProgress > 1 || st.status === 'active' ? `${st.progress}/${st.targetProgress}` : null,
        coord: firstSideDef.spec.acceptCoord,
        returnCoord: firstSideDef.spec.returnCoord ?? null,
        canAbandon: st.status === 'active',
        rewardPaid: st.rewardPaid,
        report: jobReport(mission, firstSideDef.spec, state),
      });
    }
  }

  const deliveryMarkers = buildDeliveryMarkers(state, hudObs);
  const discoveries = buildDiscoveryLog(engine, state, hudObs);
  const witnessed = discoveries.filter((d) => d.kind === 'witnessed').length;
  const captions = buildCaptionViews(captionObs);
  const knownAddresses = buildKnownAddresses(input, mission, hudObs, broadcasts);
  const irreversibleLosses = buildIrreversibleLossList(input, mission);

  const primaryTitles = objectives.filter((o) => o.priority === 'primary').map((o) => o.title);
  const latestBroadcast = broadcasts.length > 0 ? broadcasts[broadcasts.length - 1] : null;
  const orderText =
    primaryTitles.length > 0 ? primaryTitles.join(' · ') : (latestBroadcast?.order ?? engine.definition.title);
  const stakesText =
    input.stakes ??
    latestBroadcast?.stakes ??
    (mission ? commandDef.promise : undefined) ??
    mission?.retry.defeatConditions[0] ??
    commandDef.promise;

  const detachmentOnly =
    input.rosterView != null ? !input.rosterView.hasAnyProduction : mission?.economy.basePreset === 'none';

  const checkpointSpec = engine.definition.checkpoints?.[0] ?? mission?.retry.checkpoints[0] ?? null;
  const latestCpSnapshot = state.latestCheckpointId
    ? (state.checkpoints.find((c) => c.checkpointId === state.latestCheckpointId) ??
      state.checkpoints[state.checkpoints.length - 1] ??
      null)
    : (state.checkpoints[state.checkpoints.length - 1] ?? null);

  const checkpointChoice: CampaignCheckpointChoiceView | null = latestCpSnapshot
    ? Object.freeze({
        id: latestCpSnapshot.checkpointId,
        label:
          engine.definition.checkpoints?.find((c) => c.id === latestCpSnapshot.checkpointId)?.label ??
          mission?.retry.checkpoints.find((c) => c.id === latestCpSnapshot.checkpointId)?.label ??
          formatParcelName(latestCpSnapshot.checkpointId),
        savedAtText: formatClockMmSs(latestCpSnapshot.savedAtSimSec),
        paidFavorCount: latestCpSnapshot.paidFavorIds.length,
      })
    : null;

  const diffBadge = DIFFICULTY_BADGES[state.difficulty];
  const liveStatusBadge =
    state.outcome === 'victory'
      ? makeBadge('✓', 'CLEARED', 'ok', 'check')
      : state.outcome === 'defeat'
        ? makeBadge('✕', 'FAILED', 'alert', 'cross')
        : state.briefingPaused
          ? makeBadge('⏸', 'BRIEFING', 'warn', 'pause')
          : makeBadge('◆', 'ACTIVE', 'cyan', 'diamond');

  const resolvedSurface: CampaignHudSurface =
    input.surface ??
    (state.outcome === 'defeat'
      ? 'defeat'
      : state.outcome === 'victory'
        ? 'debrief'
        : state.briefingPaused
          ? 'briefing'
          : 'live');

  const visit = getCampaignHomeVisit(engine.scenarioId);
  const replay = Boolean(input.isReplay || input.wasAlreadyCompleted);
  const nextPlans = visit
    ? { items: [], note: null }
    : resolveNextChapterEarnedPlans({
        commandId: engine.definition.commandId,
        mission,
        newlyGrantedPlans: input.newlyGrantedPlans,
        isReplay: input.isReplay,
        wasAlreadyCompleted: input.wasAlreadyCompleted,
      });

  let proceedLabel = 'PROCEED';
  if (visit && input.isReplay) {
    proceedLabel = 'COMMAND DESK';
  } else if (input.nextMissionTitle) {
    proceedLabel = `NEXT · ${input.nextMissionTitle.toUpperCase()}`;
  } else if (visit) {
    const outing = getHomeOutingSpec(visit.id);
    const next = outing && getCampaignMission(outing.nextMissionId);
    proceedLabel = next ? `NEXT · CHAPTER ${next.index} · ${next.title.toUpperCase()}` : 'NEXT CHAPTER';
  } else if (mission) {
    if (mission.unlocksHomeVisitId && !replay) {
      const home = getCampaignHomeVisit(mission.unlocksHomeVisitId);
      proceedLabel = home ? `HOME · ${home.title.toUpperCase()}` : 'CONTINUE';
    } else if (mission.index < 9) {
      const nextMission = getCampaignMission(
        makeMissionId(mission.commandId, (mission.index + 1) as CampaignMissionIndex)
      );
      proceedLabel = nextMission ? `NEXT · ${nextMission.title.toUpperCase()}` : 'NEXT CHAPTER';
    } else {
      proceedLabel = 'THE LAST LIFT';
    }
  }

  const missionTitle = mission?.title ?? visit?.title ?? engine.definition.title;
  const elapsedText = formatClockMmSs(state.sceneMs / 1000);
  const attemptText = `ATTEMPT ${state.attemptNumber}`;

  const briefing: CampaignBriefingView = Object.freeze({
    commandId: engine.definition.commandId,
    commandName: commandDef.name,
    callsign: getFactionCallsign(engine.definition.commandId),
    missionTitle,
    chapterLabel: mission ? `CHAPTER ${mission.index} · DAY ${mission.day}` : visit ? 'HOME VISIT' : 'FIELD OPERATION',
    locationLabel: mission
      ? `${mission.map.location} · ${mission.map.districtTitle}`
      : visit
        ? commandDef.home.title
        : commandDef.name,
    difficulty: state.difficulty,
    difficultyBadge: diffBadge,
    detachmentOnly,
    order: orderText,
    stakes: visit?.physicalRule ?? stakesText,
    irreversibleLosses,
    objectives: Object.freeze(objectives),
    knownAddresses,
    broadcastRecords: Object.freeze([...broadcasts]),
    checkpointNote: checkpointSpec ? `Checkpoint · ${checkpointSpec.label}` : null,
  });

  const live: CampaignLiveHudView = Object.freeze({
    missionTitle,
    statusBadge: liveStatusBadge,
    detachmentOnly,
    objectives: Object.freeze(objectives),
    timers: Object.freeze(timers),
    holds: Object.freeze(holds),
    deliveryMarkers: Object.freeze(deliveryMarkers.slice(0, MAX_LIVE_DELIVERY_MARKERS)),
    sideJob,
    discoveryCountBadge:
      witnessed > 0
        ? makeBadge('◉', witnessed === 1 ? '1 FIELD REPORT' : `${witnessed} FIELD REPORTS`, 'ok', 'circle')
        : null,
    bookBadgeCount: discoveries.length + broadcasts.length,
  });

  const defeat: CampaignDefeatView = Object.freeze({
    title: visit ? 'VISIT INTERRUPTED' : 'OPERATION FAILED',
    badge: makeBadge('✕', 'DEFEAT', 'alert', 'cross'),
    missionTitle,
    reasonText: formatCampaignOutcomeReason(state.outcomeReason, mission, engine),
    attemptText,
    elapsedText,
    hasCheckpoint: checkpointChoice !== null,
    checkpoint: checkpointChoice,
    recoveryNotes: state.phaseId === 'phase-live' ? null : (mission?.retry.recoveryNotes ?? null),
  });

  const debrief: CampaignDebriefView = Object.freeze({
    title: visit ? `Home visit · ${commandDef.home.title}` : 'OPERATION COMPLETE',
    visitOutcome:
      visit && state.outcome === 'victory'
        ? visitOutcome(visit.id, state.flags['home:selected_choice_id'], replay)
        : null,
    missionTitle,
    difficultyBadge: diffBadge,
    elapsedText,
    attemptText,
    objectives: Object.freeze(objectives),
    discoveries: Object.freeze(discoveries.filter((entry) => entry.kind === 'witnessed')),
    sideJobOutcome: sideJob,
    earnedPlans: nextPlans.items,
    earnedPlansNote: nextPlans.note,
    proceedLabel,
  });

  return Object.freeze({
    surface: resolvedSurface,
    outcome: state.outcome,
    briefingPaused: state.briefingPaused,
    briefingBookOpen: Boolean(input.briefingBookOpen),
    captionsEnabled: input.captionsEnabled !== false,
    briefing,
    live,
    discoveries,
    captions,
    defeat,
    debrief,
  });
}

// ============================================================================
// Direct-DOM Rendering Helpers (Strict `.textContent`, Labels Beyond Color)
// ============================================================================

function el<K extends keyof HTMLElementTagNameMap>(
  doc: Document,
  tag: K,
  className: string,
  text?: string,
  attrs?: Readonly<Record<string, string>>
): HTMLElementTagNameMap[K] {
  const element = doc.createElement(tag);
  element.className = className;
  if (text !== undefined) {
    element.textContent = text;
  }
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      element.setAttribute(k, v);
    }
  }
  return element;
}

function makeBtn(doc: Document, className: string, label: string, ariaLabel?: string): HTMLButtonElement {
  const attrs = ariaLabel ? { 'aria-label': ariaLabel } : undefined;
  const button = el(doc, 'button', className, label, attrs);
  button.type = 'button';
  return button;
}

function createBadgeNode(doc: Document, badge: CampaignStatusBadge, extraClass = ''): HTMLSpanElement {
  const cls = `chud-badge chud-tone-${badge.tone} chud-shape-${badge.shape}${extraClass ? ` ${extraClass}` : ''}`;
  const span = el(doc, 'span', cls);
  span.setAttribute('data-tone', badge.tone);
  span.setAttribute('data-shape', badge.shape);
  const glyph = el(doc, 'span', 'chud-glyph', badge.glyph);
  glyph.setAttribute('aria-hidden', 'true');
  const label = el(doc, 'span', 'chud-badge-label', badge.label);
  span.appendChild(glyph);
  span.appendChild(label);
  return span;
}

function createObjectiveRowNode(doc: Document, obj: CampaignObjectiveView, compact: boolean): HTMLLIElement {
  const li = el(doc, 'li', `chud-obj-row is-${obj.status}${compact ? ' is-compact' : ''}`);
  li.setAttribute('data-objective-id', obj.id);
  li.setAttribute('data-status', obj.status);

  if (obj.cooling && compact) {
    const { time, guarded, next, percent, paused } = obj.cooling;
    li.classList.add('chud-cooling');
    li.appendChild(el(doc, 'strong', 'chud-cooling-title', 'Guard both casting beds'));
    const phase = el(doc, 'span', 'chud-cooling-phase');
    phase.append(el(doc, 'span', '', guarded), el(doc, 'span', 'nm', time));
    const bar = el(doc, 'span', 'chud-cooling-track');
    const fill = el(doc, 'span', 'chud-cooling-fill');
    fill.style.width = percent + '%';
    bar.appendChild(fill);
    li.dataset.paused = String(paused);
    li.append(phase, bar, el(doc, 'span', 'chud-cooling-raid', next));
    return li;
  }
  li.appendChild(createBadgeNode(doc, obj.badge));
  li.appendChild(el(doc, 'span', 'chud-obj-title', obj.title));

  const meta = el(doc, 'span', 'chud-obj-meta');
  if (obj.countText) {
    meta.appendChild(el(doc, 'span', 'chud-count nm', obj.countText));
  }
  if (obj.coord) {
    meta.appendChild(el(doc, 'span', 'chud-coord nm', 'Map ' + obj.coord));
  }
  if (meta.children.length > 0) li.appendChild(meta);
  return li;
}

function createCaptionEntryNode(doc: Document, item: CampaignCaptionItemView): HTMLElement {
  const row = el(doc, 'div', `chud-caption-item is-${item.channel}`);
  row.setAttribute('data-caption-id', item.id);
  row.setAttribute('data-tier', item.tier);

  const head = el(doc, 'div', 'chud-caption-head');
  head.appendChild(createBadgeNode(doc, item.badge));
  if (item.staleBadge) head.appendChild(createBadgeNode(doc, item.staleBadge));
  if (item.speaker) head.appendChild(el(doc, 'strong', 'chud-caption-speaker', item.speaker));
  if (item.coord) head.appendChild(el(doc, 'span', 'chud-coord nm', 'Map ' + item.coord));
  head.appendChild(el(doc, 'span', 'chud-caption-time nm', item.timeText));
  row.appendChild(head);

  if (item.verbatimText) {
    row.appendChild(el(doc, 'p', 'chud-caption-verbatim', item.verbatimText));
  }
  const cleanSound = item.soundDescription.trim();
  if (cleanSound.length > 0) {
    row.appendChild(el(doc, 'p', 'chud-caption-sound', `[${cleanSound}]`));
  }
  return row;
}

function collectVisibleFocusables(container: HTMLElement): HTMLElement[] {
  const out: HTMLElement[] = [];
  const walk = (node: HTMLElement) => {
    for (const child of (node.children || []) as unknown as HTMLElement[]) {
      if (!child || isElementHidden(child, container)) continue;
      const tag = String(child.tagName || '').toUpperCase();
      if (node.tagName === 'DETAILS' && !node.hasAttribute('open') && tag !== 'SUMMARY') continue;
      const isControl =
        (tag === 'SUMMARY' && node.classList.contains('field-fold')) ||
        tag === 'BUTTON' ||
        tag === 'A' ||
        tag === 'INPUT' ||
        tag === 'SELECT' ||
        tag === 'TEXTAREA';
      if (isControl && !isElementDisabled(child) && child.tabIndex >= 0) {
        out.push(child);
      }
      walk(child);
    }
  };
  walk(container);
  return out;
}

function trapTabFocus(e: KeyboardEvent, container: HTMLElement, doc: Document): void {
  const items = collectVisibleFocusables(container);
  if (items.length === 0) return;
  const active = doc.activeElement as HTMLElement | null;
  const idx = active ? items.indexOf(active) : -1;
  e.preventDefault();
  if (e.shiftKey) {
    const prevIdx = idx <= 0 ? items.length - 1 : idx - 1;
    items[prevIdx]?.focus?.();
  } else {
    const nextIdx = idx < 0 || idx >= items.length - 1 ? 0 : idx + 1;
    items[nextIdx]?.focus?.();
  }
}

// ============================================================================
// Direct-DOM CampaignHudController
// ============================================================================

export interface CampaignHudControllerOptions {
  readonly transmission?: { readonly speaker: string; readonly text: string; readonly replay: () => void };
  readonly engine: CampaignScenarioEngine;
  readonly sim?: CampaignSimAdapter | null;
  readonly mission?: CampaignMissionDef | null;
  readonly parentEl?: HTMLElement | null;
  readonly broadcastPlayer?: CampaignBroadcastPlayer | null;
  readonly broadcastBriefings?: readonly BroadcastBriefingRecord[];
  readonly hudObservation?: CampaignHudObservation | null;
  readonly captionObservation?: CampaignCaptionObservation | null;
  readonly knowledgeContext?: CampaignHudKnowledgeContext | null;
  readonly stakes?: string;
  readonly irreversibleLosses?: readonly CampaignIrreversibleLossEntry[];
  readonly briefingAddresses?: readonly BroadcastKnownAddress[];
  readonly newlyGrantedPlans?: CampaignPlanGrantDelta | null;
  readonly rosterView?: CampaignHudRosterView | null;
  readonly isReplay?: boolean;
  readonly wasAlreadyCompleted?: boolean;
  readonly nextMissionTitle?: string | null;
  readonly startInBriefing?: boolean;
  readonly reopenBriefingOnFreshRestart?: boolean;
  readonly reducedMotion?: boolean;
  readonly captionsEnabled?: boolean;
  readonly showCaptionsToggle?: boolean;
  readonly onCaptionsToggle?: (enabled: boolean) => void;
  readonly onDeploy?: () => void;
  /** The session opens the debrief after the mission's closing scene. */
  readonly deferDebrief?: boolean;
  readonly onFocusLocation?: (coord: SurveyGridCoord) => void;
  readonly playRecording?: PlayCampaignRecording;
  readonly onAbandonSideJob?: (sideJobId: string) => void;
  readonly onRetryCheckpoint?: (checkpointId: string) => void;
  readonly onFreshRestart?: () => void;
  readonly onProceed?: () => void;
  readonly onReplay?: () => void;
  readonly onReturnToDesk?: (fromSurface: 'briefing' | 'defeat' | 'debrief') => void;
  readonly onOpenArchive?: () => void;
}

export interface CampaignHudSyncOverrides {
  readonly hudObservation?: CampaignHudObservation | null;
  readonly captionObservation?: CampaignCaptionObservation | null;
  readonly knowledgeContext?: CampaignHudKnowledgeContext | null;
  readonly broadcastBriefings?: readonly BroadcastBriefingRecord[];
  readonly newlyGrantedPlans?: CampaignPlanGrantDelta | null;
  readonly rosterView?: CampaignHudRosterView | null;
  readonly nextMissionTitle?: string | null;
}

export class CampaignHudController {
  readonly root: HTMLElement;
  readonly liveRegion: HTMLElement;
  readonly liveRail: HTMLElement;
  readonly captionStrip: HTMLElement;
  readonly briefingBackdrop: HTMLElement;
  readonly briefingModal: HTMLElement;
  readonly bookDrawer: HTMLElement;
  readonly defeatBackdrop: HTMLElement;
  readonly defeatModal: HTMLElement;
  readonly debriefBackdrop: HTMLElement;
  readonly debriefModal: HTMLElement;

  readonly btnDeploy: HTMLButtonElement;
  readonly btnBriefingDesk: HTMLButtonElement;
  readonly btnBookToggle: HTMLButtonElement;
  readonly btnBookClose: HTMLButtonElement;
  readonly btnCaptionsToggle: HTMLButtonElement;
  readonly btnSideJobAbandon: HTMLButtonElement;
  readonly btnBookSideJobAbandon: HTMLButtonElement;
  readonly btnRetryCheckpoint: HTMLButtonElement;
  readonly btnFreshRestart: HTMLButtonElement;
  readonly btnDefeatDesk: HTMLButtonElement;
  readonly btnDebriefProceed: HTMLButtonElement;
  readonly btnDebriefReplay: HTMLButtonElement;
  readonly btnDebriefDesk: HTMLButtonElement;

  private readonly _doc: Document;
  private readonly _engine: CampaignScenarioEngine;
  private readonly _sim: CampaignSimAdapter | null;
  private readonly _mission: CampaignMissionDef | null;
  private readonly _broadcastPlayer: CampaignBroadcastPlayer | null;
  private readonly _options: CampaignHudControllerOptions;

  private _surface: CampaignHudSurface = 'live';
  private _bookOpen = false;
  private _bookTab: CampaignBookTabId = 'orders';
  private _captionsEnabled: boolean;
  private _reducedMotion: boolean;
  private _activeSideJobId: string | null = null;
  private _latestCheckpointId: string | null = null;
  private _lastViewModel: CampaignHudViewModel;
  private _retainedCaptions = new Map<string, CampaignCaptionItemView>();

  private _hudObservation: CampaignHudObservation | null | undefined;
  private _captionObservation: CampaignCaptionObservation | null | undefined;
  private _knowledgeContext: CampaignHudKnowledgeContext | null;
  private _extraBroadcastBriefings: readonly BroadcastBriefingRecord[];
  private _newlyGrantedPlans: CampaignPlanGrantDelta | null;
  private _rosterView: CampaignHudRosterView | null;
  private _nextMissionTitle: string | null;

  private _prevFocusBeforeModal: HTMLElement | null = null;
  private _prevFocusBeforeBook: HTMLElement | null = null;
  private _unsubEngine: (() => void) | null = null;
  private _unsubBroadcast: (() => void) | null = null;
  private readonly _handledKeyEvents = new WeakSet<Event>();
  private readonly _onKeyDownBound: (raw: Event) => void;

  // Dynamic DOM refs
  private readonly _liveTitleEl: HTMLElement;
  private readonly _liveStatusSlot: HTMLElement;
  private readonly _liveDetachmentChip: HTMLElement;
  private readonly _liveObjList: HTMLUListElement;
  private readonly _liveTimerList: HTMLUListElement;
  private readonly _liveHoldList: HTMLUListElement;
  private readonly _liveMarkerList: HTMLUListElement;
  private readonly _liveSideJobBox: HTMLElement;
  private readonly _liveSideJobBadgeSlot: HTMLElement;
  private readonly _liveSideJobTitle: HTMLElement;
  private readonly _liveSideJobDetails: HTMLElement;
  private _lastSideJob = '';
  private readonly _liveDiscSlot: HTMLElement;
  private readonly _captionList: HTMLElement;

  // Briefing modal refs
  private readonly _briefChapterEl: HTMLElement;
  private readonly _briefTitleEl: HTMLElement;
  private readonly _briefLocEl: HTMLElement;
  private readonly _briefBadgesSlot: HTMLElement;
  private readonly _briefOrderEl: HTMLElement;
  private readonly _briefStakesEl: HTMLElement;
  private readonly _briefLossesList: HTMLUListElement;
  private readonly _briefObjList: HTMLUListElement;
  private readonly _pages: ReturnType<typeof createBriefingPages> | null;
  private _lastBrief = '';
  private readonly _briefCpNote: HTMLElement;

  // Book drawer refs
  private readonly _bookTabButtons: Record<CampaignBookTabId, HTMLButtonElement>;
  private readonly _bookTabPanels: Record<CampaignBookTabId, HTMLElement>;
  private readonly _fieldLog: ReturnType<typeof createCampaignFieldLog>;
  private readonly _bookBody: HTMLElement;

  // Defeat modal refs
  private readonly _defeatTitleEl: HTMLElement;
  private readonly _defeatBadgeSlot: HTMLElement;
  private readonly _defeatMissionEl: HTMLElement;
  private readonly _defeatReasonEl: HTMLElement;
  private readonly _defeatMetaEl: HTMLElement;
  private readonly _defeatCpLabel: HTMLElement;
  private readonly _defeatCpMeta: HTMLElement;
  private readonly _defeatRecoveryEl: HTMLElement;

  // Debrief modal refs
  private readonly _debriefKicker: HTMLElement;
  private readonly _debriefMissionEl: HTMLElement;
  private readonly _debriefMetaEl: HTMLElement;
  private readonly _debriefBody: HTMLElement;

  constructor(options: CampaignHudControllerOptions) {
    const doc = options.parentEl?.ownerDocument || (typeof document !== 'undefined' ? document : null);
    if (!doc) {
      throw new Error('CampaignHudController requires a DOM document');
    }
    this._doc = doc;
    this._options = options;
    this._engine = options.engine;
    this._sim = options.sim ?? null;
    this._mission = options.mission ?? getCampaignMission(options.engine.scenarioId) ?? null;
    this._broadcastPlayer = options.broadcastPlayer ?? null;
    this._hudObservation = options.hudObservation;
    this._captionObservation = options.captionObservation;
    this._knowledgeContext = options.knowledgeContext ?? null;
    this._extraBroadcastBriefings = options.broadcastBriefings ?? [];
    this._newlyGrantedPlans = options.newlyGrantedPlans ?? null;
    this._rosterView = options.rosterView ?? null;
    this._nextMissionTitle = options.nextMissionTitle ?? null;
    this._captionsEnabled = options.captionsEnabled !== false;
    this._reducedMotion = options.reducedMotion !== undefined ? Boolean(options.reducedMotion) : prefersReducedMotion();

    const mountTarget = options.parentEl || doc.getElementById('app') || doc.body;
    const prevRoot = doc.getElementById('campaign-hud-root');
    if (prevRoot) prevRoot.remove();
    const prevLive = doc.getElementById('campaign-hud-live-region');
    if (prevLive) prevLive.remove();

    this.liveRegion = el(doc, 'div', 'chud-sr-live');
    this.liveRegion.id = 'campaign-hud-live-region';
    this.liveRegion.setAttribute('role', 'status');
    this.liveRegion.setAttribute('aria-live', 'polite');
    this.liveRegion.setAttribute('aria-atomic', 'true');

    this.root = el(doc, 'div', 'campaign-hud-root');
    this.root.id = 'campaign-hud-root';
    this.root.style.setProperty('--district-art', campaignBackdrop(options.engine.definition.commandId));
    this.root.setAttribute('data-command', options.engine.definition.commandId);
    this.root.style.setProperty('--chud-accent', FACTION_BRIEF_META[options.engine.definition.commandId].color);

    // -----------------------------------------------------------------------
    // 1. Live Battlefield Concise HUD Rail (zero instructional copy)
    // -----------------------------------------------------------------------
    this.liveRail = el(doc, 'aside', 'chud-rail pl');
    this.liveRail.setAttribute('role', 'region');
    this.liveRail.setAttribute('aria-label', 'Operation Orders');

    const railHead = el(doc, 'div', 'chud-rail-head');
    const railTitleCol = el(doc, 'div', 'chud-rail-title-col');
    this._liveTitleEl = el(doc, 'h2', 'chud-rail-title');
    this._liveStatusSlot = el(doc, 'div', 'chud-rail-status-slot');
    railTitleCol.appendChild(this._liveStatusSlot);
    railTitleCol.appendChild(this._liveTitleEl);

    const railBtns = el(doc, 'div', 'chud-rail-actions');
    this.btnBookToggle = makeBtn(doc, 'bt chud-book-btn', 'LOG', 'Mission log (B)');
    this.btnBookToggle.setAttribute('aria-expanded', 'false');
    this.btnCaptionsToggle = makeBtn(doc, 'bt chud-cc-btn', 'CC', 'Toggle Closed Captions');
    this.btnCaptionsToggle.setAttribute('aria-pressed', String(this._captionsEnabled));
    this.btnCaptionsToggle.hidden = options.showCaptionsToggle === false;
    railBtns.appendChild(this.btnBookToggle);
    railBtns.appendChild(this.btnCaptionsToggle);
    railHead.appendChild(railTitleCol);
    railHead.appendChild(railBtns);

    this._liveDetachmentChip = el(doc, 'div', 'chud-detachment-strip');
    this._liveDetachmentChip.hidden = true;
    this._liveDetachmentChip.appendChild(
      createBadgeNode(doc, makeBadge('◇', 'DETACHMENT', 'neutral', 'hollow_diamond'))
    );

    this._liveObjList = el(doc, 'ul', 'chud-list chud-obj-list');
    this._liveTimerList = el(doc, 'ul', 'chud-list chud-timer-list');
    this._liveTimerList.hidden = true;
    this._liveHoldList = el(doc, 'ul', 'chud-list chud-hold-list');
    this._liveHoldList.hidden = true;
    this._liveMarkerList = el(doc, 'ul', 'chud-list chud-marker-list');
    this._liveMarkerList.hidden = true;

    this._liveSideJobBox = el(doc, 'div', 'chud-sidejob-bar');
    this._liveSideJobBox.hidden = true;
    const sjRow = el(doc, 'div', 'chud-sidejob-row');
    this._liveSideJobBadgeSlot = el(doc, 'span', 'chud-sidejob-badge-slot');
    this._liveSideJobTitle = el(doc, 'span', 'chud-sidejob-title');
    this._liveSideJobDetails = el(doc, 'div', 'chud-sidejob-details');
    this.btnSideJobAbandon = makeBtn(doc, 'bt dg chud-sidejob-abandon', 'ABANDON', 'Abandon Side Job');
    this.btnSideJobAbandon.hidden = true;
    sjRow.appendChild(this._liveSideJobBadgeSlot);
    sjRow.appendChild(this._liveSideJobTitle);
    sjRow.appendChild(this.btnSideJobAbandon);
    this._liveSideJobBox.append(sjRow, this._liveSideJobDetails);

    this._liveDiscSlot = el(doc, 'div', 'chud-rail-foot');
    this._liveDiscSlot.hidden = true;

    this.liveRail.appendChild(railHead);
    this.liveRail.appendChild(this._liveDetachmentChip);
    this.liveRail.appendChild(this._liveObjList);
    this.liveRail.appendChild(this._liveTimerList);
    this.liveRail.appendChild(this._liveHoldList);
    this.liveRail.appendChild(this._liveMarkerList);
    this.liveRail.appendChild(this._liveSideJobBox);
    this.liveRail.appendChild(this._liveDiscSlot);

    // -----------------------------------------------------------------------
    // 2. FoW-Gated Sound Caption Strip
    // -----------------------------------------------------------------------
    this.captionStrip = el(doc, 'section', 'chud-caption-strip pl');
    this.captionStrip.setAttribute('role', 'log');
    this.captionStrip.setAttribute('aria-live', 'polite');
    this.captionStrip.setAttribute('aria-label', 'Sound Captions');
    this.captionStrip.hidden = true;
    this._captionList = el(doc, 'div', 'chud-caption-list');
    this.captionStrip.appendChild(this._captionList);

    // -----------------------------------------------------------------------
    // 3. Pre-Play Briefing Panel (Stakes & Irreversible Losses BEFORE Play)
    // -----------------------------------------------------------------------
    this.briefingBackdrop = el(doc, 'div', 'chud-modal-backdrop chud-briefing-backdrop');
    this.briefingBackdrop.hidden = true;
    this.briefingModal = el(doc, 'section', 'chud-modal chud-briefing-modal pl');
    this.briefingModal.setAttribute('role', 'dialog');
    this.briefingModal.setAttribute('aria-modal', 'true');
    this.briefingModal.setAttribute('aria-label', 'Mission Briefing');

    const briefHead = el(doc, 'header', 'chud-modal-head');
    const briefHeadCol = el(doc, 'div', 'chud-modal-title-col');
    this._briefChapterEl = el(doc, 'div', 'lb chud-kicker');
    this._briefTitleEl = el(doc, 'h2', 'chud-modal-title');
    this._briefLocEl = el(doc, 'div', 'chud-modal-sub');
    briefHeadCol.appendChild(this._briefChapterEl);
    briefHeadCol.appendChild(this._briefTitleEl);
    briefHeadCol.appendChild(this._briefLocEl);
    this._briefBadgesSlot = el(doc, 'div', 'chud-head-badges');
    briefHead.appendChild(briefHeadCol);
    briefHead.appendChild(this._briefBadgesSlot);

    const briefBody = el(doc, 'div', 'chud-modal-body chud-briefing-grid');
    const briefLeft = el(doc, 'div', 'chud-brief-col');
    const speaker = el(doc, 'div', 'lb chud-sec-lb chud-speaker', options.transmission?.speaker ?? 'CURRENT ORDER');
    if (options.transmission) {
      const replay = makeBtn(doc, 'bt chud-replay', '▶', 'Replay transmission');
      replay.addEventListener('click', options.transmission.replay);
      speaker.appendChild(replay);
    }
    if (options.transmission) briefLeft.appendChild(speaker);
    this._briefOrderEl = el(doc, 'p', 'chud-order-copy');
    briefLeft.appendChild(this._briefOrderEl);

    this._briefStakesEl = el(doc, 'p', 'chud-stakes-copy');
    briefLeft.appendChild(this._briefStakesEl);

    if (
      this._mission ||
      options.irreversibleLosses?.length ||
      options.engine.definition.timers?.some((t) => t.defeatOnExpire)
    )
      briefLeft.appendChild(
        el(
          doc,
          'div',
          'lb chud-sec-lb chud-sec-alert',
          this._mission?.id === 'ironbloom-01' ? 'PROTECT THE CONVOY' : 'FAILURE CONDITIONS'
        )
      );
    this._briefLossesList = el(doc, 'ul', 'chud-list chud-losses-list');
    briefLeft.appendChild(this._briefLossesList);

    const briefRight = el(doc, 'div', 'chud-brief-col');
    briefRight.appendChild(el(doc, 'div', 'lb chud-sec-lb', 'OBJECTIVES'));
    this._briefObjList = el(doc, 'ul', 'chud-list chud-brief-obj-list');
    briefRight.appendChild(this._briefObjList);

    this._briefCpNote = el(doc, 'div', 'chud-cp-note');
    this._briefCpNote.hidden = true;
    if (this._mission?.index === 1) {
      const controls = el(doc, 'div', 'chud-first-move');
      controls.append(
        el(doc, 'strong', '', 'Moving your units'),
        el(doc, 'p', '', 'Left-click one unit or drag a box around several. Right-click the ground to send them there.')
      );
      briefRight.appendChild(controls);
    }
    if (this._mission && this._mission.index > 1) {
      const previous = getCampaignCommand(this._mission.commandId)?.missions[this._mission.index - 2];
      const message = previous && streetNews(previous.id, options.engine.getState().flags);
      if (message) {
        const note = el(doc, 'div', 'chud-first-move chud-street-note');
        note.append(el(doc, 'strong', '', message.speaker), el(doc, 'p', '', '“' + message.text + '”'));
        briefRight.appendChild(note);
      }
    }
    briefRight.appendChild(this._briefCpNote);

    briefBody.appendChild(briefLeft);
    briefBody.appendChild(briefRight);

    const briefFoot = el(doc, 'footer', 'chud-modal-foot');
    this.btnBriefingDesk = makeBtn(doc, 'bt chud-btn-desk', 'COMMAND DESK');
    this.btnDeploy = makeBtn(doc, 'bt pr chud-btn-deploy', 'DEPLOY');
    briefFoot.appendChild(this.btnBriefingDesk);
    briefFoot.appendChild(this.btnDeploy);
    bindRovingGroup(briefFoot, { itemSelector: 'button', orientation: 'horizontal', activateOnMove: false });

    this.briefingModal.appendChild(briefHead);
    this._pages = this._mission ? createBriefingPages(doc, this.briefingModal, briefBody, this._mission) : null;
    if (!this._pages) this.briefingModal.appendChild(briefBody);
    this.briefingModal.appendChild(briefFoot);
    this.briefingBackdrop.appendChild(this.briefingModal);

    // -----------------------------------------------------------------------
    // 4. Briefing Book Drawer (Orders, Addresses, Discoveries, Caption Log)
    // -----------------------------------------------------------------------
    this.bookDrawer = el(doc, 'aside', 'chud-book-drawer pl');
    this.bookDrawer.setAttribute('role', 'dialog');
    this.bookDrawer.setAttribute('aria-modal', 'false');
    this.bookDrawer.setAttribute('aria-label', 'Mission log');
    this.bookDrawer.hidden = true;

    const bookHead = el(doc, 'header', 'chud-book-head');
    bookHead.appendChild(el(doc, 'h2', 'chud-book-title', this._mission?.title ?? 'Mission log'));
    const bookHeadActions = el(doc, 'div', 'chud-book-head-actions');
    this.btnBookClose = makeBtn(doc, 'bt chud-book-close', 'CLOSE', 'Close mission log');
    bookHeadActions.appendChild(this.btnBookClose);
    bookHead.appendChild(bookHeadActions);

    const bookTablist = el(doc, 'div', 'chud-book-tabs');
    bookTablist.setAttribute('role', 'tablist');
    const views = this._buildMissionOverlays(bookTablist, doc, options, bookHead, mountTarget);
    this._bookTabButtons = views._bookTabButtons;
    this._bookTabPanels = views._bookTabPanels;
    this._fieldLog = views._fieldLog;
    this.btnBookSideJobAbandon = views.btnBookSideJobAbandon;
    this._bookBody = views._bookBody;
    this.defeatBackdrop = views.defeatBackdrop;
    this.defeatModal = views.defeatModal;
    this._defeatTitleEl = views._defeatTitleEl;
    this._defeatMissionEl = views._defeatMissionEl;
    this._defeatBadgeSlot = views._defeatBadgeSlot;
    this._defeatReasonEl = views._defeatReasonEl;
    this._defeatMetaEl = views._defeatMetaEl;
    this._defeatCpLabel = views._defeatCpLabel;
    this._defeatCpMeta = views._defeatCpMeta;
    this.btnRetryCheckpoint = views.btnRetryCheckpoint;
    this.btnFreshRestart = views.btnFreshRestart;
    this._defeatRecoveryEl = views._defeatRecoveryEl;
    this.btnDefeatDesk = views.btnDefeatDesk;
    this.debriefBackdrop = views.debriefBackdrop;
    this.debriefModal = views.debriefModal;
    this._debriefKicker = views._debriefKicker;
    this._debriefMissionEl = views._debriefMissionEl;
    this._debriefMetaEl = views._debriefMetaEl;
    this._debriefBody = views._debriefBody;
    this.btnDebriefDesk = views.btnDebriefDesk;
    this.btnDebriefReplay = views.btnDebriefReplay;
    this.btnDebriefProceed = views.btnDebriefProceed;
    this._onKeyDownBound = views._onKeyDownBound;

    this._lastViewModel = this._buildCurrentViewModel();
    if (options.startInBriefing !== false && this._engine.outcome === 'running') {
      this.openBriefing();
    } else if (this._engine.outcome === 'defeat') {
      this.openDefeat();
    } else if (this._engine.outcome === 'victory' && !this._options.deferDebrief) {
      this.openDebrief();
    } else {
      this._surface = 'live';
      this.sync();
    }
  }

  private _buildMissionOverlays(
    bookTablist: HTMLDivElement,
    doc: Document,
    options: CampaignHudControllerOptions,
    bookHead: HTMLElement,
    mountTarget: HTMLElement
  ) {
    bookTablist.setAttribute('aria-label', 'Mission log sections');

    const tabLabels: Readonly<Record<CampaignBookTabId, string>> = {
      orders: 'ORDERS',
      discoveries: 'REPORTS',
      log: 'RADIO',
    };
    const tabButtons = {} as Record<CampaignBookTabId, HTMLButtonElement>;
    const tabPanels = {} as Record<CampaignBookTabId, HTMLElement>;

    for (const tabId of BOOK_TAB_ORDER) {
      const btn = makeBtn(doc, 'bt chud-book-tab', tabLabels[tabId]);
      btn.id = `chud-tab-${tabId}`;
      btn.setAttribute('role', 'tab');
      btn.setAttribute('data-book-tab', tabId);
      btn.setAttribute('aria-controls', `chud-panel-${tabId}`);
      btn.setAttribute('aria-selected', tabId === this._bookTab ? 'true' : 'false');
      btn.addEventListener('click', () => this.selectBookTab(tabId));
      bookTablist.appendChild(btn);
      tabButtons[tabId] = btn;

      const panel = el(doc, 'div', `chud-book-panel chud-book-panel-${tabId}`);
      panel.id = `chud-panel-${tabId}`;
      panel.setAttribute('role', 'tabpanel');
      panel.setAttribute('aria-labelledby', btn.id);
      panel.hidden = tabId !== this._bookTab;
      tabPanels[tabId] = panel;
    }
    const _bookTabButtons = tabButtons;
    const _bookTabPanels = tabPanels;
    bindRovingGroup(bookTablist, {
      itemSelector: 'button',
      orientation: 'horizontal',
      activateOnMove: true,
      onActivate: (node) => {
        const nextTab = node.getAttribute('data-book-tab') as CampaignBookTabId | null;
        if (nextTab && BOOK_TAB_ORDER.includes(nextTab)) {
          this.selectBookTab(nextTab);
        }
      },
    });

    const _fieldLog = createCampaignFieldLog(doc, {
      panels: tabPanels,
      mission: this._mission,
      archive: options.onOpenArchive,
      play: options.playRecording,
      focus: options.onFocusLocation
        ? (coord) => {
            this.closeBriefingBook();
            options.onFocusLocation?.(coord);
          }
        : undefined,
    });
    const btnBookSideJobAbandon = _fieldLog.abandon;
    const bookBody = el(doc, 'div', 'chud-book-body');
    const _bookBody = bookBody;
    const { orders: ordersPanel, discoveries: discPanel, log: logPanel } = tabPanels;
    bookBody.appendChild(ordersPanel);
    bookBody.appendChild(discPanel);
    bookBody.appendChild(logPanel);

    this.bookDrawer.appendChild(bookHead);
    this.bookDrawer.appendChild(bookTablist);
    this.bookDrawer.appendChild(bookBody);

    // -----------------------------------------------------------------------
    // 5. Defeat / Retry Choice Modal (Checkpoint vs Fresh Mission Restart)
    // -----------------------------------------------------------------------
    const defeatBackdrop = el(doc, 'div', 'chud-modal-backdrop chud-defeat-backdrop');
    defeatBackdrop.hidden = true;
    const defeatModal = el(doc, 'section', 'chud-modal chud-defeat-modal pl');
    defeatModal.setAttribute('role', 'dialog');
    defeatModal.setAttribute('aria-modal', 'true');
    const homeVisit = Boolean(getCampaignHomeVisit(this._engine.scenarioId));
    defeatModal.setAttribute('aria-labelledby', 'chud-defeat-title');

    const defeatHead = el(doc, 'header', 'chud-modal-head');
    const defeatTitleCol = el(doc, 'div', 'chud-modal-title-col');
    const _defeatTitleEl = el(doc, 'h2', 'chud-modal-title');
    _defeatTitleEl.id = 'chud-defeat-title';
    defeatTitleCol.appendChild(_defeatTitleEl);
    const _defeatMissionEl = el(doc, 'div', 'chud-modal-sub');
    defeatTitleCol.appendChild(_defeatMissionEl);
    const _defeatBadgeSlot = el(doc, 'div', 'chud-head-badges');
    defeatHead.appendChild(defeatTitleCol);
    defeatHead.appendChild(_defeatBadgeSlot);

    const defeatBody = el(doc, 'div', 'chud-modal-body chud-defeat-body');
    const _defeatReasonEl = el(doc, 'p', 'chud-defeat-reason');
    const _defeatMetaEl = el(doc, 'div', 'chud-meta-row nm');

    const retryChoicesGrid = el(doc, 'div', 'chud-retry-grid');
    const cpCard = el(doc, 'div', 'chud-choice-card chud-choice-checkpoint');
    cpCard.appendChild(el(doc, 'div', 'lb chud-sec-lb', 'CHECKPOINT'));
    const _defeatCpLabel = el(doc, 'div', 'chud-choice-title');
    const _defeatCpMeta = el(doc, 'div', 'chud-choice-sub');
    const btnRetryCheckpoint = makeBtn(doc, 'bt pr chud-btn-checkpoint', 'RETRY CHECKPOINT');
    cpCard.appendChild(_defeatCpLabel);
    cpCard.appendChild(_defeatCpMeta);
    cpCard.appendChild(btnRetryCheckpoint);

    const freshCard = el(doc, 'div', 'chud-choice-card chud-choice-fresh');
    freshCard.appendChild(el(doc, 'div', 'lb chud-sec-lb', 'CLEAN START'));
    freshCard.appendChild(el(doc, 'div', 'chud-choice-title', homeVisit ? 'Restart visit' : 'Fresh Mission Restart'));
    freshCard.appendChild(el(doc, 'div', 'chud-choice-sub', 'Starts from opening position and clears checkpoints.'));
    const btnFreshRestart = makeBtn(doc, 'bt chud-btn-fresh', homeVisit ? 'RESTART VISIT' : 'FRESH MISSION RESTART');
    freshCard.appendChild(btnFreshRestart);

    retryChoicesGrid.appendChild(cpCard);
    retryChoicesGrid.appendChild(freshCard);

    const _defeatRecoveryEl = el(doc, 'p', 'chud-recovery-note');
    _defeatRecoveryEl.hidden = true;

    defeatBody.appendChild(_defeatReasonEl);
    defeatBody.appendChild(_defeatMetaEl);
    defeatBody.appendChild(retryChoicesGrid);
    defeatBody.appendChild(_defeatRecoveryEl);

    const defeatFoot = el(doc, 'footer', 'chud-modal-foot');
    const btnDefeatDesk = makeBtn(doc, 'bt chud-btn-desk', 'RETURN TO COMMAND DESK');
    defeatFoot.appendChild(btnDefeatDesk);

    defeatModal.appendChild(defeatHead);
    defeatModal.appendChild(defeatBody);
    defeatModal.appendChild(defeatFoot);
    defeatBackdrop.appendChild(defeatModal);
    bindRovingGroup(defeatModal, { itemSelector: 'button', orientation: 'both', activateOnMove: false });

    // -----------------------------------------------------------------------
    // 6. Chapter report or home visit outcome
    // -----------------------------------------------------------------------
    const debriefBackdrop = el(doc, 'div', 'chud-modal-backdrop chud-debrief-backdrop');
    debriefBackdrop.hidden = true;
    const debriefModal = el(doc, 'section', 'chud-modal chud-debrief-modal pl');
    debriefModal.setAttribute('role', 'dialog');
    debriefModal.setAttribute('aria-modal', 'true');
    debriefModal.setAttribute('aria-labelledby', 'chud-result-title');

    const debriefHead = el(doc, 'header', 'chud-modal-head');
    const _debriefKicker = el(doc, 'div', 'chud-result-kicker');
    const _debriefMissionEl = el(doc, 'h2', 'chud-modal-title');
    _debriefMissionEl.id = 'chud-result-title';
    const _debriefMetaEl = el(doc, 'div', 'chud-meta-row nm');
    debriefHead.append(_debriefKicker, _debriefMissionEl, _debriefMetaEl);

    const _debriefBody = el(doc, 'div', 'chud-modal-body chud-debrief-grid');

    const debriefFoot = el(doc, 'footer', 'chud-modal-foot');
    const btnDebriefDesk = makeBtn(doc, 'bt chud-btn-desk', 'COMMAND DESK');
    const btnDebriefReplay = makeBtn(doc, 'bt chud-btn-replay', homeVisit ? 'REPLAY VISIT' : 'REPLAY MISSION');
    const btnDebriefProceed = makeBtn(doc, 'bt pr chud-btn-proceed', 'PROCEED');
    debriefFoot.appendChild(btnDebriefDesk);
    if (options.onOpenArchive) {
      const btnDebriefArchive = makeBtn(doc, 'bt chud-btn-archive', 'STREET ARCHIVE');
      btnDebriefArchive.addEventListener('click', () => this._options.onOpenArchive?.());
      debriefFoot.appendChild(btnDebriefArchive);
    }
    debriefFoot.appendChild(btnDebriefReplay);
    debriefFoot.appendChild(btnDebriefProceed);
    bindRovingGroup(debriefFoot, { itemSelector: 'button', orientation: 'horizontal', activateOnMove: false });

    debriefModal.appendChild(debriefHead);
    debriefModal.appendChild(_debriefBody);
    debriefModal.appendChild(debriefFoot);
    debriefBackdrop.appendChild(debriefModal);

    // Mount all surfaces into root
    this.root.appendChild(this.liveRail);
    this.root.appendChild(this.captionStrip);
    this.root.appendChild(this.bookDrawer);
    this.root.appendChild(this.briefingBackdrop);
    this.root.appendChild(defeatBackdrop);
    this.root.appendChild(debriefBackdrop);

    if (mountTarget) {
      mountTarget.appendChild(this.root);
      mountTarget.appendChild(this.liveRegion);
    }

    // Wire button handlers
    this.btnDeploy.addEventListener('click', () => this.deploy());
    this.btnBriefingDesk.addEventListener('click', () => this._options.onReturnToDesk?.('briefing'));
    this.btnBookToggle.addEventListener('click', () => this.toggleBriefingBook());
    this.btnBookClose.addEventListener('click', () => this.closeBriefingBook());
    this.btnCaptionsToggle.addEventListener('click', () => this.toggleCaptions());
    this.btnSideJobAbandon.addEventListener('click', () => this.abandonSideJob());
    btnBookSideJobAbandon.addEventListener('click', () => this.abandonSideJob());
    btnRetryCheckpoint.addEventListener('click', () => this.retryCheckpoint());
    btnFreshRestart.addEventListener('click', () => this.freshRestart());
    btnDefeatDesk.addEventListener('click', () => this._options.onReturnToDesk?.('defeat'));
    btnDebriefProceed.addEventListener('click', () => this._options.onProceed?.());
    btnDebriefReplay.addEventListener('click', () => {
      if (this._options.onReplay) {
        this._options.onReplay();
      } else {
        this.freshRestart();
      }
    });
    btnDebriefDesk.addEventListener('click', () => this._options.onReturnToDesk?.('debrief'));

    // Subscribe to scenario engine & broadcast player events
    this._unsubEngine = this._engine.subscribeRuntimeEvents((evt) => {
      if (evt.kind === 'outcome.resolved') {
        if (evt.payload.outcome === 'defeat') {
          this.openDefeat();
        } else if (!this._options.deferDebrief) {
          this.openDebrief();
        }
        return;
      }
      if (
        evt.kind === 'discovery.recorded' ||
        evt.kind === 'checkpoint.requested' ||
        evt.kind === 'timer.warning' ||
        evt.kind === 'timer.expired'
      ) {
        this.sync();
      }
    });

    if (this._broadcastPlayer) {
      this._unsubBroadcast = this._broadcastPlayer.subscribe((evt) => {
        if (evt.kind === 'briefing.recorded' || evt.kind === 'playback.skipped' || evt.kind === 'playback.completed') {
          this.sync();
        }
      });
    }

    const _onKeyDownBound = (raw: Event) => this._handleKeyDown(raw);
    this.root.addEventListener('keydown', _onKeyDownBound);
    doc.addEventListener('keydown', _onKeyDownBound);
    return {
      _bookTabButtons,
      _bookTabPanels,
      _fieldLog,
      btnBookSideJobAbandon,
      _bookBody,
      defeatBackdrop,
      defeatModal,
      _defeatTitleEl,
      _defeatMissionEl,
      _defeatBadgeSlot,
      _defeatReasonEl,
      _defeatMetaEl,
      _defeatCpLabel,
      _defeatCpMeta,
      btnRetryCheckpoint,
      btnFreshRestart,
      _defeatRecoveryEl,
      btnDefeatDesk,
      debriefBackdrop,
      debriefModal,
      _debriefKicker,
      _debriefMissionEl,
      _debriefMetaEl,
      _debriefBody,
      btnDebriefDesk,
      btnDebriefReplay,
      btnDebriefProceed,
      _onKeyDownBound,
    };
  }

  get surface(): CampaignHudSurface {
    return this._surface;
  }

  get briefingBookOpen(): boolean {
    return this._bookOpen;
  }

  get activeBookTab(): CampaignBookTabId {
    return this._bookTab;
  }

  get viewModel(): CampaignHudViewModel {
    return this._lastViewModel;
  }

  setReducedMotion(enabled: boolean): void {
    this._reducedMotion = Boolean(enabled);
    this.sync();
  }

  setShowCaptionsToggle(visible: boolean): void {
    this.btnCaptionsToggle.hidden = !visible;
  }

  toggleCaptions(force?: boolean, silent = false): boolean {
    const next = force !== undefined ? Boolean(force) : !this._captionsEnabled;
    const changed = next !== this._captionsEnabled;
    this._captionsEnabled = next;
    this.sync();
    if (changed && !silent) {
      this._options.onCaptionsToggle?.(this._captionsEnabled);
    }
    return this._captionsEnabled;
  }

  openBriefing(): void {
    this._captureModalReturnFocus();
    this._bookOpen = false;
    this._surface = 'briefing';
    this._engine.setBriefingPaused(true, 'campaign_hud:briefing');
    this.sync();
    focusFirstInteractive(this.briefingModal, '.chud-btn-deploy');
    const { chapterLabel, missionTitle } = this._lastViewModel.briefing;
    this._announce(`${chapterLabel}. ${missionTitle}.`);
  }

  deploy(): void {
    if (this._surface === 'briefing') {
      this._surface = 'live';
    }
    this._engine.setBriefingPaused(false, 'campaign_hud:deploy');
    this.sync();
    this._restoreModalFocus(this.btnBookToggle);
    this._announce(`Deployed: ${this._lastViewModel.live.missionTitle}.`);
    this._options.onDeploy?.();
  }

  openBriefingBook(tab?: CampaignBookTabId): void {
    if (tab && BOOK_TAB_ORDER.includes(tab)) {
      this._bookTab = tab;
    }
    if (!this._bookOpen) {
      const cur = this._doc.activeElement as HTMLElement | null;
      this._prevFocusBeforeBook = cur ?? this.btnBookToggle;
    }
    this._bookOpen = true;
    this.sync();
    this._bookTabButtons[this._bookTab]?.focus?.();
  }

  closeBriefingBook(): void {
    if (!this._bookOpen) return;
    this._bookOpen = false;
    this.sync();
    const restore = this._prevFocusBeforeBook ?? this.btnBookToggle;
    this._prevFocusBeforeBook = null;
    if (restore && !isElementHidden(restore, this.root)) {
      restore.focus?.();
    } else {
      this.btnBookToggle.focus?.();
    }
  }

  toggleBriefingBook(force?: boolean): boolean {
    const next = force !== undefined ? Boolean(force) : !this._bookOpen;
    if (next) this.openBriefingBook();
    else this.closeBriefingBook();
    return this._bookOpen;
  }

  selectBookTab(tabId: CampaignBookTabId): void {
    if (!BOOK_TAB_ORDER.includes(tabId)) return;
    this._bookTab = tabId;
    this._bookBody.scrollTop = 0;
    this.sync();
  }

  abandonSideJob(sideJobId?: string): boolean {
    const targetId = sideJobId ?? this._activeSideJobId;
    if (!targetId) return false;
    const abandoned = this._engine.abandonSideJob(targetId, 'cancelled');
    if (abandoned) {
      this._options.onAbandonSideJob?.(targetId);
      this.sync();
      this._announce('Side job abandoned.');
    }
    return abandoned;
  }

  openDefeat(): void {
    this._captureModalReturnFocus();
    this._bookOpen = false;
    this._surface = 'defeat';
    this.sync();
    const preferred = this._lastViewModel.defeat.hasCheckpoint ? '.chud-btn-checkpoint' : '.chud-btn-fresh';
    focusFirstInteractive(this.defeatModal, preferred);
    this._announce(`${this._lastViewModel.defeat.title}. ${this._lastViewModel.defeat.reasonText}`);
  }

  retryCheckpoint(checkpointId?: string): boolean {
    const targetId = checkpointId ?? this._latestCheckpointId;
    if (!targetId) return false;
    const ok = this._engine.retryFromCheckpoint(targetId, this._sim);
    if (!ok) return false;
    this._surface = 'live';
    this._bookOpen = false;
    this.sync();
    this._restoreModalFocus(this.btnBookToggle);
    this._announce('Restored last checkpoint.');
    this._options.onRetryCheckpoint?.(targetId);
    return true;
  }

  freshRestart(): void {
    this._engine.cleanRestart({ clearPaidRewards: false }, this._sim);
    this._retainedCaptions.clear();
    this._bookOpen = false;
    if (this._options.reopenBriefingOnFreshRestart) {
      this.openBriefing();
    } else {
      this._surface = 'live';
      this.sync();
      this._restoreModalFocus(this.btnBookToggle);
    }
    this._announce(getCampaignHomeVisit(this._engine.scenarioId) ? 'Visit restarted.' : 'Mission restarted.');
    this._options.onFreshRestart?.();
  }

  openDebrief(): void {
    this._captureModalReturnFocus();
    this._bookOpen = false;
    this._surface = 'debrief';
    this._debriefBody.scrollTop = 0;
    this.sync();
    focusFirstInteractive(this.debriefModal, '.chud-btn-proceed');
    const { title, missionTitle, visitOutcome } = this._lastViewModel.debrief;
    const result = visitOutcome ? ` ${VISIT_RESULTS[visitOutcome.status]}. ${visitOutcome.choice ?? ''}` : '';
    this._announce(`${title}. ${missionTitle}.${result}`);
  }

  sync(overrides?: CampaignHudSyncOverrides): CampaignHudViewModel {
    if (overrides) {
      if ('hudObservation' in overrides) this._hudObservation = overrides.hudObservation;
      if ('captionObservation' in overrides) this._captionObservation = overrides.captionObservation;
      if ('knowledgeContext' in overrides) this._knowledgeContext = overrides.knowledgeContext ?? null;
      if ('broadcastBriefings' in overrides) this._extraBroadcastBriefings = overrides.broadcastBriefings ?? [];
      if ('newlyGrantedPlans' in overrides) this._newlyGrantedPlans = overrides.newlyGrantedPlans ?? null;
      if ('rosterView' in overrides) this._rosterView = overrides.rosterView ?? null;
      if ('nextMissionTitle' in overrides) this._nextMissionTitle = overrides.nextMissionTitle ?? null;
    }

    // Auto-transition to defeat/debrief if outcome resolved externally before sync.
    if (this._engine.outcome === 'defeat' && this._surface !== 'defeat') {
      this._surface = 'defeat';
      this._bookOpen = false;
    } else if (this._engine.outcome === 'victory' && this._surface !== 'debrief' && !this._options.deferDebrief) {
      this._surface = 'debrief';
      this._bookOpen = false;
    }

    const vm = this._buildCurrentViewModel();
    this._lastViewModel = vm;
    this._activeSideJobId = vm.live.sideJob?.canAbandon ? vm.live.sideJob.id : null;
    this._latestCheckpointId = vm.defeat.checkpoint?.id ?? null;

    // Retain gated captions seen during this attempt for the Briefing Book audio log.
    for (const c of vm.captions) {
      this._retainedCaptions.set(c.id, c);
    }

    this._renderAll(vm);
    return vm;
  }

  dispose(): void {
    this._fieldLog.stopRadio();
    this._unsubEngine?.();
    this._unsubEngine = null;
    this._unsubBroadcast?.();
    this._unsubBroadcast = null;
    this.root.removeEventListener('keydown', this._onKeyDownBound);
    this._doc.removeEventListener('keydown', this._onKeyDownBound);
    this.root.remove();
    this.liveRegion.remove();
  }

  private _collectBroadcastBriefings(): readonly BroadcastBriefingRecord[] {
    const merged: BroadcastBriefingRecord[] = [];
    const seen = new Set<string>();
    const addList = (list: readonly BroadcastBriefingRecord[]) => {
      for (const rec of list) {
        const key = `${rec.broadcastId}:${rec.commandId}`;
        if (seen.has(key)) continue;
        seen.add(key);
        merged.push(rec);
      }
    };
    if (this._broadcastPlayer) {
      addList(this._broadcastPlayer.getBriefingBook());
    }
    addList(this._extraBroadcastBriefings);
    return merged;
  }

  private _buildCurrentViewModel(): CampaignHudViewModel {
    return buildCampaignHudViewModel({
      engine: this._engine,
      mission: this._mission,
      hudObservation: this._hudObservation,
      captionObservation: this._captionObservation,
      knowledgeContext: this._knowledgeContext,
      broadcastBriefings: this._collectBroadcastBriefings(),
      stakes: this._options.stakes,
      irreversibleLosses: this._options.irreversibleLosses,
      briefingAddresses: this._options.briefingAddresses,
      newlyGrantedPlans: this._newlyGrantedPlans,
      isReplay: this._options.isReplay,
      wasAlreadyCompleted: this._options.wasAlreadyCompleted,
      nextMissionTitle: this._nextMissionTitle,
      rosterView: this._rosterView,
      surface: this._surface,
      briefingBookOpen: this._bookOpen,
      captionsEnabled: this._captionsEnabled,
    });
  }

  private _announce(text: string): void {
    this.liveRegion.textContent = text;
  }

  private _captureModalReturnFocus(): void {
    if (this._surface === 'live' || this._surface === 'hidden') {
      const cur = this._doc.activeElement as HTMLElement | null;
      this._prevFocusBeforeModal = cur;
    }
  }

  private _restoreModalFocus(fallback: HTMLElement): void {
    const target = this._prevFocusBeforeModal;
    this._prevFocusBeforeModal = null;
    if (target && !isElementHidden(target, this.root) && !isElementDisabled(target)) {
      target.focus?.();
    } else {
      fallback.focus?.();
    }
  }

  private _getActiveModalElement(): HTMLElement | null {
    if (this._surface === 'briefing') return this.briefingModal;
    if (this._surface === 'defeat') return this.defeatModal;
    if (this._surface === 'debrief') return this.debriefModal;
    return null;
  }

  private _handleKeyDown(raw: Event): void {
    if (this._handledKeyEvents.has(raw)) return;
    this._handledKeyEvents.add(raw);
    const e = raw as KeyboardEvent;
    const key = e.key;
    if (this._options.deferDebrief && this._engine.outcome === 'victory' && this._surface !== 'debrief') return;

    if (this._doc.querySelector?.('.campaign-archive-drawer:not([hidden])')) return;
    const activeModal = this._getActiveModalElement();
    if (activeModal) {
      if (key === 'Tab') {
        trapTabFocus(e, activeModal, this._doc);
        return;
      }
      if (this._surface === 'debrief' && (key === 'PageDown' || key === 'PageUp')) {
        e.preventDefault();
        this._debriefBody.scrollTop += this._debriefBody.clientHeight * (key === 'PageDown' ? 0.9 : -0.9);
        return;
      }
      if (key === 'Escape') {
        e.preventDefault();
        if (this._surface === 'briefing') {
          if (!this._pages?.back()) this.deploy();
        } else if (this._surface === 'defeat') {
          this.btnDefeatDesk.focus?.();
        } else if (this._surface === 'debrief') {
          (this.btnDebriefDesk.hidden ? this.btnDebriefProceed : this.btnDebriefDesk).focus?.();
        }
      }
      return;
    }

    if (this._bookOpen) {
      if (key === 'Escape') {
        e.preventDefault();
        this.closeBriefingBook();
        return;
      }
      if (key === 'Tab') {
        trapTabFocus(e, this.bookDrawer, this._doc);
        return;
      }
    }

    if (this._surface === 'live' && (key === 'b' || key === 'B') && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const targetTag = String((e.target as HTMLElement | null)?.tagName || '').toUpperCase();
      if (targetTag === 'INPUT' || targetTag === 'TEXTAREA' || targetTag === 'SELECT') return;
      e.preventDefault();
      this.toggleBriefingBook();
    }
  }

  private _lastRail = '';
  private _lastBook = '';
  private _lastCaptions = '';
  private _lastDebrief = '';
  private _renderAll(vm: CampaignHudViewModel): void {
    this.root.classList.toggle('is-reduced-motion', this._reducedMotion);
    this.root.setAttribute('data-reduced-motion', this._reducedMotion ? 'true' : 'false');
    this.root.setAttribute('data-surface', vm.surface);
    this.root.setAttribute('data-book-open', vm.briefingBookOpen ? 'true' : 'false');

    const showLive = vm.surface === 'live';
    this.liveRail.hidden = !showLive;
    this.briefingBackdrop.hidden = vm.surface !== 'briefing';
    this.defeatBackdrop.hidden = vm.surface !== 'defeat';
    this.debriefBackdrop.hidden = vm.surface !== 'debrief';
    this.bookDrawer.hidden = !vm.briefingBookOpen || vm.surface !== 'live';
    if (this.bookDrawer.hidden || this._bookTab !== 'log') this._fieldLog.stopRadio();

    this.btnBookToggle.setAttribute('aria-expanded', vm.briefingBookOpen ? 'true' : 'false');
    this.btnCaptionsToggle.setAttribute('aria-pressed', vm.captionsEnabled ? 'true' : 'false');

    if (showLive) {
      const current = JSON.stringify(vm.live);
      if (current !== this._lastRail) {
        this._renderLiveHud(vm);
        this._lastRail = current;
      }
      const book = JSON.stringify([
        this._bookTab,
        vm.briefing,
        vm.live.sideJob,
        vm.discoveries,
        this._retainedCaptions.size,
        vm.captions,
      ]);
      if (book !== this._lastBook) {
        this._renderBookDrawer(vm);
        this._lastBook = book;
      }
    }
    // Rebuilding an unchanged live region makes assistive readers repeat it.
    const captions = showLive && vm.captionsEnabled ? JSON.stringify(vm.captions) : '';
    if (captions !== this._lastCaptions) {
      this._renderCaptions(vm);
      this._lastCaptions = captions;
    }
    if (vm.surface === 'briefing') {
      const key = JSON.stringify(vm.briefing);
      if (this._lastBrief !== key) {
        this._lastBrief = key;
        this._renderBriefingModal(vm.briefing);
      }
    }
    if (vm.surface === 'defeat') this._renderDefeatModal(vm.defeat);
    if (vm.surface === 'debrief') {
      const key = JSON.stringify(vm.debrief);
      if (this._lastDebrief !== key) {
        this._lastDebrief = key;
        this._renderDebriefModal(vm.debrief);
      }
    } else {
      this._lastDebrief = '';
    }
  }

  private _renderLiveHud(vm: CampaignHudViewModel): void {
    const doc = this._doc;
    const { live } = vm;

    this._liveTitleEl.textContent = live.missionTitle;
    this.liveRail.classList.toggle('is-home', Boolean(getCampaignHomeVisit(this._engine.scenarioId)));
    this._liveStatusSlot.replaceChildren(createBadgeNode(doc, live.statusBadge));
    this._liveDetachmentChip.hidden = !live.detachmentOnly;

    // The book owns the complete sequence. The battlefield only needs current work.
    const current = live.objectives.filter((o) => o.status === 'active' || o.status === 'failed');
    const shown = current.length ? current : live.objectives.filter((o) => o.status === 'pending').slice(0, 1);
    this._liveObjList.replaceChildren(
      ...shown.map((o) => {
        const row = createObjectiveRowNode(doc, o, true);
        if (o.cabRoute) row.appendChild(namedPlaces(doc, o.cabRoute, this._options.onFocusLocation));
        return row;
      })
    );

    // Timers (only active/non-dormant)
    this._liveTimerList.hidden = live.timers.length === 0;
    this._liveTimerList.replaceChildren(
      ...live.timers.map((t) => {
        const li = el(doc, 'li', `chud-timer-row is-${t.status}`);
        li.setAttribute('data-timer-id', t.id);
        li.appendChild(createBadgeNode(doc, t.badge));
        li.appendChild(el(doc, 'span', 'chud-timer-label', t.label));
        li.appendChild(el(doc, 'span', 'chud-timer-clock nm', t.clockText));
        if (t.irreversibleBadge) li.appendChild(createBadgeNode(doc, t.irreversibleBadge, 'chud-irrev-chip'));
        return li;
      })
    );

    // Holds (only non-idle)
    this._liveHoldList.hidden = live.holds.length === 0;
    this._liveHoldList.replaceChildren(
      ...live.holds.map((h) => {
        const li = el(doc, 'li', `chud-hold-row is-${h.status}`);
        li.setAttribute('data-hold-id', h.id);
        li.appendChild(createBadgeNode(doc, h.badge));
        li.appendChild(el(doc, 'span', 'chud-hold-label', h.label));
        li.appendChild(el(doc, 'span', 'chud-count nm', h.percentText));
        li.appendChild(el(doc, 'span', 'chud-coord nm', 'Map ' + h.coord));
        return li;
      })
    );

    // Concise delivery & witness markers (strictly FoW-projected)
    const markers = live.deliveryMarkers.filter((m) => m.category !== 'survey' && m.category !== 'dispatch');
    this._liveMarkerList.hidden = markers.length === 0;
    this._liveMarkerList.replaceChildren(
      ...markers.map((m) => {
        const li = el(doc, 'li', `chud-marker-row is-${m.category}`);
        li.setAttribute('data-marker-id', m.id);
        li.setAttribute('data-tier', m.tier);
        li.appendChild(createBadgeNode(doc, m.badge));
        li.appendChild(el(doc, 'span', 'chud-marker-label', m.label));
        if (m.coord) li.appendChild(el(doc, 'span', 'chud-coord nm', 'Map ' + m.coord));
        return li;
      })
    );

    // A changing mission clock must not steal focus from the place links.
    const sj = live.sideJob;
    const jobKey = JSON.stringify(sj);
    if (this._lastSideJob !== jobKey) {
      this._lastSideJob = jobKey;
      this._liveSideJobBox.hidden = !sj;
      if (sj) {
        this._liveSideJobBox.setAttribute('data-sidejob-status', sj.status);
        this._liveSideJobBadgeSlot.replaceChildren(createBadgeNode(doc, sj.badge));
        this._liveSideJobTitle.textContent = sj.title;
        this._liveSideJobDetails.replaceChildren(jobDetails(doc, sj.report, this._options.onFocusLocation));
        this.btnSideJobAbandon.hidden = !sj.canAbandon;
        this.btnSideJobAbandon.disabled = !sj.canAbandon;
      }
    }

    this._liveDiscSlot.hidden = !live.discoveryCountBadge;
    if (live.discoveryCountBadge) {
      const reports = makeBtn(doc, 'bt field-reports-link', live.discoveryCountBadge.label);
      reports.addEventListener('click', () => this.openBriefingBook('discoveries'));
      this._liveDiscSlot.replaceChildren(reports);
    }
  }

  private _renderCaptions(vm: CampaignHudViewModel): void {
    const doc = this._doc;
    const recent = vm.captions.slice(-MAX_LIVE_CAPTIONS);
    const visible = vm.surface === 'live' && vm.captionsEnabled && recent.length > 0;
    this.captionStrip.hidden = !visible;
    if (!visible) {
      this._captionList.replaceChildren();
      return;
    }
    this._captionList.replaceChildren(...recent.map((c) => createCaptionEntryNode(doc, c)));
  }

  private _renderIrreversibleLossList(
    target: HTMLUListElement,
    losses: CampaignBriefingView['irreversibleLosses']
  ): void {
    const doc = this._doc;
    if (losses.length === 0) {
      target.replaceChildren();
      return;
    }
    target.replaceChildren(
      ...losses.map((loss) => {
        const li = el(doc, 'li', 'chud-loss-row');
        li.setAttribute('data-loss-id', loss.id);
        li.setAttribute('data-loss-kind', loss.kind);

        const body = el(doc, 'div', 'chud-loss-body');
        body.appendChild(el(doc, 'strong', 'chud-loss-name', loss.name));
        body.appendChild(el(doc, 'span', 'chud-loss-detail', loss.detail));
        li.appendChild(body);

        return li;
      })
    );
  }

  private _renderDiscoveryList(target: HTMLUListElement, list: readonly CampaignDiscoveryLogEntry[]): void {
    const doc = this._doc;
    target.replaceChildren(
      ...list.map((d) => {
        const li = el(doc, 'li', 'chud-disc-row');
        li.setAttribute('data-discovery-id', d.id);
        li.appendChild(createBadgeNode(doc, d.badge));
        const body = el(doc, 'div', 'chud-disc-body');
        body.appendChild(el(doc, 'strong', 'chud-disc-title', d.title));
        body.appendChild(el(doc, 'span', 'chud-disc-summary', d.summary));
        if (d.witnessLabel) {
          body.appendChild(el(doc, 'span', 'chud-disc-witness', `Witness: ${d.witnessLabel}`));
        }
        li.appendChild(body);
        if (d.coord) li.appendChild(el(doc, 'span', 'chud-coord nm', 'Map ' + d.coord));
        return li;
      })
    );
  }

  private _renderBriefingModal(brief: CampaignBriefingView): void {
    const doc = this._doc;
    this._briefChapterEl.textContent = `${brief.commandName} · ${brief.chapterLabel}`;
    this._briefTitleEl.textContent = brief.missionTitle;
    this._briefLocEl.textContent = brief.locationLabel;

    const headBadges: HTMLElement[] = [createBadgeNode(doc, brief.difficultyBadge)];
    if (brief.detachmentOnly && this._mission) {
      headBadges.push(createBadgeNode(doc, makeBadge('◇', 'DETACHMENT', 'neutral', 'hollow_diamond')));
    }
    this._briefBadgesSlot.replaceChildren(...headBadges);

    this._briefOrderEl.hidden = !this._options.transmission && brief.objectives.length > 0;
    this._briefOrderEl.textContent = this._options.transmission ? `“${this._options.transmission.text}”` : brief.order;
    this._briefStakesEl.textContent = brief.stakes;
    this._briefStakesEl.hidden = brief.stakes === brief.order;
    this._renderIrreversibleLossList(this._briefLossesList, brief.irreversibleLosses);
    this._briefObjList.replaceChildren(
      ...brief.objectives.map((o) => createObjectiveRowNode(doc, this._pages ? { ...o, coord: null } : o, false))
    );
    this._pages?.update(brief, this._briefObjList);

    this._briefCpNote.hidden = !brief.checkpointNote;
    this._briefCpNote.textContent = brief.checkpointNote ?? '';
  }

  private _renderBookDrawer(vm: CampaignHudViewModel): void {
    for (const tabId of BOOK_TAB_ORDER) {
      const selected = tabId === this._bookTab;
      const btn = this._bookTabButtons[tabId];
      btn.setAttribute('aria-selected', selected ? 'true' : 'false');
      btn.classList.toggle('on', selected);
      this._bookTabPanels[tabId].hidden = !selected;
    }
    const tablist = this._bookTabButtons.orders.parentElement;
    if (tablist) {
      syncRovingTabindex(tablist, 'button', (node) => node.getAttribute('aria-selected') === 'true');
    }

    this._fieldLog.render(vm, this._retainedCaptions);
  }

  private _renderDefeatModal(defeat: CampaignDefeatView): void {
    const doc = this._doc;
    this._defeatTitleEl.textContent = defeat.title;
    this._defeatBadgeSlot.replaceChildren(createBadgeNode(doc, defeat.badge));
    this._defeatMissionEl.textContent = defeat.missionTitle;
    this._defeatReasonEl.textContent = defeat.reasonText;
    this._defeatMetaEl.textContent = `${defeat.attemptText} · ${defeat.elapsedText}`;

    if (defeat.checkpoint) {
      this._defeatCpLabel.textContent = defeat.checkpoint.label;
      const favorSuffix =
        defeat.checkpoint.paidFavorCount > 0 ? ` · ${defeat.checkpoint.paidFavorCount} one-time favor locked` : '';
      this._defeatCpMeta.textContent = `Saved at ${defeat.checkpoint.savedAtText}${favorSuffix}`;
      this.btnRetryCheckpoint.disabled = false;
      this.btnRetryCheckpoint.classList.add('pr');
      this.btnFreshRestart.classList.remove('pr');
    } else {
      this._defeatCpLabel.textContent = 'No Checkpoint Saved';
      this._defeatCpMeta.textContent = 'Unavailable before first milestone.';
      this.btnRetryCheckpoint.disabled = true;
      this.btnRetryCheckpoint.classList.remove('pr');
      this.btnFreshRestart.classList.add('pr');
    }

    this._defeatRecoveryEl.hidden = !defeat.recoveryNotes;
    this._defeatRecoveryEl.textContent = defeat.recoveryNotes ?? '';
  }

  private _renderDebriefModal(debrief: CampaignDebriefView): void {
    const doc = this._doc;
    const visit = debrief.visitOutcome;
    this._debriefKicker.textContent = this._mission
      ? `Chapter ${this._mission.index} · ${debrief.title}`
      : debrief.title;
    this._debriefMissionEl.textContent = debrief.missionTitle;
    this._debriefMetaEl.hidden = Boolean(visit);
    this._debriefMetaEl.textContent = visit
      ? ''
      : `${debrief.difficultyBadge.label} · ${debrief.elapsedText} · ${debrief.attemptText}`;
    this.btnDebriefDesk.hidden = Boolean(visit && this._options.isReplay);
    this.btnDebriefProceed.textContent = debrief.proceedLabel;
    this._debriefBody.replaceChildren();

    if (visit) {
      const outcome = el(doc, 'section', 'chud-visit-outcome');
      outcome.appendChild(el(doc, 'h3', 'chud-result-label', VISIT_RESULTS[visit.status]));
      if (visit.choice) outcome.appendChild(el(doc, 'strong', 'chud-visit-choice', visit.choice));
      if (visit.story) outcome.appendChild(el(doc, 'p', 'chud-visit-story', visit.story));
      if (visit.status === 'replay') {
        outcome.appendChild(el(doc, 'p', 'chud-result-note', 'Your original choice and favors are unchanged.'));
      }
      this._debriefBody.appendChild(outcome);
      for (const benefit of visit.benefits) {
        const chapter = el(doc, 'section', 'chud-favor-chapter');
        chapter.appendChild(el(doc, 'h3', 'chud-favor-target', benefit.chapter));
        if (benefit.supplies) {
          chapter.appendChild(el(doc, 'strong', 'chud-favor-supplies', `At deployment · ${benefit.supplies}`));
        } else {
          chapter.appendChild(el(doc, 'span', 'chud-favor-supplies', 'Story only'));
        }
        if (benefit.details.length) {
          const details = el(doc, 'ul', 'chud-favor-details');
          for (const detail of benefit.details) details.appendChild(el(doc, 'li', '', detail));
          chapter.appendChild(details);
        }
        this._debriefBody.appendChild(chapter);
      }
      return;
    }

    if (this._mission && this._engine.outcome === 'victory') {
      this._debriefBody.appendChild(el(doc, 'p', 'chud-closing-scene', chapterEnding(this._mission)));
    }

    const section = (title: string) => {
      const block = el(doc, 'section', 'chud-result-section');
      block.appendChild(el(doc, 'h3', 'chud-result-label', title));
      this._debriefBody.appendChild(block);
      return block;
    };
    const cab = debrief.objectives.find((o) => o.id === 'ironbloom-08:shear-third-rod' && o.status === 'completed');
    if (cab) section('The old cab').appendChild(el(doc, 'strong', '', cab.title));
    const completed = debrief.objectives.filter((o) => o.status === 'completed' && o !== cab);
    if (completed.length) {
      const list = el(doc, 'ul', 'chud-list chud-result-orders');
      for (const order of completed) list.appendChild(el(doc, 'li', '', order.title));
      section('Completed orders').appendChild(list);
    }
    const sj = debrief.sideJobOutcome;
    if (sj) {
      const status = { completed: 'completed', abandoned: 'abandoned', active: 'unfinished', available: 'skipped' };
      const sideJob = section(`Side street · ${status[sj.status]}`);
      sideJob.appendChild(el(doc, 'strong', 'chud-debrief-sj-title', sj.title));
      sideJob.appendChild(jobDetails(doc, sj.report));
    }
    if (debrief.discoveries.length) {
      const reports = el(doc, 'ul', 'chud-list chud-disc-list');
      this._renderDiscoveryList(reports, debrief.discoveries);
      section('Field reports').appendChild(reports);
    }
    if (debrief.earnedPlans.length) {
      const list = el(doc, 'ul', 'chud-list chud-plans-list');
      const groups = new Map<string, HTMLElement>();
      for (const plan of debrief.earnedPlans) {
        let names = groups.get(plan.category);
        if (!names) {
          const row = el(doc, 'li', 'chud-plan-row');
          names = el(doc, 'div', 'chud-plan-names');
          row.append(createBadgeNode(doc, plan.badge), names);
          list.appendChild(row);
          groups.set(plan.category, names);
        }
        names.appendChild(el(doc, 'span', 'chud-plan-name', plan.name, { 'data-plan-id': plan.id }));
      }
      section('New chapter plans').appendChild(list);
    }
    if (debrief.earnedPlansNote) {
      this._debriefBody.appendChild(el(doc, 'p', 'chud-result-note', debrief.earnedPlansNote));
    }
  }
}

export function createCampaignHudController(options: CampaignHudControllerOptions): CampaignHudController {
  return new CampaignHudController(options);
}
