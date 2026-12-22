import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { BUILDINGS, POWERS, RESEARCH, UNITS } from '../src/game/config.js';
import { DIRECTIVES, DOCTRINES } from '../src/game/strategySystem.js';
import {
  CAMPAIGN_BROADCAST_ORDER,
  CAMPAIGN_CATALOG,
  CAMPAIGN_CATALOG_SCHEMA_VERSION,
  CAMPAIGN_COMMAND_ORDER,
  CAMPAIGN_ENDING_ID,
  CAMPAIGN_EVENT_KINDS,
  CAMPAIGN_EVENT_SCHEMA_VERSION,
  CAMPAIGN_HOME_VISIT_UNLOCK_MISSIONS,
  MINIMAL_CHECKPOINT_ID,
  MINIMAL_EXAMPLE_SCENARIO,
  MINIMAL_SIDE_JOB_ID,
  MINIMAL_SIDE_JOB_REWARD_ID,
  SURVEY_GRID_COORDS,
  assertValidCampaignCatalog,
  assertValidCampaignScenario,
  collectCatalogSourceSheets,
  createCampaignEventBus,
  createMinimalScenarioSession,
  detectDependencyCycles,
  getAllCampaignHomeVisits,
  getAllCampaignMissions,
  getCampaignBroadcast,
  getCampaignCommand,
  getCampaignHome,
  getCampaignHomeVisit,
  getCampaignMission,
  isValidCampaignEventEnvelope,
  validateCampaignCatalog,
  validateCampaignScenario,
  type CampaignCatalog,
  type CampaignCommandId,
  type CampaignScenarioContract,
} from '../src/game/campaign/index.js';

const ROOT = resolve(import.meta.dirname, '..');
const resolveDiskSheet = (sheetPath: string): boolean => existsSync(resolve(ROOT, sheetPath));

function cloneCatalog(): CampaignCatalog {
  return structuredClone(CAMPAIGN_CATALOG);
}

