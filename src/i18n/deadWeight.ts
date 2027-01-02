import { t } from './format.js';
import { reportText } from './warReports.js';
import { LEGENDS, LEGEND_RADIUS_TILES } from '../game/legendRoster.js';
import { getLocalizedFactionName } from './catalogFormat.js';
import { makeMissionId, type CampaignCommandId, type CampaignMissionIndex } from '../game/campaign/types.js';
import {
  COMMANDS,
  operationFor,
  type Plan,
  type WarCommand,
  type WarOperation,
} from '../game/campaign/deadWeight/book.js';
import { homeForChapter, type WarVisit } from '../game/campaign/deadWeight/preparations.js';
import type { FieldLine } from '../game/campaign/deadWeight/lines.js';

/** Resolve text at the desk and HUD boundary only. The simulation,
 * branch history and recordings always keep the same canonical identifiers. */
const slug = (str: string) =>
  str
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/-$/, '');
const local = (key: string, source: string) => t('dw.' + key, undefined, source);
const artist = (who: string) => (who ? local('speaker.' + slug(who), who) : '');
export const warMode = (mode: WarOperation['mode']) => local('mode.' + mode, mode);
export const localLine = (cue: FieldLine) => ({ speaker: artist(cue.speaker), text: local('cue.' + cue.id, cue.text) });
export const warTheater = () => local('vesper', '');
export const warCast = (id: CampaignCommandId) => local(id + '.cast', '');
export const warBriefing = (op: WarOperation) => local(op.code + '.brief', '');
export const warLegendJoin = (id: CampaignCommandId) => t('dw.legendJoin', { name: reportText(LEGENDS[id].name) });
export const legendAura = (id: CampaignCommandId) => t('dw.' + id + '.aura', { radius: LEGEND_RADIUS_TILES });
export const warLegendTactic = (op: WarOperation) => local(op.code + '.legend', '');
export const warLegendAwaken = (id: CampaignCommandId) =>
  t('dw.legendAwaken', { ability: reportText(LEGENDS[id].actions.at(-1)!) });

/** Resolve the ending from the plan actually played, including an archived replay.
 * Most field actions share a debrief. The tactical report separately records losses. */
export function warOutcome(op: WarOperation, plan: Plan) {
  const key = op.code + '.outcome';
  return local(key + plan, '') || local(key, '');
}

export function warCommand(id: CampaignCommandId): WarCommand {
  const c = COMMANDS[id];
  const tr = (key: string, v: string) => local(id + '.' + key, v);
  return {
    name: getLocalizedFactionName(id, c.name),
    title: tr('title', c.title),
    role: tr('role', c.role),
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
    title: deskOperation(makeMissionId(v.commandId, v.chapter))?.title ?? v.title,
    district: local(v.commandId + '.district', v.district),
    evidence: v.evidence.map((x, i) => ({
      ...x,
      label: tr(i + '.label', x.label),
    })),
    choices: { A: choice('A'), B: choice('B') },
  };
}
export function preparationFor(id: CampaignCommandId, index: CampaignMissionIndex) {
  const v = homeForChapter(id, index);
  return v && localVisit(v);
}

// The chosen plan alone cannot tell us which assets survived.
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
  const keyForPlan = 'report.' + op.code + plan;
  const report = local(keyForPlan, '');
  const key = materialResults[op.code];
  const held = key ? flags['dw:result:' + op.code + ':' + key] : undefined;
  const outcome = typeof held === 'boolean' ? local(keyForPlan + (held ? '.held' : '.lost'), report) : report;
  const count = flags['dw:result:' + op.code + ':returning'];
  if (op.index === 9 || typeof count !== 'number' || count <= 0) return outcome;
  const next = operationFor(makeMissionId(op.commandId, (op.index + 1) as CampaignMissionIndex))!;
  const location = local(next.code + '.location', next.location);
  return outcome + ' ' + t('dw.returning', { count, location });
}
