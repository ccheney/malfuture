import type { CampaignCommandId } from '../types.js';
import { COMMANDS, OPERATIONS, operationFor, type Plan, type WarOperation } from './book.js';
import { LINES, type FilmLine } from './lines.js';

export type WarFilmEffect =
  | 'load'
  | 'breach'
  | 'hit'
  | 'volley'
  | 'rail'
  | 'forge'
  | 'water'
  | 'static'
  | 'tow'
  | 'burn'
  | 'flight'
  | 'quiet';

export interface WarFilmRequest {
  readonly id: string;
  readonly phase: 'opening' | 'aftermath' | 'prologue' | 'broadcast';
  readonly plan?: Plan;
  readonly flags?: Readonly<Record<string, boolean | string | number>>;
  /** Omits the shared reel when the desk or a checkpoint has already played it. */
  readonly shared?: boolean;
  /** The live transmission already ran to completion. Archive screenings always include it. */
  readonly heard?: string;
  /** Recorded duration of a particular take. Captions also run without sound. */
  readonly durationMs?: (cueId: string) => number | undefined;
  readonly translate?: (cue: FilmLine) => Pick<FilmLine, 'speaker' | 'text'>;
}

export interface WarFilmBeat extends FilmLine {
  readonly shot: string;
  readonly title: string;
  readonly place: string;
  readonly effect: WarFilmEffect;
  readonly durationMs: number;
}

type ScriptLine = readonly [string, string] | FilmLine;
type Reel = readonly [ScriptLine, ScriptLine, ScriptLine, WarFilmEffect, WarFilmEffect];

