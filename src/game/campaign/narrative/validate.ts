/**
 * Comprehensive deterministic validator for the campaign script register,
 * cast/callsign parity, 12-day calendar, witness coverage, 6 continuity anchors,
 * 10 passenger outcomes, and zero author-note leakage (Issue #327).
 *
 * Pure and browser-safe: accepts optional host callbacks (`fileExists`, `readFile`,
 * `loreCallsigns`) so Node tests can cross-check disk files and `lore.json`.
 */

import { CAMPAIGN_CAST, CAST_BY_ID, FACTION_CALLSIGNS, HANDOFF_WITNESSES } from './cast.js';
import {
  AUTHOR_NOTE_EXCLUSIONS,
  CAMPAIGN_CALENDAR,
  CITY_ARCHIVE_MANIFEST,
  FIXED_WORLD_EVENTS,
  getMissionCalendarDay,
  isSourceAuthorOnly,
  LOCAL_CAMPAIGN_CHOICES,
  SHARED_BATTLE_RECONCILIATIONS,
  TEN_PASSENGER_OUTCOMES,
  TRACKED_CONTINUITY_ANCHORS,
  TRACTOR_COUNT_RULES,
} from './continuity.js';
import {
  CAMPAIGN_SCRIPT_REGISTER,
  getPlayerVisibleScriptEntries,
  isEntryPlayerVisible,
  SCRIPT_ENTRY_BY_ID,
} from './register/index.js';
import {
  CAMPAIGN_BROADCAST_IDS,
  CAMPAIGN_CALENDAR_DAYS,
  CAMPAIGN_COMMAND_IDS,
  CAMPAIGN_ENDING_ID,
  CAMPAIGN_HOME_VISIT_NUMBERS,
  CAMPAIGN_MISSION_NUMBERS,
  narrativeDayOrder,
  TRACKED_CONTINUITY_ANCHOR_IDS,
  type CampaignChapterId,
  type CampaignCommandId,
  type CampaignMissionId,
  type NarrativeValidationIssue,
  type NarrativeValidationReport,
  type SourcePassageRef,
  type ValidateNarrativeOptions,
} from './types.js';

function pushIssue(
  list: NarrativeValidationIssue[],
  code: string,
  message: string,
  subjectId?: string,
  file?: string
): void {
  list.push(Object.freeze({ code, message, ...(subjectId ? { subjectId } : {}), ...(file ? { file } : {}) }));
}

function checkUniqueIds(errors: NarrativeValidationIssue[], kind: string, ids: readonly string[]): void {
  const seen = new Set<string>();
  for (const id of ids) {
    if (!id.trim()) {
      pushIssue(errors, 'EMPTY_ID', `Empty ${kind} id encountered.`);
      continue;
    }
    if (seen.has(id)) {
      pushIssue(errors, 'DUPLICATE_ID', `Duplicate ${kind} id "${id}".`, id);
    }
    seen.add(id);
  }
}

