/**
 * Unified Aurelia Directorate Missions 01–09 registry, verification matrix,
 * `#333` chapter-roster exception audit, and debrief carryover linkage with
 * `home.ts` ("A desk with a view") — GitHub Issues #383–#391.
 *
 * Pure deterministic domain module:
 * zero DOM, storage, fs, net, engine/render, ui, factionLore, or i18n imports.
 */

import { resolveCampaignChapterRoster, type CampaignChapterRosterPolicy } from '../../chapterRoster.js';
import { createFreshCampaignProfileStore, recordMissionVictory, type CampaignProfileStore } from '../../profiles.js';
import type { CampaignMissionId, CampaignMissionIndex } from '../../types.js';
import {
  verifyAuthoredMissionMatrix,
  type AuthoredCampaignMission,
  type AuthoredMissionMatrixSummary,
} from '../missionKit.js';
import {
  rehearseAureliaNightAudit,
  rehearseAureliaRoomService,
  rehearseAureliaVeryBigCar,
  resolveAureliaHomeCarryForward,
  type AureliaHomeCarryForwardSummary,
} from './home.js';
import {
  AURELIA_01_MISSION,
  AURELIA_02_MISSION,
  AURELIA_03_MISSION,
  AURELIA_04_MISSION,
  AURELIA_05_MISSION,
  AURELIA_MISSIONS_01_TO_05,
} from './m01to05.js';
import {
  AURELIA_06_MISSION,
  AURELIA_07_MISSION,
  AURELIA_08_MISSION,
  AURELIA_09_MISSION,
  AURELIA_MISSIONS_06_TO_09,
} from './m06to09.js';

export const AURELIA_MISSIONS: readonly AuthoredCampaignMission[] = Object.freeze([
  ...AURELIA_MISSIONS_01_TO_05,
  ...AURELIA_MISSIONS_06_TO_09,
]);

export const AURELIA_MISSION_BY_ID: Readonly<Partial<Record<CampaignMissionId, AuthoredCampaignMission>>> =
  Object.freeze({
    'aurelia-01': AURELIA_01_MISSION,
    'aurelia-02': AURELIA_02_MISSION,
    'aurelia-03': AURELIA_03_MISSION,
    'aurelia-04': AURELIA_04_MISSION,
    'aurelia-05': AURELIA_05_MISSION,
    'aurelia-06': AURELIA_06_MISSION,
    'aurelia-07': AURELIA_07_MISSION,
    'aurelia-08': AURELIA_08_MISSION,
    'aurelia-09': AURELIA_09_MISSION,
  });

export function getAureliaMission(missionId: CampaignMissionId): AuthoredCampaignMission | null {
  return AURELIA_MISSION_BY_ID[missionId] ?? null;
}

export function verifyAllAureliaMissions(): readonly AuthoredMissionMatrixSummary[] {
  return AURELIA_MISSIONS.map((mission) => verifyAuthoredMissionMatrix(mission));
}

export interface AureliaChapterProgressionAudit {
  readonly passed: boolean;
  readonly rosters: readonly CampaignChapterRosterPolicy[];
  readonly checks: {
    readonly ch1ZeroProduction: boolean;
    readonly ch2StarterBaseNoScout: boolean;
    readonly ch3CentrifugalAssayCracking: boolean;
    readonly ch4ValkyrieSkimmersAndAuditors: boolean;
    readonly ch5DoctrinesAndCelestialAegis: boolean;
    readonly ch6EarlyGeotapStarshieldAndOptics: boolean;
    readonly ch7EarlySovereignSpire: boolean;
    readonly ch8Tier4DreadnoughtAndFactionRestrictions: boolean;
    readonly ch9FieldOnlyCoreObjective: boolean;
  };
}

/**
 * Verifies every row of the `#333` Aurelia Directorate chapter progression and
 * faction-exception table across Chapters 1 through 9.
 */
