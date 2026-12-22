/**
 * Campaign 12-day calendar, historical timeline, 6 tracked continuity anchors,
 * fixed-vs-local rule separation, shared-battle reconciliations, 10 Last Lift
 * passenger outcomes, and author-note exclusion registry (Issue #327).
 */

import {
  authorExclusion,
  battleReconciliation,
  checkpoint,
  fixedRule,
  liftOutcome,
  localRule,
  src,
  type AuthorNoteExclusion,
  type CalendarDayEntry,
  type CampaignCalendarDay,
  type CampaignCommandId,
  type CampaignMissionId,
  type CityArchiveItemRecord,
  type FixedEventRule,
  type HistoricalMilestone,
  type LocalChoiceRule,
  type PassengerOutcome,
  type SharedBattleReconciliation,
  type TrackedContinuityAnchor,
  type TrackedContinuityAnchorId,
} from './types.js';

// ---------------------------------------------------------------------------
// 12-Day Campaign Calendar (aligned with docs/campaign/notes.md & city/press.md)
// ---------------------------------------------------------------------------

function dayRow(
  day: CampaignCalendarDay,
  slots: readonly [
    readonly [CampaignMissionId | undefined, string],
    readonly [CampaignMissionId | undefined, string],
    readonly [CampaignMissionId | undefined, string],
    readonly [CampaignMissionId | undefined, string],
    readonly [CampaignMissionId | undefined, string],
  ],
  pressTitle: string,
  keyTimestamps: readonly string[],
  sharedBattleIds: readonly string[]
): CalendarDayEntry {
  const mk = (pair: readonly [CampaignMissionId | undefined, string]) =>
    Object.freeze(pair[0] ? { missionId: pair[0], label: pair[1] } : { label: pair[1] });
  return Object.freeze({
    day,
    ironbloom: mk(slots[0]),
    glassbone: mk(slots[1]),
    chitin: mk(slots[2]),
    aurelia: mk(slots[3]),
    rustborn: mk(slots[4]),
    pressTitle,
    keyTimestamps: Object.freeze([...keyTimestamps]),
    sharedBattleIds: Object.freeze([...sharedBattleIds]),
  });
}

export const CAMPAIGN_CALENDAR: readonly CalendarDayEntry[] = Object.freeze([
  dayRow(
    1,
    [
      ['ironbloom-01', '1 · Shift buses'],
      ['glassbone-01', '1 · Medicine'],
      ['chitin-01', '1 · Tik'],
      ['aurelia-01', '1 · Sea gate'],
      ['rustborn-01', '1 · First tow'],
    ],
    'Day 1 · The 5:17 tide',
    [
      '05:17 sea gate opened & final white front begins',
      '05:40 first Glassbone blackout run',
      'Dusk Night Service guarantee suspended',
    ],
    ['nine-rubbing']
  ),
  dayRow(
    2,
    [
      ['ironbloom-02', '2 · Spare ring'],
      ['glassbone-02', '2 · Pharmacies'],
      ['chitin-02', '2 · Hooks'],
      ['aurelia-02', '2 · Seedlings'],
      ['rustborn-02', '2 · Toll'],
    ],
    'Day 2 · Asterisks at the end of a life',
    ['Evening shift pharmacies', 'Fen quotes 9 days to seedling maturity (Day 12 deadline)'],
    []
  ),
  dayRow(
    3,
    [
      ['ironbloom-03', '3 · Mold'],
      ['glassbone-03', '3 · Ribs'],
      [undefined, '—'],
      [undefined, '—'],
      ['rustborn-03', '3 · Scrap contract'],
    ],
    'Day 3 · The door tax',
    ['Welders circulate picture of the spare ring', 'Clearance deadline by sundown'],
    ['acid-bridgehead']
  ),
  dayRow(
    4,
    [
      [undefined, '—'],
      [undefined, '—'],
      ['chitin-03', '3 · Clutches'],
      ['aurelia-03', '3 · Reserve tanks'],
      [undefined, '—'],
    ],
    'Day 4 · Visitors',
    ['Gold fleet declares nursery reserve adequate'],
    ['vitrix-basin']
  ),
  dayRow(
    5,
    [
      ['ironbloom-04', '4 · Stations'],
      ['glassbone-04', '4 · Receipt'],
      ['chitin-04', '4 · Harnesses'],
      ['aurelia-04', '4 · Deeds'],
      ['rustborn-04', '4 · Free span'],
    ],
    'Day 5 · The road buys a road',
    ['Old weigh slip clears Saint Orra’s Hospital', 'Night Service viaduct broadcast after Mission 4'],
    ['maglev-ringline', 'harbor-exchange']
  ),
  dayRow(
    6,
    [
      ['ironbloom-05', '5 · Mill'],
      ['glassbone-05', '5 · Witness'],
      [undefined, '—'],
      [undefined, '—'],
      ['rustborn-05', '5 · Pencil survey'],
    ],
    'Day 6 · What the boy saw',
    ['Pell admits false signature on open line', 'Sunday uncovers floor survey'],
    []
  ),
  dayRow(
    7,
    [
      [undefined, '—'],
      [undefined, '—'],
      ['chitin-05', '5 · Molt'],
      ['aurelia-05', '5 · Trains'],
      [undefined, '—'],
    ],
    'Day 7 · Rail report',
    [
      'Dispatch board shows tire tracks under closed viaduct lamp (limousine rescue)',
      'Ilse leaves bread-tin note on Milk Street',
    ],
    []
  ),
  dayRow(
    8,
    [
      ['ironbloom-06', '6 · Quarry'],
      ['glassbone-06', '6 · Pool'],
      ['chitin-06', '6 · Nursery'],
      ['aurelia-06', '6 · Starshield'],
      ['rustborn-06', '6 · Test squares'],
    ],
    'Day 8 · Tide tables suspended',
    [
      'Dispatch board viaduct stop now empty',
      'Double whistle links north quarry & south nursery',
      'June steps into Sunday’s kitchen',
    ],
    ['slag-delta', 'terrace-mesa']
  ),
  dayRow(
    9,
    [
      [undefined, 'Assembly delegates travel'],
      [undefined, 'Pell testifies'],
      [undefined, 'Tik sleeps'],
      [undefined, 'June counts'],
      [undefined, 'Sunday draws'],
    ],
    'Day 9 · How to pack for Saturday',
    ['Quiet travel & testimony day; no field battles'],
    []
  ),
  dayRow(
    10,
    [
      ['ironbloom-07', '7 · Recall'],
      ['glassbone-07', '7 · Black car'],
      ['chitin-07', '7 · Silence'],
      ['aurelia-07', '7 · Vote'],
      ['rustborn-07', '7 · Street number'],
    ],
    'Day 10 · The tolerable hour',
    [
      'Public hearing & 40-stop vote at Pentad',
      'Emil Carr 19th death anniversary',
      'Night test weights pass on all 40 lines',
    ],
    ['pentad-hearing']
  ),
  dayRow(
    11,
    [
      ['ironbloom-08', '8 · Key'],
      ['glassbone-08', '8 · Stair'],
      ['chitin-08', '8 · Mother'],
      ['aurelia-08', '8 · Receivers'],
      ['rustborn-08', '8 · Tractors'],
    ],
    'Day 11 · The last regular edition',
    [
      'Morning: clinic lamp stays lit with switch removed',
      'Bast sets the 7 Prince of the Sea names',
      'Bell located in baths grease',
    ],
    []
  ),
  dayRow(
    12,
    [
      ['ironbloom-09', '9 · Gate'],
      ['glassbone-09', '9 · Find'],
      ['chitin-09', '9 · Filter run'],
      ['aurelia-09', '9 · Pier'],
      ['rustborn-09', '9 · Road'],
    ],
    'Day 12 · One sheet pulled by hand',
    [
      '04:10 Glassbone lift',
      '04:19 Chitin filter',
      '04:31 Rustborn mine',
      '04:46 Aurelia pier',
      '04:55 Ironbloom gate',
      '05:02 Joint Yard & Fracture',
    ],
    ['day12-relay']
  ),
]);

// ---------------------------------------------------------------------------
// Historical & Post-Fracture Timeline Audit (Year -23 .. Year 84)
// ---------------------------------------------------------------------------

function milestone(
  id: string,
  yearLabel: string,
  relativeYear: number,
  summary: string,
  file: string,
  section: string
): HistoricalMilestone {
  return Object.freeze({ id, yearLabel, relativeYear, summary, source: src(file, section) });
}

