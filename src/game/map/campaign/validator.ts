/**
 * Deterministic campaign map layout & access validator.
 * Verifies:
 *  - All 25 survey cells (A1..E5) & preserved outer-world horizon continuity
 *  - Movement-class reachability (infantry, wheeled, tracked, hover, amphibious, air)
 *  - Public walkway width (>= 2 droids abreast)
 *  - Convoy turning aprons at vehicle lane endpoints
 *  - Viable starter base placement (promised structures + 2nd power + south exit aprons + starter deposit)
 *  - Actionable rejection of inaccessible mandatory pickups
 */

import { MAP_SIZE, TILE_SIZE, clamp } from '../../../engine/math.js';
import { SURVEY_GRID_COORDS, type SurveyGridCoord } from '../../campaign/types.js';
import { BIOME, CARDINAL_DIRS, OCTO_DIRS, type TilePoint } from '../constants.js';
import { blockingFootprintTiles, isWalkBlockingProp } from '../propPlacement.js';
import {
  CAMPAIGN_BUILDING_FOOTPRINTS,
  type CampaignBasePlacementReport,
  type CampaignConvoyApronReport,
  type CampaignGameMap,
  type CampaignMapValidationCode,
  type CampaignMapValidationIssue,
  type CampaignMapValidationResult,
  type CampaignMovementClass,
  type CampaignPlannedStructurePlacement,
  type CampaignTargetReachabilityReport,
  type CampaignTileRect,
  type CampaignWalkwayReport,
} from './types.js';

const GROUND_STEP_MAX = 1.45;
const WHEELED_STEP_MAX = 1.25;
const FLAT_APRON_MAX_DIFF = 0.65;
const FLAT_BUILD_MAX_DIFF = 0.75;
const MIN_OUTER_HORIZON_HEIGHT = -3.0;
const MAX_OUTER_HORIZON_HEIGHT = 8.0;
const MAX_BORDER_STEP = 3.5;

function buildBlockingPropMask(map: CampaignGameMap): Uint8Array {
  const mask = new Uint8Array(MAP_SIZE * MAP_SIZE);
  const props = map.props ?? [];
  for (let i = 0; i < props.length; i++) {
    const p = props[i];
    if (!p || !isWalkBlockingProp(p.type)) continue;
    const tx = p.tx ?? Math.floor(p.x / TILE_SIZE);
    const tz = p.tz ?? Math.floor(p.z / TILE_SIZE);
    const tiles = blockingFootprintTiles(p.type, tx, tz, MAP_SIZE);
    for (let k = 0; k < tiles.length; k++) {
      mask[tiles[k]] = 1;
    }
  }
  return mask;
}

/**
 * Raw single-tile passability for a campaign movement class strictly inside the playable boundary.
 */
export function isTilePassableForClass(
  map: CampaignGameMap,
  tx: number,
  tz: number,
  movementClass: CampaignMovementClass,
  propBlocked?: Uint8Array
): boolean {
  if (tx < 0 || tx >= MAP_SIZE || tz < 0 || tz >= MAP_SIZE) return false;
  const idx = tz * MAP_SIZE + tx;
  if (map.campaign.playableMask[idx] !== 1) return false;
  if (movementClass === 'air') return true;
  if (propBlocked && propBlocked[idx] !== 0) return false;

  const biome = map.biomes[idx];
  const walk = map.walkGrid[idx] === 1;

  if (movementClass === 'hover') {
    if (biome === BIOME.CLIFF) return false;
    return biome === BIOME.WATER || biome === BIOME.SEEP || biome === BIOME.FORD || biome === BIOME.RAMP || walk;
  }

  if (movementClass === 'amphibious') {
    if (biome === BIOME.CLIFF || biome === BIOME.SEEP) return false;
    return biome === BIOME.WATER || walk;
  }

  if (!walk || biome === BIOME.CLIFF || biome === BIOME.WATER || biome === BIOME.SEEP) return false;
  if (movementClass === 'infantry') return true;

  // Wheeled and tracked vehicles cannot enter pedestrian-only alleys / low awnings.
  if (map.campaign.infantryOnlyMask[idx] !== 0) return false;
  if (movementClass === 'wheeled' && biome === BIOME.MARSH) return false;
  return true;
}

