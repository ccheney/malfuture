import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'vite-plus/test';
import { dispatchAudioCues } from '../src/app/audioBridge.js';
import { operationFor } from '../src/game/campaign/deadWeight/book.js';
import type { FieldReport } from '../src/game/campaign/deadWeight/fieldOrders.js';
import { loadWarMap } from '../src/game/map/campaign/warMap.js';
import { contactNotice, surveySector } from '../src/game/campaign/deadWeight/survey.js';
import { setActiveCatalog } from '../src/i18n/format.js';
import { SUPPORTED_LOCALES } from '../src/i18n/types.js';
import { reportText } from '../src/i18n/warReports.js';
import { splitJumpSuffix } from '../src/ui/alertStack.js';
import { WarField } from '../src/ui/warField.js';
import { installFrontHarness } from './uiBatchHelpers.js';

const operation = operationFor('rustborn-01')!;
const map = loadWarMap(operation, 343);

test('old checkpoint logs and current reports both translate their changing field values', () => {
  // A resumed mission can contain both versions of a notice in one log.
  const messages = [
    'A winch works faster. A destroyed die can be dredged from B5.',
    'A winch is faster, but you can dredge up a destroyed die at B5.',
    'Last gun lost. The remaining crawler had 74% hull.',
    'When we lost our last gun, the surviving crawler still had 74% hull.',
  ];
  try {
    for (const locale of SUPPORTED_LOCALES) {
      const reports = JSON.parse(readFileSync('src/i18n/locales/' + locale + '/warField.json', 'utf8'));
      setActiveCatalog(locale, reports, {});
      for (const message of messages) {
        const text = reportText(message);
        if (locale === 'en') assert.equal(text, message);
        else assert.notEqual(text, message, locale);
        assert.ok(text.includes(message.includes('B5') ? 'B5' : '74'), locale);
        assert.doesNotMatch(text, /\{v\d+\}/);
      }
    }
  } finally {
    setActiveCatalog('en', {});
  }
});

test('field notices distinguish visible fronts without disclosing a hidden contact or breaking the jump key', () => {
  for (const cell of Object.values(map.campaign.cells)) {
    const { x, z } = cell.worldCenter;
    assert.equal(surveySector(map, x, z), cell.coord);
    const notice = '⚠ ENEMY DETECTED — [B] JUMP';
    assert.equal(
      contactNotice(map, notice, x, z, () => false),
      notice
    );
    assert.deepEqual(splitJumpSuffix(contactNotice(map, notice, x, z, () => true)), {
      text: '⚠ ' + cell.coord + ' · ENEMY DETECTED',
      jump: true,
    });
    assert.equal(
      contactNotice(map, '接触', x, z, () => true),
      cell.coord + ' · 接触'
    );
    assert.equal(
      contactNotice(map, notice, undefined, z, () => true),
      notice
    );
    assert.equal(
      contactNotice(map, notice, -1, z, () => true),
      notice
    );
  }
});

test('the audio bridge labels only visible campaign contacts and preserves the original ping address', () => {
  const { x, z } = map.campaign.cells.D2.worldCenter;
  const notice = '⚠ ENEMY DETECTED — [B] JUMP';
  const ping = { kind: 'announce', cue: 'enemy_detected', pingKind: 'enemy', voiced: false, wx: x, wz: z };
  function alerts(campaign: boolean, visible: boolean) {
    const toasts: unknown[][] = [];
    // The actual render view can differ from the simulation when watching a replay.
    const sim = {
      map,
      localTeam: 0,
      teams: [{ faction: 'rustborn' }],
      campaignRuntime: campaign ? {} : null,
      fog: { isWorldVisible: () => true },
      drainAudioEvents: () => [ping, { ...ping, pingKind: undefined }],
    };
    const tracker = { update() {} };
    dispatchAudioCues({
      live: { sim, settings: {}, hud: { showToast: (...args: unknown[]) => toasts.push(args) } },
      getRenderSim: () => ({ localTeam: 0, fog: { isWorldVisible: () => visible } }),
      isWorldPosInViewport: () => false,
      announceToastText: () => notice,
      audio: { listener: { x, z, yaw: 0 }, observeBattle() {}, getEffectiveMaxGlobalVoices: () => 1 },
      volley: { drain: () => [] },
      movementAudio: tracker,
      camera: { targetX: x, targetZ: z },
      siegeCueTracker: tracker,
      doomsdayCueTracker: tracker,
    } as unknown as Parameters<typeof dispatchAudioCues>[0]);
    return toasts;
  }
  const expected = { severity: 1, family: 'combat' };
  const located = { ...expected, x, z };
  assert.deepEqual(alerts(true, true), [
    ['⚠ D2 · ENEMY DETECTED — [B] JUMP', 4200, located],
    [notice, 2800, expected],
  ]);
  // A previously seen ping keeps its last position, never a live sector through fog.
  assert.deepEqual(alerts(true, false)[0], [notice, 4200, located]);
  assert.deepEqual(alerts(false, true)[0], [notice, 4200, located]);
});

