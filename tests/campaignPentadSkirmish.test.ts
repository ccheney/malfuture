import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { buildPentadSkirmish, nextOrbitalMap, ORBITAL_DISTRICTS } from '../src/game/campaign/finale/pentadSkirmish.js';
import { CAMPAIGN_COMMAND_ORDER, CAMPAIGN_DIFFICULTY_ORDER } from '../src/game/campaign/types.js';
import { getMapsForMode, MUTATOR_DEFAULTS, SIM_DT, STARTING_CREDITS } from '../src/game/config.js';
import { LEGENDS } from '../src/game/legendRoster.js';
import { PlaybackController, ReplayManager } from '../src/game/replayManager.js';
import { Simulation } from '../src/game/simulation.js';
import { aiOf, asReplaySim, computeCheckpointHash, must, relicsOf, worldMech } from './simBatchHelpers.js';

const expectedAi = { gentle: 'easy', standard: 'normal', hard: 'hard' };

function assertCoreAccess(sim: Simulation) {
  assert.equal(sim.relics.relics.length, 4);
  for (const team of sim.teams) {
    const scout = must(sim.units.find((u) => u.team === team.id && u.type === 'scout'));
    for (const core of sim.relics.relics) {
      const path = sim.pathfinder.findPathWorld(scout.x, scout.z, core.x, core.z, {
        teamId: team.id,
        allowPartial: false,
      });
      assert.ok(path.length > 0, `${team.faction} can reach Core ${core.id}`);
    }
  }
}

for (const command of CAMPAIGN_COMMAND_ORDER) {
  for (const difficulty of CAMPAIGN_DIFFICULTY_ORDER) {
    test(`Pentad · ${command} / ${difficulty} starts one human and four independent opponents`, () => {
      const opts = buildPentadSkirmish(command, difficulty);
      assert.equal(opts.slots.length, 5);
      assert.equal(opts.slots[0].name, undefined, 'preserve the player callsign');
      assert.equal(opts.startingCredits, STARTING_CREDITS);
      assert.deepEqual(opts.mutators, MUTATOR_DEFAULTS);
      const sim = new Simulation(opts);
      assert.equal(sim.campaignRuntime, null);
      assert.equal(sim.gameMode, 'skirmish');
      assert.equal(sim.map.id, 'pentad_concourse');
      assert.equal(sim.map.spawns.length, 5);
      assert.equal(sim.localTeam, 0);
      assert.equal(sim.teams[0].faction, command);
      assert.deepEqual(new Set(sim.teams.map((t) => t.faction)), new Set(CAMPAIGN_COMMAND_ORDER));
      assert.deepEqual(
        sim.aiControllers.map((ai) => ai.team),
        [1, 2, 3, 4]
      );
      for (const team of sim.teams) {
        assert.equal(team.isHuman, team.id === 0);
        assert.equal(team.credits, STARTING_CREDITS);
        if (team.isAI) {
          assert.equal(team.name, LEGENDS[opts.slots[team.id].faction].name);
          const ai = aiOf(sim, team.id - 1);
          assert.equal(ai.difficulty, expectedAi[difficulty]);
          assert.equal(ai.incomeMult, 1);
          assert.equal(ai.buildRateMult, 1);
        }
        for (const other of sim.teams) assert.equal(sim.isEnemyTeam(team.id, other.id), team.id !== other.id);
        const base = sim.buildings.filter((b) => b.team === team.id);
        assert.ok(base.some((b) => b.type === 'yard'));
        assert.ok(base.some((b) => b.type === 'refinery'));
        assert.ok(sim.units.some((u) => u.team === team.id && u.type === 'harvester'));
      }
      assertCoreAccess(sim);
    });
  }
}

