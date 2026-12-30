import type {
  CampaignCommandId,
  CampaignHomeVisitId,
  CampaignHomeVisitIndex,
  CampaignMissionIndex,
  SurveyGridCoord,
} from '../types.js';
import { makeMissionId } from '../types.js';
import { operationFor, type Plan } from './book.js';

export type WarHomeChoice = Plan | 'skip';
export interface WarEvidence {
  readonly cell: SurveyGridCoord;
  readonly label: string;
  readonly choice: Plan;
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
  evidence: readonly [[SurveyGridCoord, string], [SurveyGridCoord, string]],
  a: [string, string],
  b: [string, string]
): WarVisit {
  const [district, arrival] = districts[commandId];
  const chapter = ([2, 5, 8] as const)[index - 1];
  const mission = operationFor(makeMissionId(commandId, chapter))!;
  return {
    id: `${commandId}-visit-${index}`,
    commandId,
    chapter,
    district,
    arrival,
    title: mission.title,
    evidence: evidence.map(([cell, label], i) => ({ cell, label, choice: i === 0 ? 'A' : 'B' })),
    choices: { A: { title: a[0], effect: a[1] }, B: { title: b[0], effect: b[1] } },
  };
}

/** Each optional stop previews one of the two refits for the next mission. */
export const WAR_VISITS: readonly WarVisit[] = [
  visit(
    'ironbloom',
    1,
    [
      ['B2', 'Time rack'],
      ['D3', 'Tow eye'],
    ],
    ['Cast a spare screen', 'Two extra K-9 Strikers join the yard.'],
    ['Fortify the west bed', 'Three Blast Walls face the span at B3.']
  ),
  visit(
    'ironbloom',
    2,
    [
      ['A3', 'Stair rail'],
      ['E3', 'Locker queue'],
    ],
    ['Fit breach tools', 'A Blast-Furnace Tank joins the assault.'],
    ['Armor the stair crew', 'Two Arc-Welder Spiders arrive with 50% more hull.']
  ),
  visit(
    'ironbloom',
    3,
    [
      ['B2', 'Bunk plate'],
      ['D3', 'Unsent order'],
    ],
    ['Protect the cab route', 'Two K-9 Strikers and a Spider cover B4.'],
    ['Protect the gun approach', 'An Anvil HK-Tank covers the north approach at B2.']
  ),
  visit(
    'glassbone',
    1,
    [
      ['A3', 'Specimen drawer'],
      ['D3', 'Hospital line'],
    ],
    ['Fit a detector', 'A Refractor Delta-Bike scouts the vault at C3.'],
    ['Shield the memory vault', 'The vault starts with 50% more hull.']
  ),
  visit(
    'glassbone',
    2,
    [
      ['B3', 'Inspection bench'],
      ['D5', 'Intake chute'],
    ],
    ['Adapt the repeater', 'A Prism Gyro-Node and two Shard Skimmers start at B2.'],
    ['Hold the dye pits', 'An Obsidian Wraith starts on the D4 flank.']
  ),
  visit(
    'glassbone',
    3,
    [
      ['A3', 'First cylinder'],
      ['C4', 'Baths exchange'],
    ],
    ['Carry a spare mirror', 'The first mirror order recharges immediately.'],
    ['Equip a second demolition team', 'Two extra Vector Tripods join the strike force.']
  ),
  visit(
    'chitin',
    1,
    [
      ['C5', 'Helmet nest'],
      ['E3', 'Feeding mouth'],
    ],
    ['Grow a lure clutch', 'Three Mantis Stalkers wait at the bend.'],
    ['Harden the west bed', 'Three Carapace Ramparts cover B3.']
  ),
  visit(
    'chitin',
    2,
    [
      ['A5', 'Egg wall'],
      ['C2', 'Crushed hatch'],
    ],
    ['Stock a molt reserve', 'Two Bile Ravagers start at the heart.'],
    ['Extend a feeder', 'A strip of Viridian roots grows toward the B3 bed.']
  ),
  visit(
    'chitin',
    3,
    [
      ['D4', 'First bore'],
      ['C1', 'Pump casing'],
    ],
    ['Breed mortar cover', 'A Spore-Mortar Arachnid joins the hive.'],
    ['Armor hunters', 'Two Karkinos Crushers arrive with 40% more hull.']
  ),
  visit(
    'aurelia',
    1,
    [
      ['B3', 'Landing sheet'],
      ['E3', 'Lost property'],
    ],
    ['Protect the grid', 'Both collectors start with 35% more hull.'],
    ['Arm a patrol', 'Two Vanguard Enforcers and a Lance Fusilier join the yard.']
  ),
  visit(
    'aurelia',
    2,
    [
      ['D3', 'Landing shoe'],
      ['A3', 'Dining room'],
    ],
    ['Power the rail loop', 'An additional power plant supplies the loop at D2.'],
    ['Shield the platform', 'The rail platform starts with 50% more hull.']
  ),
  visit(
    'aurelia',
    3,
    [
      ['B3', 'Transfer order'],
      ['E3', 'Switchboard'],
    ],
    ['Reinforce the lift', 'A spare Halo Barge joins the landing pad.'],
    ['Fit airborne armor', 'Two Seraph Gunships arrive with 30% more hull.']
  ),
  visit(
    'rustborn',
    1,
    [
      ['D3', 'Sight glass'],
      ['B3', 'Sale ledger'],
    ],
    ['Fit a stronger winch', 'An extra Junk-Picker Rig starts beside the yard.'],
    ['Plate the first rig', 'An armored Junk-Picker Rig starts with double hull.']
  ),
  visit(
    'rustborn',
    2,
    [
      ['C2', 'Tow chain'],
      ['D3', 'Folding table'],
    ],
    ['Protect the fold', 'A Brawler Diesel-Tank starts beside the district.'],
    ['Fuel a bait shop', 'The original Garage starts with 75% more hull.']
  ),
  visit(
    'rustborn',
    3,
    [
      ['D4', 'Stove'],
      ['D3', 'Chalk sketch'],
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
