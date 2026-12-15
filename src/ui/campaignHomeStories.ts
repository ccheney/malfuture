import type { CampaignHomeOutingChoiceSpec } from '../game/campaign/homes/types.js';
import type { CampaignHomeVisitId } from '../game/campaign/types.js';

interface VisitStory {
  readonly stops: readonly [Stop, Stop];
  readonly question: string;
  /** A local’s take on this particular errand. The original greetings still play on their home visit. */
  readonly voices: Readonly<Record<string, string>>;
}
type Stop = readonly [task: string, situation: string];

// The short field version of docs/campaign/operations/*/home.md. The actual
// destinations, cast, outcomes and rewards belong to the outing definition.
export const HOME_STORIES: Record<CampaignHomeVisitId, VisitStory> = {
  'ironbloom-visit-1': {
    stops: [
      [
        'Stop the baggage tractor',
        'The clerk needs her hat to catch the bus. It’s gone past three times on the same tractor. The white plate on the ramp will stop it.',
      ],
      [
        'Check the hatband',
        'Three brass numbers, one hat. The stitching matches a row of scratches on the laundry rack.',
      ],
    ],
    question: 'Who gets the hat?',
    voices: { 'ib-tack': 'A hat goes through here on its own, even the press puts out a hook. Never did that for me.' },
  },
  'ironbloom-visit-2': {
    stops: [
      [
        'Hold the grate with the chair',
        'Venn sealed the ticket office. The punch is still going. The clerk is up to her neck in paper.',
      ],
      [
        'Catch the missing shifts',
        'The window’s open. Two punched strips went down the alley, one for Ibis and one for a factory cat. The guards have brooms.',
      ],
    ],
    question: 'Does Ibis come along?',
    voices: {
      'ib-clerk': 'If you find a strip for a cat, he’s owed a little brass dish. They took it out of his pay.',
      'ib-tack': 'Ibis saw them move the voting press. She knows a way in that doesn’t go past the front desk.',
    },
  },
  'ironbloom-visit-3': {
    stops: [
      [
        'Give Tack a downbeat',
        'The workers want music at the factory doors. The ore cart can cue the shutter, the clock punch and Tack’s kettle.',
      ],
      [
        'Start the shutter early',
        'The alley chairs fold up at the first rattle. Someone’s left a pair of work boots underneath.',
      ],
    ],
    question: 'How do the doors open?',
    voices: {
      'ib-clerk': 'The singer’s lost her voice. But if I shut my eyes I’d swear that was Venn clearing his throat.',
      'ib-tack': 'When I miss a beat, that’s a rest. When the clock misses one, it comes out of my wages.',
    },
  },
  'glassbone-visit-1': {
    stops: [
      [
        'Still the aerials',
        'Two children share an address on a very wide envelope. Only the fallen mast has room for it. A spare bike on the drying mats will hold the wires still.',
      ],
      [
        'Lower the paper ear',
        'The children live one floor apart. Their families won’t let them speak. A ribbon between the windows might do it.',
      ],
    ],
    question: 'Which way does the letter go?',
    voices: {
      'gb-pell': 'One address is upside down. Turn it over and the other one is. I think they wrote it together.',
    },
  },
  'glassbone-visit-2': {
    stops: [
      [
        'Find the right staircase',
        'Four brass plaques claim the same address. A name from the envelope keeps turning up in the windows above.',
      ],
      [
        'Fish out the rent collector',
        'He slipped in the starch. A length of clothesline should reach him, and he might know why a staircase is getting paid.',
      ],
    ],
    question: 'Who gets the interest check?',
    voices: {
      'gb-pell': 'I know the name on that last box. Don’t open it on my account.',
      'gb-ironer': 'That family’s moved three times. They take the brass plate with them. I take in their curtains.',
    },
  },
  'glassbone-visit-3': {
    stops: [
      [
        'Rebuild her walk to work',
        'A woman has one last night to put her street back on the wall. The shops fit inside five chalk rectangles.',
      ],
      [
        'Try the two streets',
        'One route takes the dog on the tram. Down the back alley, she gets to the lift and turns away.',
      ],
    ],
    question: 'What stays on the wall?',
    voices: {
      'gb-pell': 'She made that walk in three minutes every morning. We’ve been on the same corner for an hour.',
      'gb-ironer': 'My awning kept her paper dry all those years. I’d like to see it do that again.',
    },
  },
  'chitin-visit-1': {
    stops: [
      [
        'Bring the old Mantis to the pump',
        'An egg just rolled uphill. It follows the light in the old Mantis’s good eye. Under the blue pump it might hold still.',
      ],
      [
        'Trade two small gifts',
        'A tin cup pokes through the wall. On the other side, someone is waiting with a tiny mechanical moon.',
      ],
    ],
    question: 'Where should the moon shine?',
    voices: { 'ch-cork-postman': 'A whole armful of spoons came through the wall. Every bowl points the wrong way.' },
  },
  'chitin-visit-2': {
    stops: [
      [
        'Wrap three tastes in silk',
        'The miners sent a letter to the sea. Its address is hanging on the laundry lines, one sour drop, one sweet and one salty.',
      ],
      [
        'Bring the tastes to the drain',
        'The cork-coated postman can read the address. A single passing foot can turn the north mine into a pond.',
      ],
    ],
    question: 'Which water gets the letter?',
    voices: {
      'ch-wall-child': 'The pond says it’s the sea. It’s been saying that for sixty years. You could write and ask.',
    },
  },
  'chitin-visit-3': {
    stops: [
      [
        'Put supper on the fire',
        'The guest came early. Nobody is allowed to ask what she likes. There are four pots, and the root keeps eating the rind.',
      ],
      [
        'Catch the spoon’s tap',
        'A cold pot holds a sound under its lid. The child behind the wall is tapping his spoon against the tin cup.',
      ],
    ],
    question: 'What will the guest take home?',
    voices: {
      'ch-cork-postman': 'The two front doors are a long walk apart. Through the wall it’s hardly a spoon’s length.',
      'ch-wall-child': 'She used to tap back. Two quick ones and a long scrape right round the rim.',
    },
  },
  'aurelia-visit-1': {
    stops: [
      [
        'Serve the pier tables',
        'Four hot breakfasts, all for the same room. The laundry wash can tip a tray before the trolley reaches the tables.',
      ],
      [
        'Catch the last breakfast',
        'It slipped into the revolving door. There’s a place set for it by a green chair with GALE stitched into the felt.',
      ],
    ],
    question: 'How did the eggs travel?',
    voices: { 'au-june': 'I’ve seen pictures of a running egg. I’d quite like to see which way it runs down here.' },
  },
  'aurelia-visit-2': {
    stops: [
      [
        'Roll out the lobby carpet',
        'A sweeper is stranded above the boat ramp. Two tractors can lay a strip of carpet across the grate for June’s limousine.',
      ],
      [
        'Unload the ashtrays',
        'The brush is longer than the car. With that case out of the way, both rear windows will go down.',
      ],
    ],
    question: 'Which way will June drive?',
    voices: {
      'au-attendant': 'The carpet’s booked for a wedding at four. They won’t mind the tire tracks if they’re straight.',
      'au-june': 'The brush will go through both windows. I’ll have to explain the scratches at the hearing.',
    },
  },
  'aurelia-visit-3': {
    stops: [
      [
        'Shade the hall lamp with the car',
        'Two lodgers arrived on one passport. Night follows the dark. Day needs the light back on to find a separate room.',
      ],
      [
        'Check Gale’s signature',
        'The desk needs a second face and an original signature. Gale’s chair has been practicing for eighty-three years.',
      ],
    ],
    question: 'What becomes the second face?',
    voices: {
      'au-attendant': 'Separate rooms this time, please. I’ve listened to both sides of the wet towel dispute.',
      'au-june': 'There’s room for a little smile along the fold in my pass. I think I can make it stay.',
    },
  },
  'rustborn-visit-1': {
    stops: [
      [
        'Park behind the giraffe',
        'A cement alligator swallowed the garage keys. The giraffe points both ways. A rig under its tail lowers the second head.',
      ],
      [
        'Drive past the camel and horse',
        'Each animal raises another brass tooth. Three leave room for the hook. Four let the whole car through.',
      ],
    ],
    question: 'How far into the jaws?',
    voices: {
      'rb-sunday': 'The fellow who sold us the tickets just tried to sell me another set of keys.',
    },
  },
  'rustborn-visit-2': {
    stops: [
      [
        'Match Sunday’s speed',
        'A still photograph could cut the kitchen’s tax bill. A flash of white board in the mirror signals the driver to keep pace.',
      ],
      [
        'Drop the painted horizon',
        'The camera is rolling alongside Sunday. With the scenery moving too, the kitchen might finally stand still.',
      ],
    ],
    question: 'Who gets the photograph?',
    voices: {
      'rb-coil': 'You can spend a fortune stopping the kitchen. It’s cheaper to put wheels on the horizon.',
    },
  },
  'rustborn-visit-3': {
    stops: [
      [
        'Find the family’s front steps',
        'Thirty years of back pay just arrived. The house numbers change every time somebody overtakes. Listen for the step chain and follow the burnt sugar.',
      ],
      [
        'Bring the tin to their door',
        'The family’s changing a wheel. By the time the tin catches up with them, the debt collector has their number.',
      ],
    ],
    question: 'Who signs for the delivery?',
    voices: {
      'rb-coil': 'The ink on those signs won’t be dry before they have to number the whole street again.',
      'rb-sunday': 'If the chain rattles twice at a turn, that’s their steps. My kitchen does it three times.',
    },
  },
};

