import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { SIM_DT } from '../src/game/config.js';
import type { RelicSystem } from '../src/game/relicSystem.js';
import { Simulation } from '../src/game/simulation.js';
import { InputController } from '../src/game/input.js';
import { ExpansionHud, resolveAscendanceUrgency } from '../src/ui/expansionHud.js';
import { HUDController } from '../src/ui/hud.js';
import { createFakeElement, installGlobalFakeDom, type FakeElement } from './testDom.js';

test('Ascendance victory banner mounts in #app and escalates urgency across Wonder, Singularity, and Sacred timers', () => {
  assert.equal(resolveAscendanceUrgency(200), 'steady');
  assert.equal(resolveAscendanceUrgency(95), 'elevated');
  assert.equal(resolveAscendanceUrgency(45), 'urgent');
  assert.equal(resolveAscendanceUrgency(25), 'critical');

  const dom = installGlobalFakeDom();
  const appEl = dom.reg('div', 'app');
  const intelCol = dom.reg('div', 'hud-intel-column');
  appEl.appendChild(intelCol);
  dom.body.appendChild(appEl);

  try {
    const hud = new ExpansionHud({ root: appEl as unknown as HTMLElement });
    hud.mount({ topHud: intelCol as unknown as HTMLElement, app: appEl as unknown as HTMLElement });

    assert.equal(hud.ascendanceEl?.parentElement, appEl as unknown as HTMLElement, 'mounts directly in #app');
    assert.notEqual(hud.ascendanceEl?.parentElement, hud.dockEl, 'not cramped inside top-left intel dock');

    const simMock = {
      localTeam: 0,
      teams: [
        { id: 0, name: 'Commander', faction: 'ironbloom', allianceTeam: 0 },
        { id: 1, name: 'Aurelia AI', faction: 'aurelia', allianceTeam: 1 },
      ],
      relics: {
        ascendance: { active: true, team: 0, allianceTeam: 0, timeLeft: 48, duration: 300 },
      },
      world: {
        getSacredHudState: () => ({
          active: true,
          team: 0,
          allianceTeam: 0,
          timeLeft: 95,
          duration: 360,
          heldCount: 3,
          totalSites: 3,
        }),
      },
      strategy: {
        wonderVictory: { active: true, team: 1, alliance: 1, timeLeft: 8, duration: 240 },
      },
    };

    hud._updateAscendanceBanner(simMock, 0, false);

    assert.equal(hud.ascendanceEl?.hidden, false);
    assert.equal(hud.ascendanceEl?.dataset.urgency, 'critical');
    assert.equal(hud.ascendanceEl?.dataset.tone, 'enemy');
    assert.equal(hud.ascendanceEl?.dataset.finalTen, 'true');

    assert.equal(hud.relicAscRow?.hidden, false);
    assert.equal(hud.relicAscRow?.dataset.urgency, 'urgent');
    assert.equal(hud.relicAscKicker?.textContent, 'IMMINENT VICTORY');
    assert.equal(hud.relicAscClock?.textContent, '00:48');

    assert.equal(hud.sacredAscRow?.hidden, false);
    assert.equal(hud.sacredAscRow?.dataset.urgency, 'elevated');
    assert.equal(hud.sacredAscKicker?.textContent, 'ALLIED VICTORY');
    assert.match(hud.sacredAscHolder?.textContent || '', /^3\/3 · /);

    assert.equal(hud.wonderAscRow?.hidden, false);
    assert.equal(hud.wonderAscRow?.dataset.urgency, 'critical');
    assert.equal(hud.wonderAscRow?.dataset.finalTen, 'true');
    assert.equal(hud.wonderAscKicker?.textContent, 'IMMINENT DEFEAT');
    assert.equal(hud.wonderAscClock?.textContent, '00:08');
  } finally {
    dom.restore();
  }
});

