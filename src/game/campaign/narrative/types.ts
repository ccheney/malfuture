/**
 * Canonical types and pure deterministic constructors for the campaign
 * script register, continuity rules, cast/witness audit, and author-note
 * isolation boundary (Issue #327).
 *
 * Browser-safe and simulation-pure: no DOM, storage, clock, RNG, fs, or UI imports.
 */

export const CAMPAIGN_COMMAND_IDS = ['ironbloom', 'glassbone', 'chitin', 'aurelia', 'rustborn'] as const;
export type CampaignCommandId = (typeof CAMPAIGN_COMMAND_IDS)[number];

export const CAMPAIGN_MISSION_NUMBERS = ['01', '02', '03', '04', '05', '06', '07', '08', '09'] as const;
export type CampaignMissionNumber = (typeof CAMPAIGN_MISSION_NUMBERS)[number];
export type CampaignMissionId = `${CampaignCommandId}-${CampaignMissionNumber}`;

export type CampaignHomeId = `${CampaignCommandId}-home`;
export const CAMPAIGN_HOME_VISIT_NUMBERS = ['1', '2', '3'] as const;
export type CampaignHomeVisitNumber = (typeof CAMPAIGN_HOME_VISIT_NUMBERS)[number];
export type CampaignHomeVisitId = `${CampaignCommandId}-visit-${CampaignHomeVisitNumber}`;

export const CAMPAIGN_BROADCAST_IDS = [
  'opening-film',
  'broadcast-1-missing-note',
  'broadcast-2-after-four',
  'broadcast-3-public-hearing',
] as const;
export type CampaignBroadcastId = (typeof CAMPAIGN_BROADCAST_IDS)[number];

export const CAMPAIGN_ENDING_ID = 'the-fracture-last-lift' as const;
export type CampaignEndingId = typeof CAMPAIGN_ENDING_ID;

export type CampaignChapterId =
  | CampaignBroadcastId
  | CampaignMissionId
  | CampaignHomeId
  | CampaignHomeVisitId
  | CampaignEndingId;

export const CAMPAIGN_CALENDAR_DAYS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] as const;
export type CampaignCalendarDay = (typeof CAMPAIGN_CALENDAR_DAYS)[number];
export type NarrativeDaySlot = 0 | CampaignCalendarDay | 'post-fracture';

export type NarrativeAudience = 'player' | 'author_only';

export type SpoilerGate = 'none' | 'day_10_hearing' | 'day_12_relay' | 'post_fracture' | 'author_only';

export const TRACKED_CONTINUITY_ANCHOR_IDS = [
  'ticket',
  'blueSquare',
  'officePrint',
  'spareRing',
  'tractorCount',
  'tenPassengerOutcomes',
] as const;
export type TrackedContinuityAnchorId = (typeof TRACKED_CONTINUITY_ANCHOR_IDS)[number];

export interface SourcePassageRef {
  readonly file: string;
  readonly section: string;
  readonly lineRange?: readonly [number, number];
}

export type WitnessChannelRule =
  | 'opening_film'
  | 'public_frequency'
  | 'allied_vision'
  | 'direct_contact'
  | 'shared_command_channel'
  | 'home_visit'
  | 'archive_discovery';

export interface KnowledgePrerequisite {
  readonly id: string;
  readonly minDay: NarrativeDaySlot;
  readonly description: string;
  readonly witnessRule: WitnessChannelRule;
  readonly requiredFlags?: readonly string[];
  readonly excludedFlags?: readonly string[];
}

export type ScriptVariantScope = 'local_choice' | 'command_perspective' | 'witness_state';

export interface ScriptVariant {
  readonly id: string;
  readonly conditionKey: string;
  readonly speakerId: string;
  readonly listenerId: string;
  readonly location: string;
  readonly knowledgePrerequisite: KnowledgePrerequisite;
  readonly subtitle: string;
  readonly source: SourcePassageRef;
  readonly scope: ScriptVariantScope;
  readonly deliveryNote?: string;
  readonly audience: 'player';
  readonly availableToPlayers: true;
}

