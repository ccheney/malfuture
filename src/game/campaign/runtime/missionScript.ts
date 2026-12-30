import type { CampaignGameMap } from '../../map/campaign/types.js';
import type { Simulation } from '../../simulation.js';
import type { CampaignScenarioRuntimeDef } from './types.js';
import type { CampaignScenarioEngine } from './scenarioEngine.js';
import type { CampaignWorldMarker } from './fieldView.js';

type MissionField = Simulation & { map: CampaignGameMap };
export type MarkerFog = { isWorldVisible?: (x: number, z: number) => boolean } | null;
interface MissionScript {
  deploy(sim: MissionField): boolean;
  step(sim: MissionField, dt: number): void;
  markers(engine: CampaignScenarioEngine, map: CampaignGameMap, fog?: MarkerFog): readonly CampaignWorldMarker[];
}

// An authoring session can run a retired scenario using the same mission ID as
// a current operation. Bind its code to that exact definition, never to the ID
// or a flag in a save. No functions are added to the serialized scenario.
const scripts = new WeakMap<CampaignScenarioRuntimeDef, MissionScript>();
export function bindMissionScript(definition: CampaignScenarioRuntimeDef, script: MissionScript) {
  scripts.set(definition, script);
  return definition;
}

export const missionScript = (definition: CampaignScenarioRuntimeDef) => scripts.get(definition);