function canStepBetweenForClass(
  map: CampaignGameMap,
  aIdx: number,
  bIdx: number,
  movementClass: CampaignMovementClass
): boolean {
  if (movementClass === 'air' || movementClass === 'hover') return true;
  const bA = map.biomes[aIdx];
  const bB = map.biomes[bIdx];
  if (bA === BIOME.RAMP || bB === BIOME.RAMP) return true;
  if (movementClass === 'amphibious' && (bA === BIOME.FORD || bB === BIOME.FORD)) return true;
  const limit = movementClass === 'wheeled' ? WHEELED_STEP_MAX : GROUND_STEP_MAX;
  return Math.abs(map.heights[aIdx] - map.heights[bIdx]) <= limit;
}

function buildPassableMaskForClass(
  map: CampaignGameMap,
  movementClass: CampaignMovementClass,
  propBlocked: Uint8Array
): Uint8Array {
  const mask = new Uint8Array(MAP_SIZE * MAP_SIZE);
  const { minTx, maxTx, minTz, maxTz } = map.campaign.playBounds;
  for (let tz = minTz; tz <= maxTz; tz++) {
    const row = tz * MAP_SIZE;
    for (let tx = minTx; tx <= maxTx; tx++) {
      if (isTilePassableForClass(map, tx, tz, movementClass, propBlocked)) {
        mask[row + tx] = 1;
      }
    }
  }
  return mask;
}

function isValidStamp2x2(
  map: CampaignGameMap,
  tx: number,
  tz: number,
  passable: Uint8Array,
  movementClass: CampaignMovementClass
): boolean {
  if (tx < 0 || tz < 0 || tx + 1 >= MAP_SIZE || tz + 1 >= MAP_SIZE) return false;
  const i00 = tz * MAP_SIZE + tx;
  const i10 = i00 + 1;
  const i01 = i00 + MAP_SIZE;
  const i11 = i01 + 1;
  if (!passable[i00] || !passable[i10] || !passable[i01] || !passable[i11]) return false;
  return (
    canStepBetweenForClass(map, i00, i10, movementClass) &&
    canStepBetweenForClass(map, i00, i01, movementClass) &&
    canStepBetweenForClass(map, i10, i11, movementClass) &&
    canStepBetweenForClass(map, i01, i11, movementClass)
  );
}

/**
 * BFS over 2x2 footprints so vehicles (wheeled/tracked) and 2-abreast infantry walkways
 * cannot squeeze through 1-tile-wide cracks. Returns tile-level visited mask covering every
 * tile inside any reached 2x2 stamp.
 */
function computeStamp2x2Reachability(
  map: CampaignGameMap,
  startTx: number,
  startTz: number,
  passable: Uint8Array,
  movementClass: CampaignMovementClass
): Uint8Array {
  const N = MAP_SIZE * MAP_SIZE;
  const stampValid = new Uint8Array(N);
  const { minTx, maxTx, minTz, maxTz } = map.campaign.playBounds;
  for (let tz = minTz; tz < maxTz; tz++) {
    const row = tz * MAP_SIZE;
    for (let tx = minTx; tx < maxTx; tx++) {
      if (isValidStamp2x2(map, tx, tz, passable, movementClass)) {
        stampValid[row + tx] = 1;
      }
    }
  }

  const stampVisited = new Uint8Array(N);
  const tileVisited = new Uint8Array(N);
  const queue = new Int32Array(N);
  let head = 0;
  let tail = 0;

  const markStamp = (sx: number, sz: number): void => {
    const idx = sz * MAP_SIZE + sx;
    if (stampVisited[idx]) return;
    stampVisited[idx] = 1;
    queue[tail++] = idx;
    tileVisited[idx] = 1;
    tileVisited[idx + 1] = 1;
    tileVisited[idx + MAP_SIZE] = 1;
    tileVisited[idx + MAP_SIZE + 1] = 1;
  };

  // Seed any valid 2x2 stamp covering the start tile (or immediate +/-1 neighborhood if start sits at edge).
  for (let dz = -1; dz <= 0; dz++) {
    for (let dx = -1; dx <= 0; dx++) {
      const sx = startTx + dx;
      const sz = startTz + dz;
      if (sx >= 0 && sz >= 0 && sx < MAP_SIZE - 1 && sz < MAP_SIZE - 1 && stampValid[sz * MAP_SIZE + sx]) {
        markStamp(sx, sz);
      }
    }
  }

  while (head < tail) {
    const cur = queue[head++];
    const cx = cur % MAP_SIZE;
    const cz = (cur - cx) / MAP_SIZE;
    for (let d = 0; d < CARDINAL_DIRS.length; d++) {
      const nx = cx + CARDINAL_DIRS[d][0];
      const nz = cz + CARDINAL_DIRS[d][1];
      if (nx < 0 || nz < 0 || nx >= MAP_SIZE - 1 || nz >= MAP_SIZE - 1) continue;
      const nIdx = nz * MAP_SIZE + nx;
      if (stampVisited[nIdx] || !stampValid[nIdx]) continue;
      // Verify step across the two leading edge pairs.
      if (
        !canStepBetweenForClass(map, cur, nIdx, movementClass) ||
        !canStepBetweenForClass(map, cur + 1, nIdx + 1, movementClass) ||
        !canStepBetweenForClass(map, cur + MAP_SIZE, nIdx + MAP_SIZE, movementClass) ||
        !canStepBetweenForClass(map, cur + MAP_SIZE + 1, nIdx + MAP_SIZE + 1, movementClass)
      ) {
        continue;
      }
      markStamp(nx, nz);
    }
  }

  return tileVisited;
}

