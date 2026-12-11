/**
 * bun build tools/measure-maps.mjs --target=node --outfile=/tmp/maps.mjs
 * node /tmp/maps.mjs [seed]
 * Compare the hashes across revisions with the same JS engine. Hashing is
 * excluded from each duration. Generation is synchronous and in catalog order.
 */
import { createHash } from 'node:crypto';
import { MAPS } from '../src/game/config.js';
import { generateMap } from '../src/game/mapGen.js';

const seed = Number(process.argv[2] ?? 1337);
if (!Number.isSafeInteger(seed)) throw new Error('Expected an integer seed');
let totalMs = 0;
const maps = [];
for (const meta of Object.values(MAPS)) {
  const players = meta.players || 4;
  const start = performance.now();
  const map = generateMap(meta.id, seed, { players });
  const elapsedMs = performance.now() - start;
  totalMs += elapsedMs;
  const sha256 = createHash('sha256').update(JSON.stringify(map)).digest('hex');
  maps.push({ id: meta.id, players, elapsedMs, sha256 });
}
console.log(JSON.stringify({ seed, totalMs, maps }, null, 2));
