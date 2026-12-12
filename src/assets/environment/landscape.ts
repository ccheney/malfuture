import type { CpuMesh, ModelMap } from '../models.js';
import { install, type Workshop } from './workshop.js';
import { bamboo, broadleaf, cypress, pines, snag, stumps } from './landscape/trees.js';
import { boulders, crag, islet, spire } from './landscape/stone.js';
import { bush, fungus, grass, lotus, reeds, spore, terraces, thorns, wildflowers } from './landscape/growth.js';

// The simulation keeps the original prop ID. Only its local-space mesh varies.
type Sculpt = (m: Workshop) => void;
const landscapes: Record<string, [Sculpt, ...[string, Sculpt][]]> = {
  treeCluster: [
    (m) => broadleaf(m, 'oak'),
    ['riverWillow', (m) => broadleaf(m, 'willow')],
    ['copperAcacia', (m) => broadleaf(m, 'acacia')],
  ],
  bushMoss: [
    (m) => bush(m, 'moss'),
    ['starberryPatch', (m) => bush(m, 'berry')],
    ['goldenBroom', (m) => bush(m, 'broom')],
  ],
  rockCrag: [(m) => crag(m, 'fault'), ['slateFans', (m) => crag(m, 'fans')], ['rustButte', (m) => crag(m, 'butte')]],
  acidIslet: [(m) => islet(m, 'acid'), ['ventColony', (m) => islet(m, 'vents')]],
  sporeFern: [(m) => spore(m, false), ['fiddleheadClump', (m) => spore(m, true)]],
  cyberPineGrove: [(m) => pines(m, false), ['frostLarchGrove', (m) => pines(m, true)]],
  deadTree: [(m) => snag(m, false), ['lightningSnag', (m) => snag(m, true)]],
  stumpCluster: [stumps],
  boulderField: [(m) => boulders(m, false), ['basaltPillows', (m) => boulders(m, true)]],
  rockSpire: [(m) => spire(m, false), ['splitNeedles', (m) => spire(m, true)]],
  reedBed: [(m) => reeds(m, false), ['papyrusStand', (m) => reeds(m, true)]],
  dryGrassTuft: [(m) => grass(m, false), ['plumeGrass', (m) => grass(m, true)]],
  thornScrub: [(m) => thorns(m, false), ['pricklyPear', (m) => thorns(m, true)]],
  marshFungus: [(m) => fungus(m, false), ['duskMorels', (m) => fungus(m, true)]],
  spBanyanGrove: [(m) => broadleaf(m, 'banyan'), ['spRainTree', (m) => broadleaf(m, 'rain')]],
  spBlossomTree: [(m) => broadleaf(m, 'peach'), ['spJacaranda', (m) => broadleaf(m, 'jacaranda')]],
  spCypressPair: [cypress],
  spBambooClump: [bamboo],
  spTerracedPlanter: [terraces],
  spLotusReedBed: [lotus],
  spWildflowerTuft: [(m) => wildflowers(m, false), ['spSunflowers', (m) => wildflowers(m, true)]],
  spMossyLimestoneCrag: [(m) => crag(m, 'karst')],
  spSandstoneOutcrop: [(m) => crag(m, 'sand')],
  spGardenIslet: [(m) => islet(m, 'garden'), ['spFlowerIslet', (m) => islet(m, 'blossoms')]],
};

export const landscapeVariants: Record<string, string[]> = {};
for (const [id, [, ...variants]] of Object.entries(landscapes)) {
  if (variants.length) landscapeVariants[id] = variants.map(([name]) => name);
}

export function buildLandscape(models: ModelMap<CpuMesh>): void {
  for (const [id, [base, ...variants]] of Object.entries(landscapes)) {
    install(models, id, base);
    for (const [name, sculpt] of variants) install(models, name, sculpt);
  }
}
