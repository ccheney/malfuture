/**
 * Audited cast, personal names, faction callsigns (aligned with
 * `src/i18n/locales/en/lore.json`), and cross-campaign / Day 12 relay
 * handoff witness records for MALFUTURE · The Last District (Issue #327).
 */

import {
  castEntry,
  handoffWitness,
  src,
  type CampaignCalendarDay,
  type CampaignCommandId,
  type CastMember,
  type FactionCallsignSpec,
  type HandoffWitnessRecord,
} from './types.js';

export const FACTION_CALLSIGNS: Readonly<Record<CampaignCommandId, FactionCallsignSpec>> = Object.freeze({
  ironbloom: Object.freeze({
    command: 'ironbloom',
    callsign: 'FORGE-MARSHAL',
    loreCallsignKey: 'lore.ironbloom.callsign',
    commanderId: 'forge-marshal',
    displayTitle: 'Forge-Marshal',
    dayOneContactId: 'tack',
    factionName: 'Ironbloom Syndicate',
  }),
  glassbone: Object.freeze({
    command: 'glassbone',
    callsign: 'PRISM TACTICIAN',
    loreCallsignKey: 'lore.glassbone.callsign',
    commanderId: 'prism-tactician',
    displayTitle: 'Prism Tactician',
    dayOneContactId: 'pell',
    factionName: 'Glassbone Collective',
  }),
  chitin: Object.freeze({
    command: 'chitin',
    callsign: 'SWARM ORACLE',
    loreCallsignKey: 'lore.chitin.callsign',
    commanderId: 'swarm-oracle',
    displayTitle: 'Swarm Oracle',
    dayOneContactId: 'tik',
    factionName: 'Chitin Covenant',
  }),
  aurelia: Object.freeze({
    command: 'aurelia',
    callsign: 'ORBITAL DIRECTOR',
    loreCallsignKey: 'lore.aurelia.callsign',
    commanderId: 'orbital-director',
    displayTitle: 'Orbital Director',
    dayOneContactId: 'june',
    factionName: 'Aurelia Directorate',
  }),
  rustborn: Object.freeze({
    command: 'rustborn',
    callsign: 'SCRAPJACK',
    loreCallsignKey: 'lore.rustborn.callsign',
    commanderId: 'scrapjack',
    displayTitle: 'Scrapjack',
    dayOneContactId: 'aunt-coil',
    factionName: 'Rustborn Nomads',
  }),
});