export const HISTORICAL_TIMELINE: readonly HistoricalMilestone[] = Object.freeze([
  milestone(
    'hist-y-23',
    'Year -23',
    -23,
    'Chrome Optics founded in Garment Ward.',
    'docs/campaign/city/exchange.md',
    'Chrome Optics'
  ),
  milestone(
    'hist-y-16',
    'Year -16',
    -16,
    'Ila Sen (age 26) films brother Od with the hanging toilet water ring (Reel A).',
    'docs/campaign/city/ships.md',
    'Reel A · Sixteen years before departure'
  ),
  milestone(
    'hist-y-0',
    'Year 0',
    0,
    'Night of the ships: evacuation fleet departs early; Ila promises Last District and dies at the pumps; Nim hides the Bell; Pell signs false receipt; Sunday goes on wheels.',
    'docs/campaign/vesper.md',
    'The night of the ships · Year 0'
  ),
  milestone(
    'hist-y-1',
    'Year 1',
    1,
    'Clean Genomics founded after Hesta sells one loose tooth.',
    'docs/campaign/city/exchange.md',
    'Clean Genomics'
  ),
  milestone(
    'hist-y-3',
    'Year 3',
    3,
    'Prince of the Sea lodging house steam loss kills seven workers; Sella gives crane deposition.',
    'docs/campaign/city/seven-rooms.md',
    '2 · Deposition of a traveling crane, Year 3'
  ),
  milestone(
    'hist-y-4',
    'Year 4',
    4,
    'Brass & Child founded (wage advances against future bodies).',
    'docs/campaign/city/exchange.md',
    'Brass & Child'
  ),
  milestone(
    'hist-y-8',
    'Year 8',
    8,
    'Venn records Gate Forty-Seven’s first proxy vote.',
    'docs/campaign/operations/ironbloom/05.md',
    'Trip the rollers'
  ),
  milestone(
    'hist-y-9',
    'Year 9',
    9,
    'Veranda raised in company nursery from first tooth.',
    'docs/campaign/city/inside.md',
    'The spare bed, Year 9'
  ),
  milestone(
    'hist-y-11',
    'Year 11',
    11,
    'Solicitor advises numbered plaque instead of worker names at the Prince.',
    'docs/campaign/city/seven-rooms.md',
    '4 · The list, Year 11'
  ),
  milestone(
    'hist-y-12',
    'Year 12',
    12,
    'Index founded by subscribers of medical courier service.',
    'docs/campaign/city/exchange.md',
    'Index'
  ),
  milestone(
    'hist-y-14',
    'Year 14',
    14,
    'Director Gale transfers Year 0 road accounts to inland subsidiary for one coin.',
    'docs/campaign/city/exchange.md',
    'Orbital Credit'
  ),
  milestone(
    'hist-y-17',
    'Year 17',
    17,
    'Emergency orchestra radiator broadcast rescues missing apartment block (Radio #1).',
    'docs/campaign/city/radio.md',
    '1 · The emergency orchestra, Year 17'
  ),
  milestone(
    'hist-y-18',
    'Year 18',
    18,
    'Last load on Number Two Works white-faced scale (NINETY FOUR).',
    'docs/campaign/operations/ironbloom/02.md',
    'Punch in'
  ),
  milestone(
    'hist-y-28',
    'Year 28',
    28,
    'Mrs. Lida Sesil recites the seven Prince workers on a cookery radio broadcast.',
    'docs/campaign/city/seven-rooms.md',
    '5 · Tape from a cookery program, Year 28'
  ),
  milestone(
    'hist-y-36',
    'Year 36',
    36,
    'Lift company buys Thursday 4–5 a.m. radio silence hour (Radio #2).',
    'docs/campaign/city/radio.md',
    '2 · Public auction of an hour, Year 36'
  ),
  milestone(
    'hist-y-39',
    'Year 39',
    39,
    'Union refuses dues refund for Gate Forty-Seven ("apply again as a wall").',
    'docs/campaign/operations/ironbloom/03.md',
    'The papers'
  ),
  milestone(
    'hist-y-41',
    'Year 41',
    41,
    'Neon Exchange clerk Ines Luck dies; her blue-pencil hand is later imitated.',
    'docs/campaign/city/exchange.md',
    'Who owns the weather'
  ),
  milestone(
    'hist-y-49',
    'Year 49',
    49,
    'Four Highway Company observes a two-flatbed house overtaking itself.',
    'docs/campaign/city/exchange.md',
    'The Four Highway Company'
  ),
  milestone(
    'hist-y-52',
    'Year 52',
    52,
    'Five factions sign the Night Service agreement; first night bus report (Radio #3).',
    'docs/campaign/vesper.md',
    'The peace that made the war possible'
  ),
  milestone(
    'hist-y-56',
    'Year 56',
    56,
    'Harbor Light becomes free at the ferry terminal.',
    'docs/campaign/city/press.md',
    'The morning paper'
  ),
  milestone(
    'hist-y-59',
    'Year 59',
    59,
    'Song for thirty-two front teeth becomes a regional mine hit (Radio #4).',
    'docs/campaign/city/radio.md',
    '4 · The song for thirty-two front teeth, Year 59'
  ),
  milestone(
    'hist-y-61',
    'Year 61',
    61,
    'Old passenger records snoring ride inside shift bus May.',
    'docs/campaign/operations/ironbloom/01.md',
    'Things within reach'
  ),
  milestone(
    'hist-y-62',
    'Year 62',
    62,
    'Bast writes undelivered letter to Mrs. Sesil about court permission for the seven names.',
    'docs/campaign/city/seven-rooms.md',
    '6 · Undelivered company post, Year 62'
  ),
  milestone(
    'hist-y-64',
    'Year 64',
    64,
    'Emil Carr, last known human on Vesper, dies on the short pier (Reel F; 19 years before Year 83).',
    'docs/campaign/city/ships.md',
    'Reel F · Year 64'
  ),
  milestone(
    'hist-y-68',
    'Year 68',
    68,
    'Ilse leases Number 18, Higher Street using the memory of meeting her wife.',
    'docs/campaign/city/higher.md',
    'The lease, Year 68'
  ),
  milestone(
    'hist-y-71',
    'Year 71',
    71,
    'Dema Sol explains east/west pressings on air ("Mr. Pol. We found the key.", Radio #5).',
    'docs/campaign/city/radio.md',
    '5 · Readers write to Dema Sol, Year 71'
  ),
  milestone(
    'hist-y-80',
    'Year 80',
    80,
    'Kite hotel-light caller courts coastal driver on Noreen Fruit’s show (Radio #6).',
    'docs/campaign/city/radio.md',
    '6 · Late calls with Noreen Fruit, Year 80'
  ),
  milestone(
    'hist-y-81',
    'Year 81',
    81,
    'Starlight Sunday matinee prints six-reel program.',
    'docs/campaign/city/ships.md',
    'The last film with people in it'
  ),
  milestone(
    'hist-y-82',
    'Year 82',
    82,
    'Neon Exchange annual review published; Pia reveals her own name after 13 years.',
    'docs/campaign/city/exchange.md',
    'Notice to holders'
  ),
  milestone(
    'hist-y-83',
    'Year 83 (Days 1–12)',
    83,
    'Campaign war: sea gates open at 05:17 on Day 1; Fracture occurs at 05:02 on Day 12.',
    'docs/campaign/vesper.md',
    'Day one · Year 83'
  ),
  milestone(
    'hist-y-84',
    'Year 84 (Month 11–12)',
    84,
    'Containment gap design published at Month 11; first Core heist on Blackout Megaplex; Sunday’s odometer rolls to zero near first anniversary.',
    'docs/campaign/fracture.md',
    'How to carry a sun'
  ),
]);

// ---------------------------------------------------------------------------
// Tractor Count Deterministic Rules (rustborn-08 -> rustborn-09 -> last-lift)
// ---------------------------------------------------------------------------

export const TRACTOR_COUNT_RULES = Object.freeze({
  min: 1,
  max: 9,
  baseWindowSeconds: 90,
  bonusSecondsPerExtraTractor: 6,
  computeCrossingWindowSeconds(survivingTractors: number): number {
    const clamped = Math.max(1, Math.min(9, Math.floor(survivingTractors)));
    return 90 + 6 * (clamped - 1);
  },
  computeBellCount(survivingTractors: number): number {
    return Math.max(1, Math.min(9, Math.floor(survivingTractors)));
  },
});

// ---------------------------------------------------------------------------
// Ten Passenger Outcomes (5 Approach Roads × 2 Groups = 10 Outcomes)
// ---------------------------------------------------------------------------

