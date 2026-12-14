/**
 * Ironbloom Milestone 2 — First Shift Content Index (#351, #356, #357).
 *
 * Exports the complete playable First Deployment content path for Ironbloom:
 *  - #351 Ironbloom home ("The time office" — 48x44 walkable yard, 4 environmental phases, 3 outings)
 *  - #356 Ironbloom 01 ("Six minutes past" — 60x55 sand fan, Chapter 1 zero production)
 *  - #357 Ironbloom 02 ("Keeping heat" — 80x65 Number Two Works, Chapter 2 starter base)
 *  - End-to-end Milestone 2 carryover orchestrator (`runIronbloomFirstShiftDeployment`)
 *
 * Pure deterministic domain module:
 * zero DOM, storage, fs, net, engine/render, ui, factionLore, or i18n imports.
 */

export * from './home.js';
export * from './mission01.js';
export * from './mission02.js';

import { createFreshCampaignProfileStore, recordMissionVictory, type CampaignProfileStore } from '../../profiles.js';
import { runIronbloomHomeVisit1, type IronbloomHomeAssignmentResult, type IronbloomVisit1Options } from './home.js';
import { runIronbloom01Scenario, type Ironbloom01RunOptions, type Ironbloom01ScenarioResult } from './mission01.js';
import { runIronbloom02Scenario, type Ironbloom02RunOptions, type Ironbloom02ScenarioResult } from './mission02.js';

export interface IronbloomFirstShiftDeploymentOptions {
  readonly mission01?: Ironbloom01RunOptions;
  readonly homeVisit1?: IronbloomVisit1Options;
  readonly mission02?: Omit<
    Ironbloom02RunOptions,
    'laundryGatePreopenedFromM1' | 'homeVisitHat' | 'bootInvoicePendingFromV1'
  >;
  readonly initialStore?: CampaignProfileStore;
}

export interface IronbloomFirstShiftDeploymentResult {
  readonly mission01: Ironbloom01ScenarioResult;
  readonly homeVisit1: IronbloomHomeAssignmentResult;
  readonly mission02: Ironbloom02ScenarioResult;
  readonly store: CampaignProfileStore;
}

/**
 * Runs the complete connected Milestone 2 Ironbloom First Deployment path:
 * Mission 01 -> profile victory -> Home Visit 1 ("A hat going the wrong way")
 * -> Mission 02 ("Keeping heat") automatically honoring M1 laundry/spotter & Visit 1 hat choices
 * -> profile victory unlocking Chapter 3 plans.
 */
export function runIronbloomFirstShiftDeployment(
  options: IronbloomFirstShiftDeploymentOptions = {}
): IronbloomFirstShiftDeploymentResult {
  let store = options.initialStore ?? createFreshCampaignProfileStore('2026-10-12T06:06:00.000Z');

  // 1. Mission 01: Six minutes past
  const mission01 = runIronbloom01Scenario(options.mission01);
  if (mission01.outcome === 'victory') {
    store = recordMissionVictory(store, {
      missionId: 'ironbloom-01',
      difficulty: mission01.difficulty,
      durationSec: 600,
      storyFlags: {
        'ironbloom.m1_power_house_keys': mission01.debriefCarryover.powerHouseKeysCarried,
        'ironbloom.m1_laundry_gate_preopened': mission01.debriefCarryover.laundryGatePreopenedTomorrow,
        'ironbloom.m1_thief_caught': mission01.debriefCarryover.thiefCaughtAtBusWash,
      },
      timestampIso: '2026-10-12T06:20:00.000Z',
    }).store;
  }

  // 2. Time Office Visit 1: A hat going the wrong way
  const homeVisit1 = runIronbloomHomeVisit1(
    store,
    options.homeVisit1 ?? {
      approach: 'leave_lane_open',
      outcome: 'return-to-clerk',
      timestampIso: '2026-10-12T06:30:00.000Z',
    }
  );
  store = homeVisit1.store;

  // 3. Mission 02: Keeping heat — inherits M1 laundry gate & Home Visit 1 flywheel hat choices!
  const mission02 = runIronbloom02Scenario({
    ...(options.mission02 ?? {}),
    laundryGatePreopenedFromM1: mission01.debriefCarryover.laundryGatePreopenedTomorrow,
    homeVisitHat: homeVisit1.carryover.chosenHatForMission02,
    bootInvoicePendingFromV1: homeVisit1.carryover.bootInvoicePending,
  });

  if (mission02.outcome === 'victory') {
    store = recordMissionVictory(store, {
      missionId: 'ironbloom-02',
      difficulty: mission02.difficulty,
      durationSec: 920,
      storyFlags: {
        'ironbloom.m2_spare_ring_cast': mission02.debriefCarryover.spareRingCast,
        'ironbloom.m2_twelve_names_revealed': mission02.debriefCarryover.twelveMissingNamesRevealed,
        'ironbloom.m2_tack_bell_sample': mission02.debriefCarryover.tackBellSampleForMission04,
        'ironbloom.m2_footbridge_spotter_posted': mission02.debriefCarryover.footbridgeSpotterPosted,
      },
      timestampIso: '2026-10-12T06:50:00.000Z',
    }).store;
  }

  return Object.freeze({
    mission01,
    homeVisit1,
    mission02,
    store,
  });
}
