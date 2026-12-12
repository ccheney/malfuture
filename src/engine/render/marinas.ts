import { maglevClearance } from '../../game/map/maglevClearance.js';
import { BIOME, hash2D } from '../../game/map/constants.js';
import { marinas } from '../../assets/environment/marina.js';
import type { RenderMapLike, PropInstanceLike } from './programsAndBuffers.js';
import { TILE_SIZE } from '../math.js';

// Floating scenery is confined to already closed deep-water cells. A clear
// 5×5 landing zone keeps ferries out of crossings, locks and narrow channels.
export function placeMarinas(map: RenderMapLike, props: PropInstanceLike[]) {
  const size = map.size ?? map.width ?? 0,
    b = map.biomes,
    h = map.cornerHeights;
  if (!size || !b || !h) return;
  const mask = new Uint8Array(size * size);
  for (const p of props) {
    const x = Math.floor((p.x ?? 0) / TILE_SIZE),
      z = Math.floor((p.z ?? 0) / TILE_SIZE);
    mask[z * size + x] = 1;
  }
  const seed = map.seed ?? 0;
  const picks: { x: number; z: number; y: number; yaw: number; weight: number }[] = [];
  const stride = size + 1;
  for (let z = 4; z < size - 4; z++)
    for (let x = 4; x < size - 4; x++) {
      const k = x + z * size;
      if (b[k] !== BIOME.WATER || mask[k]) continue;
      for (let side = 0; side < 4; side++) {
        const dx = [0, 1, 0, -1][side],
          dz = [1, 0, -1, 0][side],
          along = dx + dz * size,
          cross = dz - dx * size;
        const land = b[k - along];
        if (land !== BIOME.DIRT && land !== BIOME.MARSH && land !== BIOME.CONCRETE) continue;
        let ok = true;
        for (let a = -2; a <= 2 && ok; a++)
          for (let c = -2; c <= 2; c++) {
            const j = k + a * along + c * cross;
            if (
              mask[j] ||
              b[j] === BIOME.FORD ||
              b[j] === BIOME.ASPHALT ||
              b[j] === BIOME.CLIFF ||
              (a >= 0 && Math.abs(c) < 2 && b[j] !== BIOME.WATER)
            ) {
              ok = false;
              break;
            }
          }
        if (!ok) continue;
        const idx = (z + Math.max(-dz, 0)) * stride + x + Math.max(-dx, 0);
        const a = h[idx],
          v = h[idx + (dx ? stride : 1)];
        if (Math.abs(a - v) > 0.41) continue;
        const y = (a + v) * 0.5 + 0.106;
        picks.push({ x, z, y, yaw: side * Math.PI * 0.5, weight: hash2D(x, z, seed) });
      }
    }
  picks.sort((a, b) => b.weight - a.weight);
  const used: typeof picks = [];
  for (const spot of picks) {
    if (used.length === 20) break;
    if (used.some((p) => (p.x - spot.x) ** 2 + (p.z - spot.z) ** 2 < 81)) continue;
    if (maglevClearance(map.maglevRoute, (spot.x + 0.5) * TILE_SIZE, (spot.z + 0.5) * TILE_SIZE) < 3) continue;
    used.push(spot);
    const n = Math.floor(hash2D(spot.x, spot.z, seed + 343) * marinas.length);
    props.push({
      type: marinas[n],
      stage: 'marina',
      x: (spot.x + 0.5) * TILE_SIZE,
      z: (spot.z + 0.5) * TILE_SIZE,
      y: spot.y,
      yaw: spot.yaw,
      scale: 0.806,
      colorStyle: -1,
    });
  }
}
