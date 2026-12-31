import { deskOperation as operationFor, localVisit, warCommand, warOutcome, warResult } from '../i18n/deadWeight.js';
import { type WarOperation } from '../game/campaign/deadWeight/book.js';
import { WAR_VISITS, type WarVisit } from '../game/campaign/deadWeight/preparations.js';
import type { WarVictory } from '../game/campaign/deadWeight/history.js';
import { warHistory } from '../game/campaign/deadWeight/records.js';
import type { CampaignProfileStore } from '../game/campaign/profiles.js';
import { CAMPAIGN_COMMAND_ORDER, makeMissionId, type CampaignCommandId } from '../game/campaign/types.js';
import { reportText } from '../i18n/warReports.js';
import { LEGENDS } from '../game/legendRoster.js';
import { formatDurationClock } from '../i18n/format.js';
import { action, node, num, tag } from './deadWeightDeskParts.js';
import { commandOperations, planOf, recordLine } from './deadWeightDeskModel.js';
import { deskText as word } from './deadWeightDeskText.js';
import { formatCampaignDifficultyLabel } from './campaignMenuShared.js';

export type WarArchiveTab = 'chapters' | 'results' | 'visits' | 'archived';
export interface WarArchiveOptions {
  scope: object;
  store: CampaignProfileStore;
  command: CampaignCommandId;
  tab: WarArchiveTab;
  onTab: (tab: WarArchiveTab) => void;
  onSelect: (op: WarOperation, fork: boolean) => void;
  onVisit: (visit: WarVisit) => void;
}

function victoryStats(label: string, result: WarVictory) {
  const stats = [label, formatCampaignDifficultyLabel(result.difficulty)];
  if (result.duration !== null) stats.push(formatDurationClock(result.duration));
  return tag(stats.join(' · '));
}

