import { t } from './format.js';
import { getLocalizedFactionName } from './catalogFormat.js';
import type { CampaignCommandId, CampaignMissionIndex } from '../game/campaign/types.js';
import {
  COMMANDS,
  operationFor,
  type Plan,
  type WarCommand,
  type WarOperation,
} from '../game/campaign/deadWeight/book.js';
import { homeForChapter, type WarVisit } from '../game/campaign/deadWeight/preparations.js';
import type { FilmLine } from '../game/campaign/deadWeight/lines.js';
import type { WarFilmBeat } from '../game/campaign/deadWeight/filmReels.js';

/** Resolve text at the desk, film and HUD boundary only. The simulation,
 * branch history and recordings always keep the same canonical identifiers. */
const slug = (str: string) =>
  str
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/-$/, '');
const local = (key: string, source: string) => t('dw.' + key, undefined, source);
const artist = (who: string) => (who ? local('speaker.' + slug(who), who) : '');
export const warMode = (mode: WarOperation['mode']) => local('mode.' + mode, mode);
export const localLine = (cue: FilmLine) => ({ speaker: artist(cue.speaker), text: local('cue.' + cue.id, cue.text) });

export function warCommand(id: CampaignCommandId): WarCommand {
  const c = COMMANDS[id];
  const tr = (key: string, v: string) => local(id + '.' + key, v);
  const outcome = (k: Plan) => ({
    title: tr(k + '.title', c.endings[k].title),
    text: tr(k + '.text', c.endings[k].text),
  });
  return {
    name: getLocalizedFactionName(id, c.name),
    title: tr('title', c.title),
    role: tr('role', c.role),
    intro: tr('intro', c.intro),
    acts: c.acts.map((v, i) => tr('act' + i, v)),
    endings: { A: outcome('A'), B: outcome('B') },
  };
}
export function localOperation(o: WarOperation): WarOperation {
  const tr = (key: string, v: string) => local(o.code + '.' + key, v);
  return {
    ...o,
    title: tr('title', o.title),
    location: tr('location', o.location),
    objective: tr('objective', o.objective),
    situation: tr('situation', o.situation),
    stakes: tr('stakes', o.stakes),
    battle: local('battle.' + slug(o.battle), o.battle),
    plans: { A: tr('A', o.plans.A), B: tr('B', o.plans.B) },
    sectors: o.sectors.map((s, i) => ({ ...s, label: tr('sector' + i, s.label) })),
    radio: {
      speaker: artist(o.radio.speaker),
      line: local('cue.dw-radio-' + o.code, o.radio.line),
      aftermath: tr('aftermath', o.radio.aftermath),
    },
  };
}
export function deskOperation(id: string) {
  const op = operationFor(id);
  return op && localOperation(op);
}
export function localVisit(v: WarVisit): WarVisit {
  const tr = (key: string, s: string) => local(v.id + '.' + key, s);
  const choice = (k: Plan) => ({
    title: tr(k + '.title', v.choices[k].title),
    effect: tr(k + '.effect', v.choices[k].effect),
  });
  return {
    ...v,
    title: tr('title', v.title),
    district: local(v.commandId + '.district', v.district),
    evidence: v.evidence.map((x, i) => ({
      ...x,
      speaker: artist(x.speaker),
      label: tr(i + '.label', x.label),
      line: tr(i + '.line', x.line),
    })),
    choices: { A: choice('A'), B: choice('B') },
  };
}
export function preparationFor(id: CampaignCommandId, index: CampaignMissionIndex) {
  const v = homeForChapter(id, index);
  return v && localVisit(v);
}

export function localSlate(op: WarOperation, beat: WarFilmBeat): WarFilmBeat {
  const { title, place } = beat;
  const c = COMMANDS[op.commandId],
    view = warCommand(op.commandId);
  const localized = localOperation(op);
  const day = t('uiFront.deadWeight.day', undefined, 'Day');
  const heading =
    title === op.title
      ? localized.title
      : title === c.title
        ? view.title
        : title === c.endings.A.title
          ? view.endings.A.title
          : title === c.endings.B.title
            ? view.endings.B.title
            : local('title.' + slug(title), title);
  const where = place.startsWith('Day ')
    ? day + ' ' + String(op.day).padStart(2, '0') + ' · ' + localized.location
    : place.endsWith(' · Day 12')
      ? view.name + ' · ' + day + ' 12'
      : local('place.' + slug(place), place);
  return { ...beat, title: heading, place: where };
}

// Victory, the next briefing, and the archive all read the same facts.
// The plan alone cannot tell us whether a crew or a vehicle survived.
const materialResults: Readonly<Record<string, string>> = {
  C6: 'titan',
  A1: 'pier',
  A8: 'engines',
  R5: 'garage',
};
export function warResult(
  op: WarOperation,
  plan: Plan,
  flags: Readonly<Record<string, string | number | boolean>>
): string {
  if (op.index === 9) return warCommand(op.commandId).endings[plan].text;
  const report = local('report.' + op.code + plan, '');
  const key = materialResults[op.code];
  const held = key ? flags['dw:result:' + op.code + ':' + key] : undefined;
  if (typeof held !== 'boolean') return report;
  const consequence = local('report.' + op.code + (held ? '.held' : '.lost'), '');
  return [report, consequence].filter(Boolean).join(' ');
}