export const TEN_PASSENGER_OUTCOMES: readonly PassengerOutcome[] = Object.freeze([
  liftOutcome(
    'outcome-ironbloom-dies',
    'ironbloom',
    'The foundry road',
    'Old mold crew & die cutters (Sunday best, hand tools)',
    'Contractors with portable traveling shop',
    'shared-last-lift-foundry-road',
    'Every worker steps off holding a hot rivet gifted by the contractors; across the gap the contractors begin dismantling their shop to build another lift.',
    'The die cutters cast the new hull’s blank name strip while the left-behind contractors dictate names letter by letter over hissing radio.',
    'If Venn survived ironbloom-08 he whispers the old gate weight to the operator; otherwise a green driving instructor reads it off the casting.',
    src('docs/campaign/operations/last-lift.md', 'The foundry road', [44, 57])
  ),
  liftOutcome(
    'outcome-ironbloom-shop',
    'ironbloom',
    'The foundry road',
    'Contractors with portable traveling shop',
    'Old mold crew & die cutters',
    'shared-last-lift-foundry-road',
    'The shop crew finishes a matching clamp on the way up; six months of chalk diagrams over radio teach the new slab how to cut a die.',
    'The contractors forge the new hull’s blank name strip while the left-behind die cutters dictate names letter by letter over radio.',
    'If Venn survived ironbloom-08 he whispers the old gate weight to the operator; otherwise a green driving instructor reads it off the casting.',
    src('docs/campaign/operations/last-lift.md', 'The foundry road', [44, 57])
  ),
  liftOutcome(
    'outcome-glassbone-racks',
    'glassbone',
    'The signal road',
    'Asta’s glass racks (retired runners & oldest walkable lower-city map)',
    'Young dispatchers with new address charts',
    'shared-last-lift-signal-road',
    'First shared picture on the new slab shows a corner shop from eighty years ago; the young office below radios up asking the price of fresh pears.',
    'The young dispatch office across the gap sends a courier with a keyboard to teach Pell the departure chime.',
    'Pell stamps the freight card; if Rill kept his voice in glassbone-02, he reads the number aloud with his mouth wide open.',
    src('docs/campaign/operations/last-lift.md', 'The signal road', [58, 71])
  ),
  liftOutcome(
    'outcome-glassbone-charts',
    'glassbone',
    'The signal road',
    'Young dispatchers with new address charts',
    'Asta’s glass racks (retired runners)',
    'shared-last-lift-signal-road',
    'The young office draws Asta’s street past the rock edge; the old runners below radio their first correction before the ink dries: Number 18 belongs on the other side.',
    'The retired hospital wing across the gap sends a courier with a keyboard to teach Pell the departure chime.',
    'Pell stamps the freight card; if Rill kept his voice in glassbone-02, he reads the number aloud with his mouth wide open.',
    src('docs/campaign/operations/last-lift.md', 'The signal road', [58, 71])
  ),
  liftOutcome(
    'outcome-chitin-long-mother',
    'chitin',
    'The mine road',
    'Long Mother’s great folded body (including curled foot)',
    'Warm nursery with new clutches & nurses',
    'shared-last-lift-mine-road',
    'A huge eye opens over the slab rim, sees silver fish in a floating ball of water, and invents a one-part tune to sing what she saw to the young across the gap.',
    'Folded shed-skin letter reveals Tik rode across with the left-behind nursery ("For you").',
    'Never cut to Tik during the ascent; only the epilogue letter discloses her ride.',
    src('docs/campaign/operations/last-lift.md', 'The mine road', [72, 83])
  ),
  liftOutcome(
    'outcome-chitin-nursery',
    'chitin',
    'The mine road',
    'Warm nursery with new clutches & nurses',
    'Long Mother’s great folded body',
    'shared-last-lift-mine-road',
    'A child makes a little bed by the door expecting a second car; Long Mother calls to ask if she will be warm and a chorus of assurance rattles every spoon.',
    'Folded shed-skin letter reveals Tik stayed across the gap with Long Mother ("For you").',
    'Never cut to Tik during the ascent; only the epilogue letter discloses her ride.',
    src('docs/campaign/operations/last-lift.md', 'The mine road', [72, 83])
  ),
  liftOutcome(
    'outcome-aurelia-pots',
    'aurelia',
    'The fleet road',
    'Fen & gardeners with tools in coats and tagged potted seedlings',
    'Station children in height order sharing gold faces',
    'shared-last-lift-fleet-road',
    'Each luggage-tagged pot arrives safely; a face without a chin calls the public booth that night asking how much its hands have grown.',
    'June spends mornings in the claims office interviewing station children over the radio for the new bodies.',
    'Director Gale’s guest chair arrives either way under a handwritten company order classifying it as part of the room.',
    src('docs/campaign/operations/last-lift.md', 'The fleet road', [84, 99])
  ),
  liftOutcome(
    'outcome-aurelia-children',
    'aurelia',
    'The fleet road',
    'Station children in height order sharing gold faces',
    'Fen & gardeners with potted seedlings',
    'shared-last-lift-fleet-road',
    'June teaches a little one whose turn it is to blink; gardeners on the far slab keep the camera aimed at soil until a knuckle rises through it.',
    'The children crowd June’s receiver to hear the gardeners across the gap describe how tall their seedling bodies are getting.',
    'Director Gale’s guest chair arrives either way under a handwritten company order classifying it as part of the room.',
    src('docs/campaign/operations/last-lift.md', 'The fleet road', [84, 99])
  ),
  liftOutcome(
    'outcome-rustborn-school',
    'rustborn',
    'The school road',
    'Wet rolling school packed with rescued mine workers',
    'Sunday the warm kitchen with Aunt Coil & broken axle',
    'shared-last-lift-school-road',
    'Last tray out the kitchen window holds sandwiches for every child on the roll including the absent one; Coil tosses the pie tin in and someone radios back for the name of the pickle.',
    'Player plants half of Kite’s black soil in a hubcap and puts the rest on the return truck to Sunday across the gap.',
    'First earth shipment from Kite is addressed to the exact street name minted in rustborn-07; Sunday can still reach the research station later.',
    src('docs/campaign/operations/last-lift.md', 'The school road', [100, 113])
  ),
  liftOutcome(
    'outcome-rustborn-kitchen',
    'rustborn',
    'The school road',
    'Sunday the warm kitchen with Aunt Coil',
    'Wet rolling school packed with rescued mine workers',
    'shared-last-lift-school-road',
    'The school rings its cast-iron bell once for each surviving tractor (1–9); after the cable leaves the drum, Coil keeps ringing with pliers on a pan handle.',
    'Scrapjack and Sunday spread Kite’s black soil together in a baking tray before the odometer turns through zeroes and the first knock sounds in 84 years.',
    'Exact bell count matches surviving tractorCount (1–9) from rustborn-08; first earth shipment uses the street name minted in rustborn-07.',
    src('docs/campaign/operations/last-lift.md', 'The school road', [100, 113])
  ),
]);

// ---------------------------------------------------------------------------
// Six Required Tracked Continuity Anchors
// ---------------------------------------------------------------------------

