import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { ExpansionHud } from '../src/ui/expansionHud.js';
import { installGlobalFakeDom } from './testDom.js';

function fixture() {
  const dom = installGlobalFakeDom();
  const app = dom.reg('app');
  const siege = dom.reg('monolith-siege-pill', 'section');
  dom.body.appendChild(app);
  app.appendChild(siege);
  const sent: { cmd: string; payload: Record<string, unknown> }[] = [];
  const hud = new ExpansionHud({
    root: app as unknown as HTMLElement,
    callbacks: {
      onDispatchCommand(cmd, payload) {
        sent.push({ cmd, payload });
        return true;
      },
    },
  });
  hud._ensureAscendanceBanner(app as unknown as HTMLElement);
  const clock = { active: true, team: 1, timeLeft: 121, duration: 240 };
  const sim = {
    gameMode: 'skirmish',
    localTeam: 0,
    gameOver: false,
    teams: [
      { allianceTeam: 1, siegeRole: 'attacker' },
      { allianceTeam: 2, siegeRole: 'defender' },
    ],
    strategy: { wonderVictory: { ...clock, buildingId: 77 } },
    worldMechanics: { sacredVictory: { ...clock }, sacredSites: [{}, {}, {}] },
    relics: {
      relics: [
        { id: 7, socketTeam: 0, socketBuildingId: 11, carrierId: null },
        { id: 8, socketTeam: 0, socketBuildingId: 11, carrierId: null },
      ],
      sacrifices: [0, 0],
      ascendance: { ...clock },
    },
    monolithSiege: { active: false, defenderTeams: [1], clockRemainingSec: 1200 },
  };
  const show = (observer = false) => hud._updateAscendanceBanner(sim, 0, observer);
  const action = (kind: string) => app.querySelector('#core-delay-' + kind)!;
  const remaining = (kind: string) => app.querySelector('#core-delay-' + kind + '-remaining')!.textContent;
  return { dom, app, hud, sim, show, action, remaining, sent, siege };
}

test('only hostile Wonder and spire countdowns offer a Core sacrifice, sharing one match budget', () => {
  const { dom, app, hud, sim, show, action, remaining, sent } = fixture();
  try {
    show();
    assert.equal(hud.relicAscClock?.textContent, '02:01');
    assert.equal(app.querySelector('#core-delay-relic'), null);
    assert.equal(hud.sacredAscClock?.textContent, '02:01');
    const wonder = action('wonder'),
      spires = action('sacred');
    for (const button of [wonder, spires]) {
      assert.equal(button.parentElement!.hidden, false);
      assert.equal(button.disabled, false);
      assert.equal(button.firstElementChild!.textContent, 'Sacrifice 1 Core');
      assert.equal(button.lastElementChild!.textContent, '+60s');
    }
    assert.equal(remaining('sacred'), '3/3 left');
    // A stale card cannot spend the next Core or transfer the click to a different Wonder.
    sim.strategy.wonderVictory.buildingId = 79;
    wonder.click();
    assert.equal(sent.length, 0);
    show();
    wonder.click();
    sim.relics.relics.shift();
    sim.relics.sacrifices[0] = 1;
    sim.strategy.wonderVictory.timeLeft += 60;
    show();
    wonder.dispatchEvent({ type: 'click', detail: 2 });
    spires.click();
    assert.deepEqual(sent, [
      { cmd: 'sacrificeCore', payload: { kind: 'wonder', coreId: 7, targetTeam: 1, buildingId: 79 } },
    ]);
    assert.equal(hud.wonderAscClock?.textContent, '03:01');
    assert.equal(remaining('sacred'), '2/3 left');
    assert.equal(remaining('wonder'), '2/3 left');
    sim.relics.sacrifices[0] = 3;
    show();
    assert.equal(remaining('sacred'), '0/3 left');
    assert.ok(spires.disabled && wonder.disabled);
  } finally {
    dom.restore();
  }
});

test('a spire delay requires a banked Core, a live enemy timer and an active local player', () => {
  const { dom, sim, show, action, sent } = fixture();
  try {
    const saved = sim.relics.relics.splice(0);
    show();
    const button = action('sacred');
    assert.ok(button.disabled);
    assert.equal(button.firstElementChild!.textContent, 'Need 1 Core');
    sim.relics.relics.push(...saved);
    show(true);
    assert.ok(button.parentElement!.hidden);
    sim.teams[1].allianceTeam = 1;
    show();
    assert.ok(button.parentElement!.hidden);
    sim.teams[1].allianceTeam = 2;
    show();
    sim.worldMechanics.sacredVictory.active = false;
    button.click();
    assert.equal(sent.length, 0);
    show();
    assert.ok(button.parentElement!.hidden);
    sim.worldMechanics.sacredVictory.active = true;
    show();
    button.click();
    assert.deepEqual(sent, [
      { cmd: 'sacrificeCore', payload: { kind: 'sacred', coreId: 7, targetTeam: 1, buildingId: 0 } },
    ]);
    sim.gameOver = true;
    show();
    assert.ok(button.parentElement!.hidden);
  } finally {
    dom.restore();
  }
});

test('Orbital Relief action is attacker-only and does not also jump to the citadel', () => {
  const { dom, sim, show, action, sent, siege } = fixture();
  try {
    sim.gameMode = 'monolith_siege';
    sim.monolithSiege.active = true;
    sim.teams[0].siegeRole = 'defender';
    let jumps = 0;
    siege.addEventListener('click', () => jumps++);
    const button = action('siege_clock');
    show();
    assert.ok(button.parentElement!.hidden);
    sim.teams[0].siegeRole = 'attacker';
    show(true);
    assert.ok(button.parentElement!.hidden);
    show();
    assert.equal(button.parentElement!.hidden, false);
    button.click();
    button.click();
    assert.deepEqual(sent, [
      { cmd: 'sacrificeCore', payload: { kind: 'siege_clock', coreId: 7, targetTeam: 1, buildingId: 0 } },
    ]);
    assert.equal(jumps, 0);
    siege.click();
    assert.equal(jumps, 1);
  } finally {
    dom.restore();
  }
});