/**
 * Deterministic BFS reachability grid (Uint8Array of 192x192, 1 = reachable) from `(startTx, startTz)`
 * for the specified movement class strictly inside the playable boundary.
 */
export function computeMovementClassReachability(
  map: CampaignGameMap,
  startTx: number,
  startTz: number,
  movementClass: CampaignMovementClass,
  propBlocked?: Uint8Array
): Uint8Array {
  const blocked = propBlocked ?? buildBlockingPropMask(map);
  const passable = buildPassableMaskForClass(map, movementClass, blocked);
  const sx = clamp(Math.round(startTx), 0, MAP_SIZE - 1);
  const sz = clamp(Math.round(startTz), 0, MAP_SIZE - 1);

  if (movementClass === 'wheeled' || movementClass === 'tracked') {
    return computeStamp2x2Reachability(map, sx, sz, passable, movementClass);
  }

  const N = MAP_SIZE * MAP_SIZE;
  const visited = new Uint8Array(N);
  const startIdx = sz * MAP_SIZE + sx;
  if (!passable[startIdx]) return visited;

  const queue = new Int32Array(N);
  let head = 0;
  let tail = 0;
  visited[startIdx] = 1;
  queue[tail++] = startIdx;

  while (head < tail) {
    const cur = queue[head++];
    const cx = cur % MAP_SIZE;
    const cz = (cur - cx) / MAP_SIZE;
    for (let d = 0; d < OCTO_DIRS.length; d++) {
      const dx = OCTO_DIRS[d][0];
      const dz = OCTO_DIRS[d][1];
      const nx = cx + dx;
      const nz = cz + dz;
      if (nx < 0 || nx >= MAP_SIZE || nz < 0 || nz >= MAP_SIZE) continue;
      const nIdx = nz * MAP_SIZE + nx;
      if (visited[nIdx] || !passable[nIdx]) continue;

      if (d >= 4) {
        const c1 = cz * MAP_SIZE + (cx + dx);
        const c2 = (cz + dz) * MAP_SIZE + cx;
        if (
          !passable[c1] ||
          !passable[c2] ||
          !canStepBetweenForClass(map, cur, c1, movementClass) ||
          !canStepBetweenForClass(map, cur, c2, movementClass) ||
          !canStepBetweenForClass(map, c1, nIdx, movementClass) ||
          !canStepBetweenForClass(map, c2, nIdx, movementClass)
        ) {
          continue;
        }
      } else if (!canStepBetweenForClass(map, cur, nIdx, movementClass)) {
        continue;
      }

      visited[nIdx] = 1;
      queue[tail++] = nIdx;
    }
  }

  return visited;
}

function measurePerpendicularSpan(
  passable: Uint8Array,
  tx: number,
  tz: number,
  dxStep: number,
  dzStep: number
): number {
  const idx = tz * MAP_SIZE + tx;
  if (!passable[idx]) return 0;
  let span = 1;
  for (const sign of [-1, 1]) {
    let cx = tx + dxStep * sign;
    let cz = tz + dzStep * sign;
    while (cx >= 0 && cx < MAP_SIZE && cz >= 0 && cz < MAP_SIZE && passable[cz * MAP_SIZE + cx]) {
      span++;
      cx += dxStep * sign;
      cz += dzStep * sign;
    }
  }
  return span;
}

