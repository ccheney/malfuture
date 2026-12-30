import type { WarOperation, WarSector } from '../game/campaign/deadWeight/book.js';
import type { SurveyGridCoord as Cell } from '../game/campaign/types.js';
import { reportText } from '../i18n/warReports.js';

// This is pre-battle survey information. It never enumerates units,
// conditional reinforcements, undiscovered deposits or live targets.
export const surveyed: Readonly<Record<string, ReadonlyArray<readonly [Cell, string]>>> = {
  I1: [
    ['B4', 'Bunker'],
    ['C4', 'Press'],
    ['D2', 'Scale'],
    ['A3', 'Boiler'],
  ],
  I2: [
    ['B2', 'Road gun'],
    ['D2', 'Road gun'],
  ],
  I4: [['C1', 'North rail']],
  I6: [
    ['B2', 'West terrace'],
    ['D2', 'East terrace'],
  ],
  I7: [
    ['B4', 'West kiln'],
    ['D1', 'Return line'],
  ],
  I9: [
    ['B1', 'Foundry'],
    ['D4', 'Arsenal'],
    ['A4', 'Conduit'],
  ],
  G1: [['D2', 'Crossfire']],
  G4: [
    ['C1', 'Archive yard'],
    ['D4', 'Gauge'],
    ['C3', 'Observer'],
    ['B2', 'Battery'],
    ['C5', 'Exit'],
  ],
  G9: [
    ['E1', 'Return line'],
    ['E5', 'Return line'],
    ['D1', 'Rail gun'],
    ['E4', 'Shore gun'],
  ],
  C6: [['D3', 'East feed']],
  C8: [
    ['A5', 'Tow exit'],
    ['E5', 'Bore exit'],
  ],
  C9: [
    ['B3', 'West sink'],
    ['D3', 'East sink'],
    ['D2', 'Shield pylon'],
    ['C2', 'Spotter'],
  ],
  A1: [['D1', 'Foundry gun']],
  A5: [
    ['B1', 'Embrasure'],
    ['D1', 'Embrasure'],
    ['B4', 'West platform'],
  ],
  A9: [
    ['A3', 'Range house'],
    ['E2', 'Couplers'],
    ['B4', 'Gun feed'],
    ['C2', 'Landing'],
  ],
  R5: [
    ['A5', 'Mouth'],
    ['B3', 'Lower road'],
  ],
  R9: [
    ['B1', 'Mooring'],
    ['B2', 'Anchor'],
    ['D2', 'Anchor'],
    ['C4', 'Anchor'],
  ],
};
export function warSurvey(op: WarOperation): WarSector[] {
  const result = [...op.sectors];
  for (const [cell, term] of surveyed[op.code] ?? []) {
    if (!result.some((s) => s.cell === cell)) result.push({ cell, label: reportText(term) });
  }
  return result;
}
