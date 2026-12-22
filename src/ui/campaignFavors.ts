import { getCampaignMission } from '../game/campaign/catalog.js';
import type { CampaignHomeOutingChoiceSpec } from '../game/campaign/homes/types.js';
import { favorSupplies } from '../game/campaign/runtime/favorSupport.js';

export interface FavorBenefit {
  readonly chapterNumber: number;
  readonly chapter: string;
  readonly supplies: string;
  readonly details: readonly string[];
}

export function favorBenefits(choice: CampaignHomeOutingChoiceSpec): readonly FavorBenefit[] {
  const targets = new Set(choice.effects.flatMap((effect) => effect.targetMissionIds));
  const result: FavorBenefit[] = [];
  for (const id of Array.from(targets).sort()) {
    const mission = getCampaignMission(id);
    if (!mission) continue;
    const effects = choice.effects.filter((effect) => effect.targetMissionIds.includes(id));
    const hasYard = mission.economy.basePreset !== 'none';
    const { vitrix, alloy } = favorSupplies(effects.length);
    const details = effects.map((effect) => {
      if (effect.category === 'favored_route' && effect.coord && hasYard) {
        const place = mission.map.grid[effect.coord];
        return place ? `${place} revealed at the start` : effect.title;
      }
      return effect.title;
    });
    result.push({
      chapterNumber: mission.index,
      chapter: `Chapter ${mission.index} · ${mission.title}`,
      supplies: hasYard ? `+${vitrix.toLocaleString('en-US')} Vitrix · +${alloy} Alloy` : '',
      details,
    });
  }
  return result;
}