function isFlatClearSquare(
  map: CampaignGameMap,
  x0: number,
  z0: number,
  size: number,
  passable: Uint8Array,
  maxDiff: number
): boolean {
  let minH = Infinity;
  let maxH = -Infinity;
  for (let dz = 0; dz < size; dz++) {
    const row = (z0 + dz) * MAP_SIZE;
    for (let dx = 0; dx < size; dx++) {
      const idx = row + x0 + dx;
      if (!passable[idx]) return false;
      const h = map.heights[idx];
      if (h < minH) minH = h;
      if (h > maxH) maxH = h;
    }
  }
  return maxH - minH <= maxDiff;
}

function findLargestFlatClearSquareInRect(
  map: CampaignGameMap,
  rect: CampaignTileRect,
  passable: Uint8Array,
  maxCheckSize = 8
): { size: number; anchor: TilePoint | null } {
  const w = rect.maxTx - rect.minTx + 1;
  const h = rect.maxTz - rect.minTz + 1;
  if (w <= 0 || h <= 0) return { size: 0, anchor: null };

  const dp = new Uint16Array(w * h);
  let bestSize = 0;
  let bestAnchor: TilePoint | null = null;

  for (let rz = 0; rz < h; rz++) {
    const tz = rect.minTz + rz;
    for (let rx = 0; rx < w; rx++) {
      const tx = rect.minTx + rx;
      if (!passable[tz * MAP_SIZE + tx]) continue;
      let val = 1;
      if (rx > 0 && rz > 0) {
        const up = dp[(rz - 1) * w + rx];
        const left = dp[rz * w + rx - 1];
        const diag = dp[(rz - 1) * w + rx - 1];
        val = Math.min(up, left, diag) + 1;
      }
      dp[rz * w + rx] = val;
      const cap = Math.min(val, maxCheckSize);
      for (let k = cap; k > bestSize; k--) {
        const x0 = tx - k + 1;
        const z0 = tz - k + 1;
        if (isFlatClearSquare(map, x0, z0, k, passable, FLAT_APRON_MAX_DIFF)) {
          bestSize = k;
          bestAnchor = { tx: x0 + Math.floor(k / 2), tz: z0 + Math.floor(k / 2) };
          break;
        }
      }
    }
  }

  return { size: bestSize, anchor: bestAnchor };
}

function pushIssue(
  issues: CampaignMapValidationIssue[],
  code: CampaignMapValidationCode,
  message: string,
  meta?: { targetId?: string; coord?: SurveyGridCoord; movementClass?: CampaignMovementClass }
): void {
  issues.push({
    code,
    ...(meta?.targetId !== undefined ? { targetId: meta.targetId } : {}),
    ...(meta?.coord !== undefined ? { coord: meta.coord } : {}),
    ...(meta?.movementClass !== undefined ? { movementClass: meta.movementClass } : {}),
    message,
  });
}

