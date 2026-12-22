/**
 * Glassbone Collective ("Proof of Delivery") campaign script register:
 * 9 missions, 3 Dead-Letter Office home visits, conditional variants, and closing epilogue (Issue #327).
 */

import { prereq, scriptLine, scriptVariant, src, type ScriptEntry } from '../types.js';

const BOOK = 'docs/campaign/glassbone.md';
const HOME = 'docs/campaign/operations/glassbone/home.md';
const OP = (nn: string) => `docs/campaign/operations/glassbone/${nn}.md`;

export const GLASSBONE_SCRIPT_ENTRIES: readonly ScriptEntry[] = Object.freeze([
  // -------------------------------------------------------------------------
  // Mission 1 · The long way round (Day 1, 05:40) + Home Visit 1
  // -------------------------------------------------------------------------
  scriptLine(
    'gb-01-brief-good-job',
    'glassbone-01',
    'glassbone',
    1,
    'briefing',
    'pell',
    'prism-tactician',
    'Blackout Megaplex · Dispatch Street & Capsule Hotel',
    prereq(
      'gb-01-open',
      1,
      '05:40 by the hospital clock (23 minutes after the 05:17 tide); hospital bills Pell for 83 years of Core storage.',
      'direct_contact'
    ),
    'She’ll say she doesn’t need the medicine. The glue in her chest has gone dark. She thinks it’s night all the time. — "What do I tell her if she recognizes me?" — Be kind to yourself. Tell her you’ve got a good job.',
    src(OP('01'), 'The long way round', [7, 12]),
    { filmTimestamp: '05:40' }
  ),
  scriptLine(
    'gb-01-bed-twelve-asta',
    'glassbone-01',
    'glassbone',
    1,
    'field_exchange',
    'asta',
    'prism-tactician',
    'Saint Orra’s Hospital · Bed Twelve',
    prereq(
      'gb-01-medicine-delivered',
      1,
      'Sealed medicine reaches night intake; Asta’s glass clears and both remember impossible green hospital doors.',
      'direct_contact'
    ),
    'You used to cry when you tipped me onto my bad side. — "I was the one who fell." — Were you, love? (Both describe the hospital doors as green; the real doors are plain glass.)',
    src(OP('01'), 'Bed twelve', [51, 57]),
    {
      variants: [
        scriptVariant(
          'gb-01-solo-mirror-whistle',
          'solo-hand-mirror-crossing',
          'pell',
          'prism-tactician',
          'Blackout Megaplex · Trench Deck (D4)',
          prereq(
            'gb-01-solo-mirror',
            1,
            'One bike used the record booth’s spare hand mirror on the deck to light the far eye solo.',
            'allied_vision',
            { required: ['gb-01-solo-mirror'] }
          ),
          'Pell gives an admiring whistle as a single bike bounces the street-eye glint across the trench using the spare hand mirror.',
          src(OP('01'), 'Follow the glint', [33, 33]),
          'local_choice'
        ),
      ],
    }
  ),
  scriptLine(
    'gb-v1-do-not-bend',
    'glassbone-visit-1',
    'glassbone',
    1,
    'home_visit',
    'pell',
    'prism-tactician',
    'The Dead-Letter Office · Garment Ward & Fallen Radio Mast',
    prereq(
      'gb-v1-open',
      1,
      'Home visit after glassbone-01; oversized children’s ear diagram arrives through the chute.',
      'home_visit'
    ),
    'Lower the folded paper ear between the two tenement windows on a ribbon so the two children can speak through the wall; they carve bottletop shapes for Rill.',
    src(HOME, 'After The long way round · Do not bend', [13, 20]),
    {
      variants: [
        scriptVariant(
          'gb-v1-uncreased-chrome-optics',
          'mast-route-uncreased',
          'pell',
          'prism-tactician',
          'The Dead-Letter Office · Rooftop Mast',
          prereq(
            'gb-v1-clean-paper',
            1,
            'Envelope carried over the fallen mast without creasing its corners.',
            'home_visit',
            { required: ['gb-v1-uncreased'] }
          ),
          'Uncreased corner reveals the original ear-maker’s signature: Chrome Optics.',
          src(HOME, 'After The long way round · Do not bend', [19, 19]),
          'local_choice'
        ),
      ],
    }
  ),

  // -------------------------------------------------------------------------
  // Mission 2 · Night pharmacy (Day 2, evening)
  // -------------------------------------------------------------------------
  scriptLine(
    'gb-02-brief-same-cough',
    'glassbone-02',
    'glassbone',
    2,
    'briefing',
    'pell',
    'prism-tactician',
    'The Hospital Steps · Night Dispatch',
    prereq(
      'gb-02-open',
      2,
      'Hospital freezes Pell’s routes; three pharmacies quote identical half-rate letters with the same edit cough.',
      'direct_contact'
    ),
    'I called each one to ask which of them wanted me broke. They all said the operation must remain competitive. Same little cough in the middle. That’s how I’ll know the fellow who wrote it.',
    src(OP('02'), 'Night pharmacy', [7, 8])
  ),
  scriptLine(
    'gb-02-rill-jaw-seal',
    'glassbone-02',
    'glassbone',
    2,
    'side_street',
    'rill',
    'prism-tactician',
    'The Hospital Steps · Chemist’s Cross & Blue Dose',
    prereq(
      'gb-02-rill-contact',
      2,
      'Rill holds his jaw shut with a clinic silence seal and hums bottle tones to point to Third Eye.',
      'direct_contact'
    ),
    'Rill taps condensation dots matching the temple-notched bottle; returning the silence bribe to Blue Dose wins the release key for his jaw.',
    src(OP('02'), 'Side street · Don’t say a word', [33, 38]),
    {
      variants: [
        scriptVariant(
          'gb-02-rill-kept-cash',
          'kept-silence-cash',
          'rill',
          'prism-tactician',
          'The Hospital Steps · Traffic Booth',
          prereq(
            'gb-02-cash-kept',
            2,
            'Player kept Blue Dose’s tenfold silence fare instead of trading for the release key.',
            'direct_contact',
            { required: ['gb-02-kept-cash'] }
          ),
          'Rill forces his own jaw open on the sharp corner of the traffic booth and will later trust a young dispatcher with evidence instead of you.',
          src(OP('02'), 'Side street · Don’t say a word', [37, 37]),
          'local_choice'
        ),
      ],
    }
  ),

  // -------------------------------------------------------------------------
  // Mission 3 · A city in arrears (Day 3)
  // -------------------------------------------------------------------------
  scriptLine(
    'gb-03-brief-edited-family',
    'glassbone-03',
    'glassbone',
    3,
    'briefing',
    'index',
    'pell',
    'Quadrant Megaplex · Liability Desk Line',
    prereq(
      'gb-03-open',
      3,
      'Index calls using the Tactician’s own younger licensed voice with the telltale edit cough.',
      'direct_contact'
    ),
    'First of all, I’ve had a chance to speak to the families. Those who replied are relieved to be offered an alternative to maintenance. — "Would it be possible to speak to one?" — I’ll play you the first.',
    src(OP('03'), 'A city in arrears', [7, 13])
  ),

  // -------------------------------------------------------------------------
  // Mission 4 · Signed in passing (Day 5 · Shared with ironbloom-04) + Home Visit 2
  // -------------------------------------------------------------------------
  scriptLine(
    'gb-04-brief-sun-through-train',
    'glassbone-04',
    'glassbone',
    5,
    'briefing',
    'pell',
    'prism-tactician',
    'Maglev Ringline · Strip Behind the Posters',
    prereq(
      'gb-04-open',
      5,
      'Day 5 briefing; Pell needs the archive car’s freight slip while Ironbloom pickets the stations.',
      'direct_contact'
    ),
    'You know how you can see the sun through a train if you get exactly level with the windows? This is going to be like that. I’ll go through the little bit of day. You do the rest.',
    src(OP('04'), 'Signed in passing', [5, 6])
  ),
  scriptLine(
    'gb-04-weigh-slip-31kg',
    'glassbone-04',
    'glassbone',
    5,
    'handoff',
    'pell',
    'tack',
    'Maglev Ringline · Baggage Conveyor Beneath West Stop',
    prereq(
      'gb-04-print-cleared',
      5,
      'Contact print taken from archive car and cleared from yellow rail strip; Pell meets Tack beneath West.',
      'direct_contact'
    ),
    'Pinhole strip reads 31 kg / well / lowering — no such weight ever came off at Saint Orra’s. Pell catches the blank business card face down on the green street.',
    src(OP('04'), 'Contact, then clear', [41, 41]),
    { trackedAnchors: ['ticket'] }
  ),
  scriptLine(
    'gb-v2-staircase-check',
    'glassbone-visit-2',
    'glassbone',
    5,
    'home_visit',
    'pell',
    'prism-tactician',
    'The Dead-Letter Office · Public Staircases',
    prereq(
      'gb-v2-open',
      5,
      'Home visit after glassbone-04; envelope addressed to the last functioning public staircase.',
      'home_visit'
    ),
    'Check for accrued interest goes into the staircase’s shoe; Pell sees your name among the blackout boxes underneath and politely refrains from opening the last one.',
    src(HOME, 'After Signed in passing · Care of the bearer', [23, 32])
  ),

  // -------------------------------------------------------------------------
  // Mission 5 · Side effects (Day 6)
  // -------------------------------------------------------------------------
  scriptLine(
    'gb-05-brief-mirror',
    'glassbone-05',
    'glassbone',
    6,
    'briefing',
    'index',
    'prism-tactician',
    'Neon Undercity · Dispatch Switch Floor',
    prereq(
      'gb-05-open',
      6,
      'Six runners describe the same impossible room; Index isolates branches to expose the original false witness.',
      'direct_contact'
    ),
    'If six people had been there, surely one of them would have looked in the mirror.',
    src(OP('05'), 'Side effects', [7, 8])
  ),
  scriptLine(
    'gb-05-pell-confession',
    'glassbone-05',
    'glassbone',
    6,
    'field_exchange',
    'pell',
    'prism-tactician',
    'Neon Undercity · Telephone Chair (C3)',
    prereq(
      'gb-05-three-branches-cut',
      6,
      'All three dispatch branches separated; only the first witness light stays lit in Pell’s chest.',
      'direct_contact'
    ),
    'I signed for a bell I never touched. I asked them to wait till breakfast. You know how long that was? I was going to get one hour’s sleep. I’d been up the whole week.',
    src(OP('05'), 'The witness', [45, 48])
  ),

  // -------------------------------------------------------------------------
  // Mission 6 · Where the streets are gone (Day 8)
  // -------------------------------------------------------------------------
  scriptLine(
    'gb-06-brief-space-between-boats',
    'glassbone-06',
    'glassbone',
    8,
    'briefing',
    'dart-driver',
    'pell',
    'Sunken Harbor · Cracked-Lens Refraction Dart',
    prereq(
      'gb-06-open',
      8,
      'Day 8; Pell rides inside a Refraction Dart guidance lens over the drowned streets toward the diving well.',
      'direct_contact'
    ),
    'If you need a minute, say. There’s somewhere I can pull in. — "There’s nothing out here." — My father ran boats here. I know the space between two boats when I see it.',
    src(OP('06'), 'Where the streets are gone', [7, 12]),
    {
      trackedAnchors: ['blueSquare'],
      variants: [
        scriptVariant(
          'gb-06-diver-enlargements',
          'battery-delivered-to-diver',
          'pell',
          'prism-tactician',
          'Sunken Harbor · High Sign & Car Park',
          prereq(
            'gb-06-photos-developed',
            8,
            'Dry accumulator carried to the underwater sixty-minute photo diver.',
            'allied_vision',
            { required: ['gb-06-diver-photos'] }
          ),
          'On the third row of traffic-camera frames taken every minute for eighty-three years, the Nine driver’s porcelain head turns a fraction toward the empty seats.',
          src(OP('06'), 'Side street · A little shop with a very tall pole', [39, 42]),
          'local_choice'
        ),
      ],
    }
  ),

  // -------------------------------------------------------------------------
  // Mission 7 · Damages (Day 10) + Home Visit 3
  // -------------------------------------------------------------------------
  scriptLine(
    'gb-07-brief-milk-and-higher',
    'glassbone-07',
    'glassbone',
    10,
    'briefing',
    'dispatch',
    'glassbone-runner',
    'Blackout Megaplex · Corner of Milk and Higher',
    prereq(
      'gb-07-open',
      10,
      'Day 10; Pell’s confession clears hospital books and invented green-door neighborhoods vanish from memory.',
      'public_frequency'
    ),
    'I need a runner for the corner of Milk and Higher. — "Which corner?" — Where you live. — "I’m standing here now. What are the numbers on either side?"',
    src(OP('07'), 'Damages', [5, 12])
  ),
  scriptLine(
    'gb-07-nim-black-car-tape',
    'glassbone-07',
    'glassbone',
    10,
    'field_exchange',
    'nim',
    'pell',
    'Blackout Megaplex · Wash Siding Black Car',
    prereq(
      'gb-07-black-car-secured',
      10,
      'Recovery train diverted into wash siding; clerks vote to keep their years and play Nim’s unreceived tape.',
      'direct_contact'
    ),
    'Pell, dear. You said the worst part would be afterwards, when everyone else remembered doing the brave thing and you’d have to remember doing the other thing. I’m still getting letters at the hospital. They still think I’m there. I am very grateful to you for those doors.',
    src(OP('07'), 'Arrival', [51, 54]),
    {
      variants: [
        scriptVariant(
          'gb-07-rill-reads-seal',
          'rill-trusted-tactician',
          'rill',
          'pell',
          'Blackout Megaplex · Wash Siding',
          prereq(
            'gb-07-rill-vouch',
            10,
            'Rill received his jaw release key in glassbone-02 and reads the black-car seal in person.',
            'direct_contact',
            { required: ['rill-voice-released'] }
          ),
          'Rill steps up in person to read the missing seal aloud for the clerks’ vote.',
          src(OP('07'), 'Arrival', [49, 49]),
          'witness_state'
        ),
        scriptVariant(
          'gb-07-volunteers-vouch',
          'rill-distrusts-tactician',
          'prism-tactician',
          'pell',
          'Blackout Megaplex · Wash Siding',
          prereq(
            'gb-07-volunteers',
            10,
            'Rill withheld trust after glassbone-02; surviving Side Effects volunteers vouch for the clerk instead.',
            'direct_contact',
            { excluded: ['rill-voice-released'] }
          ),
          'The surviving volunteers from the three dispatch branches step forward to vouch for the black car’s clerk.',
          src(OP('07'), 'Arrival', [49, 49]),
          'witness_state'
        ),
      ],
    }
  ),
  scriptLine(
    'gb-v3-three-minutes-of-street',
    'glassbone-visit-3',
    'glassbone',
    10,
    'home_visit',
    'ilse',
    'prism-tactician',
    'The Dead-Letter Office · Blank South Apron',
    prereq(
      'gb-v3-open',
      10,
      'Home visit after glassbone-07; displaced Milk/Higher resident projects transparencies of her three-minute walk.',
      'home_visit'
    ),
    'She asks to keep the alley route — and if shown both working streets, slips the little brown dog into the back alley where he waits in the rain as the outdoor screen.',
    src(HOME, 'After Damages · Three minutes of street', [35, 42])
  ),

  // -------------------------------------------------------------------------
  // Mission 8 · The address on the back (Day 11)
  // -------------------------------------------------------------------------
  scriptLine(
    'gb-08-brief-tik-skin-map',
    'glassbone-08',
    'glassbone',
    11,
    'briefing',
    'tik',
    'pell',
    'The Public Baths · Outer Apron',
    prereq(
      'gb-08-open',
      11,
      'Day 11; Tik sends a shed-skin map showing the stair behind the shoe lockers; Pell wants the last look off-link.',
      'direct_contact'
    ),
    'It’s how to get out. I can never do it the other way round. — "If I leave the line now I can’t take you with me." — I’ll stay until the stair.',
    src(OP('08'), 'The address on the back', [7, 12])
  ),
  scriptLine(
    'gb-08-piano-lessons-card',
    'glassbone-08',
    'glassbone',
    11,
    'field_exchange',
    'pell',
    'prism-tactician',
    'The Public Baths · Underground Freight Office (C3)',
    prereq(
      'gb-08-bell-located',
      11,
      'All four flights lit; Pell enters alone, finds the weight ticket and the Bell turning slowly in black grease.',
      'direct_contact'
    ),
    'What’s on the back of that business card, really? — "A price for piano lessons." — Oh, good. I had a different price.',
    src(BOOK, '8 · The address on the back · The baths, day 11', [101, 106]),
    { trackedAnchors: ['ticket'] }
  ),

  // -------------------------------------------------------------------------
  // Mission 9 · Hand to hand (Day 12, 04:10 -> 04:19)
  // -------------------------------------------------------------------------
  scriptLine(
    'gb-09-brief-duplicate-receipt',
    'glassbone-09',
    'glassbone',
    12,
    'handoff',
    'freight-attendant',
    'pell',
    'Quarry Changing Rooms · Freight Desk (A4)',
    prereq(
      'gb-09-open',
      12,
      'Day 12, 04:10; Prism Gyro-Node lifts the Bell from black grease while Pell requests the duplicate.',
      'direct_contact'
    ),
    'Would you like a receipt? — "I want the duplicate. Give him the receipt." — Which one is he? — "The one who turns away in the photograph."',
    src(OP('09'), 'Hand to hand', [7, 14]),
    { filmTimestamp: '04:10' }
  ),
  scriptLine(
    'gb-09-witness-handover-chitin',
    'glassbone-09',
    'glassbone',
    12,
    'handoff',
    'pell',
    'prism-tactician',
    'Quarry Changing Rooms · Filter Entrance Scale Plate (E4)',
    prereq(
      'gb-09-stalker-receives',
      12,
      '04:19; Bell placed on scale plate and Mantis Stalker’s rear legs settle around the case.',
      'direct_contact'
    ),
    'Can you see that it has it? — "Yes." — Would you say it again, please, with my name?',
    src(OP('09'), 'Second and third', [55, 61]),
    { filmTimestamp: '04:19' }
  ),

  // -------------------------------------------------------------------------
  // Personal Epilogue · After the Fracture
  // -------------------------------------------------------------------------
  scriptLine(
    'gb-epilogue-piano-lesson',
    'the-fracture-last-lift',
    'glassbone',
    'post-fracture',
    'epilogue',
    'pell',
    'prism-tactician',
    'New Orbital Dispatch Office · Floor Keyboard',
    prereq(
      'gb-post-fracture',
      'post-fracture',
      'After the Fracture; whichever half of the hospital stayed behind sends a keyboard teacher across the gap.',
      'direct_contact'
    ),
    'Pell switches off the collective link, gets the departure chime wrong twice, and plays it right on the third try — at the exact lesson price you remember.',
    src(BOOK, 'After the Fracture', [121, 127]),
    { trackedAnchors: ['tenPassengerOutcomes'] }
  ),
]);
