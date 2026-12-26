import { readFileSync, writeFileSync } from "node:fs";
import assert from "node:assert/strict";
import { Simulation } from "../../src/game/simulation.ts";
import {
  ReplayManager,
  REPLAY_SIM_VERSION,
  computeSimCheckpointHash as checkpoint,
} from "../../src/game/replayManager.ts";
import { matchConfig, deployArmies } from "./scenarios.mjs";

const [, , operation, file, mode] = process.argv;
const config = matchConfig(6, "helios_commons", true);
const sim = new Simulation(config);
const manager = new ReplayManager();
if (mode === "stress") {
  deployArmies(sim, 6, 80);
  assert.equal(sim.units.length, 504);
}
if (operation === "record") {
  const teams = sim.teams.map(({ id, name, faction, allianceTeam, isHuman, difficulty }) => ({
    id,
    name,
    faction,
    allianceTeam,
    isHuman,
    difficulty,
  }));
  manager.startRecording({
    simVersion: REPLAY_SIM_VERSION,
    mapId: config.mapId,
    seed: config.seed,
    mapgenVersion: sim.map.mapgenVersion,
    matchConfig: config,
    teams,
    localTeam: 0,
  });
  manager.recordCheckpoint(0, checkpoint(sim));
  while (sim.tick < 600 && !sim.gameOver) {
    sim.step();
    manager.advanceTick(sim.tick);
    if (sim.tick % 25 === 0) manager.recordCheckpoint(sim.tick, checkpoint(sim));
  }
  writeFileSync(file, await manager.exportReplayBytes());
} else {
  const data = await manager.importReplayData(new Uint8Array(readFileSync(file)));
  const playback = manager.loadReplay(data, { sim });
  if (operation === "seek") playback.seekToTick(data.totalTicks);
  else playback.stepTicks(data.totalTicks);
  assert.equal(playback.diverged, false, "First missed checkpoint at " + playback.divergedAtTick);
}
assert.equal(sim.tick, 600);
// Include independent observations so a missing hash field cannot hide different casualties.
// Compare positions to 1e-8 world units, excluding sub-ULP differences at spawn.
const units = sim.units.map((u) => [
  u.id,
  u.hp,
  Math.round(u.x * 1e8),
  Math.round(u.z * 1e8),
  u.state,
  u.attackTargetId,
]);
process.stdout.write(JSON.stringify({ units, tick: sim.tick, hash: checkpoint(sim) }), () =>
  process.exit(0),
);
