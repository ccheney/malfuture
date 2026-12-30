import { warResult, warCommand, localOperation } from '../i18n/deadWeight.js';
import { OPERATIONS, operationFor, type WarOperation } from '../game/campaign/deadWeight/book.js';
import { warHistory } from '../game/campaign/deadWeight/records.js';
import { warPlans } from '../game/campaign/deadWeight/roster.js';
import type { WarVictory } from '../game/campaign/deadWeight/history.js';
import {
  resolvePlaySessionPlans,
  type CampaignCommandProfileRecord,
  type CampaignProfileStore,
} from '../game/campaign/profiles.js';
import {
  CAMPAIGN_COMMAND_ORDER,
  makeMissionId,
  type CampaignCommandId,
  type CampaignHomeVisitId,
  type CampaignMissionIndex,
} from '../game/campaign/types.js';
import type { CampaignLaunchRequest } from './frontCampaign.js';
import { deskText as word } from './deadWeightDeskText.js';

// A retained chapter unlock can lead straight to an earned ending. The
// command rail measures victories in this campaign, independently of rewards.
export function allChaptersWon(profile: CampaignCommandProfileRecord) {
  return profile.endingCompleted && profile.completedMissionIds.length === 9;
}

export function deskModel(store: CampaignProfileStore, selected: CampaignCommandId) {
  const commands = CAMPAIGN_COMMAND_ORDER.map((commandId) => {
    const profile = store.commands[commandId];
    const victories = profile.completedMissionIds.length;
    const hasInterruptedRun = profile.activeRun?.interrupted === true;
    const statusBadge = allChaptersWon(profile)
      ? word('full')
      : hasInterruptedRun
        ? word('interrupted')
        : victories + ' / 9';
    const access = profile.unlockedMissionIds.length;
    return {
      commandId,
      difficulty: profile.difficulty,
      hasInterruptedRun,
      statusBadge,
      hasProgress: Boolean(access > 1 || victories || profile.activeRun),
      victorious: victories,
      name: warCommand(commandId).name,
      access,
    };
  });
  return {
    commands,
    selectedCommand: commands.find((c) => c.commandId === selected)!,
    hasAnyProgress: commands.some((c) => c.hasProgress),
  };
}

/** A retained chapter unlock is permission to start there, not the next chapter in
 * the new story. Continue an actual run first, otherwise offer the earliest gap. */
export function continueAt(profile: CampaignCommandProfileRecord): CampaignMissionIndex {
  const run = profile.activeRun;
  if (
    run?.kind === 'mission' &&
    profile.unlockedMissionIds.includes(makeMissionId(profile.commandId, run.chapterIndex))
  )
    return run.chapterIndex;
  const next = profile.unlockedMissionIds.find((id) => !profile.completedMissionIds.includes(id));
  if (next) return operationFor(next)?.index ?? 1;
  return profile.endingCompleted ? 9 : 1;
}

export function commandOperations(command: CampaignCommandId): readonly WarOperation[] {
  return OPERATIONS.filter((op) => op.commandId === command).map(localOperation);
}

export function preceding(profile: CampaignCommandProfileRecord, chapter: CampaignMissionIndex) {
  return chapter === 1 ? undefined : warHistory(profile, (chapter - 1) as CampaignMissionIndex);
}

export function missionRequest(
  profile: CampaignCommandProfileRecord,
  op: WarOperation,
  fork = false,
  clean = false
): CampaignLaunchRequest {
  const request = resolvePlaySessionPlans(profile, { kind: 'mission', missionId: op.id });
  const run = profile.activeRun;
  const active = run?.kind === 'mission' && run.scenarioId === op.id;
  const resume = active && !clean && Boolean(run.warFork) === fork;
  const checkpoint = resume && run.checkpoint?.scenarioId === op.id ? run.checkpoint : undefined;
  return {
    commandId: profile.commandId,
    kind: 'mission',
    scenarioId: op.id,
    chapterIndex: op.index,
    difficulty: resume ? run.difficulty : profile.difficulty,
    activePlans: warPlans(op),
    isReplay: request.isReplay,
    restrictedComparedToStanding: request.restrictedComparedToStanding,
    mode: resume
      ? checkpoint
        ? 'resume_checkpoint'
        : 'resume_interrupted'
      : active
        ? 'clean_restart_chapter'
        : request.isReplay
          ? 'replay_mission'
          : op.index === 1
            ? 'start_fresh'
            : 'continue_briefing',
    ...(fork ? { warFork: true } : {}),
    ...(checkpoint ? { checkpoint } : {}),
  };
}
export function districtRequest(
  profile: CampaignCommandProfileRecord,
  visitId: CampaignHomeVisitId
): CampaignLaunchRequest {
  const request = resolvePlaySessionPlans(profile, { kind: 'home_visit', visitId });
  return {
    commandId: profile.commandId,
    kind: 'home_visit',
    scenarioId: visitId,
    chapterIndex: request.chapterIndex,
    difficulty: profile.difficulty,
    activePlans: request.activePlans,
    isReplay: request.isReplay,
    restrictedComparedToStanding: request.restrictedComparedToStanding,
    mode: request.isReplay ? 'replay_home_visit' : 'home_visit',
  };
}

export function launchLabel(request: CampaignLaunchRequest): string {
  switch (request.mode) {
    case 'resume_checkpoint':
      return word('resume');
    case 'resume_interrupted':
    case 'clean_restart_chapter':
      return word('retry');
    case 'replay_mission':
      return word('replay');
    case 'start_fresh':
      return word('newStart');
    default:
      return word('begin');
  }
}

export function planOf(result: WarVictory, op: WarOperation) {
  const value = result.flags['dw:plan:' + op.code];
  return value === 'A' || value === 'B' ? value : result.ending;
}

export function recordLine(result: WarVictory, op: WarOperation) {
  const plan = planOf(result, op);
  if (result.ending) return warCommand(op.commandId).endings[result.ending].title;
  if (plan) return warResult(op, plan, result.flags) || op.radio.aftermath;
  return op.objective;
}
