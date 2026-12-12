import { siteContext } from './siteContext.js';
import { BIOME, hash2D, valueNoise2D } from '../../game/map/constants.js';
import { maglevClearance } from '../../game/map/maglevClearance.js';
import { TILE_SIZE, clamp } from '../math.js';
import { woodlandTypes, understoryTypes } from '../../assets/environment/woodlands.js';
import { cropTypes, ruralTypes } from '../../assets/environment/farmland.js';
import { relicTypes } from '../../assets/environment/reclamation.js';
import { frontierTypes } from '../../assets/environment/frontier.js';
import { roadsideTypes } from '../../assets/environment/roadside.js';
import { traceTypes } from '../../assets/environment/traces.js';
import { getLandscapePlan, type LandscapePlan } from './landscapePlan.js';
import type { PropInstanceLike, RenderMapLike } from './programsAndBuffers.js';

const outposts = { ...frontierTypes, ...relicTypes, ...roadsideTypes };
function group<T>(a: readonly T[], r: number) {
  return a[Math.min(a.length - 1, Math.floor(a.length * r))];
}
const fertile = ['symbiosis', 'bees', 'resort', 'night', 'orchard', 'wayfarer', 'solar'];
const highlands = ['overlook', 'signal', 'glass', 'wind', 'extract', 'resort'];
const steppe = ['cloud', 'haul', 'jet', 'signal', 'glass', 'wayfarer', 'power', 'solar', 'extract'];
const rust = ['power', 'habitat', 'waste', 'extract', 'transit', 'barter', 'signal'];
const highway = ['drive', 'haul', 'transit', 'jet', 'barter', 'solar'];
const farmyard = ['bees', 'orchard', 'solar', 'wind', 'cloud', 'orchard'];
const waterside = ['coast', 'flood', 'cloud', 'resort'];
const toxic = ['waste', 'flood', 'habitat', 'transit', 'extract'];
function settlement(plan: LandscapePlan, x: number, z: number, theme: string, road: boolean) {
  const { size, wet, toxicity, wild, seed } = plan,
    k = x + z * size;
  const haze = valueNoise2D(x * 0.045, z * 0.045, seed + 377);
  const parcel = hash2D(Math.floor((x + haze * 3) / 13), Math.floor((z - haze * 3) / 11), seed + 991);
  const active = theme === 'solarpunk_garden' || theme === 'highland';
  const options =
    toxicity[k] > 0.31
      ? toxic
      : wet[k] < 7
        ? waterside
        : road
          ? highway
          : haze < 0.369
            ? farmyard
            : active && wild[k] > 0.38
              ? fertile
              : theme === 'highland'
                ? highlands
                : theme === 'arid'
                  ? steppe
                  : theme === 'volcanic' || theme === 'urban_scrub'
                    ? rust
                    : fertile;
  return group(options, parcel);
}

export function frontierLot(plan: LandscapePlan, x: number, z: number, theme: string, road: boolean) {
  const key = settlement(plan, x, z, theme, road);
  const models = outposts[key] ?? ruralTypes;
  const r = hash2D(x, z, plan.seed + 1913);
  return { name: key, type: group(models, r), scale: 0.816 + 0.12 * hash2D(x, z, plan.seed + 53) };
}

function habitat(plan: LandscapePlan, x: number, z: number, theme: string) {
  const { seed, toxicity, wet, size } = plan,
    k = x + z * size;
  const species = valueNoise2D(x * 0.042, z * 0.052, seed + 914);
  if (toxicity[k] > 0.27) return species > 0.35 ? 'rot' : 'scorch';
  if (theme === 'volcanic') return species < 0.65 ? 'scorch' : 'rot';
  if (theme === 'marsh') return species < 0.38 ? 'rot' : 'fen';
  if (theme === 'solarpunk_garden') return species < 0.34 ? 'orchard' : species < 0.63 ? 'coral' : 'canopy';
  if (wet[k] < 6) return 'fen';
  if (theme === 'arid') return species < 0.33 ? 'scorch' : 'dry';
  if (theme === 'highland') return species < 0.62 ? 'pine' : 'canopy';
  if (theme === 'coastal') return species < 0.68 ? 'canopy' : 'dry';
  return species < 0.24 ? 'rot' : species < 0.53 ? 'pine' : species < 0.72 ? 'canopy' : 'dry';
}

