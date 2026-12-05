// HUD redesign (#129, #130-#145): behaviour of the restyled HUD surfaces.
import { test } from 'vitest';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { HUDController } from '../src/ui/hud.js';

const rootDir = path.resolve(import.meta.dirname, '..');
const read = (...p) => fs.readFileSync(path.join(rootDir, ...p), 'utf8');

/** A text node stand-in: `_setText` only writes `textContent`. */
const fakeEl = () => ({
  textContent: '',
  title: '',
  hidden: false,
  dataset: {},
  classList: { toggle() {}, add() {}, remove() {}, contains: () => false },
  style: { setProperty() {} },
  setAttribute() {},
});

/** A HUDController with no DOM: only the fields the method under test reads. */
function bareHud(fields = {}) {
  const hud = Object.create(HUDController.prototype);
  hud._domCache = {};
  hud._activeFaction = 'ironbloom';
  return Object.assign(hud, fields);
}

test('the diplomacy drawer mounts outside the ribbon and is not clipped by it (#144)', () => {
  const hudV2 = read('src', 'ui', 'hudV2.ts');
  const mountLine = hudV2.split('\n').find((l) => l.includes('this._ensureDiplomacyDrawer('));
  assert.ok(mountLine, 'mount calls _ensureDiplomacyDrawer');
  assert.ok(!mountLine.includes('sysBarHost'), `drawer is not mounted into the ribbon: ${mountLine.trim()}`);
  assert.ok(!hudV2.includes("getElementById('hud-system-bar')"), 'hudV2 does not look up the ribbon controls');
  const css = read('styles', 'hudV2.css');
  const rule = css.match(/\n\.hudv2-diplomacy-drawer \{([^}]*)\}/);
  assert.ok(rule, 'drawer rule exists');
  assert.match(rule[1], /position:\s*fixed/);
  assert.ok(!css.includes('.hud-system-bar > .hudv2-diplomacy-drawer'), 'no rule for the old ribbon host');
});

test('the ribbon VTX rate returns to the income after storage stops being full (#131)', () => {
  const vtxRateEl = fakeEl();
  const hud = bareHud({ vtxRateEl, hudV2: { lastVtxPerMin: 440 } });
  const sim = { localTeam: 0, teams: [], buildings: [], units: [] };
  hud._updateEconomyAndPower(sim, { credits: 1500, storageCap: 1500, alloy: 0, alloyStorageCap: 600 });
  assert.equal(vtxRateEl.textContent, 'FULL');
  hud._updateEconomyAndPower(sim, { credits: 900, storageCap: 1500, alloy: 0, alloyStorageCap: 600 });
  assert.equal(vtxRateEl.textContent, '+440/m');
  // Only HUDController writes the ribbon figure.
  assert.ok(!read('src', 'ui', 'hudV2.ts').includes("'ribbon-vtx-rate'"));
});
