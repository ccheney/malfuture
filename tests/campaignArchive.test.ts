import { createHash } from 'node:crypto';
import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { CAMPAIGN_AUDIO_CUE_MAP, isThreeNoteFractureCue } from '../src/engine/campaign/index.js';
import {
  ARCHIVE_COLLECTION_IDS,
  ARCHIVE_INVESTIGATION_IDS,
  CIVILIAN_ARCHIVE_COLLECTIONS,
  CIVILIAN_ARCHIVE_INVESTIGATIONS,
  CIVILIAN_ARCHIVE_ITEMS,
  PRESS_EDITIONS,
  RADIO_88_4_SEGMENTS,
  createArchiveLedger,
  createArchiveLedgerFromProfile,
  createArchiveVoiceController,
  findAuthorNoteLeaks,
  getArchiveItem,
  isArchiveItemSafeForPlayer,
  projectArchiveReaderView,
  recordArchiveEncounter,
  recordSceneryLoss,
  recoverMissedArchiveItem,
  resolveArchiveRecoveryOptions,
  sanitizeArchiveText,
  syncArchiveLedgerToProfile,
  validateCivilianArchive,
  verifyZeroArchiveMainPlotCompleteness,
  type ArchiveReaderContext,
  type ArchiveVoiceStopReason,
  type CivilianArchiveItem,
} from '../src/game/campaign/archive/index.js';
import { AUTHOR_NOTE_EXCLUSIONS, CITY_ARCHIVE_MANIFEST } from '../src/game/campaign/narrative/continuity.js';
import { SCRIPT_ENTRY_BY_ID } from '../src/game/campaign/narrative/register/index.js';
import {
  createFreshCampaignProfileStore,
  recordLastFreightCard,
  recordMissionVictory,
} from '../src/game/campaign/profiles.js';
import { createCampaignArchiveDrawer } from '../src/ui/campaignArchive.js';
import { installGlobalFakeDom } from './testDom.js';

const ROOT = resolve(import.meta.dirname, '..');

function stripCommentsAndStrings(tsSource: string): string {
  return tsSource.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*|'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|`(?:\\.|[^`\\])*`/g, ' ');
}

