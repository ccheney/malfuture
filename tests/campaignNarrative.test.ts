import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { FACTION_LORE } from '../src/game/factionLore.js';
import {
  AUTHOR_NOTE_EXCLUSIONS,
  CAMPAIGN_BROADCAST_IDS,
  CAMPAIGN_CALENDAR,
  CAMPAIGN_CAST,
  CAMPAIGN_COMMAND_IDS,
  CAMPAIGN_ENDING_ID,
  CAMPAIGN_HOME_VISIT_NUMBERS,
  CAMPAIGN_MISSION_NUMBERS,
  CAMPAIGN_SCRIPT_REGISTER,
  CITY_ARCHIVE_MANIFEST,
  FACTION_CALLSIGNS,
  FIXED_WORLD_EVENTS,
  getContinuityAnchor,
  getDayTwelveRelayWitnesses,
  getPassengerOutcomesForCommand,
  getPlayerScriptEntryById,
  getPlayerVisibleScriptEntries,
  getScriptEntriesForAnchor,
  getScriptEntriesForChapter,
  getScriptEntriesForCommand,
  getScriptRegisterStats,
  HANDOFF_WITNESSES,
  isEntryPlayerVisible,
  isSourceAuthorOnly,
  LOCAL_CAMPAIGN_CHOICES,
  SHARED_BATTLE_RECONCILIATIONS,
  TEN_PASSENGER_OUTCOMES,
  TRACKED_CONTINUITY_ANCHOR_IDS,
  TRACKED_CONTINUITY_ANCHORS,
  TRACTOR_COUNT_RULES,
  validateCampaignNarrative,
  type CampaignChapterId,
  type CampaignCommandId,
  type ScriptVariant,
} from '../src/game/campaign/narrative/index.js';

const ROOT = resolve(import.meta.dirname, '..');

function loadLoreCallsigns(): Record<CampaignCommandId, string> {
  const raw = JSON.parse(readFileSync(join(ROOT, 'src/i18n/locales/en/lore.json'), 'utf8')) as Record<string, string>;
  return {
    ironbloom: raw['lore.ironbloom.callsign'],
    glassbone: raw['lore.glassbone.callsign'],
    chitin: raw['lore.chitin.callsign'],
    aurelia: raw['lore.aurelia.callsign'],
    rustborn: raw['lore.rustborn.callsign'],
  };
}

function walkTsFiles(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...walkTsFiles(full));
    else if (entry.name.endsWith('.ts')) files.push(full);
  }
  return files;
}

test('full narrative validator passes with disk source resolution and lore.json callsign parity', () => {
  const loreCallsigns = loadLoreCallsigns();
  const report = validateCampaignNarrative({
    fileExists: (relPath) => existsSync(join(ROOT, relPath)),
    readFile: (relPath) => {
      const full = join(ROOT, relPath);
      return existsSync(full) ? readFileSync(full, 'utf8') : null;
    },
    loreCallsigns,
  });

  assert.deepEqual(report.errors, [], `Validation errors: ${JSON.stringify(report.errors, null, 2)}`);
  assert.equal(report.ok, true);
  assert.equal(report.summary.calendarDays, 12);
  assert.equal(report.summary.continuityAnchors, 6);
  assert.equal(report.summary.passengerOutcomes, 10);
  assert.equal(report.summary.authorOnlyEntries, 0);
  // 4 broadcasts/film + 45 missions + 15 home visits + 1 shared ending = 65 chapters
  assert.equal(report.summary.coveredChapters, 65);
});

test('every main exchange and conditional variant covers all 65 canonical chapters with full metadata', () => {
  const stats = getScriptRegisterStats();
  assert.ok(stats.totalEntries >= 80, `Expected rich script register, got ${stats.totalEntries}`);
  assert.ok(stats.totalVariants >= 35, `Expected conditional variants across all commands, got ${stats.totalVariants}`);
  assert.equal(stats.playerVisibleEntries, stats.totalEntries);

  for (const broadcastId of CAMPAIGN_BROADCAST_IDS) {
    assert.ok(getScriptEntriesForChapter(broadcastId).length >= 1, `Missing entries for ${broadcastId}`);
  }
  for (const cmd of CAMPAIGN_COMMAND_IDS) {
    for (const nn of CAMPAIGN_MISSION_NUMBERS) {
      const missionId = `${cmd}-${nn}` as CampaignChapterId;
      assert.ok(getScriptEntriesForChapter(missionId).length >= 1, `Missing entries for ${missionId}`);
    }
    for (const vn of CAMPAIGN_HOME_VISIT_NUMBERS) {
      const visitId = `${cmd}-visit-${vn}` as CampaignChapterId;
      assert.ok(getScriptEntriesForChapter(visitId).length >= 1, `Missing entries for ${visitId}`);
    }
    const cmdEpilogues = getScriptEntriesForCommand(cmd).filter(
      (e) => e.chapterId === CAMPAIGN_ENDING_ID && e.kind === 'epilogue'
    );
    assert.equal(cmdEpilogues.length, 1, `Expected 1 personal epilogue entry for ${cmd}`);
  }

  // Verify 05:02 joint callsign line carries all 5 canonical lore.json callsigns
  const jointCallsignEntry = getPlayerScriptEntryById('shared-last-lift-0502-callsign');
  assert.ok(jointCallsignEntry, 'Missing 05:02 joint callsign entry');
  assert.equal(jointCallsignEntry.variants.length, 5);
  const loreCallsigns = loadLoreCallsigns();
  for (const cmd of CAMPAIGN_COMMAND_IDS) {
    const v: ScriptVariant | undefined = jointCallsignEntry.variants.find(
      (item) => item.conditionKey === `command-${cmd}`
    );
    assert.ok(v, `Missing 05:02 callsign variant for ${cmd}`);
    assert.ok(v.subtitle.includes(loreCallsigns[cmd]), `05:02 variant for ${cmd} must include ${loreCallsigns[cmd]}`);
  }
});

