import { MAP_SIZE } from '../../../engine/math.js';
import { chapterPlans, homePlans, localModelId } from './districtPlans.js';
import { SURVEY_GRID_COORDS, type CampaignCommandId } from '../../campaign/types.js';
import { BIOME, hash2D } from '../constants.js';
import type { CampaignDressingContext, CampaignDressingProfileId } from './dressing.js';

interface BlockPlan {
  profileId: CampaignDressingProfileId;
  occupiedTile: Uint8Array;
  roadCoreMask: Uint8Array;
  bridgeAndCrossingMask: Uint8Array;
  resourceKeepout: Uint8Array;
  place(type: string, tx: number, tz: number, yaw: number, scale: number, outer: boolean): void;
}

const blocks = {
  ironbloom: [
    'worksBellowsHall',
    'worksRollingMill',
    'worksLadleYard',
    'worksCoalKiln',
    'alleySoupKitchen',
    'alleyWashCourt',
    'industrialFlareStack',
    'worksSunBelly',
  ],
  glassbone: [
    'tramHotel',
    'latePharmacy',
    'alleyWeaveMill',
    'alleyDyeHouse',
    'clinicTerraces',
    'alleyRecordStall',
    'ramenArcade',
    'worksMemorySpine',
  ],
  chitin: [
    'frontierBroodBeds',
    'frontierQueenCell',
    'frontierSapHouse',
    'frontierPrismVault',
    'reclaimSporeLab',
    'slateFans',
    'rockSpire',
    'estateTideLab',
  ],
  aurelia: [
    'spArtNouveauHall',
    'spConservatoryDome',
    'spMarketPavilion',
    'spSeedLibrary',
    'estateCanalVilla',
    'estateSunDeck',
    'spTransitPavilion',
    'estateGlassManor',
  ],
  rustborn: [
    'axleServiceBay',
    'chargeGarage',
    'weighbridgeShack',
    'cometMotorLodge',
    'sundownCantina',
    'worksPitLift',
    'worksTireStop',
    'reclaimHalftrackCafe',
  ],
  joint_yard: [
    'worksRollingMill',
    'latePharmacy',
    'tramHotel',
    'spArtNouveauHall',
    'axleServiceBay',
    'frontierPrismVault',
    'worksBellowsHall',
    'gantryCrane',
  ],
} as const;

