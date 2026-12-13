/**
 * bun build tools/measure-geometry.mjs --target=node --outfile=/tmp/geometry.mjs
 * node /tmp/geometry.mjs [--all | --models] [--seed 1337]
 * Time CPU construction separately from hashing, map generation and GPU work.
 */
import { createHash } from 'node:crypto';
import { parseArgs } from 'node:util';
import { buildCpuModels } from '../src/assets/models.js';
import { buildTerrainRelief } from '../src/engine/render/terrainRelief.js';
import { buildWorldRim } from '../src/engine/render/worldRim.js';
import { MAPS } from '../src/game/config.js';
import { buildTerrainMesh } from '../src/game/map/terrainMesh.js';
import { generateMap } from '../src/game/mapGen.js';

const { values } = parseArgs({
  options: { all: { type: 'boolean' }, models: { type: 'boolean' }, seed: { type: 'string', default: '1337' } },
});
const seed = Number(values.seed);
if (!Number.isSafeInteger(seed)) throw new Error('Expected an integer seed');
if (values.all && values.models) throw new Error('Choose either --all or --models');

// A wheel or panel can be shared by several models. Fingerprint each unique
// typed view once, including its representation, length and exact float bits.
function fingerprint(data) {
  const hash = createHash('sha256');
  const seen = new Set();
  let arrays = 0;
  let bytes = 0;
  function visit(value) {
    if (!value || typeof value !== 'object' || seen.has(value)) return;
    seen.add(value);
    if (ArrayBuffer.isView(value)) {
      arrays++;
      bytes += value.byteLength;
      hash.update(value.constructor.name + '/' + value.byteLength + '/');
      hash.update(new Uint8Array(value.buffer, value.byteOffset, value.byteLength));
    } else {
      for (const entry of Object.values(value)) visit(entry);
    }
  }
  visit(data);
  return { arrays, bytes, sha256: hash.digest('hex') };
}

function measure(build) {
  const start = performance.now();
  const data = build();
  const milliseconds = performance.now() - start;
  return { milliseconds, ...fingerprint(data) };
}

const models = measure(buildCpuModels);
const maps = [];
if (!values.models) {
  const ids = values.all ? Object.keys(MAPS) : ['helios_commons', 'blackout_megaplex', 'rustbasin'];
  for (const id of ids) {
    const map = generateMap(id, seed, { players: MAPS[id].players || 4 });
    const start = performance.now();
    const mesh = buildTerrainMesh(map);
    const terrain = { milliseconds: performance.now() - start, ...fingerprint(mesh) };
    // Fix the rim pigment across themes so only geometry changes affect this comparison.
    const rim = measure(() => buildWorldRim(map, map.size, mesh.vertices, [0.405, 0.425, 0.47]));
    const relief = measure(() => buildTerrainRelief(map));
    maps.push({ id, terrain, rim, relief });
  }
}
console.log(JSON.stringify({ seed, models, maps }, null, 2));
