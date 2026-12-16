import type { CampaignMissionId, SurveyGridCoord } from '../types.js';

// These are offers the crew can actually honor in a live operation. Each
// request gets one reply in the result and one of two records for the next day.
interface Grant {
  vitrix?: number;
  alloy?: number;
  repair?: number;
  scout?: SurveyGridCoord;
  guards?: number;
}
type Entry = readonly [speaker: string, request: string, payment: Grant, thanks: string, missed: string];
const offers = {
  'ironbloom-01': [
    'Downhill crew',
    'Bring our dinners up from the soup kitchen. We’ll patch your convoy and leave the laundry gate lit for tomorrow.',
    { repair: 180 },
    'The crew ate hot for once. They’ve marked the laundry gate for the next shift.',
    'The tins went cold. The crew went home before they could mark the laundry gate.',
  ],
  'ironbloom-02': [
    'Bath attendant',
    'Bring the towel cart from the lockers. I’ll send the early shift over to help guard the beds.',
    { guards: 2 },
    'Two workers took the short way back from the baths and joined the shift.',
    'The early shift stayed to clear the flooded baths.',
  ],
  'ironbloom-03': [
    'Bast',
    'The scale says I owe them a piano. Bring me the other ledger and we can split the refund.',
    { alloy: 250 },
    'Bast got the false weight struck from the ledger.',
    'Bast is still paying for the piano.',
  ],
  'ironbloom-04': [
    'Proofreader',
    'Take this carbon to the model railway. We can run the freight train through it before the real one comes.',
    { scout: 'E3' },
    'The model train found a way through the eastern office.',
    'The model railway never ran the route.',
  ],
  'ironbloom-05': [
    'Union teller',
    'Take the folded ballots up the employee stair. The night shift deserves a count too.',
    { scout: 'D1' },
    'The night shift sent a map of the power house with its votes.',
    'The count went ahead without the night shift.',
  ],
  'ironbloom-06': [
    'Barge pilot',
    'Carry my strip to the south gauge. If the buoy replies, I’ll pass you its reading.',
    { scout: 'C4' },
    'The south buoy answered. Its last sounding is on the chart.',
    'The south buoy is still waiting for a call.',
  ],
  'ironbloom-07': [
    'Band leader',
    'We left our drums at lunch. Bring them to the hall and two of us can stay for the count.',
    { guards: 2 },
    'Two drummers joined the picket outside the hall.',
    'The delegates counted the votes in silence.',
  ],
  'ironbloom-08': [
    'Driving instructor',
    'Meet me on the drill court. Finish a lap at the test track and I’ll mark Venn’s cab.',
    { scout: 'E2' },
    'The instructor marked the cab where Venn was last seen.',
    'The instructor closed the track before anyone came.',
  ],
  'ironbloom-09': [
    'Ticket clerk',
    'The scales disagree on a worker’s weight. Bring the reading to the roofs and I’ll release the waiting crew.',
    { guards: 2 },
    'Two workers cleared the scales in time to join the crossing.',
    'The last workers were still at the scales when the bell rang.',
  ],
  'glassbone-01': [
    'Night clerk',
    'Take this record from the booth to the hotel. I’ve got spare panels for the bikes.',
    { repair: 150 },
    'The hotel put on the record while the clerk patched the bikes.',
    'The record stayed in its sleeve.',
  ],
  'glassbone-02': [
    'Rill',
    'Blue Dose will pay you for my voice. Bring them the notched bottle from the wing rack first and I get to keep it.',
    {},
    'Rill kept his voice.',
    'Rill’s contract stayed with Blue Dose.',
  ],
  'glassbone-03': [
    'Pawnbroker',
    'Bring me the copyist’s receipt. I can advance you enough to bid on the ribs.',
    { vitrix: 600 },
    'The pawn salon paid the advance against the receipt.',
    'The pawnbroker folded the receipt and put it away.',
  ],
  'glassbone-04': [
    'Projectionist',
    'Take this strip to the arcade. The projection booth has a clear view of Records.',
    { scout: 'D3' },
    'The projectionist took the west post. The circuit will hold for another twenty seconds.',
    'The screen stayed dark at the crossing.',
  ],
  'glassbone-05': [
    'Night operator',
    'The capsule rooms are tapping through the wall. Carry the pattern to Dispatch and I can trace the line.',
    { scout: 'E3' },
    'Dispatch traced the taps to the last branch.',
    'Nobody at Dispatch heard the tapping.',
  ],
  'glassbone-06': [
    'Corner shop diver',
    'Get these plates developed. I need to see the walls before I try that street again.',
    { scout: 'E2' },
    'With the prints aboard, the Dart can make the survey alone.',
    'The diver kept the basket of damp negatives.',
  ],
  'glassbone-07': [
    'Former tenant',
    'Take my curtain to the empty lot. I can still find the signal box from my old window.',
    { scout: 'B1' },
    'The window went back up. The tenant found the signal box.',
    'The lot where Number 18 stood stayed empty.',
  ],
  'glassbone-08': [
    'Locker attendant',
    'Match this ticket to the mirror. You’ll see the freight office from the other side.',
    { scout: 'C3' },
    'The mirror gave Pell a look inside the freight office.',
    'The last locker stayed shut.',
  ],
  'glassbone-09': [
    'Laundry worker',
    'Catch the black coat before it gets tangled. I’ll mend the crew’s cracked shells.',
    { repair: 200 },
    'The worker freed the coat and patched the courier shells.',
    'A black sleeve still hangs from the rail.',
  ],
  'chitin-01': [
    'Tik',
    'I lost the little machine’s trail in the moss. Find its tracks and I’ll show you the cave.',
    { scout: 'D5' },
    'Tik followed the orange stain all the way to the spring.',
    'Rain washed the last tracks out of the moss.',
  ],
  'chitin-02': [
    'Nursery keeper',
    'There’s a tune caught in that turnstile. Carry it to the shallows and two hatchlings will follow.',
    { guards: 2 },
    'Two hatchlings followed the tune to the feeding ground.',
    'The turnstile kept its tune.',
  ],
  'chitin-03': [
    'Taxonomist',
    'Take these tiny ones back to the milk carts. We can spare a basket of shell for the beds.',
    { alloy: 240 },
    'The last of the little ones rode home in a milk cart.',
    'The taxonomist stayed behind to sort the spill.',
  ],
  'chitin-04': [
    'Usher',
    'Something in the movie house smells wrong. Follow it into the gallery. I’ll trace the duct from here.',
    { scout: 'C4' },
    'The usher opened the old union lift for Tik.',
    'The usher left the doors open to air the room.',
  ],
  'chitin-05': [
    'Salt keeper',
    'Take the salt down to the old drill. The moths will lead us through the beds.',
    { scout: 'C3' },
    'The salt moths settled around the Heart.',
    'The moths rode away on the salt train.',
  ],
  'chitin-06': [
    'Fish porter',
    'Bring the barrow back from the auction. I’ll share the metal that fell through the boards.',
    { alloy: 275 },
    'The porter picked the metal out of the catch and split it with the crew.',
    'The barrow disappeared into the auction crowd.',
  ],
  'chitin-07': [
    'West bank keeper',
    'Carry this bud to the other pump before it opens. Two of ours can help on that bank.',
    { guards: 2 },
    'Two helpers crossed to the eastern bank with the bud.',
    'The bud opened at the west pump.',
  ],
  'chitin-08': [
    'Cave keeper',
    'Take the long way past the spring. The old fox will show you a way around the tar.',
    { scout: 'C4' },
    'The old fox left a dry trail beside the gallery.',
    'The fox waited at the spring until dark.',
  ],
  'chitin-09': [
    'Sump keeper',
    'Carry that tune from the wash drum to the sump. There are two Stalkers down there who know it.',
    { guards: 2 },
    'Two Stalkers came up from the sump to join the escort.',
    'The last notes faded in the drain.',
  ],
  'aurelia-01': [
    'Soma',
    'Bring the photograph to the lectern. My friend at the dock can see the next crossing.',
    { scout: 'C4' },
    'Soma’s friend sent a view of the crossing.',
    'There is a clean rectangle on the wall where the photograph should be.',
  ],
  'aurelia-02': [
    'Fen',
    'Wheel the shade cart to the sundial. I can spare some battery metal if the seedlings make it.',
    { alloy: 180 },
    'The seedlings spent the hottest hour in shade. Fen sent the spare metal.',
    'Fen spent the afternoon moving seedlings by hand.',
  ],
  'aurelia-03': [
    'Dock forewoman',
    'Bring the serials off the sunken cars. I can release the deposit at the black dock.',
    { vitrix: 650 },
    'The dock office sent two battery liners with the deposit.',
    'The cars went unclaimed.',
  ],
  'aurelia-04': [
    'Cold store clerk',
    'Help me get these crates to market. The real printer left a delivery address on one.',
    { scout: 'E4' },
    'The Auditor can board at any stop with the clerk’s manifest.',
    'The clerk sold the last crate with the address still on it.',
  ],
  'aurelia-05': [
    'Demonstrator',
    'Get this folding rack into the garden and I’ll pay you my exhibition allowance.',
    { vitrix: 500 },
    'The demonstrator set up shop and handed over the allowance.',
    'The garden missed its last demonstration.',
  ],
  'aurelia-06': [
    'Weather artist',
    'Develop my negative by the folded rail. There’s a clear patch the cameras missed.',
    { scout: 'A3' },
    'The weather artist’s print filled in the western ditch on the survey.',
    'The negative stayed rolled up in its tube.',
  ],
  'aurelia-07': [
    'Wheel maker',
    'Get the copper birds through the wheel. The spare castings are yours for the Spire.',
    { alloy: 320 },
    'The birds came through intact. The spare castings went to the Spire.',
    'The workshop kept the spare castings for repairs.',
  ],
  'aurelia-08': [
    'Flight instructor',
    'Bring June’s pass to the school. I can put another Auditor on the ground.',
    { guards: 1 },
    'The school sent an Auditor and passes for both stairways.',
    'The spare Auditor never got a pass.',
  ],
  'aurelia-09': [
    'Dockworker',
    'Bring me the brass plaque. The bird remembers the way to the pier.',
    { scout: 'B3' },
    'The dockworker gave the bird a name. It led the crew to the pier.',
    'The dockworker kept calling the bird by its number.',
  ],
  'rustborn-01': [
    'Sunday',
    'Somebody put yesterday’s prices on the sandwiches. Bring a bag to the garage and we’ll fix the convoy.',
    { repair: 180 },
    'The mechanics patched the convoy while the toll crew ate. The bridge is clear.',
    'Sunday ate the last sandwich alone.',
  ],
  'rustborn-02': [
    'Photographer',
    'Take this plate down to the postcard hut. You get a cut of every print.',
    { vitrix: 450 },
    'The hut sold out before the dust settled.',
    'No one sat for the photograph.',
  ],
  'rustborn-03': [
    'Bast',
    'Bring the empty reading to the scales. They’ve been charging you for the truck twice.',
    { alloy: 260 },
    'Bast got the rate up to 25 Alloy per tonne.',
    'The scale house kept the difference.',
  ],
  'rustborn-04': [
    'Printer',
    'Get me the last page. I’ll show you where the road company keeps its eastern drum.',
    { scout: 'D3' },
    'The printer found the eastern drum on the missing page.',
    'The last page never reached the press.',
  ],
  'rustborn-05': [
    'Second shift cook',
    'Take lunch down to the bus row. The drivers have saved a pile of good scrap for you.',
    { alloy: 250 },
    'The drivers gave the cook their best scrap for the moving yard.',
    'The lunch pails came back full.',
  ],
  'rustborn-06': [
    'Sunday',
    'Take the first pancake out to the chalk road. The surveyors know where the bidders are waiting.',
    { scout: 'D5' },
    'The surveyors marked the bidders’ approach.',
    'The surveyors took the long road home.',
  ],
  'rustborn-07': [
    'Registry clerk',
    'Take these street letters to the fish camp. I’ll cover the filing fee myself.',
    { vitrix: 600 },
    'The road has a name now. The clerk paid the filing fee.',
    'The registry kept the road under its old number.',
  ],
  'rustborn-08': [
    'School driver',
    'Bring the roll to the mine door. I’ll send a mechanic back to the tractors.',
    { repair: 300 },
    'The mechanic patched the tractors while the driver called the roll.',
    'The class reached the mine without its roll book.',
  ],
  'rustborn-09': [
    'Lamp keeper',
    'Bring the boy’s homing pigeon up to the lookout. I’ll send you a view of the tide line.',
    { scout: 'A1' },
    'The pigeon beat the school to the lookout. The tide line came into view.',
    'The pigeon stayed at the gate house.',
  ],
} as const satisfies Record<CampaignMissionId, Entry>;