// One reading for the provisional choice and the departure report. Keep the
// story separate from the support each choice provides in later chapters.
const outcomes: Readonly<Record<string, string>> = {
  'return-to-clerk': 'The clerk catches her bus. By morning the kiln press is wearing a folded newspaper.',
  'press-hook':
    'The sight of a hat on the press sends the scrap thieves running. Tomorrow they’ll send a bill for the boots they left behind.',
  'canteen-singer': 'The singer crowns a stool with the hat and sings about a man whose wife bought him a bus.',
  'recruit-ibis-orange-stair':
    'Ibis comes aboard. She paints an arrow at the café pointing to the service entrance by the orange stair.',
  'skip-ibis':
    'The clerk draws the proxy mark on your ticket. A worker in the café spots the same mark on a painted hand.',
  'complete-3-station-loop-and-invite':
    'The shutter, punch and kettle play the doors open. A man from the lodging house finally gets his vote.',
  'unadorned-knocking': 'Thirty foundry hands knock on steel. The great doors open to the beat.',
  'over-mast-uncreased':
    'The maker’s signature survives in one corner. Chrome Optics made the first ears. The children make markers for Rill.',
  'boardinghouse-creased':
    'The doorway creases the paper over the maker’s name. The children make bottletop markers for Rill all the same.',
  'pay-stair-lamp-lit':
    'Pell recognizes your name on the imprint. The check pays for a lamp at the end of the capsule row.',
  'towed-collector-and-paid':
    'The collector admits the staircase owes the public money. The interest pays for a lamp at the end of the capsule row.',
  'dog-in-back-alley':
    'A little brown dog waits on a corner in the rain. People waiting for the freight lift can watch him on the wall.',
  'back-alley-only': 'The wall shows the woman walking to the lift and quietly turning away. It plays until dawn.',
  'keep-mechanical-moon':
    'The moon turns the nursery shore blue. Little complaints about sleeping in the dark arrive through the wall.',
  'return-mechanical-moon':
    'The child turns his side of the wall into a star map. A sixth hole appears in the shape of a nose.',
  'silk-wrapped-sour-brine':
    'At the bottom of the brine barrel is a sketch of the lift operator. The postman clears the floor for a dance.',
  'pool-or-pond-reply':
    'The water sends back a locker token, a pickled apricot and a stern declaration of independence.',
  'close-pot-on-spoon-reunite':
    'The guest recognizes her grandson’s tap. For the first time in years she walks between the two nursery doors.',
  'cold-pot-left-with-drawing':
    'On the last morning, two halves of a drawing turn up in the pot. Together they show a feast spread across an old leg.',
  'intact-yolks-gale-footage':
    'The attendant finds three more minutes of old footage. Gale is teaching a chair to climb the stairs.',
  'spilled-yolk-hotel-blotter':
    'A volunteer cleaner gives June the hotel blotter. On the back is the impression of a duplicate signature.',
  'june-drives-personally':
    'The brush scratches the limousine windows. At Pentad the sweeper remembers June and clears a path to the microphone.',
  'department-store-detour':
    'The sweeper makes it to Pentad. The jewelry counter sends the office a bill with a photograph of the license plate.',
  'accept-gale-nameplate':
    'Two small gold faces appear in the window at dawn. The attendant gives the car to the nursery.',
  'decline-nameplate-paper-face':
    'Day and Night take turns in the lobby chair. A fold in June’s pass gives the paper face a slight smile.',
  'four-teeth-full-dive':
    'Coil recognizes a house tag in the postman’s bag. It swings from the mirror beside the tickets that save a wait at the turnout.',
  'three-teeth-tow-hook':
    'The keys open the cupboard above the visor. Inside is a roll of tickets worth one free pass at the turnout.',
  'stationary-tax-print':
    'The kitchen qualifies as a building. Sunday tapes the new bill to the door and drives straight past the claims tent.',
  'blurred-spin-salon':
    'The photographer buys the print for her exhibition. She circles the date of the radio review on your calendar.',
  'renumber-family-front':
    'Every child has time to get out for sweets. Back at the garage the rear wall is open and Coil is gone.',
  'pullout-wrong-signature':
    'The collector gets the tax bill for the sweets and runs off to join the school. Back at the garage, Coil is gone.',
};

export function homeChoiceSummary(choice: CampaignHomeOutingChoiceSpec): string {
  return outcomes[choice.id] ?? choice.summary;
}
