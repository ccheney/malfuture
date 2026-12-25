import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { DialogsController } from '../src/ui/dialogs.js';
import { installModeLobbyDom } from './modeBatchHelpers.js';

function orbitalResults() {
  const dom = installModeLobbyDom();
  const events: string[] = [];
  const exportReplay = dom.reg('btn-endgame-export-replay', 'button');
  const dialogs = new DialogsController({
    onEndgameClose: (choice) => events.push(choice ? `close:${choice}` : 'close'),
    onExportReplay: () => events.push('export'),
    onNewSeedRematch: () => events.push('next'),
    onReplay: () => events.push('again'),
  });
  const orbitalFront = {
    nextMapName: 'Pentad Ringline',
    dispatch: 'Every command has a train on the Ringline.',
    onCommandDesk: () => events.push('desk'),
  };
  return {
    dom,
    events,
    dialogs,
    orbitalFront,
    exportReplay,
    dialog: dom.get('endgame-dialog'),
    stats: dom.get('endgame-stats'),
    next: dom.get('btn-endgame-new-seed'),
    again: dom.get('btn-endgame-play-again'),
  };
}

for (const victory of [true, false]) {
  test(`orbital ${victory ? 'victory' : 'defeat'} offers both districts and the Command Desk`, () => {
    const { dom, events, dialogs, orbitalFront, exportReplay, dialog, stats, next, again } = orbitalResults();
    try {
      const body = dom.reg('endgame-body');
      body.appendChild(stats);
      body.scrollTop = 200;
      const payload = { victory, orbitalFront, canExportReplay: true, reason: victory ? 'Sector held' : 'Sector lost' };
      dialogs.openEndgame(payload);
      assert.equal(body.scrollTop, 0);
      assert.equal(dom.get('endgame-subtitle').textContent, payload.reason);
      const row = stats.firstElementChild;
      assert.equal(row?.method, 'dialog');
      assert.equal(row?.querySelector('p')?.textContent, orbitalFront.dispatch);
      assert.equal(row?.querySelector('p')?.id, dialog.getAttribute('aria-describedby'));
      assert.equal(stats.querySelectorAll('.stat-tile').length, 6);
      assert.equal(next.textContent, 'Next district · Pentad Ringline');
      assert.equal(again.textContent, 'Fight again');
      for (const [button, primary] of [
        [next, victory],
        [again, !victory],
      ] as const) {
        assert.equal(button.hidden, false);
        assert.equal(button.autofocus, primary);
        assert.equal(button.classList.contains('primary'), primary);
        assert.equal(button.classList.contains('secondary'), !primary);
      }
      const desk = row?.querySelector('button');
      assert.equal(desk?.textContent, 'COMMAND DESK');
      assert.equal(desk?.type, 'submit');
      assert.equal(exportReplay.hidden, false);
      exportReplay.click();
      assert.equal(dialog.open, true);
      dialog.close(desk?.value);
      dialogs.openEndgame(payload);
      dialog.close('new-seed');
      dialogs.openEndgame(payload);
      dialog.close('replay');
      assert.deepEqual(events, [
        'export',
        'close:command-desk',
        'desk',
        'close:new-seed',
        'next',
        'close:replay',
        'again',
      ]);
    } finally {
      dom.restore();
    }
  });
}

test('closing an orbital match leaves no dispatch, desk action or priority change in later matches', () => {
  const { dom, events, dialogs, orbitalFront, dialog, stats, next, again } = orbitalResults();
  try {
    dialogs.openEndgame({ victory: true, orbitalFront });
    dialogs.closeAll();
    assert.deepEqual(events, ['close']);
    for (const options of [
      {},
      { orbitalFront, observerMode: true },
      { orbitalFront, isReplayPlayback: true },
      { orbitalFront, canRematch: false },
      { orbitalFront, gameMode: 'nomadic_mcv' },
    ]) {
      dialogs.openEndgame({ victory: false, ...options });
      assert.equal(stats.querySelector('.endgame-orbital-dispatch'), null);
      assert.equal(dialog.hasAttribute('aria-describedby'), false);
      assert.equal(next.textContent, 'NEW SEED REMATCH');
      assert.equal(again.textContent, 'PLAY AGAIN');
      assert.equal(next.autofocus, false);
      assert.equal(again.autofocus, true);
      dialog.close('command-desk');
      assert.ok(!events.includes('desk'));
    }
  } finally {
    dom.restore();
  }
});