function validateBoundsCellsAndOuterWorld(map: CampaignGameMap, issues: CampaignMapValidationIssue[]): void {
  const { playBounds, cells, namedLocations, playableMask } = map.campaign;
  if (
    playBounds.minTx < 0 ||
    playBounds.minTz < 0 ||
    playBounds.maxTx >= MAP_SIZE ||
    playBounds.maxTz >= MAP_SIZE ||
    playBounds.widthTiles < 5 ||
    playBounds.heightTiles < 5
  ) {
    pushIssue(
      issues,
      'INVALID_PLAY_BOUNDS',
      `Campaign map "${map.id}" playBounds (${playBounds.widthTiles}x${playBounds.heightTiles}) must fit cleanly inside ${MAP_SIZE}x${MAP_SIZE}.`
    );
  }

  const missing: SurveyGridCoord[] = [];
  let coveredPlayTiles = 0;
  for (const coord of SURVEY_GRID_COORDS) {
    const cell = cells[coord];
    if (!cell || !cell.name.trim()) {
      missing.push(coord);
      continue;
    }
    coveredPlayTiles += (cell.rect.maxTx - cell.rect.minTx + 1) * (cell.rect.maxTz - cell.rect.minTz + 1);
  }
  if (missing.length > 0 || namedLocations.length !== SURVEY_GRID_COORDS.length) {
    pushIssue(
      issues,
      'MISSING_SURVEY_CELLS',
      `Campaign map "${map.id}" must map all 25 A1..E5 cells (missing: ${missing.join(', ') || 'count mismatch'}).`
    );
  }
  if (coveredPlayTiles !== playBounds.widthTiles * playBounds.heightTiles) {
    pushIssue(
      issues,
      'INVALID_PLAY_BOUNDS',
      `Campaign map "${map.id}" 25 survey cells cover ${coveredPlayTiles} tiles instead of ${playBounds.widthTiles * playBounds.heightTiles}.`
    );
  }

  // Verify outer world preservation: non-playable, non-buildable, finite continuous horizon (no abyss drop).
  let outerCount = 0;
  let badOuterPlayable = 0;
  let badOuterHeight = 0;
  let badBorderJump = 0;

  for (let tz = 0; tz < MAP_SIZE; tz++) {
    const row = tz * MAP_SIZE;
    for (let tx = 0; tx < MAP_SIZE; tx++) {
      const idx = row + tx;
      const inPlay =
        tx >= playBounds.minTx && tx <= playBounds.maxTx && tz >= playBounds.minTz && tz <= playBounds.maxTz;
      if (inPlay) {
        if (playableMask[idx] !== 1) badOuterPlayable++;
        continue;
      }
      outerCount++;
      if (playableMask[idx] !== 0 || map.walkGrid[idx] !== 0 || map.buildGrid[idx] !== 0) {
        badOuterPlayable++;
      }
      const h = map.heights[idx];
      if (!Number.isFinite(h) || h < MIN_OUTER_HORIZON_HEIGHT || h > MAX_OUTER_HORIZON_HEIGHT) {
        badOuterHeight++;
      }
      // Check seam continuity right outside the playable boundary.
      const nearTx = clamp(tx, playBounds.minTx, playBounds.maxTx);
      const nearTz = clamp(tz, playBounds.minTz, playBounds.maxTz);
      if (Math.abs(tx - nearTx) + Math.abs(tz - nearTz) === 1) {
        const innerH = map.heights[nearTz * MAP_SIZE + nearTx];
        if (Math.abs(h - innerH) > MAX_BORDER_STEP) {
          badBorderJump++;
        }
      }
    }
  }

  if (outerCount > 0 && (badOuterPlayable > 0 || badOuterHeight > 0 || badBorderJump > 0)) {
    pushIssue(
      issues,
      'OUTER_WORLD_DISCONTINUITY',
      `Campaign map "${map.id}" outer world failed horizon preservation (mask/walk/build errors=${badOuterPlayable}, invalid heights=${badOuterHeight}, cliff seam drops=${badBorderJump}).`
    );
  }
}