export const TRACKED_CONTINUITY_ANCHORS: readonly TrackedContinuityAnchor[] = Object.freeze([
  Object.freeze({
    id: 'ticket',
    title: 'The Nine’s Punched Ticket (Paper Disk)',
    summary:
      'Nim’s Year 0 freight transfer ticket (31 kg to Pentad inspection shop) punched on Day 1 dawn, rubbed by all five commands, and found in the Striker’s tray at the Fracture.',
    fixedInvariants: Object.freeze([
      'The original ticket stays inside the Nine’s brass punch on Day 1; all five advance parties take only a rubbing.',
      'A circular punched paper disk falls through the tram floor at dawn on Day 1 and rests in the K-9 Striker’s cargo tray after docking on Day 12.',
      'The ticket bears the 31 kg Bell weight and courier shorthand pointing to the Pentad inspection shop.',
    ]),
    localVariations: Object.freeze([
      'Each command notices a faction-specific resonance on its rubbing (foundry stamp, courier shorthand, bell matching Sunday’s pan).',
      'In the after-action photograph the punched disk sits beside whichever local passenger freight card the player chose.',
    ]),
    checkpoints: Object.freeze([
      checkpoint(
        0,
        'broadcast-1-missing-note',
        'Disk of ticket paper falls through hole in the Nine’s floor at dawn.',
        'fixed',
        src('docs/campaign/interludes.md', 'The missing note · Before the first field order', [31, 31])
      ),
      checkpoint(
        1,
        'rustborn-01',
        'Five advance parties read the same ticket; driver gives rubbings while keeping the card.',
        'fixed',
        src('docs/campaign/rustborn.md', '1 · Cash on collection · Rustbasin Gulch, day 1', [21, 26])
      ),
      checkpoint(
        11,
        'glassbone-08',
        'Pell finds the matching weight ticket in the baths freight office wire basket.',
        'fixed',
        src('docs/campaign/glassbone.md', '8 · The address on the back · The baths, day 11', [99, 99])
      ),
      checkpoint(
        12,
        'the-fracture-last-lift',
        'Circular punched paper disk lies in the Striker’s cargo tray after Fracture and appears in the after-action photo.',
        'fixed',
        src('docs/campaign/fracture.md', 'The Fracture', [114, 114])
      ),
    ]),
  }),
  Object.freeze({
    id: 'blueSquare',
    title: 'Tik’s Blue Square (Goggle Enamel & Scale Marking)',
    summary:
      'Nim’s chipped blue swimming-goggle enamel becomes the Covenant’s first sunrise; on Day 8 Tik touches the south scale camera with blue chalk so the north arm draws a blue square on the quarry block.',
    fixedInvariants: Object.freeze([
      'Quarry foreman stands in the north while Chitin young see Tack through the south scale camera.',
      'The remote marking arm copies Tik’s blue square onto the north test block when the last root is severed on Day 8.',
      'The blue square is Tik’s first attempt to show someone outside the Covenant where the blue sky came from.',
    ]),
    localVariations: Object.freeze([
      'Whether the workers’ written reply arrives by barge impressions, postal stamp station, or hands on the block depends on local errands.',
      'In glassbone-06 the chalky piece of blue goggle enamel is spotted under a wire basket on the tile apron and left for Tik.',
    ]),
    checkpoints: Object.freeze([
      checkpoint(
        8,
        'glassbone-06',
        'Chalky curved piece of blue enamel sits under a wire basket on the baths tile apron, left for Tik.',
        'local',
        src('docs/campaign/operations/glassbone/06.md', 'The well', [55, 55])
      ),
      checkpoint(
        8,
        'ironbloom-06',
        'Remote marking arm draws a blue square on the northern test block as the scales decouple.',
        'fixed',
        src('docs/campaign/operations/ironbloom/06.md', 'The spillway', [47, 47])
      ),
      checkpoint(
        8,
        'chitin-06',
        'Tik touches the south scale camera with a blue claw / chalk to trace the pool onto the north block.',
        'fixed',
        src('docs/campaign/operations/chitin/06.md', 'The full weight', [47, 48])
      ),
    ]),
  }),
  Object.freeze({
    id: 'officePrint',
    title: 'Harbor Exchange Deed Office Print (One-Coin Sale)',
    summary:
      'Continuous cream print roll from the mobile deed office proving Director Gale transferred Year 0 road accounts to an inland subsidiary in Year 14 for a single coin.',
    fixedInvariants: Object.freeze([
      'Preexisting road charges date to Year 0; Gale transferred rights to the subsidiary in Year 14 for one coin.',
      'Aurelia’s Hostile Auditor always takes the mobile printer on Day 5 and runs the 90-second certified copy.',
      'Sunday and the rolling town always escape across the free span while the deed prints.',
    ]),
    localVariations: Object.freeze([
      'A quick Scrapjack delivering a marigold saucer in rustborn-04 obtains the wet waste end of the roll and discovers the one-coin price early.',
      'Players who miss the side street discover the one-coin price on Day 10 at Fivefold Estuary; the company keeps two originals on purpose.',
    ]),
    checkpoints: Object.freeze([
      checkpoint(
        5,
        'aurelia-04',
        'Hostile Auditor prints the 90-second cream roll revealing Director Gale signed both seller and buyer for one coin.',
        'fixed',
        src('docs/campaign/operations/aurelia/04.md', 'The copy', [47, 50])
      ),
      checkpoint(
        5,
        'rustborn-04',
        'Scrapjack may retrieve the wet waste end of the print roll early via the marigold saucer errand, earning Sunday’s coin.',
        'local',
        src('docs/campaign/operations/rustborn/04.md', 'Side street · A tune on a printing press', [37, 40])
      ),
      checkpoint(
        10,
        'rustborn-07',
        'Coil buys Sunday’s street number certificate for a single coin (from the player or a boy fishing at the bridge).',
        'local',
        src('docs/campaign/operations/rustborn/07.md', 'Hold the print', [52, 52])
      ),
    ]),
  }),
  Object.freeze({
    id: 'spareRing',
    title: 'Foundry Spare Bearing Ring',
    summary:
      'Replacement Singularity Core bearing cast at Number Two Works (bearing workers’ and scaffolding names), matched at Acid Bridgehead, calibrated at Slag Delta, and tripped into place by Tack during the Fracture.',
    fixedInvariants: Object.freeze([
      'First half of the spare ring cools in Number Two Works on Day 2; second half of the mold (with little bells on the rim) is recovered at Acid Bridgehead on Day 3.',
      'Ironbloom keeps the rolling mill intact on Day 6 so damaged rings can be trued.',
      'Tack estimates 40 lifts on Day 8, brings the spare through Gate 47 on Day 12, and trips it into place when the outer bearing goes oval; it runs true for one turn before failing.',
    ]),
    localVariations: Object.freeze([
      'Which hat appears in the opening shot of the Number Two Works casting beds depends on ironbloom-visit-1.',
      'Whether Venn survives ironbloom-08 determines who reads the gate weight at the Foundry road lift.',
    ]),
    checkpoints: Object.freeze([
      checkpoint(
        2,
        'ironbloom-02',
        'Spare ring cools in the beds; Tack supplies twelve scaffolding-crew names after Venn stops.',
        'fixed',
        src('docs/campaign/ironbloom.md', '2 · Keeping heat · Number Two Works, day 2', [29, 31])
      ),
      checkpoint(
        3,
        'ironbloom-03',
        'Ironbloom recovers the matching second half of the mold; welders send out a picture of the spare ring.',
        'fixed',
        src('docs/campaign/ironbloom.md', '3 · Time and a half · Acid Bridgehead, day 3', [37, 39])
      ),
      checkpoint(
        8,
        'ironbloom-06',
        'Tack measures the spare ring against the quarry log (40 lifts) and volunteers to ride the bearing.',
        'fixed',
        src('docs/campaign/ironbloom.md', '6 · The weight of a ship · Slag Delta, day 8', [75, 75])
      ),
      checkpoint(
        12,
        'ironbloom-09',
        'Tack brings the spare ring through Gate 47 to the Joint Yard.',
        'fixed',
        src('docs/campaign/operations/ironbloom/09.md', 'A gate’s work', [7, 11])
      ),
      checkpoint(
        12,
        'the-fracture-last-lift',
        'Tack trips the spare ring as the outer bearing goes oval; it runs true for one turn, then fails and Tack comes off missing three legs.',
        'fixed',
        src('docs/campaign/fracture.md', 'The Fracture', [108, 108])
      ),
    ]),
  }),
  Object.freeze({
    id: 'tractorCount',
    title: 'School Surviving Tractor Count (1–9)',
    summary:
      'Number of working school tractors rescued uphill in rustborn-08 (minimum 1, maximum 9), driving rustborn-09’s descent governor window and the School road lift’s bell count.',
    fixedInvariants: Object.freeze([
      'The rolling school originally required nine tractors in Year 0.',
      'At least one working tractor always survives rustborn-08 so the school reaches the mine and returns by dry freight lift to the School road.',
    ]),
    localVariations: Object.freeze([
      'Surviving count N in [1..9] grants a crossing window of 90 + 6*(N-1) seconds (90s to 138s) in rustborn-09.',
      'In last-lift.md at 04:31 each still-working axle answers the driver; if the player takes the kitchen, the left-behind school rings its bell exactly N times.',
    ]),
    checkpoints: Object.freeze([
      checkpoint(
        11,
        'rustborn-08',
        'Divert runaway 9-tractor school uphill; bell swings once per surviving tractor at the mine dock and count N (1–9) is saved.',
        'local',
        src('docs/campaign/operations/rustborn/08.md', 'Nine chances', [47, 50])
      ),
      checkpoint(
        12,
        'rustborn-09',
        'School descent governor scales linearly: 90s base + 6s per extra tractor beyond the first.',
        'local',
        src('docs/campaign/operations/rustborn/09.md', 'The actual delivery', [45, 46])
      ),
      checkpoint(
        12,
        'the-fracture-last-lift',
        'Working axles answer at 04:31; taking the kitchen triggers N bells from the left-behind school.',
        'local',
        src('docs/campaign/operations/last-lift.md', 'The school road', [110, 110])
      ),
    ]),
  }),
  Object.freeze({
    id: 'tenPassengerOutcomes',
    title: 'Ten Last-Lift Passenger Outcomes (5 Roads × 2 Groups)',
    summary:
      'Five physically separate approach-road freight lifts at the Fracture, each offering an untimed binary choice between two populated groups with zero cross-campaign displacement.',
    fixedInvariants: Object.freeze([
      'All five approach-road lifts are physically separate; choosing a group in one command never displaces anyone in another command.',
      'Both waiting groups call in and are heard; there is no score, retry prompt, or way to load both.',
      'Left-behind districts retain air while Vitrix holds and call from across the orbital gap.',
    ]),
    localVariations: Object.freeze([
      'Ten discrete outcomes: Ironbloom (dies vs shop), Glassbone (racks vs charts), Chitin (Long Mother vs nursery), Aurelia (pots vs children), Rustborn (school vs kitchen).',
      'Local modifiers adjust voices and details (Venn alive, Rill’s voice, Tik’s private letter, Gale’s chair, tractorCount bells, custom street name).',
    ]),
    checkpoints: Object.freeze([
      checkpoint(
        12,
        'the-fracture-last-lift',
        'Player moves Striker to listen to both groups on their command’s approach road and rings the brass bell for one.',
        'local',
        src('docs/campaign/operations/last-lift.md', 'After the order', [40, 43])
      ),
      checkpoint(
        'post-fracture',
        'the-fracture-last-lift',
        'Command epilogue reflects who arrived on the player’s slab and who calls across the gap.',
        'local',
        src('docs/campaign/operations/last-lift.md', 'Let the player find the planet', [116, 120])
      ),
    ]),
  }),
]);

// ---------------------------------------------------------------------------
// Fixed World Events vs. Local Campaign Choices (Explicit Separation)
// ---------------------------------------------------------------------------

