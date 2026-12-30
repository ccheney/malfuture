import { TILE_SIZE } from '../../../engine/math.js';
import type { CampaignGameMap } from '../../map/campaign/types.js';
import { operationFor } from '../deadWeight/book.js';
import { warMarkers } from '../deadWeight/fieldOrders.js';
import { visitForId } from '../deadWeight/preparations.js';
import { FIELD_REVISION } from '../deadWeight/scenario.js';
import { CAMPAIGN_ENDING_ID, type CampaignHomeVisitId, type SurveyGridCoord } from '../types.js';
import type { CampaignScenarioEngine } from './scenarioEngine.js';
import { missionScript, type MarkerFog } from './missionScript.js';

export type CampaignWorldMarkerTone = 'primary' | 'secondary' | 'side_job' | 'discovery' | 'extract';

export interface CampaignWorldMarker {
  /** Text before casing, resolved against the local HUD catalog. */
  readonly sourceLabel?: string;
  readonly evidenceKey?: string;
  readonly id: string;
  readonly coord: SurveyGridCoord;
  readonly x: number;
  readonly z: number;
  readonly label: string;
  readonly sublabel: string;
  readonly tone: CampaignWorldMarkerTone;
  /** Raise labels above tall mission structures so they remain clickable. */
  readonly height?: number;
  readonly urgent: boolean;
}

export function objectiveDoneFlag(objectiveId: string): string {
  return `obj:${objectiveId}:done`;
}

export function isCampaignHomeVisitId(scenarioId: string): boolean {
  return scenarioId.includes(':home:') || /-visit-\d+$/.test(scenarioId);
}

/**
 * True during zero-production / detachment-only campaign chapters (e.g. Chapter 1 and
 * walkable homes) where the player operates a small squad with no base economy, upkeep,
 * or skirmish worker-vs-combat selection split.
 */
export function isCampaignDetachmentSelectionMode(sim: unknown): boolean {
  const s = sim as {
    campaignRuntime?: { definition?: { id?: string }; getFlag?(id: string): unknown } | null;
    map?: { isCampaignMap?: boolean; campaign?: { starterBase?: unknown } } | null;
  } | null;
  if (!s?.campaignRuntime || !s.map?.isCampaignMap) return false;
  const id = s.campaignRuntime.definition?.id ?? '';
  if (s.campaignRuntime.getFlag?.('dw:revision') === FIELD_REVISION) return operationFor(id)?.mode === 'Detachment';
  return !s.map.campaign?.starterBase || id === CAMPAIGN_ENDING_ID || isCampaignHomeVisitId(id);
}

export function resolveCampaignCellWorldCenter(
  map: CampaignGameMap,
  coord: SurveyGridCoord
): { readonly x: number; readonly z: number } | null {
  const cell = map.campaign?.cells?.[coord];
  if (!cell) return null;
  return {
    x: (cell.center.tx + 0.5) * TILE_SIZE,
    z: (cell.center.tz + 0.5) * TILE_SIZE,
  };
}

export function resolveEndingWhiteAndLatheCoords(engine: CampaignScenarioEngine): {
  readonly whiteCoord: SurveyGridCoord;
  readonly latheCoord: SurveyGridCoord;
} {
  const flags = engine.getState().flags;
  const whiteCoord =
    (flags['ending:white_line_coord'] as SurveyGridCoord | undefined) ??
    engine.definition.objectives[0]?.targetCoords?.[0] ??
    'C3';
  const latheCoord = (flags['ending:lathe_coord'] as SurveyGridCoord | undefined) ?? whiteCoord;
  return { whiteCoord, latheCoord };
}

export function collectCampaignWorldMarkers(
  engine: CampaignScenarioEngine,
  map: CampaignGameMap,
  fog?: MarkerFog
): readonly CampaignWorldMarker[] {
  const state = engine.getState();
  if (state.outcome !== 'running') return [];
  if (state.flags['dw:revision']) return warMarkers(engine, map, fog);

  if (!state.flags['dw:homeVisit']) return missionScript(engine.definition)?.markers(engine, map, fog) ?? [];
  const visit = visitForId(engine.definition.id as CampaignHomeVisitId);
  const markers: CampaignWorldMarker[] = [];
  visit?.evidence.forEach((spot, index) => {
    if (state.flags['dw:visited:' + spot.cell]) return;
    const pos = resolveCampaignCellWorldCenter(map, spot.cell);
    if (!pos) return;
    markers.push({
      id: 'dw:site:' + spot.cell,
      coord: spot.cell,
      ...pos,
      label: spot.label,
      sublabel: spot.cell,
      tone: 'secondary',
      urgent: false,
      evidenceKey: 'dw.' + visit.id + '.' + index + '.label',
    });
  });
  return markers;
}
