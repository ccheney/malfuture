/**
 * Complete deterministic index of Vesper's civilian archive (#344):
 * - All 10 `docs/campaign/city/*.md` collections
 * - All 12 dawn editions of the Harbor Light (`city/press`)
 * - All 11 air checks of 88.4 (`city/radio`)
 * - All 5 linked multi-collection investigations (`docs/campaign/city/README.md`)
 *
 * Every item separates publication date from embedded older artifacts, declares
 * item-level day & witness knowledge gates, provides missed-item and post-scenery-loss
 * alternate recovery paths, marks `requiredForMainPlot: false`, references real
 * `#328` cue IDs (never the Fracture-only 3-note chime), and carries 100% sanitized
 * player-facing text with zero author-only notes.
 */

import type { CampaignChapterId, CampaignCommandId, NarrativeDaySlot, WitnessChannelRule } from '../narrative/types.js';
import type { SurveyGridCoord } from '../types.js';
import {
  ARCHIVE_COLLECTION_IDS,
  makeArchiveItem,
  makeGate,
  makeLocation,
  makeRecovery,
  type ArchiveCollectionId,
  type ArchiveCollectionPhase,
  type ArchiveDiscoveryTrigger,
  type ArchiveInvestigationId,
  type ArchiveInvestigationStep,
  type ArchiveItemKind,
  type CivilianArchiveCollection,
  type CivilianArchiveInvestigation,
  type CivilianArchiveItem,
} from './types.js';

interface CollectionDefaults {
  readonly collectionId: ArchiveCollectionId;
  readonly manifestId: string;
  readonly kind: ArchiveItemKind;
  readonly sourceSheet: string;
  readonly defaultCommand: CampaignCommandId | 'shared';
  readonly defaultWitnessRule: WitnessChannelRule;
  readonly defaultTrigger: ArchiveDiscoveryTrigger;
  readonly defaultSceneryId: string;
  readonly defaultCustodian: string;
  readonly defaultRecoveryPlace: string;
  readonly defaultRecoverySummary: string;
}

type CompactItemRow = readonly [
  itemId: string,
  title: string,
  sourceSection: string,
  publicationDate: string,
  embeddedArtifactDate: string | undefined,
  inWorldDay: NarrativeDaySlot,
  chapterId: CampaignChapterId | 'any_home_desk',
  placeLabel: string,
  optionalVoiceCueId: string | null,
  audioDescription: string,
  silentTranscriptText: string,
  extra?: {
    readonly subtitle?: string;
    readonly broadcastTimestamp?: string;
    readonly editionNumber?: number;
    readonly radioSegmentNumber?: number;
    readonly command?: CampaignCommandId | 'shared';
    readonly coord?: SurveyGridCoord;
    readonly hostSceneryId?: string;
    readonly requiresFractureComplete?: boolean;
    readonly requiredClueIds?: readonly string[];
    readonly investigationIds?: readonly ArchiveInvestigationId[];
    readonly extraRecovery?: readonly [
      id: string,
      reason: 'scenery_destroyed' | 'missed_in_mission' | 'missed_home_visit' | 'wrong_shore_campaign',
      availableFromDay: NarrativeDaySlot,
      placeLabel: string,
      custodian: string,
      summary: string,
      lostSceneryId?: string,
    ];
  },
];

function buildCollectionItems(
  cfg: CollectionDefaults,
  rows: readonly CompactItemRow[]
): readonly CivilianArchiveItem[] {
  return rows.map((row) => {
    const [
      itemId,
      title,
      sourceSection,
      publicationDate,
      embeddedArtifactDate,
      inWorldDay,
      chapterId,
      placeLabel,
      optionalVoiceCueId,
      audioDescription,
      silentTranscriptText,
      extra,
    ] = row;
    const cmd = extra?.command ?? cfg.defaultCommand;
    const sceneryId = extra?.hostSceneryId ?? cfg.defaultSceneryId;
    const recoveries = [
      makeRecovery(
        `${itemId}-rec-scenery`,
        'scenery_destroyed',
        inWorldDay,
        'any_home_desk',
        'shared',
        cfg.defaultRecoveryPlace,
        cfg.defaultCustodian,
        cfg.defaultRecoverySummary,
        sceneryId
      ),
      makeRecovery(
        `${itemId}-rec-missed`,
        'missed_in_mission',
        inWorldDay,
        'any_home_desk',
        'shared',
        `Command desk packet · ${cfg.defaultRecoveryPlace}`,
        cfg.defaultCustodian,
        `Delivered to the home desk archive rack if bypassed during ${chapterId}.`
      ),
    ];
    if (extra?.extraRecovery) {
      const [rid, rReason, rDay, rPlace, rCust, rSum, rScenery] = extra.extraRecovery;
      recoveries.push(makeRecovery(rid, rReason, rDay, 'any_home_desk', 'shared', rPlace, rCust, rSum, rScenery));
    }
    return makeArchiveItem({
      itemId,
      collectionId: cfg.collectionId,
      manifestId: cfg.manifestId,
      kind: cfg.kind,
      title,
      ...(extra?.subtitle ? { subtitle: extra.subtitle } : {}),
      sourceSheet: cfg.sourceSheet,
      sourceSection,
      publicationDate,
      ...(embeddedArtifactDate ? { embeddedArtifactDate } : {}),
      inWorldDay,
      ...(extra?.broadcastTimestamp ? { broadcastTimestamp: extra.broadcastTimestamp } : {}),
      ...(extra?.editionNumber !== undefined ? { editionNumber: extra.editionNumber } : {}),
      ...(extra?.radioSegmentNumber !== undefined ? { radioSegmentNumber: extra.radioSegmentNumber } : {}),
      knowledgeGate: makeGate(
        `gate-${itemId}`,
        inWorldDay,
        cfg.defaultWitnessRule,
        extra?.requiresFractureComplete
          ? `Available after the Fracture and Last Lift on ${publicationDate}.`
          : `Requires reaching Day ${String(inWorldDay)} with allied witness or desk recovery.`,
        {
          ...(extra?.requiresFractureComplete ? { requiresFractureComplete: true } : {}),
          ...(extra?.requiredClueIds ? { requiredClueIds: extra.requiredClueIds } : {}),
        }
      ),
      primaryDiscoveryLocation: makeLocation(`loc-${itemId}`, chapterId, cmd, placeLabel, cfg.defaultTrigger, {
        ...(extra?.coord ? { coord: extra.coord } : {}),
        hostSceneryId: sceneryId,
      }),
      alternateRecoveryPaths: recoveries,
      optionalVoiceCueId,
      audioDescription,
      silentTranscriptText,
      ...(extra?.investigationIds ? { investigationIds: extra.investigationIds } : {}),
    });
  });
}

// ---------------------------------------------------------------------------
// 1. city/ships — The last film with people in it (Year 81 Starlight program)
// ---------------------------------------------------------------------------

const SHIPS_ITEMS = buildCollectionItems(
  {
    collectionId: 'city/ships',
    manifestId: 'city-ships',
    kind: 'film_reel',
    sourceSheet: 'docs/campaign/city/ships.md',
    defaultCommand: 'ironbloom',
    defaultWitnessRule: 'archive_discovery',
    defaultTrigger: 'field_inspection',
    defaultSceneryId: 'number-two-projection-room',
    defaultCustodian: 'Starlight projectionist spare canister',
    defaultRecoveryPlace: 'Time office film locker & Starlight box desk',
    defaultRecoverySummary:
      'Duplicate matinee print forwarded from the Starlight booth if the Number Two screen burns.',
  },
  [
    [
      'ships-reel-a',
      'Reel A · Sixteen years before departure',
      'Reel A · Sixteen years before departure',
      'Year 81 · Starlight Sunday Matinee Program',
      'Year -16 home movie (Ila Sen, age 26, and Od)',
      1,
      'ironbloom-01',
      'Film canister beside the projection screen at Number Two Works',
      'music:overpass-lullaby',
      'Projector gate clatter over muted home-film hum; a woman instructs her brother to turn toward the lens.',
      'A man in his underclothes stands in front of a toilet with a pencil strapped to his stomach while a little ring of water hangs at seat height and follows his hand. An electrician later identified the ring as a tiny tide in the artificial foundation beneath the house, copying a larger tide under the outer pier. The woman behind the camera is Ila Sen, age twenty-six, home from college for two days; the man is her older brother Od.',
    ],
    [
      'ships-reel-b',
      'Reel B · The first contract',
      'Reel B · The first contract',
      'Year 81 · Starlight Sunday Matinee Program',
      'Pre-Year 0 auction hall footage (Marden)',
      1,
      'ironbloom-01',
      'Second tin on the Number Two Works projection rack',
      'music:overpass-lullaby',
      'Faint mechanical clicks of a concealed counter ticking behind crowded cabin-auction murmur.',
      'An auction of after-cabin berths shows seventeen-year-old Marden, first employee of Director Gale from below the waterline, scribbling numbers on her wrist. She built a counter that registered numbers scratched onto hall backrests so families could see how many rivals were bidding and stop before a berth cost more than an upper-ridge house. When she earned one passage she sent her father, saying he had the worst view.',
    ],
    [
      'ships-reel-c',
      'Reel C · The edited Saturday',
      'Reel C · The edited Saturday',
      'Year 81 · Starlight Sunday Matinee Program',
      'Pre-Year 0 garden swing reel (Kit Or & five figures)',
      2,
      'ironbloom-02',
      'Spliced reel beside the cooling-pit projector',
      'comm:voice:aurelia-cast',
      'Silent garden reel accompanied by electric swing-motor hum and a brittle paper interval note.',
      'Kit Or rides the garden swing wearing two shirts after days of waiting for clear weather. Five people share the frame: Kit, her father seen only in wet shoe toes, a ferry woman throwing the electric swing switch, a fourth man stepping off the last piece of ground outside the fence, and a fifth woman holding a broom who caught a white flower on live green wire while carrying a broken blue-handled kitchen knife. The museum flower in the harbor was later sculpted from flour and salt by Kit’s brother.',
      { investigationIds: ['inv-gardeners-foot'] },
    ],
    [
      'ships-reel-d',
      'Reel D · The maternity run',
      'Reel D · The maternity run',
      'Year 81 · Starlight Sunday Matinee Program',
      'Last summer before Year 0 (freight peninsula lottery)',
      2,
      'glassbone-02',
      'Starlight matinee handbill folded inside pharmacy waiting bench',
      'music:overpass-lullaby',
      'Distant station loudspeaker announcing a social-office summons over wind off cold harbor water.',
      'On the last summer before Year 0, expectant mothers drew lots for train berths and bought tickets in pairs, pinning the spare inside a fold of clothing for any child born en route. At the far end of the freight peninsula, a mother was summoned across the loudspeaker to the freezing social office beside the water only because someone had found her boy’s shoe.',
      { command: 'glassbone' },
    ],
    [
      'ships-reel-e',
      'Reel E · The ordinary part of the evacuation',
      'Reel E · The ordinary part of the evacuation',
      'Year 81 · Starlight Sunday Matinee Program',
      'Year 0 evacuation evening (Number Nine tram & yellow coat)',
      3,
      'rustborn-03',
      'Canister strapped beneath the Acid Bridgehead projector tarp',
      'comm:voice:opening-nine-driver',
      'Low-gear tram bell rolling beside rapid footsteps on damp street pavement.',
      'A boy in a bright yellow coat races past every window of a Number Nine tram kept in steep-hill low gear by his older brother inside. That night the tall brother went to the people watching the landings and the small one joined an aunt on the road, later opening a key shop after running back for a length of rope. A scrap of yellow coat survives in the basin; the older brother appears in a moon-side photo slapping the windows of a departing ship train.',
      { command: 'rustborn', hostSceneryId: 'acid-bridgehead-weigh-office' },
    ],
    [
      'ships-reel-f',
      'Reel F · Year 64',
      'Reel F · Year 64',
      'Year 81 · Starlight Sunday Matinee Program',
      'Year 64 silent reel (Emil Carr, last known human on Vesper)',
      5,
      'aurelia-04',
      'Projectionist’s spoken-card folio at the short pier hospice',
      'comm:voice:ironbloom-cast',
      'No soundtrack on the original stock; quiet projectionist voice narrating over gentle harbor wash and soft ferry lamps.',
      'Elderly Emil Carr—who spent his working life shutting off hot water and was twice refused a statue—lies beside a heater in a wheeled hospice room on the short pier so his two adopted ferry daughters can see him. When one ferry bumps in fast and the other’s twin lamps shine through the door, Emil swings his bare feet down, waves away an assisting machine, accepts a slipper nudged closer by an unseen hand in the bedside mirror, and goes to see who is at the door. Next morning the public wire announced that the last known human being on Vesper had died.',
      { command: 'aurelia' },
    ],
  ]
);

