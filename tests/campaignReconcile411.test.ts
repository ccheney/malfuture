import { describe, expect, it } from 'vitest';
import { CAMPAIGN_AUDIO_CUE_MAP } from '../src/engine/campaign/audioCueSheet.js';
import { CAMPAIGN_SCORE_TRACK_MAP } from '../src/engine/campaign/scoreCatalog.js';
import { CAMPAIGN_SFX_CATALOG_MAP } from '../src/engine/campaign/sfxCatalog.js';
import { VOICE_LINE_BY_ID } from '../src/engine/campaign/voiceCatalog.js';
import { ORIGINAL_CORE_ID } from '../src/game/campaign/coreRelay/index.js';
import { LAST_LIFT_CLOSING_BEATS } from '../src/game/campaign/finale/index.js';
import { CAMPAIGN_COMMAND_ORDER } from '../src/game/campaign/types.js';
import {
  RADIO_ORDER_APPROACH_COMMANDS,
  reconcileAllSixSharedBattles,
  verifyFiveFinalApproachesInRadioOrder,
  verifySharedBattlesAndFinalApproaches411,
  verifyTenManifestsAndMultiProfileIsolation,
} from '../src/game/campaign/verification/sharedBattlesReconciliation.js';

function cueExistsInPackagedCatalogs(cueId: string): boolean {
  return (
    CAMPAIGN_AUDIO_CUE_MAP.has(cueId) ||
    CAMPAIGN_SFX_CATALOG_MAP.has(cueId) ||
    CAMPAIGN_SCORE_TRACK_MAP.has(cueId) ||
    VOICE_LINE_BY_ID.has(cueId) ||
    CAMPAIGN_SFX_CATALOG_MAP.has(`sfx:${cueId}`) ||
    CAMPAIGN_SCORE_TRACK_MAP.has(`music:${cueId}`) ||
    CAMPAIGN_AUDIO_CUE_MAP.has(`sfx:${cueId}`) ||
    CAMPAIGN_AUDIO_CUE_MAP.has(`music:${cueId}`)
  );
}

