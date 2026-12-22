import type { CampaignGameMap } from '../../map/campaign/types.js';
import type { Simulation, SimUnitState } from '../../simulation.js';
import type { CampaignScenarioEngine } from '../../campaign/runtime/scenarioEngine.js';
import type { CampaignRuntimeObjectiveDef, CampaignRuntimeStateSnapshot } from '../../campaign/runtime/types.js';
import type { SurveyGridCoord } from '../../campaign/types.js';

export type Field = Simulation & { map: CampaignGameMap };
export interface OperationContext {
  sim: Field;
  engine: CampaignScenarioEngine;
  def: CampaignRuntimeObjectiveDef;
  state: CampaignRuntimeStateSnapshot;
  dt: number;
  // Living player units, excluding decoys, passengers and economy workers by default.
  crew: (coord: SurveyGridCoord, radius?: number, includeWorkers?: boolean) => SimUnitState[];
  hostile: (coord: SurveyGridCoord, radius?: number) => boolean;
  visit: (coord: SurveyGridCoord) => void;
  visited: (coord: SurveyGridCoord) => boolean;
  say: (coord: SurveyGridCoord, line: string) => void;
  // Current HUD instruction and optional short metric. Provide priority coordinates
  // to override the standard objective markers. A marker label describes the action.
  guide: (text: string, metric?: string, markers?: readonly (readonly [SurveyGridCoord, string])[]) => void;
}
export interface OperationGoal {
  title: string;
  step: (context: OperationContext) => boolean;
}
export type OperationGoals = Readonly<Record<string, OperationGoal>>;
