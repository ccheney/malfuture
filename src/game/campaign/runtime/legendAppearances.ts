import type { CampaignCommandId, CampaignMissionId } from '../types.js';

// A guest joins the first active objective of this chapter. The choice at
// The Last Lift still owns the later Skirmish reward and its memento.
interface Appearance {
  mission: CampaignMissionId;
  opening: string;
  role: string;
}
export const LEGEND_APPEARANCES = {
  ironbloom: {
    mission: 'ironbloom-09',
    opening: 'I can hold the west gate. Get those crews onto the hinges.',
    role: 'The Great Gate shields the hinge crews from one direction.',
  },
  glassbone: {
    mission: 'glassbone-08',
    opening: 'I know the way out. I’ll leave a mirror at the foot of the stairs.',
    role: 'Return to Sender brings the stair crew back to Pell’s mirror.',
  },
  chitin: {
    mission: 'chitin-07',
    opening: 'I can still hear the little ones across the cut. I’ll keep this bank alive.',
    role: 'Living District heals the brood around a vulnerable heart.',
  },
  aurelia: {
    mission: 'aurelia-09',
    opening: 'Bring the skimmers in close. I want everyone in the photograph.',
    role: 'The photograph restores the shields of survivors in the frame after six seconds.',
  },
  rustborn: {
    mission: 'rustborn-08',
    opening: 'That tractor’s limping. Pull up alongside me. I’ve got the parts.',
    role: 'Roadside Workshop repairs the tractors before the climb.',
  },
} as const satisfies Record<CampaignCommandId, Appearance>;

export function legendAppearance(faction: CampaignCommandId, mission?: string) {
  const appearance = LEGEND_APPEARANCES[faction];
  return appearance?.mission === mission ? appearance : undefined;
}
