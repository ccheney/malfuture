/**
 * Chitin Covenant ("A Private Sunrise") campaign script register:
 * 9 missions, 3 Little Things home visits, conditional variants, and closing epilogue (Issue #327).
 */

import { prereq, scriptLine, scriptVariant, src, type ScriptEntry } from '../types.js';

const BOOK = 'docs/campaign/chitin.md';
const HOME = 'docs/campaign/operations/chitin/home.md';
const OP = (nn: string) => `docs/campaign/operations/chitin/${nn}.md`;

export const CHITIN_SCRIPT_ENTRIES: readonly ScriptEntry[] = Object.freeze([
  // -------------------------------------------------------------------------
  // Mission 1 · The bitter patch (Day 1) + Home Visit 1
  // -------------------------------------------------------------------------
  scriptLine(
    'ch-01-opening-get-out',
    'chitin-01',
    'chitin',
    1,
    'briefing',
    'tik',
    'swarm-oracle',
    'Twin Seep Caldera · Six Mouths & Warm Beds',
    prereq(
      'ch-01-open',
      1,
      'Day 1 opening; one young Mantis closes her mouth, bites off her extra chin legs, and speaks in the singular.',
      'direct_contact'
    ),
    'Will you please get out of my room? — "I think there’s a hole." — Where? — "Where I am when you come looking."',
    src(OP('01'), 'The bitter patch', [9, 14]),
    {
      variants: [
        scriptVariant(
          'ch-01-fox-moss-crack',
          'old-fox-befriended',
          'swarm-oracle',
          'tik',
          'Twin Seep Caldera · Iridescent Moss & Old Fox',
          prereq(
            'ch-01-fox-led',
            1,
            'Led the feral surveying fox onto iridescent moss without attacking it.',
            'allied_vision',
            { required: ['ch-01-fox-befriended'] }
          ),
          'The moss reveals missing chin-leg prints climbing the cliff; the old fox wanders home and later remembers all six feet in chitin-08.',
          src(OP('01'), 'A game of hiding', [39, 39]),
          'local_choice'
        ),
        scriptVariant(
          'ch-01-fox-attacked',
          'old-fox-chased',
          'swarm-oracle',
          'tik',
          'Twin Seep Caldera · Western Slope',
          prereq('ch-01-fox-hit', 1, 'Attacked the feral surveying fox during the search.', 'allied_vision', {
            required: ['ch-01-fox-chased'],
          }),
          'The orange machine splits to show shiny jointed legs and the fox retreats; the cliff crack stays closed.',
          src(OP('01'), 'A game of hiding', [39, 39]),
          'local_choice'
        ),
      ],
    }
  ),
  scriptLine(
    'ch-v1-egg-in-the-wall',
    'chitin-visit-1',
    'chitin',
    1,
    'home_visit',
    'tik',
    'swarm-oracle',
    'The Place for Little Things · Spoon Pile & East Wall',
    prereq(
      'ch-v1-open',
      1,
      'Home visit after chitin-01; an uphill-rolling mechanical moon passes between two children with the same name.',
      'home_visit'
    ),
    'Trading two small objects through the wall holes brings out the tiny mechanical moon; keep it for a blue shore in Supper, or return it for a nose-shaped star map.',
    src(HOME, 'After The bitter patch · An egg in the wall', [11, 18])
  ),

  // -------------------------------------------------------------------------
  // Mission 2 · Supper (Day 2)
  // -------------------------------------------------------------------------
  scriptLine(
    'ch-02-brief-feed-doors',
    'chitin-02',
    'chitin',
    2,
    'briefing',
    'long-mother',
    'swarm-oracle',
    'The Calving Beds · Tidal Spine',
    prereq(
      'ch-02-open',
      2,
      'Day 2; the Nine’s two bell rings wake deep hunger across every Myriapod Grazer.',
      'direct_contact'
    ),
    'You remember, don’t you, the sound before they opened the feed doors? — "I remember the taste." — This is how they got us to come to the surface. Put something we like on the land side of their mouths.',
    src(OP('02'), 'Supper', [7, 12])
  ),

  // -------------------------------------------------------------------------
  // Mission 3 · Milk teeth (Day 4 · Shared with aurelia-03)
  // -------------------------------------------------------------------------
  scriptLine(
    'ch-03-brief-flags-while-sleeping',
    'chitin-03',
    'chitin',
    4,
    'briefing',
    'tik',
    'swarm-oracle',
    'Vitrix Basin · Lower Green Fans',
    prereq(
      'ch-03-open',
      4,
      'Day 4; Aurelia refinery convoy strips crystal across the outer nursery beds while a gold harvester speaks local dialect.',
      'allied_vision'
    ),
    'They put flags in us. — "I see." — I mean they put them in while we were sleeping.',
    src(OP('03'), 'Milk teeth', [7, 12]),
    {
      variants: [
        scriptVariant(
          'ch-03-reed-stamps-saved',
          'reed-stamps-released',
          'reed',
          'swarm-oracle',
          'Vitrix Basin · Tasting Bar & Wet Stone (D4)',
          prereq(
            'ch-03-stamps-free',
            4,
            'Stopped Scarab on wet stone so Reed’s postage-stamp animals attached to an Aurelia harvester.',
            'allied_vision',
            { required: ['ch-03-stamps-saved'] }
          ),
          'The returning species rides the enemy harvester out of service and later occupies a whole pantry wall at home.',
          src(OP('03'), 'An errand for a taxonomist', [37, 39]),
          'local_choice'
        ),
      ],
    }
  ),

  // -------------------------------------------------------------------------
  // Mission 4 · Forty hooks (Day 5) + Home Visit 2
  // -------------------------------------------------------------------------
  scriptLine(
    'ch-04-brief-interrupt-each-other',
    'chitin-04',
    'chitin',
    5,
    'briefing',
    'long-mother',
    'swarm-oracle',
    'Neon Undercity · Original Mine Entrance & Forty Hooks',
    prereq(
      'ch-04-open',
      5,
      'Day 5; Long Mother reveals the forty original miners’ harnesses, one still wet from Tik’s secret visits.',
      'direct_contact'
    ),
    'We were told there would be no questions of pay until the miners were accounted for. After we came out, the paymaster said he could hear just one miner speaking. We spent the winter learning to interrupt one another.',
    src(OP('04'), 'Forty hooks', [5, 8])
  ),
  scriptLine(
    'ch-v2-carry-this-taste',
    'chitin-visit-2',
    'chitin',
    5,
    'home_visit',
    'swarm-oracle',
    'tik',
    'The Place for Little Things · Dripping Laundry Forecourt',
    prereq(
      'ch-v2-open',
      5,
      'Home visit after chitin-04; sour, sweet, and salty threads address a letter to the sea via the cork postman.',
      'home_visit'
    ),
    'The cork postman reads three wrapped tastes as the address of water — pool, north mine brine barrel, or the pond pretending to be the sea.',
    src(HOME, 'After Forty hooks · Please carry this taste', [21, 29])
  ),

  // -------------------------------------------------------------------------
  // Mission 5 · A body for the journey (Day 7)
  // -------------------------------------------------------------------------
  scriptLine(
    'ch-05-brief-hollow-of-one-leg',
    'chitin-05',
    'chitin',
    7,
    'briefing',
    'long-mother',
    'tik',
    'The Salt Gardens · Coral Atoll & Sleeping Heart',
    prereq(
      'ch-05-open',
      7,
      'Day 7; Long Mother feeds a vast vessel body through three molts to carry the whole Covenant.',
      'direct_contact'
    ),
    'When your mother was small, I could hold her in the hollow of one leg. I kept the leg when I grew out of it. You live there, a little way up the arm from the library. — "What did you do when she wanted to leave?"',
    src(OP('05'), 'A body for the journey', [7, 10])
  ),
  scriptLine(
    'ch-05-nestmate-antenna-and-tik',
    'chitin-05',
    'chitin',
    7,
    'field_exchange',
    'chitin-nestmate',
    'swarm-oracle',
    'The Salt Gardens · Synapse Cathedral & Awakened Eye',
    prereq(
      'ch-05-first-morph',
      7,
      'First Mantis morphs into a Bile Ravager retaining its bent antenna; later the awakened great body frightens Tik.',
      'direct_contact'
    ),
    'Do that thing where the end curls up. — Oh, thank God.',
    src(OP('05'), 'What can be worn twice', [45, 50]),
    {
      variants: [
        scriptVariant(
          'ch-05-tik-hold-the-end',
          'stalker-steps-back-from-tik',
          'tik',
          'swarm-oracle',
          'The Salt Gardens · Rim of the Heart',
          prereq(
            'ch-05-eye-opens',
            7,
            'Player moves the nearest Stalker back so Tik’s single voice can be heard above the chorus.',
            'direct_contact',
            { required: ['ch-05-body-awake'] }
          ),
          'Could I stay out here and hold the end?',
          src(OP('05'), 'When the eye opens', [57, 57]),
          'witness_state'
        ),
      ],
    }
  ),

  // -------------------------------------------------------------------------
  // Mission 6 · The weight of a ship (Day 8 · Shared with ironbloom-06)
  // -------------------------------------------------------------------------
  scriptLine(
    'ch-06-brief-scale-camera',
    'chitin-06',
    'chitin',
    8,
    'briefing',
    'chitin-keeper',
    'swarm-oracle',
    'Slag Delta · South Fish Market & Scale Camera',
    prereq(
      'ch-06-open',
      8,
      'Day 8; upside-down south scale camera beneath the fish market as northern quarry weights shift.',
      'direct_contact'
    ),
    'We tell them if they can turn it far enough they’ll be able to see who’s standing on the other end.',
    src(OP('06'), 'The weight of a ship', [7, 8]),
    {
      trackedAnchors: ['blueSquare'],
      variants: [
        scriptVariant(
          'ch-06-milk-tooth-paint',
          'all-three-clutches-rescued',
          'chitin-keeper',
          'swarm-oracle',
          'Slag Delta · Nursery Wards',
          prereq(
            'ch-06-three-wards',
            8,
            'All three living clutches rescued in chitin-03 carry milk-tooth paint and wake without touch.',
            'allied_vision',
            { required: ['ch-03-three-clutches'] }
          ),
          'Every child’s birth interval is sung in order; marked wards follow immediately without needing a Weaver Mite’s touch.',
          src(OP('06'), 'The full weight', [43, 53]),
          'local_choice'
        ),
        scriptVariant(
          'ch-06-pipe-interval-missing-bed',
          'two-clutches-rescued',
          'chitin-keeper',
          'swarm-oracle',
          'Slag Delta · Nursery Wards',
          prereq(
            'ch-06-two-wards',
            8,
            'One living bed was lost in chitin-03; keeper plays its birth interval on a pipe.',
            'allied_vision',
            { excluded: ['ch-03-three-clutches'] }
          ),
          'The keeper plays the missing bed’s birth interval on a pipe while older workers occupy the third ward.',
          src(OP('06'), 'The full weight', [43, 53]),
          'local_choice'
        ),
      ],
    }
  ),

  // -------------------------------------------------------------------------
  // Mission 7 · A hole in the choir (Day 10) + Home Visit 3
  // -------------------------------------------------------------------------
  scriptLine(
    'ch-07-brief-who-will-you-tell',
    'chitin-07',
    'chitin',
    10,
    'briefing',
    'long-mother',
    'swarm-oracle',
    'The Old Filter Run · Catchment Rim',
    prereq(
      'ch-07-open',
      10,
      'Day 10 after Pentad hearing; Long Mother bars the mine route because the nursery was not placed first.',
      'direct_contact'
    ),
    'I asked for the nursery to be first. — "I heard." — Who will you tell, if we’re last?',
    src(OP('07'), 'A hole in the choir', [7, 12])
  ),
  scriptLine(
    'ch-07-promise-of-the-forty',
    'chitin-07',
    'chitin',
    10,
    'field_exchange',
    'tik',
    'long-mother',
    'The Old Filter Run · Severed Central Bed (C3)',
    prereq(
      'ch-07-link-severed',
      10,
      'Both isolated nests feed a generation independently; Tik enters the first sunrise alone and gives Glassbone the shoe-locker stair.',
      'direct_contact'
    ),
    'We promised one another the way out. — "I’ve just told you the way out."',
    src(BOOK, '7 · A hole in the choir · The old filter run, day 10', [95, 98])
  ),
  scriptLine(
    'ch-v3-unshared-meal',
    'chitin-visit-3',
    'chitin',
    10,
    'home_visit',
    'swarm-oracle',
    'tik',
    'The Place for Little Things · Four Cooking Pots',
    prereq(
      'ch-v3-open',
      10,
      'Home visit after chitin-07 while Long Mother is away; cook for a bad-mannered outlying drone without shared dreams.',
      'home_visit'
    ),
    'Close the cold pot just as the wall-child taps his tin cup and the guest remembers she is his grandmother; miss it and she leaves a two-part drawing of a vast meal on an old leg.',
    src(HOME, 'After A hole in the choir · The unshared meal', [33, 42])
  ),

  // -------------------------------------------------------------------------
  // Mission 8 · What the mouth is for (Day 11)
  // -------------------------------------------------------------------------
  scriptLine(
    'ch-08-brief-as-many-as-dared',
    'chitin-08',
    'chitin',
    11,
    'briefing',
    'long-mother',
    'swarm-oracle',
    'Twin Seep · Deep Entrance & Moving Wall',
    prereq(
      'ch-08-open',
      11,
      'Day 11; Long Mother brings the vast empty body across the caldera filled with as much of herself as she dares lose.',
      'allied_vision'
    ),
    'I’ve brought as many of us as I dared.',
    src(OP('08'), 'What the mouth is for', [7, 8]),
    {
      variants: [
        scriptVariant(
          'ch-08-fox-six-workers',
          'old-fox-befriended',
          'swarm-oracle',
          'tik',
          'Twin Seep · West Gate Clerk Booth (A3)',
          prereq(
            'ch-08-fox-six',
            11,
            'Befriended fox in chitin-01 imitates six Stalkers and wakes six sleeping reserve workers.',
            'allied_vision',
            { required: ['ch-01-fox-befriended'] }
          ),
          'On the third circuit the clerk opens his booth and wakes six real older bodies who remember Tik’s cave as a front door.',
          src(OP('08'), 'The old fox', [27, 29]),
          'local_choice'
        ),
        scriptVariant(
          'ch-08-fox-four-feet',
          'old-fox-chased',
          'swarm-oracle',
          'tik',
          'Twin Seep · West Gate Clerk Booth (A3)',
          prereq(
            'ch-08-fox-four',
            11,
            'Chased fox in chitin-01 only manages four feet; two real Stalkers wait at the booth to finish the tally.',
            'allied_vision',
            { required: ['ch-01-fox-chased'] }
          ),
          'The fox’s wounded walk only counts four feet, so two Stalkers stand beside the booth to wake the reserve.',
          src(OP('08'), 'The old fox', [29, 29]),
          'local_choice'
        ),
      ],
    }
  ),

  // -------------------------------------------------------------------------
  // Mission 9 · The length of a breath (Day 12, 04:19 -> 04:31)
  // -------------------------------------------------------------------------
  scriptLine(
    'ch-09-handoff-we-have-it',
    'chitin-09',
    'chitin',
    12,
    'handoff',
    'pell',
    'swarm-oracle',
    'Under Pentad · Filter Entrance Plate (A3)',
    prereq(
      'ch-09-open',
      12,
      'Day 12, 04:19; Pell delivers the Bell from the quarry changing rooms as Tik eats away green strokes.',
      'direct_contact'
    ),
    'Will somebody say they’ve got it? — "We have it." — Thank you. I’m going to get my friend out of here.',
    src(OP('09'), 'The length of a breath', [7, 12]),
    { filmTimestamp: '04:19' }
  ),
  scriptLine(
    'ch-09-view-good-under-foot',
    'chitin-09',
    'chitin',
    12,
    'handoff',
    'chitin-messenger',
    'swarm-oracle',
    'Under Pentad · Narrow Bridge & Upper Mine Plate (E3)',
    prereq(
      'ch-09-final-crossing',
      12,
      '04:31; Long Mother plants her enormous curled foot to shield the grazing crew as Tik closes the last shared line.',
      'direct_contact'
    ),
    'She wants to know if the view’s good. (Tik closes the chorus; four claws walk the Bell onto the mine ramp plate as a diesel engine turns over above.)',
    src(OP('09'), 'Eat a road', [47, 49]),
    { filmTimestamp: '04:31' }
  ),

  // -------------------------------------------------------------------------
  // Personal Epilogue · After the Fracture
  // -------------------------------------------------------------------------
  scriptLine(
    'ch-epilogue-folded-skin-for-you',
    'the-fracture-last-lift',
    'chitin',
    'post-fracture',
    'epilogue',
    'tik',
    'swarm-oracle',
    'Orbital Brood Nest · Folded Shed-Skin Letter',
    prereq(
      'ch-post-fracture',
      'post-fracture',
      'After the Fracture; shed-skin drawings arrive showing old Nim tapping a cup with young Long Mother, and Tik sitting with the passengers across the gap.',
      'direct_contact'
    ),
    'In the corner, in scratches small enough to miss: "For you." (You fold the letter back up without sharing it with the chorus.)',
    src(BOOK, 'After the Fracture', [123, 129]),
    { trackedAnchors: ['tenPassengerOutcomes'] }
  ),
]);