// Each operation has a setup, a military decision, and a line from the
// aftermath. The actual field intercept plays between the last two.
// These are performances, not prose from the operation atlas.
const REELS: Readonly<Record<string, Reel>> = {
  I1: [
    ['Forty-Seven', 'That’s Gate Forty-Seven. They put legs under me so I could follow the shift.'],
    LINES.dishes,
    ['Tack', 'Empty. Somebody towed May through the gate. Those tracks go straight to Number Two.'],
    'forge',
    'volley',
  ],
  I2: [
    ['Venn', 'Coil’s selling us our own bodies. She’s still got the garage on the north bank.'],
    ['Tack', 'First bed’s hot. I can put another tank on that bridge if you can keep the hooks off me.'],
    ['May', 'Read my tow docket. Three casting dies. Same hook that hauled me out went south for the shears.'],
    'tow',
    'forge',
  ],
  I3: [
    ['Coil', 'All that armor on the bridge. Lovely. I was running low.'],
    [
      'Forty-Seven',
      'It’s a magnet. A wreck weighs the same under either flag. Cut the road or put a round through it.',
    ],
    ['Tack', 'Union numbers. All of them. This one still has the rail pass he used to clear the landing.'],
    'tow',
    'hit',
  ],
  I4: [
    ['Tack', 'They’ve painted both cars black. I can’t tell which one has the firing record.'],
    ['Venn', 'Look at the rail, Tack. The one that sags. Bring that car to me.'],
    ['Forty-Seven', 'You can hear the whole shift behind the order. Patch that to every gun on the line.'],
    'rail',
    'rail',
  ],
  I5: [
    ['Tack', 'When they lift the bridge the hover tanks keep coming. We can get to the power house on foot.'],
    ['Venn', 'Right under that counterweight is the shortest road to the sea.'],
    ['Tack', 'Found their range card. Same foundations. They took the figures off North Scale.'],
    'water',
    'load',
  ],
  I6: [
    ['Tack', 'I put a hole in that thing. The green on the belt closed it right up.'],
    ['Forty-Seven', 'Those loaders built our city. Run one backwards. See what’s left of their army on dry ground.'],
    ['Tack', 'Look under the scale. Another tunnel. It runs all the way back to Triad.'],
    'breach',
    'forge',
  ],
  I7: [
    ['May', 'Sails above the kiln. Teeth underneath. I liked this job better when I had passengers.'],
    ['Venn', 'Take down the command barge. I’ve ordered the west guns to return fire on that fleet.'],
    ['Tack', 'That was our dormitory. Same voice. Somebody’s changed the numbers in the middle of his order.'],
    'flight',
    'volley',
  ],
  I8: [
    ['Venn', 'I’m in the ranging cab. Magazine’s right under my feet. Those guns are firing on a copy of me.'],
    ['Forty-Seven', 'I can kill the spotters first. Or I can stop all three guns with one shot.'],
    ['May', 'West gate’s open. The flagship just turned its belly toward the foundry.'],
    'static',
    'volley',
  ],
  I9: [
    ['Forty-Seven', 'The Singularity Core can send the whole landing straight back up the line.'],
    ['Tack', 'Or take both hinges off. The arsenal goes down the hole. We’ll never cast another body here.'],
    LINES.hole,
    'load',
    'breach',
  ],
  G1: [
    LINES.order,
    [
      'Pell',
      'That’s your voice on the order. Their guns can follow it home. There’s a second flash, behind the stair.',
    ],
    ['Pell', 'Your original’s still in my drawer. Seal’s intact. That copy came through the hospital.'],
    'static',
    'volley',
  ],
  G2: [
    ['Pell', 'These are memory shelves. Every light is somebody talking to their dead.'],
    ['Prism Tactician', 'Something’s eating up through the amplifiers. Cut the feeds before it reaches the vault.'],
    ['Pell', 'Father remembers the thief. He’s selling our voices by the kilo at Quadrant.'],
    'static',
    'breach',
  ],
  G3: [
    ['Auctioneer', 'No refunds for dead relatives. Strike the hammer and they’re yours.'],
    ['Pell', 'We can afford one rack. That truck will have a gun by the time they sell the next.'],
    ['Prism Tactician', 'I know that squeal. There’s an original on the ringline. It’s still going round.'],
    'tow',
    'hit',
  ],
  G4: [
    ['Prism Tactician', 'There’s a gun on each bank. How long between shots?'],
    ['Pell', 'Enough for a train. They’ll take the bait if their spotter can’t see the rails bending.'],
    ['Pell', 'The splice bears a Directorate stamp. We can get the master out of their works.'],
    'rail',
    'volley',
  ],
  G5: [
    ['Prism Tactician', 'I just heard myself surrender. That’s the third time this morning.'],
    ['Pell', 'They turn the guns toward the loudest repeater. We can give them a very loud one.'],
    ['Pell', 'They saved this hospital by putting the weight on Triad. Why is that buoy reading out our address?'],
    'static',
    'volley',
  ],
  G6: [
    ['Pell', 'Their sonar’s walking a whole colony up the street to intensive care.'],
    ['Prism Tactician', 'When a buoy dies, the pack goes for the nearest engine. Wait till they pass the pier.'],
    ['Pell', 'Index clearance key in the last buoy. I can open every channel on the railway with this.'],
    'water',
    'breach',
  ],
  G7: [
    ['The Index', 'We fed them your name. They passed over the hospital. You can thank us when the war is over.'],
    ['Pell', 'Tell Ironbloom where the Index lives. Or give those guns an empty court. Your voice this time.'],
    ['Prism Tactician', 'That reply’s from the archive beneath the baths. I haven’t sounded that young in years.'],
    'rail',
    'static',
  ],
  G8: [
    ['Pell', 'There’s a mirror in the baths. Get clear of the steam and I’ll pull you back through it.'],
    ['Prism Tactician', 'If it breaks, use the drain. Bring the socket codes out. Burn the rest.'],
    ['Pell', 'Somebody marked our whole city empty. The quarry receiver can take us off the list.'],
    'water',
    'burn',
  ],
  G9: [
    ['The Index', 'Give us the Singularity Core. Ironbloom can carry the landing in our place.'],
    ['Pell', 'Or cut the receiver. The weight lands on the archive. My father’s still on that shelf.'],
    LINES.contact,
    'static',
    'load',
  ],
  C1: [
    ['Long Mother', 'Forty went down in the cage. I have eaten all but the voice of the last.'],
    ['Tik', 'The drill is coming back. I can feel the teeth taking the green from our feet.'],
    ['Long Mother', 'The lift is broken. Why is he still calling from below?'],
    'breach',
    'forge',
  ],
  C2: [
    ['Long Mother', 'They pull our roots from the earth and take them to that white pump.'],
    ['Tik', 'Let one load go. We can put an entire clutch inside it.'],
    ['Long Mother', 'The shaft is ours. A greater thirst is drawing on the basin.'],
    'tow',
    'breach',
  ],
  C3: [
    ['Tik', 'The ships drink the basin to slow their fall. Three bladders hold it all.'],
    ['Long Mother', 'Open them before the ground burns. Keep the young away from the red spray.'],
    ['Tik', 'An opening in the salt. Six thousand voices are breathing down it. They all sound the same.'],
    'flight',
    'hit',
  ],
  C4: [
    ['Tik', 'The cold air is sucking the wings off the first brood.'],
    ['Long Mother', 'Turn the fan. Let the new brood open its eyes inside their walls.'],
    ['Tik', 'Something heavy is walking on the eggs. Each step has the shape of a gun.'],
    'breach',
    'static',
  ],
  C5: [
    ['Long Mother', 'The armored beast fires at the thickest part of the swarm. Scatter before the molt.'],
    ['Tik', 'The road machines are cutting it apart while it shoots. They want the same piece.'],
    ['Long Mother', 'The newborns have survived a direct hit. Feed them to the river.'],
    'volley',
    'tow',
  ],
  C6: [
    ['Tik', 'The river is running backwards. The iron spiders have learnt to starve us.'],
    ['Long Mother', 'Keep the Titan close to the small ones. They’ll carry its strength under the guns.'],
    ['Tik', 'Two pumps below the plate. One of them is freezing the blood of the other.'],
    'water',
    'volley',
  ],
  C7: [
    ['Long Mother', 'One stomach fills with ice. The other, fire. Tear out the pumps that feed them.'],
    ['Tik', 'Let me take the weaker bank. Everything that dies there will make a little more of me.'],
    ['Long Mother', 'Two drills beneath the silence. The iron crews have come back to their dead.'],
    'water',
    'burn',
  ],
  C8: [
    LINES.recall,
    LINES.echo,
    ['Tik', 'Four armies above the stone. Above the armies, a ship. I can feel it through every foot.'],
    'static',
    'breach',
  ],
  C9: [
    ['Long Mother', 'The Singularity Core. Break the sinks and pour the weight of their sky through every root.'],
    ['Tik', 'Or give me the clamps. I can breed faster than their ships can run.'],
    LINES.carrier,
    'load',
    'flight',
  ],
  A1: [
    ['June', 'That shift whistle’s coming through the landing gear. We just put eighty thousand tons on a factory.'],
    LINES.company,
    ['June', 'I signed for touchdown. There were two copies, sir. The one on my bridge still lists the shift.'],
    'water',
    'volley',
  ],
  A2: [
    ['June', 'A pair of bikes just took the lights out on the east terrace. Their works are still drawing power.'],
    ['Orris', 'One collector keeps the tugs aloft. You can spend the rest on a counterattack.'],
    ['June', 'Empty tiles. I thought there’d be a little water left. Send the reserve to the basin.'],
    'static',
    'hit',
  ],
  A3: [
    ['June', 'The harvesters are exposing a second crop under the crystal. It’s moving.'],
    ['Orris', 'Charge the brakes. Burn the basin while you can still see the roots.'],
    ['June', 'They’re climbing the strut. That workshop heading out to sea is the only one big enough to cut it free.'],
    'breach',
    'burn',
  ],
  A4: [
    ['Coil', 'This yard’s a mile out to sea. Tell your lawyer to swim for it.'],
    ['Orris', 'She has to open the shop to service her barges. That is when our people board.'],
    ['June', 'The infected shoe came off in one piece. A ranging mark underneath. Those rail guns already have us.'],
    'water',
    'tow',
  ],
  A5: [
    ['June', 'The cannon leaves a dark platform every time it fires. Glassbone’s waiting for that.'],
    ['Orris', 'Then I suggest we do all our business in one shot.'],
    ['June', 'The shot that hit our next car came from over the horizon. I traced the plume to Terrace Mesa.'],
    'rail',
    'volley',
  ],
  A6: [
    ['Flight control', 'We can see over the ridge from orbit. Bringing the booster home.'],
    ['June', 'The Thunderheads can walk their shells right up that plume. Shield the pad or give them an empty shelf.'],
    ['June', 'Put the orbital camera over Helios. We’ve got an army on the stairs and another one beneath them.'],
    'flight',
    'volley',
  ],
  A7: [
    ['June', 'The broadside always hits the tallest live mast. The Spire’s about to be very tall.'],
    ['Orris', 'Then aim it carefully. I require a clear launch corridor.'],
    ['June', 'The fleet office is empty. Someone’s transmitting the strike order on two different channels.'],
    'volley',
    'flight',
  ],
  A8: [
    ['Orris', 'Rustborn is taking the engines. Glassbone’s taking the orders.'],
    ['June', 'Give me the flight recorder. I want to see what you did with my report.'],
    ['June', 'There’s a weight allowance missing from this list. The flagship itself. Put its couplers on my board.'],
    'tow',
    'static',
  ],
  A9: [
    ['Orris', 'You asked for a way home. The Singularity Core will put the weight through the last kilns at Triad.'],
    ['June', 'I asked for a berth. You gave me a firing solution.'],
    ['June', 'Shut the engines down. Let them hear the water.'],
    'flight',
    'load',
  ],
  R1: [
    LINES.price,
    LINES.cost,
    ['Sunday', 'Your survey’s still in that gunsight, Coil. And there’s a Glassbone account number on the back.'],
    'tow',
    'volley',
  ],
  R2: [
    ['Coil', 'Loaned us a smelter and a tow. What a decent fellow.'],
    ['Sunday', 'That decent fellow sent reclaimers to empty the fields before we get there.'],
    ['Coil', 'Three casting dies on the ledger. I’ve put us down as next of kin.'],
    'forge',
    'tow',
  ],
  R3: [
    ['Sunday', 'Half a factory, no brakes, and a bridge full of union tanks.'],
    ['Coil', 'We get a gun with every die we pour. I’ll take the magnet. You keep the floor level.'],
    [
      'Auditor',
      'Under the terms of the landing contract, your workshop and everything bolted to it now belong to the fleet.',
    ],
    'forge',
    'volley',
  ],
  R4: [
    ['Coil', 'Her boarding hooks can’t catch a folded shop.'],
    ['Sunday', 'And our guns won’t fire through a raised deck. Who’s going to open up first?'],
    ['Sunday', 'Pull that chain in before it goes cold. Wait. There’s something on the end of it.'],
    'tow',
    'water',
  ],
  R5: [
    ['Sunday', 'I shut down the west stove. Whatever’s under the sand made a turn for the garage.'],
    ['Coil', 'Funny thing. Glassbone’s put a lovely new plant just over that ridge.'],
    ['Coil', 'See that rocket? Give me their catch rig and a hundred axles and I’ll put a ship on the road.'],
    'breach',
    'forge',
  ],
  R6: [
    ['Sunday', 'They can see our guns from orbit.'],
    ['Coil', 'Yes. And they’re going to tell us exactly where to shoot when that booster comes back.'],
    ['Sunday', 'The cradle’s hanging over both lanes. We’ll have to take the high bridge.'],
    'flight',
    'volley',
  ],
  R7: [
    ['Coil', 'We’ve got armor on the bridge and hover tanks in the shallows. Both sides want that cradle.'],
    ['Sunday', 'Let them have the bridge. That was our camp underneath it.'],
    ['Sunday', 'There’s a stove in that tree. Take the last road. The one that goes through the mine.'],
    'water',
    'hit',
  ],
  R8: [
    ['Coil', 'There’s enough good iron in those two wrecks for one War-Rig. Watch the salvage crews.'],
    ['Sunday', 'Put the axle where the stoves were. I’m getting out.'],
    ['Sunday', 'Hand me that pan. You can reach the ship from here.'],
    'breach',
    'forge',
  ],
  R9: [
    ['Coil', 'The Singularity Core can put the landing through the mine. That leaves us a whole ship on wheels.'],
    ['Sunday', 'Turn the cradle the other way and we’ve got a bridge. Everyone gets out.'],
    ['Coil', 'I’m keeping the captain’s chair.'],
    'tow',
    'load',
  ],
};