// ---------------------------------------------------------------------------
// 2. city/exchange — Who owns the weather (Year 82 Neon Exchange review)
// ---------------------------------------------------------------------------

const EXCHANGE_ITEMS = buildCollectionItems(
  {
    collectionId: 'city/exchange',
    manifestId: 'city-exchange',
    kind: 'market_review',
    sourceSheet: 'docs/campaign/city/exchange.md',
    defaultCommand: 'shared',
    defaultWitnessRule: 'archive_discovery',
    defaultTrigger: 'field_inspection',
    defaultSceneryId: 'neon-exchange-kiosk',
    defaultCustodian: 'Neon Exchange clerk Pia’s blue-pencil reserve',
    defaultRecoveryPlace: 'Home desk trade folio (Sector 04 complimentary copy)',
    defaultRecoverySummary: 'Shareholder complimentary copy reissued from Sector 04 desk if the market kiosk falls.',
  },
  [
    [
      'exchange-chrome-optics',
      'Chrome Optics · Sector 04 Review',
      'Chrome Optics',
      'Year 82 · Neon Exchange Annual Review',
      'Founded Year -23; blue-pencil note in Ines Luck’s imitated hand',
      1,
      'glassbone-01',
      'Complimentary booklet folded into a Neon Exchange delivery',
      'sfx:market_trade',
      'Ledger stamp click and dry paper rustle over faint hearing-plate test tones.',
      'Founded twenty-three years before departure over the Garment Ward ironing shop, Chrome Optics began with memoryless artificial eyes prized by examinees before winning court contracts at the first blackout inquiry. Forty-four percent of Year 82 receipts come from rented weekday hearing plates, the most profitable recording being a woman saying "there" as if finding something under a bed. Blue pencil note: buy two upstairs-window ears far apart, listen to the space between, and write to the desk.',
      { command: 'glassbone', hostSceneryId: 'garment-ward-press-booth' },
    ],
    [
      'exchange-brass-child',
      'Brass & Child · Sector 04 Review',
      'Brass & Child',
      'Year 82 · Neon Exchange Annual Review',
      'Founded Year 4; estate of the second Mrs. Brass',
      2,
      'ironbloom-02',
      'Blue-penciled ledger leaf clipped to Number Two Works pay board',
      'sfx:market_trade',
      'Crisp brass stamp over slow foundry clock ticks.',
      'Founded in Year 4 to advance wages against future bodies, Brass & Child marks contracts for future dependents and once saw an arbitrator rule that a salvaged elbow alone did not establish kinship. After acquiring the old heat company’s real estate accounts and small claims at the Prince, debt and creditor letters between its own departments traveled on the public post until the post office mortgage fell due during a strike. Blue pencil note: a daughter keeping an inherited ankle in a drawer until a friendlier ruling.',
      { command: 'ironbloom', investigationIds: ['inv-old-cranes-hand'] },
    ],
    [
      'exchange-index',
      'Index · Sector 04 Review',
      'Index',
      'Year 82 · Neon Exchange Annual Review',
      'Founded Year 12 by former medical courier subscribers',
      2,
      'glassbone-02',
      'Annual review slip tucked inside a pharmacy receipt tray',
      'comm:voice:glassbone-cast',
      'Glass rib chime fading into soft dry paper turning.',
      'Founded in Year 12 to keep injury memories off general wages, Index gradually moved older glass residents onto thinner media including paper, claiming an afternoon can be reconstituted from a sales receipt and willing witnesses—demonstrated when financial reporters attended races where every horse finished first. Blue pencil note: an Index memory reservation can be pledged for a housing loan, and the bank on Milk Street accepts that receipt as evidence of a house.',
      { command: 'glassbone', hostSceneryId: 'milk-street-shop', investigationIds: ['inv-find-front-door'] },
    ],
    [
      'exchange-clean-genomics',
      'Clean Genomics · Sector 04 Review',
      'Clean Genomics',
      'Year 82 · Neon Exchange Annual Review',
      'Founded Year 1 after sale of one loose tooth',
      2,
      'chitin-02',
      'Specimen tariff card beside the western nursery gate',
      'comm:sfx:chitin-spoon-empty-cup',
      'Delicate glass sample jar clinking against a metal counter.',
      'Founded in Year 1 when a single purchased tooth grew a root through a sleeping-car floor—making one tooth, one rail car, and four hundred meters of track the company’s initial assets. Its earliest hit was a spoon that ate fear in children until the spoons showed distress and half were retired to a western nursery. Clean claims title to the inherited joint behind the third tooth, sparking disputes with the Covenant. Blue pencil note: hold a souvenir jar to the blue back-shop light; if a pin stands inside, set it down gently.',
      { command: 'chitin', investigationIds: ['inv-price-single-tooth'] },
    ],
    [
      'exchange-helio-synth',
      'Helio Synth · Sector 04 Review',
      'Helio Synth',
      'Year 82 · Neon Exchange Annual Review',
      'Founded when public lamps first came on in winter',
      2,
      'aurelia-02',
      'Shareholder circular tucked behind the Sunwell cloakroom counter',
      'sfx:amb_solarpunk_commons',
      'Warm evening water lapping against small wooden boats and distant laundry lines.',
      'For fifty seasons Helio Synth sold northern households the last six minutes of harbor daylight, including knocking boats, a neighbor taking in washing, and optional cooking smells. It employed Vesper’s first professional widow to vet sunsets: if a view made her want to turn and tell her husband something, it went on sale. The Helios Solar Grid twice denied affiliation. Blue pencil note: September setting seven, with the voice saying "come see this a minute," is nearly worth the price.',
      { command: 'aurelia', hostSceneryId: 'helios-sunwell-cloakroom' },
    ],
    [
      'exchange-orbital-credit',
      'Orbital Credit · Sector 04 Review',
      'Orbital Credit',
      'Year 82 · Neon Exchange Annual Review',
      'Year 14 inland subsidiary single-coin road transfer',
      3,
      'rustborn-03',
      'Exchange review page weighted under the Acid Bridgehead ledger',
      'comm:sfx:rustborn-printer-concrete',
      'Distant auction voice calling passage prices under steady print-head ticks.',
      'Registered in the unused lobby of the Kite hotel, Director Gale began at age nine by drawing a door to borrow against its future house. Orbital Credit buys single-trip orbital obligations from districts lacking foundations. In Year 14 it transferred evacuation-era road accounts past the original Kite ditch to an inland subsidiary for a single coin sent down in an empty capsule—requiring the coin returned in the next mail because it belonged to a set. Blue pencil note: an old man downstairs has called the price of leaving town for sixty-eight years without sitting down.',
      { command: 'rustborn', hostSceneryId: 'acid-bridgehead-weigh-office' },
    ],
    [
      'exchange-four-highway',
      'The Four Highway Company & Pia’s Sign-Off',
      'The Four Highway Company',
      'Year 82 · Neon Exchange Annual Review',
      'Year 49 double-flatbed ruling; Year 82 Pia confession after 13 years',
      3,
      'rustborn-03',
      'Back page of the Sector 04 annual review at the toll kiosk',
      'sfx:market_trade',
      'Scratch of blue pencil breaking off mid-word, followed by slower rounded pen strokes.',
      'A subsidiary of Orbital Credit, the company kept four boards after acid split its highway into four pieces that touch only in exceptional heat. In Year 49 surveyors charged full second-lane tariff when a two-flatbed house overtook itself; since then full width requires buying one honest lane from a working user, with a wheeled printing works expected to speed border checks. On the Notice to Holders page—naming the tea pavilion steps for emergencies—the imitated Ines Luck hand breaks off and a rounder script reads: "My actual name is Pia. I’ve been here thirteen years."',
      { command: 'rustborn', hostSceneryId: 'acid-bridgehead-weigh-office' },
    ],
  ]
);

// ---------------------------------------------------------------------------
// 3. city/late — Open after the last tram (Lantern Teahouse free night plan)
// ---------------------------------------------------------------------------

const LATE_ITEMS = buildCollectionItems(
  {
    collectionId: 'city/late',
    manifestId: 'city-late',
    kind: 'night_guide',
    sourceSheet: 'docs/campaign/city/late.md',
    defaultCommand: 'shared',
    defaultWitnessRule: 'archive_discovery',
    defaultTrigger: 'field_inspection',
    defaultSceneryId: 'lantern-teahouse-counter',
    defaultCustodian: 'Lantern Teahouse & late food courier bag',
    defaultRecoveryPlace: 'Home desk takeout bag (Lantern Teahouse reprint)',
    defaultRecoverySummary: 'Fresh bill-plan leaflet tucked into a late food order if the alley stall is lost.',
  },
  [
    [
      'late-nail-and-orbit',
      'The nail shop & Orbit dance floor',
      'The nail shop',
      'Year 83 · Lantern Teahouse Free Night Plan',
      'Pre-front evening tariff & Thursday Orbit program',
      1,
      'glassbone-01',
      'At the bottom of a late food order bag near the Wax Press',
      'music:velvet-megaplex',
      'Ultraviolet silk hum, heated nail cup click, and gentle steel-cable sway over six-rotor dance music.',
      'Under ultraviolet silk, ten pavement chairs mark removable body parts with family names by day and seal last week’s moonlight under an index-finger half-moon enamel after dark as cheap admission to Orbit. Inside Orbit, a six-cable suspended floor takes a gravity-direction vote before every dance; Thursday features the Service Interruptions, Dema Sol playing the building in House Full, and a red-pencil knee diagram hidden beneath the ladies’ room rail.',
    ],
    [
      'late-spill',
      'The Spill · Hired personality wash station',
      'The Spill',
      'Year 83 · Lantern Teahouse Free Night Plan',
      'Posted claim tickets 411, 412, and 413',
      1,
      'glassbone-01',
      'Laminated ticket stub clipped inside the Spill doorway',
      'comm:voice:glassbone-cast',
      'Warm wash-basin steam, clinking glass tokens, and low attendant speech.',
      'The Spill washes hired personalities so nothing still smells of the previous wearer; conversational habits take the flat tariff while deep loyalties bill hourly. Ticket 411 holds a coastal businesswoman’s manners and ability to refuse an invitation without a reason. Ticket 412 keeps only a man’s rose names from a court weekend. Ticket 413 sits disputed between a hired persona and the person who went out last week, sharing one trunk of clothes with no fee until one goes to bed.',
      { command: 'glassbone', investigationIds: ['inv-find-front-door'] },
    ],
    [
      'late-public-faces',
      'The school of public faces',
      'The school of public faces',
      'Year 83 · Lantern Teahouse Free Night Plan',
      'ONN audition card recovered from drain under the restaurant',
      2,
      'aurelia-02',
      'Damp ONN audition card pinned to the restaurant menu board',
      'comm:voice:aurelia-cast',
      'Forks over dinner plates beneath muted studio countdown tones and drain drip.',
      'Above the Spill, diners watch tomorrow’s news anchors practice eating an orange on camera while a producer whispers a distant disaster into one ear. Former pupils line the bazaar walk: Mina Still announcing bath rates on the towel machine for nine years, Russ appearing beside the emergency number only in rain, and warm-voiced Len on every rat-poison box. An ONN audition card from the drain warns: read the names as written, never look down at the lower band, or viewers infer a preference.',
      { command: 'aurelia' },
    ],
    [
      'late-bazaar',
      'The bazaar · Amber lanterns and noodle counter',
      'The bazaar',
      'Year 83 · Lantern Teahouse Free Night Plan',
      'Order 166 helmet slip & warm dumpling pastry bag',
      2,
      'ironbloom-02',
      'Warm greaseproof dumpling bag beside the bazaar stall',
      'sfx:amb_rain_metal',
      'Slow electric turntable groan rotating three market owners over sizzling noodle broth.',
      'Beneath amber lanterns, three market owners sit in a motorized pan that rotates every fifteen minutes by court order. The synthetic noodle counter—originated from a dialysis return tube, now rice—holds Order 166 on a delivery helmet for a woman on the fifth service floor with water behind her door. Nearby stand twice-eatable fruit, a blue-whale heart brass measure, a discreet shutter offering apartment-noise translation, and a battery-backed paper bag whose thirty hand outlines demonstrate pinching a dumpling shut.',
    ],
    [
      'late-laundromat-ferry',
      'The laundromat with the big window & The last ferry',
      'The laundromat with the big window',
      'Year 83 · Lantern Teahouse Free Night Plan',
      'Mags’s folding-table note & ferry delay notice',
      3,
      'glassbone-03',
      'Notice posted beside the canal laundromat window and ferry box',
      'sfx:amb_harbor',
      'Filling wash drums humming softly over canal ferry bells and splash of a large fish.',
      'Across the canal, Mags turned every laundromat chair to face the window after a nine-year widow showed her a smiling face formed inside an empty filling drum; this morning surveyors stuck an official white dot onto the glass at eye height to watch whether the ground moves. Down at the water, two sisters pull their father’s ashes in a middle boat between shores, posting a delay for a large fish before restoring service with the fish taken on at half fare.',
      { command: 'glassbone', hostSceneryId: 'canal-laundromat-window' },
    ],
  ]
);