test('indexes all 10 city collections on disk, 12 press editions, 11 radio segments, and 5 linked investigations with real audio cues', () => {
  const validAudioCueIds = new Set(CAMPAIGN_AUDIO_CUE_MAP.keys());
  const forbiddenAudioCueIds = new Set(
    [...CAMPAIGN_AUDIO_CUE_MAP.values()].filter((c) => isThreeNoteFractureCue(c)).map((c) => c.cueId)
  );
  assert.ok(forbiddenAudioCueIds.has('chime:3note:fracture'));

  const readCityDoc = (relPath: string): string | null => {
    const abs = join(ROOT, relPath);
    return existsSync(abs) ? readFileSync(abs, 'utf8') : null;
  };
  const report = validateCivilianArchive({
    validAudioCueIds,
    forbiddenAudioCueIds,
    fileExists: (relPath) => existsSync(join(ROOT, relPath)),
    readFile: readCityDoc,
  });

  assert.deepEqual(report.errors, [], `Archive validation errors: ${JSON.stringify(report.errors, null, 2)}`);
  assert.equal(report.ok, true);
  assert.equal(report.summary.collectionCount, 10);
  assert.equal(report.summary.pressEditionCount, 12);
  assert.equal(report.summary.radioSegmentCount, 11);
  assert.equal(report.summary.investigationCount, 5);
  assert.equal(report.summary.authorLeakCount, 0);
  assert.ok(report.summary.itemCount >= 65);

  // Confirm 1-to-1 coverage of every docs/campaign/city/*.md archive file on disk
  const cityFilesOnDisk = readdirSync(join(ROOT, 'docs/campaign/city'))
    .filter((f) => f.endsWith('.md') && f !== 'README.md')
    .map((f) => `docs/campaign/city/${f}`)
    .sort();
  assert.deepEqual(CIVILIAN_ARCHIVE_COLLECTIONS.map((c) => c.sourceSheet).sort(), cityFilesOnDisk);
  assert.deepEqual(
    CIVILIAN_ARCHIVE_COLLECTIONS.map((c) => c.manifestId).sort(),
    CITY_ARCHIVE_MANIFEST.map((m) => m.id).sort()
  );
  assert.deepEqual(
    CIVILIAN_ARCHIVE_COLLECTIONS.map((c) => c.id),
    [...ARCHIVE_COLLECTION_IDS]
  );

  // Press editions span Day 1..Day 12 with exact item-level publication timestamps
  assert.deepEqual(
    PRESS_EDITIONS.map((e) => e.inWorldDay),
    [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]
  );
  assert.equal(PRESS_EDITIONS[0].broadcastTimestamp, '05:17');
  assert.equal(PRESS_EDITIONS[11].broadcastTimestamp, '04:30');

  // Radio 88.4 segments span Years 17-80 archives + Year 83 Days 2, 5, 8, 11, 12
  assert.equal(RADIO_88_4_SEGMENTS.length, 11);
  assert.equal(RADIO_88_4_SEGMENTS[5].itemId, 'radio-06-noreen-fruit');
  assert.equal(RADIO_88_4_SEGMENTS[10].inWorldDay, 12);

  // All 5 linked investigations link across multiple collections & real #327 script register entries
  assert.deepEqual(
    CIVILIAN_ARCHIVE_INVESTIGATIONS.map((i) => i.id),
    [...ARCHIVE_INVESTIGATION_IDS]
  );
  for (const inv of CIVILIAN_ARCHIVE_INVESTIGATIONS) {
    assert.ok(inv.itemIds.length >= 2, `${inv.id} must link multiple archive items`);
    assert.ok(inv.linkedScriptEntryIds.length >= 2, `${inv.id} must link verified #327 script entries`);
    const collectionsTouched = new Set(inv.itemIds.map((id) => getArchiveItem(id)?.collectionId));
    assert.ok(collectionsTouched.size >= 2, `${inv.id} must span multiple city collections`);
    for (const scriptId of inv.linkedScriptEntryIds) {
      const entry = SCRIPT_ENTRY_BY_ID.get(scriptId);
      assert.ok(entry && entry.audience === 'player' && entry.availableToPlayers);
    }
  }

  // Publication date vs embedded older artifact date distinction preserved explicitly
  const reelF = getArchiveItem('ships-reel-f');
  assert.ok(reelF?.publicationDate.includes('Year 81'));
  assert.ok(reelF?.embeddedArtifactDate?.includes('Year 64'));
  const orbital = getArchiveItem('exchange-orbital-credit');
  assert.ok(orbital?.publicationDate.includes('Year 82'));
  assert.ok(orbital?.embeddedArtifactDate?.includes('Year 14'));
  const higherLease = getArchiveItem('higher-lease-68');
  assert.ok(higherLease?.publicationDate.includes('Day 10'));
  assert.ok(higherLease?.embeddedArtifactDate?.includes('Year 68'));
  const sella = getArchiveItem('seven-rooms-02-sella');
  assert.ok(sella?.embeddedArtifactDate?.includes('Year 3'));
});

