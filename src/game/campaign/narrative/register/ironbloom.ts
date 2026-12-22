/**
 * Ironbloom Syndicate ("The Names Inside") campaign script register:
 * 9 missions, 3 Time Office home visits, conditional variants, and closing epilogue (Issue #327).
 */

import { prereq, scriptLine, scriptVariant, src, type ScriptEntry } from '../types.js';

const BOOK = 'docs/campaign/ironbloom.md';
const HOME = 'docs/campaign/operations/ironbloom/home.md';
const OP = (nn: string) => `docs/campaign/operations/ironbloom/${nn}.md`;

export const IRONBLOOM_SCRIPT_ENTRIES: readonly ScriptEntry[] = Object.freeze([
  // -------------------------------------------------------------------------
  // Mission 1 · Six minutes past (Day 1) + Home Visit 1
  // -------------------------------------------------------------------------
  scriptLine(
    'ib-01-brief-second-shift',
    'ironbloom-01',
    'ironbloom',
    1,
    'briefing',
    'venn',
    'forge-marshal',
    'Triad Foundry · Clock Tower & Gate 47',
    prereq(
      'ib-01-open',
      1,
      'After the Nine surfaces on Day 1 morning; Venn dispatches Gate Forty-Seven.',
      'direct_contact'
    ),
    'Gate Forty-Seven. Excuse me. Marshal. Something came out of the baths this morning with our stamp on the paper. I need a second shift to open Number Two. May and Brother are still out with the buses. Bring the pair of them in. — "Neither bus has called for a relief driver. That’s the part that bothers me."',
    src(OP('01'), 'Six minutes past', [7, 10]),
    { trackedAnchors: ['ticket'] }
  ),
  scriptLine(
    'ib-01-may-waits',
    'ironbloom-01',
    'ironbloom',
    1,
    'field_exchange',
    'may',
    'forge-marshal',
    'Triad Foundry · Parade Road (B2)',
    prereq(
      'ib-01-may-found',
      1,
      'Search party locates shift bus May and orders her home before Brother is freed.',
      'allied_vision'
    ),
    'They pay me to get them both there.',
    src(OP('01'), 'Find a driver', [31, 34]),
    {
      variants: [
        scriptVariant(
          'ib-01-brother-first-variant',
          'brother-found-first',
          'dispatch',
          'forge-marshal',
          'Triad Foundry · Brother’s Jack Pit (D4)',
          prereq('ib-01-brother-first', 1, 'Scout locates Brother in the pit before finding May.', 'allied_vision', {
            required: ['ib-01-brother-first'],
          }),
          'May’s spring clip is already beside Brother; dispatch radios May’s last lay-by so the escort never has to retrace.',
          src(OP('01'), 'Find a driver', [35, 35]),
          'witness_state'
        ),
      ],
    }
  ),
  scriptLine(
    'ib-01-gate-scale-lunch',
    'ironbloom-01',
    'ironbloom',
    1,
    'field_exchange',
    'tack',
    'forge-marshal',
    'Triad Foundry · Gate 47 Threshold Scale',
    prereq(
      'ib-01-both-buses-cross',
      1,
      'May and Brother cross Gate 47 with Tack riding under Brother’s axle.',
      'direct_contact'
    ),
    'Ten tons even. — "Plus lunch." — Hello, Forty-Seven.',
    src(OP('01'), 'The pit', [51, 57])
  ),
  scriptLine(
    'ib-v1-hat-wrong-way',
    'ironbloom-visit-1',
    'ironbloom',
    1,
    'home_visit',
    'dispatch',
    'forge-marshal',
    'The Time Office · Entrance Lane & Enamel Kiln',
    prereq(
      'ib-v1-open',
      1,
      'Home visit unlocked after ironbloom-01; shared duty hat rides by on a baggage tractor.',
      'home_visit'
    ),
    'The same duty hat goes past for the third time on a baggage tractor; stitched inside: "If stolen, dear thief, collect my pay as well. I hate to see a job half done. — Em."',
    src(HOME, 'After Six minutes past · A hat going the wrong way', [13, 21]),
    {
      variants: [
        scriptVariant(
          'ib-v1-hat-clerk',
          'hat-to-clerk',
          'dispatch',
          'forge-marshal',
          'The Time Office · Bus Booth',
          prereq('ib-v1-clerk', 1, 'Returned the hat to the clerk before checking the kiln.', 'home_visit', {
            required: ['ib-hat-clerk'],
          }),
          'The clerk catches her bus; by dawn the kiln press wears a folded newspaper in the opening shot of Number Two Works.',
          src(HOME, 'After Six minutes past · A hat going the wrong way', [19, 19]),
          'local_choice'
        ),
        scriptVariant(
          'ib-v1-hat-press',
          'hat-to-press',
          'dispatch',
          'forge-marshal',
          'The Time Office · Service Ramp',
          prereq('ib-v1-press', 1, 'Delivered the hat to the kiln press hook.', 'home_visit', {
            required: ['ib-hat-press'],
          }),
          'The copper thieves bolt, leaving a pair of boots on the wrong side of the fence and an invoice tomorrow.',
          src(HOME, 'After Six minutes past · A hat going the wrong way', [19, 19]),
          'local_choice'
        ),
      ],
    }
  ),

  // -------------------------------------------------------------------------
  // Mission 2 · Keeping heat (Day 2)
  // -------------------------------------------------------------------------
  scriptLine(
    'ib-02-brief-kite-split',
    'ironbloom-02',
    'ironbloom',
    2,
    'briefing',
    'venn',
    'tack',
    'Number Two Works · Crane Mast Projection Sheet',
    prereq('ib-02-open', 2, 'Day 2 briefing; Kite swing newsreel plays between two crane masts.', 'direct_contact'),
    'There. Stop it. Look between her feet when she swings back. See the split in the mold? We’ve got the other pattern. One shift of heat and we’ll know if we can still turn a ring that size. — "Roll me up in that sheet when the film’s done. I’m going to sleep here."',
    src(OP('02'), 'Keeping heat', [7, 10]),
    { trackedAnchors: ['spareRing'] }
  ),
  scriptLine(
    'ib-02-scaffolding-crew',
    'ironbloom-02',
    'ironbloom',
    2,
    'field_exchange',
    'venn',
    'tack',
    'Number Two Works · Cooled Casting Beds',
    prereq(
      'ib-02-ring-cooled',
      2,
      'Both casting beds held hot for six minutes; workers slide a mirror under the spare ring.',
      'direct_contact'
    ),
    'Scaffolding crew. They were paid by the day. (Tack supplies a dozen unlisted names from memory after Venn stops reading the inner face of the spare ring.)',
    src(BOOK, '2 · Keeping heat · Number Two Works, day 2', [29, 32]),
    { trackedAnchors: ['spareRing'] }
  ),

  // -------------------------------------------------------------------------
  // Mission 3 · Time and a half (Day 3 · Shared with rustborn-03)
  // -------------------------------------------------------------------------
  scriptLine(
    'ib-03-brief-piano-debt',
    'ironbloom-03',
    'ironbloom',
    3,
    'briefing',
    'tack',
    'venn',
    'Acid Bridgehead · North Loop',
    prereq(
      'ib-03-open',
      3,
      'Day 3 briefing at Acid Bridgehead; Rustborn holds clearance rights until sundown.',
      'direct_contact'
    ),
    'I know the clerk. Don’t tell her I’m here. — "She owes us a mold." — I owe her a piano.',
    src(OP('03'), 'Time and a half', [5, 10]),
    { trackedAnchors: ['spareRing'] }
  ),
  scriptLine(
    'ib-03-weigh-office-papers',
    'ironbloom-03',
    'ironbloom',
    3,
    'field_exchange',
    'bast',
    'forge-marshal',
    'Acid Bridgehead · Scale House (C3)',
    prereq(
      'ib-03-mold-home',
      3,
      'Second mold half recovered; pay ledgers reveal 83 years of dues collected from Gate Forty-Seven.',
      'direct_contact'
    ),
    'We entered him as a traveling musician. He wanted the piano to have a reason to be here. (The carbon tray shows union dues deducted from Tack and Gate Forty-Seven on consecutive lines.)',
    src(OP('03'), 'The papers', [49, 51]),
    {
      variants: [
        scriptVariant(
          'ib-03-office-lost-tack-slip',
          'weigh-office-collapsed',
          'tack',
          'forge-marshal',
          'Acid Bridgehead · North Bank Debris',
          prereq(
            'ib-03-office-gone',
            3,
            'Weigh office collapsed during the bridge fight; Bast escaped and Tack pulls his slip from the debris.',
            'direct_contact',
            { required: ['ib-03-office-collapsed'] }
          ),
          'I’m in trouble. (Tack holds out the rescued pay slip showing union dues deducted beside both your service numbers.)',
          src(OP('03'), 'The papers', [51, 51]),
          'local_choice'
        ),
      ],
    }
  ),

  // -------------------------------------------------------------------------
  // Mission 4 · Picket (Day 5 · Shared with glassbone-04) + Home Visit 2
  // -------------------------------------------------------------------------
  scriptLine(
    'ib-04-brief-mail-welder',
    'ironbloom-04',
    'ironbloom',
    5,
    'briefing',
    'venn',
    'tack',
    'Maglev Ringline · Freight Car Rear View',
    prereq(
      'ib-04-open',
      5,
      'Day 5 briefing; Glassbone couriers crowd the west fence gap on the Ringline.',
      'direct_contact'
    ),
    'Last free train for the coast. We’ve got a load of official records. I want the platforms clear of runners. — "There’s a lady out there with a book addressed to me." — You get a lot of mail for a welder.',
    src(OP('04'), 'Picket', [7, 12])
  ),
  scriptLine(
    'ib-04-tannoy-piano-handover',
    'ironbloom-04',
    'ironbloom',
    5,
    'field_exchange',
    'dispatch',
    'forge-marshal',
    'Maglev Ringline · Bond Platform Tannoy',
    prereq(
      'ib-04-lap-complete',
      5,
      'Pell and Tack swap the hospital receipt and 31 kg weigh slip beneath West platform.',
      'public_frequency'
    ),
    'The owner of a red pedal piano may collect it at Bond between six and eight.',
    src(OP('04'), 'The lap', [51, 51]),
    {
      variants: [
        scriptVariant(
          'ib-04-tannoy-piano-acid',
          'piano-lost-in-acid',
          'dispatch',
          'forge-marshal',
          'Maglev Ringline · Bond Platform Tannoy',
          prereq('ib-04-piano-sunk', 5, 'The suspended piano fell into the acid in ironbloom-03.', 'public_frequency', {
            required: ['ib-03-piano-lost'],
          }),
          'A claim for a fishing accident involving a piano has been denied.',
          src(OP('04'), 'The lap', [51, 51]),
          'local_choice'
        ),
      ],
    }
  ),
  scriptLine(
    'ib-v2-open-window-proxy',
    'ironbloom-visit-2',
    'ironbloom',
    5,
    'home_visit',
    'dispatch',
    'forge-marshal',
    'The Time Office · Sealed Ticket Window',
    prereq(
      'ib-v2-open',
      5,
      'Home visit after ironbloom-04; Venn sealed the ticket office while shifts keep punching.',
      'home_visit'
    ),
    'Once the hopper chair props the counterweight grate open, the clerk sells you a ticket bearing the proxy stroke on the back; cleaner Ibis offers the mill service entrance.',
    src(HOME, 'After Picket · Open the window', [25, 33]),
    {
      variants: [
        scriptVariant(
          'ib-v2-ibis-aboard',
          'ibis-recruited',
          'ibis',
          'forge-marshal',
          'The Time Office · Junction Alley',
          prereq(
            'ib-v2-ibis',
            5,
            'Player retrieved Ibis’s punched shift strip before guards swept it away.',
            'home_visit',
            { required: ['ib-ibis-recruited'] }
          ),
          'I worked the mill the night they moved the voting press; look for my arrow beside the painted hand at the cafe.',
          src(HOME, 'After Picket · Open the window', [29, 31]),
          'local_choice'
        ),
      ],
    }
  ),

  // -------------------------------------------------------------------------
  // Mission 5 · The rolling mill (Day 6)
  // -------------------------------------------------------------------------
  scriptLine(
    'ib-05-brief-oilcloth-vote',
    'ironbloom-05',
    'ironbloom',
    6,
    'briefing',
    'election-engineer',
    'forge-marshal',
    'Iron Bastion · Election Engineer’s Booth',
    prereq(
      'ib-05-open',
      6,
      'Day 6 briefing; Marshal starts on the wrong bank with the locked-out night crew.',
      'direct_contact'
    ),
    'Here you are. You may speak. — "And vote?" — Well, where would you like me to put another hole?',
    src(OP('05'), 'The rolling mill', [7, 12]),
    { trackedAnchors: ['spareRing'] }
  ),
  scriptLine(
    'ib-05-proxy-dictation',
    'ironbloom-05',
    'ironbloom',
    6,
    'field_exchange',
    'venn',
    'forge-marshal',
    'Iron Bastion · Rolling Mill Floor (Year 8 Dictation Strip)',
    prereq(
      'ib-05-mill-punched',
      6,
      'Night worker punches a time card in the powered rolling mill; contractor motion loses by one.',
      'direct_contact'
    ),
    'The motion was put at noon. We had a crowd of two hundred standing on him. I recorded his vote for him.',
    src(OP('05'), 'Trip the rollers', [51, 53])
  ),

  // -------------------------------------------------------------------------
  // Mission 6 · The weight of a ship (Day 8 · Shared with chitin-06)
  // -------------------------------------------------------------------------
  scriptLine(
    'ib-06-brief-south-buoy',
    'ironbloom-06',
    'ironbloom',
    8,
    'briefing',
    'quarry-foreman',
    'tack',
    'Slag Delta · North Quarry Scale Camera',
    prereq('ib-06-open', 8, 'Day 8 briefing; shrimp and pink hand appear on the south scale camera.', 'direct_contact'),
    'There’s a colony fouling the south buoy. We’ve written to them. — "What did they say?" — We’ve written to them.',
    src(OP('06'), 'The weight of a ship', [7, 12]),
    { trackedAnchors: ['blueSquare', 'spareRing'] }
  ),
  scriptLine(
    'ib-06-blue-square-decoupled',
    'ironbloom-06',
    'ironbloom',
    8,
    'field_exchange',
    'tack',
    'forge-marshal',
    'Slag Delta · North Test Block (C2)',
    prereq(
      'ib-06-scales-independent',
      8,
      'Last root parted; needles separate and remote arm draws Tik’s blue square on the test block.',
      'allied_vision'
    ),
    'The needles are free — forty lifts at this weight if I ride the bearing myself. Look at the block: the arm just drew a blue square.',
    src(OP('06'), 'The spillway', [47, 48]),
    {
      trackedAnchors: ['blueSquare', 'spareRing'],
      variants: [
        scriptVariant(
          'ib-06-barge-reply-decoded',
          'side-street-reply-decoded',
          'tack',
          'quarry-foreman',
          'Slag Delta · Barge Yard & Silt Track',
          prereq('ib-06-reply-found', 8, 'Droids matched raised dots and silt handprints.', 'allied_vision', {
            required: ['ib-06-reply-decoded'],
          }),
          'Their replies have been pressed into the barge bottoms for months: "take the weight off."',
          src(OP('06'), 'Side street · Get a reply', [37, 39]),
          'local_choice'
        ),
      ],
    }
  ),

  // -------------------------------------------------------------------------
  // Mission 7 · A show of hands (Day 10, late) + Home Visit 3
  // -------------------------------------------------------------------------
  scriptLine(
    'ib-07-brief-grammar',
    'ironbloom-07',
    'ironbloom',
    10,
    'briefing',
    'radio-announcer',
    'tack',
    'Triad Foundry · Recall Broadcast',
    prereq(
      'ib-07-open',
      10,
      'After the Day 10 Pentad vote; Venn withdraws foundry labor and closes the halls.',
      'public_frequency'
    ),
    'All hands interested in retaining the present chair may stay home. All hands interested in a change are asked to attend their place of employment, which is closed. — "They’ve got us on the grammar."',
    src(OP('07'), 'A show of hands', [7, 10])
  ),
  scriptLine(
    'ib-v3-band-practice',
    'ironbloom-visit-3',
    'ironbloom',
    10,
    'home_visit',
    'tack',
    'forge-marshal',
    'The Time Office · Kiln Shutter, Clock Punch & Kettle',
    prereq(
      'ib-v3-open',
      10,
      'Home visit after ironbloom-07; union prepares departure music across four ore-cart plates.',
      'home_visit'
    ),
    'Four working machines make a fine departure phrase if you tell each when to start; keep a copy on the punch for the factory doors.',
    src(HOME, 'After A show of hands · Band practice', [37, 44]),
    {
      variants: [
        scriptVariant(
          'ib-v3-lodging-invitation',
          'venn-impression-invitation',
          'tack',
          'forge-marshal',
          'The Time Office · Folded Alley Chairs',
          prereq(
            'ib-v3-invite-found',
            10,
            'Loop used the singer’s Venn-throat-clear impression, folding chairs to reveal the invitation.',
            'home_visit',
            { required: ['ib-v3-invitation'] }
          ),
          'The former night porter from the Prince of the Sea stands beside you at departure, waiting on the memorial plate vote.',
          src(HOME, 'After A show of hands · Band practice', [41, 43]),
          'local_choice'
        ),
      ],
    }
  ),

  // -------------------------------------------------------------------------
  // Mission 8 · Walk the line (Day 11)
  // -------------------------------------------------------------------------
  scriptLine(
    'ib-08-brief-luggage',
    'ironbloom-08',
    'ironbloom',
    11,
    'briefing',
    'venn',
    'forge-marshal',
    'The West Approach · Chalk Line',
    prereq(
      'ib-08-open',
      11,
      'Day 11 briefing; Venn sends FIRST MORNING photo and bars the west approach with Orris’s sentries.',
      'direct_contact'
    ),
    'I can guarantee a seat each for the old shops. And for you, if you can forgive the way it’s worded. You’re on there as my luggage. — "How long has he had that key in his mouth?"',
    src(OP('08'), 'Walk the line', [7, 10])
  ),
  scriptLine(
    'ib-08-you-had-the-floor',
    'ironbloom-08',
    'ironbloom',
    11,
    'field_exchange',
    'venn',
    'forge-marshal',
    'The West Approach · Third Lock Rod & Old Cab (E2)',
    prereq('ib-08-viaduct-reached', 11, 'Lead column reaches D3 viaduct facing Venn’s command cab.', 'allied_vision'),
    'Do you remember what I told you when you fell down? — "You said I had the floor." — Thought that was pretty good.',
    src(OP('08'), 'Third rod · A seat for each shop', [43, 48]),
    {
      variants: [
        scriptVariant(
          'ib-08-venn-cab-captured',
          'venn-captured-alive',
          'venn',
          'forge-marshal',
          'The West Approach · Coolant Walk Back Step (E1)',
          prereq('ib-08-captured', 11, 'Spider took Venn’s cab intact via the north coolant walk.', 'direct_contact', {
            required: ['venn-alive'],
          }),
          'Both sentries lower their hands; Chair Venn stays inside the captured cab alive.',
          src(OP('08'), 'Third rod · A seat for each shop', [49, 49]),
          'local_choice'
        ),
        scriptVariant(
          'ib-08-venn-cab-destroyed',
          'venn-cab-destroyed',
          'tack',
          'forge-marshal',
          'The West Approach · Third Lock Rod',
          prereq('ib-08-destroyed', 11, 'Cab destroyed directly on the third lock rod.', 'direct_contact', {
            required: ['venn-dead'],
          }),
          'The sentries finish their last step and stop; the chair’s voice goes out with the cab.',
          src(OP('08'), 'Third rod · A seat for each shop', [49, 49]),
          'local_choice'
        ),
      ],
    }
  ),

  // -------------------------------------------------------------------------
  // Mission 9 · A gate's work (Day 12, 04:55)
  // -------------------------------------------------------------------------
  scriptLine(
    'ib-09-brief-let-me-in',
    'ironbloom-09',
    'ironbloom',
    12,
    'handoff',
    'tack',
    'forge-marshal',
    'West Gate of Pentad · Gate 47 Weight Screen',
    prereq(
      'ib-09-open',
      12,
      'Day 12 dawn; Marshal returns command to Gate 47 as Tack arrives with the spare ring.',
      'direct_contact'
    ),
    'Brought the spare with me. Will you let me in? — "Thirty-one degrees and rising. Light traffic. Have a pleasant day in Pentad." — I missed that.',
    src(OP('09'), 'A gate’s work', [7, 12]),
    {
      filmTimestamp: '04:55',
      trackedAnchors: ['spareRing'],
      variants: [
        scriptVariant(
          'ib-09-venn-manual-count',
          'venn-alive-reader-override',
          'venn',
          'forge-marshal',
          'West Gate of Pentad · Ticket Booth Readers',
          prereq(
            'ib-09-venn-phrase',
            12,
            'Venn survived ironbloom-08 and supplies the manual-count phrase.',
            'direct_contact',
            { required: ['venn-alive'] }
          ),
          'Venn gives the manual-count phrase so the six hidden workers cross under their own names instead of as a mobile kitchen.',
          src(OP('09'), 'Side street · How much does a worker weigh?', [39, 39]),
          'local_choice'
        ),
        scriptVariant(
          'ib-09-biscuit-tin-override',
          'venn-dead-biscuit-tin',
          'tack',
          'forge-marshal',
          'West Gate of Pentad · Ticket Booth Readers',
          prereq(
            'ib-09-tin-phrase',
            12,
            'Venn died in ironbloom-08; attendant recognizes the horse on his biscuit tin.',
            'direct_contact',
            { required: ['venn-dead'] }
          ),
          'The attendant spots the horse on Venn’s biscuit tin and pulls the same manual-count instruction folded around a heel of bread.',
          src(OP('09'), 'Side street · How much does a worker weigh?', [39, 39]),
          'local_choice'
        ),
      ],
    }
  ),

  // -------------------------------------------------------------------------
  // Personal Epilogue · After the Fracture
  // -------------------------------------------------------------------------
  scriptLine(
    'ib-epilogue-phasing-out-numbers',
    'the-fracture-last-lift',
    'ironbloom',
    'post-fracture',
    'epilogue',
    'tack',
    'forge-marshal',
    'Orbital Foundry Bench · First New Hull Strip (06:06)',
    prereq(
      'ib-post-fracture',
      'post-fracture',
      'After the Fracture and common containment film; Tack reaches Gate Forty-Seven’s old number at 06:06.',
      'direct_contact'
    ),
    'You’ll have to give me a name. We’re phasing out numbers. (You give him the name of the street outside the gate: Apricot Street.)',
    src(BOOK, 'After the Fracture', [115, 121]),
    {
      trackedAnchors: ['tenPassengerOutcomes'],
      variants: [
        scriptVariant(
          'ib-epilogue-venn-spelling',
          'venn-alive-in-queue',
          'venn',
          'tack',
          'Orbital Foundry Bench · Back of the Queue',
          prereq('ib-epilogue-venn', 'post-fracture', 'Chair Venn survived ironbloom-08.', 'direct_contact', {
            required: ['venn-alive'],
          }),
          'At the back of the queue, Venn asks Tack how to spell one of the contractors’ surnames for the new hull strip.',
          src(BOOK, 'After the Fracture', [115, 115]),
          'witness_state'
        ),
      ],
    }
  ),
]);
