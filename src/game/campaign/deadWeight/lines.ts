/**
 * Original production takes for Dead Weight. One ID always represents one
 * performance. Cut timing, camera direction and captions share this text.
 */
export interface FilmLine {
  readonly id: string;
  readonly speaker: string;
  readonly text: string;
}

function read(id: string, speaker: string, text: string): FilmLine {
  return { id: 'dw-' + id, speaker, text };
}

export const LINES = {
  scale: read('scale', 'Tack', 'May, back off the scale.'),
  wash: read('wash', 'May', 'I’m at the wash.'),
  weight: read('weight', 'Tack', 'Then who the hell weighs eighty thousand tons?'),
  berth: read('berth', 'June', 'Berth Six. First hull down. We have a live circuit on the other end.'),
  through: read('through', 'Orris', 'Put it through.'),
  getOff: read('get-off', 'Tack', 'Get it off us. Get it off us.'),
  coordinates: read('coordinates', 'Orris', 'Thank you. Same coordinates for the second hull.'),
  dishes: read('dishes', 'Venn', 'Marshal. Shoot the ones with the dishes.'),
  order: read('order', 'Prism Tactician', 'Triad Foundry. Empty ground. Cleared for landing.'),
  recall: read('recall', 'Foreman', 'All crews, return to the lift.'),
  echo: read('echo', 'Tik', 'All crews, return to the lift.'),
  doors: read('doors', 'Long Mother', 'Leave the doors open.'),
  company: read('company', 'Orris', 'Put those guns under. I have another company coming down.'),
  price: read('price', 'Coil', 'You know what a ship like that costs?'),
  cost: read('cost', 'Sunday', 'We just drove through it.'),
  rail: read('rail', 'Venn', 'Listen to what happens when the train goes past.'),
  click: read('click', 'Pell', 'That clicking?'),
  deadLine: read(
    'dead-line',
    'Tack',
    'That’s the foreman from Twin Seep. Three weigh stations, same voice. We cut those wires when we buried him.'
  ),
  seam: read(
    'seam',
    'Venn',
    'That vein of Vitrix runs all the way to the harbor. A ship touches down on their end, and our floor takes the weight.'
  ),
  grid: read(
    'grid',
    'June',
    'The tugs are failing. At Pentad, the Singularity Core can put the weight of the entire fleet through any city on that grid.'
  ),
  factories: read('factories', 'Orris', 'How many foundries can we take out with one landing?'),
  shift: read('shift', 'Venn', 'Twenty-six time clocks. That’s the morning shift punching in.'),
  pilot: read('pilot', 'Pilot', 'Ground, I’ve lost sight of the marshaller.'),
  overMe: read('over-me', 'Tik', 'You’re right on top of me.'),
  shelter: read('radio-I5', 'Venn', 'It’s a shift shelter, Marshal. I know whose shift. Drop the deck.'),
  magazine: read('radio-I8', 'Tack', 'Same shot as the mill, Marshal?'),
  saved: read('radio-I8-saved', 'Tack', 'The mill crew got under the cab, Marshal. They’ve killed the spotters.'),
  lift: read('radio-C8', 'Tik, as the foreman', 'Send another lift.'),
  another: read('radio-R8', 'Coil', 'Sunday, I can get another axle. I can’t get another you.'),
  orders: read('radio-A9', 'Orris', 'Director, the people on this bridge can hear you selecting targets.'),
  warmth: read('radio-C9', 'Long Mother', 'Little hunter. Tell me how far up the warmth goes.'),
  father: read('radio-G9', 'The Index', 'Before you cut us off, there’s a man here who wants to speak to his son.'),
  contact: read('contact', 'Pell', 'I’m sorry. How did we meet?'),
  carrier: read('carrier', 'Pilot', 'Hull breach on the cutter. And on the tug. And on the ship behind us.'),
  gone: read('gone', 'Tack', 'The door’s gone, Marshal.'),
  hole: read('hole', 'Forty-Seven', 'I know. I can feel the hole.'),
} as const;

export const FEATURED_LINES: readonly FilmLine[] = Object.values(LINES);