// The skyline follows the occupied blocks, not the order of a whole-map scan.
// Leave an apron around exits, including the public roads across the rim.
export function buildDistrictBlocks(ctx: CampaignDressingContext, plan: BlockPlan) {
  const {
    spec,
    seed,
    playBounds: b,
    cells,
    spawns,
    targets,
    walkGrid,
    buildGrid,
    biomes,
    heights,
    offstageRibbonMask,
    starterBase,
  } = ctx;
  const { profileId, occupiedTile, roadCoreMask, bridgeAndCrossingMask, resourceKeepout, place } = plan;
  const home = spec.id.includes('home');
  if (!home && !spec.missionId && profileId !== 'joint_yard') return;
  const palette = blocks[profileId];
  const command = (spec.homeVisitId ?? spec.missionId)?.split('-')[0] as CampaignCommandId | undefined;
  const skyline = command && homePlans[command]?.skyline;
  const roll = (x: number, z: number, i: number) => hash2D(x, z, seed + 13021 + i);
  const local = (n: number) => palette[n % palette.length];
  const lots: { x: number; z: number; r: number }[] = [];
  const reserve = (x: number, z: number, r: number) => {
    lots.push({ x, z, r });
    for (let k = -r; k <= r; k++) for (let j = -r; j <= r; j++) occupiedTile[(z + k) * MAP_SIZE + x + j] = 1;
  };
  for (const side of [-1, 1]) {
    for (let i = 0; i < 2; i++) {
      const start = i ? b.minTx : b.minTz,
        end = i ? b.maxTx : b.maxTz;
      const outside = i ? (side < 0 ? b.minTz : b.maxTz) : side < 0 ? b.minTx : b.maxTx;
      for (let t = start + 3; t < end - 1; t += home ? 5 : 7) {
        const d = outside + side * 4;
        const x = i ? t : d,
          z = i ? d : t,
          cell = z * MAP_SIZE + x;
        if (
          x < 3 ||
          x >= MAP_SIZE - 3 ||
          z < 3 ||
          z >= MAP_SIZE - 3 ||
          biomes[cell] === BIOME.WATER ||
          offstageRibbonMask[cell] ||
          offstageRibbonMask[cell + 1] ||
          offstageRibbonMask[cell - 1] ||
          offstageRibbonMask[cell + MAP_SIZE] ||
          offstageRibbonMask[cell - MAP_SIZE]
        )
          continue;
        const rear = i ? side < 0 : side > 0;
        const size = (rear ? 1.55 : 0.88) + roll(x, z, 9) * 0.41;
        const pick = roll(x, z, 8);
        let building: string = local(Math.floor(pick * 8)),
          scale = size;
        if (command && skyline) {
          // Taller spires along the far bank. Lower arcades keep the near
          // perimeter transparent to the command camera.
          const key = rear
            ? pick < 0.22
              ? 'crown'
              : pick < 0.58
                ? 'tower'
                : 'block'
            : pick < 0.38
              ? 'corner'
              : 'arcade';
          building = 'campaign_tower_' + command + '_' + key;
          scale = (rear ? (home ? 0.94 : 1.12) : 0.83) + roll(x, z, 11) * 0.24;
          if (pick > 0.73) {
            building = localModelId(command, true, skyline[Math.floor(roll(x, z, 44) * skyline.length)]);
            scale = rear ? 1.04 : 0.74;
          }
        }
        place(building, x, z, i ? (side < 0 ? 0 : Math.PI) : -side * Math.PI * 0.5, scale, true);
        reserve(x, z, 2);
      }
    }
  }

  // Large open-span landmark immediately behind the arrival court, aligned
  // with its lane. Keep the units and the exit in front of the structure.
  const arrival = spawns.find((s) => s.team === 0) ?? cells.C3.center;
  if (home) {
    const expanded = !!spec.homeVisitId;
    const setback = expanded ? 6 : 4;
    const x = arrival.tx + setback,
      z = arrival.tz - setback;
    place('campaign_home_' + profileId, x, z, -Math.PI / 4, expanded ? 2.32 : 1.16, false);
    if (expanded) {
      // Reserve the rotated envelope of the public hall and its overhangs.
      // The center stays open to traffic underneath the raised entrance.
      const halfWidth = profileId === 'chitin' ? 13 : 11;
      for (let dz = -15; dz <= 15; dz++)
        for (let dx = -15; dx <= 15; dx++) {
          if (Math.abs(dx + dz) <= halfWidth * Math.SQRT2 && Math.abs(dx - dz) <= 7 * Math.SQRT2)
            occupiedTile[(z + dz) * MAP_SIZE + x + dx] = 1;
        }
    } else reserve(x, z, 4);
    const apron = expanded ? 3 : 1;
    place('campaign_court_' + profileId, x - apron, z + apron, -Math.PI / 4, expanded ? 1.16 : 1, false);
    for (const side of [-1, 1]) {
      const flank = side * (expanded ? 10 : 5),
        front = expanded ? 4 : 2;
      const sx = x + flank - front,
        sz = z + flank + front;
      place('campaign_wing_' + profileId, sx, sz, -Math.PI / 4 - side * 0.45, expanded ? 1.51 : 1.29, false);
      reserve(sx, sz, expanded ? 3 : 2);
    }
  }

  // Infill the corners of the blocks, with a continuous two-tile bypass
  // around each foundation. Never stamp roads, bridges or objective centers.
  function lot(x: number, z: number, type: string, size: number, yaw: number, showpiece = false) {
    // The default camera looks north-east. Protect the diagonal sightline
    // from the desk to the first unit, especially between the tenements.
    if (
      home &&
      x <= arrival.tx + 1 &&
      z >= arrival.tz - 1 &&
      Math.abs(x - arrival.tx + z - arrival.tz) < 7 &&
      z - arrival.tz < 12
    )
      return false;
    const radius = showpiece ? 2 : 1;
    const margin = radius + 2,
      idx = z * MAP_SIZE + x;
    if (x < b.minTx + margin || x > b.maxTx - margin || z < b.minTz + margin || z > b.maxTz - margin) return false;
    if (
      starterBase &&
      Math.max(Math.abs(starterBase.anchorTx - x), Math.abs(starterBase.anchorTz - z)) <= (showpiece ? 11 : 14)
    )
      return false;
    if (
      spawns.some((p) => Math.hypot(x - p.tx, z - p.tz) < (home ? 5 : 9)) ||
      targets.some((p) => Math.hypot(x - p.tx, z - p.tz) < 4.6) ||
      lots.some((p) => Math.max(Math.abs(p.x - x), Math.abs(p.z - z)) < p.r + margin + 1)
    )
      return false;
    for (let k = -margin; k <= margin; k++)
      for (let j = -margin; j <= margin; j++) {
        const n = idx + k * MAP_SIZE + j;
        if (!walkGrid[n] || bridgeAndCrossingMask[n]) return false;
        if (Math.abs(k) > radius || Math.abs(j) > radius) continue;
        if (
          occupiedTile[n] ||
          roadCoreMask[n] ||
          resourceKeepout[n] ||
          biomes[n] === BIOME.FORD ||
          biomes[n] === BIOME.RAMP ||
          Math.abs(heights[n] - heights[idx]) > 0.29
        )
          return false;
      }
    reserve(x, z, radius);
    // Make foundations real terrain in both grids. Buildings in these lots
    // cannot be selected, harvested or removed by a passing unit.
    for (let k = -radius; k <= radius; k++)
      for (let j = -radius; j <= radius; j++) {
        const n = idx + k * MAP_SIZE + j;
        walkGrid[n] = 0;
        buildGrid[n] = 0;
      }
    place(type, x, z, yaw, size, false);
    return true;
  }

  // A field yard belongs to the local industry. The command hall and its
  // clock stay in the home district. Keep the same foundations for old saves.
  const chapter = spec.missionId && chapterPlans[spec.missionId];
  if (starterBase && command && chapter) {
    const landmark = localModelId(command, false, chapter.yardLandmark ?? chapter.lots[0]);
    const { anchorTx: x, anchorTz: z } = starterBase;
    const offsets = [
      [12, -12],
      [13, -6],
      [6, -13],
      [-12, -12],
      [12, 12],
      [-13, 6],
      [-6, 13],
    ];
    for (let radius = 12; radius <= 19; radius += 2) {
      for (let d = -radius; d <= radius; d += 2) offsets.push([d, -radius], [radius, d], [-radius, d], [d, radius]);
    }
    for (const [dx, dz] of offsets) {
      if (lot(x + dx, z + dz, landmark, 1.28, Math.atan2(-dx, -dz), true)) break;
    }
  }
  const attractions = home && profileId === 'rustborn' && !/post_m[47]|post_ending/.test(spec.id);
  if (attractions) {
    for (const [coord, type] of [
      ['B5', 'giraffe'],
      ['E5', 'alligator'],
    ] as const) {
      const { tx, tz } = cells[coord].center;
      place('campaign_home_' + type, tx - 3, tz - 3, 0, 1.31, false);
      reserve(tx - 3, tz - 3, 1);
    }
  }

  for (const coord of SURVEY_GRID_COORDS) {
    const { rect, center } = cells[coord];
    const { tx, tz } = center;
    const start = Math.floor(roll(tx, tz, 51) * 4);
    const count = home ? 3 : rect.maxTx - rect.minTx >= 18 ? 3 : 2;
    const corners = [
      [rect.minTx + 1, rect.minTz + 1],
      [rect.maxTx - 1, rect.maxTz - 1],
      [rect.minTx + 1, rect.maxTz - 1],
      [rect.maxTx - 1, rect.minTz + 1],
    ];
    let built = 0;
    for (let j = 0; j < 4 && built < count; j++) {
      const [x, z] = corners[(start + j) % 4];
      const height = home ? 1.25 : 1.05;
      const type =
        starterBase && spec.missionId && roll(x, z, 72) < 0.19
          ? 'campaign_wing_' + (spec.missionId?.split('-')[0] ?? profileId)
          : local(Math.floor(roll(x, z, 92) * 8));
      const yaw = Math.abs(x - tx) > Math.abs(z - tz) ? ((x > tx ? -1 : 1) * Math.PI) / 2 : z > tz ? Math.PI : 0;
      const rise = command && skyline && roll(x, z, 59) < 0.72;
      const corner = x < tx && z > tz ? 'arcade' : x > tx && z < tz ? 'tower' : 'corner';
      const model = rise ? 'campaign_tower_' + command + '_' + corner : type;
      const size = rise ? (corner === 'tower' ? 0.72 : 0.96) + roll(x, z, 71) * 0.1 : height + roll(x, z, 84) * 0.32;
      if (Math.hypot(tx - x, tz - z) > 4 && lot(x, z, model, size, yaw)) built++;
    }
  }
}