export const FIXED_WORLD_EVENTS: readonly FixedEventRule[] = Object.freeze([
  fixedRule(
    'fixed-day1-0517-seagate',
    1,
    '05:17 Sea Gate Opening & Final White Front',
    'Aurelia opens the Sunken Harbor sea gates at 05:17; the Nine surfaces with Nim’s ticket still in the punch and the final 12-day white front begins.',
    ['shared', 'aurelia', 'rustborn'],
    [
      src('docs/campaign/operations/aurelia/01.md', 'Ordinary authority', [53, 53]),
      src('docs/campaign/city/press.md', 'Day 1 · The 5:17 tide', [7, 20]),
    ]
  ),
  fixedRule(
    'fixed-day1-0540-blackout-run',
    1,
    '05:40 First Glassbone Run',
    'Glassbone’s first blackout medicine run begins 23 minutes after the 05:17 tide and reveals the false green hospital doors.',
    ['glassbone'],
    [
      src('docs/campaign/operations/glassbone/01.md', 'The long way round', [3, 3]),
      src('docs/campaign/notes.md', 'What a witness can know', [80, 80]),
    ]
  ),
  fixedRule(
    'fixed-day3-bast-escapes',
    3,
    'Bast Survives Acid Bridgehead',
    'Regardless of whether the weigh office burns or stands, clerk Bast escapes and sets the seven Prince of the Sea names on Day 11.',
    ['ironbloom', 'rustborn'],
    [
      src('docs/campaign/notes.md', 'What a witness can know', [84, 84]),
      src('docs/campaign/city/press.md', 'Day 11 · The last regular edition', [140, 148]),
    ]
  ),
  fixedRule(
    'fixed-day4-white-clutch-prelost',
    4,
    'Vitrix Basin White Clutch Already Lost',
    'The white fourth clutch on the shelf was already frozen before either Aurelia or Chitin arrived.',
    ['chitin', 'aurelia'],
    [src('docs/campaign/notes.md', 'When both sides win', [37, 37])]
  ),
  fixedRule(
    'fixed-day5-maglev-exchange',
    5,
    'Maglev Ringline Document Exchange',
    'The freight train completes its circuit; Pell passes the hospital receipt to Tack and receives the 31 kg weigh slip through the night crew’s west gap.',
    ['ironbloom', 'glassbone'],
    [src('docs/campaign/notes.md', 'When both sides win', [38, 38])]
  ),
  fixedRule(
    'fixed-day5-harbor-printer',
    5,
    'Harbor Exchange Printer & Escape',
    'Aurelia’s Hostile Auditor always captures the mobile deed printer while Sunday and the town always escape over the free span.',
    ['aurelia', 'rustborn'],
    [src('docs/campaign/notes.md', 'When both sides win', [39, 39])]
  ),
  fixedRule(
    'fixed-day7-sweeper-rescue',
    7,
    'Night Service Sweeper Reaches Pentad',
    'June sends the ceremonial limousine to rescue the viaduct sweeper so its brush clears the carpet at the Day 10 Pentad hearing.',
    ['shared', 'aurelia'],
    [
      src('docs/campaign/interludes.md', 'Night Service · Between missions four and five', [73, 73]),
      src('docs/campaign/interludes.md', 'Public hearing · The vote in mission seven', [111, 115]),
    ]
  ),
  fixedRule(
    'fixed-day8-slag-delta-whistle',
    8,
    'Slag Delta Synchronized Whistle & Blue Square',
    'The second subsidence triggers on the same double whistle in both campaigns; Tack waves from the north block and the arm copies Tik’s blue square.',
    ['ironbloom', 'chitin'],
    [src('docs/campaign/notes.md', 'When both sides win', [40, 40])]
  ),
  fixedRule(
    'fixed-day8-terrace-meeting',
    8,
    'Terrace Mesa Kitchen Encounter',
    'June meets Sunday at the kitchen screen door on a verified clean launch square and remembers the conversation at the Day 10 hearing.',
    ['aurelia', 'rustborn'],
    [src('docs/campaign/notes.md', 'When both sides win', [41, 41])]
  ),
  fixedRule(
    'fixed-day10-pentad-vote',
    10,
    'Pentad 40-Stop Vote & Receivership',
    'Orris draws a losing lot and folds it into a bird; Pentad votes to open all 40 stops; Orris invokes receivership; all 40 test weights pass that night.',
    ['shared'],
    [
      src('docs/campaign/interludes.md', 'Public hearing · The vote in mission seven', [77, 115]),
      src('docs/campaign/fracture.md', 'The bargain at Pentad', [29, 43]),
    ]
  ),
  fixedRule(
    'fixed-day11-clinic-lamp',
    11,
    'Clinic Lamp Stays Lit Without Switch',
    'On the morning of Day 11 the clinic’s call lamp keeps shining after the wall switch is removed, proving the white front has fixed the seabed roots.',
    ['shared'],
    [src('docs/campaign/fracture.md', 'The bargain at Pentad', [39, 41])]
  ),
  fixedRule(
    'fixed-day12-relay-and-fracture',
    12,
    'Day 12 Five-Leg Relay & The Fracture',
    'The single Bell travels Glassbone (04:10) -> Chitin (04:19) -> Rustborn (04:31) -> Aurelia (04:46) -> Ironbloom (04:55) -> Joint Yard (05:02); docking triggers the Fracture, breaks the spare ring after one turn, and sounds all three chime notes.',
    ['shared'],
    [
      src('docs/campaign/fracture.md', 'Day twelve · One object, five commands', [47, 58]),
      src('docs/campaign/fracture.md', 'The Fracture', [90, 115]),
    ]
  ),
  fixedRule(
    'fixed-month11-containment-heist',
    'post-fracture',
    'Month 11 Gap Containment & First Heist',
    'All five commands publish the unpowered gimbal gap design at Month 11; Sunday arrives at the pool station from either slab; the first skirmish Core dispute occurs on Blackout Megaplex hospital roof.',
    ['shared'],
    [
      src('docs/campaign/fracture.md', 'How to carry a sun', [124, 166]),
      src('docs/campaign/notes.md', 'What a witness can know', [89, 89]),
    ]
  ),
]);