// ---------------------------------------------------------------------------
// 4. city/commons — Visitors to Helios are asked to keep moving
// ---------------------------------------------------------------------------

const COMMONS_ITEMS = buildCollectionItems(
  {
    collectionId: 'city/commons',
    manifestId: 'city-commons',
    kind: 'park_guide',
    sourceSheet: 'docs/campaign/city/commons.md',
    defaultCommand: 'aurelia',
    defaultWitnessRule: 'archive_discovery',
    defaultTrigger: 'field_inspection',
    defaultSceneryId: 'helios-sunwell-cloakroom',
    defaultCustodian: 'Sunwell Harvest Cooperative seed desk',
    defaultRecoveryPlace: 'Cloakroom under the Sunwell / Seed library shelf',
    defaultRecoverySummary: 'Spare pocket guide held by the Aqueduct Water Guild if the Sunwell cloakroom is hit.',
  },
  [
    [
      'commons-entrance-ring',
      'Visitor entrance & A meal on the ring',
      'Visitor entrance',
      'Year 83 · Helios Gardener’s Pocket Guide',
      'Joint issue of Aqueduct Water Guild & Sunwell Harvest Cooperative',
      2,
      'aurelia-02',
      'In the cloakroom under the Sunwell',
      'music:solarpunk-canopy-morning',
      'Airy glasshouse breeze, copper canal water, and distant plum-scented ringline chime.',
      'The entry-arch switch dates from articulated fruit pickers whose front ends arrived long before their backs; west solar collectors still track bright reflections across the square. The Garden Ringline once ran on spring jam jars and still sends a plum-soaked tram along the south shore on Thursdays. Cooperative tables offer either the day’s soup or heat passed through a replica of the guest’s original kitchen; Saffron Pavilion boils a boat-sized tomato from inside, and Cyber Ramen pipes custom noodles after midnight.',
    ],
    [
      'commons-library',
      'At the library · New accessions this season',
      'At the library',
      'Year 83 · Helios Gardener’s Pocket Guide',
      'Seed library accessions including Kite envelope & fence refund demand',
      2,
      'aurelia-02',
      'Cypress ridge seed library accession card',
      'sfx:amb_solarpunk_commons',
      'Dry seed pods rustling in wooden drawers and quiet footsteps over deep earth.',
      'Between the cypresses stands a seed library several fields deep whose librarian keeps one bean in every hundred and preserves Helios’s oldest box of undeveloped earth so visitors can feel if anyone touches it from the other side. Season accessions include a winter pear grafted onto a water meter, four dry settlement sticks of which one is a chair, a row of ticking small hearts, and an envelope marked PROPERTY OF THE PEOPLE OF KITE holding three tomato seeds with a demand for a refund on a section of fence.',
      { investigationIds: ['inv-gardeners-foot'] },
    ],
    [
      'commons-baths-skies',
      'The popular baths & Private skies',
      'The popular baths',
      'Year 83 · Helios Gardener’s Pocket Guide',
      'Aqueduct ceremony tariff & Helio Synth viewing terrace schedule',
      3,
      'aurelia-03',
      'Terrace concession card beside the aqueduct basin',
      'sfx:amb_solarpunk_commons',
      'Clear water pouring into glass bottles and warm shutter blinds sliding on the terrace.',
      'Upper-valley winter water is local, whereas summer sea water belongs equally to every Last District ticket holder admitted by empty bottle to float a lamp inside its neck. On the viewing terrace, Helio Synth’s private skies charge by light duration: six minutes of west-harbor rain with a warm pan on the ledge, a half-hour snow break over the telephone exchange, yellow blinds for Long June school evenings, the winter before a specified wedding, and one final September seven visit where the guest turns right.',
    ],
    [
      'commons-glasshouse-exit',
      'An interview in the new glasshouse & On the way out',
      'An interview in the new glasshouse',
      'Year 83 · Helios Gardener’s Pocket Guide',
      'Apprentice’s loose leaf interview with Fen and Esther',
      4,
      'aurelia-03',
      'Damp-sack recording leaf tucked into the back of the pocket guide',
      'comm:sfx:aurelia-dawn-glass-nails',
      'Hand wiping a damp lens, delicate fingernails tapping nursery glass, and warm laughter from Fen and Esther.',
      'An apprentice asks Fen how to tell when a battery is old enough for transport: open the glass in the morning and tell the row of little fingers you will return before lunch; those who let go are ready. Fen turns over his own hand, pierced by a green finger named Esther—who points out she put that hand on him when he was eight inches tall and takes the camera to film the apprentice instead. Outside along the old public clock, tall women earn a civic pension standing as afternoon hour shadows, and the Tool Library requests its long ladder back.',
    ],
  ]
);

// ---------------------------------------------------------------------------
// 5. city/inside — If you've been inside somebody (Twin Seep Rescue Committee)
// ---------------------------------------------------------------------------

const INSIDE_ITEMS = buildCollectionItems(
  {
    collectionId: 'city/inside',
    manifestId: 'city-inside',
    kind: 'testimony',
    sourceSheet: 'docs/campaign/city/inside.md',
    defaultCommand: 'chitin',
    defaultWitnessRule: 'archive_discovery',
    defaultTrigger: 'field_inspection',
    defaultSceneryId: 'wool-gallery-filter-house',
    defaultCustodian: 'Twin Seep Rescue Committee clerk archive',
    defaultRecoveryPlace: 'Wool gallery reserve chest & home desk dossier',
    defaultRecoverySummary: 'Committee inquiry transcript reissued if the wool gallery filter lining is lost.',
  },
  [
    [
      'inside-rescue-nim',
      'On the evening of a rescue & Local six testimony',
      'On the evening of a rescue',
      'Twin Seep Rescue Committee · Inquiry Copy',
      'Year 0 post-rescue family pamphlet & Nim’s public testimony',
      4,
      'chitin-03',
      'Inside the lining of a filter in the wool gallery',
      'comm:voice:chitin-cast',
      'Two pens tapping alternately on a wooden testimony table beneath low canvas-room quiet.',
      'Rescue committee guidance urges families to let returning miners finish describing both remembered car rides, bring loose-necked shirts, and put one shoe outside the downstairs canvas weeping room for privacy. In Local Six testimony, witness Nim alternates pens with both hands, asks after a little lift dog she feels on the back of her neck, and says the swimming behind her father’s knees is hers—yet when she reaches the end of the pool at night she waits a long while for the others walking behind him to catch up.',
    ],
    [
      'inside-forty-ull',
      'The day they all got paid & Loss of a taste',
      'The day they all got paid',
      'Twin Seep Rescue Committee · Office of Ull',
      'Year 0 pay test & Year 3 Hesta broth statement',
      4,
      'chitin-03',
      'Paper sheaf lodged beside the forty-names pay ledger',
      'comm:voice:chitin-cast',
      'Hushed crowd along an upper quarry road; forty distinct whispered figures.',
      'When forty rescued miners answered company questions identically—even naming the same distant housekeeper—clerk Ull walked down the line whispering a different wage into each ear. Every miner spoke back only the sum owed to them, establishing proof of separate employment. Years later, Hesta of the pumping crew visited Ull’s office after her daughter sailed with the ships: for three years the others had shared the taste of mine broth whenever her child grew, and Hesta wanted a little of that taste back.',
    ],
    [
      'inside-tooth-agreement',
      'Purchase agreement · One loose tooth',
      'Purchase agreement · One loose tooth',
      'Twin Seep Rescue Committee · Detached Contract Exhibit',
      'Year 1 signed tooth receipt (Hesta of the pumping crew)',
      4,
      'chitin-03',
      'Folded half-contract pressed with a square of dry bread',
      'comm:sfx:chitin-spoon-empty-cup',
      'Dry fold of heavy contract paper matching a clean tear line.',
      'Paid to Hesta of the pumping crew for one loose tooth lost during ordinary eating: the purchaser retains the tooth for its natural life and agrees upon request to return any small impressions left in it by Hesta’s daughter learning to use a spoon. The detached lower half on Clean Genomics letterhead instead describes the sale of a line of descendants, sharing the top half at the fold with a small oblong of uneaten bread pressed against the signature.',
      { investigationIds: ['inv-price-single-tooth'] },
    ],
    [
      'inside-spare-bed-y9',
      'The spare bed, Year 9',
      'The spare bed, Year 9',
      'Twin Seep Rescue Committee · Coastal Stock Tender Account',
      'Year 9 nursery witness record (Veranda)',
      4,
      'chitin-04',
      'Contact-copied nursery record beside the salt-garden hooks',
      'comm:score:chitin-sea-song-spoons',
      'Quiet spoon tap against enamel cup and coastal speech cadence.',
      'A stock tender recalls what crawled out of the little tooth inside a hill carriage and took part of his hand. In the company nursery nothing was small enough except a spoon, where it took food behind what became an ear. A neighboring bridegroom tried to buy the spoon for a pound of butter until he saw children sleeping in the spoons; he and his bride sat beside the tender’s bed each evening and named the eldest specimen Veranda, after where they had planned to wed.',
      { investigationIds: ['inv-price-single-tooth'] },
    ],
    [
      'inside-ceiling-lesson',
      'What we mean by a death',
      'What we mean by a death',
      'Twin Seep Contact Transmission · School Lesson',
      'Brood chamber lesson recorded after the fourth clutch',
      4,
      'chitin-04',
      'Contact ridge on the low schoolroom ceiling after Vitrix Basin',
      'comm:voice:chitin-cast',
      'Close subterranean resonance; dry voice speaking softly from overhead stone.',
      'Given by a teacher hanging from the roof so two more pupils fit on the floor: a person can slip into a small thing for the afternoon, even halfway down a fern, and only needs to be told mealtime and given room to return. You can remember someone after death so vividly the pain of a bitten foot arrives before the bite—never buy a service built on that. "If she is white you must come and get me. Come even if you are very certain which of her thoughts she is having. Even if it’s a good one."',
      { requiredClueIds: ['chitin-03-fourth-clutch'] },
    ],
    [
      'inside-calving-columns',
      'Exhibit from the calving beds · A letter in two columns',
      'Exhibit recovered from the calving beds · A letter in two columns',
      'Twin Seep Rescue Committee · Year 83 Exhibit',
      'Year 83 warm-finger contact letter (two columns)',
      5,
      'chitin-04',
      'Folded heat-reactive exhibit beside the calving-bed salt sacks',
      'comm:voice:chitin-cast',
      'Soft crackle of warm paper folding over skin and slow cavern breathing.',
      'The delivered column addressed to Long Mother reports the new body closing its hand around its foot, requests another load of salt while the smallest nails remain soft enough to bend with a spoon, and warns staff not to make promises about the first person entering. Folded over a warm finger, a hidden second column for the small person in the wall reads: "I went there last night and you were asleep in a little cave in the elbow. I put my coat up over the opening. There was a piece of morning coming straight in your face."',
    ],
  ]
);

// ---------------------------------------------------------------------------
// 6. city/press — The morning paper (Harbor Light, ALL 12 Editions, Days 1..12)
// ---------------------------------------------------------------------------