export type ScriptEntryKind =
  | 'opening_film'
  | 'public_broadcast'
  | 'briefing'
  | 'field_exchange'
  | 'side_street'
  | 'home_visit'
  | 'handoff'
  | 'white_line'
  | 'last_lift'
  | 'epilogue';

export interface ScriptEntry {
  readonly id: string;
  readonly chapterId: CampaignChapterId;
  readonly command: CampaignCommandId | 'shared';
  readonly day: NarrativeDaySlot;
  readonly filmTimestamp?: string;
  readonly kind: ScriptEntryKind;
  readonly speakerId: string;
  readonly listenerId: string;
  readonly location: string;
  readonly knowledgePrerequisite: KnowledgePrerequisite;
  readonly subtitle: string;
  readonly source: SourcePassageRef;
  readonly audience: NarrativeAudience;
  readonly availableToPlayers: boolean;
  readonly trackedAnchors?: readonly TrackedContinuityAnchorId[];
  readonly variants: readonly ScriptVariant[];
}

export type CastRoleCategory = 'commander' | 'major_cast' | 'civic_cast' | 'archive_historical' | 'scene_voice';

export interface FactionCallsignSpec {
  readonly command: CampaignCommandId;
  readonly callsign: string;
  readonly loreCallsignKey: string;
  readonly commanderId: string;
  readonly displayTitle: string;
  readonly dayOneContactId: string;
  readonly factionName: string;
}

export interface CastMember {
  readonly id: string;
  readonly name: string;
  readonly faction: CampaignCommandId | 'neutral';
  readonly role: string;
  readonly category: CastRoleCategory;
  readonly callsign?: string;
  readonly loreCallsignKey?: string;
  readonly aliases: readonly string[];
  readonly firstAppearanceDay: NarrativeDaySlot | 'pre-campaign';
  readonly firstAppearanceSource: SourcePassageRef;
  readonly sources: readonly SourcePassageRef[];
  readonly notes?: string;
}

export type HandoffType = 'ticket_rubbing' | 'shared_battle_evidence' | 'bell_relay' | 'joint_docking';

export interface HandoffWitnessRecord {
  readonly id: string;
  readonly day: CampaignCalendarDay;
  readonly filmTimestamp?: string;
  readonly location: string;
  readonly handoffType: HandoffType;
  readonly fromCommand: CampaignCommandId | 'neutral';
  readonly toCommand: CampaignCommandId | 'joint' | 'all_five';
  readonly carrierUnit?: string;
  readonly witnessIds: readonly string[];
  readonly fixedObservation: string;
  readonly localDetail?: string;
  readonly chapterIds: readonly CampaignChapterId[];
  readonly source: SourcePassageRef;
}

export interface CalendarCommandSlot {
  readonly missionId?: CampaignMissionId;
  readonly label: string;
}

export interface CalendarDayEntry {
  readonly day: CampaignCalendarDay;
  readonly ironbloom: CalendarCommandSlot;
  readonly glassbone: CalendarCommandSlot;
  readonly chitin: CalendarCommandSlot;
  readonly aurelia: CalendarCommandSlot;
  readonly rustborn: CalendarCommandSlot;
  readonly pressTitle: string;
  readonly keyTimestamps: readonly string[];
  readonly sharedBattleIds: readonly string[];
}

export interface HistoricalMilestone {
  readonly id: string;
  readonly yearLabel: string;
  readonly relativeYear: number;
  readonly summary: string;
  readonly source: SourcePassageRef;
}

export interface ContinuityCheckpoint {
  readonly day: NarrativeDaySlot;
  readonly chapterId: CampaignChapterId;
  readonly state: string;
  readonly fixedVsLocal: 'fixed' | 'local';
  readonly source: SourcePassageRef;
}

export interface TrackedContinuityAnchor {
  readonly id: TrackedContinuityAnchorId;
  readonly title: string;
  readonly summary: string;
  readonly fixedInvariants: readonly string[];
  readonly localVariations: readonly string[];
  readonly checkpoints: readonly ContinuityCheckpoint[];
}