test('the orbital circuit visits each five-seat Skirmish district once, then returns to Pentad', () => {
  const maps = getMapsForMode('skirmish').filter((map) => map.players === 5);
  assert.deepEqual(new Set(ORBITAL_DISTRICTS), new Set(maps.map((map) => map.id)));
  assert.equal(buildPentadSkirmish('rustborn', 'standard', 'rustbasin').mapId, 'pentad_concourse');
  assert.equal(nextOrbitalMap('unknown'), 'pentad_concourse');
  const visited = new Set<string>();
  let mapId = 'pentad_concourse';
  for (let i = 0; i < maps.length; i++) {
    const sim = new Simulation(buildPentadSkirmish('rustborn', 'standard', mapId));
    assert.equal(sim.map.id, mapId);
    assert.equal(sim.teams[0].faction, 'rustborn');
    assert.equal(sim.aiControllers.length, 4);
    assertCoreAccess(sim);
    sim.step(SIM_DT);
    for (const ai of sim.aiControllers) {
      assert.equal(sim.gameOver, false);
      assert.ok(sim.surrenderTeam(ai.team));
    }
    assert.equal(sim.gameOver, true);
    assert.equal(sim.winningTeam, 0);
    visited.add(mapId);
    mapId = nextOrbitalMap(mapId);
  }
  assert.equal(mapId, 'pentad_concourse');
  assert.equal(visited.size, 5);
});

test('Pentad plays, saves and replays player orders alongside four active AI economies and an earned Legend', () => {
  const opts = { ...buildPentadSkirmish('chitin', 'standard'), legendSeats: { 0: { chitin: 'second' } } as const };
  const live = new Simulation(opts);
  const recorder = new ReplayManager();
  recorder.startRecording({ ...opts, matchConfig: opts, teams: opts.slots });
  const scout = must(live.units.find((u) => u.team === 0 && u.type === 'scout'));
  const initialX = scout.x;
  const move = { unitIds: [scout.id], x: 192, z: 192 };
  assert.ok(live.executeNetCommand(0, 'move', move));
  recorder.recordCommand(0, 0, 'move', move);
  for (let tick = 0; tick < 240; tick++) live.step(SIM_DT);
  assert.notEqual(scout.x, initialX);
  assert.equal(live.gameOver, false);
  for (const ai of live.aiControllers) assert.ok(live.buildings.some((b) => b.team === ai.team && b.type === 'power'));

  const restored = new Simulation(opts);
  assert.ok(restored.restoreState(JSON.parse(JSON.stringify(live.serializeState()))));
  const replay = recorder.stopRecording(live.tick);
  const observer = new Simulation({ ...replay.header.matchConfig, localTeam: -1 });
  const playback = new PlaybackController(replay, { sim: asReplaySim(observer) });
  playback.seekToTick(live.tick);
  for (const sim of [restored, observer]) {
    assert.equal(sim.legends.get(0)?.faction, 'chitin');
    assert.equal(sim.aiControllers.length, 4);
    assert.equal(computeCheckpointHash(sim), computeCheckpointHash(live));
  }
});

test('Pentad keeps normal victory conditions and needs every active Core for Relic Ascendance', () => {
  const sim = new Simulation(buildPentadSkirmish('aurelia', 'hard'));
  assert.equal(worldMech(sim).sacredSites.length, 3);
  assert.equal(sim.strategy.wonderVictory?.duration, 240);
  const vault = relicsOf(sim);
  assert.equal(vault.relics.length, 4);
  const scout = must(sim.units.find((u) => u.team === 0 && u.type === 'scout'));
  const yard = must(sim.buildings.find((b) => b.team === 0 && b.type === 'yard'));
  for (const core of vault.relics) {
    assert.equal(vault.ascendance.active, false);
    Object.assign(scout, { x: core.x, z: core.z });
    assert.ok(vault.tryPickup(scout, core.id));
    Object.assign(scout, { x: yard.x, z: yard.z });
    assert.ok(vault.trySocket(scout, yard));
    vault.update(1);
  }
  assert.equal(vault.ascendance.active, true);
  vault.update(298);
  assert.equal(sim.gameOver, false);
  vault.update(1);
  assert.equal(sim.victoryReason, 'relic_ascendance');
  assert.equal(sim.winningTeam, 0);
});