function validateStarterBase(
  map: CampaignGameMap,
  propBlocked: Uint8Array,
  issues: CampaignMapValidationIssue[]
): CampaignBasePlacementReport {
  const base = map.campaign.starterBase;
  if (!base) {
    return {
      checked: false,
      viable: true,
      requiredStructures: [],
      placements: [],
      missingStructures: [],
      depositReachable: true,
    };
  }

  const requiredStructures = [...base.promisedStructures];
  if (base.requireSecondPower) {
    let powerCount = requiredStructures.filter((s) => s === 'power').length;
    while (powerCount < 2) {
      requiredStructures.push('power');
      powerCount++;
    }
  }

  const orderIndices = requiredStructures
    .map((type, idx) => {
      const fp = CAMPAIGN_BUILDING_FOOTPRINTS[type] ?? { w: 3, h: 3, hasExitApron: false };
      return { type, idx, area: fp.w * fp.h, isYard: type === 'yard' ? 1 : 0 };
    })
    .sort((a, b) => b.isYard - a.isYard || b.area - a.area || a.idx - b.idx);

  const { minTx, maxTx, minTz, maxTz } = map.campaign.playBounds;
  const r = base.buildRadiusTiles;
  const xMin = Math.max(minTx, base.anchorTx - r);
  const xMax = Math.min(maxTx, base.anchorTx + r);
  const zMin = Math.max(minTz, base.anchorTz - r);
  const zMax = Math.min(maxTz, base.anchorTz + r);

  const candidates: Array<{ tx: number; tz: number; d2: number }> = [];
  for (let tz = zMin; tz <= zMax; tz++) {
    for (let tx = xMin; tx <= xMax; tx++) {
      const d2 = (tx - base.anchorTx) ** 2 + (tz - base.anchorTz) ** 2;
      if (d2 <= r * r) candidates.push({ tx, tz, d2 });
    }
  }
  candidates.sort((a, b) => a.d2 - b.d2 || a.tz - b.tz || a.tx - b.tx);

  const occupiedBuilding = new Uint8Array(MAP_SIZE * MAP_SIZE);
  const reservedApron = new Uint8Array(MAP_SIZE * MAP_SIZE);
  const placements: CampaignPlannedStructurePlacement[] = [];
  const missingStructures: string[] = [];

  const canPlaceAt = (tx: number, tz: number, w: number, h: number, hasExitApron: boolean): boolean => {
    if (tx < minTx || tz < minTz || tx + w - 1 > maxTx || tz + h - 1 > maxTz) return false;
    let minH = Infinity;
    let maxH = -Infinity;
    for (let dz = 0; dz < h; dz++) {
      const row = (tz + dz) * MAP_SIZE;
      for (let dx = 0; dx < w; dx++) {
        const idx = row + tx + dx;
        if (
          map.campaign.playableMask[idx] !== 1 ||
          map.buildGrid[idx] !== 1 ||
          map.campaign.noBuildMask[idx] !== 0 ||
          map.walkGrid[idx] !== 1 ||
          propBlocked[idx] !== 0 ||
          occupiedBuilding[idx] !== 0 ||
          reservedApron[idx] !== 0
        ) {
          return false;
        }
        const hv = map.heights[idx];
        if (hv < minH) minH = hv;
        if (hv > maxH) maxH = hv;
      }
    }
    if (maxH - minH > FLAT_BUILD_MAX_DIFF) return false;

    if (hasExitApron) {
      const az = tz + h;
      if (az > maxTz) return false;
      for (let dx = 0; dx < w; dx++) {
        const ax = tx + dx;
        const aIdx = az * MAP_SIZE + ax;
        const b = map.biomes[aIdx];
        if (
          map.campaign.playableMask[aIdx] !== 1 ||
          map.walkGrid[aIdx] !== 1 ||
          propBlocked[aIdx] !== 0 ||
          occupiedBuilding[aIdx] !== 0 ||
          b === BIOME.CLIFF ||
          b === BIOME.WATER ||
          b === BIOME.SEEP
        ) {
          return false;
        }
        const aboveIdx = (az - 1) * MAP_SIZE + ax;
        if (Math.abs(map.heights[aIdx] - map.heights[aboveIdx]) > GROUND_STEP_MAX) return false;
      }
    }
    return true;
  };

  for (const item of orderIndices) {
    const fp = CAMPAIGN_BUILDING_FOOTPRINTS[item.type];
    if (!fp) {
      missingStructures.push(item.type);
      continue;
    }
    let placed = false;
    for (let ci = 0; ci < candidates.length; ci++) {
      const { tx, tz } = candidates[ci];
      if (!canPlaceAt(tx, tz, fp.w, fp.h, fp.hasExitApron)) continue;
      for (let dz = 0; dz < fp.h; dz++) {
        for (let dx = 0; dx < fp.w; dx++) {
          occupiedBuilding[(tz + dz) * MAP_SIZE + (tx + dx)] = 1;
        }
      }
      const exitApron: TilePoint[] = [];
      if (fp.hasExitApron) {
        const az = tz + fp.h;
        for (let dx = 0; dx < fp.w; dx++) {
          const ax = tx + dx;
          reservedApron[az * MAP_SIZE + ax] = 1;
          exitApron.push({ tx: ax, tz: az });
        }
      }
      placements.push({ type: item.type, tx, tz, w: fp.w, h: fp.h, exitApron });
      placed = true;
      break;
    }
    if (!placed) {
      missingStructures.push(item.type);
    }
  }

  if (missingStructures.length > 0) {
    pushIssue(
      issues,
      'INVALID_BASE_PLACEMENT',
      `Starter base at ${base.anchorCoord} lacks room (including south exit aprons and 2nd power) for: ${missingStructures.join(', ')}.`,
      { coord: base.anchorCoord }
    );
  }

  let depositReachable = true;
  if (base.requireReachableDeposit) {
    const starterDeposits = map.campaign.starterIncome.filter(
      (d) => d.isStarter && (d.kind === 'vitrix' || d.kind === 'scrap')
    );
    const refPlacement = placements.find((p) => p.type === 'refinery' || p.type === 'extractor');
    const originTx = refPlacement?.exitApron[0]?.tx ?? base.anchorTx;
    const originTz = refPlacement?.exitApron[0]?.tz ?? base.anchorTz;
    const reached = computeMovementClassReachability(map, originTx, originTz, base.harvesterMovementClass, propBlocked);
    depositReachable = starterDeposits.some((dep) => {
      for (let dz = -2; dz <= 2; dz++) {
        for (let dx = -2; dx <= 2; dx++) {
          const nx = dep.tx + dx;
          const nz = dep.tz + dz;
          if (nx >= 0 && nx < MAP_SIZE && nz >= 0 && nz < MAP_SIZE && reached[nz * MAP_SIZE + nx]) {
            return true;
          }
        }
      }
      return false;
    });
    if (!depositReachable) {
      pushIssue(
        issues,
        'UNREACHABLE_STARTER_DEPOSIT',
        `Starter base at ${base.anchorCoord} has no starter deposit reachable for "${base.harvesterMovementClass}" harvesters.`,
        { coord: base.anchorCoord, movementClass: base.harvesterMovementClass }
      );
    }
  }

  return {
    checked: true,
    viable: missingStructures.length === 0 && depositReachable,
    requiredStructures,
    placements,
    missingStructures,
    depositReachable,
  };
}

