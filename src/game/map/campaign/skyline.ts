import type { CampaignCommandId } from '../../campaign/types.js';
import { hash2D, type MapProp } from '../constants.js';
import type { CampaignDressingContext } from './dressing.js';

// Use the existing skirmish buildings with their original animated sign mounts.
// Each multiplier fits the replacement to the lot already reserved on the map.
type Shop = readonly [name: string, scale: number];
type Quarter = { high: readonly Shop[]; low: readonly Shop[]; signs: readonly Shop[] };
const streets: Record<CampaignCommandId, Quarter> = {
  ironbloom: {
    high: [
      ['skylineCitadel', 1.52],
      ['megaTower', 1.6],
      ['megaplexBlock', 1.79],
      ['skybridgeTwin', 1.61],
      ['commsRelayTower', 1.67],
    ],
    low: [
      ['transitArcade', 1.04],
      ['ramenArcade', 1.42],
      ['neonShantyStack', 1.58],
      ['serverVault', 1.39],
      ['neonFuelDepot', 1.42],
    ],
    signs: [
      ['cantileverSignMast', 1.6],
      ['neonBillboardStack', 1.52],
      ['holoBillboard', 1.32],
      ['vertSignTower', 1.02],
    ],
  },
  glassbone: {
    high: [
      ['synthBroadcastSpire', 1.88],
      ['cyberSpire', 1.23],
      ['slipstreamHotel', 1.83],
      ['vertSignTower', 1.72],
      ['hexArcology', 1.86],
    ],
    low: [
      ['neonCapsuleHotel', 1.5],
      ['holoArcadePlaza', 1.38],
      ['neonShantyStack', 1.58],
      ['ramenArcade', 1.47],
      ['nightMarketBazaar', 1.49],
    ],
    signs: [
      ['vertSignTower', 1.13],
      ['neonBillboardStack', 1.68],
      ['neonSign', 2.21],
      ['holoBillboard', 1.56],
    ],
  },
  chitin: {
    high: [
      ['spSupertreeTower', 1.53],
      ['thermalGardens', 2.14],
      ['spVerticalForestTower', 1.86],
      ['urbanCanopyBlock', 1.93],
      ['neoPagoda', 1.71],
    ],
    low: [
      ['urbanCanopyBlock', 1.28],
      ['spRammedEarthHab', 1.42],
      ['spMarketPavilion', 1.53],
      ['arcologyBlock', 1.35],
      ['spTransitPavilion', 1.45],
    ],
    signs: [
      ['spSundialTotem', 2.01],
      ['holoMonument', 1.96],
      ['neonSign', 1.85],
      ['harborBeaconLighthouse', 1.61],
    ],
  },
  aurelia: {
    high: [
      ['auroraExchange', 1.21],
      ['skylineAtrium', 1.79],
      ['zenithObservatory', 1.74],
      ['corpPyramid', 1.91],
      ['stratusTelecom', 1.49],
    ],
    low: [
      ['spArtNouveauHall', 1.17],
      ['spMarketPavilion', 1.68],
      ['spTransitPavilion', 1.54],
      ['civicArenaDome', 1.29],
      ['cantileverPlaza', 1.54],
    ],
    signs: [
      ['spSundialTotem', 2.12],
      ['holoBillboard', 1.54],
      ['holoMonument', 1.55],
      ['harborBeaconLighthouse', 1.54],
    ],
  },
  rustborn: {
    high: [
      ['commsRelayTower', 2.1],
      ['vertSignTower', 1.74],
      ['skybridgeTwin', 1.77],
      ['megaplexBlock', 1.86],
      ['dataMonolith', 1.72],
    ],
    low: [
      ['neonFuelDepot', 1.51],
      ['highwayTollBooth', 1.83],
      ['fuelCanopyBay', 1.72],
      ['nightMarketBazaar', 1.38],
      ['neonShantyStack', 1.93],
    ],
    signs: [
      ['cantileverSignMast', 1.69],
      ['holoBillboard', 1.55],
      ['neonBillboardStack', 1.33],
      ['vertSignTower', 0.99],
    ],
  },
};
const families = {
  crown: ['crown', 'crown2', 'crown3'],
  tower: ['tower', 'tower2', 'tower3', 'tower4', 'tower5'],
  block: ['block', 'block2', 'block3'],
  corner: ['corner', 'corner2', 'corner3'],
  arcade: ['arcade'],
  market: ['market'],
  gallery: ['gallery'],
};
type Lot = keyof typeof families;
const blades: readonly Shop[] = [
  ['neonBillboardStack', 1.63],
  ['cantileverSignMast', 1.62],
  ['holoBillboard', 1.53],
];
const curbSigns: readonly Shop[] = [
  ['spNoticeBoard', 0.94],
  ['spBotanicalSignpost', 1.02],
  ['hologramProjectorPad', 0.81],
];