test('hard author-note exclusion strips staging footers and rejects author-only notes at validation and projection time', () => {
  // Confirm zero catalog items leak any snippet from AUTHOR_NOTE_EXCLUSIONS
  const allExclusionSnippets = AUTHOR_NOTE_EXCLUSIONS.flatMap((e) => e.forbiddenSnippets);
  for (const item of CIVILIAN_ARCHIVE_ITEMS) {
    assert.equal(isArchiveItemSafeForPlayer(item), true);
    const combined = `${item.title} ${item.subtitle ?? ''} ${item.publicationDate} ${item.audioDescription} ${item.silentTranscriptText}`;
    assert.deepEqual(findAuthorNoteLeaks(combined), [], `Author leak in ${item.itemId}`);
    const lower = combined.toLowerCase();
    for (const snip of allExclusionSnippets) {
      assert.equal(lower.includes(snip.toLowerCase()), false, `${item.itemId} leaked "${snip}"`);
    }
  }

  // Sanitizer strips real staging footers & meta directives from disk markdown files
  for (const [relPath, forbiddenPhrase] of [
    ['docs/campaign/city/seven-rooms.md', 'She makes it out even if the building falls'],
    ['docs/campaign/city/commons.md', 'Leave the window of the evening seller lit'],
    ['docs/campaign/city/late.md', 'Use the stalls as fragments along the alleys'],
    ['docs/campaign/city/higher.md', 'For the player who kept the dog'],
    ['docs/campaign/city/radio.md', 'Play one in each campaign.'],
    ['docs/campaign/city/inside.md', 'Keep the school lesson until after'],
    ['docs/campaign/city/ships.md', 'The driver who went back'],
  ] as const) {
    const raw = readFileSync(join(ROOT, relPath), 'utf8');
    const clean = sanitizeArchiveText(raw);
    assert.equal(
      clean.toLowerCase().includes(forbiddenPhrase.toLowerCase()),
      false,
      `sanitizeArchiveText failed to strip "${forbiddenPhrase}" from ${relPath}`
    );
  }

  // Synthetic author-note injection is rejected immediately by runtime guard
  const sample = getArchiveItem('press-day-01') as CivilianArchiveItem;
  const poisonedNote: CivilianArchiveItem = {
    ...sample,
    silentTranscriptText: `${sample.silentTranscriptText}\nWhere to find it. She makes it out even if the building falls.`,
  };
  assert.equal(isArchiveItemSafeForPlayer(poisonedNote), false);
  const poisonedSource: CivilianArchiveItem = {
    ...sample,
    sourceSheet: 'docs/campaign/notes.md',
  };
  assert.equal(isArchiveItemSafeForPlayer(poisonedSource), false);
  const poisonedVesper: CivilianArchiveItem = {
    ...sample,
    sourceSheet: 'docs/campaign/vesper.md',
  };
  assert.equal(isArchiveItemSafeForPlayer(poisonedVesper), false);
});

test('preserves exact encounter order, enforces day/witness knowledge gates, and supports silent reading + optional voice stop on urgent order/close', () => {
  let ledger = createArchiveLedger('glassbone');
  const day2Ctx: ArchiveReaderContext = {
    commandId: 'glassbone',
    currentDay: 2,
    fractureCompleted: false,
    silentReadingMode: false,
    voicePlaybackEnabled: true,
  };

  // Future-day and post-Fracture items are strictly rejected on Day 2
  const futurePress = recordArchiveEncounter(ledger, { itemId: 'press-day-08', context: day2Ctx });
  assert.equal(futurePress.added, false);
  const futureMail = recordArchiveEncounter(ledger, { itemId: 'after-nine-minutes', context: day2Ctx });
  assert.equal(futureMail.added, false);

  // Witness/clue-gated ceiling lesson cannot be discovered before witnessing fourth clutch
  const day4NoClue: ArchiveReaderContext = {
    commandId: 'chitin',
    currentDay: 4,
    fractureCompleted: false,
    witnessedClueIds: [],
  };
  const chLedger = createArchiveLedger('chitin');
  assert.equal(recordArchiveEncounter(chLedger, { itemId: 'inside-ceiling-lesson', context: day4NoClue }).added, false);
  const day4WithClue: ArchiveReaderContext = { ...day4NoClue, witnessedClueIds: ['chitin-03-fourth-clutch'] };
  assert.equal(
    recordArchiveEncounter(chLedger, { itemId: 'inside-ceiling-lesson', context: day4WithClue }).added,
    true
  );

  // Record encounters in deliberately non-chronological / cross-collection order
  for (const id of ['late-spill', 'radio-05-dema-sol', 'press-day-01', 'exchange-index'] as const) {
    const res = recordArchiveEncounter(ledger, { itemId: id, context: day2Ctx });
    assert.equal(res.added, true);
    ledger = res.ledger;
  }
  // Idempotent re-encounter preserves original index
  const dup = recordArchiveEncounter(ledger, { itemId: 'late-spill', context: day2Ctx });
  assert.equal(dup.added, false);
  assert.equal(dup.encounter?.encounterIndex, 0);

  const view = projectArchiveReaderView(ledger, day2Ctx);
  assert.deepEqual(
    view.entries.map((e) => e.item.itemId),
    ['late-spill', 'radio-05-dema-sol', 'press-day-01', 'exchange-index']
  );

  // Silent reading & optional voice controller
  const played: string[] = [];
  const stopped: Array<{ cueId: string; reason: ArchiveVoiceStopReason }> = [];
  const voice = createArchiveVoiceController({
    silentReadingMode: true,
    onPlayCue: (cueId) => played.push(cueId),
    onStopCue: (cueId, reason) => stopped.push({ cueId, reason }),
  });

  const demaItem = getArchiveItem('radio-05-dema-sol') as CivilianArchiveItem;
  assert.equal(voice.playItem(demaItem), false, 'Silent mode must never trigger voice playback');
  assert.equal(played.length, 0);

  // Turn off silent mode -> voice plays -> urgent order stops immediately
  voice.setSilentReadingMode(false);
  voice.setVoicePlaybackEnabled(true);
  assert.equal(voice.playItem(demaItem), true);
  assert.deepEqual(played, ['comm:score:glassbone-dema-sol-club']);
  voice.handleUrgentOrder();
  assert.deepEqual(stopped[0], { cueId: 'comm:score:glassbone-dema-sol-club', reason: 'urgent_order' });
  assert.equal(voice.getState().activeItemId, null);

  // Re-play and verify close stops immediately
  assert.equal(voice.playItem(demaItem), true);
  voice.handleClose();
  assert.equal(stopped[1].reason, 'close');
  assert.equal(voice.getState().activeCueId, null);
});

