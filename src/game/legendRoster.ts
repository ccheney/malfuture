import type { FactionId } from './types.js';
import type { CampaignCommandProfileRecord, CampaignProfileStore } from './campaign/profiles.js';

export const LEGEND_RADIUS_TILES = 24;

export type Memento = 'first' | 'second';
export type LegendRoster = Partial<Record<FactionId, Memento>>;
export type LegendSeats = Record<number, LegendRoster>;
export const LEGENDS = {
  ironbloom: {
    name: 'Forty-Seven',
    role: 'West Gate warden',
    mementos: ['Flagship plate', 'Empty time clock'],
    color: '#ff8042',
    trait: 'Last Shift keeps damaged factories working and stabilizes a failing structure once a minute.',
    actions: ['Hold the Line', 'The Great Gate'],
    tips: [
      'Brace for 12s to reduce damage to nearby allies by 30%.',
      'Advance for 15s behind a directional shield that absorbs 600 damage.',
    ],
  },
  glassbone: {
    name: 'Pell',
    role: 'Glass courier',
    mementos: ['Index targeting card', 'Blank courier case'],
    color: '#caa2ff',
    trait: 'Standing still extends Pell’s Borrowed Sight, and her street mirror watches the route for 45s.',
    actions: ['Street Eyes', 'False Delivery', 'Return to Sender'],
    tips: [
      'Place one fragile surveillance mirror here.',
      'Send up to six vehicle echoes to a point for 10s.',
      'After 3s, recall up to five nearby ground units to the mirror.',
    ],
  },
  chitin: {
    name: 'Tik',
    role: 'Chorus keeper',
    mementos: ['Orbital egg case', 'Buried city'],
    color: '#a0f366',
    trait: 'Living Ground lets nearby allies leave short healing trails.',
    actions: ['Listening Shell', 'Sever the Chorus', 'Living District'],
    tips: [
      'Leave a shell here to sense movement for 35s.',
      'Disrupt nearby enemy support for 5s and Legends for 10s.',
      'Grow a fragile heart that heals allies for 40s and feeds on fallen kin.',
    ],
  },
  aurelia: {
    name: 'June',
    role: 'Claims director',
    mementos: ['Landing pennant', 'Sheared coupler'],
    color: '#ffdf87',
    trait: 'Priority Clearance diverts power from a second factory to the nearest one during shortages.',
    actions: ['Executive Override', 'On the Record', '05:17 Photograph'],
    tips: [
      'Transfer reserve shields to nearby allies in critical condition.',
      'Mark the last position and bearing of a visible enemy for 18s.',
      'After 6s, surviving allies still in the photograph regain their lost shields.',
    ],
  },
  rustborn: {
    name: 'Aunt Coil',
    role: 'Recovery chief',
    mementos: ['Foundry wheel', 'Bridge rivet'],
    color: '#ffba64',
    trait: 'Nothing Wasted collects up to six parts from nearby vehicle losses.',
    actions: ['Roadside Workshop', 'One More Mile', 'Good as New'],
    tips: [
      'Deploy for 18s and spend parts repairing nearby vehicles.',
      'Keep a critically damaged vehicle moving for 8s.',
      'Rebuild a nearby friendly wreck in 12s with 40% hull for half its Alloy cost.',
    ],
  },
} as const;

export function earnedMemento(p: CampaignCommandProfileRecord): Memento | undefined {
  if (!p.endingCompleted || !p.lastFreightCard || p.completedMissionIds.length !== 9) return;
  const flags = p.localStoryFlags;
  switch (p.commandId) {
    case 'ironbloom':
      return flags['ironbloom.venn_alive'] === false ? 'second' : 'first';
    case 'glassbone':
      return flags['glassbone.m2.rill_released'] === false ? 'second' : 'first';
    default:
      return ['chitin-lift-nursery', 'aurelia-lift-children', 'rustborn-lift-kitchen'].includes(
        p.lastFreightCard.optionId
      )
        ? 'second'
        : 'first';
  }
}

// Only the cosmetic token crosses the match boundary. No campaign records or profile data.
export function legendRoster(store?: CampaignProfileStore | null): LegendRoster {
  const roster: LegendRoster = {};
  if (store)
    for (const id of Object.keys(LEGENDS) as FactionId[]) {
      const style = store.commands[id].legendMemento ?? earnedMemento(store.commands[id]);
      if (style) roster[id] = style;
    }
  return roster;
}
