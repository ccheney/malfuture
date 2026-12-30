import type { CampaignDifficultyId, SurveyGridCoord as Cell } from '../types.js';
import type { CampaignScenarioRuntimeDef } from '../runtime/types.js';
import type { WarOperation } from './book.js';

export const FIELD_REVISION = 'dead-weight-1';
export type WarFlags = Readonly<Record<string, boolean | number | string>>;

// Separate the revision from the mission ID: the current map, checkpoints,
// character roster and replays all agree on the same physical location.
export function warScenario(
  op: WarOperation,
  difficulty: CampaignDifficultyId,
  memories: WarFlags = {}
): CampaignScenarioRuntimeDef {
  const id = op.id;
  const success = { kind: 'flag_equals', flag: 'dw:win', value: true } as const;
  const flags: Record<string, string | number | boolean> = {};
  if (op.index === 9) flags['dw:storyCore'] = true;
  for (const [k, v] of Object.entries(memories)) {
    if (k === 'dw:home' || k.startsWith('dw:result:') || k.startsWith('dw:plan:')) flags[k] = v;
  }
  return {
    id,
    title: op.title,
    commandId: op.commandId,
    difficulty,
    initialState: { phaseId: 'battle', flags: { ...flags, 'dw:revision': FIELD_REVISION } },
    objectives: [
      {
        id: id + ':battle',
        title: op.objective,
        priority: 'primary',
        kind: op.index === 9 ? 'capture' : 'clear',
        targetCoords: op.sectors.slice(1).map((s) => s.cell),
        completeWhen: success,
      },
    ],
    checkpoints: ['Deployment', 'First contact', 'Counterattack', 'Final order'].map((label, index) => ({
      id: id + ':dw:' + index,
      label,
      beforeIrreversibleEventId: id + ':dw:commit:' + index,
      preservedFields: ['road_state', 'civilians', 'attached_parcels'],
      preventDuplicateFavorPayout: true,
    })),
    victoryRules: [{ id: id + ':won', reason: op.title, when: success }],
    defeatRules: [{ id: id + ':lost', reason: op.stakes, when: { kind: 'flag_equals', flag: 'dw:lost', value: true } }],
    endingRules: { replaceSkirmishEndings: true, simultaneousTieBreak: 'defeat_wins' },
  };
}

export function warSlots(op: WarOperation) {
  return [op.commandId, ...op.enemies].map((faction, i) => ({
    faction,
    isHuman: i === 0,
    allianceTeam: i + 1,
    colorIndex: i,
    name: i === 0 ? '' : faction[0].toUpperCase() + faction.slice(1),
  }));
}
const departures: Partial<Record<string, Cell>> = {
  I1: 'B1',
  I6: 'C1',
  I9: 'B1',
  G4: 'C4',
  G8: 'B3',
  C4: 'A5',
  C5: 'C3',
  C7: 'A4',
  A4: 'B2',
  A8: 'A4',
};
export function departure(op: WarOperation): Cell {
  return departures[op.code] ?? op.sectors[0].cell;
}

export function warSeed(id: string) {
  let seed = 419;
  for (const ch of id) seed = (Math.imul(seed, 31) + ch.charCodeAt(0)) >>> 0;
  return seed || 1;
}
