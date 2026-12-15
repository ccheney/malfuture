// Cue offsets follow the final English masters. A scene can have a different
// cast order or ending according to the listener's command and history.
export interface BroadcastRecording {
  readonly path: string;
  readonly durationMs: number;
  readonly chimeAtMs: number;
  readonly cues: readonly {
    readonly startMs: number;
    readonly endMs: number;
    readonly speaker: string;
    readonly text: string;
  }[];
}

type Edit = readonly [
  durationMs: number,
  captions: readonly (readonly [startMs: number, speaker: string, text: string])[],
];
const HEARING_OPENING: Edit[1] = [
  [0, '', 'At Pentad, First Director Orris has six hundred seats to give away.'],
  [6463, '', 'He calls the mayor of Sunday to the microphone.'],
  [9913, 'Orris', 'Madam Mayor, how many people live in Sunday?'],
  [13244, 'Sunday', 'In winter or in summer?'],
  [15639, 'Orris', 'Today.'],
  [16834, 'Sunday', "Well, there's a fellow asleep in the washhouse. He got on at the harbor."],
  [21732, 'Sunday', "I haven't had the heart to ask if he's staying."],
  [24727, 'Orris', 'I have places for six hundred. Tell me how many you want.'],
];
const edits: Readonly<Record<string, Edit>> = {
  'of-01-red-bathing-cap': [
    17010,
    [
      [0, '', 'Somebody tied a red bathing cap to the mirror of the Number Nine.'],
      [5411, '', 'A boy in a yellow coat runs alongside, slapping the windows.'],
      [10556, '', 'His mother catches him by the hood.'],
      [13317, '', 'The luggage racks are full of kitchen chairs.'],
    ],
  ],
  'of-02-municipal-pool': [
    15439,
    [
      [0, '', 'Through the pool windows, a woman stands at the end of the high board.'],
      [6188, '', 'Beyond her, a ship lifts out of the sea on a column of white fire.'],
      [12460, '', 'She waits for the water to settle.'],
    ],
  ],
  'of-03-second-circuit': [
    15887,
    [
      [0, '', 'The tram comes round the bend again. The boy is gone.'],
      [5442, '', 'A tree has grown through the roof and died there.'],
      [8922, '', 'Fifty feet of green water cover the pool.'],
      [12897, '', 'The ticket punch is down to the cardboard.'],
    ],
  ],
  'of-04-anyone-for-the-baths': [
    11984,
    [
      [0, '', 'The driver turns its porcelain face towards the empty seats.'],
      [5214, 'Number Nine Driver', 'Anyone for the baths?'],
      [6848, '', 'The doors open. Seawater pours out onto dry pavement.'],
    ],
  ],
  'of-05-five-waiting-vehicles': [
    20233,
    [
      [0, '', 'A steel wedge idles at the curb.'],
      [3768, '', 'Beside it, a courier balances on a point of glass.'],
      [7911, '', 'Something with too many knees unfolds from a drain.'],
      [12417, '', 'A gold coupe floats above the puddles.'],
      [16026, '', 'Last comes a truck with a kitchen chair bolted to the back.'],
    ],
  ],
  'of-06-intact-vesper-two-notes': [
    16209,
    [
      [0, '', 'Beyond the roofs lies an ocean the color of tea.'],
      [4665, '', 'The city lights still join along the unbroken curve of Vesper.'],
      [9366, '', 'The tram rings twice.'],
      [11603, '', 'Somewhere under the ocean, something very big rings back.'],
    ],
  ],
  'b1-01-ticket-booth': [
    18032,
    [
      [0, '', 'The night before the tram came up,'],
      [2789, '', 'a salvager at Pentad Concourse tried to buy half a ticket.'],
      [7706, '', 'His passenger had no legs.'],
      [10695, 'Ticket seller', 'Do you occupy a seat?'],
      [12450, 'Passenger', "I'm occupying his glove compartment."],
      [15085, 'Ticket seller', "Then you'll get an excellent view on the bends."],
    ],
  ],
  'b1-02-first-resonator': [
    17911,
    [
      [0, '', 'At the first note, the whole queue stands up.'],
      [4628, '', 'The salvager lifts his passenger onto the roof of the cab.'],
      [9149, 'Passenger', 'What do I do?'],
      [10744, 'Salvager', 'You listen for the Bell.'],
      [12561, 'Passenger', 'I thought we lost it.'],
      [14316, 'Salvager', "Well, it wouldn't be much of a job if we knew where it was."],
    ],
  ],
  'b1-03-second-note-hum': [
    16813,
    [
      [0, '', 'The second note dies away. Everyone waits.'],
      [4431, 'Passenger', "What's it sound like?"],
      [6090, '', 'The salvager starts to hum. Someone picks a different note.'],
      [11517, '', 'Soon the whole platform is singing, each in a slightly different key.'],
    ],
  ],
  'b1-04-dawn-ticket-disk': [
    9155,
    [
      [0, '', 'At dawn, the Number Nine climbs the ramp.'],
      [4359, '', 'A little circle of ticket paper falls through a hole in the floor.'],
    ],
  ],
  'b2-01-closed-section': [
    18494,
    [
      [0, '', 'A call comes in from the end of the viaduct.'],
      [4036, '', 'Under a white lamp, a street sweeper waits.'],
      [7449, '', 'Its brush is down to a few stiff wires.'],
      [11469, 'Sweeper', 'It says every twenty minutes.'],
      [14104, 'Dispatch', "You're calling from a closed section."],
      [16339, 'Sweeper', "Where's the open section?"],
    ],
  ],
  'b2-02-nine-floors-overhead': [
    15632,
    [
      [0, '', 'The nearest medicine route passes within a few yards of the stop.'],
      [5489, '', "Then somebody turns the map sideways. It's nine floors up."],
      [11324, 'Dispatch', 'Can you get up stairs?'],
      [13702, 'Sweeper', "Going down's all right."],
    ],
  ],
  'b2-03-circuit-active-command-ironbloom': [
    7107,
    [
      [0, '', 'Dispatch puts the call through to you.'],
      [3460, 'Ironbloom', "We're paying the current on that lamp. Who's driving?"],
    ],
  ],
  'b2-04-circuit-recording-ironbloom': [
    18326,
    [
      [0, '', 'One by one, the other lines come in.'],
      [3988, 'Rustborn', 'We can put a vehicle under it if the road company takes a check.'],
      [7983, 'Aurelia', 'We took your last one.'],
      [10058, 'Chitin', "There's an entrance below. It would have to leave the brush."],
      [14213, 'Glassbone', 'How long has it been out there?'],
      [16448, 'Dispatch', 'Since the first night.'],
    ],
  ],
  'b2-05-june-stop-number': [
    11752,
    [
      [0, '', 'The sweeper goes back to work on its little patch of road.'],
      [5490, 'June', 'Can you leave the brush?'],
      [7959, 'Sweeper', 'Can you leave your face?'],
      [9933, 'June', 'Give me the stop number.'],
    ],
  ],
  'b3-01-opening-exchange': [
    30757,
    [...HEARING_OPENING, [28322, 'Sunday', "I'd like you to come down here a minute."]],
  ],
  'b3-03-baths-testimony': [
    22413,
    [
      [0, '', 'Under the baths, Nim found a living root across the clean ditch.'],
      [5607, '', 'Six thousand people were sleeping above it.'],
      [9658, '', 'She lowered the Bell into the diving well. Ila reversed the pumps.'],
      [14042, '', 'Pell signed a false receipt.'],
      [17796, '', 'Nim slipped through the floor of the freight lift, into the quarry rooms.'],
    ],
  ],
  'b3-04-porcelain-switch': [
    22672,
    [
      [0, '', "Orris steps into Sunday's kitchen."],
      [3411, '', 'A child has written the names of the districts on the floor in pencil.'],
      [9109, '', 'Sunday reaches for a porcelain switch.'],
      [12074, 'Sunday', "Set your heel on Helios. That's right. Now tap."],
      [16949, 'Orris', 'How old is that switch?'],
      [19157, 'Sunday', 'Older than you. Younger than me.'],
    ],
  ],
  'b3-05-ticket-601-vote': [
    29903,
    [
      [0, '', 'Orris takes a little paper bird from his pocket.'],
      [4180, '', 'He smooths it flat against the doorframe.'],
      [7745, 'Orris', 'Can you swear to forty of them?'],
      [10053, 'Sunday', 'No.'],
      [11293, 'Sunday', "Can you look me in the eye and tell me what you'll do with ticket"],
      [14725, 'Sunday', 'six hundred and one?'],
      [16048, 'Orris', 'I was going to sit down with whoever had it.'],
      [19188, 'Orris', 'I thought it might help if somebody stayed.'],
      [21483, '', 'Sunday pulls up a chair.'],
      [23950, '', 'Together they sit through the vote to run the line across all forty districts.'],
    ],
  ],
  'b3-06-very-big-car': [
    17431,
    [
      [0, '', 'In the hall, Orris finds the sweeper brushing the carpet.'],
      [5327, '', 'He asks how it got here.'],
      [7742, '', 'Outside, a fan of fine scratches runs down the back window of'],
      [12550, '', "the Directorate's limousine."],
      [14723, 'Sweeper', 'Somebody sent a very big car.'],
    ],
  ],
  'b2-03-circuit-active-command-glassbone': [
    5695,
    [
      [0, '', 'Dispatch puts the call through to you.'],
      [3460, 'Glassbone', 'How long has it been out there?'],
    ],
  ],
  'b2-04-circuit-recording-glassbone': [
    19738,
    [
      [0, '', 'One by one, the other lines come in.'],
      [3988, 'Ironbloom', "We're paying the current on that lamp. Who's driving?"],
      [7635, 'Rustborn', 'We can put a vehicle under it if the road company takes a check.'],
      [11630, 'Aurelia', 'We took your last one.'],
      [13705, 'Chitin', "There's an entrance below. It would have to leave the brush."],
      [17860, 'Dispatch', 'Since the first night.'],
    ],
  ],
  'b2-03-circuit-active-command-chitin': [
    7615,
    [
      [0, '', 'Dispatch puts the call through to you.'],
      [3460, 'Chitin', "There's an entrance below. It would have to leave the brush."],
    ],
  ],
  'b2-04-circuit-recording-chitin': [
    17818,
    [
      [0, '', 'One by one, the other lines come in.'],
      [3988, 'Ironbloom', "We're paying the current on that lamp. Who's driving?"],
      [7635, 'Rustborn', 'We can put a vehicle under it if the road company takes a check.'],
      [11630, 'Aurelia', 'We took your last one.'],
      [13705, 'Glassbone', 'How long has it been out there?'],
      [15940, 'Dispatch', 'Since the first night.'],
    ],
  ],
  'b2-03-circuit-active-command-aurelia': [
    5535,
    [
      [0, '', 'Dispatch puts the call through to you.'],
      [3460, 'Aurelia', 'We took your last one.'],
    ],
  ],
  'b2-04-circuit-recording-aurelia': [
    19898,
    [
      [0, '', 'One by one, the other lines come in.'],
      [3988, 'Ironbloom', "We're paying the current on that lamp. Who's driving?"],
      [7635, 'Rustborn', 'We can put a vehicle under it if the road company takes a check.'],
      [11630, 'Chitin', "There's an entrance below. It would have to leave the brush."],
      [15785, 'Glassbone', 'How long has it been out there?'],
      [18020, 'Dispatch', 'Since the first night.'],
    ],
  ],
  'b3-01-opening-exchange-break': [28322, HEARING_OPENING],
  'b3-02-aurelia-signal-break': [
    7800,
    [
      [0, '', 'The mayor leans forward. Her mouth moves.'],
      [3897, '', 'Across Helios, every receiver goes quiet.'],
    ],
  ],
  'b3-02-aurelia-spire-restored': [
    7855,
    [
      [0, '', 'High above Helios, the last section of the Spire locks into place.'],
      [5548, '', "The mayor's voice comes through."],
    ],
  ],
  'b3-06-very-big-car-june': [
    21438,
    [
      [0, '', 'In the hall, Orris finds the sweeper brushing the carpet.'],
      [5327, '', 'He asks how it got here.'],
      [7742, '', 'Outside, a fan of fine scratches runs down the back window of'],
      [12550, '', "the Directorate's limousine."],
      [14723, 'Sweeper', 'Somebody sent a very big car. I know your voice from the viaduct, Director.'],
      [19963, 'Sweeper', 'Let me clear a path for you.'],
    ],
  ],
  'b2-03-circuit-active-command-rustborn': [
    7455,
    [
      [0, '', 'Dispatch puts the call through to you.'],
      [3460, 'Rustborn', 'We can put a vehicle under it if the road company takes a check.'],
    ],
  ],
  'b2-04-circuit-recording-rustborn': [
    17978,
    [
      [0, '', 'One by one, the other lines come in.'],
      [3988, 'Ironbloom', "We're paying the current on that lamp. Who's driving?"],
      [7635, 'Aurelia', 'We took your last one.'],
      [9710, 'Chitin', "There's an entrance below. It would have to leave the brush."],
      [13865, 'Glassbone', 'How long has it been out there?'],
      [16100, 'Dispatch', 'Since the first night.'],
    ],
  ],
  'yard-1': [
    12856,
    [
      [0, '', 'The Striker crosses the white paint.'],
      [3282, '', 'All the lamps go out, except one, over the lathe.'],
      [7394, '', 'On the workshop floor, a half-finished vehicle stands up on its wheels.'],
    ],
  ],
  'yard-2': [
    19323,
    [
      [0, '', 'For a few seconds, the Bell does exactly what everyone hoped.'],
      [6614, '', 'The clerk strikes the first district off the list.'],
      [10181, 'Clerk', 'Helios away. Next, Triad.'],
      [12816, 'Triad', "We're up already."],
      [14651, 'Clerk', 'Can you put somebody on who can see the street?'],
      [17344, 'Triad', 'I can see underneath it.'],
    ],
  ],
  'yard-3': [
    16807,
    [
      [0, '', 'A drain cover lifts half an inch.'],
      [3505, '', 'Water stands up in a clear column, with a fish turning inside.'],
      [8879, '', 'Across the canal, a laundromat lifts out of the row.'],
      [12629, '', 'In its window, our own street rises faster.'],
    ],
  ],
  'yard-4': [
    19427,
    [
      [0, '', 'Under the sea, the roots have joined the platforms together.'],
      [5281, '', 'Every stop on the line has called for passage.'],
      [8594, '', 'Tack trips the spare ring into place. For one beautiful turn it holds.'],
      [15319, '', 'Then the teeth of the first ring come up through the second.'],
    ],
  ],
  'yard-5': [
    16239,
    [
      [0, '', 'A square of cottages takes the polar shelf up with it.'],
      [5267, '', 'Three old quarry cuts open all the way down to light.'],
      [9661, '', 'The sea rises in shining ropes and breaks into a billion pieces of ice.'],
    ],
  ],
  'yard-6': [
    12417,
    [
      [0, '', 'A highway sign points into space.'],
      [3510, '', 'Behind it hangs Vesper, with three bright wounds around the pole.'],
      [8569, '', 'On the Striker’s little tray, a circle of ticket paper.'],
    ],
  ],
  'after-pool': [
    17271,
    [
      [0, '', 'Eleven months later, under the old municipal pool,'],
      [4598, '', 'all five commands bring a piece of the new case.'],
      [8625, '', 'A runner carries a Core into the yard. A machine finishes early.'],
      [14117, '', 'For once, the roof stays on.'],
    ],
  ],
  'after-hospital': [
    15051,
    [
      [0, '', 'The drawings go out free.'],
      [2878, '', 'Before the broadcast ends,'],
      [4736, '', 'two armies have laid claim to a Core on the hospital roof.'],
      [9781, '', 'By dawn, a construction yard stands at either end of the avenue.'],
    ],
  ],
  'after-ironbloom': [
    13065,
    [
      [0, '', 'At six minutes past six, Tack reaches your old number.'],
      [5529, '', 'He asks for a name instead.'],
      [8616, '', 'You give him the name of the street on the outside of the gate.'],
    ],
  ],
  'after-glassbone': [
    10453,
    [
      [0, '', 'Pell switches off the collective line. She gets it wrong twice.'],
      [5310, '', 'The third time through, she plays the whole departure chime by herself.'],
    ],
  ],
  'after-chitin': [
    12169,
    [
      [0, '', 'You turn the drawing over to share it.'],
      [3182, '', 'In one corner, in scratches small enough to miss, are two words. For you.'],
      [10296, '', 'You fold it back up.'],
    ],
  ],
  'after-aurelia': [
    14997,
    [
      [0, '', 'Orris calls to file a claim for the loss of one planet.'],
      [5688, '', 'June gets as far as the box for the name of the owner.'],
      [10542, '', 'They spend the rest of the afternoon on the line.'],
    ],
  ],
  'after-rustborn': [
    13048,
    [
      [0, '', 'Sunday’s odometer turns through a long row of zeroes.'],
      [4908, '', 'She switches off the engine.'],
      [7408, '', 'For the first time in eighty-four years,'],
      [10008, '', 'you hear somebody knocking on the front door.'],
    ],
  ],
};
export function sceneTrack(id: string): BroadcastRecording {
  const [durationMs, lines] = edits[id];
  return Object.freeze({
    path: `./assets/sfx/voices/en/campaign/broadcasts/${id}.mp3`,
    durationMs,
    // Let the chime answer the words "The tram rings twice" in the opening.
    chimeAtMs: id === 'of-06-intact-vesper-two-notes' ? 10716 : 0,
    cues: Object.freeze(
      lines.map(([startMs, speaker, text], i) =>
        Object.freeze({
          startMs,
          speaker,
          text,
          endMs: lines[i + 1]?.[0] ?? durationMs,
        })
      )
    ),
  });
}