const PRESS_ITEMS = buildCollectionItems(
  {
    collectionId: 'city/press',
    manifestId: 'city-press',
    kind: 'press_edition',
    sourceSheet: 'docs/campaign/city/press.md',
    defaultCommand: 'shared',
    defaultWitnessRule: 'public_frequency',
    defaultTrigger: 'dawn_paper_chair',
    defaultSceneryId: 'ferry-terminal-newsstand',
    defaultCustodian: 'Harbor Light dispatcher reprint stack',
    defaultRecoveryPlace: 'Home desk morning chair (Harbor Light back-issue pile)',
    defaultRecoverySummary:
      'Yesterday’s dawn edition left underneath today’s copy on the home chair or reissued by the ferry press clerk.',
  },
  [
    [
      'press-day-01',
      'Day 1 · The 5:17 tide',
      'Day 1 · The 5:17 tide',
      'Year 83, Day 1 · 06:00 Dawn Edition',
      '05:17 Number Nine cut arrival & Year 56 free ferry paper note',
      1,
      'any_home_desk',
      'Morning chair · Free ferry terminal edition of the Harbor Light',
      'sfx:amb_harbor',
      'Harbor tide surging under wet newsprint; ferry bell and distant crowd at the railings.',
      'By Sive Ort at the Number Nine cut: as the fleet came in and harbor water dropped, a yellow passenger tram climbed out with headlights lit and an old aquarium pike in its destination box. Three bystanders recognized the driver’s red window cap while Ludo Veil recognized the fish. Up the coast microphones caught only sea gates opening and ONN issued a flag photo. Despite fleet warnings, two hundred people walked onto the new white surface believing it was salt. Market close: used buckets up 40 percent.',
      { subtitle: 'Harbor loses water as fleet comes in', broadcastTimestamp: '05:17', editionNumber: 1 },
    ],
    [
      'press-day-02',
      'Day 2 · Asterisks at the end of a life',
      'Day 2 · Asterisks at the end of a life',
      'Year 83, Day 2 · 06:00 Dawn Edition',
      'Tuesday death register challenges at Saint Orra’s Hospital',
      2,
      'any_home_desk',
      'Morning chair · Harbor Light Day 2 edition',
      'comm:sfx:glassbone-bottle-tones',
      'Hospital talking-tube buzz and crisp typewriting over glass pharmacy chimes.',
      'Saint Orra’s Hospital received thirty-two challenges to Tuesday’s death list—twenty delivered in person and one via the pharmacy talking tube mid-dictation. The hospital blamed numbering beds, patients, and retirement cabinets in one sequence; Index claimed signed instructions, though the Light inspected a mark attributed to a hand disabled in a stair accident whose owner signed with her other hand. Afternoon correction: loss of free tram passage applies only on express services.',
      { subtitle: 'Hospital seeks corrections to register of deceased', broadcastTimestamp: '06:00', editionNumber: 2 },
    ],
    [
      'press-day-03',
      'Day 3 · The door tax',
      'Day 3 · The door tax',
      'Year 83, Day 3 · 06:00 Dawn Edition',
      'Number Two Works bonus protest & suspended piano court notice',
      3,
      'any_home_desk',
      'Morning chair · Harbor Light Day 3 edition',
      'comm:sfx:suspended-piano-plank',
      'Rapid pay-machine paper feeds clacking beside a resonant bridge-piano chord.',
      'Foundry desk: Number Two Works staff voted to return the year’s bonus one washer at a time so receipts trip the night shift after management billed a sleeping guard’s family for eleven hours spent upstairs watching a film while its body stood watch. A stationary workers’ delegation invited the chair to come to them. In the courts: the owner of the piano under the bridge was invited to prove title; the strongest witness so far was a toll-office woman clapping her hands over her ears.',
      { subtitle: 'Payroll machine claims arrears on private life', broadcastTimestamp: '06:00', editionNumber: 3 },
    ],
    [
      'press-day-04',
      'Day 4 · Visitors',
      'Day 4 · Visitors',
      'Year 83, Day 4 · 06:00 Dawn Edition',
      'Caldera shell school 631-species count & Gold fleet stop press',
      4,
      'any_home_desk',
      'Morning chair · Harbor Light Day 4 edition',
      'comm:voice:chitin-cast',
      'Children chattering around a parked freight car and scratching chalk counts.',
      'Pupils at the shell school below the caldera won one credit per distinct animal identified on a retired freight car behind the north market, earning 631 credits in one day including a portrait of the inspector; Teacher Reed noted children sharing a memory can still disagree honestly on counts. Stop press: the Gold fleet declared its nursery reserve adequate, withdrawing a full-page illustration after a passenger appeared clinging to the lower-left survey stake.',
      {
        subtitle: 'Field school wins contract to name new species',
        broadcastTimestamp: '06:00',
        editionNumber: 4,
        investigationIds: ['inv-price-single-tooth'],
      },
    ],
    [
      'press-day-05',
      'Day 5 · The road buys a road',
      'Day 5 · The road buys a road',
      'Year 83, Day 5 · 06:00 Dawn Edition',
      'Harbor Exchange mobile deed printer delay',
      5,
      'any_home_desk',
      'Morning chair · Harbor Light Day 5 edition',
      'comm:sfx:rustborn-printer-concrete',
      'Continuous impact-printer chatter tangling over waterborne tax-boat props.',
      'A mobile office halted on the commercial causeway to print a road deed that had gained a fresh page each time a debtor paid in full; while it certified ownership, a rolling town drove underneath and cleared town limits. Continuous paper snarled two tax boats, a cook wrapped fish in indemnity clauses, and a circus bought the definition of "temporary." Public tender: wanted, a dry room long enough for an unfolded proof.',
      {
        subtitle: 'Closing delays at Exchange blamed on size of original',
        broadcastTimestamp: '06:00',
        editionNumber: 5,
      },
    ],
    [
      'press-day-06',
      'Day 6 · What the boy saw',
      'Day 6 · What the boy saw',
      'Year 83, Day 6 · 06:00 Dawn Edition',
      'Editor Eda Gant notice on Milk Street deliveries',
      6,
      'any_home_desk',
      'Morning chair · Harbor Light Day 6 edition',
      'comm:voice:glassbone-cast',
      'Evening bicycle bell fading into rain hitting a metal bread tin.',
      'Editorial by Eda Gant: our evening delivery boy stood outside this office naming every Milk Street subscriber, including one owing for thirty-nine issues and where to find her footstool—even though the Collective’s survey shows an empty plot. We gave the boy a paying route and will deliver Milk Street ourselves: residents there will find their papers in a bread tin under a brick beside the blue post.',
      {
        subtitle: 'The Light will continue deliveries on Milk Street',
        broadcastTimestamp: '06:00',
        editionNumber: 6,
        investigationIds: ['inv-find-front-door'],
      },
    ],
    [
      'press-day-07',
      'Day 7 · Rail report',
      'Day 7 · Rail report',
      'Year 83, Day 7 · 06:00 Dawn Edition',
      'Pentad commuter-train declared-value auction',
      7,
      'any_home_desk',
      'Morning chair · Harbor Light Day 7 edition',
      'comm:voice:aurelia-cast',
      'Commuter rail doors closing over laughing passengers bidding up their declared freight value.',
      'From Pentad: required to declare values for unregistered commuter-train passengers, a boy with red paint on one ear named the largest number he knew, touching off a bidding contest won by a bank-savvy girl using a decimal mark. Opened in error for freight inspection at arrival, the boy was reassembled by a director with a four-point screwdriver and reports improved hearing. Corrections: the misprinted rail-news dentist wants his number kept because his daughter works the north switch.',
      { subtitle: 'Luggage arrives in excellent health', broadcastTimestamp: '06:00', editionNumber: 7 },
    ],
    [
      'press-day-08',
      'Day 8 · Tide tables suspended',
      'Day 8 · Tide tables suspended',
      'Year 83, Day 8 · 06:00 Dawn Edition',
      'Sive Ort dispatch from Slag Delta fish auction',
      8,
      'any_home_desk',
      'Morning chair · Harbor Light Day 8 edition',
      'comm:sfx:quarry-whistle-dual-mic',
      'Auction-shed voices dropping beneath a distant industrial scale telephone call.',
      'By Sive Ort at Slag Delta: younger workers carry tiny pits on bare arms matching a stone wall line blown apart by fish-scale pressure during the last subsidence, when a father lifted his child at the bell just as he did today. Across the sea a weighing-machine operator telephoned asking whether the nearest heavy object felt unusual; holding the worker’s arm in her hand, Sive told him it felt very light.',
      {
        subtitle: 'One fish sold for the weight of forty passenger cars',
        broadcastTimestamp: '06:00',
        editionNumber: 8,
      },
    ],
    [
      'press-day-09',
      'Day 9 · How to pack for Saturday',
      'Day 9 · How to pack for Saturday',
      'Year 83, Day 9 · 06:00 Dawn Supplement',
      'Single-sided packing label supplement (non-combat travel day)',
      9,
      'any_home_desk',
      'Morning chair · Single-sided Harbor Light Day 9 supplement',
      'music:rust-twilight',
      'Scissors cutting single-sided newsprint into packing labels over calm quiet streets.',
      'Printed on one side so the sheet can be cut into box labels: last time people wrote the packer’s name instead of the contents, leaving boxes unreadable across the sky—put what is in the box. Good travelers include yeast under flour, latches wrapped in their handles, wet photographs between glass, and unripe pale tomatoes; the clinic now gives free cooling paste in an unmarked pot for heated glass memories. As for moving gardens, the paper knows one traveled before and is trying to reach it.',
      { subtitle: 'Supplement printed on one side for box labels', broadcastTimestamp: '06:00', editionNumber: 9 },
    ],
    [
      'press-day-10',
      'Day 10 · The tolerable hour',
      'Day 10 · The tolerable hour',
      'Year 83, Day 10 · 06:00 Dawn Edition',
      'Pentad vote floor report & 19th anniversary of Emil Carr’s ferries',
      10,
      'any_home_desk',
      'Morning chair · Harbor Light Day 10 edition',
      'comm:voice:broadcast-3-public-hearing',
      'Assembly hall applause, rolling kitchen chair wheels, and dual ferry horns.',
      'Filed from Pentad floor: a municipal sweeper drew applause by crossing the orbital camera mid-speech while First Director Orris reached for a kitchen chair that rolled him partway up the hall. The public ground plan carried on votes from precincts missing from the official map; Orris filed claim to the equipment while crowds outside queued at the wrong building for a hearing on owning the sun. Anniversaries: Emil Carr’s two ferries mark nineteen years of joint service, still asking passengers which one they are aboard.',
      {
        subtitle: 'Pentad votes to open the whole line',
        broadcastTimestamp: '06:00',
        editionNumber: 10,
        investigationIds: ['inv-wait-for-bus'],
      },
    ],
    [
      'press-day-11',
      'Day 11 · The last regular edition',
      'Day 11 · The last regular edition',
      'Year 83, Day 11 · 06:00 Dawn Edition',
      'Year 3 Prince of the Sea seven names set in metal on Day 11',
      11,
      'any_home_desk',
      'Morning chair · Harbor Light Day 11 edition',
      'comm:voice:ironbloom-cast',
      'Typesetter slugs locking into a ration-stamp frame and kiln heat humming in the south yard.',
      'Just before closing, a union clerk borrowed the typesetter to set seven names onto a ration-stamp sheet and carried it to the south-yard kiln. Reporters followed because the paper had chased those seven names—the workers lost in the Year 3 Prince of the Sea steam failure—for decades. The clerk mounted the new metal straight using a pocket mirror; beneath its fresh face the plate is the back of an eighty-year-old bill.',
      {
        subtitle: 'Contractor pays widow for every day of an eighty-year engagement',
        broadcastTimestamp: '06:00',
        editionNumber: 11,
        investigationIds: ['inv-old-cranes-hand'],
      },
    ],
    [
      'press-day-12',
      'Day 12 · One sheet pulled by hand',
      'Day 12 · One sheet pulled by hand',
      'Year 83, Day 12 · 04:30 Hand-Pulled Extra',
      'Final prepaid small ads & street manhole impression on reverse',
      12,
      'any_home_desk',
      'Morning chair · Final hand-pulled single sheet of the Harbor Light',
      'comm:voice:day12-relay-last-lift',
      'Manual proof-press roller thumping once as floorboards shift above the street below.',
      'Prepaid small ads: "LOST. Ring of hotel keys. Found. Hotel." — "WILL EXCHANGE two adult bodies with continuous factory histories for three smaller ones made up north, working feet." — "TO THE PERSON rearranging the tiny baths library: I read the one you keep putting first and left my number halfway through." — "MOTHER. WE ARE ON THE SCHOOL. THE WET ONE. THERE ARE TWO." Below sits a man’s palm print pressed when the floor moved, and on the reverse an ink impression of the manhole cover beneath the print works.',
      { subtitle: 'Small ads, already paid for', broadcastTimestamp: '04:30', editionNumber: 12 },
    ],
  ]
);

// ---------------------------------------------------------------------------
// 7. city/radio — 88.4 · Call after the second note (ALL 11 Segments)
// ---------------------------------------------------------------------------

