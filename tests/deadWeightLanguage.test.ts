import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { test } from 'vite-plus/test';
import { warTakes } from '../src/engine/campaign/warTakes.js';
import { COMMANDS, OPERATIONS } from '../src/game/campaign/deadWeight/book.js';
import { FIELD_LINES, fieldLine } from '../src/game/campaign/deadWeight/lines.js';
import { WAR_VISITS } from '../src/game/campaign/deadWeight/preparations.js';
import { LEGENDS } from '../src/game/legendRoster.js';
import { warMapSpec, warHomeMapSpec } from '../src/game/map/campaign/warMap.js';
import {
  legendAura,
  localLine,
  localOperation,
  warBriefing,
  warCast,
  warLegendAwaken,
  warLegendJoin,
  warLegendTactic,
  warOutcome,
  warResult,
  warTheater,
} from '../src/i18n/deadWeight.js';
import { setActiveCatalog } from '../src/i18n/format.js';
import { SUPPORTED_LOCALES } from '../src/i18n/types.js';
import { reportTerm, reportText } from '../src/i18n/warReports.js';
import { WAR_DESK_EN, deskText } from '../src/ui/deadWeightDeskText.js';

type Catalog = Record<string, string>;
function catalog(lang: string, name: string): Catalog {
  return JSON.parse(readFileSync('src/i18n/locales/' + lang + '/' + name + '.json', 'utf8'));
}
const canonical = catalog('en', 'deadWeight');
const hud = catalog('en', 'warField');
const resultKeys = { C6: 'titan', A1: 'pier', R5: 'garage', A8: 'engines' };

test('the live campaign refers to the same object on every surface and has no archived route targets', () => {
  const retired =
    /\b(?:bells?|belle|passenger vote|missing note|last district|friendly relay|marshal|ones with the dishes|all crews, return to the lift)\b/i;
  for (const op of OPERATIONS) {
    const map = warMapSpec(op);
    assert.doesNotMatch(JSON.stringify(map).replaceAll(/[-_]/g, ' '), retired, op.code);
    for (const [key, text] of Object.entries({
      title: op.title,
      objective: op.objective,
      location: op.location,
      stakes: op.stakes,
      situation: op.situation,
      ...op.plans,
    })) {
      assert.equal(canonical['dw.' + op.code + '.' + key], text, op.code + ' ' + key);
    }
    if (op.index === 9) assert.match(op.objective + ' ' + op.situation, /Singularity Core/);
  }
  for (const visit of WAR_VISITS) {
    const map = warHomeMapSpec(visit.id);
    assert.doesNotMatch(JSON.stringify(map).replaceAll(/[-_]/g, ' '), retired);
    assert.deepEqual(
      map.accessTargets.map((t) => [t.coord, t.name]),
      visit.evidence.map((e) => [e.cell, e.label])
    );
  }
  for (const contents of [canonical, hud, catalog('en', 'warDesk'), catalog('en', 'warResults')]) {
    for (const text of Object.values(contents)) assert.doesNotMatch(text, retired);
  }
});

