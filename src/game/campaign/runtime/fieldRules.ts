import type { CampaignRuntimeObjectiveDef } from './types.js';
import type { SurveyGridCoord } from '../types.js';

export function objectiveCoordVisitedFlag(objectiveId: string, coord: SurveyGridCoord): string {
  return `obj:${objectiveId}:coord:${coord}`;
}

interface Watch {
  readonly posts: readonly SurveyGridCoord[];
  readonly needed: number;
  readonly seconds: number;
  readonly raids: readonly number[];
}

// The first two shifts come down the footbridge and cart span. The last
// one divides between the two approaches. Times use guarded seconds.
export const FOUNDRY_RAIDS = [
  { at: 6, target: 'Bed one', lanes: [['B1', 'B3']] },
  { at: 44, target: 'Bed two', lanes: [['D1', 'D3']] },
  {
    at: 91,
    target: 'Both beds',
    lanes: [
      ['B1', 'B3'],
      ['D1', 'D3'],
    ],
  },
] as const;

// Some objectives have extra approach markers (the severed root, the lifts).
// Only actual stations count, and each needs its own guard.
export const WATCHES: Readonly<Record<string, Watch>> = {
  'ironbloom-02': { posts: ['B3', 'D3'], needed: 2, seconds: 120, raids: FOUNDRY_RAIDS.map((raid) => raid.at) },
  'ironbloom-03': { posts: ['C3'], needed: 1, seconds: 25, raids: [6] },
  'ironbloom-04': { posts: ['B3', 'D3'], needed: 2, seconds: 36, raids: [10] },
  'ironbloom-06': { posts: ['C2', 'C4'], needed: 2, seconds: 24, raids: [] },
  'ironbloom-07': { posts: ['C1', 'B3', 'D3'], needed: 3, seconds: 30, raids: [8] },
  'ironbloom-09': { posts: ['B2', 'D2'], needed: 2, seconds: 22, raids: [4] },
  'glassbone-02': { posts: ['C2', 'B3', 'E3'], needed: 2, seconds: 55, raids: [10, 32] },
  'glassbone-07': { posts: ['C3', 'C2'], needed: 2, seconds: 28, raids: [6] },
  'chitin-02': { posts: ['A1', 'E2', 'E3'], needed: 1, seconds: 42, raids: [8, 24] },
  'chitin-07': { posts: ['A4', 'E4'], needed: 2, seconds: 240, raids: [21, 76, 141, 200] },
  'aurelia-02': { posts: ['B2', 'D2'], needed: 2, seconds: 65, raids: [8, 37] },
  'aurelia-05': { posts: ['B4', 'D4'], needed: 2, seconds: 50, raids: [10, 30] },
  'aurelia-07': { posts: ['B4', 'D4', 'D2'], needed: 3, seconds: 45, raids: [12, 29] },
  'aurelia-08': { posts: ['C4', 'E2'], needed: 2, seconds: 32, raids: [7] },
  'rustborn-06': { posts: ['C1', 'A3'], needed: 2, seconds: 26, raids: [6] },
  'rustborn-07': { posts: ['C1', 'A2', 'E2', 'B5', 'D5'], needed: 5, seconds: 8, raids: [] },
};

export const CORE_PLATES: Readonly<Record<string, readonly [SurveyGridCoord, SurveyGridCoord]>> = {
  'ironbloom-09': ['E5', 'C1'],
  'glassbone-09': ['A4', 'E4'],
  'chitin-09': ['A3', 'E3'],
  'rustborn-09': ['A5', 'A1'],
  'aurelia-09': ['E4', 'A3'],
};

export const DELIVERY_LABELS: Readonly<Record<string, string>> = {
  'ironbloom-03': 'Half-mold',
  'ironbloom-05': 'Mill worker',
  'glassbone-01': 'Medicine',
  'glassbone-06': 'Pell',
  'chitin-03': 'Living clutches',
  'chitin-06': 'Nursery train',
  'chitin-08': 'Mine crew',
  'aurelia-01': 'Inspector Soma',
  'rustborn-01': 'Survey wreck',
  'rustborn-02': 'Paying convoy',
  'rustborn-04': 'Sunday’s houses',
  'rustborn-05': 'Moving yard',
  'rustborn-06': 'School convoy',
  'rustborn-08': 'School tractor',
};

export function isDelivery(scenario: string, def: CampaignRuntimeObjectiveDef): boolean {
  const plates = CORE_PLATES[scenario];
  return (
    def.kind === 'escort' ||
    def.kind === 'relay_handoff' ||
    def.kind === 'deliver' ||
    Boolean(plates && def.targetCoords?.includes(plates[0])) ||
    (scenario === 'aurelia-01' && def.kind === 'reach') ||
    (scenario === 'rustborn-01' && def.kind === 'harvest')
  );
}
