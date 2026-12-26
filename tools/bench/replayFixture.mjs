// Keep browser and command-line runs on the same map, seed, orders and measurements.
import { Simulation } from "../../src/game/simulation.ts";
import {
  ReplayManager,
  REPLAY_SIM_VERSION,
  computeSimCheckpointHash as checkpoint,
} from "../../src/game/replayManager.ts";
import { matchConfig, deployArmies } from "./scenarios.mjs";

const END_TICK = 600;
const SAMPLE_EVERY = 25;
const ALTER_TICK = 300;

function observe(sim) {
  // Independently compare casualties and positions even if the hash omits a
  // field. Ignore sub-ULP differences at spawn, and retain exact IDs and HP.
  const units = sim.units.map((u) => [
    u.id,
    u.hp,
    Math.round(u.x * 1e8),
    Math.round(u.z * 1e8),
    u.state,
    u.attackTargetId ?? null,
  ]);
  return { tick: sim.tick, hash: checkpoint(sim), units };
}

export async function runBattle(mode, operation, bytes) {
  const config = matchConfig(6, "helios_commons", true);
  const sim = new Simulation(config);
  const manager = new ReplayManager();
  if (mode === "stress") {
    deployArmies(sim, 6, 80);
    if (sim.units.length !== 504) throw Error("Unexpected starting army");
  }
  const samples = [];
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
    while (true) {
      if (sim.tick % SAMPLE_EVERY === 0) {
        const sample = observe(sim);
        samples.push(sample);
        manager.recordCheckpoint(sample.tick, sample.hash);
      }
      if (sim.tick >= END_TICK || sim.gameOver) break;
      sim.step();
      manager.advanceTick(sim.tick);
    }
    bytes = await manager.exportReplayBytes();
  } else {
    const data = await manager.importReplayData(bytes);
    const notices = [];
    const mismatches = [];
    if (operation === "alter") {
      // Exercise the compatible-version notice independently of map/format
      // refusals. Only the imported copy changes; retain the recorded bytes.
      data.header.simVersion = "1.9.0";
      const sample = data.checkpoints.find((entry) => entry.tick === ALTER_TICK);
      sample.hash = sample.hash === "deadbeef" ? "feedface" : "deadbeef";
    }
    const playback = manager.loadReplay(data, {
      sim,
      onCheckpointMismatch: ({ tick }) => mismatches.push(tick),
      onVersionNotice: (old, current) => notices.push([old, current]),
      // This uncommanded deployment is fixed before playback. Sample the
      // starting state of each interval, including the tick-zero baseline.
      onTickCommands: (tick) => {
        if (tick % SAMPLE_EVERY === 0) samples.push(observe(sim));
      },
    });
    if (operation === "alter") {
      if (notices.length !== 1 || notices[0][0] !== "1.9.0" || notices[0][1] !== REPLAY_SIM_VERSION)
        throw Error("Missing compatible-version notice at load");
      playback.seekToTick(data.totalTicks);
      if (
        !playback.diverged ||
        playback.divergedAtTick !== ALTER_TICK ||
        mismatches.length !== 1 ||
        mismatches[0] !== ALTER_TICK
      )
        throw Error("Altered checkpoint did not report the first mismatch at tick " + ALTER_TICK);
      return { notice: notices[0], divergence: playback.divergedAtTick };
    }
    if (notices.length) throw Error("Unexpected version notice during same-version playback");
    if (operation === "seek") playback.seekToTick(data.totalTicks);
    else playback.stepTicks(data.totalTicks);
    if (playback.diverged) throw Error("First missed checkpoint at " + playback.divergedAtTick);
    samples.push(observe(sim));
  }
  if (sim.tick !== END_TICK || samples.length !== END_TICK / SAMPLE_EVERY + 1)
    throw Error("Incomplete replay, last tick " + sim.tick);
  return { samples, bytes };
}
