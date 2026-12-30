import type { CampaignCommandId, CampaignMissionId, CampaignMissionIndex, SurveyGridCoord } from '../types.js';
import { chapters, commands } from './dispatches.js';

export type Plan = 'A' | 'B';
export type WarMode = 'Build' | 'Detachment' | 'Turnaround' | 'Mobile';
export interface WarSector {
  readonly cell: SurveyGridCoord;
  readonly label: string;
}
export interface WarOperation {
  readonly id: CampaignMissionId;
  readonly code: string;
  readonly commandId: CampaignCommandId;
  readonly index: CampaignMissionIndex;
  readonly title: string;
  readonly day: number;
  readonly location: string;
  readonly enemies: readonly CampaignCommandId[];
  readonly mode: WarMode;
  readonly battle: string;
  readonly objective: string;
  readonly situation: string;
  readonly plans: Readonly<Record<Plan, string>>;
  readonly stakes: string;
  readonly sectors: readonly WarSector[];
  readonly radio: { readonly speaker: string; readonly line: string; readonly aftermath: string };
}
export interface WarCommand {
  readonly name: string;
  readonly title: string;
  readonly role: string;
  readonly acts: readonly string[];
  readonly intro: string;
  readonly endings: Readonly<Record<Plan, { readonly title: string; readonly text: string }>>;
}
export const OPERATIONS: readonly WarOperation[] = chapters;
export const COMMANDS: Readonly<Record<CampaignCommandId, WarCommand>> = commands;

const byId = new Map<string, WarOperation>(OPERATIONS.map((op) => [op.id, op]));
export function operationFor(id: string): WarOperation | undefined {
  return byId.get(id);
}
