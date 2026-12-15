import type { CampaignCommandId, CampaignMissionDef } from '../types.js';

// Adapted from the five command books in docs/campaign. These moments are common
// to both routes through each job. The ninth page stops before the freight vote.
const endings: Record<CampaignCommandId, readonly string[]> = {
  ironbloom: [
    'May tips the keys to the power house out of her cash drawer. On the last page of the roll, Venn has left a space exactly the width of a name.',
    'Venn reads the names cast inside the ring. When he stops, Tack goes on for another twelve. “Scaffolding crew,” says Venn. “They were paid by the day.”',
    'Under Tack’s deduction for union dues is your old service number. For eighty-three years the union has collected dues from a door.',
    'Pell’s receipt puts the Bell at the hospital. No floor there could have held the car that brought it. Behind you, Venn orders the gap welded shut with the night crew outside.',
    'The motion loses by one vote. You ask Venn how a gate was supposed to vote. He smiles. He’s always taken care of that for you.',
    'Tack puts the quarry log against the spare ring. Forty lifts, he reckons. He’ll ride the bearing and check after each one.',
    'You raise your hand. So do the presses. By the time the benches fold back up, Venn has taken the master key to the west gate.',
    'The west doors weigh more than the whole column. Your shoulders remember how to take the load.',
    'The army crosses your back. Down in the bearing, Tack counts the names inside the ring. He’s still counting when the little Striker reaches the white paint.',
  ],
  glassbone: [
    '“What color were the doors?” Pell asks. You both say green. The revolving doors at Saint Orra’s have always been plain glass.',
    'In the pharmacy window Pell goes by again, the wrong way. Someone is playing an old delivery over the optical line. She passes once more while you watch.',
    'A whole shopping street comes back to you out of a single rib. You know the price of everything in every window. Every shop has the same green door.',
    'Thirty-one kilos went down under the baths. Nothing that heavy ever came off at the hospital. A business card blows across the street. The back is blank.',
    'One light remains on the line. It’s in Pell’s chest. “I signed for a bell I never touched. I thought we’d have to keep the lie going until breakfast.”',
    'The green doors are the city seal on a photograph. Pell opens her oldest memory. For one second every courier on Vesper sees the water close over Nim.',
    'A miner left Pell a message in the black car. His voice has gone rough with age. He wants to thank her for the green doors.',
    '“What’s on the back of that business card, really?” asks Pell. A price for piano lessons. “Oh, good,” she says. “I had a different price.”',
    'You wait until the Stalker’s feet are firmly around the case. Only then do you sign. Pell holds the duplicate up to the light.',
  ],
  chitin: [
    'She wants a name nobody else has tasted. A spoon strikes the bottom of an empty cup. Over the radio it comes out Tik.',
    'The feed doors close. Behind you, somebody has numbered the hooks on the wall. You count forty.',
    'Tik bites through the thread that keeps a thought going. For the first time you hear a member of the Covenant die only once. Long Mother wants the child brought home.',
    'Long Mother wants a body big enough to carry every memory of the brood. Tik is to go in first, to show the others how to fold themselves small.',
    'Thousands of you ask the new body to remember the sunrise. It asks where Tik is. Beside you, she tries to curl her foot the way it does.',
    'The scales stop moving together. For a moment you feel only the weight of the body you’re in. You understand why a child might like a room.',
    'Tik gives the couriers the turn behind the shoe lockers. She keeps what Nim did next. “We promised one another the way out.” “I’ve just told you the way out.”',
    'Long Mother spends the night talking to the child. Once in a while you hear a scrape. By morning the cave wall is covered with little marks in pairs.',
    'Tik closes the link. For the last few yards all the Stalker can hear is the small, ridiculous sound of its own feet. Above the mine a diesel engine turns over.',
  ],
  aurelia: [
    'The water retreats for kilometers. The Nine comes out of the tunnel. June takes a picture of the white line following it. The clock in the corner reads 05:17.',
    'The gardener needs nine days of light. The fleet has fuel to take a sample home. Growing another generation will take the whole nursery.',
    'June rules a second column down the page for everything carried away when the fleet arrived. She writes “Passengers, number uncertain.”',
    'The town has been paying for the road for eighty-three years. So has every house on it. Your grandmother signed both sets of papers.',
    'The last families come up in executive luggage compartments. Orris spends six hours widening the doors with a screwdriver. He bills you for the labor.',
    'June counts the kitchens on the survey. By lunchtime she’s found the same kitchen in two different squares. It offers her something to eat.',
    'Orris folds his losing ticket into a small bird and puts it in his pocket. The fleet changes command halfway through your victory parade.',
    'You send June’s photograph and the original order to every terminal on Vesper. By the time you finish speaking, your grandmother’s voice is gone.',
    'For eleven seconds the pier stands in gold light. You can see the lectern in the reflection off your hull. The dockers have made a birdhouse of it.',
  ],
  rustborn: [
    'There’s a little bell at the bottom of the rubbing. You go looking for the mark on Sunday’s best pan. It fits exactly.',
    'An empty pie tin comes rolling back down the line. In the family that means come home hungry.',
    'The mold has a row of little bells around the rim. Sunday made the pans out of rejects from the same job. She was there the night the Core went missing.',
    '“You know why I keep rolling?” Sunday asks. Repossession. “That’s why I roll fast.” You’ve forgotten how low the kitchen ceiling is.',
    'Sunday runs a pencil around the old ditch on the chart. The first people to go up took your front garden. The kitchen used to stand on the other side.',
    'June works out how the districts could take turns on the same road to orbit. Sunday asks what she’ll charge for a ticket. There’s a long pause on the line.',
    'Coil hands over the certificate. One street number for the whole road. Out on the ridge a line of white lights comes on in reply.',
    'The axle in the locker has Coil’s maker’s plate on it. She made it out of her own rear end. You have to carry her back to the kitchen.',
    'A gold skimmer draws level with the kitchen. For a moment Sunday sees a little house on its polished flank going just as fast as she is.',
  ],
};
export function chapterEnding(mission: CampaignMissionDef): string {
  return endings[mission.commandId][mission.index - 1];
}