test('all 6 continuity anchors, tractor count math, 10 passenger outcomes, and fixed-vs-local separation', () => {
  assert.equal(TRACKED_CONTINUITY_ANCHORS.length, 6);
  for (const id of TRACKED_CONTINUITY_ANCHOR_IDS) {
    const anchor = getContinuityAnchor(id);
    assert.ok(anchor, `Missing anchor ${id}`);
    assert.ok(anchor.fixedInvariants.length >= 2, `${id} needs explicit fixed invariants`);
    assert.ok(anchor.localVariations.length >= 2, `${id} needs explicit local variations`);
    assert.ok(getScriptEntriesForAnchor(id).length >= 1, `No script entries tagged with anchor ${id}`);
  }

  // Tractor count deterministic formula (1..9 -> 90s..138s, bell count 1..9)
  assert.equal(TRACTOR_COUNT_RULES.computeCrossingWindowSeconds(1), 90);
  assert.equal(TRACTOR_COUNT_RULES.computeCrossingWindowSeconds(5), 114);
  assert.equal(TRACTOR_COUNT_RULES.computeCrossingWindowSeconds(9), 138);
  assert.equal(TRACTOR_COUNT_RULES.computeCrossingWindowSeconds(0), 90);
  assert.equal(TRACTOR_COUNT_RULES.computeCrossingWindowSeconds(12), 138);
  assert.equal(TRACTOR_COUNT_RULES.computeBellCount(4), 4);

  // Ten passenger outcomes (5 commands × 2 groups), strictly isolated
  assert.equal(TEN_PASSENGER_OUTCOMES.length, 10);
  for (const cmd of CAMPAIGN_COMMAND_IDS) {
    const outcomes = getPassengerOutcomesForCommand(cmd);
    assert.equal(outcomes.length, 2, `Expected 2 Last Lift outcomes for ${cmd}`);
    assert.notEqual(outcomes[0].chosenGroup, outcomes[1].chosenGroup);
    assert.ok(outcomes.every((o) => o.isolatedFromOtherCommands));
  }

  // Fixed events vs local choices + all 7 shared battles & 6 witness links
  assert.ok(FIXED_WORLD_EVENTS.length >= 12);
  assert.ok(LOCAL_CAMPAIGN_CHOICES.length >= 20);
  assert.ok(LOCAL_CAMPAIGN_CHOICES.every((c) => c.isolatedFromOtherCommands));
  const sharedBattles = SHARED_BATTLE_RECONCILIATIONS.filter((r) => r.kind === 'shared_battle');
  const witnessLinks = SHARED_BATTLE_RECONCILIATIONS.filter((r) => r.kind === 'witness_link');
  assert.equal(sharedBattles.length, 7);
  assert.equal(witnessLinks.length, 6);
});

test('cast, callsigns, 12-day calendar, and Day 12 relay handoff witnesses audit cleanly', () => {
  const loreCallsigns = loadLoreCallsigns();
  for (const cmd of CAMPAIGN_COMMAND_IDS) {
    assert.equal(FACTION_CALLSIGNS[cmd].callsign, loreCallsigns[cmd]);
    assert.equal(FACTION_CALLSIGNS[cmd].callsign, FACTION_LORE[cmd].callsign);
  }

  // Calendar spans Days 1..12 with Day 9 non-combat assembly travel day
  assert.equal(CAMPAIGN_CALENDAR.length, 12);
  const day9 = CAMPAIGN_CALENDAR[8];
  assert.equal(day9.day, 9);
  assert.equal(day9.ironbloom.missionId, undefined);
  assert.equal(day9.glassbone.missionId, undefined);
  assert.equal(day9.chitin.missionId, undefined);
  assert.equal(day9.aurelia.missionId, undefined);
  assert.equal(day9.rustborn.missionId, undefined);

  // Day 12 relay timestamps match fracture.md & last-lift.md exactly
  const relay = getDayTwelveRelayWitnesses();
  assert.deepEqual(
    relay.map((r) => r.filmTimestamp),
    ['04:10', '04:19', '04:31', '04:46', '04:55', '05:02']
  );
  assert.ok(HANDOFF_WITNESSES.length >= 13);
  assert.ok(CAMPAIGN_CAST.length >= 60);
});

