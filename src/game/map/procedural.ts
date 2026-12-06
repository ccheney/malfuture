/**
 * Seeded procedural battlefield generator supporting 2/3/4/6 players, 4 themes,
 * resource richness, urban density, and water/acid coverage with guaranteed
 * rotational spawn symmetry and full A* connectivity.
 */

import { TILE_SIZE, MAP_SIZE, WORLD_SIZE, clamp, smoothstep, SeededRNG } from '../../engine/math.js';
import {
  BIOME,
  LEGACY_GEN_SIZE,
  MAPGEN_VERSION,
  PROC_RESOURCE_PRESETS,
  PROC_DENSITY_PRESETS,
  ARCHETYPES_BY_WATER,
  resolveMapSeed,
  fbm2D,
  minDistToSpawns,
  computeRegularSpawns,
  computeStarterClusters,
  type ProceduralMapOptions,
  type SeepNode,
  type SalvageNode,
  type CrystalTile,
  type MapProp,
  type GameMapLike,
  type TilePoint,
} from './constants.js';
import { buildCornerHeights } from './terrainMesh.js';
import {
  paintAsphaltPolyline,
  paintRingRoad,
  paintSpawnSpokesAndRing,
  cleanAsphaltArtifacts,
  generateUrbanDistricts,
} from './roadsAndUrban.js';
import {
  routeInterCityHighways,
  paintDistrictStreetGrids,
  connectBasePadsToRoads,
  type HighwayRouterResult,
} from './highwayRouter.js';
import {
  createMapObject,
  paintCliffMesa,
  ensureCrystalPocketWalkable,
  paintRollingHills,
  paintTerracedPlateau,
  paintSwitchbackRamp,
  paintWaterStream,
  paintWaterBay,
  paintFordCrossing,
  paintSeepStream,
  stampSalvagePad,
  stampBaseZones,
  ensureMapConnectivity,
} from './terrainSculpting.js';
import {
  scatterSectorPoints,
  placeContestedSalvageNodes,
  relaysOutsideContestedBandWithCosts,
  RELAY_REPICK_ROUNDS,
  snapshotRoadTerrain,
  seedCluster,
  populateScrapFields,
} from './resourcesAndObjectives.js';
import { attachExpansionFeatures } from './expansionFeatures.js';
import { resolveMapTheme } from './mapThemes.js';
import { COVER_FIELD_FAIRNESS_TOLERANCE } from './coverFields.js';
import { measureSpawnWalkToPoints } from './mapAudit.js';
import { emitCoverFields, runSceneStage } from './sceneComposer.js';
import { finalizeRoadStage } from './roadStage.js';
import { populateRichProps } from './urbanProps.js';
import { placeHazardWarningBoards } from './hazardBoards.js';
import { assignSeededPlaceNames } from './placeNames.js';

