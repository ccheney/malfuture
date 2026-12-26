import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'vite-plus/test';
import { SIM_DT } from '../src/game/config.js';
import { getEntityInspectorData } from '../src/game/entityStats.js';
import { generateMap } from '../src/game/mapGen.js';
import {
  ObserverGate,
  PovViewCache,
  createObserverSimView,
  shouldEnterDefeatedObserver,
  type DefeatedObserverSimLike,
} from '../src/game/observerGate.js';
import { Simulation } from '../src/game/simulation.js';
import type { SimulationLike } from '../src/game/types.js';
import { minimapViewOptions, resolveMinimapFogView } from '../src/ui/minimap.js';

function make4pSlots(alliances: readonly [number, number, number, number] = [1, 2, 3, 4]) {
  return [
    { isHuman: true, name: 'Host', faction: 'ironbloom', allianceTeam: alliances[0], colorIndex: 0 },
    { isHuman: true, name: 'Guest1', faction: 'glassbone', allianceTeam: alliances[1], colorIndex: 1 },
    { isHuman: true, name: 'Guest2', faction: 'chitin', allianceTeam: alliances[2], colorIndex: 2 },
    { isHuman: true, name: 'Guest3', faction: 'aurelia', allianceTeam: alliances[3], colorIndex: 3 },
  ];
}

test('shouldEnterDefeatedObserver unlocks observer mode only when local side is eliminated mid-match', () => {
  const ffaTeams = [
    { id: 0, defeated: false, allianceTeam: 1 },
    { id: 1, defeated: false, allianceTeam: 2 },
    { id: 2, defeated: true, allianceTeam: 3 },
    { id: 3, defeated: false, allianceTeam: 4 },
  ];

  // Living player never enters defeated observer mode.
  assert.equal(shouldEnterDefeatedObserver({ localTeam: 0, gameOver: false, teams: ffaTeams }), false);
  // Defeated FFA player while match continues unlocks observer mode.
  assert.equal(shouldEnterDefeatedObserver({ localTeam: 2, gameOver: false, teams: ffaTeams }), true);
  // Match already ended (solo defeat or final elimination): endgame takes over instead.
  assert.equal(shouldEnterDefeatedObserver({ localTeam: 2, gameOver: true, teams: ffaTeams }), false);
  // Spectator host (localTeam < 0) is already an observer.
  assert.equal(shouldEnterDefeatedObserver({ localTeam: -1, gameOver: false, teams: ffaTeams }), false);

  // 2v2 / 2v2v2 team game: a defeated player whose ally still lives keeps shared allied vision (no FoW leak).
  const teamGame: DefeatedObserverSimLike = {
    localTeam: 0,
    gameOver: false,
    teams: [
      { id: 0, defeated: true, allianceTeam: 1 },
      { id: 1, defeated: false, allianceTeam: 1 },
      { id: 2, defeated: false, allianceTeam: 2 },
      { id: 3, defeated: false, allianceTeam: 3 },
    ],
  };
  assert.equal(shouldEnterDefeatedObserver(teamGame), false, 'living ally keeps defeated teammate out of enemy fog');

  // Once the partner is also eliminated while other alliances remain, both unlock observer mode.
  teamGame.teams![1]!.defeated = true;
  assert.equal(shouldEnterDefeatedObserver(teamGame), true);
  assert.equal(shouldEnterDefeatedObserver({ ...teamGame, localTeam: 1 }), true);

  // Dynamic diplomacy alliance with a surviving player also prevents premature enemy fog unlock.
  let dynamicAlly = true;
  const diploGame: DefeatedObserverSimLike = {
    localTeam: 0,
    gameOver: false,
    teams: [
      { id: 0, defeated: true, allianceTeam: 1 },
      { id: 1, defeated: false, allianceTeam: 2 },
      { id: 2, defeated: false, allianceTeam: 3 },
    ],
    isAllyTeam: (a, b) => a === b || (dynamicAlly && ((a === 0 && b === 1) || (a === 1 && b === 0))),
  };
  assert.equal(shouldEnterDefeatedObserver(diploGame), false);
  dynamicAlly = false;
  assert.equal(shouldEnterDefeatedObserver(diploGame), true);
});

test('ObserverGate blocks commands and surrender for defeated observers and defeated teammates', () => {
  const state = {
    playbackActive: false,
    spectatorHost: false,
    localTeam: 2,
    defeatedObserver: false,
    localTeamDefeated: false,
  };
  const gate = new ObserverGate(() => state);

  assert.equal(gate.isObserving(), false);
  assert.equal(gate.canCommand(), true);
  assert.equal(gate.canSurrender(false), true);

  // Defeated while an ally still fights: cannot surrender again, still not observing full map.
  state.localTeamDefeated = true;
  assert.equal(gate.isObserving(), false);
  assert.equal(gate.canSurrender(false), false);

  // Eliminated with no living allies: read-only observer mode active.
  state.defeatedObserver = true;
  assert.equal(gate.isObserving(), true);
  assert.equal(gate.canCommand(), false);
  assert.equal(gate.canSurrender(false), false);
});