// The strike itself plays once across the five campaigns. Every first
// operation opens on the witness who will live with its consequences.
const WITNESS: Readonly<Record<CampaignCommandId, ScriptLine>> = {
  ironbloom: ['Forty-Seven', 'Marshal. Roll me on my side. There’s a man under my left hand.'],
  glassbone: ['Pell', 'I just heard you clear that ship to land. You’re standing here with me.'],
  chitin: ['Tik', 'It cracked the roof. Mother, I can taste the sky.'],
  aurelia: ['June', 'That man on the circuit was in a factory. Nine hundred kilometers inland.'],
  rustborn: ['Sunday', 'Coil, that hull just stole our road.'],
};

const PERSPECTIVE: Readonly<Record<CampaignCommandId, readonly [ScriptLine, ScriptLine]>> = {
  ironbloom: [
    ['Tack', 'Twenty-six clocks. I can name everyone who punched in.'],
    ['Forty-Seven', 'The Sector Six lights just went out. They’re under us.'],
  ],
  glassbone: [
    ['Pell', 'That click is the cut. Our people made the splice.'],
    ['Prism Tactician', 'I can hear my own breathing through that thing.'],
  ],
  chitin: [
    ['Tik', 'Every time that train comes I feel another line in your shell.'],
    ['Long Mother', 'Raise the arms. Bring him down where I can reach him.'],
  ],
  aurelia: [
    ['June', 'I signed that landing sheet. I heard the shift.'],
    ['Orris', 'Suspend the ground signals. Use my launch corridor.'],
  ],
  rustborn: [
    ['Sunday', 'Coil. What did you tell them was here when you sold the chart?'],
    ['Coil', 'Put the wheels on every shop. Even the ones we can’t afford to move.'],
  ],
};