export function generateProceduralMap(procOpts: ProceduralMapOptions = {}): GameMapLike {
  const players = [2, 3, 4, 6].includes(Number(procOpts.players)) ? Number(procOpts.players) : 2;
  const theme =
    procOpts.theme && ['megacity', 'wasteland', 'acid_marsh', 'voltaic_caldera'].includes(procOpts.theme)
      ? procOpts.theme
      : 'megacity';
  const resources = procOpts.resources && PROC_RESOURCE_PRESETS[procOpts.resources] ? procOpts.resources : 'standard';
  const urbanDensity =
    procOpts.urbanDensity && PROC_DENSITY_PRESETS[procOpts.urbanDensity] ? procOpts.urbanDensity : 'standard';
  const waterLevel =
    procOpts.waterLevel && ['dry', 'rivers', 'islands'].includes(procOpts.waterLevel) ? procOpts.waterLevel : 'rivers';
  const seed = resolveMapSeed('procedural', procOpts.seed);
  const mixedSeed = (Math.imul(seed, 0x9e3779b1) ^ (seed >>> 13)) >>> 0 || 1;
  const rng = new SeededRNG(mixedSeed);
  for (let w = 0; w < 6; w++) rng.next();
  const pick = <T>(arr: readonly T[]): T => arr[rng.int(0, arr.length - 1)];

  const resSpec = PROC_RESOURCE_PRESETS[resources];
  const densityMult = PROC_DENSITY_PRESETS[urbanDensity];

  const N = MAP_SIZE * MAP_SIZE;
  const heights = new Float32Array(N);
  const biomes = new Uint8Array(N);
  const moisture = new Float32Array(N);
  const walkGrid = new Uint8Array(N);
  const buildGrid = new Uint8Array(N);
  walkGrid.fill(1);
  buildGrid.fill(1);

  const scale = MAP_SIZE / LEGACY_GEN_SIZE;
  const cx = MAP_SIZE * 0.5;
  const cz = MAP_SIZE * 0.5;

  // Roll archetype per waterLevel
  const archChoices = ARCHETYPES_BY_WATER[waterLevel];
  const [archetype, archetypeLabel] = archChoices[Math.floor(rng.next() * archChoices.length)];

  // Full 360-degree & N/S/E/W/diagonal/radial spawn layouts
  let spawnLayout = 'radial';
  let baseAngleDeg = rng.range(0, 360);
  if (players === 2) {
    const layoutRoll = rng.int(0, 3);
    if (layoutRoll === 0) {
      spawnLayout = 'cardinal_ns';
      baseAngleDeg = (rng.next() < 0.5 ? 90 : 270) + rng.range(-16, 16);
    } else if (layoutRoll === 1) {
      spawnLayout = 'cardinal_ew';
      baseAngleDeg = (rng.next() < 0.5 ? 0 : 180) + rng.range(-16, 16);
    } else if (layoutRoll === 2) {
      spawnLayout = 'diagonal';
      baseAngleDeg = pick([45, 135, 225, 315]) + rng.range(-18, 18);
    } else {
      spawnLayout = 'free_angle';
      baseAngleDeg = rng.range(0, 360);
    }
  } else if (players === 4) {
    spawnLayout = rng.next() < 0.5 ? 'quad_cardinal' : 'quad_rotated';
    baseAngleDeg = spawnLayout === 'quad_cardinal' ? pick([0, 90, 180, 270]) + rng.range(-14, 14) : rng.range(0, 360);
  } else {
    spawnLayout = 'radial_rotated';
    baseAngleDeg = rng.range(0, 360);
  }
  const baseRad = players === 2 ? rng.range(56, 68) : players === 4 ? rng.range(56, 66) : rng.range(50, 60);
  const spawnRadius = Math.round(baseRad * scale);
  const spawns = computeRegularSpawns(players, spawnRadius, baseAngleDeg);

  const seepNodes: SeepNode[] = [];
  const salvageNodes: SalvageNode[] = [];
  const initialCrystals: CrystalTile[] = [];
  const props: MapProp[] = [];

  // 1. Base elevation & moisture shaped by theme + seed + archetype
  const baseHeight = theme === 'voltaic_caldera' ? 0.5 : theme === 'wasteland' ? 0.34 : 0.2;
  const duneAngle = rng.range(0, Math.PI * 2);
  const duneWeight = archetype === 'rolling_dunes' ? 0.62 : archetype === 'twin_ridges' ? 0.38 : rng.range(0.08, 0.34);
  paintRollingHills(
    heights,
    biomes,
    mixedSeed,
    {
      baseHeight,
      amplitude: theme === 'megacity' ? (archetype === 'urban_tiered' ? 0.3 : 0.22) : rng.range(0.32, 0.58),
      frequency: rng.range(0.03, 0.058),
      duneWeight,
      duneAngle,
    },
    MAP_SIZE
  );
  for (let tz = 0; tz < MAP_SIZE; tz++) {
    for (let tx = 0; tx < MAP_SIZE; tx++) {
      const idx = tz * MAP_SIZE + tx;
      const dCenter = Math.hypot(tx - cx, tz - cz);
      const n = fbm2D(tx * 0.038, tz * 0.038, mixedSeed + 19);
      if (theme === 'voltaic_caldera') {
        heights[idx] += smoothstep(22 * scale, 58 * scale, dCenter) * 0.64;
        moisture[idx] = clamp(0.42 * (1.0 - dCenter / (48.0 * scale)), 0.12, 0.48);
      } else if (theme === 'acid_marsh') {
        moisture[idx] = clamp(0.3 + (n - 0.5) * 0.34, 0.16, 0.58);
      } else if (theme === 'wasteland') {
        moisture[idx] = clamp(0.1 + n * 0.14, 0.08, 0.24);
      } else {
        moisture[idx] = 0.14;
      }
      if (archetype === 'central_crater') {
        const rim = Math.exp(-Math.pow((dCenter - 36 * scale) / (10 * scale), 2)) * 1.15;
        const bowl = (1.0 - smoothstep(10 * scale, 26 * scale, dCenter)) * -0.45;
        heights[idx] += rim + bowl;
      }
    }
  }

  const baseAngleRad = (baseAngleDeg * Math.PI) / 180;
  const bisectorAng = baseAngleRad + Math.PI / players;
  const symRng = new SeededRNG((mixedSeed ^ 0x6a3c9e17) >>> 0);
  const orderedSpawns = [...spawns].sort((a, b) => Math.atan2(a.tz - cz, a.tx - cx) - Math.atan2(b.tz - cz, b.tx - cx));
  const midAngles = [];
  for (let i = 0; i < orderedSpawns.length; i++) {
    const a = orderedSpawns[i];
    const b = orderedSpawns[(i + 1) % orderedSpawns.length];
    let angA = Math.atan2(a.tz - cz, a.tx - cx);
    let angB = Math.atan2(b.tz - cz, b.tx - cx);
    if (angB <= angA) angB += Math.PI * 2;
    midAngles.push((angA + angB) * 0.5);
  }
  const primaryCrossAng = (midAngles[0] ?? 0) + rng.range(-0.35, 0.35);
  const crossCos = Math.cos(primaryCrossAng);
  const crossSin = Math.sin(primaryCrossAng);
  const perpCos = -crossSin;
  const perpSin = crossCos;

  const preferBlueWater = (t: string, roll: number): boolean => {
    if (t === 'megacity') return roll < 0.65;
    if (t === 'wasteland') return roll < 0.38;
    if (t === 'voltaic_caldera') return roll < 0.25;
    return roll < 0.18;
  };
  const useBlueHydro = preferBlueWater(theme, rng.next());
  const deflectPtsFromSpawns = (
    rawPts: ReadonlyArray<readonly [number, number]>,
    minClear: number
  ): Array<[number, number]> => {
    if (rawPts.length < 2) return rawPts.map(([x, z]) => [Math.round(x), Math.round(z)]);
    // Subdivide finely and push around a consistent perpendicular side of any close spawn so
    // consecutive points never jump to opposite sides of a spawn and cut across its build zone.
    const r0 = rawPts[0];
    const r1 = rawPts[rawPts.length - 1];
    const lineDx = r1[0] - r0[0];
    const lineDz = r1[1] - r0[1];
    const lineLen = Math.hypot(lineDx, lineDz) || 1;
    const lnx = -lineDz / lineLen;
    const lnz = lineDx / lineLen;

    const dirX = lineDx / lineLen;
    const dirZ = lineDz / lineLen;
    const minChordClear = 15.5 * scale + (minClear - 14.5 * scale) * 0.6;
    const pushSigns = spawns.map((sp) => {
      const sideDot = (sp.tx - r0[0]) * lnx + (sp.tz - r0[1]) * lnz;
      let sign = sideDot >= 0 ? -1 : 1;
      const ox = sp.tx + lnx * sign * minClear;
      const oz = sp.tz + lnz * sign * minClear;
      if (ox < 4 || ox > MAP_SIZE - 5 || oz < 4 || oz > MAP_SIZE - 5) {
        const fx = sp.tx - lnx * sign * minClear;
        const fz = sp.tz - lnz * sign * minClear;
        const flipInBounds = fx >= 4 && fx <= MAP_SIZE - 5 && fz >= 4 && fz <= MAP_SIZE - 5;
        const toCenterDot = (cx - sp.tx) * (lnx * sign) + (cz - sp.tz) * (lnz * sign);
        if (flipInBounds || toCenterDot < 0) sign = -sign;
      }
      return sign;
    });

    const pushPoint = (px: number, pz: number): [number, number] => {
      let x = px;
      let z = pz;
      for (let i = 0; i < spawns.length; i++) {
        const sp = spawns[i];
        const pushSign = pushSigns[i];
        const d = Math.hypot(x - sp.tx, z - sp.tz);
        if (d < minClear) {
          const along = (x - sp.tx) * dirX + (z - sp.tz) * dirZ;
          const perpNeeded = Math.sqrt(Math.max(0, minClear * minClear - along * along));
          const curPerp = (x - sp.tx) * lnx + (z - sp.tz) * lnz;
          if (curPerp * pushSign < perpNeeded) {
            x = sp.tx + dirX * along + lnx * pushSign * perpNeeded;
            z = sp.tz + dirZ * along + lnz * pushSign * perpNeeded;
          }
          x = clamp(x, 3, MAP_SIZE - 4);
          z = clamp(z, 3, MAP_SIZE - 4);
          const dAfter = Math.hypot(x - sp.tx, z - sp.tz);
          if (dAfter < minChordClear) {
            const rx = dAfter > 0.5 ? x - sp.tx : cx - sp.tx;
            const rz = dAfter > 0.5 ? z - sp.tz : cz - sp.tz;
            const rLen = Math.hypot(rx, rz) || 1;
            x = clamp(sp.tx + (rx / rLen) * (minClear + 0.5), 3, MAP_SIZE - 4);
            z = clamp(sp.tz + (rz / rLen) * (minClear + 0.5), 3, MAP_SIZE - 4);
          }
        }
      }
      return [clamp(Math.round(x), 3, MAP_SIZE - 4), clamp(Math.round(z), 3, MAP_SIZE - 4)];
    };

    const dense: Array<[number, number]> = [];
    for (let i = 0; i < rawPts.length - 1; i++) {
      const [ax, az] = rawPts[i];
      const [bx, bz] = rawPts[i + 1];
      const segLen = Math.hypot(bx - ax, bz - az);
      const steps = Math.max(1, Math.ceil(segLen / (3 * scale)));
      for (let s = 0; s < steps; s++) {
        const t = s / steps;
        dense.push([ax + (bx - ax) * t, az + (bz - az) * t]);
      }
    }
    dense.push([r1[0], r1[1]]);
    let result = dense.map(([px, pz]) => pushPoint(px, pz));

    // Subdivide only chords that cut close enough to intrude on a spawn build zone.
    for (let pass = 0; pass < 4; pass++) {
      const next: Array<[number, number]> = [result[0]];
      let splitAny = false;
      for (let k = 0; k < result.length - 1; k++) {
        const a = result[k];
        const b = result[k + 1];
        const vx = b[0] - a[0];
        const vz = b[1] - a[1];
        const lenSq = vx * vx + vz * vz;
        let arcPt: [number, number] | null = null;
        if (lenSq >= 4.0) {
          for (let i = 0; i < spawns.length; i++) {
            const sp = spawns[i];
            const t = clamp(((sp.tx - a[0]) * vx + (sp.tz - a[1]) * vz) / lenSq, 0, 1);
            const qx = a[0] + vx * t;
            const qz = a[1] + vz * t;
            const d = Math.hypot(qx - sp.tx, qz - sp.tz);
            if (d < minChordClear) {
              const rx = d > 1.0 ? qx - sp.tx : lnx * pushSigns[i];
              const rz = d > 1.0 ? qz - sp.tz : lnz * pushSigns[i];
              const rLen = Math.hypot(rx, rz) || 1;
              let wx = clamp(Math.round(sp.tx + (rx / rLen) * (minClear + 0.5)), 3, MAP_SIZE - 4);
              let wz = clamp(Math.round(sp.tz + (rz / rLen) * (minClear + 0.5)), 3, MAP_SIZE - 4);
              if (Math.hypot(wx - sp.tx, wz - sp.tz) < minChordClear) {
                const inX = cx - sp.tx;
                const inZ = cz - sp.tz;
                const inLen = Math.hypot(inX, inZ) || 1;
                wx = clamp(Math.round(sp.tx + (inX / inLen) * (minClear + 0.5)), 3, MAP_SIZE - 4);
                wz = clamp(Math.round(sp.tz + (inZ / inLen) * (minClear + 0.5)), 3, MAP_SIZE - 4);
              }
              arcPt = [wx, wz];
              break;
            }
          }
        }
        if (arcPt) {
          next.push(arcPt);
          splitAny = true;
        }
        next.push(b);
      }
      result = next;
      if (!splitAny) break;
    }
    return result;
  };
  const paintChannel = (
    pts: ReadonlyArray<readonly [number, number]>,
    rad: number,
    bankRad: number,
    seedOff: number,
    forceType: 'water' | 'seep' | null = null
  ): void => {
    const safePts = deflectPtsFromSpawns(pts, 14.5 * scale + bankRad);
    const useWater = forceType === 'water' ? true : forceType === 'seep' ? false : useBlueHydro;
    if (useWater) {
      paintWaterStream(safePts, rad, bankRad, biomes, heights, moisture, walkGrid, buildGrid, mixedSeed + seedOff);
    } else {
      paintSeepStream(safePts, rad, bankRad, biomes, heights, moisture, walkGrid, buildGrid, mixedSeed + seedOff);
    }
  };
  const buildWavePath = (
    dirAng: number,
    perpShift: number,
    spanMin: number,
    spanMax: number,
    amp: number,
    freq: number,
    phase: number
  ): Array<[number, number]> => {
    const pts: Array<[number, number]> = [];
    const c = Math.cos(dirAng);
    const s = Math.sin(dirAng);
    const pc = -s;
    const ps = c;
    const step = 11 * scale;
    for (let t = spanMin; t <= spanMax; t += step) {
      const wob = Math.sin((t / scale) * freq + phase) * amp;
      pts.push([
        clamp(Math.round(cx + c * t + pc * (perpShift + wob)), 3, MAP_SIZE - 4),
        clamp(Math.round(cz + s * t + ps * (perpShift + wob)), 3, MAP_SIZE - 4),
      ]);
    }
    return pts;
  };

  // 2. Diverse Water / Island / Highland Topography per Archetype
  if (waterLevel === 'rivers') {
    const seepRad = (theme === 'acid_marsh' ? 3.4 : 2.6) * scale;
    const bankRad = (theme === 'acid_marsh' ? 7.6 : 5.6) * scale;
    if (archetype === 'winding_river') {
      const pts = buildWavePath(
        primaryCrossAng,
        rng.range(-8, 8) * scale,
        -74 * scale,
        74 * scale,
        rng.range(9, 16) * scale,
        rng.range(0.06, 0.11),
        rng.range(0, Math.PI * 2)
      );
      paintChannel(pts, seepRad * 1.15, bankRad * 1.15, 31);
      // Optional side tributary branch
      if (rng.next() < 0.72) {
        const branchSide = rng.next() < 0.5 ? 1 : -1;
        const bPts = buildWavePath(
          primaryCrossAng + branchSide * rng.range(0.75, 1.15),
          rng.range(-10, 10) * scale,
          0,
          68 * scale,
          6 * scale,
          0.1,
          1.2
        );
        paintChannel(bPts, seepRad * 0.85, bankRad * 0.85, 73);
      }
      // 2 strategic fords across river flanks
      for (const side of [-34 * scale, 34 * scale]) {
        const mx = cx + crossCos * side;
        const mz = cz + crossSin * side;
        paintFordCrossing(
          mx - perpCos * 8,
          mz - perpSin * 8,
          mx + perpCos * 8,
          mz + perpSin * 8,
          2.3,
          biomes,
          heights,
          moisture,
          walkGrid,
          buildGrid,
          -0.22
        );
      }
    } else if (archetype === 'twin_braided') {
      const off = rng.range(16, 24) * scale;
      const ptsA = buildWavePath(primaryCrossAng, -off, -74 * scale, 74 * scale, 9 * scale, 0.08, 0.4);
      const ptsB = buildWavePath(primaryCrossAng, off, -74 * scale, 74 * scale, 9 * scale, 0.08, 2.8);
      paintChannel(ptsA, seepRad, bankRad, 41);
      paintChannel(ptsB, seepRad, bankRad, 67);
      // Elevated central contested island between the twin canals
      paintTerracedPlateau(
        cx,
        cz,
        Math.round(13 * scale),
        Math.round(13 * scale),
        baseHeight + 0.65,
        biomes,
        heights,
        walkGrid,
        buildGrid,
        mixedSeed + 99,
        spawns,
        {},
        MAP_SIZE
      );
    } else if (archetype === 'delta_forks') {
      const branches = players === 2 ? 4 : players;
      const forkAmp = symRng.range(5, 9) * scale;
      const forkPhase = symRng.range(0, Math.PI * 2);
      for (let i = 0; i < branches; i++) {
        const ang = bisectorAng + (i / branches) * Math.PI * 2;
        const pts = buildWavePath(ang, 0, 10 * scale, 72 * scale, forkAmp, 0.1, forkPhase);
        paintChannel(pts, seepRad * 0.95, bankRad * 0.95, 101 + i * 29);
      }
      paintWaterBay(cx, cz, 12 * scale, 12 * scale, biomes, heights, moisture, walkGrid, buildGrid, mixedSeed + 17);
    } else if (archetype === 'serpentine_canyon') {
      const pts = buildWavePath(primaryCrossAng, 0, -76 * scale, 76 * scale, 15 * scale, 0.09, rng.range(0, 6.28));
      paintChannel(pts, seepRad * 1.1, bankRad * 1.2, 53);
      // Symmetric canyon ridge mesas along spawn bisectors away from spawns
      const canyonRad = symRng.range(22, 30) * scale;
      const canyonMesaR = symRng.range(5.5, 7.5) * scale;
      for (let i = 0; i < players; i++) {
        const ang = bisectorAng + (i / players) * Math.PI * 2;
        paintCliffMesa(
          cx + Math.cos(ang) * canyonRad,
          cz + Math.sin(ang) * canyonRad,
          canyonMesaR,
          2.35,
          biomes,
          heights,
          walkGrid,
          buildGrid,
          mixedSeed + 200 + i * 29,
          spawns
        );
      }
    } else if (archetype === 'central_lake') {
      const rx = rng.range(24, 34) * scale;
      const rz = rng.range(22, 32) * scale;
      if (useBlueHydro) {
        paintWaterBay(cx, cz, rx, rz, biomes, heights, moisture, walkGrid, buildGrid, mixedSeed + 83);
      } else {
        for (let tz = 0; tz < MAP_SIZE; tz++) {
          for (let tx = 0; tx < MAP_SIZE; tx++) {
            const idx = tz * MAP_SIZE + tx;
            const warp = (fbm2D(tx * 0.055, tz * 0.055, mixedSeed + 83) - 0.5) * 9 * scale;
            const dNorm = Math.hypot((tx - cx) / rx, (tz - cz) / rz) * ((rx + rz) * 0.5) + warp;
            if (dNorm < (rx + rz) * 0.44) {
              biomes[idx] = BIOME.SEEP;
              heights[idx] = -0.84;
              moisture[idx] = 1.0;
              walkGrid[idx] = 0;
              buildGrid[idx] = 0;
            } else if (dNorm < (rx + rz) * 0.54) {
              biomes[idx] = BIOME.MARSH;
              heights[idx] = -0.2;
              moisture[idx] = 0.85;
              buildGrid[idx] = 0;
            }
          }
        }
      }
      // Feeders draining into opposite lake rims
      const feederAng = primaryCrossAng + rng.range(-0.3, 0.3);
      paintChannel(
        buildWavePath(feederAng, 0, -76 * scale, -18 * scale, 8 * scale, 0.09, 0.7),
        seepRad * 0.9,
        bankRad * 0.9,
        121
      );
      paintChannel(
        buildWavePath(feederAng, 0, 18 * scale, 76 * scale, 8 * scale, 0.09, 2.3),
        seepRad * 0.9,
        bankRad * 0.9,
        137
      );
    } else {
      // cross_streams: intersecting channels (1 water cooling canal + 1 acid seep stream)
      const ang1 = primaryCrossAng;
      const ang2 = primaryCrossAng + Math.PI * 0.5 + rng.range(-0.25, 0.25);
      paintChannel(
        buildWavePath(ang1, rng.range(-6, 6) * scale, -76 * scale, 76 * scale, 9 * scale, 0.08, 0.5),
        seepRad,
        bankRad,
        151,
        'water'
      );
      paintChannel(
        buildWavePath(ang2, rng.range(-6, 6) * scale, -76 * scale, 76 * scale, 9 * scale, 0.08, 2.1),
        seepRad,
        bankRad,
        173,
        'seep'
      );
    }
  } else if (waterLevel === 'islands') {
    const seaBiome = useBlueHydro ? BIOME.WATER : BIOME.SEEP;
    // Flood sea outside spawns and island hubs
    for (let tz = 0; tz < MAP_SIZE; tz++) {
      for (let tx = 0; tx < MAP_SIZE; tx++) {
        const idx = tz * MAP_SIZE + tx;
        const dSpawn = minDistToSpawns(tx, tz, spawns);
        if (dSpawn < 18 * scale) continue;
        biomes[idx] = seaBiome;
        heights[idx] = -0.82;
        moisture[idx] = 1.0;
        walkGrid[idx] = 0;
        buildGrid[idx] = 0;
      }
    }
    const islands = [];
    for (const s of spawns) islands.push({ x: s.tx, z: s.tz, r: 21 * scale });
    if (archetype === 'archipelago') {
      islands.push({ x: cx, z: cz, r: (players <= 3 ? 16.5 : 16.0) * scale });
      const ringCount = players <= 3 ? 6 : players;
      const ringRad = symRng.range(35, 47) * scale;
      const ringR = (ringCount >= 6 ? symRng.range(12.2, 14.8) : symRng.range(12.8, 15.6)) * scale;
      for (let i = 0; i < ringCount; i++) {
        const ang = bisectorAng + (i / ringCount) * Math.PI * 2;
        islands.push({
          x: clamp(cx + Math.cos(ang) * ringRad, 22, MAP_SIZE - 23),
          z: clamp(cz + Math.sin(ang) * ringRad, 22, MAP_SIZE - 23),
          r: ringR,
        });
      }
    } else if (archetype === 'atoll_ring') {
      islands.push({ x: cx, z: cz, r: 18 * scale });
      const atollCount = players === 4 ? 8 : 6;
      const atollR =
        (atollCount === 8 ? symRng.range(9.5, 11.8) : players === 6 ? symRng.range(13.0, 15.0) : symRng.range(12, 15)) *
        scale;
      const atollRad = (atollCount === 8 ? 46 : 42) * scale;
      const atollOff = players === 4 ? bisectorAng : baseAngleRad + 0.52;
      for (let i = 0; i < atollCount; i++) {
        const ang = (i / atollCount) * Math.PI * 2 + atollOff;
        islands.push({
          x: clamp(cx + Math.cos(ang) * atollRad, 20, MAP_SIZE - 21),
          z: clamp(cz + Math.sin(ang) * atollRad, 20, MAP_SIZE - 21),
          r: atollR,
        });
      }
    } else {
      // split_continents: 2 opposing mainlands flanking a sea channel
      const cOff = 38 * scale;
      islands.push({ x: cx + perpCos * cOff, z: cz + perpSin * cOff, r: 44 * scale });
      islands.push({ x: cx - perpCos * cOff, z: cz - perpSin * cOff, r: 44 * scale });
      islands.push({ x: cx + crossCos * 34 * scale, z: cz + crossSin * 34 * scale, r: 13 * scale });
      islands.push({ x: cx - crossCos * 34 * scale, z: cz - crossSin * 34 * scale, r: 13 * scale });
    }
    for (const isl of islands) {
      const minX = Math.max(2, Math.floor(isl.x - isl.r - 8));
      const maxX = Math.min(MAP_SIZE - 3, Math.ceil(isl.x + isl.r + 8));
      const minZ = Math.max(2, Math.floor(isl.z - isl.r - 8));
      const maxZ = Math.min(MAP_SIZE - 3, Math.ceil(isl.z + isl.r + 8));
      for (let tz = minZ; tz <= maxZ; tz++) {
        for (let tx = minX; tx <= maxX; tx++) {
          const idx = tz * MAP_SIZE + tx;
          const warp = (fbm2D(tx * 0.06, tz * 0.06, mixedSeed + 211) - 0.5) * 7.5;
          const d = Math.hypot(tx - isl.x, tz - isl.z) + warp;
          if (d <= isl.r) {
            biomes[idx] = BIOME.DIRT;
            heights[idx] = Math.max(0.24, baseHeight + (1.0 - d / Math.max(1, isl.r)) * 0.26);
            moisture[idx] = 0.24;
            walkGrid[idx] = 1;
            buildGrid[idx] = 1;
          } else if (d <= isl.r + 3.8 && biomes[idx] === seaBiome) {
            biomes[idx] = BIOME.MARSH;
            heights[idx] = -0.14;
            moisture[idx] = 0.72;
            walkGrid[idx] = 1;
            buildGrid[idx] = 0;
          }
        }
      }
    }
    // Shallow fords linking neighbor islands
    for (let i = 0; i < spawns.length; i++) {
      const s = spawns[i];
      paintFordCrossing(s.tx, s.tz, cx, cz, 2.5, biomes, heights, moisture, walkGrid, buildGrid, -0.18);
    }
  } else {
    // Dry land: distinct highland / ridge / terrace formations
    if (archetype === 'highland_mesas' || archetype === 'urban_tiered') {
      const hasCenterPlat = symRng.next() < 0.45;
      const ringCount = players;
      const ringRad = (players >= 6 ? symRng.range(24, 38) : symRng.range(28, 44)) * scale;
      const rx = Math.round((players >= 6 ? symRng.range(8, 11) : symRng.range(10, 13.5)) * scale);
      const rz = rx;
      if (hasCenterPlat) {
        const cr = Math.round(symRng.range(10, 13) * scale);
        paintTerracedPlateau(
          cx,
          cz,
          cr,
          cr,
          1.85,
          biomes,
          heights,
          walkGrid,
          buildGrid,
          mixedSeed + 41,
          spawns,
          { minSpawnDist: 14.5 },
          MAP_SIZE
        );
        for (let i = 0; i < players; i++) {
          const ang = bisectorAng + (i / players) * Math.PI * 2;
          const ux = Math.cos(ang);
          const uz = Math.sin(ang);
          paintSwitchbackRamp(
            [
              [Math.round(cx + ux * (cr + 4)), Math.round(cz + uz * (cr + 4))],
              [Math.round(cx + ux * (cr - 3)), Math.round(cz + uz * (cr - 3))],
            ],
            2.1,
            baseHeight,
            1.85,
            biomes,
            heights,
            walkGrid,
            buildGrid,
            MAP_SIZE
          );
        }
      }
      for (let i = 0; i < ringCount; i++) {
        const ang = bisectorAng + (i / ringCount) * Math.PI * 2;
        const px = Math.round(cx + Math.cos(ang) * ringRad);
        const pz = Math.round(cz + Math.sin(ang) * ringRad);
        paintTerracedPlateau(
          px,
          pz,
          rx,
          rz,
          1.85,
          biomes,
          heights,
          walkGrid,
          buildGrid,
          mixedSeed + 41 + i * 19,
          spawns,
          { minSpawnDist: 14.5 },
          MAP_SIZE
        );
        const ux = Math.cos(ang);
        const uz = Math.sin(ang);
        paintSwitchbackRamp(
          [
            [Math.round(px - ux * (rx + 4)), Math.round(pz - uz * (rz + 4))],
            [Math.round(px - ux * (rx - 3)), Math.round(pz - uz * (rz - 3))],
          ],
          2.1,
          baseHeight,
          1.85,
          biomes,
          heights,
          walkGrid,
          buildGrid,
          MAP_SIZE
        );
        paintSwitchbackRamp(
          [
            [Math.round(px + ux * (rx + 4)), Math.round(pz + uz * (rz + 4))],
            [Math.round(px + ux * (rx - 3)), Math.round(pz + uz * (rz - 3))],
          ],
          2.1,
          baseHeight,
          1.85,
          biomes,
          heights,
          walkGrid,
          buildGrid,
          MAP_SIZE
        );
      }
    } else if (archetype === 'twin_ridges') {
      const ridgeRad = symRng.range(24, 34) * scale;
      const ridgeMesaR = symRng.range(6.0, 8.2) * scale;
      const ridgeH = symRng.range(2.1, 2.75);
      for (let i = 0; i < players; i++) {
        const ang = bisectorAng + (i / players) * Math.PI * 2;
        paintCliffMesa(
          cx + Math.cos(ang) * ridgeRad,
          cz + Math.sin(ang) * ridgeRad,
          ridgeMesaR,
          ridgeH,
          biomes,
          heights,
          walkGrid,
          buildGrid,
          mixedSeed + (i + 4) * 23,
          spawns
        );
      }
    }
  }

  // 3. Varied cliff mesas shaped by theme & seed (rotationally symmetric per spawn sector; skip
  // river-crossed megacity and already-terraced archetypes so dry city riverbanks stay open).
  const mesaRingCount =
    waterLevel === 'islands' ||
    archetype === 'highland_mesas' ||
    archetype === 'urban_tiered' ||
    (theme === 'megacity' && waterLevel === 'rivers')
      ? 0
      : players >= 6
        ? 1
        : symRng.int(1, theme === 'wasteland' || theme === 'voltaic_caldera' ? 2 : 1);
  for (let r = 0; r < mesaRingCount; r++) {
    const sectorSpan = (Math.PI * 2) / players;
    const bisectorClear = players >= 6;
    const angOff = (bisectorClear ? symRng.range(0.38, 0.62) : symRng.range(0.22, 0.78)) * sectorSpan;
    const rad = (bisectorClear ? symRng.range(24, 44) : symRng.range(28, 52)) * scale;
    const mr = symRng.range(3.4, 5.2) * scale;
    const mh = theme === 'voltaic_caldera' ? 2.55 : 2.15;
    for (let i = 0; i < players; i++) {
      const ang = baseAngleRad + angOff + i * sectorSpan;
      paintCliffMesa(
        cx + Math.cos(ang) * rad,
        cz + Math.sin(ang) * rad,
        mr,
        mh,
        biomes,
        heights,
        walkGrid,
        buildGrid,
        mixedSeed + 300 + r * 97 + i * 29,
        spawns,
        MAP_SIZE,
        true
      );
    }
  }

  // 4. Road network topology (4 distinct styles per seed!)
  const roadTopology = pick(['radial_hub', 'orthogonal_grid', 'twin_highways', 'beltway_loop']);
  const roadH = waterLevel === 'islands' ? 0.24 : 0.16;
  const spokeHalfW = waterLevel === 'dry' ? 1.25 : 1.45;
  let procGridLines = [];
  if (roadTopology === 'radial_hub') {
    paintSpawnSpokesAndRing(
      spawns,
      spokeHalfW,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      roadH,
      2.4 * scale,
      MAP_SIZE,
      true
    );
    paintRingRoad(
      cx,
      cz,
      Math.round(rng.range(26, 36) * scale),
      1.2,
      28,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      roadH,
      MAP_SIZE,
      true
    );
    procGridLines = theme === 'megacity' ? [44, 148] : [];
  } else if (roadTopology === 'orthogonal_grid') {
    paintSpawnSpokesAndRing(spawns, 1.15, biomes, heights, walkGrid, buildGrid, roadH, 0, MAP_SIZE, true);
    procGridLines = theme === 'megacity' ? [34, 68, 124, 158] : [40, 96, 152];
  } else if (roadTopology === 'twin_highways') {
    const hwOff = rng.range(18, 28) * scale;
    for (const side of [-hwOff, hwOff]) {
      paintAsphaltPolyline(
        [
          [
            clamp(Math.round(cx - perpCos * 68 * scale + crossCos * side), 8, MAP_SIZE - 9),
            clamp(Math.round(cz - perpSin * 68 * scale + crossSin * side), 8, MAP_SIZE - 9),
          ],
          [
            clamp(Math.round(cx + perpCos * 68 * scale + crossCos * side), 8, MAP_SIZE - 9),
            clamp(Math.round(cz + perpSin * 68 * scale + crossSin * side), 8, MAP_SIZE - 9),
          ],
        ],
        1.35,
        biomes,
        heights,
        walkGrid,
        buildGrid,
        roadH,
        MAP_SIZE,
        true
      );
    }
    for (const sp of spawns) {
      paintAsphaltPolyline(
        [
          [sp.tx, sp.tz],
          [cx, cz],
        ],
        1.25,
        biomes,
        heights,
        walkGrid,
        buildGrid,
        roadH,
        MAP_SIZE,
        true
      );
    }
    procGridLines = theme === 'megacity' ? [56, 136] : [];
  } else {
    // beltway_loop
    paintRingRoad(
      cx,
      cz,
      Math.round(rng.range(38, 48) * scale),
      1.35,
      32,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      roadH,
      MAP_SIZE,
      true
    );
    for (const s of spawns) {
      const ang = Math.atan2(s.tz - cz, s.tx - cx);
      const joinX = Math.round(cx + Math.cos(ang) * 42 * scale);
      const joinZ = Math.round(cz + Math.sin(ang) * 42 * scale);
      paintAsphaltPolyline(
        [
          [s.tx, s.tz],
          [joinX, joinZ],
        ],
        1.25,
        biomes,
        heights,
        walkGrid,
        buildGrid,
        roadH,
        MAP_SIZE,
        true
      );
    }
    procGridLines = theme === 'megacity' ? [30, 96, 162] : [];
  }

  // 5. Widely scattered Seep Nodes & Salvage Relays (Poisson-stratified across whole sector)
  const voltaicRatio = theme === 'voltaic_caldera' ? 1.0 : theme === 'megacity' ? 0.55 : 0.45;
  const totalSeepCount = (resources === 'abundant' ? 10 : resources === 'scarce' ? 6 : 8) + (players >= 4 ? 2 : 0);
  const scatterSeedRng = new SeededRNG((mixedSeed ^ 0x6d2b79f5) >>> 0);
  const scatteredSeeps = scatterSectorPoints({
    rng: scatterSeedRng,
    count: totalSeepCount,
    spawns,
    walkGrid,
    biomes,
    heights,
    minPeerDist: 28,
    minSpawnDist: 23,
    avoidMarsh: waterLevel !== 'islands',
    gridSize: MAP_SIZE,
  });
  for (let i = 0; i < scatteredSeeps.length; i++) {
    const pt = scatteredSeeps[i];
    const isVoltaic = scatterSeedRng.next() < voltaicRatio;
    seepNodes.push({ tx: pt.tx, tz: pt.tz, variant: isVoltaic ? 2 : 1, reserve: 850, maxReserve: 850 });
  }
  if (seepNodes.length === 0) {
    seepNodes.push({
      tx: clamp(Math.round(cx), 12, MAP_SIZE - 13),
      tz: clamp(Math.round(cz), 12, MAP_SIZE - 13),
      variant: 2,
      reserve: 850,
      maxReserve: 850,
    });
  }

  const salvageCount = resSpec.salvageCount;
  const scatteredSalvage = scatterSectorPoints({
    rng: scatterSeedRng,
    count: salvageCount,
    spawns,
    walkGrid,
    biomes,
    heights,
    avoidPoints: seepNodes.map((n) => ({ tx: n.tx, tz: n.tz, r: 8 })),
    minPeerDist: 38,
    minSpawnDist: 25,
    avoidMarsh: true,
    gridSize: MAP_SIZE,
  });
  for (let i = 0; i < scatteredSalvage.length; i++) {
    salvageNodes.push({ tx: scatteredSalvage[i].tx, tz: scatteredSalvage[i].tz });
  }

  const starterClusters = computeStarterClusters(spawns);

  // District-first planning: zone districts BEFORE highway routing and bridges
  const districtRng = new SeededRNG((mixedSeed ^ 0x4b1d2e3f) >>> 0);
  const urbanDistricts = generateUrbanDistricts(
    { biomes, walkGrid, moisture, spawns, salvageNodes, theme },
    districtRng,
    densityMult
  );

  // Stamp base pads before routing so temporary river/cliff noise inside spawn zones never rejects highway crossings
  stampBaseZones(spawns, biomes, heights, walkGrid, buildGrid, moisture, baseHeight);

  // The road block: highways, street grids, base pads, relay pads, crystal pockets and connectivity.
  const runRoadBlock = (): HighwayRouterResult => {
    const highwayPlan = routeInterCityHighways({
      biomes,
      heights,
      walkGrid,
      buildGrid,
      moisture,
      spawns,
      districts: urbanDistricts,
      seepNodes,
      salvageNodes,
      starterClusters,
      roadHeight: waterLevel === 'islands' ? 0.24 : 0.16,
      seed: mixedSeed,
    });

    if (roadTopology === 'orthogonal_grid' || procGridLines.length > 0) {
      paintDistrictStreetGrids(
        biomes,
        heights,
        walkGrid,
        buildGrid,
        spawns,
        urbanDistricts,
        seepNodes,
        salvageNodes,
        starterClusters,
        false
      );
    }
    cleanAsphaltArtifacts(biomes, walkGrid, MAP_SIZE);
    stampBaseZones(spawns, biomes, heights, walkGrid, buildGrid, moisture, baseHeight);

    for (let i = 0; i < salvageNodes.length; i++) {
      stampSalvagePad(salvageNodes[i], biomes, heights, walkGrid, buildGrid);
    }

    for (const c of starterClusters) {
      ensureCrystalPocketWalkable(c.tx, c.tz, 4.8 * scale, biomes, heights, walkGrid, buildGrid, spawns, 0.16);
    }
    for (const node of seepNodes) {
      ensureCrystalPocketWalkable(node.tx, node.tz, 4.2 * scale, biomes, heights, walkGrid, buildGrid, spawns, 0.16);
    }

    ensureMapConnectivity({
      spawns,
      biomes,
      walkGrid,
      buildGrid,
      heights,
      moisture,
      size: MAP_SIZE,
      autoBridges: highwayPlan.autoBridges,
      tunnels: highwayPlan.tunnels,
    });
    return highwayPlan;
  };

  // Phase 2b (#64): the relays move onto contested ground before the road network registers them (see
  // generateMap): a dry run of the road stage gives the walk distances, then the terrain is put back; a
  // relay its own pad and roads pushed out of the band is picked again and the road stage runs again
  // (up to RELAY_REPICK_ROUNDS times).
  const roadTerrain = { biomes, heights, walkGrid, buildGrid, moisture };
  const contestedRelays = spawns.length >= 2 && salvageNodes.length > 0;
  const restoreRoadTerrain = contestedRelays ? snapshotRoadTerrain(roadTerrain) : null;
  const runRoadStage = (): HighwayRouterResult => {
    const plan = runRoadBlock();
    cleanAsphaltArtifacts(biomes, walkGrid, MAP_SIZE);
    connectBasePadsToRoads(
      biomes,
      heights,
      walkGrid,
      buildGrid,
      spawns,
      false,
      MAP_SIZE,
      starterClusters,
      seepNodes,
      salvageNodes
    );
    return plan;
  };
  const pickRelays = (
    plan: HighwayRouterResult,
    repick?: number[],
    avoid?: TilePoint[],
    spawnCosts?: readonly Int32Array[]
  ): void =>
    placeContestedSalvageNodes({
      salvageNodes,
      spawns,
      biomes,
      heights,
      walkGrid,
      seepNodes,
      starterClusters,
      urbanDistricts,
      autoBridges: plan.autoBridges,
      repick,
      avoid,
      spawnCosts,
    });
  if (contestedRelays) {
    pickRelays(runRoadStage());
    restoreRoadTerrain?.();
  }
  let highwayPlan = runRoadStage();
  const triedRelays: TilePoint[] = [];
  if (contestedRelays) {
    for (let round = 0; round < RELAY_REPICK_ROUNDS; round++) {
      const { outside, costs } = relaysOutsideContestedBandWithCosts(salvageNodes, spawns, roadTerrain);
      if (outside.length === 0) break;
      for (const i of outside) triedRelays.push({ tx: salvageNodes[i].tx, tz: salvageNodes[i].tz });
      pickRelays(highwayPlan, outside, triedRelays, costs ?? undefined);
      restoreRoadTerrain?.();
      highwayPlan = runRoadStage();
    }
  }

  const cornerHeights = buildCornerHeights(heights);
  const baseCornerHeights = new Float32Array(cornerHeights);
  const craterDepth = new Float32Array(N);
  const graphOnly = !!procOpts.graphOnly;
  const previewOnly = graphOnly || !!procOpts.previewOnly;
  const mapTheme = resolveMapTheme('procedural', theme);

  const map = createMapObject({
    mapgenVersion: MAPGEN_VERSION,
    id: 'procedural',
    seed,
    theme,
    mapTheme,
    isProcedural: true,
    expansion: false,
    terrainFeatures: {},
    forceNight: Boolean(mapTheme.sky.lockNight),
    neonRain: Boolean(mapTheme.sky.weatherBias === 'neon_rain'),
    ionStormBias: mapTheme.sky.ionStormBias ?? null,
    proceduralConfig: {
      players,
      theme,
      resources,
      urbanDensity,
      waterLevel,
      seed,
      archetype,
      archetypeLabel,
      spawnLayout,
      roadTopology,
    },
    size: MAP_SIZE,
    tileSize: TILE_SIZE,
    worldSize: WORLD_SIZE,
    heights,
    cornerHeights,
    baseCornerHeights,
    craterDepth,
    biomes,
    moisture,
    walkGrid,
    buildGrid,
    tiles: biomes,
    seepNodes,
    seeps: seepNodes,
    salvageNodes,
    initialCrystals,
    props,
    urbanDistricts,
    tunnels: highwayPlan.tunnels,
    edgePortals: highwayPlan.edgePortals,
    worldGraph: highwayPlan.worldGraph,
    spawns,
  });

  // Seed initial crystals scaled by resources
  const used = new Set<number>();
  const seedRelayUsedTiles = (): void => {
    used.clear();
    for (const s of salvageNodes) {
      for (let dz = -2; dz <= 2; dz++) {
        for (let dx = -2; dx <= 2; dx++) {
          used.add((s.tz + dz) * MAP_SIZE + (s.tx + dx));
        }
      }
    }
  };
  seedRelayUsedTiles();

  // Road stage: bridges, viaducts, the one road cleanup pass, the severed overpass and resource tracks, before any
  // crystal, anchor or prop is placed. Corner heights follow the final road terrain.
  const trackCounter = { expansions: 0 };
  const runFinalRoadStage = (): void => {
    trackCounter.expansions = 0;
    finalizeRoadStage(map, {
      trackCounter,
      usedTiles: used,
      hints: { autoBridges: highwayPlan.autoBridges },
      districts: urbanDistricts,
      salvageNodes,
      starterClusters,
      seepNodes,
      preserveElevation: false,
    });
  };
  runFinalRoadStage();
  if (contestedRelays) {
    for (let round = 0; round < RELAY_REPICK_ROUNDS; round++) {
      const { outside, costs } = relaysOutsideContestedBandWithCosts(salvageNodes, spawns, roadTerrain);
      if (outside.length === 0) break;
      for (const i of outside) triedRelays.push({ tx: salvageNodes[i].tx, tz: salvageNodes[i].tz });
      pickRelays(highwayPlan, outside, triedRelays, costs ?? undefined);
      restoreRoadTerrain?.();
      delete map.severedOverpass;
      highwayPlan = runRoadStage();
      map.tunnels = highwayPlan.tunnels;
      map.edgePortals = highwayPlan.edgePortals;
      map.worldGraph = highwayPlan.worldGraph;
      seedRelayUsedTiles();
      runFinalRoadStage();
    }
  }
  map.cornerHeights.set(buildCornerHeights(heights));
  map.baseCornerHeights.set(map.cornerHeights);

  let sceneStats = { sceneExpansions: 0, utilityExpansions: 0 };
  let propStats = { placementAttempts: 0, propsPlaced: 0 };
  if (!graphOnly) {
    const starterRad = clamp(2.8 * Math.sqrt(resSpec.crystalMult), 2.5, 3.2);
    const starterTiles = resources === 'scarce' ? 10 : resources === 'abundant' ? 14 : resources === 'rich' ? 13 : 12;
    const starterAmt = Math.round(clamp(82 * Math.pow(resSpec.crystalMult, 0.2), 74, 88));
    for (const c of starterClusters) {
      seedCluster(initialCrystals, used, map, c.tx, c.tz, starterRad, 1, starterAmt, rng, {
        targetTiles: starterTiles,
      });
    }

    const seepTiles = resources === 'scarce' ? 14 : resources === 'abundant' ? 19 : resources === 'rich' ? 17 : 16;
    for (const node of seepNodes) {
      const nodeVariant = node.variant ?? 0;
      const baseRad = nodeVariant === 2 ? 3.2 : 3.0;
      const rad = clamp(baseRad * Math.sqrt(resSpec.crystalMult), 2.8, 3.4);
      const baseAmt = Math.round(clamp((nodeVariant === 2 ? 80 : 76) * Math.pow(resSpec.crystalMult, 0.2), 70, 90));
      const nodeVar = nodeVariant >= 2 ? nodeVariant : 2;
      seedCluster(initialCrystals, used, map, node.tx, node.tz, rad, nodeVar, baseAmt, rng, {
        targetTiles: seepTiles,
        starfireCore: nodeVariant >= 2 ? 2 : 1,
      });
    }

    const procScrapCount = resources === 'abundant' || players >= 6 ? 6 : resources === 'rich' || players >= 3 ? 5 : 4;
    populateScrapFields(map, spawns, starterClusters, seepNodes, salvageNodes, used, rng, procScrapCount, trackCounter);

    attachExpansionFeatures(map, rng, used, {
      midAngles,
      autoBridges: highwayPlan.autoBridges,
    });
    // Scene sites (terrain and graph, previews too), then the utility plan with the scene reservations
    // and taps (#45, #48), then scene props on match maps. The preview's terrain and graph match the match map's.
    sceneStats = runSceneStage(map, used, previewOnly);

    propStats = previewOnly
      ? { placementAttempts: 0, propsPlaced: 0 }
      : populateRichProps(map, used, rng, {
          densityMult,
          allowSparseDry: waterLevel === 'dry',
        });
    // Stage 11: Deterministic seeded place names across all worldGraph places & sceneSites
    assignSeededPlaceNames(map, seed);
    // Stage 12: a warning row beside each hazard still without a board (#100); no random numbers.
    if (!previewOnly) placeHazardWarningBoards(map, used);
    // Stage 13: cover fields (#112), once every prop stands: fair on the audit's own walk measure.
    if (!previewOnly)
      emitCoverFields(map, (hosts) => measureSpawnWalkToPoints(map, hosts), COVER_FIELD_FAIRNESS_TOLERANCE);
  } else {
    assignSeededPlaceNames(map, seed);
  }

  map.generationMetrics = {
    routerNodeExpansions: highwayPlan.routerNodeExpansions,
    placementAttempts: propStats.placementAttempts,
    propsPlaced: map.props.length,
    networkNodeExpansions: highwayPlan.networkNodeExpansions,
    utilityNodeExpansions: highwayPlan.utilityNodeExpansions + sceneStats.utilityExpansions,
    sceneNodeExpansions: sceneStats.sceneExpansions,
    trackNodeExpansions: trackCounter.expansions,
  };

  return map;
}
