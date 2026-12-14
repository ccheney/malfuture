import assert from 'node:assert/strict';
import { describe, test } from 'vite-plus/test';
import { FACTION_SILHOUETTE_KITS, REUSABLE_CITY_KITS } from '../src/assets/campaign/inventory.js';
import { PALETTE } from '../src/assets/palette.js';
import { CAMPAIGN_COMMAND_ORDER, SURVEY_GRID_COORDS } from '../src/game/campaign/index.js';
import { attachCampaignChapterRoster, resolveCampaignChapterRoster } from '../src/game/campaign/chapterRoster.js';
import { loadCampaignMap, validateCampaignMapLayout } from '../src/game/map/campaign/index.js';
import { Simulation } from '../src/game/simulation.js';
import {
  ALTERNATE_CANAL_SHEET_SPEC,
  FACTION_AUTHORING_FIXTURES,
  FAILING_MISSING_HANDOFF_EXAMPLE,
  PASSING_ISOLATED_MISSION_TRACE,
  TINY_AUTHORED_STREET_SPEC,
  TINY_ISOLATED_MISSION_PACKAGE,
  createIsolatedMissionPackage,
  formatIsolatedMissionReport,
  materializeEffectiveMapSpec,
  runIsolatedMissionFieldRehearsal,
  swapAuthoringFixture,
  validateIsolatedMissionPackage,
  type IsolatedMissionTrace,
  type LocalArtOverrides,
} from '../src/game/campaign/authoring/index.js';

