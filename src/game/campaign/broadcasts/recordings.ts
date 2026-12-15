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
  [5456, '', 'He calls the mayor of Sunday to the microphone.'],
  [8256, 'Orris', 'Madam Mayor, how many people live in Sunday?'],
  [11668, 'Sunday', 'In winter or in summer?'],
  [13968, 'Orris', 'Today.'],
  [15163, 'Sunday', "Well, there's a fellow asleep in the washhouse. He got on at the harbor."],
  [19843, 'Sunday', "I haven't had the heart to ask if he's staying."],
  [22438, 'Orris', 'I have places for six hundred. Tell me how many you want.'],
];
const edits: Readonly<Record<string, Edit>> = {
  'of-01-red-bathing-cap': [
    14180,
    [
      [0, '', 'Somebody tied a red bathing cap to the mirror of the Number Nine.'],
      [4240, '', 'A boy in a yellow coat runs alongside, slapping the windows.'],
      [8720, '', 'His mother catches him by the hood.'],
      [11060, '', 'The luggage racks are full of kitchen chairs.'],
    ],
  ],
  'of-02-municipal-pool': [
    12260,
    [
      [0, '', 'Through the pool windows, a woman stands at the end of the high board.'],
      [4920, '', 'Beyond her, a ship lifts out of the sea on a column of white fire.'],
      [9540, '', 'She waits for the water to settle.'],
    ],
  ],
  'of-03-second-circuit': [
    14576,
    [
      [0, '', 'The tram comes round the bend again. The boy is gone.'],
      [5576, '', 'A tree has grown through the roof and died there.'],
      [8178, '', 'Fifty feet of green water cover the pool.'],
      [11876, '', 'The ticket punch is down to the cardboard.'],
    ],
  ],
  'of-04-anyone-for-the-baths': [
    11276,
    [
      [0, '', 'The driver turns its porcelain face towards the empty seats.'],
      [4645, 'Number Nine Driver', 'Anyone for the baths?'],
      [6278, '', 'The doors open. Seawater pours out onto dry pavement.'],
    ],
  ],
  'of-05-five-waiting-vehicles': [
    17380,
    [
      [0, '', 'A steel wedge idles at the curb.'],
      [3300, '', 'Beside it, a courier balances on a point of glass.'],
      [6900, '', 'Something with too many knees unfolds from a drain.'],
      [10400, '', 'A gold coupe floats above the puddles.'],
      [13440, '', 'Last comes a truck with a kitchen chair bolted to the back.'],
    ],
  ],
  'of-06-intact-vesper-two-notes': [
    15292,
    [
      [0, '', 'Beyond the roofs lies an ocean the color of tea.'],
      [4312, '', 'The city lights still join along the unbroken curve of Vesper.'],
      [8792, '', 'The tram rings twice.'],
      [10992, '', 'Somewhere under the ocean, something very big rings back.'],
    ],
  ],
  'b1-01-ticket-booth': [
    15917,
    [
      [0, '', 'The night before the tram came up,'],
      [2340, '', 'a salvager at Pentad Concourse tried to buy half a ticket.'],
      [6320, '', 'His passenger had no legs.'],
      [8580, 'Ticket seller', 'Do you occupy a seat?'],
      [10335, 'Passenger', "I'm occupying his glove compartment."],
      [12970, 'Ticket seller', "Then you'll get an excellent view on the bends."],
    ],
  ],
  'b1-02-first-resonator': [
    16375,
    [
      [0, '', 'At the first note, the whole queue stands up.'],
      [3953, '', 'The salvager lifts his passenger onto the roof of the cab.'],
      [7613, 'Passenger', 'What do I do?'],
      [9208, 'Salvager', 'You listen for the Bell.'],
      [11025, 'Passenger', 'I thought we lost it.'],
      [12780, 'Salvager', "Well, it wouldn't be much of a job if we knew where it was."],
    ],
  ],
  'b1-03-second-note-hum': [
    15763,
    [
      [0, '', 'The second note dies away. Everyone waits.'],
      [4302, 'Passenger', "What's it sound like?"],
      [5961, '', 'The salvager starts to hum. Someone picks a different note.'],
      [10701, '', 'Soon the whole platform is singing, each in a slightly different key.'],
    ],
  ],
  'b1-04-dawn-ticket-disk': [
    7375,
    [
      [0, '', 'At dawn, the Number Nine climbs the ramp.'],
      [3675, '', 'A little circle of ticket paper falls through a hole in the floor.'],
    ],
  ],
  'b2-01-closed-section': [
    16538,
    [
      [0, '', 'A call comes in from the end of the viaduct.'],
      [3215, '', 'Under a white lamp, a street sweeper waits.'],
      [6355, '', 'Its brush is down to a few stiff wires.'],
      [9455, 'Sweeper', 'It says every twenty minutes.'],
      [12090, 'Dispatch', "You're calling from a closed section."],
      [14383, 'Sweeper', "Where's the open section?"],
    ],
  ],
  'b2-02-nine-floors-overhead': [
    12985,
    [
      [0, '', 'The nearest medicine route passes within a few yards of the stop.'],
      [4360, '', "Then somebody turns the map sideways. It's nine floors up."],
      [8980, 'Dispatch', 'Can you get up stairs?'],
      [11055, 'Sweeper', "Going down's all right."],
    ],
  ],
  'b2-03-circuit-active-command-ironbloom': [
    6806,
    [
      [0, '', 'Dispatch puts the call through to you.'],
      [3159, 'Ironbloom', "We're paying the current on that lamp. Who's driving?"],
    ],
  ],
  'b2-04-circuit-recording-ironbloom': [
    17730,
    [
      [0, '', 'One by one, the other lines come in.'],
      [3534, 'Rustborn', 'We can put a vehicle under it if the road company takes a check.'],
      [7680, 'Aurelia', 'We took your last one.'],
      [9835, 'Chitin', "There's an entrance below. It would have to leave the brush."],
      [13830, 'Glassbone', 'How long has it been out there?'],
      [16044, 'Dispatch', 'Since the first night.'],
    ],
  ],
  'b2-05-june-stop-number': [
    10394,
    [
      [0, '', 'The sweeper goes back to work on its little patch of road.'],
      [4133, 'June', 'Can you leave the brush?'],
      [6602, 'Sweeper', 'Can you leave your face?'],
      [8576, 'June', 'Give me the stop number.'],
    ],
  ],
  'b3-01-opening-exchange': [
    28230,
    [...HEARING_OPENING, [26113, 'Sunday', "I'd like you to come down here a minute."]],
  ],
  'b3-03-baths-testimony': [
    19460,
    [
      [0, '', 'Under the baths, Nim found a living root across the clean ditch.'],
      [4884, '', 'Six thousand people were sleeping above it.'],
      [8220, '', 'She lowered the Bell into the diving well. Ila reversed the pumps.'],
      [13040, '', 'Pell signed a false receipt.'],
      [15280, '', 'Nim slipped through the floor of the freight lift, into the quarry rooms.'],
    ],
  ],
  'b3-04-porcelain-switch': [
    19723,
    [
      [0, '', "Orris steps into Sunday's kitchen."],
      [2840, '', 'A child has written the names of the districts on the floor in pencil.'],
      [7280, '', 'Sunday reaches for a porcelain switch.'],
      [9940, 'Sunday', "Set your heel on Helios. That's right. Now tap."],
      [14475, 'Orris', 'How old is that switch?'],
      [16688, 'Sunday', 'Older than you. Younger than me.'],
    ],
  ],
  'b3-05-ticket-601-vote': [
    27259,
    [
      [0, '', 'Orris takes a little paper bird from his pocket.'],
      [3704, '', 'He smooths it flat against the doorframe.'],
      [6524, 'Orris', 'Can you swear to forty of them?'],
      [8912, 'Sunday', 'No.'],
      [10049, 'Sunday', "Can you look me in the eye and tell me what you'll do with ticket"],
      [13181, 'Sunday', 'six hundred and one?'],
      [14403, 'Orris', 'I was going to sit down with whoever had it.'],
      [17464, 'Orris', 'I thought it might help if somebody stayed.'],
      [20019, '', 'Sunday pulls up a chair.'],
      [22059, '', 'Together they sit through the vote to run the line across all forty districts.'],
    ],
  ],
  'b3-06-very-big-car': [
    15527,
    [
      [0, '', 'In the hall, Orris finds the sweeper brushing the carpet.'],
      [4700, '', 'He asks how it got here.'],
      [6620, '', 'Outside, a fan of fine scratches runs down the back window of'],
      [10840, '', "the Directorate's limousine."],
      [12820, 'Sweeper', 'Somebody sent a very big car.'],
    ],
  ],
  'b2-03-circuit-active-command-glassbone': [
    5373,
    [
      [0, '', 'Dispatch puts the call through to you.'],
      [3159, 'Glassbone', 'How long has it been out there?'],
    ],
  ],
  'b2-04-circuit-recording-glassbone': [
    19163,
    [
      [0, '', 'One by one, the other lines come in.'],
      [3534, 'Ironbloom', "We're paying the current on that lamp. Who's driving?"],
      [7181, 'Rustborn', 'We can put a vehicle under it if the road company takes a check.'],
      [11327, 'Aurelia', 'We took your last one.'],
      [13482, 'Chitin', "There's an entrance below. It would have to leave the brush."],
      [17477, 'Dispatch', 'Since the first night.'],
    ],
  ],
  'b2-03-circuit-active-command-chitin': [
    7154,
    [
      [0, '', 'Dispatch puts the call through to you.'],
      [3159, 'Chitin', "There's an entrance below. It would have to leave the brush."],
    ],
  ],
  'b2-04-circuit-recording-chitin': [
    17382,
    [
      [0, '', 'One by one, the other lines come in.'],
      [3534, 'Ironbloom', "We're paying the current on that lamp. Who's driving?"],
      [7181, 'Rustborn', 'We can put a vehicle under it if the road company takes a check.'],
      [11327, 'Aurelia', 'We took your last one.'],
      [13482, 'Glassbone', 'How long has it been out there?'],
      [15696, 'Dispatch', 'Since the first night.'],
    ],
  ],
  'b2-03-circuit-active-command-aurelia': [
    5314,
    [
      [0, '', 'Dispatch puts the call through to you.'],
      [3159, 'Aurelia', 'We took your last one.'],
    ],
  ],
  'b2-04-circuit-recording-aurelia': [
    19222,
    [
      [0, '', 'One by one, the other lines come in.'],
      [3534, 'Ironbloom', "We're paying the current on that lamp. Who's driving?"],
      [7181, 'Rustborn', 'We can put a vehicle under it if the road company takes a check.'],
      [11327, 'Chitin', "There's an entrance below. It would have to leave the brush."],
      [15322, 'Glassbone', 'How long has it been out there?'],
      [17536, 'Dispatch', 'Since the first night.'],
    ],
  ],
  'b3-01-opening-exchange-break': [26113, HEARING_OPENING],
  'b3-02-aurelia-signal-break': [
    7725,
    [
      [0, '', 'The mayor leans forward. Her mouth moves.'],
      [4025, '', 'Across Helios, every receiver goes quiet.'],
    ],
  ],
  'b3-02-aurelia-spire-restored': [
    7380,
    [
      [0, '', 'High above Helios, the last section of the Spire locks into place.'],
      [5260, '', "The mayor's voice comes through."],
    ],
  ],
  'b3-06-very-big-car-june': [
    19535,
    [
      [0, '', 'In the hall, Orris finds the sweeper brushing the carpet.'],
      [4700, '', 'He asks how it got here.'],
      [6620, '', 'Outside, a fan of fine scratches runs down the back window of'],
      [10840, '', "the Directorate's limousine."],
      [12820, 'Sweeper', 'Somebody sent a very big car. I know your voice from the viaduct, Director.'],
      [18060, 'Sweeper', 'Let me clear a path for you.'],
    ],
  ],
  'b2-03-circuit-active-command-rustborn': [
    7305,
    [
      [0, '', 'Dispatch puts the call through to you.'],
      [3159, 'Rustborn', 'We can put a vehicle under it if the road company takes a check.'],
    ],
  ],
  'b2-04-circuit-recording-rustborn': [
    17231,
    [
      [0, '', 'One by one, the other lines come in.'],
      [3534, 'Ironbloom', "We're paying the current on that lamp. Who's driving?"],
      [7181, 'Aurelia', 'We took your last one.'],
      [9336, 'Chitin', "There's an entrance below. It would have to leave the brush."],
      [13331, 'Glassbone', 'How long has it been out there?'],
      [15545, 'Dispatch', 'Since the first night.'],
    ],
  ],
};

export function sceneTrack(id: string): BroadcastRecording {
  const [durationMs, lines] = edits[id];
  return Object.freeze({
    path: `./assets/sfx/voices/en/campaign/broadcasts/${id}.mp3`,
    durationMs,
    // Let the chime answer the words "The tram rings twice" in the opening.
    chimeAtMs: id === 'of-06-intact-vesper-two-notes' ? 10000 : 0,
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
