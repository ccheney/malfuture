// Run with bun tools/verify-replay-parity.mjs. One bundle isolates runtime differences
// from different compilers. Each process recreates the synthetic army before tick zero.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "replay-parity-"));
const target = join(dir, "battle.mjs");
try {
  execFileSync("bun", [
    "build",
    "tools/bench/replayBattle.mjs",
    "--target=node",
    "--outfile",
    target,
  ]);
  for (const mode of ["ordinary", "stress"]) {
    function run(runtime, operation, file) {
      const data = execFileSync(runtime, [target, operation, file, mode], { encoding: "utf8" });
      return JSON.parse(data);
    }
    for (const recorder of ["node", "bun"]) {
      const player = recorder === "node" ? "bun" : "node";
      const file = join(dir, recorder + ".malfreplay");
      const reference = run(recorder, "record", file);
      for (const operation of ["step", "seek"]) {
        const actual = run(player, operation, file);
        assert.deepEqual(actual, reference);
        console.log(
          mode,
          recorder,
          "to",
          player,
          operation,
          actual.tick,
          actual.hash,
          actual.units.length,
        );
      }
    }
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}
