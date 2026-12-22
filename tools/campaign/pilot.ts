import type { Simulation } from '../../src/game/simulation.js';
import type { CampaignRuntimeObjectiveDef } from '../../src/game/campaign/runtime/types.js';
import type { CampaignGameMap } from '../../src/game/map/campaign/types.js';
import type { SurveyGridCoord } from '../../src/game/campaign/types.js';
export interface Pilot {
  sim: Simulation;
  map: CampaignGameMap;
  def: CampaignRuntimeObjectiveDef;
  // Issue a move to a named point, stopping once any of these units arrives. Omitting ids uses the combat squad.
  move: (coord: SurveyGridCoord, ids?: number[], attack?: boolean) => boolean;
  wait: (condition: () => boolean, limit?: number) => boolean;
  build: (type: string) => boolean;
}
export type Pilots = Readonly<Record<string, (pilot: Pilot) => void>>;
