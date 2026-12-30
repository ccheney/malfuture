import type { FactionId } from './types.js';
import type { CampaignCommandProfileRecord, CampaignProfileStore } from './campaign/profiles.js';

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
      'Brace for 12s. Nearby allies take 30% less damage.',
      'Advance behind a directional shield for 15s. Absorbs 600 damage.',
    ],
  },
  glassbone: {
    name: 'Pell',
    role: 'Glass courier',
    mementos: ['Index targeting card', 'Blank courier case'],
    color: '#caa2ff',
    trait: 'Borrowed Sight grows while Pell stands still. A street mirror watches the route for 45s.',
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
      'Silence enemy support nearby for 10s.',
      'Grow a vulnerable heart that heals allies for 40s. Fallen kin feed the district.',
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
      'Move reserve shields to critically hurt allies nearby.',
      'Mark the last position and bearing of a visible enemy for 18s.',
      'In 6s, restore lost shields for survivors still inside the photograph.',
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
