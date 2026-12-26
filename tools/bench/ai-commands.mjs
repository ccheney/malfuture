// bun tools/bench/ai-commands.mjs [--check]
// Prime VM compilation with an independent match. The measured run starts
// with a cold simulation, empty caches and 192 units.
import { Simulation } from "../../src/game/simulation.ts";
import { deployArmies, matchConfig } from "./scenarios.mjs";
import assert from "node:assert/strict";
function run() {
  const options = matchConfig(6, "helios_commons");
  for (const slot of options.slots) slot.difficulty = "hard";
  const sim = new Simulation(options);
  deployArmies(sim, 6, 28);
  assert.equal(sim.units.length, 192);
  let maxCommanderMs = 0,
    maxStepMs = 0,
    maxProbes = 0,
    probes = 0;
  const canPlace = sim.canPlaceBuilding.bind(sim);
  sim.canPlaceBuilding = (...args) => {
    probes++;
    return canPlace(...args);
  };
  for (const ai of sim.aiControllers) {
    const update = ai.update.bind(ai);
    ai.update = (dt) => {
      probes = 0;
      const start = performance.now();
      update(dt);
      maxCommanderMs = Math.max(maxCommanderMs, performance.now() - start);
      maxProbes = Math.max(maxProbes, probes);
    };
  }
  for (let i = 0; i < 80; i++) {
    const start = performance.now();
    sim.step();
    maxStepMs = Math.max(maxStepMs, performance.now() - start);
  }
  return { maxCommanderMs, maxStepMs, maxProbes };
}
run();
const result = run();
console.log(result);
if (process.argv.includes("--check")) {
  assert.ok(result.maxCommanderMs < 5);
  assert.ok(result.maxStepMs < 15);
  assert.ok(result.maxProbes <= 64);
}
process.exit(0);