test('recovers missed items and items whose primary scenery was destroyed via documented alternate recovery paths without spoiling future days', () => {
  let ledger = createArchiveLedger('ironbloom');
  // Acid Bridgehead weigh office burns on Day 3!
  ledger = recordSceneryLoss(ledger, 'acid-bridgehead-weigh-office');

  const day3Ctx: ArchiveReaderContext = {
    commandId: 'ironbloom',
    currentDay: 3,
    fractureCompleted: false,
    completedMissionIds: ['ironbloom-01', 'ironbloom-02'],
    destroyedSceneryIds: ['acid-bridgehead-weigh-office'],
  };

  // Primary scenery lost -> Clerk Bast backup / rolling school recovery is immediately eligible for seven-rooms-03-ad
  const sceneryOptions = resolveArchiveRecoveryOptions(ledger, 'seven-rooms-03-ad', day3Ctx);
  assert.ok(sceneryOptions.some((o) => o.reason === 'scenery_destroyed'));
  const recScenery = recoverMissedArchiveItem(ledger, { itemId: 'seven-rooms-03-ad', context: day3Ctx });
  assert.equal(recScenery.added, true);
  assert.equal(recScenery.encounter?.discoverySource, 'alternate_recovery');
  assert.equal(recScenery.encounter?.recoveryReason, 'scenery_destroyed');
  ledger = recScenery.ledger;

  // Missed item from completed Mission 2 (seven-rooms-02-sella) is recoverable at home desk
  const missedOptions = resolveArchiveRecoveryOptions(ledger, 'seven-rooms-02-sella', day3Ctx);
  assert.ok(missedOptions.some((o) => o.reason === 'missed_in_mission'));
  const recMissed = recoverMissedArchiveItem(ledger, { itemId: 'seven-rooms-02-sella', context: day3Ctx });
  assert.equal(recMissed.added, true);
  assert.equal(recMissed.encounter?.recoveryReason, 'missed_in_mission');
  ledger = recMissed.ledger;

  // Future-day items CANNOT be pulled early through alternate recovery
  assert.deepEqual(resolveArchiveRecoveryOptions(ledger, 'seven-rooms-07-claim', day3Ctx), []);
  assert.deepEqual(resolveArchiveRecoveryOptions(ledger, 'press-day-11', day3Ctx), []);
  assert.equal(recoverMissedArchiveItem(ledger, { itemId: 'press-day-11', context: day3Ctx }).added, false);

  // Declined home visit item (Mrs. Sesil Year 28 cookery tape) is recoverable on Day 5+
  let rbLedger = createArchiveLedger('rustborn');
  const rbDay5Ctx: ArchiveReaderContext = {
    commandId: 'rustborn',
    currentDay: 5,
    fractureCompleted: false,
    completedMissionIds: ['rustborn-01', 'rustborn-02', 'rustborn-03', 'rustborn-04'],
    declinedHomeVisitIds: ['rustborn-visit-1'],
  };
  const rbRec = recoverMissedArchiveItem(rbLedger, { itemId: 'seven-rooms-05-cookery', context: rbDay5Ctx });
  assert.equal(rbRec.added, true);
  rbLedger = rbRec.ledger;
  const rbView = projectArchiveReaderView(rbLedger, rbDay5Ctx);
  assert.equal(rbView.entries[0].recoveredViaAlternate, true);
  assert.ok(rbView.entries[0].recoveryBadgeLabel?.includes('RECOVERED'));
});