const RADIO_ITEMS = buildCollectionItems(
  {
    collectionId: 'city/radio',
    manifestId: 'city-radio',
    kind: 'radio_broadcast',
    sourceSheet: 'docs/campaign/city/radio.md',
    defaultCommand: 'shared',
    defaultWitnessRule: 'public_frequency',
    defaultTrigger: 'radio_dial',
    defaultSceneryId: 'wax-press-upper-shelf',
    defaultCustodian: '88.4 cab-radio blank-tape shelf & Wax Press librarian',
    defaultRecoveryPlace: 'Command cab radio dial (88.4 white-mark preset)',
    defaultRecoverySummary:
      'Listeners’ blank-tape rebroadcast archived on the cab radio dial if the Wax Press shelf collapses.',
  },
  [
    [
      'radio-01-emergency-orchestra',
      '88.4 #1 · The emergency orchestra, Year 17',
      '1 · The emergency orchestra, Year 17',
      '88.4 Archive Tape · Year 17',
      'Year 17 post-subsidence radiator broadcast (hotel royalty 40 years later)',
      1,
      'glassbone-01',
      'Upper shelf air check rescued from the Wax Press (88.4)',
      'sfx:amb_oneshot_chime',
      'Metal striking a steam radiator, distant small voice, pump rhythm, and hundreds of feet tapping a glass-roof cadence.',
      'A tiny distant voice asks studio 88.4 if it can hear the hotel. Two radiator beats and a steam shudder wake a pump across town; when the studio asks listeners on the same pipe to strike the floor, hundreds of feet sound like rain on glass and the studio sends shovels. The sleeve notes this located a missing apartment block after the first great subsidence; a later dance pressing cut the dialogue, and the hotel received a royalty check forty years after excavation.',
      { broadcastTimestamp: 'Year 17', radioSegmentNumber: 1 },
    ],
    [
      'radio-02-auction-hour',
      '88.4 #2 · Public auction of an hour, Year 36',
      '2 · Public auction of an hour, Year 36',
      '88.4 Archive Tape · Year 36',
      'Year 36 Thursday 04:00–05:00 broadcast slot auction',
      1,
      'ironbloom-01',
      'Cab-radio archive tape (white mark on the tuning knob)',
      'sfx:amb_oneshot_chime',
      'Auction gavel over quiet static and one clean silent hour with faint gearbox whine.',
      'Auctioneer offers Thursday four to five a.m. west over the freight sheds, audible to the cut. A bidder asks whether he may sing or recite debtors’ names; the auctioneer asks how long the tune is. The winning bidder was a lift company that broadcast an entire hour of dead silence—the one hour each week a mechanic could listen for gearbox trouble without every metal lift sheet acting as an aerial.',
      { broadcastTimestamp: '04:00–05:00 Thu', radioSegmentNumber: 2 },
    ],
    [
      'radio-03-road-report',
      '88.4 #3 · Road report, Year 52',
      '3 · Road report, Year 52',
      '88.4 Archive Tape · Year 52',
      'First night of the Year 52 Night Service agreement',
      1,
      'rustborn-01',
      '88.4 archive reel clipped to the convoy cab visor',
      'comm:voice:broadcast-2-night-service',
      'Two idling shift buses comparing air-filter rattles on an open overnight line until a dawn truck arrives.',
      'A bus driver calls in loose clay north of the brickyard and a new midday lamp by the stairs—admitting he is the one standing under it because finishing his shift leaves him at the wrong end of the line. Sixteen minutes later a second off-shift bus pulls up; on the first night of Night Service, 88.4 keeps the line open while two machines compare alarming finds from their air filters until a freight truck takes both home in the back at dawn.',
      { broadcastTimestamp: 'Year 52 · Night 1', radioSegmentNumber: 3, investigationIds: ['inv-wait-for-bus'] },
    ],
    [
      'radio-04-thirty-two-teeth',
      '88.4 #4 · The song for thirty-two front teeth, Year 59',
      '4 · The song for thirty-two front teeth, Year 59',
      '88.4 Archive Tape · Year 59',
      'Year 59 mine-camp hit chorus with spoon accompaniment',
      2,
      'chitin-02',
      'Mine-camp radio cassette beside the turnstile shack',
      'comm:score:chitin-sea-song-spoons',
      'Adult chorus accompanied by a rhythmic metal spoon, erupting into long laughter before a dry weather report.',
      'A regional mine-camp hit performed by an adult chorus and one spoon player: "The girl up at the gate’s got my first set of teeth, I lent them to her for the week. She got the job by Thursday, I’ve got till next payday to work up the nerve for a kiss on the cheek." During the break twelve voices shout for the same next verse while one asks for the weather—drawing long laughter before that lone voice returns to read the forecast.',
      { broadcastTimestamp: 'Year 59', radioSegmentNumber: 4 },
    ],
    [
      'radio-05-dema-sol',
      '88.4 #5 · Readers write to Dema Sol, Year 71',
      '5 · Readers write to Dema Sol, Year 71',
      '88.4 Archive Tape · Year 71',
      'Year 71 interview comparing east and west vinyl pressings',
      2,
      'glassbone-01',
      'Wax Press listener reel paired with Dema Sol’s pressing booth',
      'comm:score:glassbone-dema-sol-club',
      'Broken ceramic scraping delicately along a railing; in the east pressing a sheet shakes softly underneath.',
      'A listener asks why Dema Sol’s east pressing makes her father rise and walk to the back door while the west pressing lets him sleep. Comparing both cues, Dema recognizes the faint cloth rustle as her sister laying a sheet under her on a freezing night after a fall—and recognizes the downstairs neighbor who used to let them in the back door. She sends him a message on air: "Mr. Pol. We found the key."',
      {
        broadcastTimestamp: 'Year 71',
        radioSegmentNumber: 5,
        hostSceneryId: 'garment-ward-press-booth',
        investigationIds: ['inv-find-front-door'],
      },
    ],
    [
      'radio-06-noreen-fruit',
      '88.4 #6 · Late calls with Noreen Fruit, Year 80',
      '6 · Late calls with Noreen Fruit, Year 80',
      '88.4 Archive Tape · Year 80',
      'Year 80 long-distance call from Kite hotel lights to Vesper coast',
      2,
      'aurelia-02',
      'Late-shift air check kept beside the radio district desk',
      'music:ghost-frequency',
      'High-altitude static hush over a long-distance line, slow telephone ring in control room, and soft harbor shipping notice.',
      'A man on Kite phones Noreen Fruit about courting a coastal woman who looks back four minutes each evening: he spells jokes one letter at a time with hotel windows while she answers by tinting the shallow harbor water or writing on sand with a little truck. He asks for something short with a good finish. At tape’s end Noreen reads a shipping notice reserving low-tide beach for a private wedding while the control room calls the hotel to price every Vesper-facing light.',
      { broadcastTimestamp: 'Year 80 · Late Night', radioSegmentNumber: 6 },
    ],
    [
      'radio-07-spare-ear',
      '88.4 #7 · The spare ear, Year 83, day 2',
      '7 · The spare ear, Year 83, day 2',
      '88.4 Live Air Check · Year 83, Day 2',
      'Chrome Optics weekday-ear spot & live studio-window knock',
      2,
      'glassbone-02',
      '88.4 live dial during Day 2 evening shift',
      'comm:voice:glassbone-cast',
      'Child’s bright commercial voice, two curt manager corrections, a live knuckle knock on glass, and twenty seconds of rubber squeegee.',
      'A Chrome Optics spot has a boy praise weekday rental ears he turns in on Fridays to spend weekends with friends—"at least I think they’re my friends." The station manager corrects that the last line came from another room on an unpaid day, then adds a second correction admitting "has asked us" came from the boy’s employer. A live knock hits the outside glass: a boy in a delivery frame writes his answer backward on the pane, followed by twenty seconds of squeegee.',
      { broadcastTimestamp: 'Day 2 · Evening', radioSegmentNumber: 7 },
    ],
    [
      'radio-08-afternoon-game',
      '88.4 #8 · The afternoon game, day 5',
      '8 · The afternoon game, day 5',
      '88.4 Live Air Check · Year 83, Day 5',
      'Final lap of East Bank Street Championship during deed printing',
      5,
      'rustborn-04',
      '88.4 live dial over the Harbor Exchange causeway',
      'comm:voice:rustborn-cast',
      'Excited dual sports commentary drowned out by roaring diesel engines and flapping paper.',
      'Home and away commentators call a giant vehicle driving straight through a salon whose owner splits the shop in two—her mother owns both halves—before a huge red flag at the pier turns out to be a printed road deed. Because the road company paid the timekeeper, the championship clock kept running throughout deed certification; in the official final standings, the winner was a kitchen.',
      { broadcastTimestamp: 'Day 5 · Afternoon', radioSegmentNumber: 8 },
    ],
    [
      'radio-09-station-id',
      '88.4 #9 · Station identification, day 8',
      '9 · Station identification, day 8',
      '88.4 Live Air Check · Year 83, Day 8',
      'Paired north/south Slag Delta scale-works announcements & studio tail reel',
      8,
      'ironbloom-06',
      '88.4 live dial across the Slag Delta scale channel',
      'comm:sfx:quarry-whistle-dual-mic',
      'Dual shore station bulletins giving way to studio tape noise and a puzzled workman holding chalk.',
      'North announcement asks the owner of purple-claw cutting tools found at the south intake to come speak with workmen. South announcement asks people in the auction shed to stop handing objects to the survey instrument arm on the wall because a workman across the strait had to remove his glove and cannot put it back on until the arm empties. On the studio tail reel, someone asks what the last item was: "A piece of blue chalk. Hold on. I think it’s for doing something."',
      { broadcastTimestamp: 'Day 8 · Midday', radioSegmentNumber: 9 },
    ],
    [
      'radio-10-last-request',
      '88.4 #10 · Last request, day 11',
      '10 · Last request, day 11',
      '88.4 Live Air Check · Year 83, Day 11',
      'Noreen Fruit final commercial-free show & Year 17 radiator record',
      11,
      'any_home_desk',
      '88.4 live dial on the eve of the last morning',
      'music:ghost-frequency',
      'Wet click of a turntable speeding up, off-mic telephone ring, breathless apology, and the unedited Year 17 radiator opening.',
      'Noreen announces no further commercials—sponsors wrote it would be embarrassing to urge anyone to extend their stay. She passes on a message from the man who tended the lights on Kite to the woman who once drove the little truck: her husband is leaving the bedroom light on, the one with bright green soap in the window. Answering a ringing phone off-mic, Noreen returns breathless to correct it to blue soap, then drops the needle on the unedited emergency orchestra—beginning where a hotel asks if anyone can hear it.',
      { broadcastTimestamp: 'Day 11 · Night', radioSegmentNumber: 10 },
    ],
    [
      'radio-11-dead-air',
      '88.4 #11 · Dead air, day 12',
      '11 · Dead air, day 12',
      '88.4 Live Air Check · Year 83, Day 12',
      'Final 20 seconds on the public frequency during the lift',
      12,
      'the-fracture-last-lift',
      'Cab radio during the Day 12 ascent',
      'comm:voice:day12-relay-last-lift',
      'Short repeated musical bars accelerating in Doppler pitch as the mast moves, cutting cleanly to a clear station reading fish weights.',
      'The final twenty seconds on 88.4 sound like ordinary music at the gate, yet across the city the same bars arrive sooner with each repeat because the transmission mast itself is moving toward the receiver. In the very last second, a second station breaks through crystal clear, reading the weights of fish.',
      { broadcastTimestamp: '05:02', radioSegmentNumber: 11 },
    ],
  ]
);

// ---------------------------------------------------------------------------
// 8. city/seven-rooms — Seven rooms at the Prince (Harbor Light file)
// ---------------------------------------------------------------------------

