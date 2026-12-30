import type {
  CampaignCommandId,
  CampaignHomeVisitId,
  CampaignHomeVisitIndex,
  CampaignMissionIndex,
  SurveyGridCoord,
} from '../types.js';
import type { Plan } from './book.js';

export type WarHomeChoice = Plan | 'skip';
export interface WarEvidence {
  readonly cell: SurveyGridCoord;
  readonly label: string;
  readonly speaker: string;
  readonly line: string;
}
export interface WarVisit {
  readonly id: CampaignHomeVisitId;
  readonly commandId: CampaignCommandId;
  readonly chapter: CampaignMissionIndex;
  readonly district: string;
  readonly arrival: SurveyGridCoord;
  readonly title: string;
  readonly evidence: readonly WarEvidence[];
  readonly choices: Readonly<Record<Plan, { readonly title: string; readonly effect: string }>>;
}

const districts = {
  ironbloom: ['Time Office', 'C3'],
  glassbone: ['Dead-Letter Office', 'C2'],
  chitin: ['Twin Seep Nursery', 'C3'],
  aurelia: ['Salt Quay Hotel', 'C3'],
  rustborn: ['Rolling Garage', 'C4'],
} as const;

function visit(
  commandId: CampaignCommandId,
  index: CampaignHomeVisitIndex,
  title: string,
  evidence: readonly [SurveyGridCoord, string, string, string][],
  a: [string, string],
  b: [string, string]
): WarVisit {
  const [district, arrival] = districts[commandId];
  return {
    id: `${commandId}-visit-${index}`,
    commandId,
    chapter: ([2, 5, 8] as const)[index - 1],
    district,
    arrival,
    title,
    evidence: evidence.map(([cell, label, speaker, line]) => ({ cell, label, speaker, line })),
    choices: { A: { title: a[0], effect: a[1] }, B: { title: b[0], effect: b[1] } },
  };
}

/** The room after each battle holds two optional, physical pieces of evidence. These
 * describe events that survive either plan. Branch-specific outcomes remain in the field record. */