test('early chapter replay hides all future headlines while preserving standing collection, and fresh second faction sees zero future headlines', () => {
  // 1. Ironbloom completes the entire campaign (Days 1..12 + Fracture) and discovers items across the whole timeline
  let store = createFreshCampaignProfileStore();
  for (let m = 1; m <= 9; m += 1) {
    store = recordMissionVictory(store, {
      missionId: `ironbloom-0${m}` as `ironbloom-0${1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9}`,
      commandId: 'ironbloom',
    }).store;
  }
  store = recordLastFreightCard(store, { commandId: 'ironbloom', optionId: 'ironbloom-lift-dies' }).store;

  let ibLedger = createArchiveLedger('ironbloom');
  const postFractureCtx: ArchiveReaderContext = {
    commandId: 'ironbloom',
    currentDay: 'post-fracture',
    fractureCompleted: true,
  };
  const fullRunItems = [
    'press-day-01',
    'ships-reel-a',
    'press-day-02',
    'seven-rooms-02-sella',
    'press-day-06',
    'press-day-10',
    'press-day-11',
    'press-day-12',
    'radio-10-last-request',
    'after-month-11-heist',
  ] as const;
  for (const id of fullRunItems) {
    const res = recordArchiveEncounter(ibLedger, { itemId: id, context: postFractureCtx });
    assert.equal(res.added, true, `Failed to record ${id}`);
    ibLedger = res.ledger;
  }
  store = syncArchiveLedgerToProfile(store, ibLedger).store;

  // 2. Replay Mission 2 (Day 2!) after completing the campaign -> ZERO Day 3-12 or Post-Fracture headlines!
  const replayView = projectArchiveReaderView(ibLedger, {
    commandId: 'ironbloom',
    currentDay: 'post-fracture',
    replayMissionId: 'ironbloom-02',
    fractureCompleted: true,
  });
  assert.equal(replayView.replayActive, true);
  assert.equal(replayView.effectiveDay, 2);
  assert.equal(replayView.standingEncounterCount, fullRunItems.length);
  assert.equal(replayView.hiddenFutureEncounterCount, 6);
  assert.deepEqual(
    replayView.entries.map((e) => e.item.itemId),
    ['press-day-01', 'ships-reel-a', 'press-day-02', 'seven-rooms-02-sella']
  );
  for (const avail of replayView.availableDayItems) {
    assert.ok(avail.inWorldDay !== 'post-fracture' && avail.inWorldDay <= 2, `Leaked future item ${avail.itemId}`);
  }
  for (const opp of replayView.recoverableOpportunities) {
    assert.ok(opp.inWorldDay !== 'post-fracture' && opp.inWorldDay <= 2, `Leaked future recovery ${opp.itemId}`);
  }
  // Investigation thread during Mission 2 replay must NOT leak Day 11 plate or Day 11 claim!
  const craneReplay = replayView.investigations.find((i) => i.id === 'inv-old-cranes-hand');
  assert.ok(craneReplay);
  assert.equal(craneReplay.discoveredItemIds.includes('press-day-11'), false);
  assert.equal(craneReplay.discoveredItemIds.includes('seven-rooms-07-claim'), false);

  // Standing ledger was NEVER mutated; returning to post-Fracture restores all 10 items immediately
  const standingView = projectArchiveReaderView(ibLedger, postFractureCtx);
  assert.equal(standingView.replayActive, false);
  assert.equal(standingView.entries.length, fullRunItems.length);

  // 3. Fresh second faction (Glassbone Day 1) started after Ironbloom Day 12 -> ZERO future headlines or Ironbloom items!
  const gbFreshLedger = createArchiveLedgerFromProfile(store.commands.glassbone);
  assert.equal(gbFreshLedger.encounters.length, 0);
  const gbDay1View = projectArchiveReaderView(gbFreshLedger, {
    commandId: 'glassbone',
    currentDay: 1,
    fractureCompleted: false,
  });
  assert.equal(gbDay1View.entries.length, 0);
  assert.equal(gbDay1View.investigations.length, 0);
  for (const avail of gbDay1View.availableDayItems) {
    assert.equal(avail.inWorldDay, 1, `Fresh second faction leaked non-Day-1 item ${avail.itemId}`);
  }
  // Even if an Ironbloom ledger is erroneously passed to a Glassbone context, command isolation blocks 100% of items
  const crossCommandView = projectArchiveReaderView(ibLedger, {
    commandId: 'glassbone',
    currentDay: 1,
    fractureCompleted: false,
  });
  assert.equal(crossCommandView.entries.length, 0);
  assert.equal(crossCommandView.investigations.length, 0);
});