export interface FixedEventRule {
  readonly id: string;
  readonly day: NarrativeDaySlot;
  readonly title: string;
  readonly invariant: string;
  readonly involvedCommands: readonly (CampaignCommandId | 'shared')[];
  readonly sources: readonly SourcePassageRef[];
}

export interface LocalChoiceRule {
  readonly id: string;
  readonly command: CampaignCommandId;
  readonly chapterId: CampaignChapterId;
  readonly title: string;
  readonly options: readonly string[];
  readonly affectedLaterChapters: readonly CampaignChapterId[];
  readonly isolatedFromOtherCommands: true;
  readonly source: SourcePassageRef;
}

export interface SharedBattleReconciliation {
  readonly id: string;
  readonly day: CampaignCalendarDay;
  readonly location: string;
  readonly kind: 'shared_battle' | 'witness_link';
  readonly chapters: readonly CampaignChapterId[];
  readonly mustAgree: readonly string[];
  readonly mayVaryLocally: readonly string[];
  readonly source: SourcePassageRef;
}

export interface PassengerOutcome {
  readonly id: string;
  readonly command: CampaignCommandId;
  readonly approachRoad: string;
  readonly chosenGroup: string;
  readonly leftBehindGroup: string;
  readonly liftPromptLineId: string;
  readonly ascentOutcome: string;
  readonly epilogueEffect: string;
  readonly conditionalModifier: string;
  readonly isolatedFromOtherCommands: true;
  readonly source: SourcePassageRef;
}

export type AuthorNoteCategory =
  | 'writer_history'
  | 'continuity_notes'
  | 'sealed_history'
  | 'city_staging_note'
  | 'production_guide'
  | 'spoiler_directive';

export interface AuthorNoteExclusion {
  readonly id: string;
  readonly file: string;
  readonly section: string;
  readonly audience: 'author_only';
  readonly availableToPlayers: false;
  readonly category: AuthorNoteCategory;
  readonly reason: string;
  readonly forbiddenSnippets: readonly string[];
  readonly spoilerGate: SpoilerGate;
}

export interface CityArchiveItemRecord {
  readonly id: string;
  readonly file: string;
  readonly title: string;
  readonly inWorldTimestamp: string;
  readonly earliestPlayerDay: NarrativeDaySlot;
  readonly hasAuthorStagingNotes: boolean;
  readonly exclusionIds: readonly string[];
}

export interface ScriptRegisterFilter {
  readonly command?: CampaignCommandId | 'shared';
  readonly chapterId?: CampaignChapterId;
  readonly day?: NarrativeDaySlot;
  readonly kind?: ScriptEntryKind;
  readonly speakerId?: string;
  readonly anchorId?: TrackedContinuityAnchorId;
}

export interface NarrativeValidationIssue {
  readonly code: string;
  readonly message: string;
  readonly subjectId?: string;
  readonly file?: string;
}

export interface NarrativeAuditSummary {
  readonly totalEntries: number;
  readonly playerVisibleEntries: number;
  readonly authorOnlyEntries: number;
  readonly totalVariants: number;
  readonly castCount: number;
  readonly witnessCount: number;
  readonly calendarDays: number;
  readonly continuityAnchors: number;
  readonly passengerOutcomes: number;
  readonly fixedEvents: number;
  readonly localChoices: number;
  readonly sharedReconciliations: number;
  readonly authorNoteExclusions: number;
  readonly coveredChapters: number;
}

export interface NarrativeValidationReport {
  readonly ok: boolean;
  readonly errors: readonly NarrativeValidationIssue[];
  readonly warnings: readonly NarrativeValidationIssue[];
  readonly summary: NarrativeAuditSummary;
}

export interface ValidateNarrativeOptions {
  readonly fileExists?: (relPath: string) => boolean;
  readonly readFile?: (relPath: string) => string | null;
  readonly loreCallsigns?: Readonly<Record<CampaignCommandId, string>>;
}

// ---------------------------------------------------------------------------
// Pure helper constructors (keeps register & audit definitions terse and DRY)
// ---------------------------------------------------------------------------

