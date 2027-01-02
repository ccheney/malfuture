import type { CampaignScenarioEngine } from '../runtime/scenarioEngine.js';
import type { SurveyGridCoord as Cell } from '../types.js';
import type { CampaignWorldMarker } from '../runtime/fieldView.js';
import type { CampaignGameMap } from '../../map/campaign/types.js';
import { FIELD_REVISION } from './scenario.js';

export interface FieldAction {
  readonly id: string;
  readonly label: string;
  readonly cell?: Cell;
  readonly target?: Cell;
  readonly available: boolean;
  readonly reason?: string;
}
export interface FieldPin {
  readonly cell: Cell;
  readonly label: string;
  readonly tone: 'primary' | 'secondary' | 'extract';
  readonly x?: number;
  readonly z?: number;
  readonly urgent?: boolean;
}
export interface FieldReport {
  readonly goal?:
    | { faction: string; building: string }
    | { faction: string; unit: string; trained: number; total: number };
  readonly task: string;
  readonly metric: string;
  readonly threat: string;
  readonly opportunity: string;
  readonly actions: readonly FieldAction[];
  readonly pins: readonly FieldPin[];
}

export function fieldReport(engine: CampaignScenarioEngine): FieldReport | null {
  const raw = engine.getFlag('dw:report');
  if (typeof raw !== 'string' || !raw) return null;
  return JSON.parse(raw) as FieldReport;
}

export function acceptsFieldOrder(engine: CampaignScenarioEngine, order: unknown): order is string {
  if (
    engine.getFlag('dw:revision') !== FIELD_REVISION ||
    typeof order !== 'string' ||
    engine.getFlag('dw:issued') ||
    engine.briefingPaused ||
    engine.getState().outcome !== 'running'
  )
    return false;
  return !!fieldReport(engine)?.actions.some((a) => a.id === order && a.available);
}

// Public survey points are fixed intelligence. Mobile positions are usable
// only while observed. An unseen mover never drags its marker through fog.
export function warMarkers(
  engine: CampaignScenarioEngine,
  map: CampaignGameMap,
  fog?: { isWorldVisible?: (x: number, z: number) => boolean } | null
): CampaignWorldMarker[] {
  const result: CampaignWorldMarker[] = [];
  for (const pin of fieldReport(engine)?.pins ?? []) {
    const xy = map.campaign.cells[pin.cell].worldCenter;
    const exact = pin.x !== undefined && pin.z !== undefined && fog?.isWorldVisible?.(pin.x, pin.z);
    result.push({
      id: 'war:' + pin.cell + ':' + pin.label,
      coord: pin.cell,
      x: exact ? pin.x! : xy.x,
      z: exact ? pin.z! : xy.z,
      label: pin.label.toUpperCase(),
      sourceLabel: pin.label,
      sublabel: pin.cell,
      tone: pin.tone,
      urgent: !!pin.urgent,
      height: 4.7,
    });
  }
  return result;
}