test('skipping every civilian archive item still unlocks 100% of mandatory mission objectives, broadcasts, and Last Lift plot beats across all 5 commands', () => {
  const report = verifyZeroArchiveMainPlotCompleteness();
  assert.deepEqual(report.issues, [], `Optional-plot violations: ${JSON.stringify(report.issues, null, 2)}`);
  assert.equal(report.ok, true);
  assert.deepEqual(report.verifiedCommands, ['ironbloom', 'glassbone', 'chitin', 'aurelia', 'rustborn']);
});

function collectDomText(node: Element): string {
  const parts: string[] = [];
  if (node.textContent) parts.push(node.textContent);
  for (let i = 0; i < node.children.length; i += 1) {
    parts.push(collectDomText(node.children[i]));
  }
  return parts.join(' ');
}

test('direct-DOM civilian archive drawer renders encounter order, linked threads, recovery, silent/voice toggles, Escape/arrow keys, zero counters, and cyan contrast', () => {
  const keyListeners: Array<(e: Event) => void> = [];
  const fireKey = (key: string) => {
    const evt = { type: 'keydown', key, preventDefault() {} } as unknown as Event;
    for (const fn of [...keyListeners]) fn(evt);
  };
  const dom = installGlobalFakeDom({
    extraWindow: {
      addEventListener(type: string, fn: (e: Event) => void) {
        if (type === 'keydown') keyListeners.push(fn);
      },
      removeEventListener(type: string, fn: (e: Event) => void) {
        if (type === 'keydown') {
          const idx = keyListeners.indexOf(fn);
          if (idx >= 0) keyListeners.splice(idx, 1);
        }
      },
    },
  });
  try {
    const played: string[] = [];
    const stopped: Array<{ cueId: string; reason: ArchiveVoiceStopReason }> = [];
    let latestLedger = createArchiveLedger('ironbloom');
    latestLedger = recordSceneryLoss(latestLedger, 'acid-bridgehead-weigh-office');

    const day3Ctx: ArchiveReaderContext = {
      commandId: 'ironbloom',
      currentDay: 3,
      fractureCompleted: false,
      completedMissionIds: ['ironbloom-01', 'ironbloom-02'],
      destroyedSceneryIds: ['acid-bridgehead-weigh-office'],
    };

    latestLedger = recordArchiveEncounter(latestLedger, { itemId: 'press-day-01', context: day3Ctx }).ledger;
    latestLedger = recordArchiveEncounter(latestLedger, { itemId: 'seven-rooms-02-sella', context: day3Ctx }).ledger;
    latestLedger = recordArchiveEncounter(latestLedger, { itemId: 'exchange-brass-child', context: day3Ctx }).ledger;

    const drawer = createCampaignArchiveDrawer({
      onPlayVoice: (cueId) => played.push(cueId),
      onStopVoice: (cueId, reason) => stopped.push({ cueId, reason }),
      onLedgerChange: (next) => {
        latestLedger = next;
      },
    });

    const view = drawer.open(latestLedger, day3Ctx);
    assert.equal(drawer.isOpen(), true);
    assert.equal(view.entries.length, 3);
    assert.equal(drawer.getSelectedItemId(), 'press-day-01');
    assert.equal(drawer.encounterList.children.length, 3);
    assert.equal(drawer.encounterList.children[0].getAttribute('data-item-id'), 'press-day-01');
    assert.equal(drawer.encounterList.children[1].getAttribute('data-item-id'), 'seven-rooms-02-sella');
    assert.equal(drawer.encounterList.children[2].getAttribute('data-item-id'), 'exchange-brass-child');

    // ArrowDown and ArrowUp navigate in exact encounter order
    fireKey('ArrowDown');
    assert.equal(drawer.getSelectedItemId(), 'seven-rooms-02-sella');
    fireKey('ArrowUp');
    assert.equal(drawer.getSelectedItemId(), 'press-day-01');
    fireKey('ArrowDown');
    assert.equal(drawer.getSelectedItemId(), 'seven-rooms-02-sella');

    // Linked investigation chip is visible for encountered thread items and navigates on click
    const threadCard = drawer.investigationsList.querySelector('[data-investigation-id="inv-old-cranes-hand"]');
    assert.ok(threadCard, 'Expected inv-old-cranes-hand thread card on Sella deposition');
    const brassChip = threadCard.querySelector('[data-item-id="exchange-brass-child"]');
    assert.ok(brassChip, 'Expected discovered Brass & Child chip in thread');
    assert.equal(
      threadCard.querySelector('[data-item-id="press-day-11"]'),
      null,
      'Future Day 11 item must stay hidden'
    );
    (brassChip as HTMLElement).click();
    assert.equal(drawer.getSelectedItemId(), 'exchange-brass-child');

    // Optional voice play -> urgent order stops immediately -> silent mode blocks voice
    assert.equal(drawer.playSelectedVoice(), true);
    assert.equal(played.length, 1);
    drawer.handleUrgentOrder();
    assert.equal(stopped[0].reason, 'urgent_order');
    assert.equal(drawer.toggleSilentReadingMode(true), true);
    assert.equal(drawer.playSelectedVoice(), false);
    assert.equal(drawer.btnVoiceToggle.disabled, true);
    const audioDescNode = drawer.articlePane.querySelector<HTMLElement>('.campaign-archive-audio-desc');
    assert.equal(audioDescNode?.textContent, view.entries[2].audioDescription);
    assert.equal(audioDescNode?.hidden, false);

    // Scenery-loss desk recovery works directly from drawer
    assert.equal(drawer.recoverySection.hidden, false);
    assert.equal(drawer.recoverOpportunity('seven-rooms-03-ad'), true);
    assert.equal(drawer.getSelectedItemId(), 'seven-rooms-03-ad');
    assert.equal(latestLedger.encounters.length, 4);
    const articleText = collectDomText(drawer.articlePane);
    assert.ok(articleText.includes('RECOVERED'));

    // Zero completion counters and zero author-only leaks in full rendered drawer DOM tree
    const renderedText = collectDomText(drawer.root);
    assert.ok(renderedText.length > 200, 'Expected full rendered archive DOM text');
    assert.equal(/\d+\s*\/\s*\d+/.test(renderedText), false, 'Archive drawer must not show completion counters');
    assert.deepEqual(findAuthorNoteLeaks(renderedText), []);

    // Early chapter replay badge hides Day 3 recovered item when replaying Mission 2
    const replayView = drawer.update(latestLedger, {
      ...day3Ctx,
      replayMissionId: 'ironbloom-02',
    });
    assert.equal(replayView.effectiveDay, 2);
    assert.equal(drawer.replayBadge.hidden, false);
    assert.equal(drawer.encounterList.querySelector('[data-item-id="seven-rooms-03-ad"]'), null);

    // Escape closes drawer cleanly and stops voice
    drawer.toggleSilentReadingMode(false);
    drawer.playSelectedVoice();
    fireKey('Escape');
    assert.equal(drawer.isOpen(), false);
    assert.equal(stopped[stopped.length - 1].reason, 'close');

    drawer.dispose();
    assert.equal(keyListeners.length, 0, 'dispose() must remove keydown listener');
  } finally {
    dom.restore();
  }

  // Archive styles belong to the standalone scene tools.
  const archiveCss = readFileSync(join(ROOT, 'tools/campaign/styles/campaignArchive.css'), 'utf8');
  assert.ok(archiveCss.includes('.campaign-archive-drawer'));
  assert.ok(archiveCss.includes('.campaign-archive-row.is-selected'));
  assert.ok(archiveCss.includes('color: #06121a;'));
  assert.match(readFileSync(join(ROOT, 'tools/campaign/stage.css'), 'utf8'), /styles\/campaignArchive\.css/);
  assert.doesNotMatch(readFileSync(join(ROOT, 'styles/hud/mission.css'), 'utf8'), /\.campaign-archive-|\.fcmp-/);
});