test('Ironbloom siege battery: group unanchor unifies mixed states, separates stacked units during anchor, and ignores move orders while anchored', () => {
  const sim = new Simulation({
    mapId: 'rustbasin',
    seed: 5150,
    enableAI: false,
    playerFaction: 'ironbloom',
    aiFaction: 'glassbone',
  });
  const yard = sim.buildings.find((b) => b.team === 0 && b.type === 'yard');
  assert.ok(yard);

  // Spawn 4 siege tanks right on top of each other at a clear walkable spot south of the Yard
  const baseX = yard.x;
  const baseZ = yard.z + 10;
  const s1 = sim.spawnUnit(0, 'siege', baseX, baseZ, 0)!;
  const s2 = sim.spawnUnit(0, 'siege', baseX + 0.05, baseZ - 0.04, 0)!;
  const s3 = sim.spawnUnit(0, 'siege', baseX - 0.04, baseZ + 0.05, 0)!;
  const s4 = sim.spawnUnit(0, 'siege', baseX + 0.02, baseZ + 0.02, 0)!;
  const tank = sim.spawnUnit(0, 'tank', baseX + 4, baseZ, 0)!;
  const siegeGroup = [s1, s2, s3, s4];
  const siegeIds = siegeGroup.map((u) => u.id);

  // Trigger group anchor
  assert.equal(sim.executeNetCommand(0, 'toggleAnchor', { unitIds: siegeIds }), true);
  for (const s of siegeGroup) {
    assert.equal((s as { anchorTarget?: boolean }).anchorTarget, true);
  }

  // Step through the 1.5s anchor deployment: stacked siege tanks must spread apart before locking
  for (let i = 0; i < 34; i++) {
    sim.step(SIM_DT);
  }
  for (const s of siegeGroup) {
    assert.equal(s.anchored, true, `siege ${s.id} finished anchoring`);
  }
  for (let i = 0; i < siegeGroup.length; i++) {
    for (let j = i + 1; j < siegeGroup.length; j++) {
      const pairDist = Math.hypot(siegeGroup[i].x - siegeGroup[j].x, siegeGroup[i].z - siegeGroup[j].z);
      assert.ok(
        pairDist > 0.9,
        `siege ${siegeGroup[i].id} and ${siegeGroup[j].id} spread apart (${pairDist.toFixed(2)})`
      );
    }
  }

  // Mixed move order: mobile escort tank moves, anchored siege battery stays stationary and not stuck in MOVING
  sim.issueMove([...siegeIds, tank.id], baseX + 18, baseZ + 6);
  for (const s of siegeGroup) {
    assert.notEqual(s.state, 'MOVING');
    assert.equal(s.path.length, 0);
  }
  assert.equal(tank.state, 'MOVING');

  // Mixed anchor state in group (3 anchored, 1 unanchored): single toggleAnchor call must unanchor ALL 4 (never ping-pong)
  s1.anchored = false;
  (s1 as { anchorTarget?: boolean }).anchorTarget = false;
  s1.anchorProgress = 0;
  assert.equal(sim.executeNetCommand(0, 'toggleAnchor', { unitIds: siegeIds }), true);
  for (const s of siegeGroup) {
    assert.equal(s.anchored, false);
    assert.equal((s as { anchorTarget?: boolean }).anchorTarget, false);
  }
});

test('HUD anchor button updates live selection targets without stale closures and the Siege Anchor hotkey unanchors mixed selections', () => {
  const sim = new Simulation({
    mapId: 'rustbasin',
    seed: 6160,
    enableAI: false,
    playerFaction: 'ironbloom',
    aiFaction: 'aurelia',
  });
  const yard = sim.buildings.find((b) => b.team === 0 && b.type === 'yard')!;
  const s1 = sim.spawnUnit(0, 'siege', yard.x, yard.z + 10, 0)!;
  const s2 = sim.spawnUnit(0, 'siege', yard.x + 3, yard.z + 10, 0)!;
  const scout = sim.spawnUnit(0, 'scout', yard.x + 6, yard.z + 10, 0)!;
  s1.anchored = true;
  (s1 as { anchorTarget?: boolean }).anchorTarget = true;
  s1.anchorProgress = 1;
  s2.anchored = true;
  (s2 as { anchorTarget?: boolean }).anchorTarget = true;
  s2.anchorProgress = 1;

  const dispatched: Array<{ cmd: string; payload: Record<string, unknown> }> = [];
  const hud = Object.create(HUDController.prototype) as HUDController;
  hud.readOnlyMode = false;
  hud.cb = {
    onDispatchCommand: (cmd, payload) => {
      dispatched.push({ cmd, payload });
      return sim.executeNetCommand(0, cmd, payload);
    },
  };
  hud._expActionHandlers = new Map();
  hud._lastExpKey = '';
  hud._expActionsEl = createFakeElement('span') as unknown as HTMLElement;
  hud._expBadgesEl = createFakeElement('span') as unknown as HTMLElement;

  // First render with only [s1] selected, then expand selection to [s1, s2, scout] (button label stays UNANCHOR)
  const actionsSingle = hud._buildFactionInspectorActions(sim as never, {}, 0, 'ironbloom', [s1], []);
  assert.equal(actionsSingle[0]?.label, 'UNANCHOR');
  hud._expActionHandlers.set(actionsSingle[0].id, actionsSingle[0].onClick);
  const btn = createFakeElement('button');
  btn.dataset.actionId = actionsSingle[0].id;
  btn.addEventListener('click', () => hud._expActionHandlers.get(actionsSingle[0].id)?.());
  (hud._expActionsEl as unknown as FakeElement).appendChild(btn);

  // Now group-select [s1, s2, scout]: refreshed handler must unanchor BOTH s1 and s2 on click
  const actionsGroup = hud._buildFactionInspectorActions(sim as never, {}, 0, 'ironbloom', [s1, s2, scout], []);
  assert.equal(actionsGroup[0]?.label, 'UNANCHOR');
  hud._expActionHandlers.set(actionsGroup[0].id, actionsGroup[0].onClick);
  btn.click();

  assert.equal(dispatched.length, 1);
  assert.deepEqual(dispatched[0].payload.unitIds, [s1.id, s2.id]);
  assert.equal(s1.anchored, false);
  assert.equal(s2.anchored, false);

  // Re-anchor via the Siege Anchor hotkey hotkey while mixed group [s1, s2, scout] is selected
  const input = Object.create(InputController.prototype) as InputController;
  input.readOnly = false;
  input.uiState = { selectedIds: [s1.id, s2.id, scout.id], mode: 'normal' } as never;
  input.dispatchCommand = (cmd, payload = {}) => sim.executeNetCommand(0, cmd, payload);
  input.audio = null;
  const handled = (
    input as unknown as { _tryToggleIronbloomAnchor: (s: unknown) => boolean }
  )._tryToggleIronbloomAnchor(sim);
  assert.equal(handled, true);
  assert.equal((s1 as { anchorTarget?: boolean }).anchorTarget, true);
  assert.equal((s2 as { anchorTarget?: boolean }).anchorTarget, true);
});

