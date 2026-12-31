import { resolveAssetUrl } from '../engine/assetUrl.js';
import type { CampaignCommandId, CampaignHomeVisitId, SurveyGridCoord } from '../game/campaign/types.js';
import type { Plan } from '../game/campaign/deadWeight/book.js';
import type { WarHomeChoice, WarVisit } from '../game/campaign/deadWeight/preparations.js';
import { node } from './deadWeightDeskParts.js';
import { portrait } from './legendHud.js';

interface Preview {
  cells: readonly SurveyGridCoord[];
  added?: number;
  hull?: number;
}

const reinforcements = (added: number, cell: SurveyGridCoord): Preview => ({ added, cells: [cell] });
const armor = (hull: number, ...cells: SurveyGridCoord[]): Preview => ({ hull, cells });

// Only the public deployment sectors. District evidence has its own, unrelated grid.
// A deferred order has no fixed position. Armor badges describe the hull increase,
// including when the two armored units are themselves part of the grant.
export const refitPreviews: Readonly<Record<CampaignHomeVisitId, Readonly<Record<Plan, Preview>>>> = {
  'ironbloom-visit-1': { A: reinforcements(2, 'C4'), B: reinforcements(3, 'B3') },
  'ironbloom-visit-2': { A: reinforcements(1, 'A3'), B: armor(50, 'A3') },
  'ironbloom-visit-3': { A: reinforcements(3, 'B4'), B: reinforcements(1, 'B2') },
  'glassbone-visit-1': { A: reinforcements(1, 'C3'), B: armor(50, 'C3') },
  'glassbone-visit-2': { A: reinforcements(3, 'B2'), B: reinforcements(1, 'D4') },
  'glassbone-visit-3': { A: { cells: [] }, B: reinforcements(2, 'B3') },
  'chitin-visit-1': { A: reinforcements(3, 'B4'), B: reinforcements(3, 'B3') },
  'chitin-visit-2': { A: reinforcements(2, 'C3'), B: { cells: ['C3', 'B3'] } },
  'chitin-visit-3': { A: reinforcements(1, 'C5'), B: armor(40, 'C5') },
  'aurelia-visit-1': { A: armor(35, 'B2', 'D2'), B: reinforcements(3, 'C4') },
  'aurelia-visit-2': { A: reinforcements(1, 'D2'), B: armor(50, 'B4') },
  'aurelia-visit-3': { A: reinforcements(1, 'A2'), B: armor(30, 'A2') },
  'rustborn-visit-1': { A: reinforcements(1, 'B4'), B: armor(100, 'B4') },
  'rustborn-visit-2': { A: reinforcements(1, 'A3'), B: armor(75, 'A3') },
  'rustborn-visit-3': { A: armor(75, 'B4'), B: armor(50) },
};

export function refitCells(visit: WarVisit, choice: WarHomeChoice): readonly SurveyGridCoord[] {
  return choice === 'skip' ? [] : refitPreviews[visit.id][choice].cells;
}

export function refitCrest(command: CampaignCommandId): HTMLElement {
  const crest = node('span', 'dw-refit-crest');
  crest.innerHTML = portrait(command);
  return crest;
}

export function refitArt(visit: WarVisit, choice: WarHomeChoice, size: 'card' | 'showcase'): HTMLElement {
  const frame = node('span', 'dw-refit-art');
  frame.dataset.size = size;
  // The adjacent localized title and effect describe the entire choice.
  frame.setAttribute('aria-hidden', 'true');
  if (choice === 'skip') {
    frame.append(refitCrest(visit.commandId));
    return frame;
  }
  const img = node('img', 'dw-refit-model');
  img.alt = '';
  img.width = 640;
  img.height = 320;
  img.draggable = false;
  const name = `${visit.commandId}-${visit.chapter}-${choice.toLowerCase()}`;
  img.src = resolveAssetUrl(`./assets/campaign/refits/${name}.webp`);
  frame.append(img);
  const { added, hull } = refitPreviews[visit.id][choice];
  if (added || hull) {
    const badge = node('span', 'dw-refit-stat');
    if (hull) {
      badge.innerHTML =
        '<svg viewBox="0 0 16 18" fill="currentColor"><path d="M8 0 15 3V8Q15 13 8 18 1 13 1 8V3ZM8 3V15Q13 11 13 8V5Z" fill-rule="evenodd"/></svg>';
    }
    badge.append(node('span', '', hull ? `+${hull}%` : `+${added}`));
    frame.append(badge);
  }
  return frame;
}
