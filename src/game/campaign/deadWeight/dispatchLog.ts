import type { CampaignScenarioEngine } from '../runtime/scenarioEngine.js';
import type { SurveyGridCoord } from '../types.js';

export interface FieldEntry {
  readonly at: number;
  readonly cell?: SurveyGridCoord;
  readonly message: string;
  readonly voice?: string;
}
export function readFieldLog(engine: CampaignScenarioEngine): readonly FieldEntry[] {
  const log = engine.getFlag('dw:log');
  if (!log || typeof log !== 'string') return [];
  try {
    const data: unknown = JSON.parse(log);
    return Array.isArray(data)
      ? data.filter((e: FieldEntry) => e && typeof e.message === 'string' && Number.isFinite(e.at))
      : [];
  } catch {
    return [];
  }
}

export function recordDispatch(engine: CampaignScenarioEngine, item: FieldEntry) {
  const previous = readFieldLog(engine);
  if (previous.slice(-3).some((row) => row.cell === item.cell && row.message === item.message && item.at - row.at < 6))
    return;
  engine.setFlag('dw:log', JSON.stringify([...previous.slice(-31), item]));
}
