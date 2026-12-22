/**
 * Chitin Covenant Missions 01–09 Facade, Chapter Progression Audit, and Strict
 * Private-Memory Non-Leak Verification (#374–#382).
 *
 * Composes `m01to05.ts`, `m06to09.ts`, `home.ts` (`CHITIN_PRIVATE_MEMORIES`),
 * `chapterRoster.ts` (#333), and `missionKit.ts` with zero duplication.
 *
 * Pure deterministic domain module:
 * zero DOM, storage, fs, net, engine/render, ui, factionLore, or i18n imports.
 */

import {
  verifyAuthoredMissionMatrix,
  type AuthoredCampaignMission,
  type AuthoredMissionMatrixSummary,
} from '../missionKit.js';
import { resolveCampaignChapterRoster } from '../../chapterRoster.js';
import type { CampaignMissionId, CampaignMissionIndex } from '../../types.js';
import { CHITIN_PRIVATE_MEMORIES } from './home.js';
import { CHITIN_MISSIONS_01_TO_05 } from './m01to05.js';
import { CHITIN_MISSIONS_06_TO_09 } from './m06to09.js';

export * from './m01to05.js';
export * from './m06to09.js';

export const CHITIN_AUTHORED_MISSIONS: readonly AuthoredCampaignMission[] = Object.freeze([
  ...CHITIN_MISSIONS_01_TO_05,
  ...CHITIN_MISSIONS_06_TO_09,
]);

export const CHITIN_MISSION_BY_ID: Readonly<Record<string, AuthoredCampaignMission>> = Object.freeze(
  Object.fromEntries(CHITIN_AUTHORED_MISSIONS.map((m) => [m.missionId, m]))
);

export function getChitinAuthoredMission(missionId: CampaignMissionId): AuthoredCampaignMission | undefined {
  return CHITIN_MISSION_BY_ID[missionId];
}

export interface ChitinMissionPrivacyAudit {
  readonly missionId: CampaignMissionId;
  readonly ok: boolean;
  readonly protectedMemoriesChecked: number;
  readonly leakedTokens: readonly string[];
}

/**
 * Verifies that zero public text surfaces in an authored Chitin mission (discoveries,
 * encounters, silent cues, branches, local production notes, or carryover flags) leak
 * any protected private-memory token registered in `chitin/home.ts`.
 */
export function auditChitinMissionPrivateMemoryNonLeak(
  authored: AuthoredCampaignMission,
  extraPublicStrings: readonly string[] = []
): ChitinMissionPrivacyAudit {
  const blobs: string[] = [
    authored.lossConditionLabel,
    authored.checkpointLabel,
    authored.localProduction.commandHeightNotes,
    ...authored.discoveries.flatMap((d) => [d.label, d.summary, d.visualCue, d.captionFallback]),
    ...authored.encounters.flatMap((e) => [e.telegraphVisual, e.captionFallback]),
    ...authored.silentCues.flatMap((c) => [c.visualEquivalent, c.captionText]),
    ...authored.branches.flatMap((b) => [
      b.title,
      b.summary,
      ...Object.entries(b.emittedCarryoverFlags).map(([k, v]) => `${k}=${String(v)}`),
    ]),
    ...Object.entries(authored.carryover.emittedFlags).map(([k, v]) => `${k}=${String(v)}`),
    ...extraPublicStrings,
  ];
  const normalizedCorpus = blobs.join(' | ').toLowerCase();
  const leakedTokens = CHITIN_PRIVATE_MEMORIES.flatMap((record) =>
    record.forbiddenPublicTokens
      .filter((phrase) => normalizedCorpus.includes(phrase.toLowerCase()))
      .map((phrase) => `${record.id}:${phrase}`)
  );
  return Object.freeze({
    missionId: authored.missionId,
    ok: leakedTokens.length === 0,
    protectedMemoriesChecked: CHITIN_PRIVATE_MEMORIES.length,
    leakedTokens: Object.freeze(leakedTokens),
  });
}

export interface ChitinProgressionAudit {
  readonly ok: boolean;
  readonly errors: readonly string[];
  readonly verifiedChapters: readonly CampaignMissionIndex[];
}

/**
 * Verifies Chitin's canonical #333 chapter progression & exception table across Chapters 1..9:
 *   - Ch 1: zero production tabs
 *   - Ch 3: Hardened Cuticle (`upg_rad_shield`)
 *   - Ch 4: Compound-Eye Synapses (`upg_sensors`) & Weaver Mites (`engineer`)
 *   - Ch 5: Synapse Cathedral (`tech`), Bio-Vitrix Symbiosis / Hyper-Brood Swarm,
 *           Calcified Chitin-Weave (`upg_armor_hp`), Mantis -> Bile Ravager morph (`droid` -> `purge`),
 *           while Crusher morphs (`tank` -> `siege` / `railgun`) remain STRICTLY HIDDEN!
 *   - Ch 6: Burrowed Ambush-Cysts (`sleeper`) & Ravenous Mandibles (`upg_harv_boost`)
 *   - Ch 7: Brood Matriarchs (`mcv`) & troop airlift (`dropship`)
 *   - Ch 8: Crusher -> Spore-Mortar/Maw-Titan morphs (`siege`, `railgun`) & Tier-4 Sovereign Hive-Titan (`leviathan`)
 *   - Ch 9: Field-only Singularity Core (cannot manufacture Core!)
 */