export const LOCAL_CAMPAIGN_CHOICES: readonly LocalChoiceRule[] = Object.freeze([
  localRule(
    'local-ib-hat',
    'ironbloom',
    'ironbloom-visit-1',
    'Time Office Hat Recipient',
    ['return-to-clerk', 'press-hook', 'canteen-singer'],
    ['ironbloom-02'],
    src('docs/campaign/operations/ironbloom/home.md', 'After Six minutes past · A hat going the wrong way', [17, 19])
  ),
  localRule(
    'local-ib-weigh-office',
    'ironbloom',
    'ironbloom-03',
    'Acid Bridgehead Weigh Office & Piano',
    ['office-saved-with-bast', 'office-collapsed-tack-slip'],
    ['ironbloom-04'],
    src('docs/campaign/operations/ironbloom/03.md', 'The papers', [49, 52])
  ),
  localRule(
    'local-ib-ibis',
    'ironbloom',
    'ironbloom-visit-2',
    'Open Window — Ibis & Proxy Strip',
    ['recruit-ibis-orange-stair', 'skip-ibis'],
    ['ironbloom-05'],
    src('docs/campaign/operations/ironbloom/home.md', 'After Picket · Open the window', [29, 32])
  ),
  localRule(
    'local-ib-band',
    'ironbloom',
    'ironbloom-visit-3',
    'Band Practice Loop & Lodging Invitation',
    ['complete-3-station-loop-and-invite', 'unadorned-knocking'],
    ['ironbloom-08'],
    src('docs/campaign/operations/ironbloom/home.md', 'After A show of hands · Band practice', [41, 44])
  ),
  localRule(
    'local-ib-venn-fate',
    'ironbloom',
    'ironbloom-08',
    'Chair Venn Cab Capture',
    ['venn-captured-alive', 'venn-cab-destroyed'],
    ['ironbloom-09', 'the-fracture-last-lift'],
    src('docs/campaign/operations/ironbloom/08.md', 'Third rod · A seat for each shop', [49, 49])
  ),
  localRule(
    'local-ib-lift',
    'ironbloom',
    'the-fracture-last-lift',
    'Foundry Road Last Lift',
    ['bring-the-dies', 'bring-the-shop'],
    ['the-fracture-last-lift'],
    src('docs/campaign/operations/last-lift.md', 'The foundry road', [52, 55])
  ),

  localRule(
    'local-gb-envelope',
    'glassbone',
    'glassbone-visit-1',
    'Do Not Bend — Chrome Optics Signature',
    ['over-mast-uncreased', 'boardinghouse-creased'],
    ['glassbone-02'],
    src('docs/campaign/operations/glassbone/home.md', 'After The long way round · Do not bend', [15, 20])
  ),
  localRule(
    'local-gb-rill-voice',
    'glassbone',
    'glassbone-02',
    'Rill’s Jaw Seal Release',
    ['return-cash-give-release-key', 'keep-cash-rill-distrusts'],
    ['glassbone-07', 'the-fracture-last-lift'],
    src('docs/campaign/operations/glassbone/02.md', 'Side street · Don’t say a word', [37, 38])
  ),
  localRule(
    'local-gb-stair-lamp',
    'glassbone',
    'glassbone-visit-2',
    'Staircase Check & Capsule Lamp',
    ['pay-stair-lamp-lit', 'skip-stair-visit'],
    ['glassbone-05'],
    src('docs/campaign/operations/glassbone/home.md', 'After Signed in passing · Care of the bearer', [29, 32])
  ),
  localRule(
    'local-gb-cloakroom-tags',
    'glassbone',
    'glassbone-09',
    'Cloakroom Gloves & Paper Tags',
    ['scan-both-gloves-tags-fall', 'leave-sleeve-patrol-warning'],
    ['the-fracture-last-lift'],
    src('docs/campaign/operations/glassbone/09.md', 'Side street · Who owns the coat?', [43, 46])
  ),
  localRule(
    'local-gb-lift',
    'glassbone',
    'the-fracture-last-lift',
    'Signal Road Last Lift',
    ['take-the-racks', 'take-the-charts'],
    ['the-fracture-last-lift'],
    src('docs/campaign/operations/last-lift.md', 'The signal road', [66, 69])
  ),

  localRule(
    'local-ch-old-fox',
    'chitin',
    'chitin-01',
    'Twin Seep Old Fox Survey Machine',
    ['befriend-fox-moss-crack', 'attack-fox-four-foot-imitation'],
    ['chitin-08'],
    src('docs/campaign/operations/chitin/01.md', 'A game of hiding', [37, 40])
  ),
  localRule(
    'local-ch-clutches',
    'chitin',
    'chitin-03',
    'Vitrix Basin Living Clutches & Reed’s Stamps',
    ['save-all-three-clutches', 'save-two-clutches-pipe-interval'],
    ['chitin-06'],
    src('docs/campaign/operations/chitin/03.md', 'Milk teeth', [13, 40])
  ),
  localRule(
    'local-ch-grandmother',
    'chitin',
    'chitin-visit-3',
    'Unshared Meal — Visiting Drone Identity',
    ['close-pot-on-spoon-reunite', 'cold-pot-left-with-drawing'],
    ['chitin-09'],
    src('docs/campaign/operations/chitin/home.md', 'After A hole in the choir · The unshared meal', [39, 42])
  ),
  localRule(
    'local-ch-lift',
    'chitin',
    'the-fracture-last-lift',
    'Mine Road Last Lift',
    ['raise-long-mother', 'raise-the-nursery'],
    ['the-fracture-last-lift'],
    src('docs/campaign/operations/last-lift.md', 'The mine road', [78, 82])
  ),

  localRule(
    'local-au-landing-photo',
    'aurelia',
    'aurelia-01',
    'Harbor Flag Photograph Framing',
    ['wide-shot-stevedore-tour', 'cropped-flag-only'],
    ['aurelia-04', 'aurelia-08'],
    src('docs/campaign/operations/aurelia/01.md', 'A photograph for the wall', [37, 40])
  ),
  localRule(
    'local-au-cold-store-plate',
    'aurelia',
    'aurelia-04',
    'Cold-Store Forewoman Drain Photo',
    ['deliver-cheeses-gain-drain-photo', 'miss-cold-store'],
    ['aurelia-08'],
    src('docs/campaign/operations/aurelia/04.md', 'Side street · Things we kept cold', [39, 43])
  ),
  localRule(
    'local-au-limo-driver',
    'aurelia',
    'aurelia-visit-2',
    'Viaduct Limousine Rescue',
    ['june-drives-personally', 'attendant-sends-car'],
    ['broadcast-3-public-hearing'],
    src('docs/campaign/operations/aurelia/home.md', 'After High water mark · The very big car', [31, 34])
  ),
  localRule(
    'local-au-lectern-plaque',
    'aurelia',
    'aurelia-09',
    'Lectern Plaque & Dock Bird Word',
    ['recover-plaque-bird-says-where', 'skip-plaque-distant-whistle'],
    ['the-fracture-last-lift'],
    src('docs/campaign/operations/aurelia/09.md', 'Side street · The first words', [33, 36])
  ),
  localRule(
    'local-au-lift',
    'aurelia',
    'the-fracture-last-lift',
    'Fleet Road Last Lift',
    ['take-the-pots', 'take-the-children'],
    ['the-fracture-last-lift'],
    src('docs/campaign/operations/last-lift.md', 'The fleet road', [94, 98])
  ),

  localRule(
    'local-rb-early-coin',
    'rustborn',
    'rustborn-04',
    'Harbor Exchange Marigold Saucer & Coin',
    ['early-wet-roll-and-coin', 'discover-one-coin-at-estuary'],
    ['rustborn-07'],
    src('docs/campaign/operations/rustborn/04.md', 'Side street · A tune on a printing press', [37, 40])
  ),
  localRule(
    'local-rb-street-name',
    'rustborn',
    'rustborn-07',
    'Fivefold Estuary Minted Street Name',
    ['NO END', 'END INN', 'Route 04'],
    ['rustborn-visit-3', 'the-fracture-last-lift'],
    src('docs/campaign/operations/rustborn/07.md', 'Side street · Street names', [44, 47])
  ),
  localRule(
    'local-rb-tractors',
    'rustborn',
    'rustborn-08',
    'Surviving School Tractor Count (1–9)',
    ['1', '2', '3', '4', '5', '6', '7', '8', '9'],
    ['rustborn-09', 'the-fracture-last-lift'],
    src('docs/campaign/operations/rustborn/08.md', 'Nine chances', [47, 50])
  ),
  localRule(
    'local-rb-pigeon',
    'rustborn',
    'rustborn-09',
    'Homing Pigeon Bus to Lighthouse',
    ['drive-bus-to-lookout-tow-berth', 'eight-torn-pieces-over-radio'],
    ['rustborn-09'],
    src('docs/campaign/operations/rustborn/09.md', 'A place on the running board', [39, 42])
  ),
  localRule(
    'local-rb-lift',
    'rustborn',
    'the-fracture-last-lift',
    'School Road Last Lift',
    ['take-the-school', 'take-the-kitchen'],
    ['the-fracture-last-lift'],
    src('docs/campaign/operations/last-lift.md', 'The school road', [108, 112])
  ),
]);

// ---------------------------------------------------------------------------
// Shared-Battle & Witness-Link Reconciliations (docs/campaign/notes.md)
// ---------------------------------------------------------------------------

export const SHARED_BATTLE_RECONCILIATIONS: readonly SharedBattleReconciliation[] = Object.freeze([
  battleReconciliation(
    'acid-bridgehead',
    3,
    'Acid Bridgehead',
    'shared_battle',
    ['ironbloom-03', 'rustborn-03'],
    [
      'Union recovers the second half of the spare ring mold.',
      'Nomads deliver 12 tonnes against the clearance contract.',
      'Clerk Bast escapes even if the weigh office collapses.',
    ],
    [
      'Whether the weigh office stands or falls in each telling.',
      'Whether the suspended piano is rescued from the Ironbloom or Rustborn bank.',
    ],
    src('docs/campaign/notes.md', 'When both sides win', [36, 36])
  ),
  battleReconciliation(
    'vitrix-basin',
    4,
    'Vitrix Basin',
    'shared_battle',
    ['chitin-03', 'aurelia-03'],
    [
      'Aurelia fills its six-cell nursery reserve.',
      'Chitin evacuates the living clutches.',
      'The fourth white clutch on the shelf was already lost before either army arrived.',
    ],
    [
      'How many green beds remain uncut (depends on early convoy recall).',
      'Whether two or all three living clutches make it home.',
    ],
    src('docs/campaign/notes.md', 'When both sides win', [37, 37])
  ),
  battleReconciliation(
    'maglev-ringline',
    5,
    'Maglev Ringline',
    'shared_battle',
    ['ironbloom-04', 'glassbone-04'],
    [
      'Hospital receipt travels to Ironbloom; 31 kg weigh slip travels to Glassbone.',
      'The freight train keeps running.',
      'Ironbloom’s night crew deliberately opens the west fence gap in solidarity.',
    ],
    [
      'Whether the red piano tannoy announcement is retrieval or fishing-accident denial.',
      'Whether Glassbone buys a Ghost Railway ticket or slips past the brewery.',
    ],
    src('docs/campaign/notes.md', 'When both sides win', [38, 38])
  ),
  battleReconciliation(
    'harbor-exchange',
    5,
    'The Harbor Exchange',
    'shared_battle',
    ['aurelia-04', 'rustborn-04'],
    [
      'Aurelia’s Hostile Auditor always takes the mobile deed printer.',
      'Sunday and the rolling town always escape across the free span.',
      'The print exposes Director Gale’s Year 14 one-coin transfer.',
    ],
    [
      'Whether Scrapjack learns the one-coin price early via the wet roll or on Day 10 at Fivefold Estuary.',
      'Whether Aurelia rescues the cold-store cheeses and receives the drain photo.',
    ],
    src('docs/campaign/notes.md', 'When both sides win', [39, 39])
  ),
  battleReconciliation(
    'slag-delta',
    8,
    'Slag Delta',
    'shared_battle',
    ['ironbloom-06', 'chitin-06'],
    [
      'Second subsidence starts on the exact same double whistle in both versions.',
      'Tack stands on the northern test block waving clear.',
      'Tik draws the blue square through the south camera’s remote marking arm before the last root parts.',
    ],
    [
      'Whether the workers’ reply arrives by barge impression, stamp post, or hands.',
      'Whether Chitin returns or keeps the shrimp merchant’s plumb barrow.',
    ],
    src('docs/campaign/notes.md', 'When both sides win', [40, 40])
  ),
  battleReconciliation(
    'terrace-mesa',
    8,
    'Terrace Mesa',
    'shared_battle',
    ['aurelia-06', 'rustborn-06'],
    [
      'June meets Sunday at the kitchen screen door on a clean launch square.',
      'Both recognize the clean square and carry the 40-stop proposal into Pentad.',
    ],
    [
      'Which army verifies the clean square first (Aurelia’s first ground visit vs Rustborn’s lunch interruption).',
      'Whether the weather office wet plate arrives un-fogged.',
    ],
    src('docs/campaign/notes.md', 'When both sides win', [41, 41])
  ),
  battleReconciliation(
    'pentad-hearing',
    10,
    'Pentad Concourse & Assembly',
    'shared_battle',
    ['broadcast-3-public-hearing', 'ironbloom-07', 'glassbone-07', 'chitin-07', 'aurelia-07', 'rustborn-07'],
    [
      'Public hearing precedes the union recall and estuary blockade.',
      'During the vote Index tries to erase disputed ribs, Long Mother bars the mine, and Orris already has receivers on standby.',
    ],
    [
      'In Aurelia the broadcast breaks up until Stage 3 of Sovereign Spire completes; other commands hear it opening Day 10.',
      'Whether June personally drove the limousine so the sweeper clears her path to the microphone.',
    ],
    src('docs/campaign/notes.md', 'When both sides win', [42, 42])
  ),
  // Six witness-knowledge continuity links ("What a witness can know")
  battleReconciliation(
    'link-prince-of-the-sea',
    11,
    'Number Two Works & Acid Bridgehead',
    'witness_link',
    ['ironbloom-02', 'ironbloom-03', 'rustborn-03'],
    ['Bast gets out of the weigh office.', 'The seven Prince of the Sea worker names reach the memorial by Day 11.'],
    ['Bast carries her own papers or replaces them with the copy kept by the rolling school.'],
    src('docs/campaign/notes.md', 'What a witness can know', [84, 84])
  ),
  battleReconciliation(
    'link-hospital-glass',
    10,
    'Saint Orra’s Hospital & Higher Street',
    'witness_link',
    ['glassbone-01', 'glassbone-07', 'glassbone-visit-3'],
    ['Asta’s stair, Index’s memories, and the borrowed Higher Street section pre-exist the Day 1 blackout run.'],
    ['Evidence for a lost home comes from the family, from Index, or from the player’s home-visit projection.'],
    src('docs/campaign/notes.md', 'What a witness can know', [85, 85])
  ),
  battleReconciliation(
    'link-survey-test',
    8,
    'Slag Delta North & South Scales',
    'witness_link',
    ['ironbloom-06', 'chitin-06'],
    [
      'Foreman stands in the north; children see him through the south scale camera; instrument arm copies Tik’s drawing.',
    ],
    ['Reply reaches the workers by post, by machine, or through the hands on the block.'],
    src('docs/campaign/notes.md', 'What a witness can know', [86, 86])
  ),
  battleReconciliation(
    'link-road-accounts',
    5,
    'Harbor Exchange & Fivefold Estuary',
    'witness_link',
    ['aurelia-04', 'rustborn-04', 'rustborn-07'],
    [
      'Preexisting charge dates to Year 0; Gale transferred rights to the subsidiary in Year 14; latest sale is for exclusive use.',
    ],
    ['The last page of the print can get wet; the company maintains two originals on purpose.'],
    src('docs/campaign/notes.md', 'What a witness can know', [87, 87])
  ),
  battleReconciliation(
    'link-returning-school',
    12,
    'Uphill Lane, Mine Road & School Road',
    'witness_link',
    ['rustborn-08', 'rustborn-09', 'the-fracture-last-lift'],
    ['The rescue leaves at least one tractor; the school returns by the dry freight lift to the loading road.'],
    ['Each extra tractor gives the driver +6s margin; surviving count carries through to the platform bell rings.'],
    src('docs/campaign/notes.md', 'What a witness can know', [88, 88])
  ),
  battleReconciliation(
    'link-containment',
    12,
    'Pool Research Station & Orbital Slabs',
    'witness_link',
    ['the-fracture-last-lift'],
    [
      'All five commands publish the gap design after eleven months; Sunday reaches the research station from either slab.',
    ],
    [
      'First Kite earth delivery goes to the custom address minted at the school road; odometer turns zero near the anniversary.',
    ],
    src('docs/campaign/notes.md', 'What a witness can know', [89, 89])
  ),
]);