function isTake(cue: ScriptLine): cue is FilmLine {
  return 'id' in cue;
}

export function filmOperation(id: string): WarOperation | undefined {
  return operationFor(id) ?? OPERATIONS.find((op) => op.code === id);
}

/**
 * Compile only the observed route and outcome. Closing reels can be regenerated
 * after a reload. They do not inspect live units, hit points or fog state.
 */
export function warFilmScript(request: WarFilmRequest): WarFilmBeat[] {
  const op = filmOperation(request.id);
  if (!op) return [];
  const { code, radio, commandId } = op;
  const [scene, decision, report, setupEffect, actionEffect] = REELS[code];
  const act = COMMANDS[commandId];
  const shots: WarFilmBeat[] = [];
  let title = op.title;
  let place = 'Day ' + String(op.day).padStart(2, '0') + ' · ' + op.location;
  const flags = request.flags ?? {};
  const result = (id: string) => flags['dw:result:' + id];
  const plan = request.plan ?? flags['dw:plan:' + code];
  const line = (shot: string, cue: ScriptLine, effect: WarFilmEffect = 'quiet', holdMs = 0) => {
    const source: FilmLine = isTake(cue) ? cue : { id: 'dw-' + shot, speaker: cue[0], text: cue[1] };
    const { speaker, text } = request.translate?.(source) ?? source;
    const recorded = request.durationMs?.(source.id);
    // Never use the generated recording as the only clock. Failed or
    // unavailable media still leaves the full line on screen long enough.
    const voice = recorded && recorded > 0 && Number.isFinite(recorded) ? recorded + 340 : 0;
    const durationMs = Math.max(1900, 760 + Array.from(text).length * 48, holdMs, voice);
    shots.push({ id: source.id, speaker, text, shot, title, place, effect, durationMs });
  };

  if (request.phase === 'prologue' || (request.phase === 'opening' && op.index === 1 && request.shared !== false)) {
    title = '05:17 at Gate 47';
    place = 'Triad Foundry · Vesper';
    line('scale', LINES.scale, 'forge', 3400);
    line('wash', LINES.wash, 'water', 2300);
    line('weight', LINES.weight, 'load', 3600);
    place = 'Sunken Harbor · 900 km offshore';
    line('foot', ['', '[A shift whistle comes up through the landing gear.]'], 'water', 3100);
    line('berth', LINES.berth, 'static');
    line('through', LINES.through);
    place = 'Triad Foundry · The rolling mill';
    line('buckle', ['', '[The presses stop mid-stroke.]'], 'load', 3100);
    line('get-off', LINES.getOff, 'hit', 2500);
    place = 'Sunken Harbor · Berth Six';
    line('coordinates', LINES.coordinates, 'flight', 3200);
    if (request.phase === 'prologue') return shots;
  }
  if (
    request.phase === 'broadcast' ||
    (request.phase === 'opening' && request.shared !== false && (op.index === 5 || op.index === 7))
  ) {
    const second = op.index >= 7;
    title = second ? 'Final approach' : 'The proof on the line';
    place = second ? 'Recovered picture · Ground control' : 'Public transmission · Maglev Ringline';
    if (second) {
      line('grid', LINES.grid, 'load');
      line('factories', LINES.factories, 'quiet');
      line('marshaller', LINES.pilot, 'flight', 3000);
      line('arms', LINES.overMe, 'breach', 3600);
    } else {
      const damage = commandId === 'ironbloom' && flags['dw:plan:I4'] === 'B' ? '-wreck' : '';
      line('crossing' + damage, LINES.rail, 'rail', 3600);
      line('splice' + damage, LINES.click, 'static', 2200);
      line('clocks', LINES.shift, 'forge', 3600);
      line('seam', LINES.seam, 'load');
    }
    place = act.name + ' · Intercept';
    line((second ? 'runway-' : 'record-') + code[0], PERSPECTIVE[commandId][second ? 1 : 0], 'static');
    if (request.phase === 'broadcast') return shots;
  }

  place = 'Day ' + String(op.day).padStart(2, '0') + ' · ' + op.location;
  title = op.index === 1 && request.phase === 'opening' ? act.title : op.title;
  if (request.phase === 'opening') {
    if (op.index === 1) line('witness-' + code[0], WITNESS[commandId], 'hit', 3200);
    // The earlier decision changes the first thing a commander sees.
    if (code === 'I2' && typeof result('I1:press') === 'boolean') {
      if (result('I1:press')) line('press', ['May', 'That press you saved? The first hull’s yours.'], 'forge');
      else line('hopper', ['Tack', 'The wreckage stopped the escorts. The press is still under it.'], 'hit');
    } else if (code === 'A2' && typeof result('A1:pier') === 'boolean') {
      if (result('A1:pier'))
        line('pier', ['June', 'The gun off the pier is wired into the yard. Five crew made it with her.'], 'forge');
      else
        line('pier-lost', ['June', 'The pier gun went down with its crew. There’s a hole in the west line.'], 'water');
    } else if (code === 'G5' && result('G4:gun')) {
      line('salvo', ['Pell', 'One round left in the gun we took on the railway. Name the address.'], 'rail');
    } else if (code === 'R6' && result('R5:garage')) {
      line('tractor', ['Coil', 'The garage made it. I had them run off a spare gun tractor.'], 'tow');
    } else if (code === 'A9' && result('A8:engines')) {
      line(
        'reserve',
        ['June', 'The reserve engines are turning. We can still lose a tow and make the water.'],
        'flight'
      );
    } else if (code === 'I9' && typeof result('I8:venn') === 'boolean') {
      if (result('I8:venn'))
        line('venn', ['Venn', 'The reserve battery is on the hill. Give me the range, Marshal.'], 'volley');
      else
        line(
          'venn-lost',
          ['Tack', 'The magazine took Venn and half the west wall with him. We have two ways in.'],
          'hit'
        );
    } else if (code === 'G9') {
      if (flags['dw:plan:G7'] === 'A')
        line('original', ['Pell', 'The guns heard your broadcast. They’re turning on the Index.'], 'volley');
      if (flags['dw:plan:G7'] === 'B')
        line('forgery', ['Pell', 'They took your word for it. There goes the empty court.'], 'volley');
    }
    line('open-' + code, scene, setupEffect, 2800);
    line('commit-' + code, decision, actionEffect, code === 'I1' ? 4200 : 3100);
    if (code === 'C8') line('doors', LINES.doors, 'breach', 2400);
    return shots;
  }

  // A war story owes the player an honest account of the shot they took.
  // On the field this tape interrupts the first pour. The archive only
  // includes it if the third station actually relayed the call.
  if (code === 'I2' && result('I2:call') && request.heard === undefined) {
    line('signal-I2-west', LINES.recall, 'static');
    line('signal-I2-east', LINES.echo, 'static');
    line('dead-line', LINES.deadLine, 'quiet');
  }
  const saved = code === 'I8' && result('I5:shelter') === true;
  if (code === 'A6' && result('A6:catch') === false)
    line(
      'radio-A6-shelf',
      ['Flight control', 'They fired on the empty shelf. All crews, take the ridge.'],
      actionEffect,
      2700
    );
  else if (code === 'A4' && plan === 'B')
    line(
      'radio-A4-lathe',
      ['Auditor', 'We have the lathe. I’d like to enter the rest of the workshop as a shipping loss.'],
      actionEffect,
      2700
    );
  else if (request.heard !== (saved ? LINES.saved.id : 'dw-radio-' + code))
    line(
      'radio-' + code + (saved ? '-saved' : ''),
      saved ? LINES.saved : { id: 'dw-radio-' + code, speaker: radio.speaker, text: radio.line },
      actionEffect,
      2700
    );
  if (op.index !== 9) {
    if (code === 'I1') {
      line('gate', LINES.gone, 'forge');
      line('hole', LINES.hole, 'quiet');
    } else if (code === 'I5' && typeof result('I5:shelter') === 'boolean') {
      if (result('I5:shelter'))
        line('stair', ['May', 'They took the stairs. Every bed in that shelter is still spoken for.'], 'static');
      else line('deck', ['May', 'Fourteen places set for supper. The tanks went right over them.'], 'hit');
    } else if (code === 'I8' && typeof result('I8:venn') === 'boolean') {
      if (result('I8:venn')) line('cab', ['Venn', 'I taught you to walk. You came all the way back for me.'], 'static');
      else line('cab-burn', ['Forty-Seven', 'I heard him thank me just before the round hit.'], 'burn');
    } else if (code === 'C6' && typeof result('C6:titan') === 'boolean') {
      if (result('C6:titan'))
        line('titan', ['Long Mother', 'Under its feet the small ones have pulled up the riverbed.'], 'water');
      else
        line(
          'jaws',
          ['Long Mother', 'The great one has fallen. It takes a thousand little jaws to lift that plate.'],
          'water'
        );
    } else if (code === 'G7' && (plan === 'A' || plan === 'B')) {
      if (plan === 'A')
        line('uncut', ['Prism Tactician', 'Play the uncut order. Let them hear where the Index lives.'], 'static');
      else line('fraud', ['Prism Tactician', 'Strike the south court. I repeat, the south court.'], 'static');
    }
    line('close-' + code, report, setupEffect, 2900);
    return shots;
  }

  if (plan !== 'A' && plan !== 'B') return shots;
  title = act.endings[plan].title;
  place = act.name + ' · Day 12';
  const epilogue = (take: string, cue: ScriptLine, effect: WarFilmEffect, holdMs = 3500) =>
    line('end-' + code[0] + plan + '-' + take, cue, effect, holdMs);

  switch (code[0] + plan) {
    case 'IA':
      epilogue('fleet', ['Tack', 'They’re going back up. Right through the landing column.'], 'flight', 4800);
      epilogue('roll', ['May', 'The new bodies are coming off the line. They’re all wearing Venn’s uniform.'], 'forge');
      if (result('I8:venn') === false) epilogue('voice', ['Venn · Recording', 'First shift. Punch in.'], 'static');
      break;
    case 'IB':
      epilogue('hinges', ['Forty-Seven', 'Both hinges free. The arsenal’s going down the hole.'], 'load', 4100);
      epilogue(
        'order',
        ['Shift foreman', 'Number Two to Triad. How soon can we have the replacement bodies?'],
        'static'
      );
      epilogue('floor', ['', '[The last switch clicks off.]'], 'quiet', 4200);
      break;
    case 'GA':
      epilogue('tanks', ['Pell', 'That’s a whole division. Watch the road swallow them.'], 'load', 4200);
      epilogue(
        'terms',
        ['Prism Tactician', 'This is Glassbone. State your terms. Every answer goes on the record.'],
        'static'
      );
      break;
    case 'GB':
      epilogue('arc', ['Prism Tactician', 'Put the weight through the archive. Shut every receiver.'], 'hit');
      epilogue(
        'turn',
        ['Pell', 'He missed his turn. In a hundred years I’ve never seen a courier miss a turn.'],
        'quiet'
      );
      epilogue('ask', LINES.contact, 'quiet', 4100);
      break;
    case 'CA':
      epilogue('seal', ['Cutter crew', 'Close the loading seal. What’s holding it open?'], 'breach');
      epilogue('orbit', LINES.carrier, 'static', 4800);
      break;
    case 'CB':
      epilogue('cities', ['Long Mother', 'Four cities. Four mouths. Open.'], 'load', 5200);
      epilogue('streets', ['Tik', 'I can still see the streets. Now I can move them.'], 'breach', 4100);
      break;
    case 'AA':
      epilogue('flag', ['Orris', 'Fleet secure. Raise the colors over Triad.'], 'load', 4200);
      epilogue('water', ['New arrival', 'Is it supposed to leave a mark on your hand?'], 'water', 4400);
      break;
    case 'AB':
      epilogue('shear', ['June', 'Cut the couplers. All transports, follow me through.'], 'hit', 4500);
      epilogue(
        'tables',
        ['Ground crew', 'Those are tables from the admiral’s mess. Turn them over. We need stretchers.'],
        'water',
        4600
      );
      break;
    case 'RA':
      epilogue(
        'axles',
        ['Sunday', 'A hundred axles. Four thousand people behind us, and you’ve stopped at the first crossing.'],
        'tow',
        4200
      );
      epilogue('chain', ['Coil', 'That’s right. Twelve a head. Children half.'], 'forge');
      break;
    case 'RB':
      epilogue('road', ['Sunday', 'Clear to the other side. Bring everybody across.'], 'tow', 4200);
      epilogue('chair', report, 'quiet', 3900);
      break;
  }
  return shots;
}
