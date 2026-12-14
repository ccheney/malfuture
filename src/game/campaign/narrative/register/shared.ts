/**
 * Shared campaign script register: opening film, all three public broadcasts,
 * Day 12 joint white-line docking, the Fracture, all five Last Lift passenger
 * approaches (10 outcomes), and the common Month 11 containment epilogue (Issue #327).
 */

import { prereq, scriptLine, scriptVariant, src, type ScriptEntry } from '../types.js';

const F_README = 'docs/campaign/README.md';
const F_INTERLUDES = 'docs/campaign/interludes.md';
const F_FRACTURE = 'docs/campaign/fracture.md';
const F_LAST_LIFT = 'docs/campaign/operations/last-lift.md';

export const SHARED_SCRIPT_ENTRIES: readonly ScriptEntry[] = Object.freeze([
  // -------------------------------------------------------------------------
  // Opening Film
  // -------------------------------------------------------------------------
  scriptLine(
    'shared-opening-film-baths',
    'opening-film',
    'shared',
    0,
    'opening_film',
    'nine-driver',
    'dispatch',
    'Number Nine Tram · Flooded Municipal Baths Bend',
    prereq('opening-film-start', 0, 'Campaign opening film; no prior campaign knowledge required.', 'opening_film'),
    'Anyone for the baths?',
    src(F_README, 'Opening film', [23, 27]),
    { trackedAnchors: ['ticket'] }
  ),

  // -------------------------------------------------------------------------
  // Broadcast 1: The Missing Note (Before the First Field Order)
  // -------------------------------------------------------------------------
  scriptLine(
    'shared-b1-glove-compartment',
    'broadcast-1-missing-note',
    'shared',
    0,
    'public_broadcast',
    'ticket-seller',
    'glovebox-passenger',
    'Pentad Concourse · Resonator Spire Ticket Booth',
    prereq('b1-pre-day1', 0, 'Plays after opening film, the evening before the Nine surfaces.', 'public_frequency'),
    'Do you occupy a seat? — "I’m occupying his glove compartment." — Then you’ll get an excellent view on the bends.',
    src(F_INTERLUDES, 'The missing note · Before the first field order', [9, 14]),
    { trackedAnchors: ['ticket'] }
  ),
  scriptLine(
    'shared-b1-listen-for-bell',
    'broadcast-1-missing-note',
    'shared',
    0,
    'public_broadcast',
    'salvager-orange-cab',
    'glovebox-passenger',
    'Pentad Concourse · Roof of the Orange Cab',
    prereq(
      'b1-first-resonator',
      0,
      'First Resonator sounds; salvager lifts passenger onto the roof.',
      'public_frequency'
    ),
    'What do I do? — You listen for the Bell. — I thought we lost it. — Well, it wouldn’t be much of a job if we knew where it was.',
    src(F_INTERLUDES, 'The missing note · Before the first field order', [17, 24])
  ),
  scriptLine(
    'shared-b1-different-keys',
    'broadcast-1-missing-note',
    'shared',
    0,
    'public_broadcast',
    'glovebox-passenger',
    'salvager-orange-cab',
    'Pentad Concourse · Platform Queue',
    prereq(
      'b1-second-note',
      0,
      'Second Resonator note ends; crowd hums the missing third note in different keys as a ticket disk drops at dawn.',
      'public_frequency'
    ),
    'What’s it sound like? (The whole platform hums the missing third note in slightly different keys; at dawn a disk of ticket paper falls through the Nine’s floor.)',
    src(F_INTERLUDES, 'The missing note · Before the first field order', [25, 31]),
    { trackedAnchors: ['ticket'] }
  ),

  // -------------------------------------------------------------------------
  // Broadcast 2: Night Service (Between Missions 4 and 5)
  // -------------------------------------------------------------------------
  scriptLine(
    'shared-b2-closed-section',
    'broadcast-2-after-four',
    'shared',
    5,
    'public_broadcast',
    'sweeper',
    'dispatch',
    'Unlit Viaduct Stop · Nine Floors Below Glassbone Routes',
    prereq('b2-after-m4', 5, 'Public call rings into briefing after Mission 4 on Day 5.', 'public_frequency'),
    'It says every twenty minutes. — You’re calling from a closed section. — Where’s the open section? — Can you get up stairs? — Going down’s all right.',
    src(F_INTERLUDES, 'Night Service · Between missions four and five', [37, 48])
  ),
  scriptLine(
    'shared-b2-five-circuit-replies',
    'broadcast-2-after-four',
    'shared',
    5,
    'public_broadcast',
    'dispatch',
    'sweeper',
    'Public Frequency · Five-Faction Night Service Circuit',
    prereq(
      'b2-circuit-open',
      5,
      'All five commands answer on the Night Service circuit; active command hears its own reply first.',
      'public_frequency'
    ),
    'How long has it been out there? — Since the first night.',
    src(F_INTERLUDES, 'Night Service · Between missions four and five', [49, 62]),
    {
      variants: [
        scriptVariant(
          'shared-b2-reply-ironbloom',
          'command-ironbloom',
          'forge-marshal',
          'dispatch',
          'Night Service Circuit (Ironbloom Lead)',
          prereq('b2-lead-ib', 5, 'Active command is Ironbloom Syndicate.', 'public_frequency'),
          'We’re paying the current on that lamp. Who’s driving?',
          src(F_INTERLUDES, 'Night Service · Between missions four and five', [51, 51]),
          'command_perspective'
        ),
        scriptVariant(
          'shared-b2-reply-rustborn',
          'command-rustborn',
          'scrapjack',
          'dispatch',
          'Night Service Circuit (Rustborn Lead)',
          prereq('b2-lead-rb', 5, 'Active command is Rustborn Nomads.', 'public_frequency'),
          'We can put a vehicle under it if the road company takes a check.',
          src(F_INTERLUDES, 'Night Service · Between missions four and five', [53, 53]),
          'command_perspective'
        ),
        scriptVariant(
          'shared-b2-reply-aurelia',
          'command-aurelia',
          'orbital-director',
          'dispatch',
          'Night Service Circuit (Aurelia Lead)',
          prereq('b2-lead-au', 5, 'Active command is Aurelia Directorate.', 'public_frequency'),
          'We took your last one.',
          src(F_INTERLUDES, 'Night Service · Between missions four and five', [55, 55]),
          'command_perspective'
        ),
        scriptVariant(
          'shared-b2-reply-chitin',
          'command-chitin',
          'swarm-oracle',
          'dispatch',
          'Night Service Circuit (Chitin Lead)',
          prereq('b2-lead-ch', 5, 'Active command is Chitin Covenant.', 'public_frequency'),
          'There’s an entrance below. It would have to leave the brush.',
          src(F_INTERLUDES, 'Night Service · Between missions four and five', [57, 57]),
          'command_perspective'
        ),
        scriptVariant(
          'shared-b2-reply-glassbone',
          'command-glassbone',
          'prism-tactician',
          'dispatch',
          'Night Service Circuit (Glassbone Lead)',
          prereq('b2-lead-gb', 5, 'Active command is Glassbone Collective.', 'public_frequency'),
          'How long has it been out there?',
          src(F_INTERLUDES, 'Night Service · Between missions four and five', [59, 59]),
          'command_perspective'
        ),
      ],
    }
  ),
  scriptLine(
    'shared-b2-leave-your-face',
    'broadcast-2-after-four',
    'shared',
    5,
    'public_broadcast',
    'june',
    'sweeper',
    'Public Frequency · Aurelia Office / Viaduct Lamp',
    prereq(
      'b2-june-intervenes',
      5,
      'June answers while Orris sleeps in the other half of their shared faceplate.',
      'public_frequency'
    ),
    'Can you leave the brush? — "Can you leave your face?" — Give me the stop number.',
    src(F_INTERLUDES, 'Night Service · Between missions four and five', [65, 72])
  ),

  // -------------------------------------------------------------------------
  // Broadcast 3: Public Hearing (Day 10 Pentad Vote)
  // -------------------------------------------------------------------------
  scriptLine(
    'shared-b3-how-many-in-sunday',
    'broadcast-3-public-hearing',
    'shared',
    10,
    'public_broadcast',
    'orris',
    'sunday',
    'Pentad Assembly Hall · Public Floor',
    prereq(
      'b3-hearing-open',
      10,
      'Opening exchange at end of Mission 6 / opening of Day 10; breaks up in Aurelia until Stage 3 of Sovereign Spire.',
      'public_frequency'
    ),
    'Madam Mayor, how many people live in Sunday? — In winter or in summer? — Today. — Well, there’s a fellow asleep in the washhouse. He got on at the harbor. I haven’t had the heart to ask if he’s staying.',
    src(F_INTERLUDES, 'Public hearing · The vote in mission seven', [79, 86]),
    {
      variants: [
        scriptVariant(
          'shared-b3-aurelia-signal-break',
          'aurelia-spire-incomplete',
          'orris',
          'sunday',
          'Helios Commons Broadcast Feed',
          prereq(
            'b3-au-break',
            10,
            'In Aurelia, the hearing breaks up until Stage 3 of Sovereign Spire completes in aurelia-07.',
            'public_frequency',
            { required: ['command-aurelia'] }
          ),
          'I have places for six hundred. Tell me how many you want. (Signal breaks up across Helios until the third stage of the Sovereign Spire transmits the surface vote.)',
          src(F_INTERLUDES, 'Public hearing · The vote in mission seven', [77, 87]),
          'command_perspective'
        ),
      ],
    }
  ),
  scriptLine(
    'shared-b3-porcelain-switch-601',
    'broadcast-3-public-hearing',
    'shared',
    10,
    'public_broadcast',
    'sunday',
    'orris',
    'Pentad Assembly Hall · Inside Sunday’s Kitchen Door',
    prereq(
      'b3-switch-demo',
      10,
      'Orris steps into Sunday’s kitchen; porcelain switch couples Helios and Triad pencil marks.',
      'public_frequency'
    ),
    'Set your heel on Helios. Now tap. — Can you swear to forty of them? — No. Can you look me in the eye and tell me what you’ll do with ticket six hundred and one? — "I was going to sit down with whoever had it. I thought it might help if somebody stayed."',
    src(F_INTERLUDES, 'Public hearing · The vote in mission seven', [89, 108]),
    { trackedAnchors: ['ticket'] }
  ),
  scriptLine(
    'shared-b3-very-big-car',
    'broadcast-3-public-hearing',
    'shared',
    10,
    'public_broadcast',
    'sweeper',
    'orris',
    'Pentad Assembly Hall · Glass Exit Doors',
    prereq(
      'b3-post-vote',
      10,
      'After the vote, Orris sees the viaduct sweeper brushing the carpet beside his scuffed ceremonial limousine.',
      'public_frequency'
    ),
    'Somebody sent a very big car.',
    src(F_INTERLUDES, 'Public hearing · The vote in mission seven', [111, 115]),
    {
      variants: [
        scriptVariant(
          'shared-b3-june-drove-limo',
          'aurelia-visit-2-completed',
          'sweeper',
          'june',
          'Pentad Assembly Hall · Speakers’ Carpet',
          prereq(
            'b3-sweeper-knows-june',
            10,
            'Player completed Aurelia Visit 2 personally driving the limousine to rescue the sweeper.',
            'public_frequency',
            { required: ['aurelia-visit-2-limo-driven'] }
          ),
          'Somebody sent a very big car. (The sweeper greets you by name and clears a clean path straight to the microphone.)',
          src('docs/campaign/operations/aurelia/home.md', 'After High water mark · The very big car', [33, 33]),
          'local_choice'
        ),
      ],
    }
  ),

  // -------------------------------------------------------------------------
  // Day 12 · 05:02 Joint White Line, Docking & The Fracture
  // -------------------------------------------------------------------------
  scriptLine(
    'shared-last-lift-0502-callsign',
    'the-fracture-last-lift',
    'shared',
    12,
    'handoff',
    'tack',
    'forge-marshal',
    'White Line Outside the Joint Construction Yard (C3)',
    prereq(
      'relay-arrived-0502',
      12,
      'K-9 Striker reaches the white paint at 05:02; all five channels open and a Day 1 contact speaks the player’s canonical callsign.',
      'shared_command_channel'
    ),
    'Who’s giving the order on the paint? — FORGE-MARSHAL.',
    src(F_LAST_LIFT, 'The minute that belongs to you', [18, 20]),
    {
      filmTimestamp: '05:02',
      variants: [
        scriptVariant(
          'shared-0502-callsign-ironbloom',
          'command-ironbloom',
          'tack',
          'forge-marshal',
          'Joint Yard White Line · Ironbloom Channel',
          prereq('0502-ib', 12, 'Ironbloom campaign active at 05:02.', 'shared_command_channel'),
          'FORGE-MARSHAL — on the paint, standing clear of the socket.',
          src(F_LAST_LIFT, 'The minute that belongs to you', [18, 18]),
          'command_perspective'
        ),
        scriptVariant(
          'shared-0502-callsign-glassbone',
          'command-glassbone',
          'pell',
          'prism-tactician',
          'Joint Yard White Line · Glassbone Channel',
          prereq('0502-gb', 12, 'Glassbone campaign active at 05:02.', 'shared_command_channel'),
          'PRISM TACTICIAN — signed and witnessed on the paint.',
          src(F_LAST_LIFT, 'The minute that belongs to you', [18, 18]),
          'command_perspective'
        ),
        scriptVariant(
          'shared-0502-callsign-chitin',
          'command-chitin',
          'tik',
          'swarm-oracle',
          'Joint Yard White Line · Chitin Channel',
          prereq('0502-ch', 12, 'Chitin campaign active at 05:02.', 'shared_command_channel'),
          'SWARM ORACLE — standing on bare stone at the line.',
          src(F_LAST_LIFT, 'The minute that belongs to you', [18, 18]),
          'command_perspective'
        ),
        scriptVariant(
          'shared-0502-callsign-aurelia',
          'command-aurelia',
          'june',
          'orbital-director',
          'Joint Yard White Line · Aurelia Channel',
          prereq('0502-au', 12, 'Aurelia campaign active at 05:02.', 'shared_command_channel'),
          'ORBITAL DIRECTOR — pier clear, standing on the line.',
          src(F_LAST_LIFT, 'The minute that belongs to you', [18, 18]),
          'command_perspective'
        ),
        scriptVariant(
          'shared-0502-callsign-rustborn',
          'command-rustborn',
          'aunt-coil',
          'scrapjack',
          'Joint Yard White Line · Rustborn Channel',
          prereq('0502-rb', 12, 'Rustborn campaign active at 05:02.', 'shared_command_channel'),
          'SCRAPJACK — thirty-one kilos delivered dry to the paint.',
          src(F_LAST_LIFT, 'The minute that belongs to you', [18, 18]),
          'command_perspective'
        ),
      ],
    }
  ),
  scriptLine(
    'shared-white-line-thirty-one-kilos',
    'the-fracture-last-lift',
    'shared',
    12,
    'white_line',
    'nine-driver',
    'joint-yard',
    'Joint Construction Yard · White Line Socket',
    prereq(
      'white-line-ready-to-dock',
      12,
      'Street lamps light in daylight up the hill as the Striker prepares to cross the paint.',
      'shared_command_channel'
    ),
    'I’ve got a fare for the inspection shop. — Weight? — Thirty-one kilos, with the case. — That’s a relief. Somebody’s written six thousand tonnes on here.',
    src(F_FRACTURE, 'The white line · Played in every campaign', [66, 73]),
    { filmTimestamp: '05:02', trackedAnchors: ['ticket', 'spareRing'] }
  ),
  scriptLine(
    'shared-fracture-triad-underneath',
    'the-fracture-last-lift',
    'shared',
    12,
    'white_line',
    'yard-clerk',
    'triad-caller',
    'Joint Construction Yard · Loading Floor (First Pulse)',
    prereq(
      'core-docked-first-pulse',
      12,
      'Player has given the explicit docking order; Helios lifts and the seabed roots pull every stop at once.',
      'shared_command_channel'
    ),
    'Helios away. Next, Triad. — "We’re up already." — Can you put somebody on who can see the street? — "I can see underneath it."',
    src(F_FRACTURE, 'The white line · Played in every campaign', [82, 89]),
    { trackedAnchors: ['ticket', 'spareRing'] }
  ),

  // -------------------------------------------------------------------------
  // Five Approach-Road Last-Lift Passenger Choices (10 Outcomes)
  // -------------------------------------------------------------------------
  scriptLine(
    'shared-last-lift-foundry-road',
    'the-fracture-last-lift',
    'ironbloom',
    12,
    'last_lift',
    'old-hand',
    'contractor',
    'Rising District · The Foundry Road Freight Lift',
    prereq(
      'fracture-lift-foundry',
      12,
      'Post-Fracture untimed choice on Ironbloom’s approach road; both groups heard before ringing the brass bell.',
      'direct_contact'
    ),
    'Take the dies. You can always make another shop. — "Ask him what you make it in."',
    src(F_LAST_LIFT, 'The foundry road', [48, 51]),
    {
      trackedAnchors: ['tenPassengerOutcomes', 'spareRing'],
      variants: [
        scriptVariant(
          'shared-lift-foundry-dies',
          'outcome-ironbloom-dies',
          'old-hand',
          'forge-marshal',
          'The Foundry Road · Lift Car Arrival',
          prereq('lift-ib-dies', 12, 'Player directed the die cutters onto the Foundry road lift.', 'direct_contact', {
            required: ['lift-ironbloom-dies'],
          }),
          'Every die cutter steps out holding a hot rivet gifted by the contractors left on the road.',
          src(F_LAST_LIFT, 'The foundry road', [52, 52]),
          'local_choice'
        ),
        scriptVariant(
          'shared-lift-foundry-shop',
          'outcome-ironbloom-shop',
          'contractor',
          'forge-marshal',
          'The Foundry Road · Lift Car Arrival',
          prereq(
            'lift-ib-shop',
            12,
            'Player directed the traveling shop crew onto the Foundry road lift.',
            'direct_contact',
            { required: ['lift-ironbloom-shop'] }
          ),
          'The contractors finish a clamp matching the dies below; six months of chalk shapes over radio will teach the new crew.',
          src(F_LAST_LIFT, 'The foundry road', [54, 54]),
          'local_choice'
        ),
        scriptVariant(
          'shared-lift-foundry-venn-alive',
          'venn-alive',
          'venn',
          'yard-clerk',
          'The Foundry Road · Lift Operating Booth',
          prereq('lift-ib-venn-alive', 12, 'Chair Venn survived ironbloom-08 intact.', 'direct_contact', {
            required: ['venn-alive'],
          }),
          'Venn whispers the old gate weight to the lift operator so they know the spare capacity — still not enough for two loads.',
          src(F_LAST_LIFT, 'The foundry road', [56, 56]),
          'witness_state'
        ),
      ],
    }
  ),
  scriptLine(
    'shared-last-lift-signal-road',
    'the-fracture-last-lift',
    'glassbone',
    12,
    'last_lift',
    'asta',
    'young-dispatcher',
    'Rising District · The Signal Road Freight Lift',
    prereq(
      'fracture-lift-signal',
      12,
      'Post-Fracture untimed choice on Glassbone’s approach road between Asta’s glass racks and the young dispatch charts.',
      'direct_contact'
    ),
    'Tell me what’s in the square. — "You. We’re waiting to see where to put you."',
    src(F_LAST_LIFT, 'The signal road', [62, 65]),
    {
      trackedAnchors: ['tenPassengerOutcomes'],
      variants: [
        scriptVariant(
          'shared-lift-signal-racks',
          'outcome-glassbone-racks',
          'asta',
          'prism-tactician',
          'The Signal Road · New Slab Arrival',
          prereq(
            'lift-gb-racks',
            12,
            'Player directed Asta’s glass racks onto the Signal road lift.',
            'direct_contact',
            { required: ['lift-glassbone-racks'] }
          ),
          'First shared picture is an eighty-year-old corner shop; the young office below radios up for the price of fresh pears.',
          src(F_LAST_LIFT, 'The signal road', [66, 66]),
          'local_choice'
        ),
        scriptVariant(
          'shared-lift-signal-charts',
          'outcome-glassbone-charts',
          'young-dispatcher',
          'prism-tactician',
          'The Signal Road · New Slab Arrival',
          prereq(
            'lift-gb-charts',
            12,
            'Player directed the young dispatchers onto the Signal road lift.',
            'direct_contact',
            { required: ['lift-glassbone-charts'] }
          ),
          'The new charts draw Asta’s street past the rock edge; the old runners radio before the ink dries: Number 18 belongs on the other side.',
          src(F_LAST_LIFT, 'The signal road', [68, 68]),
          'local_choice'
        ),
        scriptVariant(
          'shared-lift-signal-rill-voice',
          'rill-voice-kept',
          'rill',
          'pell',
          'The Signal Road · Lift Booth',
          prereq(
            'lift-gb-rill',
            12,
            'Rill received the release key in glassbone-02 and kept his voice.',
            'direct_contact',
            { required: ['rill-voice-released'] }
          ),
          'Pell stamps the freight card while Rill reads the number aloud with his mouth wide open.',
          src(F_LAST_LIFT, 'The signal road', [70, 70]),
          'witness_state'
        ),
      ],
    }
  ),
  scriptLine(
    'shared-last-lift-mine-road',
    'the-fracture-last-lift',
    'chitin',
    12,
    'last_lift',
    'long-mother',
    'swarm-oracle',
    'Rising District · The Mine Road Freight Lift',
    prereq(
      'fracture-lift-mine',
      12,
      'Post-Fracture untimed choice on Chitin’s approach road; Tik stays out of sight when the whistle blows.',
      'direct_contact'
    ),
    'You can tell me which one. I’ve had some practice at not telling.',
    src(F_LAST_LIFT, 'The mine road', [76, 77]),
    {
      trackedAnchors: ['tenPassengerOutcomes'],
      variants: [
        scriptVariant(
          'shared-lift-mine-long-mother',
          'outcome-chitin-long-mother',
          'long-mother',
          'swarm-oracle',
          'The Mine Road · Slab Rim',
          prereq(
            'lift-ch-mother',
            12,
            'Player raised Long Mother’s folded great body onto the Mine road lift.',
            'direct_contact',
            { required: ['lift-chitin-long-mother'] }
          ),
          'A huge eye opens over the rim on silver fish in a floating ball of water; Long Mother invents a one-part tune to sing what she saw.',
          src(F_LAST_LIFT, 'The mine road', [78, 78]),
          'local_choice'
        ),
        scriptVariant(
          'shared-lift-mine-nursery',
          'outcome-chitin-nursery',
          'long-mother',
          'swarm-oracle',
          'The Mine Road · Nursery Radio',
          prereq('lift-ch-nursery', 12, 'Player raised the warm nursery onto the Mine road lift.', 'direct_contact', {
            required: ['lift-chitin-nursery'],
          }),
          'A child makes a bed by the door; Long Mother calls to ask if she’ll be warm and a chorus of assurance rattles all the spoons.',
          src(F_LAST_LIFT, 'The mine road', [80, 80]),
          'local_choice'
        ),
      ],
    }
  ),
  scriptLine(
    'shared-last-lift-fleet-road',
    'the-fracture-last-lift',
    'aurelia',
    12,
    'last_lift',
    'fen',
    'june',
    'Rising District · The Fleet Road Freight Lift',
    prereq(
      'fracture-lift-fleet',
      12,
      'Post-Fracture untimed choice on Aurelia’s approach road between potted seedlings and station children.',
      'direct_contact'
    ),
    'If you take the plants I’ll need a room with quite a lot of sun. — "What if I take the passengers?" — Same room. Get the windows open in the morning.',
    src(F_LAST_LIFT, 'The fleet road', [88, 93]),
    {
      trackedAnchors: ['tenPassengerOutcomes'],
      variants: [
        scriptVariant(
          'shared-lift-fleet-pots',
          'outcome-aurelia-pots',
          'fen',
          'june',
          'The Fleet Road · Public Booth',
          prereq('lift-au-pots', 12, 'Player took Fen and the luggage-tagged seedling pots.', 'direct_contact', {
            required: ['lift-aurelia-pots'],
          }),
          'Tagged pots arrive safely alongside Gale’s chair; a face without a chin calls the booth that night asking how much its hands have grown.',
          src(F_LAST_LIFT, 'The fleet road', [94, 98]),
          'local_choice'
        ),
        scriptVariant(
          'shared-lift-fleet-children',
          'outcome-aurelia-children',
          'june',
          'fen',
          'The Fleet Road · Nursery Feed',
          prereq('lift-au-children', 12, 'Player took the station children in height order.', 'direct_contact', {
            required: ['lift-aurelia-children'],
          }),
          'June teaches a little one whose turn it is to blink while the gardeners across the gap keep the camera on the soil until a knuckle rises.',
          src(F_LAST_LIFT, 'The fleet road', [96, 98]),
          'local_choice'
        ),
      ],
    }
  ),
  scriptLine(
    'shared-last-lift-school-road',
    'the-fracture-last-lift',
    'rustborn',
    12,
    'last_lift',
    'scrapjack',
    'sunday',
    'Rising District · The School Road Freight Lift',
    prereq(
      'fracture-lift-school',
      12,
      'Post-Fracture untimed choice on Rustborn’s approach road between the wet school full of miners and Sunday the kitchen.',
      'direct_contact'
    ),
    'What are you making? — "Room."',
    src(F_LAST_LIFT, 'The school road', [104, 107]),
    {
      trackedAnchors: ['tenPassengerOutcomes', 'tractorCount'],
      variants: [
        scriptVariant(
          'shared-lift-school-take-school',
          'outcome-rustborn-school',
          'sunday',
          'scrapjack',
          'The School Road · Serving Window',
          prereq('lift-rb-school', 12, 'Player loaded the wet school onto the School road lift.', 'direct_contact', {
            required: ['lift-rustborn-school'],
          }),
          'Last tray holds sandwiches for every child on the roll including the absent one; Coil tosses the pie tin in and the driver radios back for the name of the pickle.',
          src(F_LAST_LIFT, 'The school road', [108, 108]),
          'local_choice'
        ),
        scriptVariant(
          'shared-lift-school-take-kitchen',
          'outcome-rustborn-kitchen',
          'aunt-coil',
          'scrapjack',
          'The School Road · Ascending Lift',
          prereq(
            'lift-rb-kitchen',
            12,
            'Player loaded Sunday the kitchen onto the School road lift; school rings once per surviving tractor.',
            'direct_contact',
            { required: ['lift-rustborn-kitchen'] }
          ),
          'The school rings its bell once for each surviving tractor; after the cable leaves the drum, Coil keeps ringing with pliers on a pan handle.',
          src(F_LAST_LIFT, 'The school road', [110, 110]),
          'local_choice'
        ),
      ],
    }
  ),

  // -------------------------------------------------------------------------
  // Common Epilogue: How to Carry a Sun (Month 11)
  // -------------------------------------------------------------------------
  scriptLine(
    'shared-epilogue-watch-the-yolk',
    'the-fracture-last-lift',
    'shared',
    'post-fracture',
    'epilogue',
    'sunday',
    'epilogue-researcher',
    'Pool Research Station · Moored Underside of the Baths',
    prereq(
      'post-fracture-month-11',
      'post-fracture',
      'Eleven months after the Fracture; common containment film plays before personal command closing.',
      'public_frequency'
    ),
    'When was the last time any of you took a corner with breakfast on? — Is that a real egg? — Watch the yolk.',
    src(F_FRACTURE, 'How to carry a sun', [134, 139])
  ),
  scriptLine(
    'shared-epilogue-go-get-another',
    'the-fracture-last-lift',
    'shared',
    'post-fracture',
    'epilogue',
    'epilogue-foreman',
    'dispatch',
    'Orbital Slab Construction Yard · Window Over the Ice',
    prereq(
      'post-fracture-containment-proven',
      'post-fracture',
      'Containment case sockets safely across an unpowered gap without lifting the roof.',
      'direct_contact'
    ),
    'Go get another.',
    src(F_FRACTURE, 'How to carry a sun', [146, 149])
  ),
]);
