// Run with bun tools/verify-replay-parity.mjs [--chrome]. Node and Bun run
// one bundle. Chrome loads the shared fixture from the local Vite server
// and imports the exact same recording, without starting the game UI.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runInLocalPage } from "./cdp-browser.mjs";

async function playInChrome(mode, encoded, operations) {
  const { runBattle } = await import("/tools/bench/replayFixture.mjs");
  const bytes = Uint8Array.from(atob(encoded), (char) => char.charCodeAt(0));
  const results = {};
  for (const operation of operations) {
    const { bytes: _bytes, ...result } = await runBattle(mode, operation, bytes);
    results[operation] = result;
  }
  return { userAgent: navigator.userAgent, results };
}

function compare(label, operation, actual, reference) {
  if (operation === "alter") {
    assert.equal(actual.divergence, 300);
    console.log(label, "notice", actual.notice.join(" -> "), "divergence", actual.divergence);
    return;
  }
  assert.equal(actual.samples.length, reference.samples.length);
  for (const [i, sample] of reference.samples.entries()) {
    assert.deepEqual(actual.samples[i], sample, label + " at tick " + sample.tick);
  }
  const last = actual.samples.at(-1);
  console.log(
    label,
    operation,
    last.tick,
    last.hash,
    last.units.length,
    actual.samples.length,
    "samples",
  );
}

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
      const data = execFileSync(runtime, [target, operation, file, mode], {
        encoding: "utf8",
        maxBuffer: 8 * 1024 * 1024,
      });
      return JSON.parse(data);
    }
    for (const recorder of ["node", "bun"]) {
      const player = recorder === "node" ? "bun" : "node";
      const file = join(dir, recorder + ".malfreplay");
      const reference = run(recorder, "record", file);
      const operations = ["step", "seek"];
      if (mode === "ordinary" && recorder === "node") operations.push("alter");
      for (const operation of operations) {
        compare(
          mode + " " + recorder + " to " + player,
          operation,
          run(player, operation, file),
          reference,
        );
      }
      if (process.argv.includes("--chrome")) {
        const encoded = readFileSync(file).toString("base64");
        const { userAgent, results } = await runInLocalPage(
          playInChrome,
          mode,
          encoded,
          operations,
        );
        console.log(userAgent);
        for (const operation of operations)
          compare(mode + " " + recorder + " to Chrome", operation, results[operation], reference);
      }
    }
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}
