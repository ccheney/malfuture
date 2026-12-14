import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { SUPPORTED_LOCALES, getLocale, setLocaleForTest, t } from '../src/i18n/index.js';
import { HUDController } from '../src/ui/hud.js';
import { createFakeElement } from './testDom.js';

function economyStrip() {
  const module = createFakeElement('div');
  const rate = createFakeElement('span');
  const raw = createFakeElement('span');
  const hudV2 = { lastVtxPerMin: 440 };
  const hud = Object.assign(Object.create(HUDController.prototype), {
    hudV2,
    resVtxModEl: module,
    vtxRateEl: rate,
    vtxRawBadgeEl: raw,
    _domCache: {},
  }) as HUDController;
  const team = {
    credits: 0,
    storageCap: 1500,
    rawVtx: 0,
    rawVtxCap: 600,
    vtxProcessRate: 0,
    upkeepPerMinute: 120,
    upkeepShortfallSec: 0,
  };
  const other = { ...team, credits: 1100, upkeepPerMinute: 888 };
  const sim = { localTeam: 0, teams: [team, other] };
  const update = () => hud._updateEconomyAndPower(sim, sim.teams[sim.localTeam] ?? {});
  return { update, module, rate, raw, team, sim, hudV2 };
}

test('the VTX ribbon shows net income, preserves the full indicator and only reports the current team', () => {
  const { update, module, rate, raw, team, sim, hudV2 } = economyStrip();
  update();
  assert.equal(rate.textContent, '+320/m');
  assert.match(module.dataset.tipDetail!, /Income \+440 VTX\/min · Upkeep −120 VTX\/min/);
  assert.ok(!module.dataset.tipDetail!.includes('888'));
  assert.equal(raw.textContent, 'RAW 0');
  team.upkeepPerMinute = 570;
  team.credits = 1200;
  update();
  assert.equal(rate.textContent, '-130/m');
  assert.ok(!module.classList.contains('is-deficit'), 'a funded army has no penalty');
  team.credits = 1500;
  update();
  assert.equal(rate.textContent, 'FULL');
  assert.equal(hudV2.lastVtxPerMin, 440, 'the market estimate stays gross');
  sim.localTeam = 1;
  update();
  assert.ok(!module.dataset.tipDetail!.includes('440'), 'a POV switch cannot display the previous gross estimate');
  hudV2.lastVtxPerMin = 900;
  update();
  assert.equal(rate.textContent, '+12/m');
  sim.localTeam = -1;
  update();
  assert.ok(!module.dataset.tipDetail!.includes('888'));
  assert.equal(rate.textContent, '—');
});

test('the VTX subline shows grace, slowdown and recovery without hiding net income or repeating unchanged writes', () => {
  const { update, module, rate, raw, team } = economyStrip();
  team.upkeepShortfallSec = 12;
  update();
  assert.equal(raw.textContent, 'UPKEEP 12/30s');
  assert.ok(!raw.classList.contains('is-empty'));
  assert.ok(module.classList.contains('is-deficit'));
  assert.match(module.dataset.tipDetail!, /after 30s/);
  team.upkeepShortfallSec = 90;
  update();
  assert.equal(raw.textContent, 'MOVE / FIRE −10%');
  assert.match(module.dataset.tipDetail!, /speed and fire rate −10%/);
  assert.equal(rate.textContent, '+320/m');
  const writes = raw._textWrites;
  update();
  assert.equal(raw._textWrites, writes);
  team.upkeepShortfallSec = 150;
  update();
  assert.equal(raw.textContent, 'MOVE / FIRE −20%');
  team.upkeepShortfallSec = 0;
  team.rawVtx = 76;
  team.vtxProcessRate = 11;
  update();
  assert.equal(raw.textContent, 'RAW 76 · 11/s');
  assert.ok(!module.classList.contains('is-deficit'));
  assert.doesNotMatch(module.dataset.tipDetail!, /fire rate/);
});

test('upkeep feedback renders in every locale with localized warning and penalty values', async () => {
  const original = getLocale();
  try {
    for (const locale of SUPPORTED_LOCALES) {
      await setLocaleForTest(locale);
      const { update, module, raw, team } = economyStrip();
      team.upkeepShortfallSec = 3;
      update();
      assert.equal(raw.textContent, t('uiHud.econ.upkeepGrace', { used: 3, grace: 30 }));
      assert.ok(module.dataset.tipDetail?.includes(t('uiHud.econ.upkeepGraceTip', { grace: 30 })), locale);
      team.upkeepShortfallSec = 60;
      update();
      assert.equal(raw.textContent, t('uiHud.econ.upkeepPenalty', { loss: 5 }));
      assert.ok(module.dataset.tipDetail?.includes(t('uiHud.econ.upkeepPenaltyTip', { loss: 5 })), locale);
      assert.ok(module.dataset.tipDetail?.includes(t('uiHud.econ.upkeepTip', { income: 440, cost: 120 })), locale);
    }
  } finally {
    await setLocaleForTest(original);
  }
});
