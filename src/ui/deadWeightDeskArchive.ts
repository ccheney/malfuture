import { deskOperation as operationFor, localVisit, warCommand } from '../i18n/deadWeight.js';
import { type WarOperation } from '../game/campaign/deadWeight/book.js';
import { WAR_VISITS, type WarVisit } from '../game/campaign/deadWeight/preparations.js';
import type { WarFilmRequest } from '../game/campaign/deadWeight/filmReels.js';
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
import { formatCampaignDifficultyLabel } from './frontCampaign.js';

export type WarArchiveTab = 'chapters' | 'endings' | 'visits' | 'archived';
export interface WarArchiveOptions {
  scope: object;
  store: CampaignProfileStore;
  command: CampaignCommandId;
  tab: WarArchiveTab;
  onTab: (tab: WarArchiveTab) => void;
  onFilm: (request: WarFilmRequest, trigger: HTMLButtonElement) => void;
  onSelect: (op: WarOperation, fork: boolean) => void;
  onVisit: (visit: WarVisit) => void;
}

export function buildWarArchive(options: WarArchiveOptions): HTMLElement {
  const { scope, store, command, tab, onTab, onFilm, onSelect } = options;
  const profile = store.commands[command];
  const root = node('section', 'dwd-records');
  const tabs = node('nav', 'dwd-tabs');
  tabs.setAttribute('aria-label', word('archive'));
  const log = node('div', 'dwd-log');
  for (const name of ['chapters', 'endings', 'visits', 'archived'] as const) {
    if (name === 'archived' && !store.legacyCampaign) continue;
    const button = action(scope, word(name), () => onTab(name));
    button.dataset.warTab = name;
    button.setAttribute('aria-pressed', String(tab === name));
    tabs.append(button);
  }
  root.append(tabs, log);
  function film(label: string, request: WarFilmRequest) {
    const button = action(scope, '▶  ' + label, () => onFilm(request, button), 'dwd-action dwd-play');
    button.dataset.warFilm = request.id + '-' + request.phase;
    if (request.plan) button.dataset.warFilmPlan = request.plan;
    return button;
  }
  function record(op: WarOperation, result: WarVictory, primary: boolean) {
    const row = node('div', 'dwd-take');
    row.append(
      tag(
        [
          primary ? word('first') : word('latest'),
          formatCampaignDifficultyLabel(result.difficulty),
          result.duration === null ? '' : formatDurationClock(result.duration),
        ]
          .filter(Boolean)
          .join(' · ')
      ),
      node('p', 'dwd-copy', recordLine(result, op))
    );
    const controls = node('div', 'dwd-flex');
    const req = { id: op.id, flags: result.flags, plan: planOf(result, op) };
    if (primary) controls.append(film(word('film'), { ...req, phase: 'opening', shared: false }));
    controls.append(film(word('aftermath'), { ...req, phase: 'aftermath' }));
    if (primary && (op.index === 5 || op.index === 7))
      controls.append(film(word('transmission'), { ...req, phase: 'broadcast' }));
    if (!primary && op.index < 9) {
      const next = commandOperations(command)[op.index];
      if (profile.unlockedMissionIds.includes(next.id)) {
        const fork = action(scope, word('fork') + ' · ' + num(next.index), () => onSelect(next, true));
        fork.dataset.warNext = next.id;
        controls.append(fork);
      }
    }
    row.append(controls);
    return row;
  }
  if (tab === 'chapters') {
    const header = node('div', 'dwd-record-head');
    header.append(
      tag(warCommand(command).title + ' · ' + profile.completedMissionIds.length + ' / 9'),
      film(word('prologue'), { id: makeMissionId(command, 1), phase: 'prologue' })
    );
    log.append(header);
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
  } else if (tab === 'endings') {
    const claims = CAMPAIGN_COMMAND_ORDER.flatMap((id) =>
      Object.keys(warHistory(store.commands[id], 9)?.endings ?? {})
    ).length;
    log.append(tag(word('opposing') + ' · ' + claims + ' / 10'));
    for (const id of CAMPAIGN_COMMAND_ORDER) {
      const voice = warCommand(id);
      const final = warHistory(store.commands[id], 9);
      const row = node('article', 'dwd-record');
      row.append(node('h3', 'dwd-record-title', voice.name + '  /  ' + voice.title));
      for (const plan of ['A', 'B'] as const) {
        const result = final?.endings?.[plan];
        const ending = node('div', 'dwd-take');
        if (result) {
          const outcome = voice.endings[plan];
          ending.append(
            tag(plan + ' · ' + outcome.title),
            node('p', 'dwd-copy', outcome.text),
            film(word('aftermath'), { id: makeMissionId(id, 9), phase: 'aftermath', plan, flags: result.flags })
          );
        } else ending.append(node('span', 'dwd-muted', plan + ' · ' + word('unearned')));
        row.append(ending);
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
        row.append(tag(num(visit.chapter - 1) + ' · ' + word('locked')));
      } else {
        const head = node('div', 'dwd-record-head');
        head.append(
          node('h3', 'dwd-record-title', visit.title),
          action(scope, word('visit'), () => options.onVisit(visit))
        );
        row.append(
          head,
          tag(visit.district),
          node(
            'p',
            'dwd-copy',
            entry.choiceId === 'A' || entry.choiceId === 'B'
              ? visit.choices[entry.choiceId].effect
              : entry.state === 'available'
                ? word('pending')
                : word('unaltered')
          )
        );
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