export function verifyChitinChapterProgression(): ChitinProgressionAudit {
  const errors: string[] = [];
  const check = (cond: boolean, msg: string): void => {
    if (!cond) errors.push(msg);
  };

  const r = (ch: CampaignMissionIndex) => resolveCampaignChapterRoster('chitin', ch);

  check(r(1).visibleTabs.length === 0 && !r(1).hasAnyProduction, 'Ch 1 must expose zero production tabs');
  check(
    r(2).allowedBuildableBuildings.has('refinery') &&
      r(2).allowedBuildableBuildings.has('droidbay') &&
      r(2).allowedUnits.has('harvester') &&
      r(2).allowedTrainableUnits.has('droid'),
    'Ch 2 missing refinery/droidbay/harvester/droid'
  );
  check(
    r(3).allowedResearch.has('upg_rad_shield') &&
      r(3).allowedTrainableUnits.has('harvester') &&
      r(3).allowedTrainableUnits.has('salvager') &&
      r(3).allowedTrainableUnits.has('scout') &&
      r(3).allowedTrainableUnits.has('tank'),
    'Ch 3 missing Hardened Cuticle (upg_rad_shield) or Ch 3 vehicles'
  );
  check(
    r(4).allowedResearch.has('upg_sensors') && r(4).allowedTrainableUnits.has('engineer'),
    'Ch 4 missing Compound-Eye Synapses / Weaver Mites'
  );

  const ch5 = r(5);
  check(ch5.allowedBuildableBuildings.has('tech'), 'Ch 5 missing Synapse Cathedral (tech)');
  check(
    ch5.allowedDoctrines.has('chitin_symbiosis') && ch5.allowedDoctrines.has('chitin_brood_swarm'),
    'Ch 5 missing Chitin doctrines'
  );
  check(ch5.allowedResearch.has('upg_armor_hp'), 'Ch 5 missing Calcified Chitin-Weave (upg_armor_hp)');
  check(ch5.allowedChitinMorphs.droid.includes('purge'), 'Ch 5 missing Mantis -> Bile Ravager morph');
  check(ch5.allowedChitinMorphs.tank.length === 0, 'Ch 5 must keep Crusher -> Spore-Mortar/Maw-Titan morph hidden');

  const ch6 = r(6);
  check(
    ch6.allowedBuildableBuildings.has('sleeper') && ch6.allowedResearch.has('upg_harv_boost'),
    'Ch 6 missing Ambush-Cyst / Ravenous Mandibles'
  );
  check(ch6.allowedChitinMorphs.tank.length === 0, 'Ch 6 must still keep Crusher morph hidden');

  const ch7 = r(7);
  check(
    ch7.allowedTrainableUnits.has('mcv') && ch7.allowedTrainableUnits.has('dropship'),
    'Ch 7 missing Brood Matriarch / airlift'
  );
  check(ch7.allowedChitinMorphs.tank.length === 0, 'Ch 7 must still keep Crusher morph hidden');

  const ch8 = r(8);
  check(ch8.maxYardTier === 4 && ch8.allowedTrainableUnits.has('leviathan'), 'Ch 8 missing T4 Sovereign Hive-Titan');
  check(
    ch8.allowedChitinMorphs.tank.includes('siege') && ch8.allowedChitinMorphs.tank.includes('railgun'),
    'Ch 8 missing Crusher -> Spore-Mortar / Maw-Titan morphs'
  );

  const ch9 = r(9);
  check(
    ch9.fieldOnlyCoreObjective && ch9.canManufactureCore === false,
    'Ch 9 must enforce field-only unmanufacturable Core'
  );

  return Object.freeze({
    ok: errors.length === 0,
    errors: Object.freeze(errors),
    verifiedChapters: Object.freeze([1, 2, 3, 4, 5, 6, 7, 8, 9] as const),
  });
}

export interface ChitinBookVerificationReport {
  readonly ok: boolean;
  readonly missionCount: number;
  readonly summaries: readonly AuthoredMissionMatrixSummary[];
  readonly privacyAudits: readonly ChitinMissionPrivacyAudit[];
  readonly progressionAudit: ChitinProgressionAudit;
  readonly errors: readonly string[];
}

export function verifyAllChitinMissions(): ChitinBookVerificationReport {
  const summaries = CHITIN_AUTHORED_MISSIONS.map((m) => verifyAuthoredMissionMatrix(m));
  const privacyAudits = CHITIN_AUTHORED_MISSIONS.map((m, idx) =>
    auditChitinMissionPrivateMemoryNonLeak(
      m,
      summaries[idx].standardWin.report.orderedEventLog.map((ev) => JSON.stringify(ev.payload))
    )
  );
  const progressionAudit = verifyChitinChapterProgression();
  const errors: string[] = [
    ...summaries.flatMap((s) => s.errors),
    ...privacyAudits.filter((p) => !p.ok).map((p) => `${p.missionId}:privacy_leak:${p.leakedTokens.join(',')}`),
    ...progressionAudit.errors,
  ];
  return Object.freeze({
    ok: errors.length === 0,
    missionCount: CHITIN_AUTHORED_MISSIONS.length,
    summaries: Object.freeze(summaries),
    privacyAudits: Object.freeze(privacyAudits),
    progressionAudit,
    errors: Object.freeze(errors),
  });
}