// Favor an unused silhouette within the local camera view. Compare squared
// world distances so this works across cell boundaries and around corners.
class FrontageHistory {
  private placed = new Map<string, MapProp[]>();
  private readonly seed: number;
  constructor(seed: number) {
    this.seed = seed;
  }
  select(p: MapProp, pool: readonly Shop[]) {
    let best = -1,
      choice = pool[0];
    for (let i = 0; i < pool.length; i++) {
      const option = pool[i];
      let distance = 48 * 48;
      for (const prev of this.placed.get(option[0]) ?? []) {
        const dx = prev.x - p.x,
          dz = prev.z - p.z;
        distance = Math.min(distance, dx * dx + dz * dz);
      }
      const score = distance + hash2D(p.tx!, p.tz!, this.seed + 791 * i) * 100;
      if (score > best) {
        best = score;
        choice = option;
      }
    }
    p.type = choice[0];
    p.scale *= choice[1];
    const positions = this.placed.get(p.type);
    if (positions) positions.push(p);
    else this.placed.set(p.type, [p]);
  }
}

export function distributeSkyline(ctx: CampaignDressingContext, command: CampaignCommandId) {
  const prefix = 'campaign_tower_' + command + '_';
  const mix = streets[command];
  const history = new FrontageHistory(ctx.seed);
  const custom = new Map<string, Shop[]>();
  for (const [kind, names] of Object.entries(families))
    custom.set(
      kind,
      names.map((k) => [prefix + k, 1])
    );
  // Only exchange like-for-like plots after all story addresses are fixed.
  // This keeps the authored props, placement RNG and path masks independent.
  const lots = ctx.props.filter((p) => p.type.startsWith(prefix));
  const stride = ctx.spec.homeVisitId ? 4 : 5;
  let i = 0;
  for (const p of lots) {
    const kind = p.type.slice(prefix.length) as Lot;
    const pool = custom.get(kind)!;
    const pick = hash2D(p.tx!, p.tz!, ctx.seed + 8243);
    const tall = kind === 'crown' || kind === 'tower';
    const narrow = kind === 'gallery' || kind === 'market';
    const slot = i++ % stride;
    if (slot === 1) {
      // Reserve the narrow roadside strips for flat backboards and sign masts.
      const shops = narrow ? blades : tall ? mix.high : pick < 0.42 ? mix.signs : mix.low;
      history.select(p, shops);
      // Keep larger lit faces legible from the arrival road.
      if (Math.cos(p.yaw) - Math.sin(p.yaw) < 0) p.yaw += Math.PI;
    } else {
      history.select(p, pool);
    }
  }
  // Keep short wayfinding boards at the curb. Never replace a street prop
  // with a solid foundation or put a board in the middle of the road.
  for (const p of ctx.props) {
    if (!p.type.startsWith('campaign_detail_') || !p.type.endsWith('_marker')) continue;
    if (hash2D(p.tx!, p.tz!, ctx.seed + 4817) > 0.36) continue;
    history.select(p, curbSigns);
  }
}
