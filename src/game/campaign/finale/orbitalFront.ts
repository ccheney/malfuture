import { CAMPAIGN_COMMAND_ORDER, type CampaignCommandId, type CampaignDifficultyId } from '../types.js';
import { ORBITAL_DISTRICTS, mapCampaignDifficultyToAi, nextOrbitalMap } from './pentadSkirmish.js';

// Match context only. The simulation and replay format stay ordinary Skirmish.
export interface OrbitalFront {
  command: CampaignCommandId;
  difficulty: CampaignDifficultyId;
}

interface FrontOptions {
  orbitalFront?: OrbitalFront;
  mapId?: string;
  gameMode?: string;
  localTeam?: number;
  playerFaction?: string;
  slots?: readonly { faction?: string; isHuman?: boolean; allianceTeam?: number; difficulty?: string }[] | null;
  isReplay?: boolean;
  isMultiplayer?: boolean;
  isNetClient?: boolean;
  campaignScenario?: unknown;
}

export function orbitalFrontFor(opts: FrontOptions): OrbitalFront | undefined {
  const front = opts.orbitalFront;
  if (
    !front ||
    opts.isReplay ||
    opts.isMultiplayer ||
    opts.isNetClient ||
    opts.campaignScenario ||
    opts.gameMode !== 'skirmish' ||
    opts.localTeam !== 0 ||
    !ORBITAL_DISTRICTS.includes(opts.mapId ?? '') ||
    !['gentle', 'standard', 'hard'].includes(front.difficulty) ||
    front.command !== opts.playerFaction
  )
    return;
  const seats = opts.slots;
  if (!seats || seats.length !== CAMPAIGN_COMMAND_ORDER.length || seats[0]?.faction !== front.command) return;
  const difficulty = mapCampaignDifficultyToAi(front.difficulty);
  if (
    !seats.every(
      (slot, i) => slot && slot.isHuman === (i === 0) && slot.difficulty === difficulty && slot.allianceTeam === i + 1
    )
  )
    return;
  if (CAMPAIGN_COMMAND_ORDER.every((id) => seats.some((s) => s.faction === id))) return front;
}

const crossings: Record<string, string> = {
  pentad_ringline:
    'The engineer gave her plans to every city with a radio. Now they drift close enough to run trains between them. The first train from the Ringline carries a field kitchen. Every train behind it carries troops.',
  fivefold_estuary:
    'A harbor slides out of Vesper’s shadow. Its bridges still carry traffic, and five convoys are turning onto them.',
  canyon_pentad:
    'A distress call comes from a reservoir stranded high above the desert. Five commanders answer. Each of them wants the pumps.',
  pentagon_caldera:
    'The next slab carries an open crater. The night crew can see the Vitrix glowing from here. So can the other four commands.',
  pentad_concourse:
    'One orbit later, the station clock comes back into view. The platform is crowded again. This time every army knows which train to meet.',
};

export function crossingReport(mapId: string, won: boolean): string {
  const report = won ? 'You hold this district.' : 'Your crews pull back to the lifts.';
  return report + ' ' + crossings[nextOrbitalMap(mapId)];
}