describe('Isolated campaign mission authoring & field rehearsal (#350)', () => {
  test('loads tiny 40x35 authored street with 25 A1..E5 cells, zero campaign history, and zero storage writes', () => {
    assert.deepEqual(TINY_AUTHORED_STREET_SPEC.footprint, { widthTiles: 40, heightTiles: 35 });
    assert.deepEqual(TINY_ISOLATED_MISSION_PACKAGE.historyFlags, {});
    assert.deepEqual(TINY_ISOLATED_MISSION_PACKAGE.priorMissions, []);

    const loaded = loadCampaignMap(TINY_AUTHORED_STREET_SPEC);
    const mapCheck = validateCampaignMapLayout(loaded);
    assert.equal(
      mapCheck.valid,
      true,
      `Tiny street layout issues: ${mapCheck.issues.map((i) => i.message).join('; ')}`
    );
    assert.equal(loaded.campaign.namedLocations.length, SURVEY_GRID_COORDS.length);
    for (const coord of SURVEY_GRID_COORDS) {
      assert.ok(loaded.campaign.cells[coord]?.name.trim().length > 0, `Cell ${coord} must have a non-empty name`);
    }

    const pkgCheck = validateIsolatedMissionPackage(TINY_ISOLATED_MISSION_PACKAGE);
    assert.equal(
      pkgCheck.valid,
      true,
      `Package validation issues: ${pkgCheck.issues.map((i) => i.message).join('; ')}`
    );

    // Verify zero browser storage interaction during rehearsal
    const g = globalThis as Record<string, unknown>;
    const priorStorage = g.localStorage;
    const hits: string[] = [];
    g.localStorage = new Proxy(
      {},
      {
        get(_t, key) {
          hits.push(String(key));
          throw new Error(`Unexpected localStorage read: ${String(key)}`);
        },
      }
    );
    try {
      const report = runIsolatedMissionFieldRehearsal(TINY_ISOLATED_MISSION_PACKAGE, PASSING_ISOLATED_MISSION_TRACE);
      assert.equal(report.historyIsolation.zeroPriorHistory, true);
      assert.equal(report.historyIsolation.persistentWrites, 0);
      assert.equal(report.historyIsolation.storageTouched, false);
      assert.deepEqual(hits, []);
    } finally {
      if (priorStorage === undefined) delete g.localStorage;
      else g.localStorage = priorStorage;
    }
  });

  test('swaps faction and chapter cleanly via fixtures (ironbloom Ch 1 -> glassbone Ch 2 -> chitin Ch 5) without touching engine code', () => {
    // Verify all 5 faction fixtures stay aligned with #326 inventory & palette
    const verifiedSkinIds = new Set(REUSABLE_CITY_KITS.flatMap((k) => k.verifiedIds));
    for (const cmd of CAMPAIGN_COMMAND_ORDER) {
      const fx = FACTION_AUTHORING_FIXTURES[cmd];
      const sil = FACTION_SILHOUETTE_KITS[cmd];
      assert.equal(fx.palettePrimaryHex, PALETTE.factions[cmd].primaryHex);
      assert.equal(fx.paletteAccentHex, PALETTE.factions[cmd].accentHex);
      assert.ok(sil.preferredMapThemes.includes(fx.defaultTheme), `${cmd} theme must be in FACTION_SILHOUETTE_KITS`);
      for (const skinId of fx.defaultDistrictSkinIds) {
        assert.ok(verifiedSkinIds.has(skinId), `${cmd} district skin "${skinId}" must exist in REUSABLE_CITY_KITS`);
        assert.ok(
          sil.homeDistrictSkinIds.includes(skinId),
          `${cmd} district skin "${skinId}" must exist in FACTION_SILHOUETTE_KITS`
        );
      }
    }

    const baseIronbloomCh1 = TINY_ISOLATED_MISSION_PACKAGE;
    const glassboneCh2 = swapAuthoringFixture(baseIronbloomCh1, {
      commandId: 'glassbone',
      chapterNumber: 2,
    });
    const chitinCh5 = swapAuthoringFixture(glassboneCh2, {
      commandId: 'chitin',
      chapterNumber: 5,
    });

    // Base package remains unmutated
    assert.equal(baseIronbloomCh1.commandId, 'ironbloom');
    assert.equal(baseIronbloomCh1.chapterNumber, 1);

    // Glassbone Ch 2 swapped unit IDs, theme, art hooks, and Ch 2 roster limits
    assert.equal(glassboneCh2.commandId, 'glassbone');
    assert.equal(glassboneCh2.chapterNumber, 2);
    assert.equal(glassboneCh2.detachment[0].unitType, 'scout');
    assert.equal(glassboneCh2.detachment[0].borrowed, true, 'Glassbone Ch 2 courier bike is borrowed (Ch 3 plan)');
    assert.equal(glassboneCh2.detachment[1].unitType, 'droid');
    assert.equal(glassboneCh2.detachment[1].borrowed, false, 'Glassbone Ch 2 basic droid is earned');
    assert.equal(glassboneCh2.localArtOverrides.themeOverride, 'blackout_megaplex');
    assert.equal(glassboneCh2.localArtOverrides.unitSilhouetteHookIds?.courier, 'glassbone/scout');
    assert.equal(validateIsolatedMissionPackage(glassboneCh2).valid, true);

    // Chitin Ch 5 swapped unit IDs, theme, art hooks, and Ch 5 roster limits (Mantis->Ravager earned, Crusher morph hidden)
    assert.equal(chitinCh5.commandId, 'chitin');
    assert.equal(chitinCh5.chapterNumber, 5);
    assert.equal(chitinCh5.detachment[0].unitType, 'droid');
    assert.equal(chitinCh5.detachment[0].borrowed, false);
    assert.equal(chitinCh5.localArtOverrides.themeOverride, 'acid_marsh');
    assert.equal(chitinCh5.localArtOverrides.unitSilhouetteHookIds?.courier, 'chitin/droid');
    assert.equal(validateIsolatedMissionPackage(chitinCh5).valid, true);

    // Run chapter-specific future-plan rejection traces on Glassbone Ch 2 and Chitin Ch 5
    const ch2Trace: IsolatedMissionTrace = {
      ...PASSING_ISOLATED_MISSION_TRACE,
      id: 'trace:glassbone-ch2-swap',
      steps: [
        // Ch 2 allows power/refinery/droidbay/droid, but MUST reject Ch 3+ factory/tank/upg_crystal_cracking and power hotkey
        { simTick: 2, kind: 'roster.hotkey_attempt', payload: { hotkey: 'tab:vehicles', targetPlanId: 'vehicles' } },
        { simTick: 2, kind: 'roster.hotkey_attempt', payload: { hotkey: 'build:factory', targetPlanId: 'factory' } },
        {
          simTick: 3,
          kind: 'roster.command_attempt',
          payload: { command: 'place_building', targetPlanId: 'factory' },
        },
        { simTick: 3, kind: 'roster.command_attempt', payload: { command: 'train_unit', targetPlanId: 'tank' } },
        {
          simTick: 3,
          kind: 'roster.command_attempt',
          payload: { command: 'research', targetPlanId: 'upg_crystal_cracking' },
        },
        ...PASSING_ISOLATED_MISSION_TRACE.steps.filter((s) => s.simTick >= 6),
      ],
    };
    const gb2Report = runIsolatedMissionFieldRehearsal(glassboneCh2, ch2Trace);
    assert.equal(gb2Report.outcome, 'victory');
    assert.equal(gb2Report.commandId, 'glassbone');
    assert.equal(gb2Report.chapterNumber, 2);
    assert.equal(gb2Report.rosterEnforcement.maxYardTier, 1);
    assert.deepEqual(gb2Report.rosterEnforcement.visibleTabs, ['structures', 'droids']);
    assert.equal(gb2Report.rosterEnforcement.allFutureAttemptsRejected, true);
    assert.equal(gb2Report.rosterEnforcement.rejectedHotkeyAttempts, 2);
    assert.equal(gb2Report.rosterEnforcement.rejectedCommandAttempts, 3);
    assert.equal(gb2Report.artProfile.mapTheme, 'blackout_megaplex');

    const ch5Trace: IsolatedMissionTrace = {
      ...PASSING_ISOLATED_MISSION_TRACE,
      id: 'trace:chitin-ch5-swap',
      steps: [
        // Ch 5 Chitin allows tech/tank/purge/morphDroid, but MUST reject Ch 6 sleeper, Ch 7 helipad/gunship, Ch 8 morphTank/siege
        { simTick: 2, kind: 'roster.hotkey_attempt', payload: { hotkey: 'morphTank', targetPlanId: 'siege' } },
        { simTick: 2, kind: 'roster.hotkey_attempt', payload: { hotkey: 'build:sleeper', targetPlanId: 'sleeper' } },
        {
          simTick: 3,
          kind: 'roster.command_attempt',
          payload: { command: 'place_building', targetPlanId: 'sleeper' },
        },
        { simTick: 3, kind: 'roster.command_attempt', payload: { command: 'train_unit', targetPlanId: 'gunship' } },
        { simTick: 3, kind: 'roster.command_attempt', payload: { command: 'morph_unit', targetPlanId: 'siege' } },
        ...PASSING_ISOLATED_MISSION_TRACE.steps.filter((s) => s.simTick >= 6),
      ],
    };
    const ch5Report = runIsolatedMissionFieldRehearsal(chitinCh5, ch5Trace);
    assert.equal(ch5Report.outcome, 'victory');
    assert.equal(ch5Report.commandId, 'chitin');
    assert.equal(ch5Report.chapterNumber, 5);
    assert.equal(ch5Report.rosterEnforcement.maxYardTier, 3);
    assert.equal(ch5Report.rosterEnforcement.activeHotkeys.includes('morphDroid'), true);
    assert.equal(ch5Report.rosterEnforcement.activeHotkeys.includes('morphTank'), false);
    assert.equal(ch5Report.rosterEnforcement.allFutureAttemptsRejected, true);
    assert.equal(ch5Report.rosterEnforcement.rejectedHotkeyAttempts, 2);
    assert.equal(ch5Report.rosterEnforcement.rejectedCommandAttempts, 3);
    assert.equal(ch5Report.artProfile.mapTheme, 'acid_marsh');

    // Also prove Aurelia (hover courier) and Rustborn swap & finish cleanly on the same tiny street
    for (const [cmd, ch] of [
      ['aurelia', 4],
      ['rustborn', 5],
    ] as const) {
      const swapped = swapAuthoringFixture(baseIronbloomCh1, { commandId: cmd, chapterNumber: ch });
      const rep = runIsolatedMissionFieldRehearsal(swapped, PASSING_ISOLATED_MISSION_TRACE);
      assert.equal(rep.outcome, 'victory', `Expected ${cmd} Ch ${ch} isolated rehearsal to reach victory`);
      assert.equal(rep.courierRecovery.delivered, true);
    }
  });

  test('passing seeded trace records discovery, abandonment, conditional encounter, lost carrier recovery, zero optional reward finish, and #333 hotkey+command rejections deterministically', () => {
    const runA = runIsolatedMissionFieldRehearsal(TINY_ISOLATED_MISSION_PACKAGE, PASSING_ISOLATED_MISSION_TRACE);
    const runB = runIsolatedMissionFieldRehearsal(TINY_ISOLATED_MISSION_PACKAGE, PASSING_ISOLATED_MISSION_TRACE);

    // Deterministic repeatability
    assert.equal(runA.stateHash, runB.stateHash, 'Seeded rehearsal stateHash must be byte-identical across runs');
    assert.equal(runA.reportHash, runB.reportHash, 'Seeded rehearsal reportHash must be byte-identical across runs');
    assert.ok(runA.stateHash.length >= 8);

    // Strictly monotonic ordered event stream
    let prevTick = 0;
    for (let i = 0; i < runA.orderedEvents.length; i++) {
      const ev = runA.orderedEvents[i];
      assert.equal(ev.seq, i + 1);
      assert.ok(ev.simTick >= prevTick);
      prevTick = ev.simTick;
    }

    // 1. Witnessed discovery recorded in ordered event stream
    assert.deepEqual(runA.discoveriesWitnessed, ['disc:valve-booth-ledger']);
    assert.ok(runA.orderedEvents.some((e) => e.source === 'scenario' && e.kind === 'discovery.witnessed'));

    // 2. Optional side job accepted and cleanly abandoned without reward
    assert.equal(runA.sideJob.acceptCount, 1);
    assert.equal(runA.sideJob.abandonCount, 1);
    assert.equal(runA.sideJob.lastAbandonReason, 'returned_to_bay');
    assert.equal(runA.sideJob.rewardClaimed, false);

    // 3. Conditional encounters triggered from witnessed evidence AND reversed via cleared entrance
    assert.ok(runA.encounters.telegraphedGroupIds.includes('grp:shutter-ambush'));
    assert.ok(runA.encounters.emergedGroupIds.includes('grp:shutter-ambush'));
    assert.ok(runA.encounters.clearedEntranceIds.includes('ent:north-alley-post'));
    assert.ok(runA.encounters.reversedGroupIds.includes('grp:alley-flank-patrol'));

    // 4. Lost courier carrier on seep trench B3 -> safe drop on last standable tile C3 -> backup escort recovery & delivery
    assert.equal(runA.courierRecovery.carrierLost, true);
    assert.equal(runA.courierRecovery.lostCarrierUnitId, 101);
    assert.equal(runA.courierRecovery.droppedAtTile?.coord, 'C3');
    assert.equal(runA.courierRecovery.dropTileStandable, true);
    assert.equal(runA.courierRecovery.recoveredByUnitId, 102);
    assert.equal(runA.courierRecovery.recoveryCount, 1);
    assert.equal(runA.courierRecovery.delivered, true);
    assert.equal(runA.courierRecovery.deliveredAtCoord, 'C1');

    // 5. Mission finishes cleanly WITHOUT optional reward
    assert.equal(runA.outcome, 'victory');
    assert.equal(runA.optionalRewardsClaimed, 0);
    assert.deepEqual(runA.paidRewardIds, []);
    assert.equal(runA.handoff.exitTriggered, true);
    assert.equal(runA.handoff.exportedFlags.lantern_row_case_delivered, true);
    assert.equal(runA.actorInvariants.ok, true);

    // 6. Future chapter plan strictly rejected across BOTH HUD hotkeys and net commands
    assert.equal(runA.rosterEnforcement.rejectedHotkeyAttempts, 4);
    assert.equal(runA.rosterEnforcement.rejectedCommandAttempts, 3);
    assert.equal(runA.rosterEnforcement.allFutureAttemptsRejected, true);
    for (const attempt of runA.rosterEnforcement.attempts) {
      assert.equal(attempt.allowed, false);
      assert.ok(attempt.failureCode !== null);
    }

    // Cross-verify the same future plan net commands against a live Simulation bound with #333 chapter roster
    const sim = new Simulation({ mapId: 'rustbasin', seed: 35001, enableAI: false, playerFaction: 'ironbloom' });
    sim.teams[0].credits = 20000;
    sim.teams[0].alloy = 8000;
    attachCampaignChapterRoster(sim, resolveCampaignChapterRoster('ironbloom', 1));
    assert.equal(sim.executeNetCommand(0, 'placeBuilding', { type: 'factory', tx: 22, tz: 22 }), false);
    assert.equal(sim.executeNetCommand(0, 'trainUnit', { type: 'tank' }), false);
    assert.equal(sim.executeNetCommand(0, 'research', { researchId: 'upg_armor_hp' }), false);

    // Human-readable report formatter contains key metrics
    const text = formatIsolatedMissionReport(runA);
    assert.ok(text.includes('Outcome: VICTORY'));
    assert.ok(text.includes('OptionalRewards: 0'));
    assert.ok(text.includes(runA.stateHash));
  });

  test('rejects failing missing-handoff example (missing exit or entry contract) with actionable MISSING_HANDOFF_CONTRACT error', () => {
    const exitCheck = validateIsolatedMissionPackage(FAILING_MISSING_HANDOFF_EXAMPLE);
    assert.equal(exitCheck.valid, false);
    const missingExitIssue = exitCheck.issues.find(
      (i) => i.code === 'MISSING_HANDOFF_CONTRACT' && i.path === 'exitContract'
    );
    assert.ok(missingExitIssue, 'Expected MISSING_HANDOFF_CONTRACT on exitContract');
    assert.ok(missingExitIssue.suggestion && missingExitIssue.suggestion.length > 0);

    assert.throws(
      () => runIsolatedMissionFieldRehearsal(FAILING_MISSING_HANDOFF_EXAMPLE, PASSING_ISOLATED_MISSION_TRACE),
      /MISSING_HANDOFF_CONTRACT/
    );

    const missingEntryPkg = createIsolatedMissionPackage({
      id: 'isolated-missing-entry-example',
      entryContract: null,
    });
    const entryCheck = validateIsolatedMissionPackage(missingEntryPkg);
    assert.equal(entryCheck.valid, false);
    assert.ok(entryCheck.issues.some((i) => i.code === 'MISSING_HANDOFF_CONTRACT' && i.path === 'entryContract'));
  });

  test('contributors can replace the survey sheet AND supply custom localArtOverrides independently without breaking validation', () => {
    // 1. Replace ONLY the survey sheet (45x35 waterfront canal sheet)
    const sheetOnlySwap = swapAuthoringFixture(TINY_ISOLATED_MISSION_PACKAGE, {
      mapSpec: ALTERNATE_CANAL_SHEET_SPEC,
    });
    assert.equal(validateIsolatedMissionPackage(sheetOnlySwap).valid, true);
    const sheetReport = runIsolatedMissionFieldRehearsal(sheetOnlySwap, PASSING_ISOLATED_MISSION_TRACE);
    assert.equal(sheetReport.outcome, 'victory');
    assert.equal(sheetReport.mapId, 'authoring_alt_canal_lock');
    assert.deepEqual(sheetReport.footprint, { widthTiles: 45, heightTiles: 35 });
    assert.equal(sheetReport.courierRecovery.dropTileStandable, true);
    assert.equal(sheetReport.optionalRewardsClaimed, 0);

    // 2. Replace ONLY localArtOverrides without changing the survey sheet
    const customArt: LocalArtOverrides = {
      themeOverride: 'solarpunk',
      districtSkinIds: ['spMarketPavilion', 'spTransitPavilion'],
      landmarkPropOverrides: {
        C1: [{ type: 'spSundialTotem', u: 0.25, v: 0.25, yaw: 0.4, scale: 1.0 }],
        C2: [{ type: 'spArtNouveauLamp', u: 0.18, v: 0.2, yaw: 0 }],
      },
      unitSilhouetteHookIds: {
        courier: 'custom_local/brass_runner',
        escort: 'custom_local/lantern_guard',
      },
      customCommissionRefs: ['local:commission/lantern_row_custom_gate_v1'],
      paletteAccentHex: '#48c9b0',
      audioCueOverrides: {
        musicTrack: 'solarpunk-dawn',
        ambienceCue: 'amb_canal_breeze',
      },
    };
    const artOnlySwap = swapAuthoringFixture(TINY_ISOLATED_MISSION_PACKAGE, {
      localArtOverrides: customArt,
    });
    assert.equal(validateIsolatedMissionPackage(artOnlySwap).valid, true);
    const effectiveSpec = materializeEffectiveMapSpec(artOnlySwap);
    assert.equal(effectiveSpec.theme, 'solarpunk');
    assert.equal(effectiveSpec.cells.C1.props?.[0]?.type, 'spSundialTotem');
    // Original sheet stays completely untouched
    assert.equal(TINY_AUTHORED_STREET_SPEC.theme, 'triad_foundry');

    const artReport = runIsolatedMissionFieldRehearsal(artOnlySwap, PASSING_ISOLATED_MISSION_TRACE);
    assert.equal(artReport.outcome, 'victory');
    assert.equal(artReport.mapId, 'authoring_tiny_lantern_row');
    assert.equal(artReport.artProfile.mapTheme, 'solarpunk');
    assert.equal(artReport.artProfile.paletteAccentHex, '#48c9b0');
    assert.equal(artReport.artProfile.unitSilhouetteHooks.courier, 'custom_local/brass_runner');
    assert.deepEqual(artReport.artProfile.customCommissionRefs, ['local:commission/lantern_row_custom_gate_v1']);
    assert.deepEqual(artReport.artProfile.landmarkOverrideCoords, ['C1', 'C2']);

    // 3. Replace BOTH sheet and custom art independently in one package
    const bothSwap = swapAuthoringFixture(TINY_ISOLATED_MISSION_PACKAGE, {
      mapSpec: ALTERNATE_CANAL_SHEET_SPEC,
      localArtOverrides: customArt,
    });
    const bothReport = runIsolatedMissionFieldRehearsal(bothSwap, PASSING_ISOLATED_MISSION_TRACE);
    assert.equal(bothReport.outcome, 'victory');
    assert.equal(bothReport.mapId, 'authoring_alt_canal_lock');
    assert.equal(bothReport.artProfile.mapTheme, 'solarpunk');

    // 4. Invalid localArtOverrides (bad hex or out-of-range u/v) fail validation cleanly
    const badArtPkg = createIsolatedMissionPackage({
      localArtOverrides: {
        paletteAccentHex: 'not-a-hex',
        landmarkPropOverrides: {
          C1: [{ type: 'streetLamp', u: 1.5, v: 0.5 }],
        },
      },
    });
    const badArtCheck = validateIsolatedMissionPackage(badArtPkg);
    assert.equal(badArtCheck.valid, false);
    assert.equal(
      badArtCheck.issues.filter((i) => i.code === 'INVALID_LOCAL_ART_OVERRIDE').length,
      2,
      'Expected invalid hex and out-of-bounds prop coordinates to report INVALID_LOCAL_ART_OVERRIDE'
    );
  });
});