const SEVEN_ROOMS_ITEMS = buildCollectionItems(
  {
    collectionId: 'city/seven-rooms',
    manifestId: 'city-seven-rooms',
    kind: 'dossier',
    sourceSheet: 'docs/campaign/city/seven-rooms.md',
    defaultCommand: 'ironbloom',
    defaultWitnessRule: 'archive_discovery',
    defaultTrigger: 'field_inspection',
    defaultSceneryId: 'acid-bridgehead-weigh-office',
    defaultCustodian: 'Clerk Bast backup copy & rolling school archive',
    defaultRecoveryPlace: 'Rolling school kitchen cupboard & Number Two Works memorial',
    defaultRecoverySummary:
      'If the Acid Bridgehead weigh office burns, Clerk Bast’s duplicate pages and the rolling school’s cassette keep every name recoverable.',
  },
  [
    [
      'seven-rooms-01-menu',
      'Seven Rooms #1 · Menu card, winter of Year 2',
      '1 · Menu card, winter of Year 2',
      'Harbor Light Newsroom File · Winter Year 2',
      'Year 2 Prince of the Sea lodging card (Mrs. Sesil)',
      2,
      'ironbloom-02',
      'Four rust marks on the Number Two Works south wall (memorial envelope)',
      'comm:voice:ironbloom-cast',
      'Paper punched on an office hook over quiet foundry steam hiss.',
      'THE PRINCE OF THE SEA · BEDS FOR ALL SHIFTS. One flight from the furnaces, continuously heated by agreement with Number Two Works, pay only for hours slept. Warm milk by the glass; hot hinges washed while you wait; no spiritual business on account of the landlady’s nerves. Tonight Mrs. Sesil serves boiled apples from the tree outside the gate—gentlemen insisting they are apricots are welcome to eat elsewhere.',
      { hostSceneryId: 'number-two-memorial-wall' },
    ],
    [
      'seven-rooms-02-sella',
      'Seven Rooms #2 · Deposition of a traveling crane, Year 3',
      '2 · Deposition of a traveling crane, Year 3',
      'Harbor Light Newsroom File · Year 3 Inquiry',
      'Year 3 crane deposition by Sella after steam failure',
      2,
      'ironbloom-02',
      'Punched deposition sheet beneath the Number Two casting beds',
      'comm:voice:ironbloom-cast',
      'Slow inquiry recorder voice over metallic creak of an overhead crane hook detaching.',
      'Asked her position at the works, traveling crane Sella repeats: "Above the roof, facing in." When roof lights opened for the first time in two years, steam hid men below; Sella lowered her hook and Mr. Sesil wrapped his hand round hers where cranes feel weight without signaling. When she realized he had died, Sella released the catch halfway up, left her hand with him, and asked the inquiry for a recess to fetch another because her replacement hand had started shaking.',
      { hostSceneryId: 'number-two-memorial-wall', investigationIds: ['inv-old-cranes-hand'] },
    ],
    [
      'seven-rooms-03-ad',
      'Seven Rooms #3 · Paid advertisement, three days later',
      '3 · Paid advertisement, three days later',
      'Harbor Light Newsroom File · Year 3 Clipping',
      'Three days after steam loss; Mrs. Sesil’s pencil margin note',
      3,
      'ironbloom-03',
      'Acid Bridgehead weigh-office filing hook',
      'sfx:market_trade',
      'Dry newsprint clipping rattling over quiet weighbridge rain.',
      'Brass & Child offers sympathy to owners of personal effects held at the Prince of the Sea, announcing a daily claims examiner while Mrs. Sesil’s pantry supper continues and advising patrons not to ask her to witness her own signature. Penciled on the clipping: "He came at six in the morning. At six I was getting breakfast for twenty-one. He asked me how I was going to be able to go on getting it for twenty-one. That was when I knew he had been in the rooms."',
      {
        extraRecovery: [
          'seven-rooms-03-school-copy',
          'scenery_destroyed',
          3,
          'Rolling school executor binder (Rustborn kitchen cupboard)',
          'Rolling school archive & Clerk Bast',
          'Duplicate Year 3 clipping preserved in the school binder when Acid Bridgehead weigh office collapses.',
          'acid-bridgehead-weigh-office',
        ],
      },
    ],
    [
      'seven-rooms-04-list',
      'Seven Rooms #4 · The list, Year 11',
      '4 · The list, Year 11',
      'Harbor Light Newsroom File · Year 11 Solicitor Note',
      'Year 11 waste-heat company legal opinion & plaque sketch',
      3,
      'rustborn-03',
      'Weigh-office drawer on the opposite bank at Acid Bridgehead',
      'sfx:market_trade',
      'Stiff parchment fold and scratch of a pencil drafting six screws reduced to four.',
      'A city solicitor advises the waste-heat company that naming seven dead workers would be prejudicial because lodging deductions applied only during comfortable metered steam—and Mrs. Sesil produced the steam card in court. The solicitor recommends a numbered plaque instead since the rooms belong to the company. Beneath an assistant’s sketch of a square plaque with six screws, another hand has written: "four enough."',
      { command: 'rustborn' },
    ],
    [
      'seven-rooms-05-cookery',
      'Seven Rooms #5 · Tape from a cookery program, Year 28',
      '5 · Tape from a cookery program, Year 28',
      'Harbor Light Newsroom File · Year 28 Broadcast Disc',
      'Year 28 Mrs. Sesil cookery interview disc with 7 scratched recipes',
      5,
      'rustborn-home',
      'Cassette and black disc stored in the rolling kitchen cupboard',
      'comm:voice:rustborn-cast',
      'Studio applause and warm elderly singer’s voice refusing to be cut off, followed by seven recipes scratched into dead wax.',
      'Asked about her school’s books, Mrs. Sesil names all seven cookery notebooks—one for each day of the week—naming Kas, Jo, Ara (who baked butter on terrible yellow wage slips), Mikel Ro, Ivo Saint, Orla Bee, and her husband Dev Sesil. When a stagehand signals behind the curtain to stop, she adds she used to be a singer and knows when someone wants her quiet. Seven recipes are scratched into the disc’s runout groove.',
      {
        command: 'rustborn',
        hostSceneryId: 'rustborn-kitchen-cupboard',
        extraRecovery: [
          'seven-rooms-05-home-revisit',
          'missed_home_visit',
          5,
          'Time office & dead-letter desk cassette loan',
          'Rolling school archive',
          'Loaned copy of Mrs. Sesil’s Year 28 cookery disc if the kitchen visit was skipped.',
        ],
      },
    ],
    [
      'seven-rooms-06-bast',
      'Seven Rooms #6 · Undelivered company post, Year 62',
      '6 · Undelivered company post, Year 62',
      'Harbor Light Newsroom File · Year 62 Returned Letter',
      'Year 62 Bast letter to Mrs. Sesil with postal flap endorsement',
      6,
      'ironbloom-05',
      'Undelivered envelope pinned inside the rolling-mill time rack',
      'comm:voice:ironbloom-cast',
      'Rain tapping against an office pane overlooking four rusty wall marks.',
      'Clerk Bast writes to Mrs. Sesil that the court finally approved putting up the seven names, after searching the upper yard and town exchange for her. Bast confesses she was the young worker who proudly drilled the four holes in the wall and still sees the four rusty marks from her office window when it rains. A postal worker penciled on the flap: "Care of kitchen, oldest convoy. Asked there. Kitchen has the books."',
      { hostSceneryId: 'acid-bridgehead-weigh-office' },
    ],
    [
      'seven-rooms-07-claim',
      'Seven Rooms #7 · Small claim, filed yesterday',
      '7 · Small claim, filed yesterday',
      'Harbor Light Newsroom File · Year 83, Day 11',
      'Estate of Lida Sesil small claim executed by the traveling school',
      11,
      'ironbloom-08',
      'Sealed claim sheet laid beneath the new south-yard memorial plate',
      'comm:voice:ironbloom-cast',
      'Heavy crane-hook witness mark stamped into paper beside seven freshly cast metal names.',
      'Received by the traveling school as executor for Lida Sesil: the company acknowledges all seven workers—1 Kas Ul (left-handed fish knife), 2 Jo Seven (old tin of fat), 3 Ara Wool (three sheets of unspent wages), 4 Mikel Ro (black key of a white piano), 5 Ivo Saint (recorded opinion on garlic), 6 Orla Bee (tooth-soup first edition with shells), 7 Dev Sesil (unfinished teacup). Eighty years of storage and public-memory fees cancel the company’s balance; the school accepts metal. Witness mark: Sella’s detached crane hook carried to the hearing by a press operator.',
      { hostSceneryId: 'number-two-memorial-wall', investigationIds: ['inv-old-cranes-hand'] },
    ],
  ]
);

// ---------------------------------------------------------------------------
// 9. city/higher — Number 18, Higher Street (Day 10 curtain bundle)
// ---------------------------------------------------------------------------

const HIGHER_ITEMS = buildCollectionItems(
  {
    collectionId: 'city/higher',
    manifestId: 'city-higher',
    kind: 'housing_file',
    sourceSheet: 'docs/campaign/city/higher.md',
    defaultCommand: 'glassbone',
    defaultWitnessRule: 'archive_discovery',
    defaultTrigger: 'field_inspection',
    defaultSceneryId: 'higher-street-curtain-flat',
    defaultCustodian: 'Dead-letter office registry & Starlight cinema box',
    defaultRecoveryPlace: 'Dead-letter office filing tray (Ward Eight registry copy)',
    defaultRecoverySummary:
      'Duplicate lease, bread-tin note, and valuation issued by the dead-letter office if the Higher Street curtains burn.',
  },
  [
    [
      'higher-lease-68',
      'Number 18 · The lease (Year 68) & Tape in the door (Year 69)',
      'The lease, Year 68',
      'Higher Street Curtain Bundle · Year 83, Day 10 Recovery',
      'Year 68 memory-deposit lease & Year 69 lock tape (Ilse and Sab)',
      10,
      'glassbone-07',
      'Papers knotted inside the curtain after the green doors come down',
      'comm:voice:glassbone-cast',
      'Footstool scrape in a tiny hall, fourth-floor cinema organ through plaster, latch snapping open and shut.',
      'Ilse leases two and a half rooms at Number 18, Higher Street, accepting the current half-room occupant until she can leave under her own power, and pledging as deposit her walk from the film club to the tram the night she met her wife Sab (approved with excellent light). On the Year 69 door tape, Sab balances her chin over Ilse’s shoulder to trigger the witness-locked front door; both cheer before Sab asks what happens if she comes home while Ilse is out.',
      { investigationIds: ['inv-find-front-door'] },
    ],
    [
      'higher-receipt-weekly',
      'Number 18 · Receipt, Ward Eight Weekly (Year 74) & Postcard (Year 77)',
      'Receipt from a secondhand goods store',
      'Higher Street Curtain Bundle · Year 83, Day 10 Recovery',
      'Year 74 Starlight column & Year 77 eleven-meter postcard from Sab',
      10,
      'glassbone-07',
      'Secondhand receipt and clipping tucked inside the curtain hem',
      'comm:amb:glassbone-home-hot-press',
      'Small dog paws clicking across floorboards and cinema organ waltz missing one note near bar two.',
      'A secondhand receipt lists an enamel bread tin, toothless music box, curtain clips, four brown shoes for a small dog, and a fee for letting the dog practice walking. A Year 74 Ward Eight Weekly advertises the Starlight’s House Full, warns that a neighbor’s little girl imitates the first-reel alligator early, and announces a housing lecture delivered by the theater itself. Sab’s Year 77 postcard—traveling eleven meters—says she hears Ilse playing the organ roll with the exact waltz mistake Sab cut while thinking of what Ilse would wear.',
    ],
    [
      'higher-notice-surveyor',
      'Number 18 · Building notice (Year 80) & Surveyor’s recording (Year 82)',
      'Building notice, Year 80',
      'Higher Street Curtain Bundle · Year 83, Day 10 Recovery',
      'Year 80 ex-service freight lift notice & Year 82 measuring-wheel tape',
      10,
      'glassbone-07',
      'Association notice and surveyor tape tied with curtain cord',
      'comm:voice:glassbone-cast',
      'Surveyor wheel clicking eighty-six turns then striking cinema brick at fifty-two, dog yelp, and relieved adult voice.',
      'The neighborhood association clarifies that the half-room "ghost" is an ex-service fruit-market freight lift studying for examinations who apologizes for passing through six ceilings—below which a narrow hand adds: "I got a distinction. I’m exactly as sorry as I was last week." On the Year 82 surveyor tape, Ilse locates her front door at eighty-six wheel turns with her receiving piece, hits the Starlight wall at fifty-two without it, and finds the door again when the surveyor cups hands beneath her jaw.',
    ],
    [
      'higher-bread-tin-day7',
      'Number 18 · A note inside the last bread tin, day 7',
      'A note inside the last bread tin, day 7',
      'Milk Street Bread Tin · Year 83, Day 7 (bundled Day 10)',
      'Year 83, Day 7 letter from Ilse with forty issues’ payment',
      10,
      'glassbone-07',
      'Folded note kept inside the white enamel bread tin',
      'sfx:amb_rain_metal',
      'Tin lid clinking shut over thirty-nine coins and rain on Milk Street bricks.',
      'Ilse writes that they received the paper and the delivery boy had it right—the footstool was across the road after theirs vanished with the lift—and encloses payment for thirty-nine issues plus tomorrow’s. Other people are occupying their room, nicely arranged with a bandstand view; Ilse and Sab will stay with them until the registry appointment, and the dog likes the new roommates better.',
      { hostSceneryId: 'milk-street-shop' },
    ],
    [
      'higher-dispatch-day10',
      'Number 18 · Dispatch valuation, day 10',
      'Dispatch valuation, day 10',
      'Municipal Dispatch Valuation · Year 83, Day 10',
      'Year 83, Day 10 city accounting of borrowed hospital glass',
      10,
      'glassbone-07',
      'Municipal valuation sheet stamped after the green doors fall',
      'comm:voice:glassbone-cast',
      'Dry stamp pad thudding over slow creak of a rotating stage turntable.',
      'The disputed thirty-four surveyor-wheel turns were loaned from Saint Orra’s Hospital—measuring the exact corridor from the baths desk to a green emergency exit—and reused across forty-one streets against one security. Number 18 itself is a real flat atop the Starlight cinema turntable, rotating between landings and opening only on a second person’s witness. Compensation is due for one lost walk, four daylight hours, and an unmeasurable portion of a dog who keeps standing up. Reverse note: "Sab would like the organ roll. The mistake in it was hers."',
      { investigationIds: ['inv-find-front-door'] },
    ],
  ]
);