export const WAR_VISITS: readonly WarVisit[] = [
  visit(
    'ironbloom',
    1,
    'One card still running',
    [
      [
        'B2',
        'Time rack',
        'Tack',
        'May’s card is still in the clock. Leave it. Every minute she’s missing, the Works owes her money.',
      ],
      [
        'D3',
        'Tow eye',
        'Rigger',
        'The hook sheared from the inside. Someone fought that tow all the way to Number Two.',
      ],
    ],
    ['Cast a spare screen', 'Two extra K-9 Strikers join the yard.'],
    ['Fortify the west bed', 'Three Blast Walls face the span at B3.']
  ),
  visit(
    'ironbloom',
    2,
    'Twenty-six clocks',
    [
      [
        'A3',
        'Stair rail',
        'Tack',
        'Count the grease marks. Every hand on the night shift went down those stairs. Nobody came back up.',
      ],
      [
        'E3',
        'Locker queue',
        'Rigger',
        'We can open the shelter with a wrench. We’ll have to take the mill to get one close enough.',
      ],
    ],
    ['Fit breach tools', 'A Blast-Furnace Tank joins the assault.'],
    ['Armor the stair crew', 'Two Arc-Welder Spiders arrive with 50% more hull.']
  ),
  visit(
    'ironbloom',
    3,
    'A shell in the bunkroom',
    [
      ['B2', 'Bunk plate', 'Rigger', 'Rifling matches our guns. I know because I cut it.'],
      [
        'D3',
        'Unsent order',
        'Tack',
        'Same voice on both orders. One says to fire on a dormitory. The other says the dormitory fired first.',
      ],
    ],
    ['Protect the cab route', 'Two K-9 Strikers and a Spider cover B4.'],
    ['Protect the gun approach', 'An Anvil HK-Tank covers the north approach at B2.']
  ),

  visit(
    'glassbone',
    1,
    'Autopsy of a voice',
    [
      ['A3', 'Specimen drawer', 'Pell', 'First copy. Second copy. The third has teeth marks in it. Those are new.'],
      [
        'D3',
        'Hospital line',
        'Operator',
        'The cable went dark at midnight. At one, a patient called from a severed end.',
      ],
    ],
    ['Fit a detector', 'A Refractor Delta-Bike scouts the vault at C3.'],
    ['Shield the memory vault', 'The vault starts with 50% more hull.']
  ),
  visit(
    'glassbone',
    2,
    'One continuous cut',
    [
      [
        'B3',
        'Inspection bench',
        'Pell',
        'That line isn’t a scratch. It’s the join between two trains leaving the same station.',
      ],
      [
        'D5',
        'Intake chute',
        'Operator',
        'Seventeen more orders from the same machine. The fleet is still obeying them.',
      ],
    ],
    ['Adapt the repeater', 'A Prism Gyro-Node and two Shard Skimmers start at B2.'],
    ['Hold the dye pits', 'An Obsidian Wraith starts on the D4 flank.']
  ),
  visit(
    'glassbone',
    3,
    'The voice we buried',
    [
      ['A3', 'First cylinder', 'Pell', 'You were nine when we took this impression. There should have been one copy.'],
      [
        'C4',
        'Baths exchange',
        'Operator',
        'The water is hot enough to scald. The archive below it is drawing more power than the whole hospital.',
      ],
    ],
    ['Carry a spare mirror', 'The first mirror order recharges immediately.'],
    ['Equip a second demolition team', 'Two extra Vector Tripods join the strike force.']
  ),

  visit(
    'chitin',
    1,
    'What came back',
    [
      ['C5', 'Helmet nest', 'Foreman’s recording', 'Did you hear that? It called my son by his name.'],
      ['E3', 'Feeding mouth', 'Colony', 'The hard men return to their dead. Keep one voice warm.'],
    ],
    ['Grow a lure clutch', 'Three Mantis Stalkers wait at the bend.'],
    ['Harden the west bed', 'Three Carapace Ramparts cover B3.']
  ),
  visit(
    'chitin',
    2,
    'A mold for teeth',
    [
      ['A5', 'Egg wall', 'Colony', 'The foot strikes. The shell remembers the space beneath the foot.'],
      [
        'C2',
        'Crushed hatch',
        'Seismic trace',
        'One strike every four breaths. The wheel behind it turns twice as fast.',
      ],
    ],
    ['Stock a molt reserve', 'Two Bile Ravagers start at the heart.'],
    ['Extend a feeder', 'A strip of Viridian roots grows toward the B3 bed.']
  ),
  visit(
    'chitin',
    3,
    'Two mouths in the floor',
    [
      ['D4', 'First bore', 'Colony', 'These teeth turn left. The others turn right. Let each taste the other.'],
      ['C1', 'Pump casing', 'Trapped driller', 'Water stopped moving. Something’s still drinking.'],
    ],
    ['Breed mortar cover', 'A Spore-Mortar Arachnid joins the hive.'],
    ['Armor hunters', 'Two Karkinos Crushers arrive with 40% more hull.']
  ),

  visit(
    'aurelia',
    1,
    'The carbon copy',
    [
      ['B3', 'Landing sheet', 'June', 'I wrote every name twice. Only one sheet went upstairs.'],
      [
        'E3',
        'Lost property',
        'Porter',
        'The fleet asked us to post these boots to the families. They didn’t give us any addresses.',
      ],
    ],
    ['Protect the grid', 'Both collectors start with 35% more hull.'],
    ['Arm a patrol', 'Two Vanguard Enforcers and a Lance Fusilier join the yard.']
  ),
  visit(
    'aurelia',
    2,
    'The fleet’s own mark',
    [
      ['D3', 'Landing shoe', 'June', 'It came off with the rust. That stamp belongs to our own gunnery school.'],
      ['A3', 'Dining room', 'Porter', 'Our guests have ordered supper for a train crew that hasn’t come home.'],
    ],
    ['Power the rail loop', 'An additional power plant supplies the loop at D2.'],
    ['Shield the platform', 'The rail platform starts with 50% more hull.']
  ),
  visit(
    'aurelia',
    3,
    'A flag for an empty room',
    [
      [
        'B3',
        'Transfer order',
        'June',
        'He left in a launch with six empty seats. The office keeps ordering us to hold for him.',
      ],
      ['E3', 'Switchboard', 'Porter', 'Two callers have his key. Neither knows the room number.'],
    ],
    ['Reinforce the lift', 'A spare Halo Barge joins the landing pad.'],
    ['Fit airborne armor', 'Two Seraph Gunships arrive with 30% more hull.']
  ),

  visit(
    'rustborn',
    1,
    'An unpaid survey',
    [
      ['D3', 'Sight glass', 'Aunt Coil', 'Those are my marks. I measured that road with a string and a bad knee.'],
      ['B3', 'Sale ledger', 'Mechanic', 'Somebody paid for the survey in reclaimed steel. More where that came from.'],
    ],
    ['Fit a stronger winch', 'An extra Junk-Picker Rig starts beside the yard.'],
    ['Plate the first rig', 'An armored Junk-Picker Rig starts with double hull.']
  ),
  visit(
    'rustborn',
    2,
    'Something on the hook',
    [
      ['C2', 'Tow chain', 'Mechanic', 'That last link was red-hot. The thing on the other end kept climbing.'],
      [
        'D3',
        'Folding table',
        'Aunt Coil',
        'Fold the shop and it goes cold. Let the furnace run and we can point those teeth anywhere.',
      ],
    ],
    ['Protect the fold', 'A Brawler Diesel-Tank starts beside the district.'],
    ['Fuel a bait shop', 'The original Garage starts with 75% more hull.']
  ),
  visit(
    'rustborn',
    3,
    'Cold supper',
    [
      ['D4', 'Stove', 'Mechanic', 'Found this in a tree. The pan was still wired to the burner.'],
      ['D3', 'Chalk sketch', 'Aunt Coil', 'That mine door opens out. We’re going in. Find me an axle.'],
    ],
    ['Reinforce the workshop', 'The workshop starts with 75% more hull.'],
    ['Armor the ram', 'The first rebuilt War-Rig gains 50% more hull.']
  ),
];

export function homeForChapter(command: CampaignCommandId, chapter: CampaignMissionIndex): WarVisit | undefined {
  return WAR_VISITS.find((v) => v.commandId === command && v.chapter === chapter);
}
export function visitForId(id: CampaignHomeVisitId): WarVisit | undefined {
  return WAR_VISITS.find((v) => v.id === id);
}
