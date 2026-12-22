/**
 * Ironbloom Syndicate — Missions 03 through 09 (#358–#364) public facade & verification registry.
 *
 * Composes `src/game/campaign/content/missionKit.ts` with all seven field-sheet modules
 * (`m03.ts`–`m09.ts`) without touching `home.ts`, `mission01.ts`, `mission02.ts`, or `firstShiftIndex.ts`.
 */

import type { CampaignMissionId } from '../../types.js';
import {
  verifyAuthoredMissionMatrix,
  type AuthoredCampaignMission,
  type AuthoredMissionMatrixSummary,
} from '../missionKit.js';
import {
  IRONBLOOM_03_MISSION,
  simulateIronbloom03Bridgehead,
  type Ironbloom03ScenarioOptions,
  type Ironbloom03ScenarioReport,
} from './m03.js';
import {
  IRONBLOOM_04_MISSION,
  simulateIronbloom04Picket,
  type Ironbloom04ScenarioOptions,
  type Ironbloom04ScenarioReport,
} from './m04.js';
import {
  IRONBLOOM_05_MISSION,
  simulateIronbloom05RollingMill,
  type Ironbloom05ScenarioOptions,
  type Ironbloom05ScenarioReport,
} from './m05.js';
import {
  IRONBLOOM_06_MISSION,
  simulateIronbloom06SlagDelta,
  type Ironbloom06ScenarioOptions,
  type Ironbloom06ScenarioReport,
} from './m06.js';
import {
  IRONBLOOM_07_MISSION,
  simulateIronbloom07Recall,
  type Ironbloom07InstrumentId,
  type Ironbloom07ScenarioOptions,
  type Ironbloom07ScenarioReport,
} from './m07.js';
import {
  IRONBLOOM_08_MISSION,
  simulateIronbloom08WalkTheLine,
  type Ironbloom08ScenarioOptions,
  type Ironbloom08ScenarioReport,
} from './m08.js';
import {
  IRONBLOOM_09_MISSION,
  simulateIronbloom09GatesWork,
  type Ironbloom09ScaleResolution,
  type Ironbloom09ScenarioOptions,
  type Ironbloom09ScenarioReport,
} from './m09.js';

export {
  IRONBLOOM_03_MISSION,
  IRONBLOOM_04_MISSION,
  IRONBLOOM_05_MISSION,
  IRONBLOOM_06_MISSION,
  IRONBLOOM_07_MISSION,
  IRONBLOOM_08_MISSION,
  IRONBLOOM_09_MISSION,
  simulateIronbloom03Bridgehead,
  simulateIronbloom04Picket,
  simulateIronbloom05RollingMill,
  simulateIronbloom06SlagDelta,
  simulateIronbloom07Recall,
  simulateIronbloom08WalkTheLine,
  simulateIronbloom09GatesWork,
  type Ironbloom03ScenarioOptions,
  type Ironbloom03ScenarioReport,
  type Ironbloom04ScenarioOptions,
  type Ironbloom04ScenarioReport,
  type Ironbloom05ScenarioOptions,
  type Ironbloom05ScenarioReport,
  type Ironbloom06ScenarioOptions,
  type Ironbloom06ScenarioReport,
  type Ironbloom07InstrumentId,
  type Ironbloom07ScenarioOptions,
  type Ironbloom07ScenarioReport,
  type Ironbloom08ScenarioOptions,
  type Ironbloom08ScenarioReport,
  type Ironbloom09ScaleResolution,
  type Ironbloom09ScenarioOptions,
  type Ironbloom09ScenarioReport,
};

export const IRONBLOOM_MISSIONS_03_TO_09: readonly AuthoredCampaignMission[] = Object.freeze([
  IRONBLOOM_03_MISSION,
  IRONBLOOM_04_MISSION,
  IRONBLOOM_05_MISSION,
  IRONBLOOM_06_MISSION,
  IRONBLOOM_07_MISSION,
  IRONBLOOM_08_MISSION,
  IRONBLOOM_09_MISSION,
]);

const IRONBLOOM_03_TO_09_BY_ID: ReadonlyMap<CampaignMissionId, AuthoredCampaignMission> = new Map(
  IRONBLOOM_MISSIONS_03_TO_09.map((mission) => [mission.missionId, mission])
);

export function getIronbloomMission03To09(missionId: CampaignMissionId): AuthoredCampaignMission | undefined {
  return IRONBLOOM_03_TO_09_BY_ID.get(missionId);
}

export interface Ironbloom03To09SuiteReport {
  readonly passed: boolean;
  readonly summaries: readonly AuthoredMissionMatrixSummary[];
  readonly totalErrors: number;
  readonly sharedBattleKeys: Readonly<Record<string, string>>;
}

/**
 * Runs `verifyAuthoredMissionMatrix` across all seven Ironbloom missions (03–09)
 * and verifies every map footprint, 25-cell survey, route, branch, difficulty,
 * checkpoint retry, silent cue audit, and deterministic state hash.
 */
export function verifyIronbloomMissions03To09(): Ironbloom03To09SuiteReport {
  const summaries = IRONBLOOM_MISSIONS_03_TO_09.map((mission) => verifyAuthoredMissionMatrix(mission));
  const totalErrors = summaries.reduce((acc, s) => acc + s.errors.length, 0);
  const sharedBattleKeys: Record<string, string> = {};
  for (const mission of IRONBLOOM_MISSIONS_03_TO_09) {
    if (mission.localProduction.sharedBattleKey) {
      sharedBattleKeys[mission.missionId] = mission.localProduction.sharedBattleKey;
    }
  }
  return {
    passed:
      totalErrors === 0 &&
      summaries.every((s) => s.mapValid && s.footprintMatchesSheet && s.all25CellsMapped && s.deterministicHashMatch),
    summaries,
    totalErrors,
    sharedBattleKeys,
  };
}