export const CAMPAIGN_CAST: readonly CastMember[] = Object.freeze([
  // -------------------------------------------------------------------------
  // Playable Commanders (5 — aligned 1:1 with lore.json callsigns)
  // -------------------------------------------------------------------------
  castEntry(
    'forge-marshal',
    'Forge-Marshal',
    'ironbloom',
    'Ironbloom commander; former West Gate (Gate Forty-Seven) given Sella’s job and a walking chassis',
    'commander',
    1,
    src('docs/campaign/ironbloom.md', 'Ironbloom Syndicate · The Names Inside', [1, 10]),
    {
      callsign: 'FORGE-MARSHAL',
      loreCallsignKey: 'lore.ironbloom.callsign',
      aliases: ['Marshal', 'Gate Forty-Seven', 'Forty-Seven', 'Gate', 'You'],
      sources: [
        src('docs/campaign/operations/ironbloom/01.md', 'Six minutes past', [7, 57]),
        src('docs/campaign/operations/ironbloom/09.md', 'A gate’s work', [7, 13]),
      ],
      notes: 'Paid union dues as a door for 83 years; claims "Apricot Street" as personal name after Fracture.',
    }
  ),
  castEntry(
    'prism-tactician',
    'Prism Tactician',
    'glassbone',
    'Glassbone commander; courier who broke a leg on a stair and licensed their younger voice to Index',
    'commander',
    1,
    src('docs/campaign/glassbone.md', 'Glassbone Collective · Proof of Delivery', [1, 10]),
    {
      callsign: 'PRISM TACTICIAN',
      loreCallsignKey: 'lore.glassbone.callsign',
      aliases: ['Tactician', 'You'],
      sources: [
        src('docs/campaign/operations/glassbone/01.md', 'The long way round', [7, 56]),
        src('docs/campaign/operations/glassbone/09.md', 'Hand to hand', [55, 61]),
      ],
      notes: 'Shares limp and glass ribs with Pell; witnesses the 04:19 Bell handover aloud.',
    }
  ),
  castEntry(
    'swarm-oracle',
    'Swarm Oracle',
    'chitin',
    'Chitin commander; brood mother who hears Tik’s singular voice and guides the filter-run leg',
    'commander',
    1,
    src('docs/campaign/chitin.md', 'Chitin Covenant · A Private Sunrise', [1, 14]),
    {
      callsign: 'SWARM ORACLE',
      loreCallsignKey: 'lore.chitin.callsign',
      aliases: ['Oracle', 'You'],
      sources: [
        src('docs/campaign/operations/chitin/01.md', 'The bitter patch', [9, 14]),
        src('docs/campaign/operations/chitin/09.md', 'The length of a breath', [7, 12]),
      ],
      notes: 'Curls the left foot under to sleep; folds Tik’s final private letter without sharing it.',
    }
  ),
  castEntry(
    'orbital-director',
    'Orbital Director',
    'aurelia',
    'Aurelia commander; granddaughter of Director Gale, sent down to bring the fleet home',
    'commander',
    1,
    src('docs/campaign/aurelia.md', 'Aurelia Directorate · The Return Dividend', [1, 16]),
    {
      callsign: 'ORBITAL DIRECTOR',
      loreCallsignKey: 'lore.aurelia.callsign',
      aliases: ['Director', 'You'],
      sources: [
        src('docs/campaign/operations/aurelia/01.md', 'Welcome home', [7, 52]),
        src('docs/campaign/operations/aurelia/08.md', 'Going concern', [45, 49]),
      ],
      notes: 'Born with inherited voice of grandmother Gale; loses it upon publishing the 05:17 gate order.',
    }
  ),
  castEntry(
    'scrapjack',
    'Scrapjack',
    'rustborn',
    'Rustborn commander; raised in Sunday the kitchen, business partner of Aunt Coil',
    'commander',
    1,
    src('docs/campaign/rustborn.md', 'Rustborn Nomads · House on Wheels', [1, 12]),
    {
      callsign: 'SCRAPJACK',
      loreCallsignKey: 'lore.rustborn.callsign',
      aliases: ['You'],
      sources: [
        src('docs/campaign/operations/rustborn/01.md', 'Cash on collection', [7, 12]),
        src('docs/campaign/operations/last-lift.md', 'The school road', [104, 106]),
      ],
      notes: 'Sold the road out of the basin for an axle; runs the Day 12 mine-road Bell relay.',
    }
  ),

  // -------------------------------------------------------------------------
  // Ironbloom Cast
  // -------------------------------------------------------------------------
  castEntry(
    'venn',
    'Chair Venn',
    'ironbloom',
    'Long-serving Ironbloom union chair; taught Forge-Marshal to walk',
    'major_cast',
    1,
    src('docs/campaign/ironbloom.md', 'Ironbloom Syndicate · The Names Inside', [7, 10]),
    {
      aliases: ['Venn'],
      sources: [
        src('docs/campaign/operations/ironbloom/01.md', 'Six minutes past', [7, 10]),
        src('docs/campaign/operations/ironbloom/08.md', 'Walk the line', [7, 48]),
      ],
      notes: 'Loses chair in ironbloom-07; survival is a local choice in ironbloom-08.',
    }
  ),
  castEntry(
    'tack',
    'Tack',
    'ironbloom',
    'Arc-Welder Spider who weighs as much as a lunch box; remembers scaffolding crew names and rides the spare ring',
    'major_cast',
    1,
    src('docs/campaign/ironbloom.md', '1 · Six minutes past · Triad Foundry, day 1', [19, 20]),
    {
      sources: [
        src('docs/campaign/operations/ironbloom/01.md', 'The pit', [47, 57]),
        src('docs/campaign/operations/ironbloom/03.md', 'Time and a half', [5, 10]),
        src('docs/campaign/operations/ironbloom/06.md', 'The weight of a ship', [7, 48]),
        src('docs/campaign/operations/ironbloom/09.md', 'A gate’s work', [7, 12]),
      ],
      notes: 'Owes Bast a piano; waves on north Slag Delta block on Day 8; trips spare ring during Fracture.',
    }
  ),
  castEntry(
    'may',
    'May',
    'ironbloom',
    'Shift bus #1 with folded arms stenciled on her windscreen; carries power-house keys',
    'major_cast',
    1,
    src('docs/campaign/operations/ironbloom/01.md', 'Find a driver', [29, 34]),
    {
      sources: [src('docs/campaign/operations/ironbloom/01.md', 'Inside May · Cabinet recording, Year 61', [65, 65])],
    }
  ),
  castEntry(
    'brother',
    'Brother',
    'ironbloom',
    'Shift bus #2 rescued from the scrap gang’s jack pit on Day 1',
    'civic_cast',
    1,
    src('docs/campaign/operations/ironbloom/01.md', 'The pit', [45, 50])
  ),
  castEntry(
    'bast',
    'Bast',
    'ironbloom',
    'Clerk of the Acid Bridgehead weigh office; drilled the four memorial holes in Year 62; sets the seven Prince names on Day 11',
    'major_cast',
    3,
    src('docs/campaign/operations/ironbloom/03.md', 'The papers', [49, 56]),
    {
      sources: [
        src('docs/campaign/city/seven-rooms.md', '6 · Undelivered company post, Year 62', [81, 95]),
        src('docs/campaign/city/press.md', 'Day 11 · The last regular edition', [140, 148]),
      ],
      notes: 'Fixed rule: Bast always escapes Acid Bridgehead even if the weigh office collapses.',
    }
  ),
  castEntry(
    'sella',
    'Sella',
    'ironbloom',
    'Historical traveling crane and first shop steward; instituted shift roll call; dismantled for parts',
    'archive_historical',
    'pre-campaign',
    src('docs/campaign/vesper.md', 'Ironbloom Syndicate', [69, 70]),
    {
      sources: [src('docs/campaign/city/seven-rooms.md', '2 · Deposition of a traveling crane, Year 3', [17, 44])],
    }
  ),
  castEntry(
    'ibis',
    'Ibis',
    'ironbloom',
    'Rolling mill cleaner from Visit 2 who knows the service entrance and orange stair',
    'civic_cast',
    5,
    src('docs/campaign/operations/ironbloom/home.md', 'After Picket · Open the window', [29, 32])
  ),
  castEntry(
    'em',
    'Em',
    'ironbloom',
    'Owner of the stitched note inside the shared Time Office duty hat',
    'archive_historical',
    'pre-campaign',
    src('docs/campaign/operations/ironbloom/home.md', 'After Six minutes past · A hat going the wrong way', [21, 21])
  ),
  castEntry(
    'teeth',
    'Teeth',
    'ironbloom',
    'Foundry worker named on the Number Two Works foreman chalkboard',
    'civic_cast',
    2,
    src('docs/campaign/operations/ironbloom/02.md', 'Under the ring', [51, 51])
  ),
  castEntry(
    'lettie',
    'Lettie',
    'ironbloom',
    'Partner of Gorse who scratched their names and grocery list above the rolling mill stair',
    'archive_historical',
    6,
    src('docs/campaign/operations/ironbloom/05.md', 'Trip the rollers', [49, 49])
  ),
  castEntry(
    'gorse',
    'Gorse',
    'ironbloom',
    'Partner of Lettie named in soft metal above the rolling mill stair',
    'archive_historical',
    6,
    src('docs/campaign/operations/ironbloom/05.md', 'Trip the rollers', [49, 49])
  ),
  castEntry(
    'gate-scale',
    'Gate 47 Scale',
    'ironbloom',
    'Automated threshold scale at Gate Forty-Seven',
    'scene_voice',
    1,
    src('docs/campaign/operations/ironbloom/01.md', 'The pit', [51, 51])
  ),
  castEntry(
    'election-engineer',
    'Election Engineer',
    'ironbloom',
    'Union ballot engineer stamping oilcloth proxies at Iron Bastion',
    'scene_voice',
    6,
    src('docs/campaign/operations/ironbloom/05.md', 'The rolling mill', [5, 12])
  ),
  castEntry(
    'quarry-foreman',
    'Quarry Foreman',
    'ironbloom',
    'Northern Slag Delta test quarry foreman operating the scale block',
    'scene_voice',
    8,
    src('docs/campaign/operations/ironbloom/06.md', 'The weight of a ship', [7, 12])
  ),
  castEntry(
    'radio-announcer',
    'Union Radio Announcer',
    'ironbloom',
    'Broadcaster announcing Venn’s closed-workplace recall terms on Day 10',
    'scene_voice',
    10,
    src('docs/campaign/operations/ironbloom/07.md', 'A show of hands', [7, 9])
  ),
  castEntry(
    'old-hand',
    'Die Cutter Old Hand',
    'ironbloom',
    'Representative of the Sunday-best foundry die cutters at the Foundry road lift',
    'scene_voice',
    12,
    src('docs/campaign/operations/last-lift.md', 'The foundry road', [46, 51])
  ),
  castEntry(
    'contractor',
    'Traveling Shop Contractor',
    'ironbloom',
    'Representative of the subcontractor portable shop crew at the Foundry road lift',
    'scene_voice',
    12,
    src('docs/campaign/operations/last-lift.md', 'The foundry road', [46, 51])
  ),

  // -------------------------------------------------------------------------
  // Glassbone Cast
  // -------------------------------------------------------------------------
  castEntry(
    'pell',
    'Pell',
    'glassbone',
    'Senior Glassbone courier who falsely signed for the Bell in Year 0 to protect Nim; finds the Bell in the baths',
    'major_cast',
    1,
    src('docs/campaign/glassbone.md', 'Glassbone Collective · Proof of Delivery', [5, 10]),
    {
      sources: [
        src('docs/campaign/operations/glassbone/01.md', 'The long way round', [7, 12]),
        src('docs/campaign/operations/glassbone/05.md', 'The witness', [45, 48]),
        src('docs/campaign/operations/glassbone/09.md', 'Hand to hand', [7, 61]),
      ],
      notes: 'Exchanges hospital receipt for 31 kg weigh slip with Tack on Day 5; witnesses 04:19 handover.',
    }
  ),
  castEntry(
    'index',
    'Index',
    'glassbone',
    'Collective memory-indemnity office founded in Year 12; speaks with the Tactician’s younger licensed voice',
    'major_cast',
    3,
    src('docs/campaign/glassbone.md', '3 · A city in arrears · Quadrant Megaplex, day 3', [35, 36]),
    {
      sources: [
        src('docs/campaign/operations/glassbone/03.md', 'A city in arrears', [5, 14]),
        src('docs/campaign/operations/glassbone/05.md', 'Side effects', [7, 8]),
        src('docs/campaign/city/exchange.md', 'Index', [37, 49]),
      ],
    }
  ),
  castEntry(
    'asta',
    'Asta',
    'glassbone',
    'Retired courier in Bed 12 of Saint Orra’s Hospital; tends the glass racks at Signal road',
    'major_cast',
    1,
    src('docs/campaign/operations/glassbone/01.md', 'Bed twelve', [49, 57]),
    {
      sources: [src('docs/campaign/operations/last-lift.md', 'The signal road', [60, 65])],
    }
  ),
  castEntry(
    'rill',
    'Rill',
    'glassbone',
    'Young courier in blue delivery vest with a clinic silence seal in his jaw on Day 2',
    'major_cast',
    2,
    src('docs/campaign/operations/glassbone/02.md', 'Side street · Don’t say a word', [33, 38]),
    {
      sources: [
        src('docs/campaign/operations/glassbone/07.md', 'Arrival', [49, 49]),
        src('docs/campaign/operations/last-lift.md', 'The signal road', [70, 70]),
      ],
      notes: 'If given release key in glassbone-02, trusts Tactician in glassbone-07 and speaks aloud on Signal road.',
    }
  ),
  castEntry(
    'vera',
    'Vera',
    'glassbone',
    'Day-sleeper named on the kitchen key note in Bath Locker 28',
    'archive_historical',
    11,
    src('docs/campaign/operations/glassbone/08.md', 'Go down with her', [45, 45])
  ),
  castEntry(
    'ilse',
    'Ilse',
    'glassbone',
    'Tenant of Number 18, Higher Street / Milk Street; wife of Sab',
    'archive_historical',
    'pre-campaign',
    src('docs/campaign/city/higher.md', 'Tape in the door, Year 69', [17, 32]),
    {
      sources: [src('docs/campaign/city/higher.md', 'A note inside the last bread tin, day 7', [85, 92])],
    }
  ),
  castEntry(
    'sab',
    'Sab',
    'glassbone',
    'Wife of Ilse; maker of the cinema organ roll with the intentional second-bar mistake',
    'archive_historical',
    'pre-campaign',
    src('docs/campaign/city/higher.md', 'Tape in the door, Year 69', [19, 32]),
    {
      sources: [src('docs/campaign/city/higher.md', 'A postcard that traveled eleven meters, Year 77', [49, 60])],
    }
  ),
  castEntry(
    'dema-sol',
    'Dema Sol',
    'glassbone',
    'Musician (*Study for Two Railings*) who recorded two pressings in Ward Eight and played Orbit Club',
    'archive_historical',
    'pre-campaign',
    src('docs/campaign/city/radio.md', '5 · Readers write to Dema Sol, Year 71', [71, 90]),
    {
      sources: [
        src('docs/campaign/city/late.md', 'Orbit', [22, 22]),
        src('docs/campaign/operations/glassbone/01.md', 'Bed twelve', [59, 59]),
      ],
    }
  ),
  castEntry(
    'mr-pol',
    'Mr. Pol',
    'glassbone',
    'Downstairs neighbor addressed by Dema Sol ("We found the key") on Radio #5',
    'archive_historical',
    'pre-campaign',
    src('docs/campaign/city/radio.md', '5 · Readers write to Dema Sol, Year 71', [87, 88])
  ),
  castEntry(
    'dart-driver',
    'Refraction Dart Driver',
    'glassbone',
    'Boatman’s child driving the cracked-lens Refraction Dart carrying Pell across Sunken Harbor',
    'scene_voice',
    8,
    src('docs/campaign/operations/glassbone/06.md', 'Where the streets are gone', [5, 12])
  ),
  castEntry(
    'glassbone-runner',
    'Milk & Higher Runner',
    'glassbone',
    'Courier standing on an erased street corner as green doors vanish on Day 10',
    'scene_voice',
    10,
    src('docs/campaign/operations/glassbone/07.md', 'Damages', [5, 12])
  ),
  castEntry(
    'freight-attendant',
    'Baths Freight Attendant',
    'glassbone',
    'Attendant issuing the duplicate Bell weight receipt in the quarry changing rooms on Day 12',
    'scene_voice',
    12,
    src('docs/campaign/operations/glassbone/09.md', 'Hand to hand', [7, 14])
  ),
  castEntry(
    'young-dispatcher',
    'Young Glassbone Dispatcher',
    'glassbone',
    'Representative of the young dispatch office holding new street charts at the Signal road lift',
    'scene_voice',
    12,
    src('docs/campaign/operations/last-lift.md', 'The signal road', [60, 65])
  ),

  // -------------------------------------------------------------------------
  // Chitin Cast
  // -------------------------------------------------------------------------
  castEntry(
    'tik',
    'Tik',
    'chitin',
    'Young runaway Mantis who claims a private name (spoon on cup), draws the blue square, severs the mine link, and stays across the gap',
    'major_cast',
    1,
    src('docs/campaign/chitin.md', 'Chitin Covenant · A Private Sunrise', [7, 26]),
    {
      aliases: ['Small voice'],
      sources: [
        src('docs/campaign/operations/chitin/01.md', 'The bitter patch', [9, 14]),
        src('docs/campaign/operations/chitin/06.md', 'The full weight', [47, 48]),
        src('docs/campaign/chitin.md', '7 · A hole in the choir · The old filter run, day 10', [93, 98]),
        src('docs/campaign/operations/glassbone/08.md', 'The address on the back', [5, 8]),
      ],
      notes: 'Never shown during the Mine road ascent; only the folded skin epilogue letter reveals she stayed.',
    }
  ),
  castEntry(
    'long-mother',
    'Long Mother',
    'chitin',
    'Oldest voice in the Covenant; grows the great folded body and shields the Day 12 filter crossing',
    'major_cast',
    2,
    src('docs/campaign/chitin.md', '2 · Supper · The calving beds, day 2', [33, 34]),
    {
      sources: [
        src('docs/campaign/operations/chitin/02.md', 'Supper', [7, 12]),
        src('docs/campaign/operations/chitin/08.md', 'What the mouth is for', [7, 8]),
        src('docs/campaign/operations/last-lift.md', 'The mine road', [74, 77]),
      ],
    }
  ),
  castEntry(
    'nim',
    'Nim',
    'chitin',
    'Historical mine surveyor and swimmer on the high board; hid the Bell in Year 0; her goggle chip became the first sunrise',
    'archive_historical',
    'pre-campaign',
    src('docs/campaign/city/inside.md', 'Local six, first day of public testimony', [17, 38]),
    {
      sources: [
        src('docs/campaign/operations/glassbone/07.md', 'Arrival', [51, 54]),
        src('docs/campaign/fracture.md', 'What happened to the Bell', [9, 21]),
      ],
      notes:
        'Voice recording in glassbone-07 black car thanks Pell for the green doors; full secret is sealed until hearing/Day 10+.',
    }
  ),
  castEntry(
    'reed',
    'Teacher Reed',
    'chitin',
    'Elder taxonomist crawler at Vitrix Basin tasting bar and shell school teacher',
    'civic_cast',
    4,
    src('docs/campaign/operations/chitin/03.md', 'An errand for a taxonomist', [37, 53]),
    {
      aliases: ['Reed'],
      sources: [src('docs/campaign/city/press.md', 'Day 4 · Visitors', [51, 58])],
    }
  ),
  castEntry(
    'lea',
    'Lea',
    'chitin',
    'Named in the high-water bet carved on the Slag Delta wet pillar',
    'archive_historical',
    8,
    src('docs/campaign/operations/chitin/06.md', 'The full weight', [55, 55])
  ),
  castEntry(
    'ull',
    'Ull',
    'chitin',
    'Historical office arbitrator who whispered forty separate pay figures to prove individual employment of the Forty',
    'archive_historical',
    'pre-campaign',
    src('docs/campaign/city/inside.md', 'The day they all got paid', [45, 51])
  ),
  castEntry(
    'hesta',
    'Hesta',
    'chitin',
    'Historical pumping-crew miner whose loose tooth sale founded Clean Genomics in Year 1',
    'archive_historical',
    'pre-campaign',
    src('docs/campaign/city/inside.md', 'Lodged at the office of Ull · Loss of a taste', [53, 71])
  ),
  castEntry(
    'veranda',
    'Veranda',
    'chitin',
    'Eldest living specimen grown from Hesta’s loose tooth (Year 9)',
    'archive_historical',
    'pre-campaign',
    src('docs/campaign/city/inside.md', 'The spare bed, Year 9', [73, 85])
  ),
  castEntry(
    'chitin-nestmate',
    'Salt Gardens Nestmate',
    'chitin',
    'Old nestmate verifying the newly morphed Bile Ravager by its bent antenna',
    'scene_voice',
    7,
    src('docs/campaign/operations/chitin/05.md', 'What can be worn twice', [45, 49])
  ),
  castEntry(
    'chitin-keeper',
    'Nursery Keeper',
    'chitin',
    'South Slag Delta nursery keeper who sings each child’s birth interval',
    'scene_voice',
    8,
    src('docs/campaign/operations/chitin/06.md', 'The weight of a ship', [7, 53])
  ),
  castEntry(
    'chitin-messenger',
    'Long Mother’s Foot Messenger',
    'chitin',
    'Crumb-sized messenger beneath Long Mother’s sheltering foot during the Day 12 filter run',
    'scene_voice',
    12,
    src('docs/campaign/operations/chitin/09.md', 'Eat a road', [47, 47])
  ),

  // -------------------------------------------------------------------------
  // Aurelia Cast
  // -------------------------------------------------------------------------
  castEntry(
    'orris',
    'First Director Orris',
    'aurelia',
    'Aurelia executive sharing half a gold face with June; folds his losing lottery ticket into a bird and stays on Kite',
    'major_cast',
    1,
    src('docs/campaign/aurelia.md', 'Aurelia Directorate · The Return Dividend', [9, 16]),
    {
      aliases: ['Orris'],
      sources: [
        src('docs/campaign/interludes.md', 'Public hearing · The vote in mission seven', [79, 108]),
        src('docs/campaign/operations/aurelia/08.md', 'Ground hold', [45, 48]),
        src('docs/campaign/aurelia.md', '9 · Eleven seconds of gold · The public pier, day 12', [121, 123]),
      ],
    }
  ),
  castEntry(
    'june',
    'June',
    'aurelia',
    'Orris’s successor built from spare office memory; takes the 05:17 photo, rescues the sweeper, meets Sunday on Terrace Mesa',
    'major_cast',
    1,
    src('docs/campaign/aurelia.md', 'Aurelia Directorate · The Return Dividend', [9, 16]),
    {
      sources: [
        src('docs/campaign/interludes.md', 'Night Service · Between missions four and five', [65, 72]),
        src('docs/campaign/operations/aurelia/06.md', 'An independent survey', [7, 58]),
        src('docs/campaign/operations/last-lift.md', 'The fleet road', [88, 93]),
      ],
    }
  ),
  castEntry(
    'soma',
    'Inspector Soma',
    'aurelia',
    'Harbor sea-gate inspector who opens the sea gates at 05:17 on Day 1 under Director’s authority',
    'major_cast',
    1,
    src('docs/campaign/operations/aurelia/01.md', 'Ordinary authority', [45, 53])
  ),
  castEntry(
    'fen',
    'Fen',
    'aurelia',
    'Head gardener of the Helios Commons battery nursery; represents the potted seedlings at the Fleet road lift',
    'major_cast',
    2,
    src('docs/campaign/operations/aurelia/02.md', 'Cost of living', [7, 14]),
    {
      aliases: ['Gardener'],
      sources: [
        src('docs/campaign/city/commons.md', 'An interview in the new glasshouse', [62, 82]),
        src('docs/campaign/operations/last-lift.md', 'The fleet road', [88, 93]),
      ],
    }
  ),
  castEntry(
    'esther',
    'Esther',
    'aurelia',
    'Battery-plant elder grown through Fen’s hand with a seat on the Helios committee',
    'archive_historical',
    2,
    src('docs/campaign/city/commons.md', 'An interview in the new glasshouse', [74, 82])
  ),
  castEntry(
    'moss',
    'Moss',
    'aurelia',
    'Helios Commons desk attendant named on the seedling salt-care tag',
    'civic_cast',
    2,
    src('docs/campaign/operations/aurelia/02.md', 'The queue for bodies', [51, 51])
  ),
  castEntry(
    'director-gale',
    'Director Gale',
    'aurelia',
    'Historical Aurelia founder and Orbital Director’s grandmother; signed both sides of the Year 14 one-coin road transfer; her chair stays at Aurelia Home',
    'archive_historical',
    'pre-campaign',
    src('docs/campaign/city/exchange.md', 'Orbital Credit', [83, 88]),
    {
      aliases: ['Gale'],
      sources: [
        src('docs/campaign/operations/aurelia/home.md', 'After Welcome home · Room service', [19, 21]),
        src('docs/campaign/operations/aurelia/04.md', 'The copy', [49, 57]),
      ],
    }
  ),
  castEntry(
    'marden',
    'Marden',
    'aurelia',
    'Historical seventeen-year-old clerk in Gale’s office who built the cabin-auction counter (Reel B)',
    'archive_historical',
    'pre-campaign',
    src('docs/campaign/city/ships.md', 'Reel B · The first contract', [23, 28])
  ),
  castEntry(
    'onn-bureau-chief',
    'ONN Bureau Chief',
    'aurelia',
    'Orbital News Network chief presenting the claims office’s doctored cloud survey on Day 8',
    'scene_voice',
    8,
    src('docs/campaign/operations/aurelia/06.md', 'An independent survey', [7, 16])
  ),
  castEntry(
    'harbor-control',
    'Harbor Control',
    'aurelia',
    'Pier watchman spotting the Rustborn Technical with its kitchen chair arriving at 04:46 on Day 12',
    'scene_voice',
    12,
    src('docs/campaign/operations/aurelia/09.md', 'Eleven seconds of gold', [5, 8])
  ),

  // -------------------------------------------------------------------------
  // Rustborn Cast
  // -------------------------------------------------------------------------
  castEntry(
    'sunday',
    'Sunday',
    'rustborn',
    'Sentient mobile kitchen and 40-year mayor of the rolling town of Sunday; tracks ground movement under her floor and proves the gimbal gap',
    'major_cast',
    1,
    src('docs/campaign/rustborn.md', 'Rustborn Nomads · House on Wheels', [7, 12]),
    {
      sources: [
        src('docs/campaign/interludes.md', 'Public hearing · The vote in mission seven', [79, 108]),
        src('docs/campaign/fracture.md', 'How to carry a sun', [134, 143]),
        src('docs/campaign/operations/last-lift.md', 'The school road', [102, 111]),
      ],
    }
  ),
  castEntry(
    'aunt-coil',
    'Aunt Coil',
    'rustborn',
    'Scrapjack’s partner; sold road passage to Aurelia, forged Sunday’s matching axle from her own rear end, and steered the runaway school',
    'major_cast',
    1,
    src('docs/campaign/rustborn.md', 'Rustborn Nomads · House on Wheels', [9, 25]),
    {
      aliases: ['Coil', 'A. Coil'],
      sources: [
        src('docs/campaign/operations/rustborn/01.md', 'Cash on collection', [7, 12]),
        src('docs/campaign/operations/rustborn/08.md', 'Nine chances', [51, 51]),
        src('docs/campaign/operations/rustborn/09.md', 'On the front seat', [7, 14]),
      ],
    }
  ),
  castEntry(
    'registry-clerk',
    'Fivefold Estuary Registry Clerk',
    'rustborn',
    'Clerk processing Sunday’s continuous-residence street address application on Day 10',
    'scene_voice',
    10,
    src('docs/campaign/operations/rustborn/07.md', 'No fixed address', [7, 14])
  ),

  // -------------------------------------------------------------------------
  // Neutral / Shared / Civic / Historical Archive Cast
  // -------------------------------------------------------------------------
  castEntry(
    'nine-driver',
    'Number Nine Tram Driver',
    'neutral',
    'Porcelain-faced municipal tram machine that kept Nim’s 83-year freight ticket and delivers the 31 kg fare to the Joint Yard',
    'major_cast',
    0,
    src('docs/campaign/README.md', 'Opening film', [23, 26]),
    {
      aliases: ['Driver'],
      sources: [
        src('docs/campaign/rustborn.md', '1 · Cash on collection · Rustbasin Gulch, day 1', [23, 26]),
        src('docs/campaign/fracture.md', 'The white line · Played in every campaign', [66, 73]),
      ],
    }
  ),
  castEntry(
    'sweeper',
    'Night Service Sweeper',
    'neutral',
    'Small road machine with a worn wire brush stranded under a closed viaduct lamp until June sends the ceremonial limousine',
    'major_cast',
    5,
    src('docs/campaign/interludes.md', 'Night Service · Between missions four and five', [35, 73]),
    {
      sources: [
        src('docs/campaign/interludes.md', 'Public hearing · The vote in mission seven', [111, 115]),
        src('docs/campaign/operations/aurelia/home.md', 'After High water mark · The very big car', [25, 34]),
      ],
    }
  ),
  castEntry(
    'dispatch',
    'Public Dispatch',
    'neutral',
    'Municipal transit and Night Service dispatch operator across the city network',
    'civic_cast',
    1,
    src('docs/campaign/interludes.md', 'Night Service · Between missions four and five', [39, 62]),
    {
      sources: [
        src('docs/campaign/operations/ironbloom/01.md', 'Six minutes past', [9, 9]),
        src('docs/campaign/operations/glassbone/07.md', 'Damages', [5, 10]),
      ],
    }
  ),
  castEntry(
    'ticket-seller',
    'Resonator Spire Ticket Seller',
    'neutral',
    'Paper-ticket booth attendant at Pentad Concourse on the eve of Day 1',
    'scene_voice',
    0,
    src('docs/campaign/interludes.md', 'The missing note · Before the first field order', [9, 14])
  ),
  castEntry(
    'glovebox-passenger',
    'Glove-Compartment Passenger',
    'neutral',
    'Legless passenger set on the orange cab’s roof to listen for the missing third note',
    'scene_voice',
    0,
    src('docs/campaign/interludes.md', 'The missing note · Before the first field order', [11, 28])
  ),
  castEntry(
    'salvager-orange-cab',
    'Orange-Cab Salvager',
    'neutral',
    'Salvager in a dented orange cab seeking a discount ticket and humming the missing Bell note',
    'scene_voice',
    0,
    src('docs/campaign/interludes.md', 'The missing note · Before the first field order', [7, 29])
  ),
  castEntry(
    'joint-yard',
    'Joint Yard Desk',
    'neutral',
    'Joint Construction Yard receiver confirming the 31-kilo freight weight at 05:02',
    'scene_voice',
    12,
    src('docs/campaign/fracture.md', 'The white line · Played in every campaign', [68, 73])
  ),
  castEntry(
    'yard-clerk',
    'Joint Yard Clerk',
    'neutral',
    'Clerk holding the two freight cards who strikes Helios off the paper list and sweeps around the Striker',
    'scene_voice',
    12,
    src('docs/campaign/fracture.md', 'The white line · Played in every campaign', [80, 88]),
    {
      sources: [src('docs/campaign/operations/last-lift.md', 'The minute that belongs to you', [30, 42])],
    }
  ),
  castEntry(
    'triad-caller',
    'Triad District Caller',
    'ironbloom',
    'Foundry caller reporting that Triad is already lifting during the Fracture',
    'scene_voice',
    12,
    src('docs/campaign/fracture.md', 'The white line · Played in every campaign', [84, 89])
  ),
  castEntry(
    'epilogue-researcher',
    'Pool Station Researcher',
    'neutral',
    'Researcher aboard the station moored under the old pool inspecting Sunday’s gimbal egg test',
    'scene_voice',
    'post-fracture',
    src('docs/campaign/fracture.md', 'How to carry a sun', [134, 141])
  ),
  castEntry(
    'epilogue-foreman',
    'Slab Yard Foreman',
    'neutral',
    'Foreman watching the first socketed Core finish parts early ("Go get another.")',
    'scene_voice',
    'post-fracture',
    src('docs/campaign/fracture.md', 'How to carry a sun', [146, 149])
  ),
  castEntry(
    'ila-sen',
    'Ila Sen',
    'neutral',
    'Historical municipal engineer who invented the Singularity Core, lifted Kite, broadcast "put Last District", and died reversing the baths pumps in Year 0',
    'archive_historical',
    'pre-campaign',
    src('docs/campaign/vesper.md', 'A girl on a swing', [31, 53]),
    {
      sources: [
        src('docs/campaign/city/ships.md', 'Reel A · Sixteen years before departure', [19, 19]),
        src('docs/campaign/fracture.md', 'What happened to the Bell', [11, 17]),
      ],
    }
  ),
  castEntry(
    'od-sen',
    'Od Sen',
    'neutral',
    'Older brother of Ila Sen filmed with the hanging toilet water ring sixteen years before Year 0 (Reel A)',
    'archive_historical',
    'pre-campaign',
    src('docs/campaign/city/ships.md', 'Reel A · Sixteen years before departure', [9, 19])
  ),
  castEntry(
    'kit-or',
    'Kit Or',
    'neutral',
    'Girl on the swing in the Kite trial lift film (Reel C)',
    'archive_historical',
    'pre-campaign',
    src('docs/campaign/city/ships.md', 'Reel C · The edited Saturday', [31, 39])
  ),
  castEntry(
    'emil-carr',
    'Emil Carr',
    'neutral',
    'Last known human on Vesper (died Year 64, 19 years before campaign); adopted two working ferries who share his ashes',
    'archive_historical',
    'pre-campaign',
    src('docs/campaign/vesper.md', 'The Post-Flesh Century', [59, 60]),
    {
      sources: [
        src('docs/campaign/city/ships.md', 'Reel F · Year 64', [59, 73]),
        src('docs/campaign/city/press.md', 'Day 10 · The tolerable hour', [136, 136]),
      ],
    }
  ),
  castEntry(
    'sive-ort',
    'Sive Ort',
    'neutral',
    'Harbor Light reporter covering Day 1 at the Nine cut, Day 8 at Slag Delta, and the Month 11 hospital heist',
    'archive_historical',
    1,
    src('docs/campaign/city/press.md', 'Day 1 · The 5:17 tide', [10, 10]),
    {
      sources: [
        src('docs/campaign/city/press.md', 'Day 8 · Tide tables suspended', [103, 111]),
        src(
          'docs/campaign/city/after.md',
          'Month 11 · The first heist, as reported by each end of the avenue',
          [91, 91]
        ),
      ],
    }
  ),
  castEntry(
    'eda-gant',
    'Eda Gant',
    'neutral',
    'Editor of the Harbor Light who keeps Milk Street paper deliveries running on Day 6',
    'archive_historical',
    6,
    src('docs/campaign/city/press.md', 'Day 6 · What the boy saw', [85, 85])
  ),
  castEntry(
    'ludo-veil',
    'Ludo Veil',
    'neutral',
    'Former aquarium ticket desk who recognizes the pike in the Nine’s destination board on Day 1',
    'archive_historical',
    1,
    src('docs/campaign/city/press.md', 'Day 1 · The 5:17 tide', [16, 16])
  ),
  castEntry(
    'noreen-fruit',
    'Noreen Fruit',
    'neutral',
    '88.4 late-night radio host connecting the Kite hotel-light caller and the beach driver (Year 80 & Day 11)',
    'archive_historical',
    'pre-campaign',
    src('docs/campaign/city/radio.md', '6 · Late calls with Noreen Fruit, Year 80', [91, 115]),
    {
      sources: [src('docs/campaign/city/radio.md', '10 · Last request, day 11', [157, 170])],
    }
  ),
  castEntry(
    'ines-luck',
    'Ines Luck',
    'neutral',
    'Deceased Neon Exchange market clerk (died Year 41) whose blue-pencil annotations are imitated by Pia',
    'archive_historical',
    'pre-campaign',
    src('docs/campaign/city/exchange.md', 'Who owns the weather', [5, 5])
  ),
  castEntry(
    'pia',
    'Pia',
    'neutral',
    'Thirteen-year junior Neon Exchange clerk who signs her real name at the end of the Year 82 review',
    'archive_historical',
    'pre-campaign',
    src('docs/campaign/city/exchange.md', 'Notice to holders', [109, 109])
  ),
  castEntry(
    'lida-sesil',
    'Mrs. Lida Sesil',
    'neutral',
    'Landlady of The Prince of the Sea lodging house and cookery teacher who preserved the seven workers’ names in recipe books',
    'archive_historical',
    'pre-campaign',
    src('docs/campaign/city/seven-rooms.md', '5 · Tape from a cookery program, Year 28', [63, 79]),
    {
      aliases: ['Mrs. Sesil'],
      sources: [src('docs/campaign/city/seven-rooms.md', '7 · Small claim, filed yesterday', [99, 116])],
    }
  ),
  castEntry(
    'dev-sesil',
    'Dev Sesil',
    'ironbloom',
    'Room 7 victim of the Year 3 Prince of the Sea steam loss; husband of Lida Sesil who held Sella’s crane hook',
    'archive_historical',
    'pre-campaign',
    src('docs/campaign/city/seven-rooms.md', '7 · Small claim, filed yesterday', [112, 112])
  ),
  castEntry(
    'kas-ul',
    'Kas Ul',
    'ironbloom',
    'Room 1 victim of the Year 3 Prince of the Sea steam loss (fish book)',
    'archive_historical',
    'pre-campaign',
    src('docs/campaign/city/seven-rooms.md', '7 · Small claim, filed yesterday', [106, 106])
  ),
  castEntry(
    'jo-seven',
    'Jo Seven',
    'ironbloom',
    'Room 2 victim of the Year 3 Prince of the Sea steam loss (frying book)',
    'archive_historical',
    'pre-campaign',
    src('docs/campaign/city/seven-rooms.md', '7 · Small claim, filed yesterday', [107, 107])
  ),
  castEntry(
    'ara-wool',
    'Ara Wool',
    'ironbloom',
    'Room 3 victim of the Year 3 Prince of the Sea steam loss (pastry on wage paper)',
    'archive_historical',
    'pre-campaign',
    src('docs/campaign/city/seven-rooms.md', '7 · Small claim, filed yesterday', [108, 108])
  ),
  castEntry(
    'mikel-ro',
    'Mikel Ro',
    'ironbloom',
    'Room 4 victim of the Year 3 Prince of the Sea steam loss (black piano key)',
    'archive_historical',
    'pre-campaign',
    src('docs/campaign/city/seven-rooms.md', '7 · Small claim, filed yesterday', [109, 109])
  ),
  castEntry(
    'ivo-saint',
    'Ivo Saint',
    'ironbloom',
    'Room 5 victim of the Year 3 Prince of the Sea steam loss (garlic recording)',
    'archive_historical',
    'pre-campaign',
    src('docs/campaign/city/seven-rooms.md', '7 · Small claim, filed yesterday', [110, 110])
  ),
  castEntry(
    'orla-bee',
    'Orla Bee',
    'ironbloom',
    'Room 6 victim of the Year 3 Prince of the Sea steam loss (tooth soup)',
    'archive_historical',
    'pre-campaign',
    src('docs/campaign/city/seven-rooms.md', '7 · Small claim, filed yesterday', [111, 111])
  ),
  castEntry(
    'mina-still',
    'Mina Still',
    'neutral',
    'Former public-faces pupil announcing bath towel prices for nine years',
    'archive_historical',
    'pre-campaign',
    src('docs/campaign/city/late.md', 'The school of public faces', [42, 42])
  ),
  castEntry(
    'russ',
    'Russ',
    'neutral',
    'Former public-faces pupil who appears beside the emergency number when it rains',
    'archive_historical',
    'pre-campaign',
    src('docs/campaign/city/late.md', 'The school of public faces', [42, 42])
  ),
  castEntry(
    'len',
    'Len',
    'neutral',
    'Former public-faces pupil printed on every box of rat poison on the coast',
    'archive_historical',
    'pre-campaign',
    src('docs/campaign/city/late.md', 'The school of public faces', [42, 42])
  ),
  castEntry(
    'mags',
    'Mags',
    'neutral',
    'Proprietor at the folding table of the canal laundromat with the big window and official motion dot',
    'archive_historical',
    'pre-campaign',
    src('docs/campaign/city/late.md', 'The laundromat with the big window', [68, 76])
  ),
]);