// ---------------------------------------------------------------------------
// Author-Note & Spoiler Exclusion Registry (STRICTLY unavailable to players)
// ---------------------------------------------------------------------------

export const AUTHOR_NOTE_EXCLUSIONS: readonly AuthorNoteExclusion[] = Object.freeze([
  authorExclusion(
    'excl-notes-entire',
    'docs/campaign/notes.md',
    'Entire document (Continuity and writing notes)',
    'continuity_notes',
    'Explicit writer’s reference with full spoilers, meta-calendar, cross-campaign reconciliation notes, and outside craft bibliography.',
    [
      'Writer’s reference · Full spoilers',
      "Writer's reference · Full spoilers",
      'The history in [Vesper]',
      'Outside reading',
      'What survives a second viewing',
    ]
  ),
  authorExclusion(
    'excl-vesper-writer-history',
    'docs/campaign/vesper.md',
    'Common history (What an address used to cost .. Day one · Year 83)',
    'writer_history',
    'notes.md explicitly designates vesper.md as writer-only background; players learn evacuation history through conflicting testimony until the Day 10 hearing.',
    ['The history in Vesper is for the writer', 'The sealed history gives away the driver']
  ),
  authorExclusion(
    'excl-fracture-sealed-bell',
    'docs/campaign/fracture.md',
    'What happened to the Bell',
    'sealed_history',
    'Sealed spoiler chronicle revealing Nim’s identity, Ila reversing the pumps, Pell’s false receipt, and the Nine’s 83-year ticket before players earn the revelation.',
    [
      'Sealed history and common ending',
      'Full spoilers. Play the section beginning at the white line',
      'Nim put the Bell on a baggage trolley',
    ]
  ),
  authorExclusion(
    'excl-fracture-sealed-bargain',
    'docs/campaign/fracture.md',
    'The bargain at Pentad & Day twelve production schedule',
    'sealed_history',
    'Omniscient Day 10–12 overview and camera/production direction (e.g. keeping stars out until the lift) meant for designers, not player subtitles.',
    ['Keep stars and that drop out of the campaign playfields', 'The clock times below belong to the finished film']
  ),
  authorExclusion(
    'excl-interludes-staging',
    'docs/campaign/interludes.md',
    'Director staging cues (Broadcast 2 thumbnail schedule & Broadcast 3 timing note)',
    'spoiler_directive',
    'Italicized implementation cues instructing how to stage the dispatch thumbnail and link to fracture.md#what-happened-to-the-bell.',
    [
      'keep a thumbnail of this stop on the dispatch board',
      'Play the opening exchange at the end of six',
      'Let the player hear their own faction',
    ]
  ),
  authorExclusion(
    'excl-field-guide-entire',
    'docs/campaign/operations/field-guide.md',
    'Entire document (The view from the Yard)',
    'production_guide',
    'Explicitly states "The sheets are for the people making the campaign. The player never gets a copy of the full street plan."',
    ['The sheets are for the people making the campaign', 'On hand.', 'Commission.']
  ),
  authorExclusion(
    'excl-progression-entire',
    'docs/campaign/progression.md',
    'Entire document (The campaign desk)',
    'production_guide',
    'Internal campaign unlock schedule and design rules; explicitly directs keeping future plans out of player sight.',
    ['Keep future items entirely out of sight', 'No sixth ending is withheld']
  ),
  authorExclusion(
    'excl-last-lift-staging',
    'docs/campaign/operations/last-lift.md',
    'Staging guards (Never show other lifts / Never cut to Tik)',
    'spoiler_directive',
    'Implementation rules prohibiting cross-campaign lift leaks and protecting Tik’s epilogue reveal.',
    [
      'Never show which groups they’ve chosen',
      "Never show which groups they've chosen",
      'Never cut to the child during the ascent',
      'No other campaign is assumed complete',
    ]
  ),
  authorExclusion(
    'excl-ironbloom-09-apricot-guard',
    'docs/campaign/operations/ironbloom/09.md',
    'What you can still read · Beneath the office glass',
    'spoiler_directive',
    'Explicit staging directive forbidding leaking APRICOT STREET on a mission marker prior to the Ironbloom epilogue.',
    ["Don't put the word on a mission marker", 'Don’t put the word on a mission marker']
  ),
  // City street archive staging & spoiler boundaries (all 10 city files + README)
  authorExclusion(
    'excl-city-readme-staging',
    'docs/campaign/city/README.md',
    'During the campaign unfolding table & Five walks through the same evidence',
    'city_staging_note',
    'Editorial guide explaining how to pace archive items and linking multi-campaign spoiler threads.',
    ['How to let it unfold', 'Five walks through the same evidence', 'None of these papers needs a completion counter']
  ),
  authorExclusion(
    'excl-city-commons-footer',
    'docs/campaign/city/commons.md',
    'Footer staging note (below horizontal rule)',
    'city_staging_note',
    'Staging instruction linking Aurelia M2 to Day 10 shop closures outside the in-world Helios pocket guide.',
    ['Read at the first visit to the Commons', 'Leave the window of the evening seller lit']
  ),
  authorExclusion(
    'excl-city-late-footer',
    'docs/campaign/city/late.md',
    'Footer staging note (below horizontal rule)',
    'city_staging_note',
    'Staging instruction placing stalls across Glassbone M3, Ironbloom M8, Aurelia M1, and saving the laundromat dot for the Fracture.',
    [
      'Use the stalls as fragments along the alleys',
      'Save the laundromat’s little white dot for the last night',
      "Save the laundromat's little white dot for the last night",
    ]
  ),
  authorExclusion(
    'excl-city-seven-rooms-footer',
    'docs/campaign/city/seven-rooms.md',
    'Header unlock gate & Footer "Where to find it."',
    'city_staging_note',
    'Contains explicit spoilers that Bast escapes the Acid Bridgehead weigh office and that the memorial plate goes up regardless of the night porter.',
    [
      'Where to find it.',
      'She makes it out even if the building falls',
      'The new plate goes up whether or not he got there',
    ]
  ),
  authorExclusion(
    'excl-city-inside-footer',
    'docs/campaign/city/inside.md',
    'Footer pacing directive ("Follow the thread...")',
    'city_staging_note',
    'Staging rule gating the ceiling school lesson until after Chitin Mission 3.',
    ['Follow the thread through', 'Keep the school lesson until after']
  ),
  authorExclusion(
    'excl-city-higher-meta',
    'docs/campaign/city/higher.md',
    'Header mission link & "For the player who kept the dog"',
    'city_staging_note',
    'Meta-editorial section addressing the player/implementer after the Glassbone Visit 3 home-base game.',
    ['For the player who kept the dog', 'a new sheet of translucent paper can be held over the projection']
  ),
  authorExclusion(
    'excl-city-radio-staging',
    'docs/campaign/city/radio.md',
    'Inline staging notes (#5 turntable cue, #9 shore split, #10 edit cue)',
    'city_staging_note',
    'Production directions telling designers where to place Dema’s two pressings, split North/South Day 8 announcements, and edit Radio #10.',
    ['Play one in each campaign.', 'Put both on the office turntable', 'Leave the top of the record in']
  ),
  authorExclusion(
    'excl-city-exchange-links',
    'docs/campaign/city/exchange.md',
    'Inline mission cross-links below each Year 82 company entry',
    'city_staging_note',
    'Cross-links point to future campaign events (e.g. Day 10 coin return); the Year 82 shareholder clerk cannot know Day 10 outcomes.',
    ['The coin comes home', 'The lost addresses']
  ),
  authorExclusion(
    'excl-city-ships-links',
    'docs/campaign/city/ships.md',
    'Footer cross-links to sealed history',
    'city_staging_note',
    'Footer links directly to fracture.md#what-happened-to-the-bell, which spoils Nim and the Nine.',
    ['The driver who went back']
  ),
  authorExclusion(
    'excl-city-press-gating',
    'docs/campaign/city/press.md',
    'Future-day edition spoiler boundary (Days 1–12 publication timestamps)',
    'city_staging_note',
    'Per notes.md, each Harbor Light issue only knows events up to its publication dawn; future editions must stay locked until that calendar day.',
    ['The twelve editions of the Harbor Light printed between the return of the Nine and the loss of the press']
  ),
  authorExclusion(
    'excl-city-after-post-fracture',
    'docs/campaign/city/after.md',
    'Header unlock gate ("Open after the last lift") & post-Fracture spoiler boundary',
    'city_staging_note',
    'Entire archive takes place after the Fracture (9 minutes through first anniversary) and reveals containment and the first stolen Core.',
    ['Open after the last lift', 'All dates measured from the Fracture'],
    'post_fracture'
  ),
]);

