/**
 * Scene kit registry & shared kit types (#48, #49, #50, #51).
 */

export * from './types.js';
import type { SceneKit } from './types.js';
import { TIER1_VIGNETTE_KITS } from './tier1Vignettes.js';
import { TIER2_SCATTER_KITS } from './tier2Scatter.js';
import { TIER3_PLACE_KITS } from './tier3Places.js';
import { HAZARD_GROUNDING_KITS, RULE_OBJECTIVE_KITS } from './ruleObjectives.js';

export { HAZARD_GROUNDING_KITS, TIER1_VIGNETTE_KITS, TIER2_SCATTER_KITS, TIER3_PLACE_KITS, RULE_OBJECTIVE_KITS };

export const DEFAULT_SCENE_KITS: readonly SceneKit[] = [
  ...RULE_OBJECTIVE_KITS,
  ...HAZARD_GROUNDING_KITS,
  ...TIER1_VIGNETTE_KITS,
  ...TIER3_PLACE_KITS,
  ...TIER2_SCATTER_KITS,
];

const KIT_BY_ID = new Map<string, SceneKit>(DEFAULT_SCENE_KITS.map((k) => [k.id, k]));

export function getSceneKitById(kitId: string): SceneKit | undefined {
  return KIT_BY_ID.get(kitId);
}