/**
 * Validate a materialized campaign map for 25-cell completeness, outer horizon preservation,
 * movement-class access, 2-droid walkway width, convoy turning aprons, and viable starter base placement.
 */
export function validateCampaignMapLayout(map: CampaignGameMap): CampaignMapValidationResult {
  const issues: CampaignMapValidationIssue[] = [];
  const propBlocked = buildBlockingPropMask(map);

  // 1. 25-cell survey coverage & preserved outer world horizon
  validateBoundsCellsAndOuterWorld(map, issues);

  // 2. Movement-class reachability to all declared targets (reject inaccessible mandatory pickups!)
  const reachCache = new Map<string, Uint8Array>();
  const getReach = (spawnTx: number, spawnTz: number, cls: CampaignMovementClass): Uint8Array => {
    const key = `${spawnTx},${spawnTz}:${cls}`;
    let grid = reachCache.get(key);
    if (!grid) {
      grid = computeMovementClassReachability(map, spawnTx, spawnTz, cls, propBlocked);
      reachCache.set(key, grid);
    }
    return grid;
  };

  const primaryPlayerSpawn =
    map.campaign.factionSpawns.find((s) => s.role === 'player') ?? map.campaign.factionSpawns[0];
  const reachability: CampaignTargetReachabilityReport[] = [];

  for (const target of map.campaign.accessTargets) {
    const origin =
      (target.fromSpawnId ? map.campaign.factionSpawns.find((s) => s.id === target.fromSpawnId) : undefined) ??
      primaryPlayerSpawn;
    if (!origin) continue;
    const targetIdx = target.tz * MAP_SIZE + target.tx;

    for (const movementClass of target.requiredMovementClasses) {
      const visited = getReach(origin.tx, origin.tz, movementClass);
      const reachable = visited[targetIdx] === 1;
      reachability.push({
        targetId: target.id,
        targetKind: target.kind,
        coord: target.coord,
        mandatory: target.mandatory,
        spawnId: origin.id,
        movementClass,
        reachable,
      });

      if (target.mandatory && !reachable) {
        const code: CampaignMapValidationCode =
          target.kind === 'pickup' ? 'INACCESSIBLE_MANDATORY_PICKUP' : 'UNREACHABLE_MANDATORY_TARGET';
        pushIssue(
          issues,
          code,
          `Mandatory ${target.kind} "${target.id}" (${target.name}) at cell ${target.coord} is inaccessible for movement class "${movementClass}" from spawn "${origin.id}" at ${origin.coord}.`,
          { targetId: target.id, coord: target.coord, movementClass }
        );
      }
    }
  }

  // 3. Public walkway width check (>= 2 droids abreast)
  const infantryPassable = buildPassableMaskForClass(map, 'infantry', propBlocked);
  const minWalkway = Math.max(2, map.campaign.minWalkwayWidthTiles);
  const walkways: CampaignWalkwayReport[] = [];

  for (const cr of map.campaign.crossings) {
    if (cr.state !== 'intact' || !cr.publicWalkway) continue;
    const horizontal = Math.abs(cr.b.tx - cr.a.tx) >= Math.abs(cr.b.tz - cr.a.tz);
    const perpDx = horizontal ? 0 : 1;
    const perpDz = horizontal ? 1 : 0;

    let minObserved = cr.tiles.length > 0 ? Infinity : 0;
    for (let i = 0; i < cr.tiles.length; i++) {
      const span = measurePerpendicularSpan(infantryPassable, cr.tiles[i].tx, cr.tiles[i].tz, perpDx, perpDz);
      if (span < minObserved) minObserved = span;
    }
    if (!Number.isFinite(minObserved)) minObserved = 0;

    const twoAbreastVisited = computeStamp2x2Reachability(map, cr.a.tx, cr.a.tz, infantryPassable, 'infantry');
    const twoAbreastConnected = twoAbreastVisited[cr.b.tz * MAP_SIZE + cr.b.tx] === 1;

    walkways.push({
      crossingId: cr.id,
      from: cr.from,
      to: cr.to,
      declaredWidthTiles: cr.widthTiles,
      minObservedWidthTiles: minObserved,
      twoAbreastConnected,
    });

    if (cr.widthTiles < minWalkway || minObserved < minWalkway || !twoAbreastConnected) {
      pushIssue(
        issues,
        'NARROW_WALKWAY',
        `Public walkway "${cr.id}" (${cr.from}->${cr.to}) narrows below ${minWalkway} droids abreast (declared=${cr.widthTiles}, observed=${minObserved}, twoAbreast=${twoAbreastConnected}).`,
        { targetId: cr.id, coord: cr.from, movementClass: 'infantry' }
      );
    }
  }

  // 4. Convoy turning apron check at vehicle lane endpoints
  const wheeledPassable = buildPassableMaskForClass(map, 'wheeled', propBlocked);
  const convoyAprons: CampaignConvoyApronReport[] = [];

  for (const road of map.campaign.roads) {
    if (!road.vehicleLane) continue;
    const required = Math.max(4, road.minConvoyApronTiles);
    const apronAnchors: Array<{ coord: SurveyGridCoord; anchor: TilePoint }> = [];

    for (const coord of road.convoyApronCells) {
      const cell = map.campaign.cells[coord];
      if (!cell) continue;
      const found = findLargestFlatClearSquareInRect(map, cell.rect, wheeledPassable);
      const valid = found.size >= required;
      convoyAprons.push({
        roadId: road.id,
        coord,
        requiredTiles: required,
        largestClearSquareTiles: found.size,
        valid,
      });
      if (!valid) {
        pushIssue(
          issues,
          'INSUFFICIENT_CONVOY_APRON',
          `Vehicle lane "${road.id}" endpoint at ${coord} lacks a ${required}x${required} convoy turning apron (largest flat clear square=${found.size}x${found.size}).`,
          { targetId: road.id, coord, movementClass: 'wheeled' }
        );
      } else if (found.anchor) {
        apronAnchors.push({ coord, anchor: found.anchor });
      }
    }

    if (apronAnchors.length >= 2) {
      const first = apronAnchors[0];
      const reach = getReach(first.anchor.tx, first.anchor.tz, 'wheeled');
      for (let i = 1; i < apronAnchors.length; i++) {
        const other = apronAnchors[i];
        if (!reach[other.anchor.tz * MAP_SIZE + other.anchor.tx]) {
          pushIssue(
            issues,
            'DISCONNECTED_CONVOY_LANE',
            `Vehicle lane "${road.id}" convoy apron at ${other.coord} is not reachable by wheeled convoys from ${first.coord}.`,
            { targetId: road.id, coord: other.coord, movementClass: 'wheeled' }
          );
        }
      }
    }
  }

  // 5. Viable starter base placement check
  const basePlacement = validateStarterBase(map, propBlocked, issues);

  return {
    valid: issues.length === 0,
    mapId: map.id,
    issues,
    reachability,
    walkways,
    convoyAprons,
    basePlacement,
  };
}

export function assertValidCampaignMapLayout(map: CampaignGameMap): CampaignMapValidationResult {
  const result = validateCampaignMapLayout(map);
  if (!result.valid) {
    const summary = result.issues.map((i) => `[${i.code}] ${i.message}`).join('\n');
    throw new Error(`Invalid campaign map layout "${map.id}":\n${summary}`);
  }
  return result;
}