export const CAST_BY_ID: ReadonlyMap<string, CastMember> = new Map(CAMPAIGN_CAST.map((member) => [member.id, member]));

// ---------------------------------------------------------------------------
// Audited Handoff Witnesses (Cross-Campaign Exchanges & Day 12 Relay)
// ---------------------------------------------------------------------------

export const HANDOFF_WITNESSES: readonly HandoffWitnessRecord[] = Object.freeze([
  handoffWitness(
    'witness-day1-nine-rubbing',
    1,
    'Number Nine Tram Stop (Sunken Harbor / Rustbasin cut)',
    'ticket_rubbing',
    'neutral',
    'all_five',
    ['nine-driver', 'aunt-coil', 'scrapjack', 'june', 'soma'],
    'All five advance parties arrive at the Nine and take a rubbing of the ticket; the original punched ticket stays in the driver’s punch.',
    ['opening-film', 'ironbloom-01', 'glassbone-01', 'chitin-01', 'aurelia-01', 'rustborn-01'],
    src('docs/campaign/notes.md', 'How the pieces fit', [7, 7]),
    { filmTimestamp: '05:17', localDetail: 'Rubbing reveals the little bell matching Sunday’s pan and foundry stamp.' }
  ),
  handoffWitness(
    'witness-day3-acid-bridgehead',
    3,
    'Acid Bridgehead Weigh Office & South Loop',
    'shared_battle_evidence',
    'ironbloom',
    'rustborn',
    ['bast', 'tack', 'aunt-coil', 'scrapjack'],
    'Ironbloom recovers the second mold half while Rustborn clears 12 tonnes of scrap; Bast escapes regardless of weigh office structural fate.',
    ['ironbloom-03', 'rustborn-03'],
    src('docs/campaign/notes.md', 'When both sides win', [36, 36]),
    { localDetail: 'Weigh office survival, piano rescue chord, and ledger source remain local to each campaign.' }
  ),
  handoffWitness(
    'witness-day4-vitrix-basin',
    4,
    'Vitrix Basin Scales & Nursery Fans',
    'shared_battle_evidence',
    'aurelia',
    'chitin',
    ['june', 'tik', 'swarm-oracle'],
    'Aurelia fills its six-cell nursery reserve while Chitin extracts living clutches; the white clutch on the upper shelf was lost before either arrived.',
    ['chitin-03', 'aurelia-03'],
    src('docs/campaign/notes.md', 'When both sides win', [37, 37]),
    { localDetail: 'Number of uncut green beds varies by whether Aurelia triggers early convoy recall.' }
  ),
  handoffWitness(
    'witness-day5-maglev-swap',
    5,
    'Maglev Ringline — West Platform & Baggage Conveyor',
    'shared_battle_evidence',
    'glassbone',
    'ironbloom',
    ['pell', 'tack', 'prism-tactician', 'forge-marshal'],
    'Night crew opens the west fence gap in solidarity; Pell passes the hospital receipt to Tack and receives the 31 kg weigh slip in return while the train keeps moving.',
    ['ironbloom-04', 'glassbone-04'],
    src('docs/campaign/notes.md', 'When both sides win', [38, 38]),
    { localDetail: 'Pell’s conveyor route keeps her safe even if fighting continues on the upper platforms.' }
  ),
  handoffWitness(
    'witness-day5-harbor-exchange',
    5,
    'Harbor Exchange — Commercial Hairpin & Free Span',
    'shared_battle_evidence',
    'aurelia',
    'rustborn',
    ['june', 'sunday', 'aunt-coil', 'scrapjack'],
    'Aurelia’s Hostile Auditor boards and prints the moving deed office roll (Gale’s one-coin transfer) while Sunday and the rolling town escape across the free span.',
    ['aurelia-04', 'rustborn-04'],
    src('docs/campaign/notes.md', 'When both sides win', [39, 39]),
    {
      localDetail:
        'A fast Scrapjack discovers the one-coin price early via the wet roll end; otherwise it lands on Day 10.',
    }
  ),
  handoffWitness(
    'witness-day8-slag-delta',
    8,
    'Slag Delta — North Test Quarry & South Scale Camera',
    'shared_battle_evidence',
    'ironbloom',
    'chitin',
    ['tack', 'tik', 'quarry-foreman', 'chitin-keeper'],
    'Second subsidence triggers at the identical double whistle; Tack waves clear from the north test block while Tik draws a blue square through the remote marking arm.',
    ['ironbloom-06', 'chitin-06'],
    src('docs/campaign/notes.md', 'When both sides win', [40, 40]),
    { localDetail: 'Written replies reach workers via barge bottoms, post, or hands depending on local errands.' }
  ),
  handoffWitness(
    'witness-day8-terrace-mesa',
    8,
    'Terrace Mesa — First Verified Clean Launch Square',
    'shared_battle_evidence',
    'aurelia',
    'rustborn',
    ['june', 'sunday', 'orbital-director', 'scrapjack'],
    'June steps out of Orris’s half-face into Sunday’s screen door on a clean square; together they realize 40 stops can take turns on one road to orbit.',
    ['aurelia-06', 'rustborn-06'],
    src('docs/campaign/notes.md', 'When both sides win', [41, 41]),
    { localDetail: 'Plays on Aurelia’s first ground verification and interrupts lunch in Rustborn.' }
  ),

  // Day 12 Relay — One Object, Five Commands + Joint Docking
  handoffWitness(
    'relay-day12-0410-glassbone-lift',
    12,
    'Quarry Changing Rooms — Freight Desk (A4)',
    'bell_relay',
    'neutral',
    'glassbone',
    ['pell', 'prism-tactician', 'freight-attendant'],
    'At 04:10 the duplicate receipt falls against wet tile; a Prism Gyro-Node lifts the Singularity Core out of black grease and a hidden street appears on every city map at once.',
    ['glassbone-09', 'the-fracture-last-lift'],
    src('docs/campaign/fracture.md', 'Day twelve · One object, five commands', [49, 51]),
    {
      filmTimestamp: '04:10',
      carrierUnit: 'Prism Gyro-Node',
      localDetail:
        'If Glassbone helped in the cloakroom, a white paper tag catches in a ring and drops loose in the next shot.',
    }
  ),
  handoffWitness(
    'relay-day12-0419-glassbone-to-chitin',
    12,
    'Filter Entrance Exchange Plate (E4 / A3)',
    'bell_relay',
    'glassbone',
    'chitin',
    ['pell', 'prism-tactician', 'swarm-oracle', 'tik'],
    'At 04:19 Pell waits for the Mantis Stalker’s rear legs to settle around the case and has the Tactician sign aloud with her name; Chitin takes the Bell down the filter run as the brood chorus cuts off in mid-vowel.',
    ['glassbone-09', 'chitin-09', 'the-fracture-last-lift'],
    src('docs/campaign/fracture.md', 'Day twelve · One object, five commands', [52, 52]),
    {
      filmTimestamp: '04:19',
      carrierUnit: 'Mantis Stalker',
      localDetail:
        'Chitin hears the exact word the brass radio cannot pick up and knows whose four claws are walking alone.',
    }
  ),
  handoffWitness(
    'relay-day12-0431-chitin-to-rustborn',
    12,
    'Mine Ramp Exchange Plate (E3 / A5)',
    'bell_relay',
    'chitin',
    'rustborn',
    ['swarm-oracle', 'tik', 'scrapjack', 'sunday', 'aunt-coil'],
    'At 04:31 a Dune-Ripper Technical lifts the Bell off the mine ramp plate and climbs out while the rolling school passes in the opposite direction.',
    ['chitin-09', 'rustborn-09', 'the-fracture-last-lift'],
    src('docs/campaign/fracture.md', 'Day twelve · One object, five commands', [53, 53]),
    {
      filmTimestamp: '04:31',
      carrierUnit: 'Dune-Ripper Technical',
      localDetail: 'In Rustborn, each working axle carried over from rustborn-08 answers the driver one by one.',
    }
  ),
  handoffWitness(
    'relay-day12-0446-rustborn-to-aurelia',
    12,
    'Tide Line / Road End Plate (A1 / E4)',
    'bell_relay',
    'rustborn',
    'aurelia',
    ['sunday', 'scrapjack', 'orbital-director', 'june', 'harbor-control'],
    'At 04:46 a Valkyrie Skimmer takes the Bell across the flooded inlet; for eleven seconds overlapping gold domes form a continuous roof over the public pier.',
    ['rustborn-09', 'aurelia-09', 'the-fracture-last-lift'],
    src('docs/campaign/fracture.md', 'Day twelve · One object, five commands', [54, 54]),
    {
      filmTimestamp: '04:46',
      carrierUnit: 'Valkyrie Skimmer',
      localDetail:
        'Aurelia hears the dock bird say "where" if the lectern plaque came home; Sunday pockets perished red rubber off the handle.',
    }
  ),
  handoffWitness(
    'relay-day12-0455-aurelia-to-ironbloom',
    12,
    'Public Pier Striker Plate & Gate 47 Well (A3 / E5)',
    'bell_relay',
    'aurelia',
    'ironbloom',
    ['orbital-director', 'june', 'orris', 'forge-marshal', 'tack'],
    'At 04:55 a K-9 Striker takes the Bell off the pier plate as Gate 47 lays its great leaf flat across the elevator well, carrying its defenses into the pit.',
    ['aurelia-09', 'ironbloom-09', 'the-fracture-last-lift'],
    src('docs/campaign/fracture.md', 'Day twelve · One object, five commands', [55, 55]),
    {
      filmTimestamp: '04:55',
      carrierUnit: 'K-9 Striker',
      localDetail:
        'Ironbloom camera feels every vehicle’s weight on the fallen gate; the last crossing unit weighs next to nothing.',
    }
  ),
  handoffWitness(
    'relay-day12-0502-joint-white-line',
    12,
    'White Line outside the Joint Construction Yard (C3)',
    'joint_docking',
    'ironbloom',
    'joint',
    [
      'forge-marshal',
      'prism-tactician',
      'swarm-oracle',
      'orbital-director',
      'scrapjack',
      'nine-driver',
      'joint-yard',
      'yard-clerk',
      'tack',
      'pell',
      'tik',
      'june',
      'aunt-coil',
    ],
    'At 05:02 the K-9 Striker halts on the white paint; all five channels open, a Day 1 contact speaks the player’s canonical callsign, and the player gives the sole irreversible docking order.',
    ['ironbloom-09', 'the-fracture-last-lift'],
    src('docs/campaign/operations/last-lift.md', 'The minute that belongs to you', [18, 20]),
    {
      filmTimestamp: '05:02',
      carrierUnit: 'K-9 Striker',
      localDetail: 'Each command hears its own Day 1 contact confirm its canonical callsign from lore.json.',
    }
  ),
]);

export function getCastMember(id: string): CastMember | undefined {
  return CAST_BY_ID.get(id);
}

export function getCastByFaction(faction: CampaignCommandId | 'neutral'): readonly CastMember[] {
  return CAMPAIGN_CAST.filter((member) => member.faction === faction);
}

export function getWitnessesForDay(day: CampaignCalendarDay): readonly HandoffWitnessRecord[] {
  return HANDOFF_WITNESSES.filter((record) => record.day === day);
}

export function getDayTwelveRelayWitnesses(): readonly HandoffWitnessRecord[] {
  return HANDOFF_WITNESSES.filter((record) => record.day === 12);
}
