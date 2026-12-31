import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { BUILDINGS, UNITS, getDefDesc, getDefName } from '../src/game/config.js';
import { getEntityInspectorData, sapperRepairDetails, wonderRepairDetails } from '../src/game/entityStats.js';
import { PLAYABLE_FACTIONS } from '../src/game/factionLore.js';
import { getLocale, setLocaleForTest } from '../src/i18n/index.js';
import { SUPPORTED_LOCALES } from '../src/i18n/types.js';
import { formatNumber } from '../src/i18n/format.js';
import { repairControl, repairModeLabel } from '../src/ui/repairControl.js';
import { HUDController } from '../src/ui/hud.js';
import { createFakeElement } from './testDom.js';

function scenario() {
  const wonder = { id: 55, type: 'wonder', team: 0, x: 80, z: 30, hp: 420, maxHp: 800 };
  const worker = { id: 19, type: 'engineer', team: 0, x: 60, z: 30, hp: 90, state: 'IDLE', engineerTargetId: 0 };
  const sim = { units: [worker], isAllyTeam: (a: number, b: number) => a === b || a === 2 };
  const button = () => repairControl(sim, 0, [wonder], 'ironbloom')!;
  return { wonder, worker, sim, button };
}

test('a Wonder dispatch follows eligible crews and never reports a wrench toggle', () => {
  const { wonder, worker, sim, button } = scenario();
  assert.equal(button().label, 'SEND SAPPER');
  assert.equal(button().pressed, null);
  assert.equal(button().disabled, false);
  worker.state = 'ENGINEER_ACTION';
  worker.engineerTargetId = wonder.id;
  assert.equal(button().label, 'SAPPER EN ROUTE');
  assert.ok(button().disabled);
  worker.x = 78;
  assert.equal(button().label, 'SAPPER ON SITE');
  worker.team = 1;
  assert.equal(button().label, 'NO IDLE SAPPER', 'an enemy capture order cannot disclose or supply a repair crew');
  worker.team = 2;
  assert.equal(button().label, 'SAPPER ON SITE');
  sim.units.push({ ...worker, id: 20, team: 0, state: 'IDLE', engineerTargetId: 0 });
  assert.equal(button().label, 'SEND ANOTHER SAPPER');
  assert.equal(button().disabled, false);
  assert.equal(repairControl(sim, -1, [wonder], 'ironbloom'), null);
  assert.equal(repairControl(sim, 1, [wonder], 'ironbloom'), null);
  assert.equal(repairControl(sim, 0, [{ ...wonder, buildProgress: 0.4 }], 'ironbloom'), null);
  assert.equal(repairControl(sim, 0, [{ ...wonder, hp: 800, repairing: true }], 'ironbloom'), null);
});

test('ordinary repairs and mixed building selections show the appropriate Alloy costs', () => {
  const { wonder, worker, sim } = scenario();
  worker.state = 'MOVING';
  const power = { ...wonder, id: 2, type: 'power', repairing: true };
  const regular = repairControl(sim, 0, [power], 'ironbloom')!;
  assert.equal(regular.pressed, true);
  assert.equal(regular.disabled, false);
  assert.match(regular.title, /25 HP\/s .*1 Alloy per 25 HP/);
  for (const selection of [
    [power, wonder],
    [wonder, power],
  ]) {
    const mixed = repairControl(sim, 0, selection, 'ironbloom')!;
    assert.equal(mixed.disabled, false);
    assert.equal(mixed.pressed, null);
    assert.equal(mixed.title, repairModeLabel());
  }
  const button = createFakeElement('button');
  const text = createFakeElement('span');
  const hud = Object.assign(Object.create(HUDController.prototype), {
    _domCache: {},
    btnRepair: button,
    modeBanner: createFakeElement('div'),
    modeBannerText: text,
    modeBannerIconEl: createFakeElement('span'),
  });
  hud._updateCursorAndModeBanner({ mode: 'repair' });
  assert.equal(button.title, repairModeLabel());
  assert.match(text.textContent, /Alloy.*25 HP\nWonder.*Sapper.*10 HP/);
  assert.equal(button.getAttribute('aria-pressed'), 'true');
  hud._updateCursorAndModeBanner({});
  assert.ok(hud.modeBanner.hidden);
});

test('repair readouts use the owner’s faction, rates and localized currency across all factions and languages', async () => {
  const previous = getLocale();
  try {
    for (const locale of SUPPORTED_LOCALES) {
      await setLocaleForTest(locale);
      for (const faction of PLAYABLE_FACTIONS) {
        const copy = wonderRepairDetails(faction);
        assert.ok(copy.includes(getDefName(UNITS.engineer, faction)));
        assert.ok(copy.includes(formatNumber(4.4)), `${locale}: independent drone rate`);
        assert.match(copy, /12/);
        assert.match(copy, /10/);
        assert.match(sapperRepairDetails(), /45.*25.*12.*10/);
        assert.doesNotMatch(copy + sapperRepairDetails() + repairModeLabel(), /\{\w+\}|undefined|NaN/);
        assert.match(getDefDesc(BUILDINGS.repairbay, faction), /44/);
        if (locale === 'en') assert.match(getDefDesc(UNITS.engineer, faction), /Alloy/);
      }
    }
    await setLocaleForTest('en');
    const { wonder, worker } = scenario();
    const inspect = (e: typeof wonder | typeof worker) =>
      getEntityInspectorData({}, e as unknown as Parameters<typeof getEntityInspectorData>[1]).description;
    assert.match(inspect(worker), /1 Alloy per 25 HP.*1 Alloy per 10 HP.*owner pays/);
    assert.match(
      inspect(wonder),
      /Arc-Welder Spider.*12 HP\/s.*each depot drone.*4\.4 HP\/s on its own.*1 Alloy per 10 HP/
    );
  } finally {
    await setLocaleForTest(previous);
  }
});