export function verifyAureliaChapterProgression(): AureliaChapterProgressionAudit {
  const rosters: CampaignChapterRosterPolicy[] = [];
  for (let i = 1; i <= 9; i++) {
    rosters.push(resolveCampaignChapterRoster('aurelia', i as CampaignMissionIndex));
  }
  const [c1, c2, c3, c4, c5, c6, c7, c8, c9] = rosters;

  const checks = {
    ch1ZeroProduction: !c1.hasAnyProduction && c1.visibleTabs.length === 0 && c1.maxYardTier === 0,
    ch2StarterBaseNoScout:
      c2.allowedBuildings.has('yard') &&
      c2.allowedBuildings.has('power') &&
      c2.allowedBuildings.has('refinery') &&
      c2.allowedBuildings.has('droidbay') &&
      c2.allowedUnits.has('droid') &&
      !c2.allowedUnits.has('scout'),
    ch3CentrifugalAssayCracking:
      c3.maxYardTier === 2 &&
      c3.allowedResearch.has('upg_crystal_cracking') &&
      c3.allowedBuildings.has('extractor') &&
      c3.allowedBuildings.has('factory') &&
      !c3.allowedUnits.has('skimmer'),
    ch4ValkyrieSkimmersAndAuditors:
      c4.allowedTrainableUnits.has('skimmer') &&
      c4.allowedTrainableUnits.has('engineer') &&
      c4.allowedBuildings.has('radar') &&
      c4.allowedPowers.has('recon_sweep') &&
      !c4.allowedBuildings.has('aegis_dome'),
    ch5DoctrinesAndCelestialAegis:
      c5.maxYardTier === 3 &&
      c5.allowedBuildings.has('tech') &&
      c5.allowedBuildings.has('aegis_dome') &&
      c5.allowedDoctrines.has('aurelia_orbital_aegis') &&
      c5.allowedDoctrines.has('aurelia_precision_strike') &&
      !c5.allowedBuildings.has('launchpad'),
    ch6EarlyGeotapStarshieldAndOptics:
      c6.allowedBuildings.has('geotap') &&
      c6.allowedBuildings.has('launchpad') &&
      c6.allowedResearch.has('upg_sat_optics') &&
      !c6.allowedBuildings.has('wonder'),
    ch7EarlySovereignSpire:
      c7.allowedBuildings.has('wonder') &&
      c7.allowedBuildings.has('helipad') &&
      c7.allowedUnits.has('interceptor') &&
      c7.allowedUnits.has('dropship') &&
      !c7.allowedUnits.has('leviathan'),
    ch8Tier4DreadnoughtAndFactionRestrictions:
      c8.maxYardTier === 4 &&
      c8.allowedUnits.has('leviathan') &&
      !c8.allowedBuildings.has('sleeper') &&
      !c8.allowedUnits.has('towrig') &&
      !c8.allowedResearch.has('upg_wall_t3'),
    ch9FieldOnlyCoreObjective: c9.fieldOnlyCoreObjective && c9.canManufactureCore === false,
  };

  return {
    passed: Object.values(checks).every(Boolean),
    rosters,
    checks,
  };
}

export interface AureliaDebriefCarryoverReport {
  readonly store: CampaignProfileStore;
  readonly completedMissionCount: number;
  readonly homeCarryForward: AureliaHomeCarryForwardSummary;
  readonly mission01ColdStoreLeadActive: boolean;
  readonly mission04DrainPhotoCarriedToMission08: boolean;
  readonly mission06KitchenRememberedInMission07: boolean;
  readonly mission07SweeperClearedMicPath: boolean;
  readonly mission08DirectorVoiceNative: boolean;
  readonly mission09LecternBirdSaysWhere: boolean;
}

/**
 * Rehearses debrief carryover across all nine Aurelia missions and all three
 * optional home visits (`Room service`, `The very big car`, `Night audit`)
 * using an isolated fresh profile store.
 */