function normalizeHeadingText(raw: string): string {
  return raw
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function checkSourceRef(
  errors: NarrativeValidationIssue[],
  subjectId: string,
  ref: SourcePassageRef,
  options?: ValidateNarrativeOptions
): void {
  if (!ref.file.startsWith('docs/campaign/')) {
    pushIssue(
      errors,
      'INVALID_SOURCE_PREFIX',
      `Source "${ref.file}" must live under docs/campaign/.`,
      subjectId,
      ref.file
    );
  }
  if (!ref.section.trim()) {
    pushIssue(errors, 'EMPTY_SOURCE_SECTION', `Missing source section for "${subjectId}".`, subjectId, ref.file);
  }
  if (options?.fileExists && !options.fileExists(ref.file)) {
    pushIssue(errors, 'MISSING_SOURCE_FILE', `Referenced source file does not exist: ${ref.file}`, subjectId, ref.file);
  }
  if (options?.readFile) {
    const content = options.readFile(ref.file);
    if (content !== null) {
      const normalizedContent = normalizeHeadingText(content);
      const normalizedSection = normalizeHeadingText(ref.section);
      if (normalizedSection && !normalizedContent.includes(normalizedSection)) {
        pushIssue(
          errors,
          'MISSING_SOURCE_SECTION',
          `Section "${ref.section}" not found in ${ref.file}.`,
          subjectId,
          ref.file
        );
      }
      if (ref.lineRange) {
        const lineCount = content.split(/\r?\n/).length;
        const [start, end] = ref.lineRange;
        if (start < 1 || end < start || end > lineCount) {
          pushIssue(
            errors,
            'INVALID_LINE_RANGE',
            `Line range [${start}, ${end}] out of bounds for ${ref.file} (${lineCount} lines).`,
            subjectId,
            ref.file
          );
        }
      }
    }
  }
}

function parseClockMinutes(stamp: string): number | null {
  const m = /^(\d{2}):(\d{2})$/.exec(stamp);
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

function validateCastAndCallsigns(errors: NarrativeValidationIssue[], options?: ValidateNarrativeOptions): void {
  checkUniqueIds(
    errors,
    'cast',
    CAMPAIGN_CAST.map((c) => c.id)
  );
  for (const member of CAMPAIGN_CAST) {
    if (!member.name.trim() || !member.role.trim()) {
      pushIssue(errors, 'INCOMPLETE_CAST', `Cast member "${member.id}" missing name or role.`, member.id);
    }
    for (const ref of member.sources) {
      checkSourceRef(errors, member.id, ref, options);
    }
  }

  for (const cmd of CAMPAIGN_COMMAND_IDS) {
    const spec = FACTION_CALLSIGNS[cmd];
    const commander = CAST_BY_ID.get(spec.commanderId);
    if (!commander) {
      pushIssue(errors, 'MISSING_COMMANDER', `Commander "${spec.commanderId}" missing for ${cmd}.`, spec.commanderId);
      continue;
    }
    if (commander.callsign !== spec.callsign) {
      pushIssue(
        errors,
        'CALLSIGN_MISMATCH',
        `Commander "${commander.id}" callsign "${String(commander.callsign)}" != "${spec.callsign}".`,
        commander.id
      );
    }
    if (!CAST_BY_ID.has(spec.dayOneContactId)) {
      pushIssue(errors, 'MISSING_DAY1_CONTACT', `Day 1 contact "${spec.dayOneContactId}" missing from cast.`, cmd);
    }
    if (options?.loreCallsigns) {
      const expected = options.loreCallsigns[cmd];
      if (spec.callsign !== expected) {
        pushIssue(
          errors,
          'LORE_CALLSIGN_DRIFT',
          `Callsign for ${cmd} is "${spec.callsign}" but lore.json expects "${expected}".`,
          cmd
        );
      }
    }
  }
}

function validateCalendarAndWitnesses(errors: NarrativeValidationIssue[], options?: ValidateNarrativeOptions): void {
  const days = CAMPAIGN_CALENDAR.map((d) => d.day);
  if (days.length !== CAMPAIGN_CALENDAR_DAYS.length) {
    pushIssue(errors, 'CALENDAR_LENGTH', `Expected 12 calendar days, got ${days.length}.`);
  }
  for (let i = 0; i < CAMPAIGN_CALENDAR_DAYS.length; i += 1) {
    if (days[i] !== CAMPAIGN_CALENDAR_DAYS[i]) {
      pushIssue(
        errors,
        'CALENDAR_ORDER',
        `Calendar slot ${i} expected day ${CAMPAIGN_CALENDAR_DAYS[i]}, got ${String(days[i])}.`
      );
    }
  }

  // Every mission 01..09 per command must appear exactly once on the 12-day calendar.
  for (const cmd of CAMPAIGN_COMMAND_IDS) {
    let prevDay = 0;
    for (const nn of CAMPAIGN_MISSION_NUMBERS) {
      const missionId = `${cmd}-${nn}` as CampaignMissionId;
      const day = getMissionCalendarDay(missionId);
      if (day === undefined) {
        pushIssue(
          errors,
          'MISSION_MISSING_ON_CALENDAR',
          `Mission "${missionId}" missing from 12-day calendar.`,
          missionId
        );
      } else if (day <= prevDay) {
        pushIssue(
          errors,
          'MISSION_CALENDAR_NON_MONOTONIC',
          `Mission "${missionId}" on day ${day} is not strictly after previous mission on day ${prevDay}.`,
          missionId
        );
      } else {
        prevDay = day;
      }
    }
  }

  checkUniqueIds(
    errors,
    'witness',
    HANDOFF_WITNESSES.map((w) => w.id)
  );
  for (const w of HANDOFF_WITNESSES) {
    if (w.witnessIds.length === 0) {
      pushIssue(errors, 'EMPTY_WITNESS_LIST', `Handoff "${w.id}" has zero witnesses.`, w.id);
    }
    for (const wid of w.witnessIds) {
      if (!CAST_BY_ID.has(wid)) {
        pushIssue(errors, 'UNKNOWN_WITNESS', `Handoff "${w.id}" references unknown witness "${wid}".`, w.id);
      }
    }
    checkSourceRef(errors, w.id, w.source, options);
  }

  // Verify Day 12 relay sequence & strict clock monotonicity (04:10 -> 05:02)
  const relayLegs = HANDOFF_WITNESSES.filter((w) => w.day === 12);
  const expectedRelayOrder: readonly (CampaignCommandId | 'joint')[] = [
    'glassbone',
    'chitin',
    'rustborn',
    'aurelia',
    'ironbloom',
    'joint',
  ];
  if (relayLegs.length !== expectedRelayOrder.length) {
    pushIssue(errors, 'RELAY_LEG_COUNT', `Expected 6 Day 12 relay legs, found ${relayLegs.length}.`);
  }
  let lastClock = -1;
  for (let i = 0; i < relayLegs.length; i += 1) {
    const leg = relayLegs[i];
    if (leg.toCommand !== expectedRelayOrder[i]) {
      pushIssue(
        errors,
        'RELAY_ORDER_MISMATCH',
        `Day 12 leg ${i} expected toCommand "${expectedRelayOrder[i]}", got "${leg.toCommand}".`,
        leg.id
      );
    }
    const mins = leg.filmTimestamp ? parseClockMinutes(leg.filmTimestamp) : null;
    if (mins === null || mins <= lastClock) {
      pushIssue(
        errors,
        'RELAY_CLOCK_ORDER',
        `Day 12 leg "${leg.id}" timestamp "${String(leg.filmTimestamp)}" is invalid or not strictly increasing.`,
        leg.id
      );
    } else {
      lastClock = mins;
    }
  }
}

function validateContinuityAndExclusions(errors: NarrativeValidationIssue[], options?: ValidateNarrativeOptions): void {
  checkUniqueIds(
    errors,
    'anchor',
    TRACKED_CONTINUITY_ANCHORS.map((a) => a.id)
  );
  for (const requiredId of TRACKED_CONTINUITY_ANCHOR_IDS) {
    const anchor = TRACKED_CONTINUITY_ANCHORS.find((a) => a.id === requiredId);
    if (!anchor) {
      pushIssue(errors, 'MISSING_ANCHOR', `Required continuity anchor "${requiredId}" missing.`, requiredId);
      continue;
    }
    if (anchor.fixedInvariants.length === 0 || anchor.localVariations.length === 0 || anchor.checkpoints.length === 0) {
      pushIssue(
        errors,
        'INCOMPLETE_ANCHOR',
        `Anchor "${requiredId}" must define fixed invariants, local variations, and checkpoints.`,
        requiredId
      );
    }
    for (const cp of anchor.checkpoints) {
      checkSourceRef(errors, `${requiredId}:${cp.chapterId}`, cp.source, options);
    }
  }

  // Tractor count 1..9 math check
  if (
    TRACTOR_COUNT_RULES.min !== 1 ||
    TRACTOR_COUNT_RULES.max !== 9 ||
    TRACTOR_COUNT_RULES.computeCrossingWindowSeconds(1) !== 90 ||
    TRACTOR_COUNT_RULES.computeCrossingWindowSeconds(9) !== 138
  ) {
    pushIssue(errors, 'INVALID_TRACTOR_RULES', 'Tractor count window math does not match 90s + 6s*(N-1) over 1..9.');
  }

  // Ten passenger outcomes (5 commands × 2 groups)
  checkUniqueIds(
    errors,
    'passengerOutcome',
    TEN_PASSENGER_OUTCOMES.map((o) => o.id)
  );
  if (TEN_PASSENGER_OUTCOMES.length !== 10) {
    pushIssue(
      errors,
      'PASSENGER_OUTCOME_COUNT',
      `Expected 10 passenger outcomes, got ${TEN_PASSENGER_OUTCOMES.length}.`
    );
  }
  for (const cmd of CAMPAIGN_COMMAND_IDS) {
    const perCmd = TEN_PASSENGER_OUTCOMES.filter((o) => o.command === cmd);
    if (perCmd.length !== 2) {
      pushIssue(
        errors,
        'PASSENGER_OUTCOME_PER_CMD',
        `Expected 2 passenger outcomes for ${cmd}, got ${perCmd.length}.`,
        cmd
      );
    }
  }
  for (const o of TEN_PASSENGER_OUTCOMES) {
    if (o.isolatedFromOtherCommands !== true) {
      pushIssue(
        errors,
        'PASSENGER_NOT_ISOLATED',
        `Passenger outcome "${o.id}" must be isolatedFromOtherCommands: true.`,
        o.id
      );
    }
    const promptLine = SCRIPT_ENTRY_BY_ID.get(o.liftPromptLineId);
    if (!promptLine || promptLine.chapterId !== CAMPAIGN_ENDING_ID) {
      pushIssue(
        errors,
        'PASSENGER_PROMPT_MISSING',
        `Passenger outcome "${o.id}" references missing or non-ending liftPromptLineId "${o.liftPromptLineId}".`,
        o.id
      );
    }
    checkSourceRef(errors, o.id, o.source, options);
  }

  // Fixed vs local separation & shared battle reconciliations
  checkUniqueIds(
    errors,
    'fixedEvent',
    FIXED_WORLD_EVENTS.map((f) => f.id)
  );
  for (const f of FIXED_WORLD_EVENTS) {
    for (const ref of f.sources) checkSourceRef(errors, f.id, ref, options);
  }
  checkUniqueIds(
    errors,
    'localChoice',
    LOCAL_CAMPAIGN_CHOICES.map((c) => c.id)
  );
  for (const c of LOCAL_CAMPAIGN_CHOICES) {
    if (c.isolatedFromOtherCommands !== true) {
      pushIssue(errors, 'LOCAL_CHOICE_NOT_ISOLATED', `Local choice "${c.id}" must isolate from other commands.`, c.id);
    }
    checkSourceRef(errors, c.id, c.source, options);
  }
  checkUniqueIds(
    errors,
    'reconciliation',
    SHARED_BATTLE_RECONCILIATIONS.map((r) => r.id)
  );
  for (const r of SHARED_BATTLE_RECONCILIATIONS) {
    if (r.mustAgree.length === 0 || r.mayVaryLocally.length === 0) {
      pushIssue(
        errors,
        'INCOMPLETE_RECONCILIATION',
        `Reconciliation "${r.id}" must separate mustAgree from mayVaryLocally.`,
        r.id
      );
    }
    checkSourceRef(errors, r.id, r.source, options);
  }

  // Author-note exclusions & city archive manifest
  checkUniqueIds(
    errors,
    'authorExclusion',
    AUTHOR_NOTE_EXCLUSIONS.map((e) => e.id)
  );
  const excludedFiles = new Set<string>();
  for (const e of AUTHOR_NOTE_EXCLUSIONS) {
    excludedFiles.add(e.file);
    if (e.audience !== 'author_only' || e.availableToPlayers !== false) {
      pushIssue(
        errors,
        'EXCLUSION_AUDIENCE_LEAK',
        `Author-note exclusion "${e.id}" must be author_only & availableToPlayers: false.`,
        e.id,
        e.file
      );
    }
    if (options?.fileExists && !options.fileExists(e.file)) {
      pushIssue(errors, 'MISSING_EXCLUSION_FILE', `Excluded file does not exist: ${e.file}`, e.id, e.file);
    }
  }
  const requiredExcludedFiles = [
    'docs/campaign/notes.md',
    'docs/campaign/vesper.md',
    'docs/campaign/fracture.md',
    'docs/campaign/interludes.md',
    'docs/campaign/operations/field-guide.md',
    'docs/campaign/progression.md',
    'docs/campaign/operations/last-lift.md',
    'docs/campaign/operations/ironbloom/09.md',
    'docs/campaign/city/README.md',
    ...CITY_ARCHIVE_MANIFEST.map((c) => c.file),
  ];
  for (const reqFile of requiredExcludedFiles) {
    if (!excludedFiles.has(reqFile)) {
      pushIssue(
        errors,
        'UNFLAGGED_AUTHOR_FILE',
        `Required author-note / staging file "${reqFile}" missing from AUTHOR_NOTE_EXCLUSIONS.`,
        reqFile,
        reqFile
      );
    }
  }
  if (CITY_ARCHIVE_MANIFEST.length !== 10) {
    pushIssue(
      errors,
      'CITY_MANIFEST_COUNT',
      `Expected 10 city archive files in CITY_ARCHIVE_MANIFEST, got ${CITY_ARCHIVE_MANIFEST.length}.`
    );
  }
  for (const cityItem of CITY_ARCHIVE_MANIFEST) {
    if (options?.fileExists && !options.fileExists(cityItem.file)) {
      pushIssue(
        errors,
        'MISSING_CITY_ARCHIVE_FILE',
        `City archive file missing on disk: ${cityItem.file}`,
        cityItem.id,
        cityItem.file
      );
    }
  }
}

function validateScriptRegister(errors: NarrativeValidationIssue[], options?: ValidateNarrativeOptions): Set<string> {
  checkUniqueIds(
    errors,
    'scriptEntry',
    CAMPAIGN_SCRIPT_REGISTER.map((e) => e.id)
  );
  const allVariantIds: string[] = [];
  const coveredChapters = new Set<string>();
  const forbiddenSnippets = AUTHOR_NOTE_EXCLUSIONS.flatMap((e) => e.forbiddenSnippets).map((s) => s.toLowerCase());

  for (const entry of CAMPAIGN_SCRIPT_REGISTER) {
    if (entry.audience === 'author_only' && entry.availableToPlayers) {
      pushIssue(
        errors,
        'AUTHOR_NOTE_LEAK',
        `Entry "${entry.id}" is author_only yet availableToPlayers=true.`,
        entry.id
      );
    }
    if (!CAST_BY_ID.has(entry.speakerId)) {
      pushIssue(errors, 'UNKNOWN_SPEAKER', `Entry "${entry.id}" uses unknown speaker "${entry.speakerId}".`, entry.id);
    }
    if (!CAST_BY_ID.has(entry.listenerId)) {
      pushIssue(
        errors,
        'UNKNOWN_LISTENER',
        `Entry "${entry.id}" uses unknown listener "${entry.listenerId}".`,
        entry.id
      );
    }
    if (!entry.location.trim() || !entry.subtitle.trim()) {
      pushIssue(errors, 'EMPTY_ENTRY_FIELDS', `Entry "${entry.id}" missing location or subtitle.`, entry.id);
    }
    if (!entry.knowledgePrerequisite.id.trim() || !entry.knowledgePrerequisite.description.trim()) {
      pushIssue(
        errors,
        'EMPTY_PREREQ',
        `Entry "${entry.id}" missing knowledgePrerequisite id or description.`,
        entry.id
      );
    }
    if (narrativeDayOrder(entry.knowledgePrerequisite.minDay) > narrativeDayOrder(entry.day)) {
      pushIssue(
        errors,
        'PREREQ_FUTURE_DAY',
        `Entry "${entry.id}" prerequisite minDay (${String(entry.knowledgePrerequisite.minDay)}) exceeds entry day (${String(entry.day)}).`,
        entry.id
      );
    }

    // Match mission day against 12-day calendar
    if (/^(ironbloom|glassbone|chitin|aurelia|rustborn)-0[1-9]$/.test(entry.chapterId)) {
      const expectedDay = getMissionCalendarDay(entry.chapterId as CampaignMissionId);
      if (expectedDay !== undefined && entry.day !== expectedDay) {
        pushIssue(
          errors,
          'MISSION_DAY_MISMATCH',
          `Entry "${entry.id}" for "${entry.chapterId}" has day ${String(entry.day)} but calendar assigns day ${expectedDay}.`,
          entry.id
        );
      }
    }

    checkSourceRef(errors, entry.id, entry.source, options);

    if (isEntryPlayerVisible(entry)) {
      coveredChapters.add(entry.chapterId);
      if (isSourceAuthorOnly(entry.source.file, entry.source.section)) {
        pushIssue(
          errors,
          'PLAYER_SOURCE_AUTHOR_ONLY',
          `Player-visible entry "${entry.id}" cites author-only source ${entry.source.file}#${entry.source.section}.`,
          entry.id,
          entry.source.file
        );
      }
      const lowerSub = entry.subtitle.toLowerCase();
      for (const snip of forbiddenSnippets) {
        if (lowerSub.includes(snip)) {
          pushIssue(
            errors,
            'FORBIDDEN_AUTHOR_SNIPPET',
            `Player-visible entry "${entry.id}" leaks forbidden author snippet "${snip}".`,
            entry.id
          );
        }
      }
    }

    for (const v of entry.variants) {
      allVariantIds.push(v.id);
      if (!CAST_BY_ID.has(v.speakerId)) {
        pushIssue(errors, 'UNKNOWN_VARIANT_SPEAKER', `Variant "${v.id}" uses unknown speaker "${v.speakerId}".`, v.id);
      }
      if (!CAST_BY_ID.has(v.listenerId)) {
        pushIssue(
          errors,
          'UNKNOWN_VARIANT_LISTENER',
          `Variant "${v.id}" uses unknown listener "${v.listenerId}".`,
          v.id
        );
      }
      if (!v.location.trim() || !v.subtitle.trim()) {
        pushIssue(errors, 'EMPTY_VARIANT_FIELDS', `Variant "${v.id}" missing location or subtitle.`, v.id);
      }
      if (narrativeDayOrder(v.knowledgePrerequisite.minDay) > narrativeDayOrder(entry.day)) {
        pushIssue(
          errors,
          'VARIANT_PREREQ_FUTURE_DAY',
          `Variant "${v.id}" minDay (${String(v.knowledgePrerequisite.minDay)}) exceeds parent day (${String(entry.day)}).`,
          v.id
        );
      }
      if (isSourceAuthorOnly(v.source.file, v.source.section)) {
        pushIssue(
          errors,
          'VARIANT_SOURCE_AUTHOR_ONLY',
          `Variant "${v.id}" cites author-only source ${v.source.file}#${v.source.section}.`,
          v.id,
          v.source.file
        );
      }
      const lowerVarSub = v.subtitle.toLowerCase();
      for (const snip of forbiddenSnippets) {
        if (lowerVarSub.includes(snip)) {
          pushIssue(
            errors,
            'VARIANT_AUTHOR_SNIPPET',
            `Variant "${v.id}" leaks forbidden author snippet "${snip}".`,
            v.id
          );
        }
      }
      checkSourceRef(errors, v.id, v.source, options);
    }
  }

  checkUniqueIds(errors, 'scriptVariant', allVariantIds);

  // Confirm player query helper never returns author-only records
  const playerEntries = getPlayerVisibleScriptEntries();
  for (const e of playerEntries) {
    if (e.audience !== 'player' || e.availableToPlayers !== true) {
      pushIssue(errors, 'QUERY_LEAK', `getPlayerVisibleScriptEntries() returned non-player entry "${e.id}".`, e.id);
    }
  }

  // Required chapter coverage: 4 broadcasts/film + 45 missions + 15 home visits + shared ending
  const requiredChapters: CampaignChapterId[] = [...CAMPAIGN_BROADCAST_IDS, CAMPAIGN_ENDING_ID];
  for (const cmd of CAMPAIGN_COMMAND_IDS) {
    for (const nn of CAMPAIGN_MISSION_NUMBERS) requiredChapters.push(`${cmd}-${nn}` as CampaignChapterId);
    for (const vn of CAMPAIGN_HOME_VISIT_NUMBERS) requiredChapters.push(`${cmd}-visit-${vn}` as CampaignChapterId);
  }
  for (const chapterId of requiredChapters) {
    if (!coveredChapters.has(chapterId)) {
      pushIssue(
        errors,
        'UNCOVERED_CHAPTER',
        `Chapter "${chapterId}" has no player-visible script register entry.`,
        chapterId
      );
    }
  }

  return coveredChapters;
}

export function validateCampaignNarrative(options?: ValidateNarrativeOptions): NarrativeValidationReport {
  const errors: NarrativeValidationIssue[] = [];
  const warnings: NarrativeValidationIssue[] = [];

  validateCastAndCallsigns(errors, options);
  validateCalendarAndWitnesses(errors, options);
  validateContinuityAndExclusions(errors, options);
  const coveredChapters = validateScriptRegister(errors, options);

  const playerVisibleEntries = CAMPAIGN_SCRIPT_REGISTER.filter(isEntryPlayerVisible).length;
  const totalVariants = CAMPAIGN_SCRIPT_REGISTER.reduce((sum, e) => sum + e.variants.length, 0);

  return Object.freeze({
    ok: errors.length === 0,
    errors: Object.freeze(errors),
    warnings: Object.freeze(warnings),
    summary: Object.freeze({
      totalEntries: CAMPAIGN_SCRIPT_REGISTER.length,
      playerVisibleEntries,
      authorOnlyEntries: CAMPAIGN_SCRIPT_REGISTER.length - playerVisibleEntries,
      totalVariants,
      castCount: CAMPAIGN_CAST.length,
      witnessCount: HANDOFF_WITNESSES.length,
      calendarDays: CAMPAIGN_CALENDAR.length,
      continuityAnchors: TRACKED_CONTINUITY_ANCHORS.length,
      passengerOutcomes: TEN_PASSENGER_OUTCOMES.length,
      fixedEvents: FIXED_WORLD_EVENTS.length,
      localChoices: LOCAL_CAMPAIGN_CHOICES.length,
      sharedReconciliations: SHARED_BATTLE_RECONCILIATIONS.length,
      authorNoteExclusions: AUTHOR_NOTE_EXCLUSIONS.length,
      coveredChapters: coveredChapters.size,
    }),
  });
}
