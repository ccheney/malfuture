import { t, getLocale } from './format.js';
import type { FieldReport } from '../game/campaign/deadWeight/fieldOrders.js';

// Simulation reports carry changing counts, seconds and survey cells. Keep
// those as parameters so a localizer can put the numbers after the noun.
// Keys include the full phrase, so identical words in distinct sentences
// can be translated independently without indexing any live world data.
export function reportTerm(source: string) {
  const params: Record<string, string> = {};
  let i = 0;
  const template = source.replace(/\b[A-E][1-5]\b|\d+(?:\.\d+)?/g, (value) => {
    const name = 'v' + i++;
    params[name] = value;
    return '{' + name + '}';
  });
  const key =
    'war.' +
    template
      .replace(/%/g, ' percent ')
      .replace(/\+/g, ' plus ')
      .replace(/[^a-zA-Z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
  return { key, params, template };
}
export function reportText(source: string): string {
  if (!source || getLocale() === 'en') return source;
  return source
    .split(' · ')
    .map((part) => {
      if (!/[a-zA-Z]{2}/.test(part)) return part;
      const { key, params, template } = reportTerm(part);
      return t(key, params, template);
    })
    .join(' · ');
}
export function localReport(r: FieldReport): FieldReport {
  if (getLocale() === 'en') return r;
  return {
    ...r,
    task: reportText(r.task),
    metric: reportText(r.metric),
    threat: reportText(r.threat),
    opportunity: reportText(r.opportunity),
    actions: r.actions.map((a) => ({ ...a, label: reportText(a.label), reason: a.reason && reportText(a.reason) })),
    pins: r.pins.map((p) => ({ ...p, label: reportText(p.label) })),
  };
}
