import { readFileSync, writeFileSync } from "node:fs";
import { runBattle } from "./replayFixture.mjs";

const [, , operation, file, mode] = process.argv;
const input = operation === "record" ? undefined : new Uint8Array(readFileSync(file));
const { bytes, ...result } = await runBattle(mode, operation, input);
if (operation === "record") writeFileSync(file, bytes);
process.stdout.write(JSON.stringify(result), () => process.exit(0));