test('author-note isolation covers all writer/sealed/city staging docs and leaks zero notes to players', () => {
  // Confirm every city/*.md archive file on disk (excluding README.md) is audited
  const cityFilesOnDisk = readdirSync(join(ROOT, 'docs/campaign/city'))
    .filter((f) => f.endsWith('.md') && f !== 'README.md')
    .map((f) => `docs/campaign/city/${f}`)
    .sort();
  assert.deepEqual(
    CITY_ARCHIVE_MANIFEST.map((c) => c.file).sort(),
    cityFilesOnDisk,
    'CITY_ARCHIVE_MANIFEST must cover every docs/campaign/city/*.md archive file'
  );

  // Every author-note exclusion is explicitly unavailable to players
  assert.ok(AUTHOR_NOTE_EXCLUSIONS.length >= 18);
  for (const excl of AUTHOR_NOTE_EXCLUSIONS) {
    assert.equal(excl.audience, 'author_only');
    assert.equal(excl.availableToPlayers, false);
  }

  assert.equal(isSourceAuthorOnly('docs/campaign/notes.md'), true);
  assert.equal(isSourceAuthorOnly('docs/campaign/vesper.md'), true);
  assert.equal(isSourceAuthorOnly('docs/campaign/fracture.md', 'What happened to the Bell'), true);
  assert.equal(isSourceAuthorOnly('docs/campaign/fracture.md', 'The white line · Played in every campaign'), false);

  // Player query helpers return zero author-only entries
  const playerEntries = getPlayerVisibleScriptEntries();
  assert.equal(playerEntries.length, CAMPAIGN_SCRIPT_REGISTER.length);
  for (const entry of playerEntries) {
    assert.equal(entry.audience, 'player');
    assert.equal(entry.availableToPlayers, true);
    assert.equal(isSourceAuthorOnly(entry.source.file, entry.source.section), false);
  }

  // Synthetic author_only guard check & lore callsign drift detection
  const syntheticAuthorNote = {
    ...CAMPAIGN_SCRIPT_REGISTER[0],
    audience: 'author_only' as const,
    availableToPlayers: false,
  };
  assert.equal(isEntryPlayerVisible(syntheticAuthorNote), false);
  const badCallsignReport = validateCampaignNarrative({
    loreCallsigns: { ...loadLoreCallsigns(), rustborn: 'WRONG-CALLSIGN' },
  });
  assert.equal(badCallsignReport.ok, false);
  assert.ok(badCallsignReport.errors.some((e) => e.code === 'LORE_CALLSIGN_DRIFT'));
});

function stripCommentsAndStrings(tsSource: string): string {
  return tsSource.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*|'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|`(?:\\.|[^`\\])*`/g, ' ');
}

test('src/game/campaign/narrative/ stays 100% browser-safe and deterministic', () => {
  const files = walkTsFiles(join(ROOT, 'src/game/campaign/narrative'));
  assert.ok(files.length >= 11, `Expected narrative TS modules, found ${files.length}`);
  const forbiddenCodePatterns = [
    /\bwindow\b/,
    /\bdocument\b/,
    /\blocalStorage\b/,
    /\bsessionStorage\b/,
    /\bMath\.random\s*\(/,
    /\bDate\.now\s*\(/,
    /\bperformance\.now\s*\(/,
  ];
  const forbiddenImportPatterns = [
    /from\s+['"]node:/,
    /from\s+['"][^'"]*(?:\/ui\/|\/net\/|\/i18n\/|\/engine\/|factionLore)/,
  ];
  for (const file of files) {
    const raw = readFileSync(file, 'utf8');
    const codeOnly = stripCommentsAndStrings(raw);
    const rel = file.slice(ROOT.length + 1);
    for (const pattern of forbiddenCodePatterns) {
      assert.equal(pattern.test(codeOnly), false, `${rel} matched forbidden browser/non-deterministic code ${pattern}`);
    }
    for (const pattern of forbiddenImportPatterns) {
      assert.equal(pattern.test(raw), false, `${rel} matched forbidden import ${pattern}`);
    }
  }
});