test('src/game/campaign/archive/ stays 100% pure, deterministic, and browser-safe', () => {
  const archiveDir = join(ROOT, 'src/game/campaign/archive');
  const files = readdirSync(archiveDir)
    .filter((f) => f.endsWith('.ts'))
    .map((f) => join(archiveDir, f));
  assert.equal(files.length, 4);

  const forbiddenCode = [
    /\bwindow\b/,
    /\bdocument\b/,
    /\blocalStorage\b/,
    /\bsessionStorage\b/,
    /\bMath\.random\s*\(/,
    /\bDate\.now\s*\(/,
    /\bperformance\.now\s*\(/,
  ];
  const forbiddenImports = [/from\s+['"]node:/, /from\s+['"][^'"]*(?:\/ui\/|\/net\/|\/i18n\/|\/engine\/|factionLore)/];

  for (const file of files) {
    const raw = readFileSync(file, 'utf8');
    const codeOnly = stripCommentsAndStrings(raw);
    const rel = file.slice(ROOT.length + 1);
    for (const pattern of forbiddenCode) {
      assert.equal(pattern.test(codeOnly), false, `${rel} matched forbidden code ${pattern}`);
    }
    for (const pattern of forbiddenImports) {
      assert.equal(pattern.test(raw), false, `${rel} matched forbidden import ${pattern}`);
    }
  }
});

test('every visible archive text matches one unique packaged English reading', () => {
  const dir = join(ROOT, 'assets/sfx/voices/en/campaign/archive');
  const ledger = JSON.parse(readFileSync(join(dir, 'provenance.json'), 'utf8')) as {
    files: { itemId: string; textSha256: string; audioSha256: string; integratedLufs: number; truePeakDbtp: number }[];
  };
  const hash = (data: Buffer | string) => createHash('sha256').update(data).digest('hex');
  assert.equal(ledger.files.length, CIVILIAN_ARCHIVE_ITEMS.length);
  assert.equal(new Set(ledger.files.map((f) => f.audioSha256)).size, CIVILIAN_ARCHIVE_ITEMS.length);
  for (const item of CIVILIAN_ARCHIVE_ITEMS) {
    const record = ledger.files.find((f) => f.itemId === item.itemId)!;
    assert.equal(hash(sanitizeArchiveText(item.silentTranscriptText)), record.textSha256, item.itemId);
    assert.equal(hash(readFileSync(join(dir, item.itemId + '.mp3'))), record.audioSha256, item.itemId);
    assert.ok(Math.abs(record.integratedLufs + 17.5) < 1 && record.truePeakDbtp <= -1);
  }
});

test('the first newspaper is readable, and switching entries, stopping, finishing or closing releases its own audio', () => {
  const dom = installGlobalFakeDom();
  try {
    const plays: string[] = [];
    const stops: string[] = [];
    const finishes: (() => void)[] = [];
    const drawer = createCampaignArchiveDrawer({
      playRecording: (url, done) => {
        plays.push(url);
        finishes.push(done);
        return () => {
          stops.push(url);
          done();
        };
      },
    });
    const view = drawer.open(createArchiveLedger('ironbloom'), {
      commandId: 'ironbloom',
      currentDay: 1,
      fractureCompleted: false,
    });
    assert.equal(view.entries[0].item.itemId, 'press-day-01');
    assert.ok(view.availableDayItems.every((item) => item.inWorldDay === 1));
    drawer.btnVoiceToggle.click();
    assert.match(plays[0], /archive\/press-day-01\.mp3$/);
    assert.equal(drawer.btnVoiceToggle.textContent, 'Stop');
    drawer.btnVoiceToggle.click();
    assert.deepEqual(stops, [plays[0]]);
    assert.equal(drawer.btnVoiceToggle.textContent, 'Play reading');
    drawer.btnVoiceToggle.click();
    assert.ok(drawer.recoverOpportunity(view.recoverableOpportunities[0].itemId));
    assert.equal(stops.length, 2);
    drawer.btnVoiceToggle.click();
    assert.notEqual(plays[2], plays[0]);
    finishes[2]();
    assert.equal(drawer.btnVoiceToggle.getAttribute('aria-pressed'), 'false');
    drawer.btnVoiceToggle.click();
    drawer.close();
    assert.equal(stops.length, 3);
    drawer.dispose();
  } finally {
    dom.restore();
  }
});