test('createObserverSimView and PovViewCache(-1) present all-map observer semantics without mutating sim', () => {
  const map = generateMap('quadrant_megaplex', 41);
  const sim = new Simulation(map, {
    mapId: 'quadrant_megaplex',
    seed: 41,
    localTeam: 2,
    enableAI: false,
    dayNightEnabled: false,
    weatherEnabled: false,
    slots: make4pSlots(),
  });

  const direct = createObserverSimView(sim);
  assert.equal(direct.team, -1);
  assert.equal(direct.view.localTeam, -1);
  assert.equal(direct.view.playerTeam, -1);
  assert.equal(sim.localTeam, 2, 'observer view never mutates sim.localTeam');
  assert.equal(sim.playerTeam, 2, 'observer view never mutates sim.playerTeam');

  // Writes to localTeam/playerTeam are ignored; render dirty flags still reach the sim.
  direct.view.localTeam = 0;
  direct.view.playerTeam = 0;
  direct.view.propsDirty = true;
  assert.equal(sim.localTeam, 2);
  assert.equal(sim.playerTeam, 2);
  assert.equal(sim.propsDirty, true);

  // Observer view sees no team as hostile and resolves minimap with fog unlocked.
  assert.equal(direct.view.isEnemyTeam(direct.view.localTeam, 0), false);
  assert.equal(direct.view.isEnemyTeam(direct.view.localTeam, 1), false);
  assert.deepEqual(resolveMinimapFogView(direct.view, minimapViewOptions(true, -1, true)), {
    ignoreFog: true,
    playerTeam: -1,
  });

  // PovViewCache caches one view per (sim, team) for both -1 and specific team POVs.
  const cache = new PovViewCache<Simulation>();
  const obsViewA = cache.get(sim, -1);
  const obsViewB = cache.get(sim, -1);
  const povTeam1 = cache.get(sim, 1);
  assert.equal(obsViewA, obsViewB);
  assert.equal(obsViewA.view.localTeam, -1);
  assert.equal(povTeam1.view.localTeam, 1);
  assert.equal(sim.localTeam, 2);

  // Entity inspector reads observer view cleanly without mutating sim.
  const enemyUnit = sim.units.find((u) => u.team === 0);
  assert.ok(enemyUnit);
  const insp = getEntityInspectorData(obsViewA.view as unknown as SimulationLike, enemyUnit as never);
  assert.ok(insp.maxHp > 0);
  assert.equal(sim.localTeam, 2);
});