// ---------------------------------------------------------------------------
// 10. city/after — Mail received from the other side of the street (Post-Fracture)
// ---------------------------------------------------------------------------

const AFTER_ITEMS = buildCollectionItems(
  {
    collectionId: 'city/after',
    manifestId: 'city-after',
    kind: 'post_fracture_mail',
    sourceSheet: 'docs/campaign/city/after.md',
    defaultCommand: 'shared',
    defaultWitnessRule: 'archive_discovery',
    defaultTrigger: 'post_fracture_mail',
    defaultSceneryId: 'inner-orbit-mail-crane',
    defaultCustodian: 'Inner-orbit cross-street mail crane & surveyors',
    defaultRecoveryPlace: 'Orbital slab post box (Surveyor re-addressed copy)',
    defaultRecoverySummary:
      'Loose post-Fracture mail re-routed by the two orbital street surveyors when an inner pass misses the crane.',
  },
  [
    [
      'after-nine-minutes',
      'Nine minutes · Private channel on a road maintenance van',
      'Nine minutes · Private channel on a road maintenance van',
      'Post-Fracture · +00:09',
      'Recorded 9 minutes after the Fracture across a broken guardrail',
      'post-fracture',
      'the-fracture-last-lift',
      'Loose tape recovered with returning polar ice',
      'comm:score:fracture-containment-coda',
      'Creaking steel highway joints, snapping guardrail paint strip, and two shouting voices on a van radio.',
      'West and East ramp crews struggle to lift two halves of a sheared highway and ask if the other can reach the city by hand. For twelve seconds a loose red paint strip still bridges the gap; unable to hear over failing joints, both operators steer by watching the paint while a pregnant field mouse runs across and two voices shout over each other—one urging the mouse to stay put.',
      { broadcastTimestamp: '+00:09', requiresFractureComplete: true },
    ],
    [
      'after-early-notices',
      'Days 2–17 · Tide table, Lost and found & Sixth Landing election',
      'Day 2 · A tide table',
      'Post-Fracture · Days 2–17',
      'First month notices from orbiting harbor slabs & Sixth Landing',
      'post-fracture',
      'the-fracture-last-lift',
      'Postmarked slab bulletin bundle from the inner orbit',
      'music:low-orbit-calm',
      'Slow orbital drift hush broken by distant freight-lift hum and cheering up a stairwell.',
      'Day 2: harbor water climbs the Exchange roof at six and passes the toll office hundreds of feet up at ten; private pond owners remain liable for keeping their ponds at home. Day 5: one sibling requests dancing legs for Monday after arriving on two slabs; a club apologizes for playing a woman’s record backward; three bricklayers accustomed to working in ceilings are wanted. Day 17: Sixth Landing elects two mayors on opposite flights of one stairwell who later share a gold sash, marry, and plant a doorway garden.',
      { broadcastTimestamp: 'Days 2–17', requiresFractureComplete: true },
    ],
    [
      'after-month-02-prescription',
      'Months 2–3 · A prescription for distance & Cross-street mail',
      'Month 2 · A prescription for distance',
      'Post-Fracture · Months 2–3',
      'Sister’s bedsheet signal letter & Month 3 camera-mail order',
      'post-fracture',
      'the-fracture-last-lift',
      'Single-sided large-script letter caught by the mail crane',
      'music:low-orbit-calm',
      'Soft cloth flapping in thin slab air and quiet shutter click of a cross-street mail camera.',
      'A sister writes across the gap after baking blue-edged birthday biscuits, asking whether the white cloth blowing behind the other house is still a bedsheet—answer with the red one next time, or hang a coat beside white. She treasures the extra evening hour of company until her own slab’s shadow puts out her sister’s windows one by one. Month 3 municipal order: write cross-street camera letters large on one side only, and mothers wishing to be projected onto a wall at a son’s wedding pay nothing if they arrive early to test the dress.',
      {
        broadcastTimestamp: 'Months 2–3',
        requiresFractureComplete: true,
        investigationIds: ['inv-wait-for-bus'],
      },
    ],
    [
      'after-month-05-pool',
      'Month 5 · Three reports from the underside of the pool',
      'Month 5 · Three reports from the underside of the pool',
      'Post-Fracture · Month 5',
      'Early orbital containment trials beneath the moored baths',
      'post-fracture',
      'the-fracture-last-lift',
      'Survey dispatch from the Pool Research Station',
      'comm:score:fracture-containment-coda',
      'Rising steel cable hum, shutter pole scraping fog, and three small brass bells ringing softly.',
      'First retrieval: the warehouse rose to the flag line without folding stairs. Second retrieval: a circular hole opened in the shop floor while the entire unbroken glass shop rotated directly overhead in the fog. Third retrieval: builders shrank the test structure to kennel size yet insisted on a little gate, three named brass bells, and dug soil before watching it rise after supper. The report closes: "We have been instructed to find a kitchen."',
      { broadcastTimestamp: 'Month 5', requiresFractureComplete: true },
    ],
    [
      'after-month-08-kitchen',
      'Months 8–11 · Kitchen account & Toll receipt',
      'Month 8 · Kitchen account',
      'Post-Fracture · Months 8–11',
      'Sunday’s red-bowl gimbal trial & Year 14 road deed gap proof',
      'post-fracture',
      'the-fracture-last-lift',
      'Research ledger & long cream paper strip from the pool station',
      'comm:sfx:rustborn-closing-knock',
      'Breakfast pan clink, spinning steel cradle settling, and continuous thin paper gliding smoothly across an unpowered gap.',
      'Month 8 expense sheet: one four-course demonstration breakfast, hire and repair of the large red bowl from the east road, and unrecorded eggs. The first cradle turned full circle with daylight visible between ring and table, yet Sunday’s thin paper stuck when power was cut. Month 11 toll receipt: the same paper—torn from the old road deed, so long a worker was still pulling it through after lunch—passed cleanly through the unpowered gap this morning.',
      {
        broadcastTimestamp: 'Months 8–11',
        requiresFractureComplete: true,
        investigationIds: ['inv-gardeners-foot'],
      },
    ],
    [
      'after-month-11-heist',
      'Month 11 · The first heist, as reported by each end of the avenue',
      'Month 11 · The first heist, as reported by each end of the avenue',
      'Post-Fracture · Month 11',
      'Three conflicting reports of the first stolen Core on Blackout Megaplex',
      'post-fracture',
      'the-fracture-last-lift',
      'Four clipped avenue accounts (Forge, Hospital, Sive Ort, Free Paper)',
      'comm:voice:day12-relay-last-lift',
      'Rain drumming on a loading dock, quiet hospital ledger pages, and distant union radio click.',
      'Forge Dispatch reports returning a loaned safety case obstructed by an unusually valuable hospital object now held in union storage. The hospital night book logs a missing battery carrier and a runner standing in the rain holding out her hand as if calling an animal. A waiting-room witness tells Sive Ort she only spoke his name because he once had trouble hearing on his left. The free paper prints one line: "No print run. Paper committed elsewhere."',
      { broadcastTimestamp: 'Month 11', requiresFractureComplete: true },
    ],
    [
      'after-anniversary-service',
      'First anniversary · The new service',
      'First anniversary · The new service',
      'Post-Fracture · First Anniversary',
      'Blackout Megaplex white lamp, chair on wheels, and red thumbprint frame',
      'post-fracture',
      'the-fracture-last-lift',
      'Final envelope and projectionist’s marked frame from the cross-street post',
      'comm:score:fracture-containment-coda',
      'Wheeled chair rolling quietly beneath a holed lamp post as an empty bus idles and children murmur at the sheet.',
      'Outside the Blackout Megaplex hospital stands a white lamp with a square hole looking through to the other end of the avenue. When one company allowed a woman’s chair beneath it and the other refused, locals put the chair on wheels. Most evenings an empty bus arrives or the passing district drifts by in the dark with that white sheet on the line, watched now by twelve or thirteen children waiting to see its color. The next frame in the projectionist’s box carries a red thumbprint at one corner; when the lamp rises, the whole screen goes red.',
      {
        broadcastTimestamp: 'Year 84 · Anniversary',
        requiresFractureComplete: true,
        investigationIds: ['inv-wait-for-bus'],
      },
    ],
  ]
);

// ---------------------------------------------------------------------------
// Aggregated Canonical Archive Catalog (10 Collections · 70 Items · 5 Walks)
// ---------------------------------------------------------------------------

export const CIVILIAN_ARCHIVE_ITEMS: readonly CivilianArchiveItem[] = Object.freeze([
  ...SHIPS_ITEMS,
  ...EXCHANGE_ITEMS,
  ...LATE_ITEMS,
  ...COMMONS_ITEMS,
  ...INSIDE_ITEMS,
  ...PRESS_ITEMS,
  ...RADIO_ITEMS,
  ...SEVEN_ROOMS_ITEMS,
  ...HIGHER_ITEMS,
  ...AFTER_ITEMS,
]);

export const CIVILIAN_ARCHIVE_ITEM_BY_ID: ReadonlyMap<string, CivilianArchiveItem> = new Map(
  CIVILIAN_ARCHIVE_ITEMS.map((item) => [item.itemId, item])
);

function makeCollection(
  id: ArchiveCollectionId,
  manifestId: string,
  title: string,
  phase: ArchiveCollectionPhase,
  sourceSheet: string,
  summary: string,
  inWorldTimestamp: string,
  earliestPlayerDay: NarrativeDaySlot,
  firstCopyLocation: string,
  exclusionIds: readonly string[],
  items: readonly CivilianArchiveItem[]
): CivilianArchiveCollection {
  return Object.freeze({
    id,
    manifestId,
    title,
    phase,
    sourceSheet,
    summary,
    inWorldTimestamp,
    earliestPlayerDay,
    firstCopyLocation,
    exclusionIds: Object.freeze([...exclusionIds]),
    itemIds: Object.freeze(items.map((i) => i.itemId)),
  });
}

export const CIVILIAN_ARCHIVE_COLLECTIONS: readonly CivilianArchiveCollection[] = Object.freeze([
  makeCollection(
    'city/ships',
    'city-ships',
    'The last film with people in it',
    'before_the_nine',
    'docs/campaign/city/ships.md',
    'Six reels of home movies and a Sunday matinee introduction to the last human on Vesper.',
    'Year 81',
    1,
    'A film canister beside the projection screen at Number Two Works',
    ['excl-city-ships-links'],
    SHIPS_ITEMS
  ),
  makeCollection(
    'city/exchange',
    'city-exchange',
    'Who owns the weather',
    'before_the_nine',
    'docs/campaign/city/exchange.md',
    'Seven listed companies, their founding scandals, and blue-pencil remarks written in a dead clerk’s hand.',
    'Year 82',
    1,
    'Complimentary with an order on the Neon Exchange',
    ['excl-city-exchange-links'],
    EXCHANGE_ITEMS
  ),
  makeCollection(
    'city/late',
    'city-late',
    'Open after the last tram',
    'before_the_nine',
    'docs/campaign/city/late.md',
    'Dancers, washed personalities, food stalls, a canal laundromat window, and the last ferry.',
    'Pre-Day 1 (Year 83)',
    1,
    'At the bottom of the bag from a late food order',
    ['excl-city-late-footer'],
    LATE_ITEMS
  ),
  makeCollection(
    'city/commons',
    'city-commons',
    'Visitors to Helios are asked to keep moving',
    'before_the_nine',
    'docs/campaign/city/commons.md',
    'Prices for a private sunset, a glasshouse battery interview, and a seed library accession list.',
    'Pre-Day 1 / Day 2',
    2,
    'In the cloakroom under the Sunwell',
    ['excl-city-commons-footer'],
    COMMONS_ITEMS
  ),
  makeCollection(
    'city/inside',
    'city-inside',
    'If you’ve been inside somebody',
    'before_the_nine',
    'docs/campaign/city/inside.md',
    'The first miners’ testimony, a disputed loose tooth, and a school lesson held on the ceiling.',
    'Year 0–9 testimony & Day 4+',
    4,
    'In the wool gallery, inside the lining of a filter',
    ['excl-city-inside-footer'],
    INSIDE_ITEMS
  ),
  makeCollection(
    'city/press',
    'city-press',
    'The morning paper (Harbor Light)',
    'during_campaign',
    'docs/campaign/city/press.md',
    'Twelve dawn issues of the free ferry-terminal newspaper printed across Days 1 through 12.',
    'Year 83, Days 1–12 (daily dawn editions)',
    1,
    'Left each dawn on the morning chair at command HQ',
    ['excl-city-press-gating'],
    PRESS_ITEMS
  ),
  makeCollection(
    'city/radio',
    'city-radio',
    '88.4 · Call after the second note',
    'during_campaign',
    'docs/campaign/city/radio.md',
    'Six archival air checks from the Wax Press shelves and five Year 83 live broadcasts.',
    'Year 17–80 archives & Year 83 Days 2, 5, 8, 11, 12',
    1,
    'Upper shelves of the Wax Press and the white mark on the cab radio dial',
    ['excl-city-radio-staging'],
    RADIO_ITEMS
  ),
  makeCollection(
    'city/seven-rooms',
    'city-seven-rooms',
    'Seven rooms at the Prince',
    'during_campaign',
    'docs/campaign/city/seven-rooms.md',
    'A seven-part Harbor Light file tracing the Year 3 lodging-house steam loss to the Day 11 memorial plate.',
    'Year 2–62 & Day 10/11 claim',
    2,
    'Four rust marks at Number Two Works and the Acid Bridgehead weigh office',
    ['excl-city-seven-rooms-footer'],
    SEVEN_ROOMS_ITEMS
  ),
  makeCollection(
    'city/higher',
    'city-higher',
    'Number 18, Higher Street',
    'during_campaign',
    'docs/campaign/city/higher.md',
    'A housing dispute bundled in the curtains after the green doors come down on Day 10.',
    'Year 68–82 & Year 83 Days 7, 10',
    10,
    'Tied inside the curtains of the Higher Street flat on Day 10',
    ['excl-city-higher-meta'],
    HIGHER_ITEMS
  ),
  makeCollection(
    'city/after',
    'city-after',
    'Mail received from the other side of the street',
    'from_other_side',
    'docs/campaign/city/after.md',
    'Post-Fracture letters and avenue notices spanning nine minutes to the first anniversary on the orbital slabs.',
    'Post-Fracture (9 minutes to 1st Anniversary)',
    'post-fracture',
    'Loose mail caught by the inner-orbit mail crane after the Fracture',
    ['excl-city-after-post-fracture'],
    AFTER_ITEMS
  ),
]);