export function narrativeDayOrder(day: NarrativeDaySlot): number {
  return day === 'post-fracture' ? 13 : day;
}

export function src(file: string, section: string, lineRange?: readonly [number, number]): SourcePassageRef {
  return Object.freeze(lineRange ? { file, section, lineRange } : { file, section });
}

export function prereq(
  id: string,
  minDay: NarrativeDaySlot,
  description: string,
  witnessRule: WitnessChannelRule = 'direct_contact',
  flags?: { readonly required?: readonly string[]; readonly excluded?: readonly string[] }
): KnowledgePrerequisite {
  return Object.freeze({
    id,
    minDay,
    description,
    witnessRule,
    ...(flags?.required ? { requiredFlags: Object.freeze([...flags.required]) } : {}),
    ...(flags?.excluded ? { excludedFlags: Object.freeze([...flags.excluded]) } : {}),
  });
}

export function scriptVariant(
  id: string,
  conditionKey: string,
  speakerId: string,
  listenerId: string,
  location: string,
  knowledgePrerequisite: KnowledgePrerequisite,
  subtitle: string,
  source: SourcePassageRef,
  scope: ScriptVariantScope = 'local_choice',
  deliveryNote?: string
): ScriptVariant {
  return Object.freeze({
    id,
    conditionKey,
    speakerId,
    listenerId,
    location,
    knowledgePrerequisite,
    subtitle,
    source,
    scope,
    ...(deliveryNote ? { deliveryNote } : {}),
    audience: 'player' as const,
    availableToPlayers: true as const,
  });
}

export interface ScriptLineMeta {
  readonly filmTimestamp?: string;
  readonly trackedAnchors?: readonly TrackedContinuityAnchorId[];
  readonly variants?: readonly ScriptVariant[];
}

export function scriptLine(
  id: string,
  chapterId: CampaignChapterId,
  command: CampaignCommandId | 'shared',
  day: NarrativeDaySlot,
  kind: ScriptEntryKind,
  speakerId: string,
  listenerId: string,
  location: string,
  knowledgePrerequisite: KnowledgePrerequisite,
  subtitle: string,
  source: SourcePassageRef,
  meta?: ScriptLineMeta
): ScriptEntry {
  return Object.freeze({
    id,
    chapterId,
    command,
    day,
    ...(meta?.filmTimestamp ? { filmTimestamp: meta.filmTimestamp } : {}),
    kind,
    speakerId,
    listenerId,
    location,
    knowledgePrerequisite,
    subtitle,
    source,
    audience: 'player' as const,
    availableToPlayers: true,
    ...(meta?.trackedAnchors ? { trackedAnchors: Object.freeze([...meta.trackedAnchors]) } : {}),
    variants: Object.freeze(meta?.variants ? [...meta.variants] : []),
  });
}

export function castEntry(
  id: string,
  name: string,
  faction: CampaignCommandId | 'neutral',
  role: string,
  category: CastRoleCategory,
  firstAppearanceDay: NarrativeDaySlot | 'pre-campaign',
  firstAppearanceSource: SourcePassageRef,
  opts?: {
    readonly callsign?: string;
    readonly loreCallsignKey?: string;
    readonly aliases?: readonly string[];
    readonly sources?: readonly SourcePassageRef[];
    readonly notes?: string;
  }
): CastMember {
  return Object.freeze({
    id,
    name,
    faction,
    role,
    category,
    ...(opts?.callsign ? { callsign: opts.callsign } : {}),
    ...(opts?.loreCallsignKey ? { loreCallsignKey: opts.loreCallsignKey } : {}),
    aliases: Object.freeze(opts?.aliases ? [...opts.aliases] : []),
    firstAppearanceDay,
    firstAppearanceSource,
    sources: Object.freeze(opts?.sources ? [firstAppearanceSource, ...opts.sources] : [firstAppearanceSource]),
    ...(opts?.notes ? { notes: opts.notes } : {}),
  });
}

