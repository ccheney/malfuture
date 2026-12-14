/**
 * Aurelia Directorate ("The Return Dividend") campaign script register:
 * 9 missions, 3 Salt Quay Branch home visits, conditional variants, and closing epilogue (Issue #327).
 */

import { prereq, scriptLine, scriptVariant, src, type ScriptEntry } from '../types.js';

const BOOK = 'docs/campaign/aurelia.md';
const HOME = 'docs/campaign/operations/aurelia/home.md';
const OP = (nn: string) => `docs/campaign/operations/aurelia/${nn}.md`;

export const AURELIA_SCRIPT_ENTRIES: readonly ScriptEntry[] = Object.freeze([
  // -------------------------------------------------------------------------
  // Mission 1 · Welcome home (Day 1, 05:17) + Home Visit 1
  // -------------------------------------------------------------------------
  scriptLine(
    'au-01-opening-rain-and-podium',
    'aurelia-01',
    'aurelia',
    1,
    'briefing',
    'june',
    'orbital-director',
    'Sunken Harbor · Parachuted Lectern & Landing Quay',
    prereq(
      'au-01-open',
      1,
      'Day 1 first light; fleet descends to Sunken Harbor after three generations on Kite.',
      'direct_contact'
    ),
    'What’s that on the lens? — "It appears to be falling out of the sky." — Rain. Carry on. — "I think your mouth’s gone in the river. They’re making a nest in the part you speak into."',
    src(OP('01'), 'Welcome home', [7, 12])
  ),
  scriptLine(
    'au-01-soma-sound-like-her',
    'aurelia-01',
    'aurelia',
    1,
    'field_exchange',
    'soma',
    'orbital-director',
    'Sunken Harbor · Sea-Gate Control House (C1, 05:17)',
    prereq(
      'au-01-soma-at-apron',
      1,
      'Shore party rescued and Inspector Soma reaches the sea-gate control house at 05:17.',
      'direct_contact'
    ),
    'You do sound like her. — "Does it matter?" — On some of these locks it does. (At 05:17 the sea gates open, the Nine surfaces, and the final white front begins.)',
    src(OP('01'), 'Ordinary authority', [47, 53]),
    {
      filmTimestamp: '05:17',
      trackedAnchors: ['ticket'],
      variants: [
        scriptVariant(
          'au-01-wide-flag-tour',
          'wide-landing-photo',
          'soma',
          'orbital-director',
          'Sunken Harbor · Submerged Cold Store Basements',
          prereq(
            'au-01-stevedore-tour',
            1,
            'Wide shot included the climbing stevedore, prompting a dockers’ union tour.',
            'allied_vision',
            { required: ['au-01-wide-photo'] }
          ),
          'The dockers’ tour passes six lit submerged basements, introducing the cold-store forewoman who later calls in aurelia-04.',
          src(OP('01'), 'A photograph for the wall', [39, 39]),
          'local_choice'
        ),
      ],
    }
  ),
  scriptLine(
    'au-v1-room-service-gale',
    'aurelia-visit-1',
    'aurelia',
    1,
    'home_visit',
    'june',
    'orbital-director',
    'A Desk with a View · Salt Quay Hotel Lobby',
    prereq(
      'au-v1-open',
      1,
      'Home visit after aurelia-01; four cooked breakfasts arrive on a trolley to test whether eggs run on a planet.',
      'home_visit'
    ),
    'The last plate goes to the green chair sewn with the name GALE; keeping the yolks unbroken unlocks old footage of Gale teaching a chair to climb steps, while a spilled yolk wins a duplicate-signature hotel blotter.',
    src(HOME, 'After Welcome home · Room service', [13, 22])
  ),

  // -------------------------------------------------------------------------
  // Mission 2 · Cost of living (Day 2)
  // -------------------------------------------------------------------------
  scriptLine(
    'au-02-brief-nine-days',
    'aurelia-02',
    'aurelia',
    2,
    'briefing',
    'fen',
    'june',
    'Helios Commons · Sunwell Glasshouses',
    prereq(
      'au-02-open',
      2,
      'Day 2; child’s translucent hand emerges from a seedling leaf during June’s shareholder tour.',
      'direct_contact'
    ),
    'Right. Hands back in the pots. We talked about what can happen to fingers out in the sun. — "How long till they can leave?" — There’s nine days in them yet.',
    src(OP('02'), 'Cost of living', [7, 12])
  ),

  // -------------------------------------------------------------------------
  // Mission 3 · The second column (Day 4 · Shared with chitin-03)
  // -------------------------------------------------------------------------
  scriptLine(
    'au-03-driver-open-mic',
    'aurelia-03',
    'aurelia',
    4,
    'field_exchange',
    'june',
    'orbital-director',
    'Vitrix Basin · Nursery Reserve Scales & Last Stop',
    prereq(
      'au-03-open',
      4,
      'Day 4; company refinery convoy strips crystal beds while Chitin carries small living bundles out of its path.',
      'allied_vision'
    ),
    'June opens a second account column ("Passengers, number uncertain") as the last harvester driver parks sideways: "You want me out of the way it would help if you’d tell me which way out of the way is. There’s people on both sides of the car."',
    src(OP('03'), 'The inventory changes', [39, 47]),
    {
      variants: [
        scriptVariant(
          'au-03-early-recall-intact',
          'early-convoy-recall',
          'june',
          'orbital-director',
          'Vitrix Basin · Reserve Scales (B3)',
          prereq(
            'au-03-recalled',
            4,
            'Sixth reserve cell filled via flooded-yard liners and convoy recalled early.',
            'direct_contact',
            { required: ['au-03-early-recall'] }
          ),
          'The recall brings the convoy back before the final loading turn, leaving the last green nursery fan standing intact.',
          src(OP('03'), 'The inventory changes', [41, 41]),
          'local_choice'
        ),
      ],
    }
  ),

  // -------------------------------------------------------------------------
  // Mission 4 · High water mark (Day 5 · Shared with rustborn-04) + Home Visit 2
  // -------------------------------------------------------------------------
  scriptLine(
    'au-04-brief-road-leaving-now',
    'aurelia-04',
    'aurelia',
    5,
    'briefing',
    'orris',
    'june',
    'The Harbor Exchange · Commercial Causeway',
    prereq(
      'au-04-open',
      5,
      'Day 5; Aunt Coil sold Aurelia sole use of a toll road while Sunday is still rolling on it.',
      'direct_contact'
    ),
    'We bought sole use. Tell the inhabitants to clear the road. — "They say that’s the road leaving now." — Under whose authority? — "I had the greatest difficulty getting them to stop laughing."',
    src(OP('04'), 'High water mark', [5, 12]),
    {
      trackedAnchors: ['officePrint'],
      variants: [
        scriptVariant(
          'au-04-cold-store-drain-photo',
          'cold-store-cheeses-saved',
          'june',
          'orbital-director',
          'The Harbor Exchange · Cold Rooms (C5)',
          prereq(
            'au-04-drain-photo',
            5,
            'Coupes guided the rolling cheeses into the market; forewoman sends a drain photo proving the white front reached the lock bottom before ONN’s first picture.',
            'direct_contact',
            { required: ['au-04-cold-store-saved'] }
          ),
          'The forewoman’s drain photograph shows the white front reached the lock bottom minutes before the first official picture — evidence for aurelia-08.',
          src(OP('04'), 'Side street · Things we kept cold', [39, 43]),
          'local_choice'
        ),
      ],
    }
  ),
  scriptLine(
    'au-v2-very-big-car',
    'aurelia-visit-2',
    'aurelia',
    5,
    'home_visit',
    'june',
    'sweeper',
    'A Desk with a View · Double-Decker Viaduct Stump',
    prereq(
      'au-v2-open',
      5,
      'Home visit after aurelia-04 & Night Service broadcast; June takes the ceremonial limousine to rescue the viaduct sweeper.',
      'home_visit'
    ),
    'Two airport tractors unroll good carpet over the grating so the limousine can reach the stranded sweeper; its long wire brush scores the rear window.',
    src(HOME, 'After High water mark · The very big car', [25, 34])
  ),

  // -------------------------------------------------------------------------
  // Mission 5 · Risk pool (Day 7)
  // -------------------------------------------------------------------------
  scriptLine(
    'au-05-brief-bike-racks',
    'aurelia-05',
    'aurelia',
    7,
    'briefing',
    'orris',
    'june',
    'Pentad Ringline · Raised Pentagon Switch Floor',
    prereq(
      'au-05-open',
      7,
      'Day 7; white front overtakes five commuter trains approaching two safe platforms.',
      'allied_vision'
    ),
    'Blue platform for the insured. Amber for people covered on a household policy. — "There’s people hanging off the side of that one." — Those are the bike racks. — "I can see the racks."',
    src(OP('05'), 'Risk pool', [7, 14]),
    {
      variants: [
        scriptVariant(
          'au-05-both-colors-all-way-in',
          'luggage-lift-converted',
          'dispatch',
          'orbital-director',
          'Pentad Ringline · Unlisted Fifth Train Berth',
          prereq(
            'au-05-fifth-boarded',
            7,
            'Garden benches pinned the baggage rack or hotel lift converted for the unlisted fifth train.',
            'direct_contact',
            { required: ['au-05-unlisted-converted'] }
          ),
          'Both colors, please. All the way in. (Orris meets the fifth train at the dock with a screwdriver and bills you six hours for widening the doors.)',
          src(OP('05'), 'A piece of luggage', [59, 69]),
          'local_choice'
        ),
      ],
    }
  ),

  // -------------------------------------------------------------------------
  // Mission 6 · An independent survey (Day 8 · Shared with rustborn-06)
  // -------------------------------------------------------------------------
  scriptLine(
    'au-06-brief-see-through-clouds',
    'aurelia-06',
    'aurelia',
    8,
    'briefing',
    'onn-bureau-chief',
    'june',
    'Terrace Mesa · Catch Terrace & Claims Survey Feed',
    prereq(
      'au-06-open',
      8,
      'Day 8; claims office painted over unregistered launch squares as bare earth before Starshield flight.',
      'direct_contact'
    ),
    'We have the complete surface survey from the claims office. — "Weren’t there any clouds?" — I’m sure there were. — "You can see through them." — We’ll have the artist put them back.',
    src(OP('06'), 'An independent survey', [7, 16])
  ),

  // -------------------------------------------------------------------------
  // Mission 7 · The draw (Day 10) + Home Visit 3
  // -------------------------------------------------------------------------
  scriptLine(
    'au-07-brief-six-hundred-tickets',
    'aurelia-07',
    'aurelia',
    10,
    'briefing',
    'june',
    'orris',
    'Helios Commons · Sundial & Kite Grand Hotel Menu',
    prereq(
      'au-07-open',
      10,
      'Day 10; Orris descends with a hotel menu torn into 600 lottery tickets while the Spire builds for a Pentad seat.',
      'direct_contact'
    ),
    'You’ll have to mix them up a bit better than that. All the expensive ones are at the top. — "Would you like to do it?" — Yes. Yes, I would.',
    src(OP('07'), 'The draw', [7, 12]),
    { trackedAnchors: ['ticket'] }
  ),
  scriptLine(
    'au-v3-night-audit-chair',
    'aurelia-visit-3',
    'aurelia',
    10,
    'home_visit',
    'june',
    'orbital-director',
    'A Desk with a View · Dry Alley & Reception Desk',
    prereq(
      'au-v3-open',
      10,
      'Home visit after aurelia-07; two young Kite minds (Day and Night) share one passport body and want to come downstairs.',
      'home_visit'
    ),
    'Director Gale’s felt chair offers its brass nameplate after eighty-three years of practicing her signature; accept for two small gold shapes in the window, or decline so June folds a smiling paper visitor pass.',
    src(HOME, 'After The draw · Night audit', [37, 43])
  ),

  // -------------------------------------------------------------------------
  // Mission 8 · Going concern (Day 11)
  // -------------------------------------------------------------------------
  scriptLine(
    'au-08-brief-borrow-face',
    'aurelia-08',
    'aurelia',
    11,
    'briefing',
    'june',
    'orbital-director',
    'Descent Yards · Officers’ Table',
    prereq(
      'au-08-open',
      11,
      'Day 11; remaining officers pledge their gold faceplates to stop company receivers stripping the nursery cradles.',
      'direct_contact'
    ),
    'Can I have half an hour with mine? I need to go into an office where they’ve never seen me without it.',
    src(OP('08'), 'Going concern', [7, 8])
  ),
  scriptLine(
    'au-08-act-of-nature',
    'aurelia-08',
    'aurelia',
    11,
    'field_exchange',
    'orris',
    'orbital-director',
    'Descent Yards · Relay Roof Cancellation Desk',
    prereq(
      'au-08-both-offices-held',
      11,
      'Fleet Allocations and Office of Record taken intact, revealing the Director’s own Day 1 sea-gate order countersigned by Orris.',
      'direct_contact'
    ),
    'I can still make this an act of nature. — "Will the weather be allowed to see the report?" (You broadcast June’s 05:17 photograph with the original order; the board reclaims your grandmother’s inherited voice.)',
    src(OP('08'), 'Ground hold', [45, 49]),
    {
      variants: [
        scriptVariant(
          'au-08-attach-cold-store-plate',
          'cold-store-plate-available',
          'june',
          'orbital-director',
          'Descent Yards · Broadcast Terminal',
          prereq(
            'au-08-plate-attached',
            11,
            'Player recovered the cold-store forewoman’s drain photograph in aurelia-04.',
            'direct_contact',
            { required: ['au-04-cold-store-saved'] }
          ),
          'You attach the cold-store drain plate alongside June’s 05:17 sea-gate photograph before sending the packet to every terminal on Vesper.',
          src(OP('08'), 'Ground hold', [49, 49]),
          'local_choice'
        ),
      ],
    }
  ),

  // -------------------------------------------------------------------------
  // Mission 9 · Eleven seconds of gold (Day 12, 04:46 -> 04:55)
  // -------------------------------------------------------------------------
  scriptLine(
    'au-09-brief-truck-with-chair',
    'aurelia-09',
    'aurelia',
    12,
    'handoff',
    'harbor-control',
    'june',
    'The Public Pier · Road End Exchange Plate (E4)',
    prereq(
      'au-09-open',
      12,
      'Day 12, 04:46; Rustborn Technical brings the Bell down the broken mine road to the tide plate.',
      'direct_contact'
    ),
    'There’s some misunderstanding about what we’ve got here for you. You keep asking me how many passengers. I’m looking at a truck with a chair on it. — "Stay on the line. You might be able to see us from there."',
    src(OP('09'), 'Eleven seconds of gold', [5, 8]),
    {
      filmTimestamp: '04:46',
      variants: [
        scriptVariant(
          'au-09-dock-bird-where',
          'lectern-plaque-recovered',
          'harbor-control',
          'june',
          'The Public Pier · Lectern Birdhouse',
          prereq(
            'au-09-plaque-found',
            12,
            'Recovered the Day 1 lectern’s brass plaque from the flooded hotel banquet room.',
            'allied_vision',
            { required: ['au-09-lectern-plaque'] }
          ),
          'Whenever both gold domes come into phase, the little metal head leans out of the lectern birdhouse and says "where."',
          src(OP('09'), 'Side street · The first words', [33, 36]),
          'local_choice'
        ),
      ],
    }
  ),
  scriptLine(
    'au-09-handoff-no-windows',
    'aurelia-09',
    'aurelia',
    12,
    'handoff',
    'orris',
    'june',
    'The Public Pier · Striker Plate (A3, 04:55)',
    prereq(
      'au-09-bell-passed-to-striker',
      12,
      '04:55; Valkyrie Skimmer crosses under eleven seconds of gold dome light and hands the Bell to Ironbloom’s K-9 Striker.',
      'direct_contact'
    ),
    'If it works, you can have my office. — "It has no windows."',
    src(BOOK, '9 · Eleven seconds of gold · The public pier, day 12', [119, 124]),
    { filmTimestamp: '04:55' }
  ),

  // -------------------------------------------------------------------------
  // Personal Epilogue · After the Fracture
  // -------------------------------------------------------------------------
  scriptLine(
    'au-epilogue-loss-of-one-planet',
    'the-fracture-last-lift',
    'aurelia',
    'post-fracture',
    'epilogue',
    'orris',
    'june',
    'Orbital Slab Claims Office · Room with Painted Horizon',
    prereq(
      'au-post-fracture',
      'post-fracture',
      'After the Fracture; Orris calls from a public booth on Kite to file an insurance claim for one lost planet.',
      'public_frequency'
    ),
    'First Director Orris calls from a public booth on Kite to file a claim for the loss of one planet; June reaches the box for the owner’s name and spends the afternoon on the line.',
    src(BOOK, 'After the Fracture', [129, 135]),
    { trackedAnchors: ['tenPassengerOutcomes'] }
  ),
]);
