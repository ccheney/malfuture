import type { CpuMesh, ModelMap } from '../models.js';
import { install, type Workshop } from './workshop.js';
import { fir, broadleaf, orchard, acacia, baobab, palm, mangrove, willow, bogPine } from './woodland/trees.js';
import { snag, undergrowth } from './woodland/floor.js';

type Habitat = 'pine' | 'canopy' | 'orchard' | 'dry' | 'fen' | 'rot' | 'scorch' | 'coral';
export type WoodlandCollection = Record<Habitat, Record<string, (m: Workshop) => void>>;

const trees: WoodlandCollection = {
  pine: {
    woodSilverSpruce: (m) => fir(m, 'spruce'),
    woodFoxtail: (m) => fir(m, 'foxtail'),
    woodTwinFir: (m) => fir(m, 'twins'),
  },
  canopy: {
    woodRidgeOak: (m) => broadleaf(m, 'oak'),
    woodAlder: (m) => broadleaf(m, 'alder'),
    woodEmeraldFig: (m) => broadleaf(m, 'fig'),
  },
  orchard: {
    woodCiderApple: (m) => orchard(m, 'apple'),
    woodLemon: (m) => orchard(m, 'lemon'),
    woodWhitePear: (m) => orchard(m, 'pear'),
  },
  dry: { woodPaperAcacia: acacia, woodBaobab: baobab, woodFanPalm: palm },
  fen: { woodMangrove: mangrove, woodWillow: willow, woodBogCypress: bogPine },
  rot: {
    woodGallTree: (m) => snag(m, 'gall'),
    woodBracketOak: (m) => snag(m, 'bracket'),
    woodSlimeAsh: (m) => snag(m, 'slime'),
  },
  scorch: {
    woodForkedSnag: (m) => snag(m, 'fork'),
    woodBlackSpear: (m) => snag(m, 'spear'),
    woodBoneAsh: (m) => snag(m, 'bone'),
  },
  coral: {
    woodFlameTree: (m) => broadleaf(m, 'flame'),
    woodWisteria: (m) => broadleaf(m, 'wisteria'),
    woodGinkgo: (m) => broadleaf(m, 'ginkgo'),
  },
};

function species(collection: WoodlandCollection): Record<string, string[]> {
  return Object.fromEntries(Object.entries(collection).map(([key, draw]) => [key, Object.keys(draw)]));
}
export const woodlandTypes = species(trees);
export const understoryTypes = species(undergrowth);

export function buildWoodlands(models: ModelMap<CpuMesh>): void {
  for (const layer of [trees, undergrowth]) {
    for (const group of Object.values(layer)) {
      for (const [id, draw] of Object.entries(group)) install(models, id, draw);
    }
  }
}
