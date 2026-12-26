// bun tools/bench/path-requests.mjs --check
import assert from "node:assert/strict";
import { Simulation } from "../../src/game/simulation.ts";
import {
  MAX_PATH_NODES,
  MAX_PATH_REQUESTS,
  MAX_REVERSE_FIELDS,
  beginNavigationTick,
} from "../../src/game/sim/pathRequests.ts";
function run() {
  const sim = new Simulation({ mapId: "rustbasin", seed: 1337, enableAI: false });
  const [home, target] = [0, 1].map((team) =>
    sim.buildings.find((b) => b.team === team && b.type === "yard"),
  );
  const ids = Array.from(
    { length: 150 },
    (_, i) =>
      sim.spawnUnit(
        0,
        i % 2 ? "droid" : "tank",
        home.x + (i % 15) - 7,
        home.z + 7 + Math.floor(i / 15),
      ).id,
  );
  let maxMs = 0,
    ticks = 0;
  // Isolate routing, including dispatch, formation snapping and grid repair.
  do {
    sim.tick++;
    const t = performance.now();
    sim.pathfinder.setBuildingFootprint(184, 180, 1, 1, ticks % 2);
    beginNavigationTick(sim);
    if (!ticks) sim.issueMove(ids, target.x, target.z);
    maxMs = Math.max(maxMs, performance.now() - t);
    assert.ok(sim.pathRequests.nodes <= MAX_PATH_NODES);
    assert.ok(sim.pathRequests.count <= MAX_PATH_REQUESTS);
    assert.ok(sim.pathRequests.fields.length <= MAX_REVERSE_FIELDS);
    ticks++;
  } while (sim.pathRequests.pending.size && ticks < 50);
  assert.ok(ids.every((id) => sim.unitById.get(id).path.length));
  return { ticks, maxMs };
}
run();
const result = run();
console.log(result);
if (process.argv.includes("--check")) assert.ok(result.maxMs < 6);
process.exit(0);