export const CIVILIAN_ARCHIVE_COLLECTION_BY_ID: ReadonlyMap<ArchiveCollectionId, CivilianArchiveCollection> = new Map(
  CIVILIAN_ARCHIVE_COLLECTIONS.map((col) => [col.id, col])
);

export const PRESS_EDITIONS: readonly CivilianArchiveItem[] = PRESS_ITEMS;
export const RADIO_88_4_SEGMENTS: readonly CivilianArchiveItem[] = RADIO_ITEMS;

// ---------------------------------------------------------------------------
// Five Linked Multi-Collection Investigations (stable #327 script links)
// ---------------------------------------------------------------------------

function makeStep(
  stepId: string,
  order: number,
  label: string,
  command: CampaignCommandId | 'shared',
  minDay: NarrativeDaySlot,
  ref: { readonly itemId?: string; readonly scriptEntryId?: string }
): ArchiveInvestigationStep {
  return Object.freeze({
    stepId,
    order,
    label,
    command,
    minDay,
    ...(ref.itemId ? { itemId: ref.itemId } : {}),
    ...(ref.scriptEntryId ? { scriptEntryId: ref.scriptEntryId } : {}),
  });
}

function makeInvestigation(
  id: ArchiveInvestigationId,
  title: string,
  leadSummary: string,
  steps: readonly ArchiveInvestigationStep[]
): CivilianArchiveInvestigation {
  const itemIds = [...new Set(steps.map((s) => s.itemId).filter((v): v is string => Boolean(v)))];
  const linkedScriptEntryIds = [...new Set(steps.map((s) => s.scriptEntryId).filter((v): v is string => Boolean(v)))];
  return Object.freeze({
    id,
    title,
    leadSummary,
    itemIds: Object.freeze(itemIds),
    linkedScriptEntryIds: Object.freeze(linkedScriptEntryIds),
    steps: Object.freeze([...steps]),
  });
}

export const CIVILIAN_ARCHIVE_INVESTIGATIONS: readonly CivilianArchiveInvestigation[] = Object.freeze([
  makeInvestigation(
    'inv-old-cranes-hand',
    'Follow an old crane’s hand',
    'Trace Sella’s detached crane hook from the first foundry shift through Brass & Child’s ledger, the Prince of the Sea inquiry, and the Day 11 memorial plate.',
    [
      makeStep('crane-1', 1, 'First shift wage envelope hat', 'ironbloom', 1, {
        scriptEntryId: 'ib-01-brief-second-shift',
      }),
      makeStep('crane-2', 2, 'Time office hat exchange', 'ironbloom', 1, { scriptEntryId: 'ib-v1-hat-wrong-way' }),
      makeStep('crane-3', 3, 'Brass & Child small claims at the Prince', 'ironbloom', 2, {
        itemId: 'exchange-brass-child',
      }),
      makeStep('crane-4', 4, 'Sella’s Year 3 traveling-crane deposition', 'ironbloom', 2, {
        itemId: 'seven-rooms-02-sella',
      }),
      makeStep('crane-5', 5, 'Acid Bridgehead weigh-office papers', 'ironbloom', 3, {
        scriptEntryId: 'ib-03-weigh-office-papers',
      }),
      makeStep('crane-6', 6, 'Day 11 small claim & seven memorial names', 'shared', 11, {
        itemId: 'seven-rooms-07-claim',
      }),
      makeStep('crane-7', 7, 'Harbor Light Day 11 south-yard plate', 'shared', 11, { itemId: 'press-day-11' }),
      makeStep('crane-8', 8, 'Unused place behind Chair Venn’s seat', 'ironbloom', 11, {
        scriptEntryId: 'ib-08-you-had-the-floor',
      }),
    ]
  ),
  makeInvestigation(
    'inv-find-front-door',
    'Try to find the front door',
    'Connect the Spill, Dema Sol’s two pressings, the dead-letter parcel, Milk Street’s bread tin, and the rotating room at Number 18, Higher Street.',
    [
      makeStep('door-1', 1, 'Hired personalities at the Spill', 'glassbone', 1, { itemId: 'late-spill' }),
      makeStep('door-2', 2, 'Dead-letter office parcel (Do Not Bend)', 'glassbone', 1, {
        scriptEntryId: 'gb-v1-do-not-bend',
      }),
      makeStep('door-3', 3, 'Index housing-loan memory receipts', 'glassbone', 2, { itemId: 'exchange-index' }),
      makeStep('door-4', 4, 'Dema Sol’s east and west pressings on 88.4', 'shared', 2, { itemId: 'radio-05-dema-sol' }),
      makeStep('door-5', 5, 'Harbor Light Day 6 Milk Street bread tin', 'shared', 6, { itemId: 'press-day-06' }),
      makeStep('door-6', 6, 'Ilse and Sab’s Year 68 lease & door tape', 'glassbone', 10, { itemId: 'higher-lease-68' }),
      makeStep('door-7', 7, 'Green doors and the Higher Street curtains', 'glassbone', 10, {
        scriptEntryId: 'gb-07-brief-milk-and-higher',
      }),
      makeStep('door-8', 8, 'Day 10 dispatch valuation of borrowed hospital glass', 'glassbone', 10, {
        itemId: 'higher-dispatch-day10',
      }),
      makeStep('door-9', 9, 'Three minutes of street at the dead-letter office', 'glassbone', 10, {
        scriptEntryId: 'gb-v3-three-minutes-of-street',
      }),
    ]
  ),
  makeInvestigation(
    'inv-price-single-tooth',
    'Price a single tooth',
    'Fit Hesta’s loose-tooth receipt to Clean Genomics’s annual review, the nursery spoons beside Twin Seep, and the salt-garden sample jars.',
    [
      makeStep('tooth-1', 1, 'Empty cup and spoon beside Twin Seep', 'chitin', 1, {
        scriptEntryId: 'ch-01-opening-get-out',
      }),
      makeStep('tooth-2', 2, 'Clean Genomics annual review & souvenir jars', 'chitin', 2, {
        itemId: 'exchange-clean-genomics',
      }),
      makeStep('tooth-3', 3, 'Hesta’s Year 1 loose-tooth purchase agreement', 'chitin', 4, {
        itemId: 'inside-tooth-agreement',
      }),
      makeStep('tooth-4', 4, 'Veranda in the nursery spoon (Year 9)', 'chitin', 4, { itemId: 'inside-spare-bed-y9' }),
      makeStep('tooth-5', 5, 'Shell school species count in the Day 4 Light', 'shared', 4, { itemId: 'press-day-04' }),
      makeStep('tooth-6', 6, 'Sample jar held to the light in the salt gardens', 'chitin', 7, {
        scriptEntryId: 'ch-05-nestmate-antenna-and-tik',
      }),
    ]
  ),
  makeInvestigation(
    'inv-gardeners-foot',
    'Look for the gardener’s foot',
    'Follow the missing figure outside the fence from Reel C through the Helios seed library to Terrace Mesa’s clean square and the Month 11 gap test.',
    [
      makeStep('foot-1', 1, 'Reel C · The fourth person outside the swing fence', 'shared', 2, {
        itemId: 'ships-reel-c',
      }),
      makeStep('foot-2', 2, 'Kite tomato seeds & fence refund demand at Helios library', 'aurelia', 2, {
        itemId: 'commons-library',
      }),
      makeStep('foot-3', 3, 'Sunday’s fence memory on the pencil survey', 'rustborn', 6, {
        scriptEntryId: 'rb-05-kite-fence-memory',
      }),
      makeStep('foot-4', 4, 'June sights the clean launch square on Terrace Mesa', 'aurelia', 8, {
        scriptEntryId: 'au-06-brief-see-through-clouds',
      }),
      makeStep('foot-5', 5, 'Sunday measures space for his foot at the kitchen door', 'rustborn', 8, {
        scriptEntryId: 'rb-06-brief-space-for-his-foot',
      }),
      makeStep('foot-6', 6, 'Month 8–11 kitchen cradle & unpowered gap proof', 'shared', 'post-fracture', {
        itemId: 'after-month-08-kitchen',
      }),
    ]
  ),
  makeInvestigation(
    'inv-wait-for-bus',
    'Wait for a bus',
    'Follow Night Service from the first two off-shift drivers on 88.4 through the viaduct sweeper, the Pentad carpet, and the post-Fracture bedsheet signal.',
    [
      makeStep('bus-1', 1, 'First two Night Service drivers on 88.4 (Year 52)', 'shared', 1, {
        itemId: 'radio-03-road-report',
      }),
      makeStep('bus-2', 2, 'Sweeper calls from the closed viaduct section', 'shared', 5, {
        scriptEntryId: 'shared-b2-closed-section',
      }),
      makeStep('bus-3', 3, 'June asks for the viaduct stop number', 'shared', 5, {
        scriptEntryId: 'shared-b2-leave-your-face',
      }),
      makeStep('bus-4', 4, 'Taking the ceremonial car down to the viaduct', 'aurelia', 5, {
        scriptEntryId: 'au-v2-very-big-car',
      }),
      makeStep('bus-5', 5, 'Sweeper on the speakers’ carpet at the Day 10 vote', 'shared', 10, {
        scriptEntryId: 'shared-b3-very-big-car',
      }),
      makeStep('bus-6', 6, 'Harbor Light Day 10 floor report', 'shared', 10, { itemId: 'press-day-10' }),
      makeStep('bus-7', 7, 'Month 2 red bedsheet signal across the gap', 'shared', 'post-fracture', {
        itemId: 'after-month-02-prescription',
      }),
      makeStep('bus-8', 8, 'First anniversary empty bus & chair on wheels', 'shared', 'post-fracture', {
        itemId: 'after-anniversary-service',
      }),
    ]
  ),
]);

export const CIVILIAN_ARCHIVE_INVESTIGATION_BY_ID: ReadonlyMap<ArchiveInvestigationId, CivilianArchiveInvestigation> =
  new Map(CIVILIAN_ARCHIVE_INVESTIGATIONS.map((inv) => [inv.id, inv]));

export function getArchiveCollection(id: ArchiveCollectionId): CivilianArchiveCollection | undefined {
  return CIVILIAN_ARCHIVE_COLLECTION_BY_ID.get(id);
}

export function getArchiveItem(itemId: string): CivilianArchiveItem | undefined {
  return CIVILIAN_ARCHIVE_ITEM_BY_ID.get(itemId);
}

export function getArchiveItemsByCollection(id: ArchiveCollectionId): readonly CivilianArchiveItem[] {
  return CIVILIAN_ARCHIVE_ITEMS.filter((item) => item.collectionId === id);
}

export function getArchiveInvestigation(id: ArchiveInvestigationId): CivilianArchiveInvestigation | undefined {
  return CIVILIAN_ARCHIVE_INVESTIGATION_BY_ID.get(id);
}

export { ARCHIVE_COLLECTION_IDS };
