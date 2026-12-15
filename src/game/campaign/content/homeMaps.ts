import type { CampaignCommandId, CampaignFootprint, CampaignHomeVisitId } from '../types.js';
import type { CampaignMapSpec } from '../../map/campaign/types.js';
import { buildAureliaHomeMapForStage } from './aurelia/home.js';
import { buildLittleThingsMapSpec } from './chitin/home.js';
import { buildDeadLetterOfficeMapSpec } from './glassbone/home.js';
import { IRONBLOOM_HOME_MAP_SPEC } from './ironbloom/home.js';
import { buildRustbornHomeMapForStop } from './rustborn/home.js';

// Resolve by the outing being played. A replay of an early visit must not
// inherit the late blackout, missing shopfronts or changed highway.
function visitTemplate(id: CampaignHomeVisitId): CampaignMapSpec {
  const index = Number(id.at(-1)) - 1;
  const after = (['after_m1', 'after_m4', 'after_m7'] as const)[index];
  const post = (['post_m1', 'post_m4', 'post_m7'] as const)[index];
  if (id.startsWith('glassbone-')) return buildDeadLetterOfficeMapSpec(after);
  if (id.startsWith('chitin-')) return buildLittleThingsMapSpec(after);
  if (id.startsWith('aurelia-')) return buildAureliaHomeMapForStage(post);
  if (id.startsWith('rustborn-')) return buildRustbornHomeMapForStop(post);
  return { ...IRONBLOOM_HOME_MAP_SPEC, id: IRONBLOOM_HOME_MAP_SPEC.id + '_' + post, forceNight: index === 2 };
}

// Keep the authored address grid and transit links. Grow the neighborhoods
// between them, leaving a strip of off-map scenery beyond each edge.
const DISTRICT_BOUNDS: Record<CampaignCommandId, CampaignFootprint> = {
  ironbloom: { widthTiles: 150, heightTiles: 141 },
  glassbone: { widthTiles: 148, heightTiles: 176 },
  chitin: { widthTiles: 174, heightTiles: 174 },
  aurelia: { widthTiles: 180, heightTiles: 150 },
  rustborn: { widthTiles: 180, heightTiles: 163 },
};

export function homeMapForVisit(id: CampaignHomeVisitId): CampaignMapSpec {
  const template = visitTemplate(id);
  const faction = template.factionSpawns.find((s) => s.role === 'player')!.faction;
  return {
    ...template,
    homeVisitId: id,
    footprint: DISTRICT_BOUNDS[faction],
    districtTitle: template.districtTitle.replace(/\s*\(\d+x\d+(?: slice)?\)/, ''),
    roads: template.roads.map((road) => ({ ...road, widthTiles: road.widthTiles + (road.cls === 'track' ? 1 : 2) })),
    crossings: template.crossings.map((crossing) => ({ ...crossing, widthTiles: crossing.widthTiles + 1 })),
  };
}