test('matching language keys, battle outcomes, field parameters and desk labels in each supported language', () => {
  const keys = Object.keys(WAR_DESK_EN) as (keyof typeof WAR_DESK_EN)[];
  try {
    for (const locale of SUPPORTED_LOCALES) {
      const desk = catalog(locale, 'warDesk'),
        reports = catalog(locale, 'warField'),
        story = catalog(locale, 'deadWeight'),
        results = catalog(locale, 'warResults');
      for (const [source, local] of [
        [canonical, story],
        [hud, reports],
        [catalog('en', 'warDesk'), desk],
        [catalog('en', 'warResults'), results],
      ]) {
        assert.deepEqual(Object.keys(local).sort(), Object.keys(source).sort(), locale);
        assert.ok(Object.values(local).every((text) => typeof text === 'string' && text.trim().length > 0));
      }
      setActiveCatalog(locale, { ...story, ...desk, ...reports, ...results }, {});
      assert.equal(warTheater().split('\n').length, 3, locale);
      // The same quoted order is intercepted in G1 and recovered in G5 in every language.
      const forged = story['dw.G1.brief'].split('\n')[1];
      const recording = story['dw.G5.outcome'].split('\n');
      assert.ok(forged && recording[1].length > forged.length, locale);
      assert.equal(recording[3], forged, locale);
      const endings = OPERATIONS.filter((op) => op.index === 9).flatMap((op) =>
        (['A', 'B'] as const).map((plan) => warOutcome(localOperation(op), plan))
      );
      assert.equal(new Set(endings).size, 10, locale + ' distinct accounts of the Fracture');
      for (const k of keys) assert.equal(deskText(k), desk['uiFront.deadWeight.' + k]);
      for (const [key, template] of Object.entries(hud)) {
        // Use different values to catch repeated or misnumbered parameters.
        const sample = (s: string) => s.replace(/\{v(\d+)\}/g, (_all, i) => String(37 + Number(i)));
        const tokens = (s: string) => (s.match(/\{v\d+\}/g) ?? []).sort();
        assert.deepEqual(tokens(reports[key]), tokens(template), locale + ' ' + key);
        assert.equal(reportTerm(sample(template)).key, key);
        assert.equal(reportText(sample(template)), sample(reports[key]), locale + ' ' + key);
      }
      const captions = Object.keys(story).filter((key) => key.startsWith('dw.cue.'));
      assert.equal(captions.length, FIELD_LINES.length);
      for (const cue of FIELD_LINES) {
        const copy = localLine(cue);
        const speaker = cue.speaker.toLowerCase().replace(/[^a-z0-9]+/g, '-');
        assert.equal(copy.speaker, story['dw.speaker.' + speaker], cue.id);
        assert.equal(copy.text, story['dw.cue.' + cue.id], cue.id);
      }
      for (const op of OPERATIONS) {
        const copy = localOperation(op);
        assert.equal(copy.title, story['dw.' + op.code + '.title']);
        assert.ok(warCast(copy.commandId).trim() && warBriefing(copy).trim(), locale + ' ' + op.code);
        const def = LEGENDS[op.commandId];
        const tactic = warLegendTactic(copy);
        assert.equal(!!tactic, op.index >= 4, locale + ' ' + op.code);
        if (op.index === 4) {
          assert.match(legendAura(op.commandId), /24/);
          assert.ok(warLegendJoin(op.commandId).includes(reportText(def.name)));
          assert.ok(warLegendAwaken(op.commandId).includes(reportText(def.actions.at(-1)!)));
        }
        const distinct = op.index === 9 || ['I5', 'I8', 'G7'].includes(op.code);
        assert.equal(warOutcome(copy, 'A') !== warOutcome(copy, 'B'), distinct, op.code);
        for (const path of ['A', 'B'] as const) {
          const account = story['dw.' + op.code + '.outcome' + (distinct ? path : '')];
          assert.ok(account, op.code + path);
          assert.equal(warOutcome(copy, path), account);
          const line = warResult(copy, path, {});
          assert.ok(line, op.code + path);
          if (op.index < 9) {
            const report = warResult(copy, path, { ['dw:result:' + op.code + ':returning']: 8 });
            assert.ok(report.startsWith(line) && report.slice(line.length).includes('8'), op.code);
          }
          assert.equal(line, results['dw.report.' + op.code + path], op.code);
          if (Object.hasOwn(resultKeys, op.code)) {
            const key = resultKeys[op.code as keyof typeof resultKeys];
            const withAsset = (value: boolean) =>
              warResult(copy, path, { ['dw:result:' + op.code + ':' + key]: value });
            const base = 'dw.report.' + op.code + path;
            assert.equal(withAsset(true), results[base + '.held'], locale + ' ' + base);
            assert.equal(withAsset(false), results[base + '.lost'], locale + ' ' + base);
            assert.equal(new Set([line, withAsset(true), withAsset(false)]).size, 3);
            assert.equal(warResult(copy, path, { ['dw:result:' + op.code + ':' + key]: 'unknown' }), line);
            const alt = path === 'A' ? 'B' : 'A';
            assert.notEqual(withAsset(true), results['dw.report.' + op.code + alt + '.held']);
            assert.notEqual(withAsset(false), results['dw.report.' + op.code + alt + '.lost']);
          }
        }
      }
    }
  } finally {
    setActiveCatalog('en', {});
  }
});

interface AudioManifest {
  music: { command: keyof typeof COMMANDS; title: string; durationMs: number }[];
  audio: { key: string; take: string; durationMs: number; prompt: string; voice_id?: string; actor?: string }[];
}
test('the packaged score, field effects and every spoken caption agree with the recording ledger', () => {
  const manifest: AudioManifest = JSON.parse(readFileSync('docs/campaign/dead-weight/audio.json', 'utf8'));
  const dir = 'assets/campaign/dead-weight/';
  assert.deepEqual(manifest.music.map((m) => m.command).sort(), Object.keys(COMMANDS).sort());
  const paths = new Set<string>();
  const verify = (id: string, duration: number) => {
    assert.ok(!paths.has(id), id);
    assert.equal(warTakes[id], duration, id);
    assert.ok(Number.isFinite(duration) && duration > 0);
    assert.ok(statSync(dir + id + '.mp3').size > 1024, id);
    paths.add(id);
  };
  for (const m of manifest.music) {
    assert.equal(m.title, COMMANDS[m.command].title);
    verify(m.command, m.durationMs);
  }
  for (const { key, prompt, take, durationMs, actor } of manifest.audio) {
    assert.ok(take && prompt);
    verify(key, durationMs);
    if (key.startsWith('dw-')) {
      assert.equal(canonical['dw.cue.' + key], prompt, key);
      assert.equal(fieldLine(key)?.text, prompt, key);
      assert.equal(fieldLine(key)?.speaker, actor, key);
    }
  }
  const cast = (id: string) => manifest.audio.find((a) => a.key === 'dw-command-' + id)?.voice_id;
  assert.ok(cast('C1'));
  assert.equal(cast('C1'), cast('C8'));
  assert.notEqual(cast('C2'), cast('C8'));
  assert.equal(FIELD_LINES.length, 48);
  for (const op of OPERATIONS) {
    assert.ok(!op.enemies.includes(op.commandId), op.code);
    assert.ok(
      FIELD_LINES.some((line) => line.id.split('-')[2] === op.code),
      op.code
    );
  }
  assert.equal(manifest.audio.filter((a) => a.key.startsWith('dw-')).length, FIELD_LINES.length);
  assert.equal(paths.size, FIELD_LINES.length + 11 + 5);
  assert.deepEqual([...paths].sort(), Object.keys(warTakes).sort());
  assert.deepEqual(
    readdirSync(dir)
      .filter((p) => p.endsWith('.mp3'))
      .sort(),
    [...paths].map((p) => p + '.mp3').sort()
  );
});
