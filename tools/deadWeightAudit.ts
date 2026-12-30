import { readFileSync } from 'node:fs';
import { readFieldLog } from '../src/game/campaign/deadWeight/dispatchLog.js';
import { fieldReport } from '../src/game/campaign/deadWeight/fieldOrders.js';
import { reportTerm } from '../src/i18n/warReports.js';
import type { Orders } from './deadWeightOrders.js';

/** Check phrases actually emitted during a rehearsal. The locale suite checks
 * parity against this catalog, but cannot see a missing English template. */
export function fieldTextAudit() {
  const file = new URL('../src/i18n/locales/en/warField.json', import.meta.url);
  const catalog: Record<string, string> = JSON.parse(readFileSync(file, 'utf8'));
  const phrases = new Set<string>();
  const keys = new Set<string>();
  const missing = new Map<string, string>();
  function check(code: string, source?: string) {
    if (!source || phrases.has(source)) return;
    phrases.add(source);
    for (const part of source.split(' · ')) {
      if (!/[a-zA-Z]{2}/.test(part)) continue;
      const { key, template } = reportTerm(part);
      keys.add(key);
      if (catalog[key] !== template) missing.set(template, code + ' ' + key);
    }
  }
  const observe: Orders = (b) => {
    const report = fieldReport(b.rt);
    const code = b.op.code;
    if (report) {
      check(code, report.task);
      // Victory titles and voiced lines have their own campaign catalog.
      if (report.metric !== b.op.title) check(code, report.metric);
      check(code, report.threat);
      check(code, report.opportunity);
      for (const a of report.actions) {
        check(code, a.label);
        check(code, a.reason);
      }
      for (const pin of report.pins) check(code, pin.label);
    }
    for (const site of b.sites) check(code, site.label);
    for (const item of readFieldLog(b.rt)) if (!item.voice) check(code, item.message);
  };
  function complete() {
    for (const [template, context] of missing) console.error('Missing or conflicting field text', context, template);
    console.log(phrases.size, 'live phrases,', keys.size, 'field templates,', missing.size, 'unresolved');
    return missing.size === 0 && keys.size > 0;
  }
  return { observe, complete };
}