// These shortcuts apply during the corresponding order. A late delivery
// still earns the basic grant but cannot change an order already completed.
const shortcuts: Readonly<Record<string, string>> = {
  'glassbone-04': 'West post staffed · +20s per circuit',
  'glassbone-06': 'Dart can survey solo',
  'chitin-04': 'Opens the union lift',
  'aurelia-02': '15 more seconds of reserve heat',
  'aurelia-03': 'Two battery liners',
  'aurelia-04': 'Board at any stop',
  'aurelia-05': 'Luggage lift for the last train',
  'aurelia-06': 'West survey photo',
  'aurelia-08': 'Both stairways open',
  'rustborn-01': 'Cross the bridge solo',
  'rustborn-03': '+5 Alloy per tonne',
};
export interface SideJobStory {
  speaker: string;
  request: string;
  reward: string;
  thanks: string;
  missed: string;
  rewardGrantedNow: boolean;
  grant: Grant;
}
export function sideJobStory(
  id: string,
  flags: Readonly<Record<string, unknown>>,
  difficulty = 'standard'
): SideJobStory | undefined {
  if (!Object.hasOwn(offers, id)) return;
  const [speaker, request, grant, reply, missed]: Entry = offers[id as CampaignMissionId];
  let thanks = reply;
  let reward = grant.repair
    ? `Up to ${grant.repair} HP per unit`
    : grant.scout
      ? 'Reveals a route on the map'
      : grant.guards === 1
        ? 'One extra Auditor'
        : grant.guards
          ? 'Two reinforcements'
          : grant.vitrix
            ? `+${grant.vitrix} Vitrix`
            : `+${grant.alloy} Alloy`;
  if (id === 'ironbloom-06' && difficulty !== 'gentle' && !flags['ib06:second'])
    reward += ' · Send the eastern clutch home before it attacks';
  if (shortcuts[id]) reward += ' · ' + shortcuts[id];
  if (id === 'ironbloom-01') reward += ' · Laundry gate marked tomorrow';
  if (id === 'glassbone-02') {
    const free = flags['gb02:key'] || flags['glassbone.m2.rill_released'];
    reward =
      free === false
        ? '+500 Vitrix'
        : free === true || flags['gb02:key']
          ? 'Rill keeps his voice'
          : 'Rill’s voice or 500 Vitrix';
    if (free === false) thanks = 'Blue Dose paid for Rill’s silence. His voice stayed in the shop.';
  }
  return { speaker, request, reward, thanks, missed, grant, rewardGrantedNow: flags['side:paid-now'] === true };
}
