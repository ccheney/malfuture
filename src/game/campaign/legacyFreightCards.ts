import type { CampaignEndingDef } from './types.js';

// Older saves may contain just the option ID. These fields reconstruct their
// original freight cards without loading any campaign scripts, maps or scenes.
export const LEGACY_FREIGHT_CARDS: CampaignEndingDef['roadChoices'] = {
  ironbloom: {
    commandId: 'ironbloom',
    roadName: 'The foundry road',
    gridCoord: 'E5',
    options: [
      {
        id: 'ironbloom-lift-dies',
        label: 'Bring the dies',
        outcomeSummary:
          'Every worker carries a hot rivet gift from the contractors below, who dismantle their shop to build another lift.',
      },
      {
        id: 'ironbloom-lift-shop',
        label: 'Bring the shop',
        outcomeSummary:
          'Contractors finish a matching clamp in transit and spend six months learning die-making by chalk drawings over radio.',
      },
    ],
    epilogueHook: 'Tack stamps Apricot Street into the blank metal strip at six minutes past six.',
  },
  glassbone: {
    commandId: 'glassbone',
    roadName: 'The signal road',
    gridCoord: 'E3',
    options: [
      {
        id: 'glassbone-lift-racks',
        label: 'Take the racks',
        outcomeSummary:
          'Astas walkable memory racks open a corner shop unseen for eighty years; the young office below radios for pear prices.',
      },
      {
        id: 'glassbone-lift-charts',
        label: 'Take the charts',
        outcomeSummary:
          'The young dispatch office maps Astas street past the slab rim while the old runners radio back Number 18s correction.',
      },
    ],
    epilogueHook: 'Pell turns off the shared link to practice the departure chime alone on the piano keyboard.',
  },
  chitin: {
    commandId: 'chitin',
    roadName: 'The mine road',
    gridCoord: 'A4',
    options: [
      {
        id: 'chitin-lift-long-mother',
        label: 'Raise Long Mother',
        outcomeSummary:
          'Long Mothers folded body opens an eye over the slab rim to watch silver fish in an orbital water sphere and sings back to the young.',
      },
      {
        id: 'chitin-lift-nursery',
        label: 'Raise the nursery',
        outcomeSummary:
          'The warm nursery settles beside the door as a chorus of spoons rattles in assurance to Long Mother below.',
      },
    ],
    epilogueHook: 'A folded shed-skin letter reveals which slab Tik chose and bears the private note For you.',
  },
  aurelia: {
    commandId: 'aurelia',
    roadName: 'The fleet road',
    gridCoord: 'E2',
    options: [
      {
        id: 'aurelia-lift-pots',
        label: 'Take the pots',
        outcomeSummary:
          'Gardeners bring the labeled seedlings up into sunlit rooms while station children call the booth asking how tall their hands grew.',
      },
      {
        id: 'aurelia-lift-children',
        label: 'Take the children',
        outcomeSummary:
          'Station children crowd the radio learning to blink while gardeners keep a camera pointed at the sprouting soil below.',
      },
    ],
    epilogueHook: 'June takes the window-lined claims office and answers Orriss planetary loss claim from Kite.',
  },
  rustborn: {
    commandId: 'rustborn',
    roadName: 'The school road',
    gridCoord: 'B1',
    options: [
      {
        id: 'rustborn-lift-school',
        label: 'Take the school',
        outcomeSummary:
          'The wet workers and full attendance roll rise with sandwiches and Coils thrown pie tin, radioing back for the pickle recipe.',
      },
      {
        id: 'rustborn-lift-kitchen',
        label: 'Take the kitchen',
        outcomeSummary:
          'The school rings its bell for every surviving tractor while Coil clangs her frying pan on the stove.',
      },
    ],
    epilogueHook:
      'Kite ships black garden soil addressed to the named road; Sundays odometer turns through zeroes and someone knocks.',
  },
};