export function handoffWitness(
  id: string,
  day: CampaignCalendarDay,
  location: string,
  handoffType: HandoffType,
  fromCommand: CampaignCommandId | 'neutral',
  toCommand: CampaignCommandId | 'joint' | 'all_five',
  witnessIds: readonly string[],
  fixedObservation: string,
  chapterIds: readonly CampaignChapterId[],
  source: SourcePassageRef,
  extra?: { readonly filmTimestamp?: string; readonly carrierUnit?: string; readonly localDetail?: string }
): HandoffWitnessRecord {
  return Object.freeze({
    id,
    day,
    ...(extra?.filmTimestamp ? { filmTimestamp: extra.filmTimestamp } : {}),
    location,
    handoffType,
    fromCommand,
    toCommand,
    ...(extra?.carrierUnit ? { carrierUnit: extra.carrierUnit } : {}),
    witnessIds: Object.freeze([...witnessIds]),
    fixedObservation,
    ...(extra?.localDetail ? { localDetail: extra.localDetail } : {}),
    chapterIds: Object.freeze([...chapterIds]),
    source,
  });
}

export function checkpoint(
  day: NarrativeDaySlot,
  chapterId: CampaignChapterId,
  state: string,
  fixedVsLocal: 'fixed' | 'local',
  source: SourcePassageRef
): ContinuityCheckpoint {
  return Object.freeze({ day, chapterId, state, fixedVsLocal, source });
}

export function fixedRule(
  id: string,
  day: NarrativeDaySlot,
  title: string,
  invariant: string,
  involvedCommands: readonly (CampaignCommandId | 'shared')[],
  sources: readonly SourcePassageRef[]
): FixedEventRule {
  return Object.freeze({
    id,
    day,
    title,
    invariant,
    involvedCommands: Object.freeze([...involvedCommands]),
    sources: Object.freeze([...sources]),
  });
}

export function localRule(
  id: string,
  command: CampaignCommandId,
  chapterId: CampaignChapterId,
  title: string,
  options: readonly string[],
  affectedLaterChapters: readonly CampaignChapterId[],
  source: SourcePassageRef
): LocalChoiceRule {
  return Object.freeze({
    id,
    command,
    chapterId,
    title,
    options: Object.freeze([...options]),
    affectedLaterChapters: Object.freeze([...affectedLaterChapters]),
    isolatedFromOtherCommands: true as const,
    source,
  });
}

export function battleReconciliation(
  id: string,
  day: CampaignCalendarDay,
  location: string,
  kind: 'shared_battle' | 'witness_link',
  chapters: readonly CampaignChapterId[],
  mustAgree: readonly string[],
  mayVaryLocally: readonly string[],
  source: SourcePassageRef
): SharedBattleReconciliation {
  return Object.freeze({
    id,
    day,
    location,
    kind,
    chapters: Object.freeze([...chapters]),
    mustAgree: Object.freeze([...mustAgree]),
    mayVaryLocally: Object.freeze([...mayVaryLocally]),
    source,
  });
}

export function liftOutcome(
  id: string,
  command: CampaignCommandId,
  approachRoad: string,
  chosenGroup: string,
  leftBehindGroup: string,
  liftPromptLineId: string,
  ascentOutcome: string,
  epilogueEffect: string,
  conditionalModifier: string,
  source: SourcePassageRef
): PassengerOutcome {
  return Object.freeze({
    id,
    command,
    approachRoad,
    chosenGroup,
    leftBehindGroup,
    liftPromptLineId,
    ascentOutcome,
    epilogueEffect,
    conditionalModifier,
    isolatedFromOtherCommands: true as const,
    source,
  });
}

export function authorExclusion(
  id: string,
  file: string,
  section: string,
  category: AuthorNoteCategory,
  reason: string,
  forbiddenSnippets: readonly string[],
  spoilerGate: SpoilerGate = 'author_only'
): AuthorNoteExclusion {
  return Object.freeze({
    id,
    file,
    section,
    audience: 'author_only' as const,
    availableToPlayers: false as const,
    category,
    reason,
    forbiddenSnippets: Object.freeze([...forbiddenSnippets]),
    spoilerGate,
  });
}
