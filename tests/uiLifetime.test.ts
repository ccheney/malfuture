import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { DialogsController } from '../src/ui/dialogs.js';
import { HUDController } from '../src/ui/hud.js';
import { presentInfoCard, presenting } from '../src/ui/hud/infoCard.js';

test('mount, disposal and remount detach HUD observers and HUD and dialog listeners on reused controls', () => {
  let fits = 0;
  let updates = 0;
  let observers = 0;
  class Observer {
    constructor() {
      observers++;
    }
    observe() {}
    disconnect() {
      observers--;
    }
  }
  const win = new EventTarget();
  const chips = {
    getBoundingClientRect: () => {
      fits++;
      return { width: 0 };
    },
  };
  const column = { style: { removeProperty() {} } };
  const doc = {
    documentElement: { style: { getPropertyValue: () => '1' } },
    getElementById: (id: string) => (id === 'hud-status-chips' ? chips : id === 'top-left-hud' ? column : null),
  };
  const mock = { window: win, document: doc, ResizeObserver: Observer, MutationObserver: Observer };
  const saved = Object.getOwnPropertyDescriptors(globalThis);
  const filter = new EventTarget();
  try {
    Object.assign(globalThis, mock);
    for (let i = 0; i < 2; i++) {
      const hud = Object.assign(Object.create(HUDController.prototype), {
        _cardTooltipCleanups: [],
        _dockTooltipCleanups: [],
        _buffTooltipCleanups: [],
      });
      const dialogs = Object.assign(Object.create(DialogsController.prototype), {
        _techTooltipCleanups: [],
        helpHotkeyFilter: filter,
        _renderHelpHotkeys: () => {
          updates++;
        },
      });
      hud._initStatusChipsClearance();
      dialogs._bindHelpControls();
      assert.equal(observers, 2);
      const before = [fits, updates];
      const fire = () => {
        win.dispatchEvent(new Event('resize'));
        filter.dispatchEvent(new Event('input'));
      };
      fire();
      assert.deepEqual(
        [fits, updates],
        before.map((n) => n + 1)
      );
      hud.dispose();
      dialogs.dispose();
      hud.dispose();
      dialogs.dispose();
      fire();
      assert.equal(observers, 0);
      assert.deepEqual(
        [fits, updates],
        before.map((n) => n + 1)
      );
    }
  } finally {
    for (const key of Object.keys(mock)) {
      if (saved[key]) Object.defineProperty(globalThis, key, saved[key]);
      else Reflect.deleteProperty(globalThis, key);
    }
  }
});

test('the shared HUD card invalidates stale content when moving across presenter types', () => {
  const card = { dataset: { tone: 'warn' } } as unknown as HTMLElement;
  assert.equal(presentInfoCard(card, 'build'), true);
  assert.equal(presentInfoCard(card, 'build'), false);
  assert.equal(presentInfoCard(card, 'simple'), true);
  assert.equal(presenting(card, 'build'), false);
  assert.equal(presentInfoCard(card, 'directive'), true);
  assert.equal(presentInfoCard(card, 'build'), true);
});

test('the active menu mounts fewer than half the authored nodes and translation targets before first use', async () => {
  const { readFileSync } = await import('node:fs');
  const html = readFileSync('index.html', 'utf8');
  const active = html.replace(/<template data-ui-template="[^"]+">[\s\S]*?<\/template>/g, '<template></template>');
  for (const pattern of [/<[a-z]/g, /data-i18n/g]) {
    const count = (s: string) => s.match(pattern)?.length || 0;
    assert.ok(count(active) * 2 < count(html));
  }
  assert.ok(active.includes('id="front-menu"'));
  for (const id of [
    'match-setup',
    'front-maps',
    'front-multiplayer',
    'help-dialog',
    'tech-dialog',
    'settings-dialog',
    'endgame-dialog',
    'saves-dialog',
    'gauntlet-objectives-pill',
    'monolith-siege-pill',
    'nomadic-caravan-pill',
    'wave-tracker-pill',
  ]) {
    assert.ok(html.includes('id="' + id + '"') && !active.includes('id="' + id + '"'), id);
  }
});