const report: FieldReport = {
  task: 'Break the escort and winch the gun clear.',
  metric: 'Escorts 1/2',
  threat: '',
  opportunity: '',
  actions: [{ id: 'cut-east', label: 'Drop east bridge', cell: 'D2', available: true }],
  pins: [{ cell: 'D2', label: 'East bridge', tone: 'primary' }],
};

function setup(paused = false) {
  const dom = installFrontHarness({ elementOpts: { canvasCtx: 'null' } });
  const field = new WarField(dom.body as unknown as HTMLElement, operation, map, {
    dispatches: () => [],
    deploy() {},
    desk() {},
    retry() {},
    restart() {},
    pause(value) {
      paused = value;
    },
    isPaused: () => paused,
    issue: () => true,
    focus() {},
  });
  field.live();
  field.update(report, 1, '');
  const top = dom.body.querySelector('.dwf-top')!;
  const open = top.querySelector('button')!;
  const pin = () => dom.body.querySelector('[data-war-pin]')!;
  const order = () => dom.body.querySelector('[data-war-order]')!;
  return {
    field,
    paused: () => paused,
    body: dom.body,
    open,
    pin,
    order,
    dispose() {
      field.dispose();
      dom.restore();
    },
  };
}

test('Live field buttons retain native activation, pointer clicks and battle shortcuts stay independent', () => {
  const h = setup();
  try {
    const shortcuts: string[] = [];
    h.body.addEventListener('keydown', (e) => shortcuts.push(e.key ?? ''));
    for (const button of [h.open, h.pin(), h.order()]) {
      button.focus();
      for (const key of ['Enter', ' ', 'Tab']) {
        button.dispatchEvent({ type: 'keydown', key, preventDefault: () => assert.fail('native activation blocked') });
      }
    }
    assert.deepEqual(shortcuts, []);
    h.order().dispatchEvent({ type: 'keydown', key: 'f' });
    h.order().dispatchEvent({ type: 'click', detail: 1 });
    assert.equal(document.activeElement, null);
    h.order().dispatchEvent({ type: 'keydown', key: ' ' });
    assert.deepEqual(shortcuts, ['f', ' ']);
  } finally {
    h.dispose();
  }
});

test('a tactical pause keeps one order pending and survives a trip to the log', () => {
  const h = setup(true);
  try {
    h.order().click();
    assert.equal(h.order().querySelector('small')?.textContent, 'Queued for resume');
    assert.ok(h.order().disabled);
    h.open.click();
    h.body.querySelector('button.chud-btn-deploy')!.click();
    assert.ok(h.paused());
    assert.ok(h.order().disabled);
    h.field.update(report, 2, '');
    assert.ok(!h.order().disabled);
    assert.ok(!h.order().querySelector('small'));
  } finally {
    h.dispose();
  }
});

test('A keyboard player can leave the field log and keep focus through changing warnings and orders', () => {
  const h = setup();
  try {
    h.open.focus();
    h.open.click();
    assert.ok(h.field.blocking);
    h.body.querySelector('button.chud-btn-deploy')!.dispatchEvent({ type: 'keydown', key: 'Escape' });
    assert.equal(h.field.blocking, false);
    assert.equal(document.activeElement, h.open);
    h.pin().focus();
    h.field.update({ ...report, pins: [{ ...report.pins[0], urgent: true }] }, 2, '');
    assert.equal(document.activeElement, h.pin());
    h.order().focus();
    h.field.update({ ...report, actions: [{ ...report.actions[0], available: false }] }, 3, '');
    assert.equal(document.activeElement, h.open);
  } finally {
    h.dispose();
  }
});