function cloneScenario(): CampaignScenarioContract {
  return structuredClone(MINIMAL_EXAMPLE_SCENARIO);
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

test('catalog validates cleanly: 5 commands, 9 ordered missions each, 3 home visits (after 1/4/7), 1 shared ending, all sheets resolved', () => {
  const result = validateCampaignCatalog(CAMPAIGN_CATALOG, { resolveSheet: resolveDiskSheet });
  assert.equal(result.valid, true, result.issues.map((i) => i.message).join('\n'));
  assert.doesNotThrow(() => assertValidCampaignCatalog(CAMPAIGN_CATALOG, { resolveSheet: resolveDiskSheet }));

  assert.equal(CAMPAIGN_CATALOG.schemaVersion, CAMPAIGN_CATALOG_SCHEMA_VERSION);
  assert.deepEqual(CAMPAIGN_CATALOG.commandOrder, ['ironbloom', 'glassbone', 'chitin', 'aurelia', 'rustborn']);

  const allMissions = getAllCampaignMissions();
  const allVisits = getAllCampaignHomeVisits();
  assert.equal(allMissions.length, 45, 'Expected 45 missions across 5 commands');
  assert.equal(allVisits.length, 15, 'Expected 15 home visits across 5 commands');
  assert.equal(CAMPAIGN_CATALOG.ending.id, CAMPAIGN_ENDING_ID);
  assert.equal(CAMPAIGN_CATALOG.ending.relayLegs.length, 6);
  assert.equal(Object.keys(CAMPAIGN_CATALOG.ending.roadChoices).length, 5);
  assert.equal(
    CAMPAIGN_COMMAND_ORDER.reduce((n, id) => n + CAMPAIGN_CATALOG.ending.roadChoices[id].options.length, 0),
    10,
    'Shared ending must include 10 passenger lift outcomes (2 per command)'
  );

  for (const broadcastId of CAMPAIGN_BROADCAST_ORDER) {
    assert.ok(getCampaignBroadcast(broadcastId), `Missing canonical broadcast ${broadcastId}`);
  }

  for (const cmdId of CAMPAIGN_COMMAND_ORDER) {
    const cmd = getCampaignCommand(cmdId);
    assert.equal(cmd.missions.length, 9);
    assert.equal(getCampaignHome(cmdId)?.id, `${cmdId}-home`);
    assert.equal(getCampaignHome(`${cmdId}-home`)?.commandId, cmdId);
    assert.deepEqual(
      cmd.home.visits.map((v) => v.id),
      [`${cmdId}-visit-1`, `${cmdId}-visit-2`, `${cmdId}-visit-3`]
    );
    assert.deepEqual(
      cmd.home.visits.map((v) => v.unlockedAfterMissionId),
      CAMPAIGN_HOME_VISIT_UNLOCK_MISSIONS.map((n) => `${cmdId}-0${n}`)
    );
    for (let i = 1; i <= 9; i++) {
      const mid = `${cmdId}-0${i}`;
      const mission = getCampaignMission(mid);
      assert.ok(mission, `Lookup failed for ${mid}`);
      assert.equal(Object.keys(mission.map.grid).length, 25);
    }
    for (let vi = 1; vi <= 3; vi++) {
      assert.ok(getCampaignHomeVisit(`${cmdId}-visit-${vi}`));
    }
  }
});

test('every campaign operation sheet, faction book, and core reference doc resolves and matches sheet titles & A1..E5 grids', () => {
  const catalogSheets = new Set(collectCatalogSourceSheets());
  const opsRoot = join(ROOT, 'docs/campaign/operations');
  const expectedOpsSheets: string[] = [
    'docs/campaign/operations/README.md',
    'docs/campaign/operations/field-guide.md',
    'docs/campaign/operations/last-lift.md',
  ];
  for (const cmdId of CAMPAIGN_COMMAND_ORDER) {
    expectedOpsSheets.push(`docs/campaign/${cmdId}.md`, `docs/campaign/operations/${cmdId}/home.md`);
    for (let i = 1; i <= 9; i++) {
      expectedOpsSheets.push(`docs/campaign/operations/${cmdId}/0${i}.md`);
    }
  }
  for (const required of [
    'docs/campaign/README.md',
    'docs/campaign/progression.md',
    'docs/campaign/interludes.md',
    'docs/campaign/fracture.md',
    'docs/campaign/notes.md',
    ...expectedOpsSheets,
  ]) {
    assert.ok(catalogSheets.has(required), `Catalog missing source sheet ${required}`);
    assert.equal(resolveDiskSheet(required), true, `Source sheet not found on disk: ${required}`);
  }

  // Verify every disk file in docs/campaign/operations/{faction}/ is referenced in catalog
  for (const cmdId of CAMPAIGN_COMMAND_ORDER) {
    for (const file of readdirSync(join(opsRoot, cmdId)).filter((f) => f.endsWith('.md'))) {
      const rel = `docs/campaign/operations/${cmdId}/${file}`;
      assert.ok(catalogSheets.has(rel), `Disk operation sheet ${rel} is not registered in CAMPAIGN_CATALOG`);
    }
  }

  // Verify every mission title and A1..E5 survey grid matches its markdown source sheet
  const cols = ['A', 'B', 'C', 'D', 'E'] as const;
  for (const mission of getAllCampaignMissions()) {
    const raw = readFileSync(resolve(ROOT, mission.sourceSheet), 'utf8');
    const lines = raw.split(/\r?\n/);
    const sheetTitle = lines[0].replace(/^#\s+/, '').trim();
    assert.equal(mission.title, sheetTitle, `Title drift on ${mission.id}`);
    for (const line of lines) {
      const m = /^\|\s*([1-5])\s*\|\s*([^|]+)\|\s*([^|]+)\|\s*([^|]+)\|\s*([^|]+)\|\s*([^|]+)\|/.exec(line);
      if (!m) continue;
      const row = m[1];
      for (let c = 0; c < 5; c++) {
        const coord = `${cols[c]}${row}` as (typeof SURVEY_GRID_COORDS)[number];
        assert.equal(mission.map.grid[coord], m[c + 2].trim(), `Grid drift on ${mission.id} ${coord}`);
      }
    }
  }
});

test('chapter progression plans align with canonical game config IDs and faction restrictions', () => {
  const validBuildings = new Set(Object.keys(BUILDINGS));
  const validUnits = new Set(Object.keys(UNITS));
  const validResearch = new Set(Object.keys(RESEARCH));
  const validPowers = new Set(Object.keys(POWERS));
  const validDoctrines = new Set(Object.keys(DOCTRINES));
  const validDirectives = new Set(Object.keys(DIRECTIVES));

  for (const mission of getAllCampaignMissions()) {
    const plans = mission.chapterPlans;
    for (const b of plans.buildings) {
      assert.ok(validBuildings.has(b), `${mission.id} unknown building ${b}`);
      const allowed = BUILDINGS[b].allowedFactions;
      if (allowed) {
        assert.ok(allowed.includes(mission.commandId), `${mission.id} disallowed building ${b}`);
      }
    }
    for (const u of plans.units) {
      assert.ok(validUnits.has(u), `${mission.id} unknown unit ${u}`);
      const allowed = UNITS[u].allowedFactions;
      if (allowed) {
        assert.ok(allowed.includes(mission.commandId), `${mission.id} disallowed unit ${u}`);
      }
    }
    for (const r of plans.research) {
      assert.ok(validResearch.has(r), `${mission.id} unknown research ${r}`);
      const allowed = (RESEARCH[r] as { allowedFactions?: readonly string[] }).allowedFactions;
      if (allowed) {
        assert.ok(allowed.includes(mission.commandId), `${mission.id} disallowed research ${r}`);
      }
    }
    for (const p of plans.powers) assert.ok(validPowers.has(p), `${mission.id} unknown power ${p}`);
    for (const d of plans.doctrines) assert.ok(validDoctrines.has(d), `${mission.id} unknown doctrine ${d}`);
    for (const dir of plans.directives) assert.ok(validDirectives.has(dir), `${mission.id} unknown directive ${dir}`);
  }
});

test('campaign modules stay 100% deterministic, browser-safe, and free of forbidden globals or imports', () => {
  const files = walkTsFiles(join(ROOT, 'src/game/campaign'));
  assert.ok(files.length >= 12, `Expected at least 12 campaign source modules, got ${files.length}`);

  const rawForbiddenPatterns: Array<[RegExp, string]> = [
    [/['"]node:/, 'node:* import'],
    [/from\s+['"][^'"]*(?:\/ui\/|\/net\/|\/i18n\/|\/engine\/(?!math\.js['"])|factionLore)/, 'disallowed layer import'],
  ];
  const codeForbiddenPatterns: Array<[RegExp, string]> = [
    [/\b(?:window|document|localStorage|sessionStorage)\b/, 'browser global'],
    [/Math\.random\s*\(/, 'Math.random()'],
    [/Date\.now\s*\(/, 'Date.now()'],
    [/performance\.now\s*\(/, 'performance.now()'],
  ];

  for (const file of files) {
    const src = readFileSync(file, 'utf8');
    for (const [pattern, label] of rawForbiddenPatterns) {
      assert.equal(pattern.test(src), false, `Forbidden ${label} found in ${file.slice(ROOT.length + 1)}`);
    }
    const stripped = src
      .replace(/\/\*[\s\S]*?\*\//g, ' ')
      .replace(/\/\/[^\n]*/g, ' ')
      .replace(/'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|`(?:\\.|[^`\\])*`/g, "''");
    for (const [pattern, label] of codeForbiddenPatterns) {
      assert.equal(pattern.test(stripped), false, `Forbidden ${label} found in ${file.slice(ROOT.length + 1)}`);
    }
  }
});

test('typed event bus publishes versioned events with stable IDs across all campaign categories', () => {
  const bus = createCampaignEventBus({ scenarioId: 'ironbloom-09', commandId: 'ironbloom' });
  const receivedKinds: string[] = [];
  const rewardEvents: string[] = [];
  const handoffEvents: number[] = [];

  const unsubAll = bus.subscribe((ev) => receivedKinds.push(ev.kind));
  const unsubReward = bus.subscribeCategory('reward', (ev) => rewardEvents.push(ev.id));
  const unsubHandoff = bus.subscribeKind('scripted.relay_handoff', (ev) => handoffEvents.push(ev.payload.handoffOrder));

  const e1 = bus.publish(
    'discovery.witnessed',
    {
      discoveryId: 'pier-gold',
      coord: 'E5',
      witnessUnitId: 12,
      witnessLabel: 'K-9 Striker',
      summary: 'Gold roof flashes',
    },
    { simTick: 20, simSec: 1.0 }
  );
  bus.publish(
    'order.issued',
    { orderId: 'drop-leaf', issuer: 'Forge-Marshal', summary: 'Drop west gate leaf flat', coord: 'C2' },
    { simTick: 40, simSec: 2.0 }
  );
  bus.publish(
    'scripted.relay_handoff',
    {
      handoffOrder: 5,
      fromCommandId: 'aurelia',
      toCommandId: 'ironbloom',
      carrierUnitType: 'droid',
      plateCoord: 'E5',
      coreRecovered: false,
    },
    { simTick: 60, simSec: 3.0 }
  );
  bus.publish(
    'side_job.accepted',
    { sideJobId: 'ironbloom-09:side:worker-weight', unitId: 14, acceptCoord: 'D1' },
    { simTick: 80, simSec: 4.0 }
  );
  bus.publish(
    'checkpoint.saved',
    {
      checkpointId: 'ironbloom-09:cp:leaf-flat-on-ground',
      beforeIrreversibleEventId: 'ironbloom-09:evt:final-white-line',
      preservedFields: ['road_state', 'paid_favors'],
      paidFavorCount: 0,
    },
    { simTick: 100, simSec: 5.0 }
  );
  bus.publish(
    'retry.restored_checkpoint',
    { checkpointId: 'ironbloom-09:cp:leaf-flat-on-ground', attemptNumber: 2, duplicatePayoutsBlocked: [] },
    { simTick: 100, simSec: 5.0 }
  );
  const e7 = bus.publish(
    'reward.field_grant_delivered',
    { grantId: 'spare-bearing', credits: 0, alloy: 400, heldAtDepotOverflow: true },
    { simTick: 120, simSec: 6.0 }
  );
  bus.publish(
    'order.docking_committed',
    { endingId: CAMPAIGN_ENDING_ID, carrierUnitId: 12, coreId: 'singularity-core-original' },
    { simTick: 140, simSec: 7.0 }
  );
  bus.publish(
    'order.lift_selected',
    {
      endingId: CAMPAIGN_ENDING_ID,
      commandId: 'ironbloom',
      optionId: 'ironbloom-lift-dies',
      roadName: 'The foundry road',
    },
    { simTick: 160, simSec: 8.0 }
  );
  bus.publish(
    'completion.ending_finished',
    { endingId: CAMPAIGN_ENDING_ID, commandId: 'ironbloom', chosenLiftOptionId: 'ironbloom-lift-dies' },
    { simTick: 180, simSec: 9.0 }
  );

  unsubAll();
  unsubReward();
  unsubHandoff();

  assert.equal(e1.schemaVersion, CAMPAIGN_EVENT_SCHEMA_VERSION);
  assert.equal(e1.id, 'ironbloom-09:1:discovery.witnessed');
  assert.equal(e7.id, 'ironbloom-09:7:reward.field_grant_delivered');
  assert.deepEqual(rewardEvents, ['ironbloom-09:7:reward.field_grant_delivered']);
  assert.deepEqual(handoffEvents, [5]);
  assert.equal(receivedKinds.length, 10);
  assert.ok(CAMPAIGN_EVENT_KINDS.length >= 20);

  const log = bus.exportLog();
  assert.equal(log.schemaVersion, CAMPAIGN_EVENT_SCHEMA_VERSION);
  assert.equal(log.lastSeq, 10);
  assert.ok(log.events.every((ev) => isValidCampaignEventEnvelope(ev)));

  // Reject malformed event envelopes
  assert.equal(isValidCampaignEventEnvelope({ ...e1, schemaVersion: 99 }), false);
  assert.equal(isValidCampaignEventEnvelope({ ...e1, id: 'tampered-id' }), false);
  assert.equal(isValidCampaignEventEnvelope({ ...e1, category: 'reward' }), false);
  assert.equal(isValidCampaignEventEnvelope({ ...e1, simTick: -1 }), false);
});

test('validator rejects missing references, duplicate IDs, orphan prerequisites, cross-command deps, cycles, and missing sheets with actionable diagnostics', () => {
  // 1. Missing references (broadcast, cross-link, checkpoint objective, source sheet)
  const missingRefCatalog = cloneCatalog();
  const ib1 = missingRefCatalog.commands.ironbloom.missions[0] as unknown as {
    narrative: { broadcastBefore?: string };
    crossLinks: Array<{
      targetMissionId: string;
      sharedIncident: string;
      relationship: string;
      runtimeDependency: boolean;
    }>;
    sourceSheet: string;
  };
  ib1.narrative.broadcastBefore = 'broadcast-nonexistent';
  ib1.crossLinks = [
    { targetMissionId: 'ghost-99', sharedIncident: 'Missing', relationship: 'concurrent', runtimeDependency: false },
  ];
  ib1.sourceSheet = 'docs/campaign/operations/ironbloom/does-not-exist.md';

  const missingRes = validateCampaignCatalog(missingRefCatalog, { resolveSheet: resolveDiskSheet });
  assert.equal(missingRes.valid, false);
  assert.ok(
    missingRes.issues.some((i) => i.code === 'MISSING_REFERENCE' && i.offendingIds.includes('broadcast-nonexistent'))
  );
  assert.ok(missingRes.issues.some((i) => i.code === 'MISSING_REFERENCE' && i.offendingIds.includes('ghost-99')));
  assert.ok(
    missingRes.issues.some((i) => i.code === 'MISSING_SOURCE_SHEET' && i.message.includes('does-not-exist.md'))
  );

  // 2. Duplicate IDs (mission ID & lift option ID)
  const dupCatalog = cloneCatalog();
  (dupCatalog.commands.glassbone.missions[1] as unknown as { id: string }).id = 'ironbloom-01';
  (dupCatalog.ending.roadChoices.glassbone.options[0] as unknown as { id: string }).id = 'ironbloom-lift-dies';
  const dupRes = validateCampaignCatalog(dupCatalog);
  assert.equal(dupRes.valid, false);
  assert.ok(dupRes.issues.some((i) => i.code === 'DUPLICATE_ID' && i.offendingIds.includes('ironbloom-01')));
  assert.ok(dupRes.issues.some((i) => i.code === 'DUPLICATE_ID' && i.offendingIds.includes('ironbloom-lift-dies')));

  // 3. Orphan prerequisites & cross-command prerequisite
  const orphanCatalog = cloneCatalog();
  (orphanCatalog.commands.chitin.missions[2] as unknown as { prerequisites: string[] }).prerequisites = ['chitin-99'];
  (orphanCatalog.commands.aurelia.missions[3] as unknown as { prerequisites: string[] }).prerequisites = [];
  (orphanCatalog.commands.rustborn.missions[1] as unknown as { prerequisites: string[] }).prerequisites = [
    'ironbloom-01',
  ];
  const orphanRes = validateCampaignCatalog(orphanCatalog);
  assert.equal(orphanRes.valid, false);
  assert.ok(orphanRes.issues.some((i) => i.code === 'ORPHAN_PREREQUISITE' && i.offendingIds.includes('chitin-99')));
  assert.ok(orphanRes.issues.some((i) => i.code === 'ORPHAN_PREREQUISITE' && i.offendingIds.includes('aurelia-04')));
  assert.ok(
    orphanRes.issues.some(
      (i) =>
        i.code === 'CROSS_COMMAND_PREREQUISITE' &&
        i.offendingIds.includes('rustborn-02') &&
        i.offendingIds.includes('ironbloom-01')
    )
  );

  // 4. Cycles in mission prerequisites (with exact cycle path)
  const cycleCatalog = cloneCatalog();
  (cycleCatalog.commands.ironbloom.missions[1] as unknown as { prerequisites: string[] }).prerequisites = [
    'ironbloom-03',
  ];
  (cycleCatalog.commands.ironbloom.missions[2] as unknown as { prerequisites: string[] }).prerequisites = [
    'ironbloom-02',
  ];
  const cycleRes = validateCampaignCatalog(cycleCatalog);
  assert.equal(cycleRes.valid, false);
  const cycleIssue = cycleRes.issues.find((i) => i.code === 'PREREQUISITE_CYCLE');
  assert.ok(cycleIssue, 'Expected PREREQUISITE_CYCLE issue');
  assert.ok(cycleIssue.cyclePath && cycleIssue.cyclePath.length >= 3, 'Expected cyclePath array');
  assert.equal(cycleIssue.cyclePath[0], cycleIssue.cyclePath[cycleIssue.cyclePath.length - 1]);
  assert.ok(cycleIssue.message.includes('->'), `Expected arrow cycle path in message: ${cycleIssue.message}`);

  // Direct multi-node & self-loop cycle detection
  const cycles = detectDependencyCycles(
    new Map([
      ['a', ['b']],
      ['b', ['c']],
      ['c', ['a']],
      ['self', ['self']],
    ])
  );
  assert.equal(cycles.length, 2);
  assert.ok(cycles.some((c) => c.join('->') === 'a->b->c->a'));
  assert.ok(cycles.some((c) => c.join('->') === 'self->self'));

  // 5. Structural & faction restriction rejections (4 commands, wrong home visit unlock, disallowed unit/building)
  const structuralCatalog = cloneCatalog();
  (structuralCatalog as unknown as { commandOrder: CampaignCommandId[] }).commandOrder = [
    'ironbloom',
    'glassbone',
    'chitin',
    'aurelia',
  ];
  delete (structuralCatalog.commands as unknown as Record<string, unknown>).rustborn;
  (
    structuralCatalog.commands.ironbloom.home.visits[0] as unknown as { unlockedAfterMissionId: string }
  ).unlockedAfterMissionId = 'ironbloom-02';
  (structuralCatalog.commands.ironbloom.missions[5].chapterPlans as unknown as { buildings: string[] }).buildings.push(
    'sleeper'
  );
  const structRes = validateCampaignCatalog(structuralCatalog);
  assert.equal(structRes.valid, false);
  assert.ok(structRes.issues.some((i) => i.code === 'INVALID_COMMAND_COUNT'));
  assert.ok(structRes.issues.some((i) => i.code === 'INVALID_HOME_VISIT_UNLOCK'));
  assert.ok(
    structRes.issues.some((i) => i.code === 'INVALID_ROSTER_RESTRICTION' && i.offendingIds.includes('sleeper'))
  );

  // 6. Scenario-level cycle, orphan objective prereq, invalid grid coord, missing checkpoint trigger
  const badScenario = cloneScenario();
  (badScenario as unknown as { objectives: Array<Record<string, unknown>> }).objectives = [
    { id: 'o1', title: 'One', priority: 'primary', kind: 'reach', targetCoords: ['Z9'], prerequisites: ['o2'] },
    { id: 'o2', title: 'Two', priority: 'primary', kind: 'reach', prerequisites: ['o1', 'missing-obj'] },
  ];
  const badScenarioRes = validateCampaignScenario(badScenario);
  assert.equal(badScenarioRes.valid, false);
  assert.ok(badScenarioRes.issues.some((i) => i.code === 'PREREQUISITE_CYCLE' && i.cyclePath?.includes('o1')));
  assert.ok(
    badScenarioRes.issues.some((i) => i.code === 'ORPHAN_PREREQUISITE' && i.offendingIds.includes('missing-obj'))
  );
  assert.ok(badScenarioRes.issues.some((i) => i.code === 'MISSING_REFERENCE' && i.offendingIds.includes('Z9')));
  assert.ok(
    badScenarioRes.issues.some((i) => i.code === 'MISSING_REFERENCE' && i.offendingIds.includes(MINIMAL_CHECKPOINT_ID))
  );
});

test('minimal example scenario validates and proves side-job accept/abandon/complete one-time reward and checkpoint retry + clean restart', () => {
  assert.doesNotThrow(() => assertValidCampaignScenario(MINIMAL_EXAMPLE_SCENARIO, { resolveSheet: resolveDiskSheet }));

  const session = createMinimalScenarioSession();

  // Discover witness and save checkpoint BEFORE irreversible gate crossing (and before side job completes)
  session.witnessLayby(1, { simTick: 20, simSec: 1.0 });
  const cp = session.saveCheckpointBeforeIrreversibleEvent({ simTick: 40, simSec: 2.0 });
  assert.equal(cp.checkpointId, MINIMAL_CHECKPOINT_ID);
  assert.deepEqual(cp.publicKnowledgeIds, ['briefing:gate-47-clock', 'witness:may-at-b3']);

  // Side job lifecycle: accept -> abandon via ordinary move order -> re-accept -> complete (pays reward once)
  session.acceptSideJob(1, { simTick: 60, simSec: 3.0 });
  assert.equal(session.getState().sideJobStatus, 'active');

  session.abandonSideJob('move_order', { simTick: 80, simSec: 4.0 });
  assert.equal(session.getState().sideJobStatus, 'available');

  session.acceptSideJob(2, { simTick: 100, simSec: 5.0 });
  const firstCompletion = session.completeSideJob({ simTick: 120, simSec: 6.0 });
  assert.equal(firstCompletion.paidNow, true);
  assert.equal(session.getState().sideJobStatus, 'completed');
  assert.equal(session.getState().roadState['B4-C4'], 'shortcut_open');
  assert.deepEqual(session.getState().paidRewardIds, [MINIMAL_SIDE_JOB_REWARD_ID]);

  // Attempt fails before irreversible crossing -> retry from checkpoint
  session.failAttempt('Search party lost at the jack pit', { simTick: 140, simSec: 7.0 });
  assert.equal(session.getState().status, 'defeat');

  const restored = session.retryFromCheckpoint({ simTick: 160, simSec: 8.0 });
  assert.equal(restored, true);
  assert.equal(session.getState().attemptNumber, 2);
  assert.equal(session.getState().status, 'running');
  assert.equal(session.getState().scoutObjectiveDone, true);
  assert.equal(session.getState().roadState['B4-C4'], 'clothesline_blocked');

  // Re-doing the side job after retry opens the local shortcut but MUST NOT pay the one-time reward twice
  session.acceptSideJob(2, { simTick: 180, simSec: 9.0 });
  const retryCompletion = session.completeSideJob({ simTick: 200, simSec: 10.0 });
  assert.equal(retryCompletion.paidNow, false);

  const rewardPaidEvents = session.bus.getHistory().filter((e) => e.kind === 'reward.side_job_paid');
  assert.equal(rewardPaidEvents.length, 1, 'One-time side job reward must never pay out twice across retries');
  const sideJobCompletedEvents = session.bus.getHistory().filter((e) => e.kind === 'side_job.completed');
  assert.equal(sideJobCompletedEvents.length, 2);
  assert.equal(sideJobCompletedEvents[0].payload.rewardAlreadyPaid, false);
  assert.equal(sideJobCompletedEvents[1].payload.rewardAlreadyPaid, true);
  assert.equal(sideJobCompletedEvents[1].payload.sideJobId, MINIMAL_SIDE_JOB_ID);

  // Commit irreversible gate crossing -> victory
  session.commitIrreversibleGateCrossing({ simTick: 220, simSec: 11.0 });
  assert.equal(session.getState().status, 'victory');
  assert.equal(session.getState().irreversibleCommitted, true);

  // Clean restart resets mission state and clears checkpoint cleanly
  session.cleanRestart({ simTick: 240, simSec: 12.0 });
  const restarted = session.getState();
  assert.equal(restarted.attemptNumber, 3);
  assert.equal(restarted.status, 'running');
  assert.equal(restarted.scoutObjectiveDone, false);
  assert.equal(restarted.irreversibleCommitted, false);
  assert.equal(restarted.checkpoint, null);
  assert.equal(restarted.roadState['B4-C4'], 'clothesline_blocked');
  assert.ok(session.bus.getHistory().some((e) => e.kind === 'retry.clean_restart'));
  assert.ok(session.bus.getHistory().every((e) => isValidCampaignEventEnvelope(e)));
});