test('Singularity Cores: >5 cores socket cleanly into Relic Ascendance, building clicks stay outside footprint, and 3 core-carrying tanks move smoothly together', () => {
  const sim = new Simulation({
    mapId: 'rustbasin',
    seed: 7170,
    enableAI: false,
    playerFaction: 'ironbloom',
    aiFaction: 'glassbone',
  });
  const yard = sim.buildings.find((b) => b.team === 0 && b.type === 'yard')!;

  const relicSys = sim.relics as unknown as RelicSystem;
  // Spawn additional cores up to 8 total (matching multi-vault / orbital hulk matches)
  while (relicSys.relics.length < 8) {
    relicSys.spawnRelicAt(yard.x + 14 + relicSys.relics.length * 2, yard.z + 12, {
      expose: true,
      source: 'vault',
    });
  }
  assert.equal(relicSys.relics.length, 8);

  // Pre-socket 5 cores in player's Yard
  for (let i = 0; i < 5; i++) {
    const r = sim.relics.relics[i];
    r.socketBuildingId = yard.id;
    r.socketTeam = 0;
    r.carrierId = null;
    r.exposed = true;
  }

  // Spawn 3 tanks far out, attach the remaining 3 Singularity Cores, and move them together across the map to the Yard
  const startX = yard.x + 26;
  const startZ = yard.z + 20;
  const carriers = [
    sim.spawnUnit(0, 'tank', startX, startZ, 0)!,
    sim.spawnUnit(0, 'tank', startX + 1.1, startZ + 0.4, 0)!,
    sim.spawnUnit(0, 'tank', startX - 0.9, startZ + 0.8, 0)!,
  ];
  for (let i = 0; i < 3; i++) {
    const core = sim.relics.relics[5 + i];
    core.x = carriers[i].x;
    core.z = carriers[i].z;
    core.cooldown = 0;
    const picked = sim.relics.tryPickup(carriers[i], core.id);
    assert.ok(picked, `tank ${i} picked up core ${core.id}`);
  }

  // Order all 3 slow core-carrying tanks right onto the Yard center (simulating right-click on main building)
  sim.issueMove(
    carriers.map((u) => u.id),
    yard.x,
    yard.z
  );

  // None of the computed moveGoals or waypoints may sit inside the unwalkable Yard footprint
  for (const c of carriers) {
    assert.ok(c.moveGoal);
    assert.equal(
      sim.pathfinder.isWorldWalkable(c.moveGoal.x, c.moveGoal.z, { teamAlliance: 0, teamId: 0 }),
      true,
      'moveGoal stays outside building footprint'
    );
  }

  for (let step = 0; step < 320; step++) {
    sim.step(SIM_DT);
  }

  // All 8 cores must now be socketed (not capped at 5!), Relic Ascendance active, and every tank on walkable ground
  const socketedCount = sim.relics.relics.filter((r) => r.socketTeam === 0 && r.socketBuildingId !== null).length;
  assert.equal(socketedCount, 8, 'all 8 Singularity Cores socketed past old 5-core cap');
  assert.equal(sim.relics.ascendance?.active, true, 'Relic Ascendance triggered with 8/8 cores socketed');
  for (const c of carriers) {
    assert.equal(c.hasRelicId, null, 'carrier released core on socketing');
    assert.equal(
      sim.pathfinder.isWorldWalkable(c.x, c.z, { teamAlliance: 0, teamId: 0 }),
      true,
      'tank never stuck inside main building footprint'
    );
  }

  // Also verify a unit forcefully placed inside a building footprint escapes to walkable ground on move
  const trapped = sim.spawnUnit(0, 'tank', yard.x, yard.z, 0)!;
  trapped.x = yard.x;
  trapped.z = yard.z;
  assert.equal(sim.pathfinder.isWorldWalkable(trapped.x, trapped.z, { teamAlliance: 0, teamId: 0 }), false);
  sim.issueMove([trapped.id], yard.x + 14, yard.z + 14);
  for (let step = 0; step < 80; step++) {
    sim.step(SIM_DT);
  }
  assert.equal(
    sim.pathfinder.isWorldWalkable(trapped.x, trapped.z, { teamAlliance: 0, teamId: 0 }),
    true,
    'unit trapped inside building footprint escapes cleanly to walkable ground'
  );
  assert.ok(Math.hypot(trapped.x - yard.x, trapped.z - yard.z) > 6, 'escaped well clear of the 4x4 Yard interior');
});