export const CITY_ARCHIVE_MANIFEST: readonly CityArchiveItemRecord[] = Object.freeze([
  Object.freeze({
    id: 'city-ships',
    file: 'docs/campaign/city/ships.md',
    title: 'The last film with people in it',
    inWorldTimestamp: 'Year 81',
    earliestPlayerDay: 1,
    hasAuthorStagingNotes: true,
    exclusionIds: Object.freeze(['excl-city-ships-links']),
  }),
  Object.freeze({
    id: 'city-exchange',
    file: 'docs/campaign/city/exchange.md',
    title: 'Who owns the weather',
    inWorldTimestamp: 'Year 82',
    earliestPlayerDay: 1,
    hasAuthorStagingNotes: true,
    exclusionIds: Object.freeze(['excl-city-exchange-links']),
  }),
  Object.freeze({
    id: 'city-late',
    file: 'docs/campaign/city/late.md',
    title: 'Open after the last tram',
    inWorldTimestamp: 'Pre-Day 1 (Year 83)',
    earliestPlayerDay: 1,
    hasAuthorStagingNotes: true,
    exclusionIds: Object.freeze(['excl-city-late-footer']),
  }),
  Object.freeze({
    id: 'city-commons',
    file: 'docs/campaign/city/commons.md',
    title: 'Visitors to Helios are asked to keep moving',
    inWorldTimestamp: 'Pre-Day 1 / Day 2',
    earliestPlayerDay: 2,
    hasAuthorStagingNotes: true,
    exclusionIds: Object.freeze(['excl-city-commons-footer']),
  }),
  Object.freeze({
    id: 'city-inside',
    file: 'docs/campaign/city/inside.md',
    title: 'If you’ve been inside somebody',
    inWorldTimestamp: 'Year 0–9 testimony & Day 4+',
    earliestPlayerDay: 4,
    hasAuthorStagingNotes: true,
    exclusionIds: Object.freeze(['excl-city-inside-footer']),
  }),
  Object.freeze({
    id: 'city-press',
    file: 'docs/campaign/city/press.md',
    title: 'The morning paper (Harbor Light)',
    inWorldTimestamp: 'Year 83, Days 1–12 (daily dawn editions)',
    earliestPlayerDay: 1,
    hasAuthorStagingNotes: true,
    exclusionIds: Object.freeze(['excl-city-press-gating']),
  }),
  Object.freeze({
    id: 'city-radio',
    file: 'docs/campaign/city/radio.md',
    title: '88.4 · Call after the second note',
    inWorldTimestamp: 'Year 17–80 archives & Year 83 Days 2, 5, 8, 11, 12',
    earliestPlayerDay: 1,
    hasAuthorStagingNotes: true,
    exclusionIds: Object.freeze(['excl-city-radio-staging']),
  }),
  Object.freeze({
    id: 'city-seven-rooms',
    file: 'docs/campaign/city/seven-rooms.md',
    title: 'Seven rooms at the Prince',
    inWorldTimestamp: 'Year 2–62 & Day 10/11 claim',
    earliestPlayerDay: 2,
    hasAuthorStagingNotes: true,
    exclusionIds: Object.freeze(['excl-city-seven-rooms-footer']),
  }),
  Object.freeze({
    id: 'city-higher',
    file: 'docs/campaign/city/higher.md',
    title: 'Number 18, Higher Street',
    inWorldTimestamp: 'Year 68–82 & Year 83 Days 7, 10',
    earliestPlayerDay: 10,
    hasAuthorStagingNotes: true,
    exclusionIds: Object.freeze(['excl-city-higher-meta']),
  }),
  Object.freeze({
    id: 'city-after',
    file: 'docs/campaign/city/after.md',
    title: 'Mail received from the other side of the street',
    inWorldTimestamp: 'Post-Fracture (9 minutes to 1st Anniversary)',
    earliestPlayerDay: 'post-fracture',
    hasAuthorStagingNotes: true,
    exclusionIds: Object.freeze(['excl-city-after-post-fracture']),
  }),
]);

/** Entirely author-only markdown files that must never back player-visible script lines. */
export const STRICTLY_AUTHOR_ONLY_FILES: ReadonlySet<string> = new Set([
  'docs/campaign/notes.md',
  'docs/campaign/vesper.md',
  'docs/campaign/operations/field-guide.md',
  'docs/campaign/progression.md',
]);

/** Sealed sections inside mixed files that must never leak into player-visible lines. */
export const SEALED_AUTHOR_ONLY_SECTIONS: ReadonlyArray<readonly [string, string]> = Object.freeze([
  ['docs/campaign/fracture.md', 'What happened to the Bell'],
  ['docs/campaign/fracture.md', 'The bargain at Pentad'],
]);

export function getContinuityAnchor(id: TrackedContinuityAnchorId): TrackedContinuityAnchor | undefined {
  return TRACKED_CONTINUITY_ANCHORS.find((anchor) => anchor.id === id);
}

export function getPassengerOutcomesForCommand(command: CampaignCommandId): readonly PassengerOutcome[] {
  return TEN_PASSENGER_OUTCOMES.filter((outcome) => outcome.command === command);
}

export function getAuthorNoteExclusionsByFile(file: string): readonly AuthorNoteExclusion[] {
  return AUTHOR_NOTE_EXCLUSIONS.filter((excl) => excl.file === file);
}

export function isSourceAuthorOnly(file: string, section?: string): boolean {
  if (STRICTLY_AUTHOR_ONLY_FILES.has(file)) return true;
  if (!section) return false;
  const lower = section.toLowerCase();
  return SEALED_AUTHOR_ONLY_SECTIONS.some(
    ([f, sec]) => f === file && (lower === sec.toLowerCase() || lower.includes(sec.toLowerCase()))
  );
}

export function getMissionCalendarDay(missionId: CampaignMissionId): CampaignCalendarDay | undefined {
  for (const row of CAMPAIGN_CALENDAR) {
    if (
      row.ironbloom.missionId === missionId ||
      row.glassbone.missionId === missionId ||
      row.chitin.missionId === missionId ||
      row.aurelia.missionId === missionId ||
      row.rustborn.missionId === missionId
    ) {
      return row.day;
    }
  }
  return undefined;
}
