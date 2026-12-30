import type { CampaignCommandId } from '../types.js';

/** A recorded transmission keeps the faction of its source, including hostile
 * intercepts and imitations. Localized captions never determine voice routing. */
export interface FieldLine {
  readonly id: string;
  readonly faction: CampaignCommandId;
  readonly speaker: string;
  readonly text: string;
}
function call(id: string, faction: CampaignCommandId, speaker: string, text: string): FieldLine {
  return { id, faction, speaker, text };
}

export const LINES = {
  recall: call('dw-recall', 'ironbloom', 'Foreman', 'All crews, return to the lift.'),
  echo: call('dw-echo', 'chitin', 'Tik', 'All crews, return to the lift.'),
  deadLine: call(
    'dw-dead-line',
    'ironbloom',
    'Tack',
    'That’s the foreman from Twin Seep. Three weigh stations, same voice. We cut those wires when we buried him.'
  ),
  saved: call(
    'dw-radio-I8-saved',
    'ironbloom',
    'Tack',
    'The mill crew got under the cab, Marshal. They’ve killed the spotters.'
  ),
} as const;

// Only orders that identify a target, a hazard or a tactical option are
// carried into deployment. They never gate orders or repeat on a checkpoint.
export const deploymentCalls: Readonly<Partial<Record<string, FieldLine>>> = {
  I1: call('dw-dishes', 'ironbloom', 'Venn', 'Marshal. Shoot the ones with the dishes.'),
  I4: call('dw-commit-I4', 'ironbloom', 'Venn', 'Look at the rail, Tack. The one that sags. Bring that car to me.'),
  G4: call('dw-open-G4', 'glassbone', 'Prism Tactician', 'There’s a gun on each bank. How long between shots?'),
  C2: call('dw-commit-C2', 'chitin', 'Tik', 'Let one load go. We can put an entire clutch inside it.'),
  C4: call(
    'dw-commit-C4',
    'chitin',
    'Long Mother',
    'Turn the fan. Let the new brood open its eyes inside their walls.'
  ),
  A3: call('dw-commit-A3', 'aurelia', 'Orris', 'Charge the brakes. Burn the basin while you can still see the roots.'),
  R4: call('dw-open-R4', 'rustborn', 'Coil', 'Her boarding hooks can’t catch a folded shop.'),
  R6: call('dw-open-R6', 'rustborn', 'Sunday', 'They can see our guns from orbit.'),
};

export const FIELD_LINES: readonly FieldLine[] = [
  ...Object.values(LINES),
  ...Object.values(deploymentCalls).filter((line): line is FieldLine => !!line),
  call(
    'dw-radio-I1',
    'ironbloom',
    'Tack',
    'I can get her out, Marshal. I need the jack from that thing you just killed.'
  ),
  call('dw-radio-I3', 'ironbloom', 'Forty-Seven', 'Stop firing. Read me the numbers off those bodies.'),
  call('dw-radio-I5', 'ironbloom', 'Venn', 'It’s a shift shelter, Marshal. I know whose shift. Drop the deck.'),
  call('dw-radio-I6', 'ironbloom', 'Tack', 'The loader’s empty. What’s making it that heavy is underneath it.'),
  call('dw-radio-I8', 'ironbloom', 'Tack', 'Same shot as the mill, Marshal?'),
  call(
    'dw-radio-G1',
    'glassbone',
    'Prism Tactician',
    'I have six thousand witnesses. Every one of them is me. Every one says I did it.'
  ),
  call('dw-radio-G2', 'glassbone', 'Pell', 'My father’s on that shelf. He gets cold when you turn it off.'),
  call(
    'dw-radio-G3',
    'rustborn',
    'Auctioneer',
    'Lot twelve can surrender in your name in fourteen districts. Thirteen. We’ve lost the west.'
  ),
  call(
    'dw-radio-G4',
    'glassbone',
    'Pell',
    'Hear the wheel skip? Play it again. A wheel can’t skip the same way twice.'
  ),
  call(
    'dw-radio-G5',
    'glassbone',
    'The Index',
    'You signed the release when we put your mother back together. Read it.'
  ),
  call(
    'dw-radio-G6',
    'glassbone',
    'Pell',
    'Something enormous just went past the ward window. We’re on the eighth floor.'
  ),
  call('dw-radio-G7', 'glassbone', 'Prism Tactician', 'Give me an open channel. Leave the guns in the background.'),
  call(
    'dw-radio-C1',
    'ironbloom',
    'Foreman, last live call',
    'All crews, return to the lift. Leave the drill running. I can hear somebody in there.'
  ),
  call('dw-radio-C2', 'chitin', 'Tik', 'When I make the sound of thirst, they bring the water to me.'),
  call(
    'dw-radio-C3',
    'aurelia',
    'Directorate pilot',
    'Control, that red line you said was a crack just took a corner.'
  ),
  call('dw-radio-C4', 'chitin', 'Long Mother', 'They keep their dead in the wind. Bite where it comes out.'),
  call('dw-radio-C5', 'chitin', 'Tik', 'It has a second skin that stops the sky. I want that one.'),
  call('dw-radio-C6', 'ironbloom', 'Ironbloom spotter', 'Stop ranging on the big one. The bridge is alive.'),
  call('dw-radio-C7', 'chitin', 'Long Mother', 'I have lost the taste of my left hand. Grow me another in the pipe.'),
  call('dw-radio-C8', 'chitin', 'Tik, as the foreman', 'Send another lift.'),
  call(
    'dw-radio-A2',
    'aurelia',
    'Orris',
    'Turn off the pools, Lieutenant. We’ve been piping that sound into the nurseries for thirty years.'
  ),
  call(
    'dw-radio-A5',
    'aurelia',
    'Orris',
    'One car may pass without power. I’ll make the arrangements with the passengers.'
  ),
  call(
    'dw-radio-R1',
    'rustborn',
    'Coil',
    'Never buy a gun that big. Let the owner bring it round and show you how it works.'
  ),
  call('dw-radio-R4', 'rustborn', 'Sunday', 'You can have the stove when I’m finished with breakfast. Stand back.'),
  call(
    'dw-radio-R5',
    'rustborn',
    'Coil',
    'Customer at the back door, Sunday. What’s the biggest thing we can afford to leave on?'
  ),
  call(
    'dw-radio-R7',
    'rustborn',
    'Sunday',
    'That old road on your survey. Where’d you say we were living when you sold it?'
  ),
  call('dw-radio-R8', 'rustborn', 'Coil', 'Sunday, I can get another axle. I can’t get another you.'),
  call('dw-radio-R2', 'rustborn', 'Sunday', 'That was a school bus. I still have the little bowls.'),
  call('dw-radio-I9', 'ironbloom', 'May', 'You take the shot. I’ll be here when you need a door again.'),
  call(
    'dw-radio-G9',
    'glassbone',
    'The Index',
    'Before you cut us off, there’s a man here who wants to speak to his son.'
  ),
  call('dw-radio-A9', 'aurelia', 'Orris', 'Director, the people on this bridge can hear you selecting targets.'),
  call('dw-radio-C9', 'chitin', 'Long Mother', 'Little hunter. Tell me how far up the warmth goes.'),
];
const byId = new Map(FIELD_LINES.map((line) => [line.id, line]));
export function fieldLine(id: string) {
  return byId.get(id);
}