export function runAureliaDebriefCarryoverChain(
  opts: {
    readonly wideLandingPhoto?: boolean;
    readonly visit1SpillYolk?: boolean;
    readonly visit2DrivePersonally?: boolean;
    readonly visit3AcceptGaleNameplate?: boolean;
  } = {}
): AureliaDebriefCarryoverReport {
  const widePhoto = opts.wideLandingPhoto ?? true;
  let store = createFreshCampaignProfileStore('2026-11-01T05:17:00.000Z');

  // M01 -> Visit 1 ("Room service")
  store = recordMissionVictory(store, {
    missionId: 'aurelia-01',
    difficulty: 'standard',
    durationSec: 640,
    storyFlags: {
      ...AURELIA_01_MISSION.carryover.emittedFlags,
      'aurelia.m1_flag_photo_framing': widePhoto ? 'wide-shot-stevedore-tour' : 'cropped-flag-only',
      'aurelia.m1_cold_store_lead': widePhoto,
    },
    timestampIso: '2026-11-01T05:30:00.000Z',
  }).store;

  store = rehearseAureliaRoomService({
    store,
    crossLaundryWash: Boolean(opts.visit1SpillYolk),
    timestampIso: '2026-11-01T06:00:00.000Z',
  }).store;

  // M02 -> M03 -> M04 -> Visit 2 ("The very big car")
  for (const m of [AURELIA_02_MISSION, AURELIA_03_MISSION, AURELIA_04_MISSION]) {
    store = recordMissionVictory(store, {
      missionId: m.missionId,
      difficulty: 'standard',
      durationSec: 900,
      storyFlags: m.carryover.emittedFlags,
      timestampIso: `2026-11-0${m.issueNumber - 380}T10:00:00.000Z`,
    }).store;
  }

  store = rehearseAureliaVeryBigCar({
    store,
    decline: opts.visit2DrivePersonally === false,
    timestampIso: '2026-11-05T15:00:00.000Z',
  }).store;

  // M05 -> M06 -> M07 -> Visit 3 ("Night audit")
  for (const m of [AURELIA_05_MISSION, AURELIA_06_MISSION, AURELIA_07_MISSION]) {
    store = recordMissionVictory(store, {
      missionId: m.missionId,
      difficulty: 'standard',
      durationSec: 1200,
      storyFlags: m.carryover.emittedFlags,
      timestampIso: `2026-11-0${m.issueNumber - 381}T18:00:00.000Z`,
    }).store;
  }

  store = rehearseAureliaNightAudit({
    store,
    arrangement: opts.visit3AcceptGaleNameplate === false ? 'decline-nameplate-paper-face' : 'accept-gale-nameplate',
    timestampIso: '2026-11-10T22:00:00.000Z',
  }).store;

  // M08 -> M09
  for (const m of [AURELIA_08_MISSION, AURELIA_09_MISSION]) {
    store = recordMissionVictory(store, {
      missionId: m.missionId,
      difficulty: 'standard',
      durationSec: 1320,
      storyFlags: m.carryover.emittedFlags,
      timestampIso: `2026-11-1${m.issueNumber - 389}T04:55:00.000Z`,
    }).store;
  }

  const profile = store.commands.aurelia;
  const homeCarryForward = resolveAureliaHomeCarryForward(profile, 'post_m7');
  const flags = profile.localStoryFlags;

  return {
    store,
    completedMissionCount: profile.completedMissionIds.length,
    homeCarryForward,
    mission01ColdStoreLeadActive: flags['aurelia.m1_cold_store_lead'] === true,
    mission04DrainPhotoCarriedToMission08: flags['aurelia.m4_cold_store_drain_photo'] === true,
    mission06KitchenRememberedInMission07: flags['aurelia.m6_june_remembers_40_stops'] === true,
    mission07SweeperClearedMicPath: homeCarryForward.hearingSweeper.clearsPathToMicrophone,
    mission08DirectorVoiceNative: flags['aurelia.m8_director_voice_state'] === 'native_unfiltered',
    mission09LecternBirdSaysWhere: flags['aurelia.m9_bird_word'] === 'where',
  };
}