describe('Shared Battles & Five Final Approaches Reconciliation (#411)', () => {
  it('Acceptance Check 1: reconciles both participating faction views across all six shared battles (sound, landmarks, paperwork, optional branch compatibility)', () => {
    const report = reconcileAllSixSharedBattles();
    expect(report.errors, `Shared battle errors: ${report.errors.join('; ')}`).toEqual([]);
    expect(report.passed).toBe(true);
    expect(report.battles).toHaveLength(6);
    expect(report.totalBranchCombinationsVerified).toBe(43);

    expect(report.battles.map((b) => [b.id, b.missionAId, b.missionBId])).toEqual([
      ['acid-bridgehead', 'ironbloom-03', 'rustborn-03'],
      ['vitrix-basin', 'chitin-03', 'aurelia-03'],
      ['maglev-ringline', 'ironbloom-04', 'glassbone-04'],
      ['harbor-exchange', 'aurelia-04', 'rustborn-04'],
      ['slag-delta', 'ironbloom-06', 'chitin-06'],
      ['terrace-mesa', 'aurelia-06', 'rustborn-06'],
    ]);

    for (const battle of report.battles) {
      expect(battle.passed, `${battle.id} reconciliation failed`).toBe(true);
      expect(battle.continuityRecordMatched, `${battle.id} continuity record`).toBe(true);
      expect(battle.soundCheck.passed, `${battle.id} sound check`).toBe(true);
      expect(battle.soundCheck.bothHaveSilentCaptions, `${battle.id} silent captions`).toBe(true);
      expect(battle.landmarkCheck.passed, `${battle.id} landmark check`).toBe(true);
      expect(battle.landmarkCheck.matchedAnchorsCount).toBe(battle.landmarkCheck.totalAnchorsCount);
      expect(battle.landmarkCheck.mapAValid && battle.landmarkCheck.mapBValid).toBe(true);
      expect(battle.landmarkCheck.skirmishEchoMatches).toBe(true);
      expect(battle.paperworkCheck.passed, `${battle.id} paperwork check`).toBe(true);
      expect(battle.paperworkCheck.authorNoteLeaks).toBe(0);
      expect(battle.branchCheck.passed, `${battle.id} branch check`).toBe(true);
      expect(battle.branchCheck.allCompatible).toBe(true);
      expect(battle.branchCheck.liveEvaluatorPassed).toBe(true);

      for (const cueId of [...battle.soundCheck.collectedCueIdsA, ...battle.soundCheck.collectedCueIdsB]) {
        expect(cueExistsInPackagedCatalogs(cueId), `Unresolved audio cue "${cueId}" in ${battle.id}`).toBe(true);
      }
    }
  });

  it('Acceptance Check 2: plays all five final approaches in strict radio order with single Bell, exact timestamps, zero remote sight, and Fracture stage parity', () => {
    const report = verifyFiveFinalApproachesInRadioOrder();
    expect(report.errors, `Day 12 relay errors: ${report.errors.join('; ')}`).toEqual([]);
    expect(report.passed).toBe(true);
    expect(report.coreId).toBe(ORIGINAL_CORE_ID);
    expect(report.timestamps).toEqual(['04:10', '04:19', '04:31', '04:46', '04:55', '05:02']);
    expect(report.timestampsStrictlyMonotonic).toBe(true);
    expect(report.duplicateCoreBlocked).toBe(true);
    expect(report.transportBypassBlocked).toBe(true);
    expect(report.socketBonusesDisabled).toBe(true);
    expect(report.coreRelayContractsOk).toBe(true);
    expect(report.fractureContractsOk).toBe(true);
    expect(report.continuousChainInvariantsOk).toBe(true);

    expect(report.legs.map((l) => l.commandId)).toEqual([...RADIO_ORDER_APPROACH_COMMANDS]);
    expect(report.legs.map((l) => [l.startTime, l.handoffTime, l.carrierUnitType])).toEqual([
      ['04:10', '04:19', 'engineer'],
      ['04:19', '04:31', 'droid'],
      ['04:31', '04:46', 'scout'],
      ['04:46', '04:55', 'skimmer'],
      ['04:55', '05:02', 'droid'],
    ]);

    for (const leg of report.legs) {
      expect(leg.missionEvaluatorPassed, `Leg ${leg.order} evaluator`).toBe(true);
      expect(leg.continuousChainHandoffOk, `Leg ${leg.order} continuous handoff`).toBe(true);
      expect(leg.singleCoreCount, `Leg ${leg.order} singleton Bell`).toBe(1);
      expect(leg.speedReducedTo65Pct, `Leg ${leg.order} 0.65x speed`).toBe(true);
      expect(leg.stealthBlocked, `Leg ${leg.order} stealth blocked`).toBe(true);
      expect(leg.noThreeNoteChimeInMission09, `Leg ${leg.order} no 3-note chime`).toBe(true);
      expect(leg.offMapSightBlocked, `Leg ${leg.order} off-map sight blocked`).toBe(true);
      expect(leg.fractureDispatchAligned, `Leg ${leg.order} dispatch parity`).toBe(true);
    }

    expect(report.fractureParityByCommand).toHaveLength(5);
    for (const row of report.fractureParityByCommand) {
      expect(row.passed, `FractureStage parity for ${row.commandId}`).toBe(true);
      expect(row.otherLegDispatchCount).toBe(4);
      expect(row.zeroRemoteSightOnDispatches).toBe(true);
      expect(row.indefiniteWhiteLineWaitVerified).toBe(true);
      expect(row.implicitDockRejected).toBe(true);
      expect(row.explicitDockFiredAllSixStages).toBe(true);
      expect(row.horizonTransitionExact).toBe(true);
      expect(row.threeNoteChimeFiredExactlyOnce).toBe(true);
    }
  });

  it('Acceptance Check 3: exercises all ten Last Lift manifests, native carryover defect fixes, post-Fracture archive dates, and strict multi-profile isolation', () => {
    const report = verifyTenManifestsAndMultiProfileIsolation();
    expect(report.errors, `Last Lift / isolation errors: ${report.errors.join('; ')}`).toEqual([]);
    expect(report.passed).toBe(true);
    expect(report.lastLiftContractsOk).toBe(true);
    expect(report.manifests).toHaveLength(10);

    const distinctOutcomeIds = new Set(report.manifests.map((m) => m.outcomeId));
    expect(distinctOutcomeIds.size).toBe(10);
    for (const row of report.manifests) {
      expect(row.passed, `${row.commandId}/${row.optionId}`).toBe(true);
      expect(row.closingBeatKind).toBe(LAST_LIFT_CLOSING_BEATS[row.commandId]);
      expect(row.epilogueStageOrderMatched).toBe(true);
      expect(row.foreignRoadRejected).toBe(true);
      expect(row.reversibleReservationVerified).toBe(true);
      expect(row.manifestCommittedOnce).toBe(true);
      expect(row.bothCallsRecorded).toBe(true);
      expect(row.tikHiddenDuringAscent).toBe(true);
      expect(row.skirmishRulesUntouched).toBe(true);
      expect(row.otherFourCommandsUntouched).toBe(true);
    }

    // Native carryover defect regressions fixed in #411 (declined visits & real emitted flag keys)
    expect(report.carryoverRegressionCheck.passed).toBe(true);
    expect(report.carryoverRegressionCheck.aureliaDeclinedVisit3NativeFalse).toBe(true);
    expect(report.carryoverRegressionCheck.chitinDeclinedVisit3NativeFalse).toBe(true);
    expect(report.carryoverRegressionCheck.chitinM3TwoClutchesNative).toBe(true);
    expect(report.carryoverRegressionCheck.glassboneM2KeptBribeNativeFalse).toBe(true);
    expect(report.carryoverRegressionCheck.glassboneDeclinedVisit2NativeFalse).toBe(true);
    expect(report.carryoverRegressionCheck.glassboneSettledVisit2NativeTrue).toBe(true);
    expect(report.carryoverRegressionCheck.glassboneVisit3BackAlleyNativeFalse).toBe(true);
    expect(report.carryoverRegressionCheck.glassboneDeclinedVisit3NativeFalse).toBe(true);
    expect(report.carryoverRegressionCheck.rustbornM7StreetAndM8TractorsNative).toBe(true);

    // Post-Fracture civilian archive dates (Nine minutes through First Anniversary)
    expect(report.postFractureArchiveDates.passed).toBe(true);
    expect(report.postFractureArchiveDates.preFractureAfterItemsBlocked).toBe(true);
    expect(report.postFractureArchiveDates.postFractureAfterItemCount).toBe(7);
    expect(report.postFractureArchiveDates.month11ContainmentAndHeistPresent).toBe(true);
    expect(report.postFractureArchiveDates.anniversaryItemPresent).toBe(true);
    expect(report.postFractureArchiveDates.earlyReplayRehidesAfterMail).toBe(true);
    expect(report.postFractureArchiveDates.authorNoteLeakCount).toBe(0);

    // Multi-profile & replay/archive isolation across all 5 commands
    expect(report.multiProfileIsolation.map((r) => r.commandId)).toEqual([...CAMPAIGN_COMMAND_ORDER]);
    for (const iso of report.multiProfileIsolation) {
      expect(iso.passed, `Multi-profile isolation for ${iso.commandId}`).toBe(true);
      expect(iso.profileAOtherFourCommandsFresh).toBe(true);
      expect(iso.profileBOtherFourCommandsFresh).toBe(true);
      expect(iso.serializeRestorePreservesBothDistinct).toBe(true);
      expect(iso.earlyChapterReplayPreservesEnding).toBe(true);
      expect(iso.archiveReadPreservesEnding).toBe(true);
      expect(iso.replayAlternateLiftPreservesOriginalChoice).toBe(true);
    }
  });

  it('produces identical deterministic canonical summaryHash across repeated full #411 reconciliation runs', () => {
    const run1 = verifySharedBattlesAndFinalApproaches411();
    const run2 = verifySharedBattlesAndFinalApproaches411();
    expect(run1.errors).toEqual([]);
    expect(run1.overallPassed).toBe(true);
    expect(run2.overallPassed).toBe(true);
    expect(run1.summaryHash).toBe(run2.summaryHash);
    expect(run1.fiveFinalApproaches.continuousChainHash).toBe(run2.fiveFinalApproaches.continuousChainHash);
  });
});
