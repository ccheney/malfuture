import { MUTATOR_DEFAULTS, STARTING_CREDITS } from '../../config.js';
import { LEGENDS } from '../../legendRoster.js';
import { resolveMapSeed } from '../../map/constants.js';
import type { SimulationOptions } from '../../simulation.js';
import { CAMPAIGN_COMMAND_ORDER, type CampaignCommandId, type CampaignDifficultyId } from '../types.js';

export const PENTAD_SKIRMISH_MAP_ID = 'pentad_concourse';
export const ORBITAL_DISTRICTS: readonly string[] = [
  PENTAD_SKIRMISH_MAP_ID,
  'pentad_ringline',
  'fivefold_estuary',
  'canyon_pentad',
  'pentagon_caldera',
];

export function nextOrbitalMap(mapId: string): string {
  return ORBITAL_DISTRICTS[(ORBITAL_DISTRICTS.indexOf(mapId) + 1) % ORBITAL_DISTRICTS.length];
}

export function mapCampaignDifficultyToAi(difficulty: CampaignDifficultyId): 'easy' | 'normal' | 'hard' {
  if (difficulty === 'gentle') return 'easy';
  if (difficulty === 'hard') return 'hard';
  return 'normal';
}

/** The Fifth Claim rotates five independent armies through the orbital districts under ordinary Skirmish rules. */
export function buildPentadSkirmish(
  commandId: CampaignCommandId,
  difficulty: CampaignDifficultyId,
  mapId: string = PENTAD_SKIRMISH_MAP_ID
) {
  const district = ORBITAL_DISTRICTS.includes(mapId) ? mapId : PENTAD_SKIRMISH_MAP_ID;
  const aiDifficulty = mapCampaignDifficultyToAi(difficulty);
  const factions = [commandId, ...CAMPAIGN_COMMAND_ORDER.filter((id) => id !== commandId)];
  return {
    gameMode: 'skirmish',
    mapId: district,
    seed: resolveMapSeed(district),
    playerFaction: commandId,
    localTeam: 0,
    enableAI: true,
    difficulty: aiDifficulty,
    slots: factions.map((faction, index) => ({
      faction,
      isHuman: index === 0,
      ...(index === 0 ? {} : { name: LEGENDS[faction].name }),
      allianceTeam: index + 1,
      difficulty: aiDifficulty,
    })),
    // startSkirmish otherwise inherits both fields from the last lobby.
    startingCredits: STARTING_CREDITS,
    mutators: { ...MUTATOR_DEFAULTS },
  } satisfies SimulationOptions;
}
