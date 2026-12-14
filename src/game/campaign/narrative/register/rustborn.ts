/**
 * Rustborn Nomads ("House on Wheels") campaign script register:
 * 9 missions, 3 Rolling Garage home visits, conditional variants, and closing epilogue (Issue #327).
 */

import { prereq, scriptLine, scriptVariant, src, type ScriptEntry } from '../types.js';

const BOOK = 'docs/campaign/rustborn.md';
const HOME = 'docs/campaign/operations/rustborn/home.md';
const OP = (nn: string) => `docs/campaign/operations/rustborn/${nn}.md`;

export const RUSTBORN_SCRIPT_ENTRIES: readonly ScriptEntry[] = Object.freeze([
  // -------------------------------------------------------------------------
  // Mission 1 · Cash on collection (Day 1) + Home Visit 1
  // -------------------------------------------------------------------------
  scriptLine(
    'rb-01-brief-two-features',
    'rustborn-01',
    'rustborn',
    1,
    'briefing',
    'aunt-coil',
    'scrapjack',
    'Rustbasin Gulch · Garage & Diff Housing',
    prereq(
      'rb-01-open',
      1,
      'Day 1 just before the Nine surfaces; grease-ringed 31 kg pickup slip appears under the wiper.',
      'direct_contact'
    ),
    'You’ve got that noise again. — "I’ve got it written down as a feature." — Good. You’ve got two features.',
    src(OP('01'), 'Cash on collection', [7, 12])
  ),
  scriptLine(
    'rb-01-nine-stop-front-seat',
    'rustborn-01',
    'rustborn',
    1,
    'handoff',
    'aunt-coil',
    'nine-driver',
    'Rustbasin Gulch · Number Nine Tram Stop (D1)',
    prereq(
      'rb-01-reached-stop',
      1,
      'Repaired Technical reaches the Nine as four other armies take rubbings of the ticket.',
      'direct_contact'
    ),
    'Thirty-one kilos. We’ll put it on the front seat. — "Everybody says that the first time."',
    src(BOOK, '1 · Cash on collection · Rustbasin Gulch, day 1', [23, 26]),
    { trackedAnchors: ['ticket'] }
  ),
  scriptLine(
    'rb-v1-mile-of-teeth',
    'rustborn-visit-1',
    'rustborn',
    1,
    'home_visit',
    'aunt-coil',
    'scrapjack',
    'The Rolling Garage · Roadside Cement Animal Park',
    prereq(
      'rb-v1-open',
      1,
      'Home visit after rustborn-01; cement alligator in a straw hat has swallowed the garage keys.',
      'home_visit'
    ),
    'Three brass teeth open room for the tow hook to pull the garage keys and souvenir ticket roll; four teeth let the whole car inside to find the metal house key tag from before the kitchen.',
    src(HOME, 'After Cash on collection · The mile of teeth', [13, 20])
  ),

  // -------------------------------------------------------------------------
  // Mission 2 · Roadside attractions (Day 2)
  // -------------------------------------------------------------------------
  scriptLine(
    'rb-02-turnout-and-pie-tin',
    'rustborn-02',
    'rustborn',
    2,
    'field_exchange',
    'sunday',
    'scrapjack',
    'Nomad Badlands · Volcanic Chimney Turnout',
    prereq(
      'rb-02-open',
      2,
      'Day 2; toll company claims the town sign while the white front crosses the western ridge.',
      'direct_contact'
    ),
    'Sunday sends an empty pie tin rolling down the line — family shorthand for "come home hungry" — alongside a diagram of the bolt that holds her to the road: there is no bolt.',
    src(BOOK, '2 · Roadside attractions · Nomad Badlands, day 2', [33, 35]),
    {
      variants: [
        scriptVariant(
          'rb-02-cutout-photo-kept',
          'cutout-print-kept',
          'sunday',
          'scrapjack',
          'Nomad Badlands · Scenic Lookout Cutout',
          prereq(
            'rb-02-photo-kept',
            2,
            'Kept the cloud-shadow lookout photo instead of giving it to the pleasure coach.',
            'direct_contact',
            { required: ['rb-02-photo-kept'] }
          ),
          'Written on the back of the print in Sunday’s hand: "You see the little piece of fence? I made that."',
          src(OP('02'), 'Side street · Your head here', [35, 35]),
          'local_choice'
        ),
      ],
    }
  ),

  // -------------------------------------------------------------------------
  // Mission 3 · Everything goes (Day 3 · Shared with ironbloom-03)
  // -------------------------------------------------------------------------
  scriptLine(
    'rb-03-brief-vacant-pen-drawer',
    'rustborn-03',
    'rustborn',
    3,
    'briefing',
    'aunt-coil',
    'tack',
    'Acid Bridgehead · South Loop & Scales',
    prereq(
      'rb-03-open',
      3,
      'Day 3; Coil bought clearance rights to a "vacant" yard while Tack stands behind the scales.',
      'direct_contact'
    ),
    'The word he used was vacant. — "I could hear you signing." — You don’t count. You could fit in the little drawer where he keeps his pens.',
    src(OP('03'), 'Everything goes', [5, 10]),
    {
      trackedAnchors: ['spareRing'],
      variants: [
        scriptVariant(
          'rb-03-piano-chord-refund',
          'piano-rescued-honest-scale',
          'bast',
          'scrapjack',
          'Acid Bridgehead · Weigh Office (C1)',
          prereq(
            'rb-03-piano-saved',
            3,
            'Rig backed the piano under the bridge while a Gunner held the scale pedal, exposing phantom weight tolls.',
            'direct_contact',
            { required: ['rb-03-piano-saved'] }
          ),
          'A chord on the weighing stamp convinces clerk Bast to open the honest ledger, refunding phantom bridge tolls and lending Ironbloom one free turn of the magnet.',
          src(OP('03'), 'Side street · Somebody is playing our weight', [35, 39]),
          'local_choice'
        ),
      ],
    }
  ),

  // -------------------------------------------------------------------------
  // Mission 4 · The free span (Day 5 · Shared with aurelia-04) + Home Visit 2
  // -------------------------------------------------------------------------
  scriptLine(
    'rb-04-brief-original-kite',
    'rustborn-04',
    'rustborn',
    5,
    'briefing',
    'aunt-coil',
    'scrapjack',
    'Harbor Exchange · Lower Fish-Port Free Span',
    prereq(
      'rb-04-open',
      5,
      'Day 5; Aurelia moves on the mobile deed office while Sunday runs beneath the commercial causeway.',
      'direct_contact'
    ),
    'They can have the office. The office has a copy of the original deed. — "We don’t?" — We have the original original. It used to be a very good kite.',
    src(OP('04'), 'The free span', [7, 12]),
    {
      trackedAnchors: ['officePrint'],
      variants: [
        scriptVariant(
          'rb-04-early-one-coin-roll',
          'marigold-saucer-delivered',
          'sunday',
          'scrapjack',
          'Harbor Exchange · Printer Balcony & Free Exit',
          prereq(
            'rb-04-wet-roll',
            5,
            'Delivered a cold-room saucer for the clerk’s marigolds to take the waste end of the print roll.',
            'direct_contact',
            { required: ['rb-04-early-coin'] }
          ),
          'The wet last page prints the road’s original purchase price — one coin — and Sunday puts a matching coin under your tongue.',
          src(OP('04'), 'Side street · A tune on a printing press', [37, 40]),
          'local_choice'
        ),
      ],
    }
  ),
  scriptLine(
    'rb-04-sunday-roll-fast',
    'rustborn-04',
    'rustborn',
    5,
    'field_exchange',
    'sunday',
    'scrapjack',
    'Harbor Exchange · Far Bank Kitchen Door (E1)',
    prereq(
      'rb-04-town-escaped',
      5,
      'All three house lots clear the free span before high tide; Sunday takes the door chain off.',
      'direct_contact'
    ),
    'You know why I keep rolling? — "Repossession." — That’s why I roll fast.',
    src(BOOK, '4 · The free span · The harbor exchange, day 5', [59, 64])
  ),
  scriptLine(
    'rb-v2-legal-tender-photo',
    'rustborn-visit-2',
    'rustborn',
    5,
    'home_visit',
    'sunday',
    'scrapjack',
    'The Rolling Garage · Frontage Road Photo Strip',
    prereq(
      'rb-v2-open',
      5,
      'Home visit after rustborn-04; photographer needs a stationary picture of Sunday to qualify for lower building rates.',
      'home_visit'
    ),
    'Turning the backdrop curtain to show the painted garden fence makes Sunday slow of her own accord; a sharp print wins the stationary rate while a blur goes to the Spin Salon.',
    src(HOME, 'After The free span · Legal tender', [23, 30])
  ),

  // -------------------------------------------------------------------------
  // Mission 5 · The thing under the floor (Day 6)
  // -------------------------------------------------------------------------
  scriptLine(
    'rb-05-brief-sell-me',
    'rustborn-05',
    'rustborn',
    6,
    'briefing',
    'aunt-coil',
    'sunday',
    'Caravan Wastes · Cracked Linoleum Floor Chart',
    prereq(
      'rb-05-open',
      6,
      'Day 6; Sunday pulls back the linoleum to expose 83 years of road-shaken pencil traces and one clean square.',
      'direct_contact'
    ),
    'Show that to the Exchange and we can buy the house back. — "Dear, I’d appreciate being in the room when you sell me."',
    src(OP('05'), 'The thing under the floor', [7, 10])
  ),
  scriptLine(
    'rb-05-kite-fence-memory',
    'rustborn-05',
    'rustborn',
    6,
    'field_exchange',
    'sunday',
    'scrapjack',
    'Caravan Wastes · Far Oasis Skunkworks (E2)',
    prereq(
      'rb-05-oasis-exposed',
      6,
      'Pencil survey exposed in the Skunkworks; the original Kite trial ditch matches Sunday’s front garden.',
      'direct_contact'
    ),
    'That fence is where I stood. Just there, on the outside. You could smell the grass for about a minute after they took it away.',
    src(OP('05'), 'The second move', [47, 48])
  ),

  // -------------------------------------------------------------------------
  // Mission 6 · A house call (Day 8 · Shared with aurelia-06)
  // -------------------------------------------------------------------------
  scriptLine(
    'rb-06-brief-space-for-his-foot',
    'rustborn-06',
    'rustborn',
    8,
    'briefing',
    'sunday',
    'aunt-coil',
    'Terrace Mesa · Backward Swing Film Projection',
    prereq(
      'rb-06-open',
      8,
      'Day 8; Sunday runs the Kite swing film backward to prove a clean ditch stops neighboring ground from lifting.',
      'direct_contact'
    ),
    'You can see his foot. The man in the garden. He had to take his foot out of the way. — "And?" — There was a space to put it in.',
    src(OP('06'), 'A house call', [7, 12])
  ),

  // -------------------------------------------------------------------------
  // Mission 7 · No fixed address (Day 10) + Home Visit 3
  // -------------------------------------------------------------------------
  scriptLine(
    'rb-07-brief-thirty-on-the-flat',
    'rustborn-07',
    'rustborn',
    10,
    'briefing',
    'registry-clerk',
    'sunday',
    'Fivefold Estuary · Customs Island Registry (C3)',
    prereq(
      'rb-07-open',
      10,
      'Day 10 after Pentad hearing; Glassbone’s lift queue lists Sunday as unsigned cargo with a cocktail-glass fragile mark.',
      'direct_contact'
    ),
    'Have you been at your present address more than one year? — "Eighty-three." — Reason for leaving? — "My present address does about thirty on the flat."',
    src(OP('07'), 'No fixed address', [7, 14]),
    {
      trackedAnchors: ['officePrint'],
      variants: [
        scriptVariant(
          'rb-07-street-custom-name',
          'salvaged-type-brought',
          'registry-clerk',
          'scrapjack',
          'Fivefold Estuary · Composing Stone (C3)',
          prereq(
            'rb-07-type-set',
            10,
            'Brought salvaged letters from fish camp, lighthouse, and depot to compose a street name.',
            'direct_contact',
            { required: ['rb-07-custom-street'] }
          ),
          'The clerk inks the salvaged storefronts’ type onto the deed certificate (NO END / END INN), setting the address on all future Kite mail.',
          src(OP('07'), 'Side street · Street names', [44, 47]),
          'local_choice'
        ),
        scriptVariant(
          'rb-07-street-default-route04',
          'no-type-brought',
          'registry-clerk',
          'scrapjack',
          'Fivefold Estuary · Composing Stone (C3)',
          prereq(
            'rb-07-default-route',
            10,
            'No salvaged storefront letters brought; clerk issues the company road name Route 04.',
            'direct_contact',
            { excluded: ['rb-07-custom-street'] }
          ),
          'Without salvaged type, the clerk stamps the road’s company designation: Route 04.',
          src(OP('07'), 'Side street · Street names', [46, 46]),
          'local_choice'
        ),
      ],
    }
  ),
  scriptLine(
    'rb-v3-first-delivery-coil-gone',
    'rustborn-visit-3',
    'rustborn',
    10,
    'home_visit',
    'scrapjack',
    'sunday',
    'The Rolling Garage · Newly Minted Street & Empty Axle Sheet',
    prereq(
      'rb-v3-open',
      10,
      'Home visit after rustborn-07; first numbered street mail arrives while Aunt Coil quietly disappears with the axle sheet.',
      'home_visit'
    ),
    'Whether the convoy waits for the slow house or a debt collector signs for a hundredweight of burnt sugar, Coil is missing when you return — the axle sheet rolled tight around an empty space.',
    src(HOME, 'After No fixed address · The first delivery', [33, 42])
  ),

  // -------------------------------------------------------------------------
  // Mission 8 · School's out (Day 11)
  // -------------------------------------------------------------------------
  scriptLine(
    'rb-08-brief-bell-rope',
    'rustborn-08',
    'rustborn',
    11,
    'briefing',
    'sunday',
    'scrapjack',
    'The Uphill Lane · School Tunnel & Nine Tractor Gauges',
    prereq(
      'rb-08-open',
      11,
      'Day 11; Coil steers the runaway nine-tractor school downhill toward the money house with the bell rope tied to her wrist.',
      'direct_contact'
    ),
    'Tell me who’s got the wheel. — "She’s got the bell rope tied to her wrist." — Oh, honey. You’d better get out in front of her.',
    src(OP('08'), 'School’s out', [7, 12]),
    {
      trackedAnchors: ['tractorCount'],
      variants: [
        scriptVariant(
          'rb-08-absent-class-mechanics',
          'absent-class-matched',
          'aunt-coil',
          'scrapjack',
          'The Uphill Lane · Climbing Turnouts',
          prereq(
            'rb-08-mechanics-woken',
            11,
            'Crossing guard matched show-and-tell voices on the blackboard to wake sleeping mechanics.',
            'direct_contact',
            { required: ['rb-08-mechanics-woken'] }
          ),
          'Each matched pupil’s mechanic rolls out of bed to mend a lost tractor axle, extending tomorrow’s crossing window by six seconds per extra tractor.',
          src(OP('08'), 'Side street · The absent class', [39, 43]),
          'local_choice'
        ),
      ],
    }
  ),

  // -------------------------------------------------------------------------
  // Mission 9 · On the front seat (Day 12, 04:31 -> 04:46)
  // -------------------------------------------------------------------------
  scriptLine(
    'rb-09-brief-you-go-on-floor',
    'rustborn-09',
    'rustborn',
    12,
    'handoff',
    'aunt-coil',
    'sunday',
    'The Mine Road · Schoolmaster’s Chair & Mine Plate (A5)',
    prereq(
      'rb-09-open',
      12,
      'Day 12, 04:31; Coil pilots the descending school by joysticks while the Technical takes the Bell from Chitin’s Mantis Stalker.',
      'direct_contact'
    ),
    'I did say we’d put it on the front seat. — "The child goes in the back. You go on the floor." — It’s a singularity. — "You go on the floor."',
    src(OP('09'), 'On the front seat', [7, 14]),
    {
      filmTimestamp: '04:31',
      trackedAnchors: ['tractorCount'],
      variants: [
        scriptVariant(
          'rb-09-pigeon-bus-lighthouse',
          'pigeon-bus-delivered',
          'scrapjack',
          'sunday',
          'The Mine Road · Lookout & Emergency Tow Berth',
          prereq(
            'rb-09-pigeon-delivered',
            12,
            'Gave homing pigeon Bus a windshield ride to the lookout before taking Bell custody.',
            'direct_contact',
            { required: ['rb-09-pigeon-bus'] }
          ),
          'Pigeon Bus flies the letter across to the lighthouse, lighting an emergency tow berth halfway down the broken road.',
          src(OP('09'), 'A place on the running board', [39, 41]),
          'local_choice'
        ),
      ],
    }
  ),
  scriptLine(
    'rb-09-handoff-curtains',
    'rustborn-09',
    'rustborn',
    12,
    'handoff',
    'sunday',
    'scrapjack',
    'The Mine Road · Tide Plate (A1, 04:46)',
    prereq(
      'rb-09-skimmer-alongside',
      12,
      '04:46; Aurelia’s gold Valkyrie Skimmer draws alongside at the waterline reflecting Sunday’s curtains.',
      'direct_contact'
    ),
    'Bet you a tire that’s the first time that thing’s had curtains.',
    src(BOOK, '9 · On the front seat · The mine road, day 12', [121, 124]),
    { filmTimestamp: '04:46' }
  ),

  // -------------------------------------------------------------------------
  // Personal Epilogue · After the Fracture
  // -------------------------------------------------------------------------
  scriptLine(
    'rb-epilogue-first-knock-84-years',
    'the-fracture-last-lift',
    'rustborn',
    'post-fracture',
    'epilogue',
    'aunt-coil',
    'scrapjack',
    'Orbital Slab Highway · Kite Black Soil & Stopped Kitchen',
    prereq(
      'rb-post-fracture',
      'post-fracture',
      'Near the first anniversary (84 years since Year 0); Kite gardener sends black soil and Sunday’s odometer rolls to zero.',
      'direct_contact'
    ),
    'Coil asks how many potatoes you expect out of a sack of Kite topsoil; Sunday’s odometer turns through a long row of zeroes, the engine shuts off, and for the first time in eighty-four years someone knocks on the front door.',
    src(BOOK, 'After the Fracture', [129, 135]),
    { trackedAnchors: ['tenPassengerOutcomes'] }
  ),
]);