export function buildWarArchive(options: WarArchiveOptions): HTMLElement {
  const { scope, store, command, tab, onTab, onSelect } = options;
  const profile = store.commands[command];
  const root = node('section', 'dwd-records');
  const tabs = node('nav', 'dwd-tabs');
  tabs.setAttribute('aria-label', word('records'));
  const log = node('div', 'dwd-log');
  for (const name of ['chapters', 'results', 'visits', 'archived'] as const) {
    if (name === 'archived' && !store.legacyCampaign) continue;
    const button = action(scope, word(name === 'results' ? 'victories' : name), () => onTab(name));
    button.dataset.warTab = name;
    button.setAttribute('aria-pressed', String(tab === name));
    tabs.append(button);
  }
  root.append(tabs, log);
  function record(op: WarOperation, result: WarVictory, primary: boolean) {
    const row = node('div', 'dwd-take');
    row.append(
      victoryStats(primary ? word('first') : word('latest'), result),
      node('p', 'dwd-copy', recordLine(result, op))
    );
    const plan = planOf(result, op);
    if (plan) row.append(node('p', 'dwd-account', warOutcome(op, plan)));
    if (!primary && op.index < 9) {
      const next = commandOperations(command)[op.index];
      if (profile.unlockedMissionIds.includes(next.id)) {
        const fork = action(scope, word('fork') + ' · ' + num(next.index), () => onSelect(next, true));
        fork.dataset.warNext = next.id;
        row.append(fork);
      }
    }
    return row;
  }
  if (tab === 'chapters') {
    log.append(tag(warCommand(command).name + ' · ' + profile.completedMissionIds.length + ' / 9'));
    for (const op of commandOperations(command)) {
      const row = node('article', 'dwd-record');
      const unlocked = profile.unlockedMissionIds.includes(op.id);
      const history = warHistory(profile, op.index);
      const title = node('div', 'dwd-record-head');
      title.append(node('h3', 'dwd-record-title', num(op.index) + '   ' + (unlocked ? op.title : word('locked'))));
      if (unlocked) {
        const select = action(scope, history ? word('replay') : word('orders'), () => onSelect(op, false));
        select.dataset.campaignReplayTarget = op.id;
        title.append(select);
      } else row.dataset.locked = 'true';
      row.append(title);
      if (history) row.append(record(op, history.first, true));
      if (history?.replay) row.append(record(op, history.replay, false));
      log.append(row);
    }
  } else if (tab === 'results') {
    const claims = CAMPAIGN_COMMAND_ORDER.flatMap((id) =>
      Object.keys(warHistory(store.commands[id], 9)?.endings ?? {})
    ).length;
    const chapter = claims ? word('fracture') : word('operation') + ' 09';
    log.append(tag(chapter + ' · ' + word('victories') + ' · ' + claims + ' / 10'));
    for (const id of CAMPAIGN_COMMAND_ORDER) {
      const final = warHistory(store.commands[id], 9);
      const row = node('article', 'dwd-record');
      const title = node('div', 'dwd-record-head');
      title.append(node('h3', 'dwd-record-title', warCommand(id).name));
      const missionId = makeMissionId(id, 9);
      const op = operationFor(missionId)!;
      if (final && store.commands[id].unlockedMissionIds.includes(missionId)) {
        const replay = action(scope, word('replay'), () => onSelect(op, false));
        replay.dataset.campaignReplayTarget = missionId;
        title.append(replay);
      }
      row.append(title);
      for (const plan of ['A', 'B'] as const) {
        const result = final?.endings?.[plan];
        const outcome = node('div', 'dwd-take');
        if (result) {
          outcome.dataset.warOutcome = missionId + '-' + plan;
          outcome.append(victoryStats(plan + ' · ' + word('completed'), result));
          outcome.append(
            node('p', 'dwd-copy', warResult(op, plan, result.flags)),
            node('p', 'dwd-account', warOutcome(op, plan))
          );
        } else outcome.append(node('span', 'dwd-muted', plan + ' · ' + word('unearned')));
        row.append(outcome);
      }
      const style = store.commands[id].legendMemento;
      if (style)
        row.append(
          tag(
            reportText(LEGENDS[id].name) +
              ' · ' +
              word('memento') +
              ' · ' +
              reportText(LEGENDS[id].mementos[style === 'first' ? 0 : 1])
          )
        );
      log.append(row);
    }
  } else if (tab === 'visits') {
    log.append(tag(warCommand(command).name + ' · ' + word('visits')));
    for (const visit of WAR_VISITS.filter((v) => v.commandId === command).map(localVisit)) {
      const entry = profile.homeVisitRecords[visit.id];
      const row = node('article', 'dwd-record');
      if (entry.state === 'locked') {
        row.dataset.locked = 'true';
        row.append(tag(word('operation') + ' ' + num(visit.chapter) + ' · ' + word('locked')));
      } else {
        const head = node('div', 'dwd-record-head');
        head.append(
          node('h3', 'dwd-record-title', word('operation') + ' ' + num(visit.chapter) + ' · ' + visit.district),
          action(scope, word('visit'), () => options.onVisit(visit))
        );
        row.append(head);
        if (entry.choiceId === 'A' || entry.choiceId === 'B') {
          const choice = visit.choices[entry.choiceId];
          row.append(tag(choice.title), node('p', 'dwd-copy', choice.effect));
        } else row.append(tag(entry.state === 'available' ? word('pending') : word('unaltered')));
      }
      log.append(row);
    }
  } else if (store.legacyCampaign) {
    log.append(tag(word('archived')), node('p', 'dwd-copy', word('oldSave')));
    for (const id of CAMPAIGN_COMMAND_ORDER) {
      const old = store.legacyCampaign.commands[id];
      const row = node('article', 'dwd-record');
      row.append(
        node('h3', 'dwd-record-title', warCommand(id).name),
        tag(
          old.completedMissionIds.length + ' / 9 · ' + word('chapterAccess') + ' ' + num(old.unlockedMissionIds.length)
        )
      );
      for (const mid of old.completedMissionIds) {
        const rec = old.missionRecords[mid];
        row.append(
          node(
            'span',
            'dwd-muted',
            [
              word('chapter') + ' ' + num(rec.index),
              word('victories') + ' ' + rec.completions,
              rec.bestDifficulty ? formatCampaignDifficultyLabel(rec.bestDifficulty) : '',
              rec.bestDurationSec === null ? '' : formatDurationClock(rec.bestDurationSec),
            ]
              .filter(Boolean)
              .join(' · ')
          )
        );
      }
      const previous = old.activeRun && operationFor(old.activeRun.scenarioId);
      if (previous && store.commands[id].unlockedMissionIds.includes(previous.id)) {
        row.append(action(scope, word('restart') + ' · ' + previous.code, () => onSelect(previous, false)));
      }
      log.append(row);
    }
  }
  return root;
}