function fieldKind(plan: LandscapePlan, k: number, r: number, theme: string) {
  if (plan.toxicity[k] > 0.23 || theme === 'volcanic') return r > 0.34 ? 'blight' : 'salt';
  if (theme === 'solarpunk_garden') return r > 0.52 ? 'flowers' : 'tea';
  if (theme === 'arid') return r < 0.41 ? 'solar' : r < 0.6 ? 'salt' : 'grain';
  return group(['grain', 'solar', 'tea', 'flowers', 'grain'], r);
}

export function dressHinterland(map: RenderMapLike, props: PropInstanceLike[]) {
  const plan = getLandscapePlan(map);
  if (!plan || !map.cornerHeights || !map.biomes) return;
  const { seed, size: n, wild, wet, toxicity, cover } = plan,
    theme = map.mapTheme?.naturalSet ?? '';
  const occupied = plan.occupied.slice(),
    ch = map.cornerHeights,
    b = map.biomes;
  const terrain = (x: number, z: number) => {
    const i = Math.floor(x),
      j = Math.floor(z),
      a = i + j * (n + 1),
      u = x - i,
      v = z - j;
    return (ch[a] * (1 - u) + ch[a + 1] * u) * (1 - v) + (ch[a + n + 1] * (1 - u) + ch[a + n + 2] * u) * v;
  };
  const emit = (type: string, x: number, z: number, scale: number, yaw: number, stage: string) => {
    props.push({
      type,
      x: x * TILE_SIZE,
      y: terrain(x, z) - 0.016,
      z: z * TILE_SIZE,
      scale,
      yaw,
      stage,
      colorStyle: -1,
    });
  };
  // Living windbreaks form a canopy beyond the irrigated beds, respecting
  // the entrance and the maglev sweep. Keep growth low in front of the hub.
  const sites = siteContext(map);
  if (sites)
    for (const [idx, site] of sites.sites) {
      if (site.kind !== 'garden') continue;
      const xx = idx % n,
        zz = (idx - xx) / n;
      for (let j = -4; j <= 4; j++)
        for (let i = -4; i <= 4; i++) {
          const x = xx + i,
            z = zz + j,
            k = x + n * z;
          if (x < 1 || x >= n - 1 || z < 1 || z >= n - 1 || occupied[k] || sites.green[k] < 32) continue;
          const r = hash2D(x, z, seed + 626);
          if (r > 0.52 + sites.green[k] * 0.002) continue;
          const tx = x + 0.27 + r * 0.54,
            tz = z + 0.24 + hash2D(z, x, seed + 511) * 0.51;
          if (maglevClearance(map.maglevRoute, tx * TILE_SIZE, tz * TILE_SIZE) < 1.62) continue;
          const tall = j < i && r < 0.28;
          const h =
            theme === 'solarpunk_garden' ? 'coral' : theme === 'highland' ? 'pine' : wet[k] < 3 ? 'fen' : 'canopy';
          const species = group(tall ? woodlandTypes[h] : understoryTypes[h], hash2D(x, z, seed + 222));
          emit(species, tx, tz, tall ? 0.52 + r * 0.67 : 0.76 + r * 0.49, r * 6.28, tall ? 'woodland' : 'brush');
          occupied[k] = 1;
        }
    }
  const lots: number[] = [];
  // Choose gentle flats for each farm. Rows share a direction, with fallow
  // strips between them. Wind knocks out individual stalks along the edge.
  for (let z = 6; z < n - 6; z += 3)
    for (let x = 6; x < n - 6; x += 3) {
      const k = x + z * n;
      if (occupied[k] || cover[k] < -0.13 || wild[k] > 0.68 || hash2D(x, z, seed + 3) > 0.26) continue;
      const a = x + z * (n + 1);
      if (Math.abs(ch[a] - ch[a + n + 2]) > 0.295) continue;
      let score = 0;
      for (let dz = -2; dz <= 2; dz++) for (let dx = -3; dx <= 3; dx++) if (!occupied[k + dx + dz * n]) score++;
      if (score >= 29) lots.push(k);
    }
  lots.sort((a, b) => hash2D(b, 311, seed) - hash2D(a, 311, seed));
  const planted: number[] = [];
  for (const k of lots) {
    if (planted.length >= 27) break;
    const x = k % n,
      z = Math.floor(k / n);
    if (planted.some((p) => ((p % n) - x) ** 2 + (Math.floor(p / n) - z) ** 2 < 165)) continue;
    const style = fieldKind(plan, k, hash2D(x, z, seed + 845), theme);
    const plants = cropTypes[style],
      rot = hash2D(z, x, seed + 6) > 0.5,
      depth = 3 + Math.floor(hash2D(z, x, seed + 131) * 3);
    const skew = (hash2D(x, z, seed + 1) - 0.5) * 0.132;
    for (let j = -depth; j <= depth; j++)
      for (let i = -3; i <= 3; i++) {
        const tx = x + (rot ? j : i),
          tz = z + (rot ? i : j),
          idx = tx + n * tz;
        if (occupied[idx] || cover[idx] < -0.34) continue;
        const r = hash2D(tx, tz, seed + 302);
        if ((Math.abs(i) === 3 || Math.abs(j) === depth) && r < 0.42) continue;
        if (style !== 'blight' && toxicity[idx] > 0.46) continue;
        const corner = tx + tz * (n + 1);
        if (Math.abs(ch[corner + 1] - ch[corner]) > 0.32 || Math.abs(ch[corner + n + 1] - ch[corner]) > 0.32) continue;
        if (maglevClearance(map.maglevRoute, tx * 2 + 1, tz * 2 + 1) < 1.33) continue;
        if (i !== 0 || r < 0.08)
          emit(group(plants, r), tx + 0.5, tz + 0.5, 0.875 + r * 0.13, (rot ? Math.PI / 2 : 0) + skew, 'crop');
        else if (j === 0) emit(group(traceTypes.orchard, r), tx + 0.5, tz + 0.5, 0.8, skew, 'trace');
        occupied[idx] = 1;
      }
    planted.push(k);
  }
  // A large-scale patch controls density. Jittered root positions and a
  // second growth scale break up the silhouette between adjacent stands.
  for (let z = 2; z < n - 2; z++)
    for (let x = 2; x < n - 2; x++) {
      const k = x + z * n;
      if (occupied[k] || cover[k] < -0.22) continue;
      const r = hash2D(x, z, seed + 1255),
        r2 = hash2D(x, z, seed + 4993);
      const interior = clamp((cover[k] - 0.39) * 2.38, 0, 1);
      const rate = 0.007 + interior * interior * 0.72 + toxicity[k] * 0.074;
      const tx = x + 0.5 + (r2 - 0.5) * 0.85,
        tz = z + 0.5 + (hash2D(x, z, seed + 793) - 0.5) * 0.84;
      if (r > rate + 0.077) continue;
      if (r < rate * 0.72) {
        if (maglevClearance(map.maglevRoute, tx * 2, tz * 2) < 1.62) continue;
        if (
          b[k + 1] === BIOME.ASPHALT ||
          b[k - 1] === BIOME.ASPHALT ||
          b[k + n] === BIOME.ASPHALT ||
          b[k - n] === BIOME.ASPHALT
        )
          continue;
        const h = habitat(plan, x, z, theme);
        const size = 0.72 + 0.42 * r2 + interior * 0.169;
        emit(
          group(woodlandTypes[h], hash2D(x, z, seed + 67)),
          tx,
          tz,
          size,
          6.283 * hash2D(x, z, seed + 405),
          'woodland'
        );
      } else if (r < rate + 0.021) {
        const h = habitat(plan, x, z, theme);
        emit(group(understoryTypes[h], r2), tx, tz, 0.69 + 0.56 * r2, 6.283 * hash2D(x, z, seed + 23), 'brush');
      } else if (r2 < 0.192) {
        const name = settlement(plan, x, z, theme, false);
        const trace =
          toxicity[k] > 0.24
            ? 'rot'
            : wet[k] < 5
              ? 'flood'
              : name === 'glass' || name === 'signal'
                ? 'anomaly'
                : name === 'transit' || name === 'haul'
                  ? 'transit'
                  : name === 'power' || name === 'solar'
                    ? 'power'
                    : name === 'orchard' || name === 'bees'
                      ? 'orchard'
                      : 'camp';
        emit(
          group(traceTypes[trace], hash2D(x, z, seed + 277)),
          tx,
          tz,
          0.73 + 0.32 * r2,
          hash2D(x, z, seed + 84) * 6.28,
          'trace'
        );
      }
    }
}