test('4-player multiplayer elimination unlocks guest and host observer mode and refreshes per-team POV fogs', () => {
  const mapHost = generateMap('quadrant_megaplex', 73);
  const hostSim = new Simulation(mapHost, {
    mapId: 'quadrant_megaplex',
    seed: 73,
    localTeam: 0,
    enableAI: false,
    dayNightEnabled: false,
    weatherEnabled: false,
    slots: make4pSlots(),
  });
  const mapGuest = generateMap('quadrant_megaplex', 73);
  const guestSim = new Simulation(mapGuest, {
    mapId: 'quadrant_megaplex',
    seed: 73,
    localTeam: 2,
    isNetClient: true,
    enableAI: false,
    dayNightEnabled: false,
    weatherEnabled: false,
    slots: make4pSlots(),
  });

  // Spawn a Team 1 scout at map center (outside Team 1's opening spawn circle) so POV fog refresh is observable.
  const p1Scout = hostSim.spawnUnit(1, 'scout', 256, 256);
  assert.ok(p1Scout);
  assert.equal(guestSim.teamFogs[1].isWorldVisible?.(256, 256), false, 'center starts unseen in team 1 fog on guest');

  // Destroy every building and unit owned by Guest2 (team 2) on the host.
  for (const b of hostSim.buildings) {
    if (b.team === 2) b.hp = 0;
  }
  for (const u of hostSim.units) {
    if (u.team === 2) u.hp = 0;
  }
  hostSim.step(SIM_DT);
  hostSim.step(SIM_DT);

  assert.equal(hostSim.teams[2].defeated, true, 'team 2 is defeated once all assets are destroyed');
  assert.equal(hostSim.gameOver, false, '4P match continues while 3 other human players remain');
  assert.equal(shouldEnterDefeatedObserver(hostSim), false, 'living host stays in normal player view');

  // Force low power & full credits on team 2 snapshot to ensure defeated guest emits no economy announcements.
  hostSim.teams[2].lowPower = true;
  hostSim.teams[2].credits = hostSim.teams[2].storageCap + 500;
  guestSim.drainAudioEvents();

  const snap = hostSim.packNetSnapshot(0);
  assert.equal(guestSim.applyNetSnapshot(snap, Date.now()), true);

  assert.equal(guestSim.teams[2].defeated, true);
  assert.equal(guestSim.gameOver, false);
  assert.equal(shouldEnterDefeatedObserver(guestSim), true, 'defeated guest enters observer mode with FoW unlocked');
  assert.equal(guestSim.localTeam, 2, 'guest keeps its slot id intact for final endgame summary');

  // Guest _updateFog refreshed surviving teams' fog grids so POV switching works live.
  assert.equal(
    guestSim.teamFogs[1].isWorldVisible?.(p1Scout.x, p1Scout.z),
    true,
    'defeated guest keeps surviving teams POV fog live'
  );
  // Defeated guest suppresses own low_power / silos_full announcements.
  const guestAud = guestSim.drainAudioEvents();
  assert.equal(
    guestAud.some((ev) => ev.kind === 'announce' && (ev.cue === 'low_power' || ev.cue === 'silos_full')),
    false
  );

  // Host player (team 0) surrenders while teams 1 and 3 continue playing.
  assert.equal(hostSim.surrenderTeam(0), true);
  assert.equal(hostSim.teams[0].defeated, true);
  assert.equal(hostSim.gameOver, false);
  assert.equal(shouldEnterDefeatedObserver(hostSim), true, 'defeated host also enters observer mode');
  hostSim.step(SIM_DT);
  hostSim.step(SIM_DT);
  assert.equal(
    hostSim.teamFogs[1].isWorldVisible?.(p1Scout.x, p1Scout.z),
    true,
    'defeated host refreshes surviving teams POV fog live'
  );
  assert.equal(hostSim.localTeam, 0, 'host simulation keeps localTeam untouched for determinism and endgame');
});

test('main.ts wires defeated multiplayer observer mode and live observer MENU handling', () => {
  const mainSrc = readFileSync(resolve('src/app/mount.ts'), 'utf8');
  assert.match(mainSrc, /defeatedObserver:\s*live\.defeatedObserverActive/);
  assert.match(mainSrc, /if \(!shouldEnterDefeatedObserver\(live\.sim\)\) return;/);
  assert.match(mainSrc, /if \(live\.renderer\) live\.renderer\.ignoreFog = true;/);
  assert.match(mainSrc, /observerHud\?\.enter\('live', 'observer'\);/);
  assert.match(mainSrc, /if \(live\.observerHud\.mode === 'live' && !replayManager\.playback\)/);
  assert.match(mainSrc, /syncDefeatedObserverMode\(\);/);
});

test('Solo elimination has a local defeat before a global result regardless of rival slot order', async () => {
  const { offerSoloDefeat } = await import('../src/ui/soloDefeat.js');
  const { buildReplaySummary } = await import('../src/game/replaySession.js');
  for (const surrendered of [true, false]) {
    const slots = make4pSlots().map((s, i) => ({ ...s, isHuman: i === 0 }));
    if (!surrendered) [slots[1], slots[3]] = [slots[3], slots[1]];
    const sim = new Simulation({ mapId: 'helios_commons', seed: 1337, slots });
    if (surrendered) assert.ok(sim.executeNetCommand(0, 'surrender', {}));
    else {
      for (const u of sim.units) if (u.team === 0) u.hp = 0;
      for (const b of sim.buildings) if (b.team === 0) b.hp = 0;
    }
    sim.step();
    assert.equal(sim.gameOver, false);
    assert.equal(offerSoloDefeat(sim, false), true);
    assert.equal(offerSoloDefeat(sim, true), false);
    assert.equal(sim.surrenderTeam(0), false);
    const summary = buildReplaySummary(sim);
    assert.equal(summary.winner, null);
    assert.deepEqual(summary.winningTeams, []);
    assert.equal(summary.teams[0].defeated, true);
    const start = sim.tick;
    for (let i = 0; i < 50; i++) sim.step();
    assert.equal(sim.tick, start + 50);
    assert.ok(sim.surrenderTeam(1));
    assert.equal(sim.gameOver, false);
    assert.ok(sim.surrenderTeam(2));
    assert.equal(sim.gameOver, true);
    assert.equal(offerSoloDefeat(sim, false), false);
    assert.deepEqual(buildReplaySummary(sim).winningTeams, [3]);
  }
});
