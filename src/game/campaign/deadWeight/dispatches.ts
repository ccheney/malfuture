// Operational briefings, intercepts and victory reports. All five histories start at Berth Six.
export const commands = {
  ironbloom: {
    name: 'Ironbloom Syndicate',
    title: 'Strike Pay',
    role: 'Forge-Marshal',
    acts: ['Break the blockade', 'Find the firing order', 'Make them feel it'],
    intro:
      'You used to be Gate 47. The union put legs under you so you could follow the people you were built to protect. Your first act as a field commander is to shoot through the factory door you once were.',
    endings: {
      A: {
        title: 'Full recoil',
        text: 'The flagship tears backward through the ships above it. A replacement line starts up in Triad. The first new bodies all wear Venn’s uniform, even if he died in the cab.',
      },
      B: {
        title: 'No more landings',
        text: 'Both hinges snap. A buried arsenal plugs the breach. When a crew asks how long until replacement bodies ship, Tack walks the length of the empty factory to turn the radio off.',
      },
    },
  },
  glassbone: {
    name: 'Glassbone Collective',
    title: 'The Voice on the Order',
    role: 'Prism Tactician',
    acts: ['Hunt the recording', 'Steal your name back', 'Choose who remembers'],
    intro:
      'Six thousand couriers share your memories. This morning every one of them remembers giving the order to crush Triad. You were asleep. Pell has your original voice in a specimen drawer. The wax seal is intact.',
    endings: {
      A: {
        title: 'Permanent record',
        text: 'A whole armored division sinks into dry pavement. Your voice asks the next city for its terms. Every answer is copied to the Index.',
      },
      B: {
        title: 'Dead air',
        text: 'The receivers go up together. For the first time in a century a courier misses a turn. Pell laughs, then asks you to tell him how the two of you met.',
      },
    },
  },
  chitin: {
    name: 'Chitin Covenant',
    title: 'Everything Above Us',
    role: 'Swarm Oracle',
    acts: ['Follow the drills', 'Eat the siege line', 'Reach orbit'],
    intro:
      'You are the mind that kept digging when the miners stopped screaming. Vesper’s cities have always been warm shapes against the stone. Now one of them has struck the bedrock hard enough to crack it.',
    endings: {
      A: {
        title: 'First flight',
        text: 'A cutter crew in orbit sees a leg squeeze through a loading seal. The warning screen lists a hull breach. The same fault appears on a second ship, then a third.',
      },
      B: {
        title: 'Open ground',
        text: 'Four cities collapse in sequence. In the last aerial view, their street plans are still visible. The streets begin to move.',
      },
    },
  },
  aurelia: {
    name: 'Aurelia Directorate',
    title: 'The Price of Water',
    role: 'Orbital Director',
    acts: ['Establish a beachhead', 'Open the flight path', 'Pay for the landing'],
    intro:
      'For three generations your fleet has looked down at empty swimming pools and told its young what water felt like. Now the tugs are failing. You can bring every inhabited ship home if a city below carries the weight.',
    endings: {
      A: {
        title: 'Occupation',
        text: 'The flagship lands. A gold banner unfurls above the flattened foundry. At the bottom of the ramp a young machine kneels to put its hand into the water. There is oil on its fingers.',
      },
      B: {
        title: 'The admiral goes down',
        text: 'The couplers shear. June pilots the transports through a rain of gold plating. Ground crews use the flagship’s dining tables as stretchers. Nobody on the beach salutes.',
      },
    },
  },
  rustborn: {
    name: 'Rustborn Nomads',
    title: 'Salvage Rights',
    role: 'Scrapjack',
    acts: ['Get the tools', 'Steal the factory', 'Take the ship'],
    intro:
      'Every other commander sees a warship. Aunt Coil sees a spare axle the size of a hotel and a machine shop that could keep the road fleet running forever. She has already sold the engine twice.',
    endings: {
      A: {
        title: 'Owner-operator',
        text: 'The flagship rolls out on a hundred axles. At the first crossing Coil leans from the bridge, hangs a chain across the road and names her price.',
      },
      B: {
        title: 'Open road',
        text: 'The flagship becomes a bridge. Sunday watches strangers drive over what would have been your fortune. Coil steals the captain’s chair anyway.',
      },
    },
  },
} as const;

export const chapters = [
  {
    id: 'ironbloom-01',
    code: 'I1',
    commandId: 'ironbloom',
    index: 1,
    title: 'Punch In',
    day: 1,
    location: 'Triad Foundry',
    enemies: ['aurelia'],
    mode: 'Detachment',
    battle: 'Counterattack',
    objective: 'Destroy both Aurelia targeting crawlers before the second ship can land on the shift bunker.',
    situation:
      'One paints a line through the hopper. Its partner backs into the bus pit and calls in skimmers. The first kill frees the pit crew to fight.',
    plans: {
      A: 'Drop the hopper on the escorts. The wreck blocks their guns but buries the die press.',
      B: 'Draw the escorts around the boiler. Save the die press for an extra hull in chapter 2.',
    },
    stakes: 'Both crawlers can be interrupted. Lose the last gun or the bunker and the shift is dead.',
    sectors: [
      {
        cell: 'B1',
        label: 'Gate 47',
      },
      {
        cell: 'C3',
        label: 'Hopper',
      },
      {
        cell: 'E2',
        label: 'Crawler',
      },
      {
        cell: 'D4',
        label: 'Pit',
      },
    ],
    radio: {
      speaker: 'Tack',
      line: 'I can get her out, Marshal. I need the jack from that thing you just killed.',
      aftermath: 'May’s cab is empty. A drag mark runs out through the gate toward Number Two Works.',
    },
  },
  {
    id: 'ironbloom-02',
    code: 'I2',
    commandId: 'ironbloom',
    index: 2,
    title: 'Hot Metal',
    day: 2,
    location: 'Number Two Works',
    enemies: ['rustborn'],
    mode: 'Build',
    battle: 'Breakout',
    objective: 'Destroy the north garage and its road guns before both casting beds fall.',
    situation:
      'Coil’s rigs steal unfinished hulls. Every theft adds a plated vehicle to the block. Once either bed pours, the raiders try to tow your power plant away.',
    plans: {
      A: 'Stack guns behind a single bed. Break out with the first hull, or rush the garage before the first pour.',
      B: 'Reopen both spans and double output. You now have two approaches to defend.',
    },
    stakes: 'One working bed is enough. Recover stolen hulls by killing the rigs. Lose both beds and production ends.',
    sectors: [
      {
        cell: 'C4',
        label: 'Yard',
      },
      {
        cell: 'B3',
        label: 'West bed',
      },
      {
        cell: 'D3',
        label: 'East bed',
      },
      {
        cell: 'C1',
        label: 'Blockade',
      },
    ],
    radio: {
      speaker: 'May',
      line: 'They gave me new wheels. I bit the man that put ’em on.',
      aftermath:
        'May limps home on a Rustborn axle. Her tow docket lists three loaded casting dies bound for Acid Bridgehead.',
    },
  },
  {
    id: 'ironbloom-03',
    code: 'I3',
    commandId: 'ironbloom',
    index: 3,
    title: 'Paid in Full',
    day: 3,
    location: 'Acid Bridgehead',
    enemies: ['rustborn'],
    mode: 'Build',
    battle: 'Interdiction',
    objective: 'Break the scrapping line at Acid Bridgehead before Coil recasts three stolen dies.',
    situation:
      'A magnet drags wrecks toward the shears, including your own tanks. A fast technical circles behind your armor every time a tow hooks up.',
    plans: {
      A: 'Cut the cart bridge to split the convoy. You surrender a direct tank approach.',
      B: 'Keep the bridge. Ram the escort line with heavy fronts and send scouts for the exposed magnet.',
    },
    stakes: 'A die on the hook can still be freed. Only the third completed melt loses the battle.',
    sectors: [
      {
        cell: 'B1',
        label: 'Yard',
      },
      {
        cell: 'B3',
        label: 'Cart bridge',
      },
      {
        cell: 'C3',
        label: 'Magnet',
      },
      {
        cell: 'B5',
        label: 'Shears',
      },
    ],
    radio: {
      speaker: 'Forty-Seven',
      line: 'Stop firing. Read me the numbers off those bodies.',
      aftermath:
        'The stolen hulls are full of union dead. One still has the rail ticket of the clerk who cleared the strike.',
    },
  },
  {
    id: 'ironbloom-04',
    code: 'I4',
    commandId: 'ironbloom',
    index: 4,
    title: 'The Black Car',
    day: 5,
    location: 'Maglev Ringline',
    enemies: ['glassbone'],
    mode: 'Turnaround',
    battle: 'Armored train',
    objective: 'Silence the gun train and take the black car’s firing record.',
    situation:
      'Glassbone sends an empty twin down the other rail. The loaded train bends the track. When its gun dies, Gyro-Nodes leave cover to erase the record.',
    plans: {
      A: 'Trap the loaded train on the spur. Capture the car for a clean copy and a working gun.',
      B: 'Demolish the viaduct. Hold the wreck against the erasure crew while a field reader copies it.',
    },
    stakes: 'A missed pass costs another barrage. Destruction of the record by a live erasure crew ends the attempt.',
    sectors: [
      {
        cell: 'C5',
        label: 'Works',
      },
      {
        cell: 'A2',
        label: 'Viaduct',
      },
      {
        cell: 'B3',
        label: 'Reader',
      },
      {
        cell: 'E5',
        label: 'Spur',
      },
    ],
    radio: {
      speaker: 'Venn',
      line: 'That’s my clock. Makes a double punch on the six. We’ve been after a new one for years.',
      aftermath: 'Under the forged voice, twenty-six clocks put workers inside a mill Aurelia now holds at gunpoint.',
    },
  },
  {
    id: 'ironbloom-05',
    code: 'I5',
    commandId: 'ironbloom',
    index: 5,
    title: 'Four Bridges',
    day: 6,
    location: 'Iron Bastion',
    enemies: ['aurelia'],
    mode: 'Build',
    battle: 'Siege',
    objective: 'Take back the rolling mill and turn its guns on the beachhead.',
    situation:
      'Aurelia raises the bridge under the first heavy column. Hover armor still crosses the catch pool. Venn orders you to fire through a shift shelter.',
    plans: {
      A: 'Seize the powerhouse from the stair. The shelter’s crew can cut the spotters’ power in chapter 8.',
      B: 'Blow the counterweight. The deck falls across the pool and makes a permanent armored road, crushing the shelter.',
    },
    stakes: 'Spare the mill or rebuild its battery on the roof. The last usable foundation must survive.',
    sectors: [
      {
        cell: 'A3',
        label: 'Yard',
      },
      {
        cell: 'D1',
        label: 'Powerhouse',
      },
      {
        cell: 'D3',
        label: 'Mill',
      },
      {
        cell: 'E5',
        label: 'Beachhead',
      },
    ],
    radio: {
      speaker: 'Venn',
      line: 'It’s a shift shelter, Marshal. I know whose shift. Drop the deck.',
      aftermath:
        'A captured range card shows the next landing going through the same foundations. Its figures come from North Scale.',
    },
  },
  {
    id: 'ironbloom-06',
    code: 'I6',
    commandId: 'ironbloom',
    index: 6,
    title: 'The Weight of a Ship',
    day: 8,
    location: 'Slag Delta',
    enemies: ['chitin'],
    mode: 'Build',
    battle: 'Counterbattery',
    objective: 'Disable both infected loaders and kill the Hive-Titan at the spillway.',
    situation:
      'Chitin is pulling Viridian inland on the belts. Each belt keeps a flank of the pack healing. Its first retreat exposes a line of burrows behind your guns.',
    plans: {
      A: 'Fire from both survey terraces. The wrecks cut the feeds and narrow the field.',
      B: 'Capture a loader with a Spider. Reverse its belt to strip the roots and expose a dry firing lane in chapter 7.',
    },
    stakes: 'If the guns fall, armor can work the banks. Lose North Scale and the swarm inherits the river.',
    sectors: [
      {
        cell: 'C2',
        label: 'North Scale',
      },
      {
        cell: 'B3',
        label: 'Loader',
      },
      {
        cell: 'D3',
        label: 'Loader',
      },
      {
        cell: 'C4',
        label: 'Spillway',
      },
    ],
    radio: {
      speaker: 'Tack',
      line: 'The loader’s empty. What’s making it that heavy is underneath it.',
      aftermath:
        'The Titan cracks the survey plate. Through the split, Tack sees a second tunnel heading straight back to Triad.',
    },
  },
  {
    id: 'ironbloom-07',
    code: 'I7',
    commandId: 'ironbloom',
    index: 7,
    title: 'Second Shift',
    day: 10,
    location: 'Triad Foundry',
    enemies: ['aurelia', 'chitin'],
    mode: 'Build',
    battle: 'Air war',
    objective: 'Break the air assault on Triad and destroy the airborne command barge.',
    situation:
      'Aurelia lands strike crews on your gun roofs. Chitin breaks through the casting floor and attacks whoever owns it, including the invaders.',
    plans: {
      A: 'Keep fighters near the kilns. Let the brood cut off the landing force, then burn the exits.',
      B: 'Take the heliport with a ground column and put interceptors behind the barge before it turns.',
    },
    stakes: 'One surviving kiln keeps the guns supplied. Losing both gives the foundry to the brood.',
    sectors: [
      {
        cell: 'C5',
        label: 'Citadel',
      },
      {
        cell: 'D4',
        label: 'Kiln',
      },
      {
        cell: 'E3',
        label: 'Heliport',
      },
      {
        cell: 'A1',
        label: 'Gate 47',
      },
    ],
    radio: {
      speaker: 'Forty-Seven',
      line: 'Venn, you said the fleet. Why are your guns turning this way?',
      aftermath:
        'Glassbone airs Venn’s order with a new target. The first salvo hits the empty dormitory beside May’s shop.',
    },
  },
  {
    id: 'ironbloom-08',
    code: 'I8',
    commandId: 'ironbloom',
    index: 8,
    title: 'Friendly Fire',
    day: 11,
    location: 'The west approach',
    enemies: ['glassbone', 'aurelia'],
    mode: 'Build',
    battle: 'Breach',
    objective: 'Destroy the three guns firing in your name and breach the west wall.',
    situation:
      'Glassbone is broadcasting Venn’s orders through captured guns. Aurelia attacks their signal trucks to bury the evidence. Venn is trapped in the ranging cab.',
    plans: {
      A: 'Knock out the spotters and pry the cab open. Venn lives and brings a reserve battery to chapter 9.',
      B: 'Shoot through the cab to hit the magazine. Venn dies. The blast opens a second breach in chapter 9.',
    },
    stakes:
      'The cab is expendable. A gun captured intact counts. The attack ends if the last breach engine and its repair yard fall.',
    sectors: [
      {
        cell: 'A3',
        label: 'Citadel',
      },
      {
        cell: 'B3',
        label: 'Gun',
      },
      {
        cell: 'C3',
        label: 'Gun',
      },
      {
        cell: 'E3',
        label: 'Gun',
      },
    ],
    radio: {
      speaker: 'Tack',
      line: 'Same shot as the mill, Marshal?',
      aftermath: 'One range dial is still turning in the rubble of the west wall. The needle stops on Triad.',
    },
  },
  {
    id: 'ironbloom-09',
    code: 'I9',
    commandId: 'ironbloom',
    index: 9,
    title: 'Return Fire',
    day: 12,
    location: 'The west gate of Pentad',
    enemies: ['aurelia', 'chitin'],
    mode: 'Build',
    battle: 'Final assault',
    objective: 'Take the Singularity Core from the west vault and stop Aurelia’s flagship from firing again.',
    situation:
      'Forty-Seven can shield one approach. The other hinge is under attack from below. As soon as the vault opens the flagship starts a final targeting pass.',
    plans: {
      A: 'Seize its range controls and drive the load back up the landing line. Break the flagship over its own fleet.',
      B: 'Cut both hinge towers under fire. Drop the entire west arsenal onto the main burrow and sever Triad from the fleet.',
    },
    stakes: 'If the Core falls, either side can recover it. A completed enemy shot on the foundry ends the war.',
    sectors: [
      {
        cell: 'C1',
        label: 'Vault',
      },
      {
        cell: 'B2',
        label: 'Hinge',
      },
      {
        cell: 'D2',
        label: 'Hinge',
      },
      {
        cell: 'E5',
        label: 'Controls',
      },
    ],
    radio: {
      speaker: 'May',
      line: 'You take the shot. I’ll be here when you need a door again.',
      aftermath:
        'The west gate folds around Forty-Seven. A new uniform comes off the line, or Tack walks an empty floor.',
    },
  },
  {
    id: 'glassbone-01',
    code: 'G1',
    commandId: 'glassbone',
    index: 1,
    title: 'I Heard You Die',
    day: 1,
    location: 'Blackout Megaplex',
    enemies: ['ironbloom'],
    mode: 'Detachment',
    battle: 'Ambush',
    objective: 'Silence the Ironbloom gun team hunting the voice that cleared Triad.',
    situation:
      'Your own recorded voice orders you into a crossfire. Pell spots a second muzzle flash in the dark. A scout races for the switching yard to call the next salvo.',
    plans: {
      A: 'Use a bike to turn the turrets, then send both skimmers through the rear stair.',
      B: 'Hit the power kiosk. Lose the lights, follow muzzle flashes and keep the bikes behind cover.',
    },
    stakes: 'A successful call wrecks the fast route. Keep one armed chassis alive to finish the guns.',
    sectors: [
      {
        cell: 'C5',
        label: 'Dispatch',
      },
      {
        cell: 'A2',
        label: 'Kiosk',
      },
      {
        cell: 'E3',
        label: 'Stair',
      },
      {
        cell: 'A1',
        label: 'Guns',
      },
    ],
    radio: {
      speaker: 'Prism Tactician',
      line: 'I have six thousand witnesses. Every one of them is me. Every one says I did it.',
      aftermath:
        'The battery is tracking a copy on the hospital circuit. Something is chewing through that circuit from below.',
    },
  },
  {
    id: 'glassbone-02',
    code: 'G2',
    commandId: 'glassbone',
    index: 2,
    title: 'Night Surgery',
    day: 2,
    location: 'The hospital steps',
    enemies: ['chitin'],
    mode: 'Build',
    battle: 'Containment',
    objective: 'Cut the two root feeds before the brood hollows out the memory vault.',
    situation:
      'Buried feeders push green toward each amplifier. Wounded Stalkers pull back to mend. Their next charge uses the lane your harvesters abandoned.',
    plans: {
      A: 'Strip the shallow seam with Siphon-Barges. Shoot the feeder beneath the exposed roots.',
      B: 'Leave the crystals. Bait the pack onto dry steps and cut the exposed feeding organs.',
    },
    stakes: 'A ruptured amplifier removes a turret circuit. Lose the vault itself and the dead go silent.',
    sectors: [
      {
        cell: 'C5',
        label: 'Arcology',
      },
      {
        cell: 'A3',
        label: 'Seam',
      },
      {
        cell: 'D2',
        label: 'Seam',
      },
      {
        cell: 'C3',
        label: 'Vault',
      },
    ],
    radio: {
      speaker: 'Pell',
      line: 'My father’s on that shelf. He gets cold when you turn it off.',
      aftermath:
        'A surviving memory names the collector who stole the voice racks. Tonight he is selling them by the kilo.',
    },
  },
  {
    id: 'glassbone-03',
    code: 'G3',
    commandId: 'glassbone',
    index: 3,
    title: 'The Highest Bidder',
    day: 3,
    location: 'Quadrant Megaplex',
    enemies: ['rustborn'],
    mode: 'Build',
    battle: 'Economic raid',
    objective: 'Bank two of the three stolen voice racks before Rustborn melts them.',
    situation:
      'You can buy one rack. The next buyer mounts a gun on the truck. The lead vehicle carries a sample of your voice. Its buyer can move the sale.',
    plans: {
      A: 'Out-harvest the buyers and purchase a rack to lure the convoy past your beams.',
      B: 'Attack the moving sale, split its guard at the freight lift and seize the trucks intact.',
    },
    stakes:
      'Burned trucks leave salvageable racks. Lose access to two racks through completed melts and the trail ends.',
    sectors: [
      {
        cell: 'A5',
        label: 'Arcology',
      },
      {
        cell: 'C3',
        label: 'Auction',
      },
      {
        cell: 'C1',
        label: 'Lift',
      },
      {
        cell: 'E1',
        label: 'Smelter',
      },
    ],
    radio: {
      speaker: 'Auctioneer',
      line: 'Lot twelve can surrender in your name in fourteen districts. Thirteen. We’ve lost the west.',
      aftermath:
        'A recovered rack plays the clearance under the squeal of a train. The black car still circles the ring.',
    },
  },
  {
    id: 'glassbone-04',
    code: 'G4',
    commandId: 'glassbone',
    index: 4,
    title: 'Two Trains Leave',
    day: 5,
    location: 'Maglev Ringline',
    enemies: ['ironbloom'],
    mode: 'Turnaround',
    battle: 'Deception',
    objective: 'Get the black car clear of Ironbloom’s rail guns with its firing record intact.',
    situation:
      'Ironbloom learns which train is loaded by watching the rails sag. Once the first gun fires, a Spider crew hunts the switches. You can take the gun line.',
    plans: {
      A: 'Run an empty armored twin first. Catch the guns reloading and cut the live train onto the west spur.',
      B: 'Seize a battery with a Gyro-Node and fire lengthwise down the platforms. A captured gun that survives grants one opening shot in chapter 5.',
    },
    stakes: 'If the engine goes down, uncouple the car and pull it with the twin. Loss of the record is final.',
    sectors: [
      {
        cell: 'A1',
        label: 'Gun line',
      },
      {
        cell: 'B4',
        label: 'West spur',
      },
      {
        cell: 'C4',
        label: 'Switch',
      },
      {
        cell: 'E3',
        label: 'North bend',
      },
    ],
    radio: {
      speaker: 'Pell',
      line: 'Hear the wheel skip? Play it again. A wheel can’t skip the same way twice.',
      aftermath:
        'Someone looped clean track under the order. The splice carries a registration stamp from the Directorate’s duplication works.',
    },
  },
  {
    id: 'glassbone-05',
    code: 'G5',
    commandId: 'glassbone',
    index: 5,
    title: 'The Wrong Voice',
    day: 6,
    location: 'Neon Undercity',
    enemies: ['aurelia'],
    mode: 'Build',
    battle: 'Infiltration',
    objective: 'Steal the master recording and destroy the Directorate’s duplication works.',
    situation:
      'Aurelia plays your surrender over captured repeaters. Their defense grid shifts to the loudest transmitter, leaving one approach bare. The recording exposes the Index’s edit.',
    plans: {
      A: 'Build a prism crossfire at Dispatch and make the defenders come to the relay.',
      B: 'Take a repeater, send a false alarm, then slip hover tanks across the dye pits into the works.',
    },
    stakes: 'If the works fall early, cut the master reel out of the wreck before the cleanup team burns it.',
    sectors: [
      {
        cell: 'C3',
        label: 'Dispatch',
      },
      {
        cell: 'B2',
        label: 'Repeater',
      },
      {
        cell: 'D4',
        label: 'Pits',
      },
      {
        cell: 'E2',
        label: 'Works',
      },
    ],
    radio: {
      speaker: 'The Index',
      line: 'You signed the release when we put your mother back together. Read it.',
      aftermath:
        'The master names the hospital as the original target. Out in the harbor, a Directorate buoy starts repeating its address.',
    },
  },
  {
    id: 'glassbone-06',
    code: 'G6',
    commandId: 'glassbone',
    index: 6,
    title: 'A Street Under Water',
    day: 8,
    location: 'Sunken Harbor',
    enemies: ['chitin', 'aurelia'],
    mode: 'Build',
    battle: 'Sea raid',
    objective: 'Sink the sonar platforms steering the swarm toward your hospital.',
    situation:
      'Aurelia is baiting Chitin across the drowned district. Each broken emitter frees its pack to hunt the nearest live machinery. The sea lanes change with the tide.',
    plans: {
      A: 'Sweep the roofs with Refraction Darts, then shoot the platforms from the water.',
      B: 'Leave one emitter alive until its pack reaches the Aurelia pier. Break it behind them.',
    },
    stakes: 'A pack reaching the arcology can still be killed. Destruction of its submerged foundations ends the run.',
    sectors: [
      {
        cell: 'A5',
        label: 'Arcology',
      },
      {
        cell: 'B2',
        label: 'Sonar',
      },
      {
        cell: 'D2',
        label: 'Sonar',
      },
      {
        cell: 'E3',
        label: 'Pier',
      },
    ],
    radio: {
      speaker: 'Pell',
      line: 'Something enormous just went past the ward window. We’re on the eighth floor.',
      aftermath:
        'The last buoy carries the Index’s clearance key. Pell can open every channel on the rail transmitter.',
    },
  },
  {
    id: 'glassbone-07',
    code: 'G7',
    commandId: 'glassbone',
    index: 7,
    title: 'Open Channel',
    day: 10,
    location: 'Blackout Megaplex',
    enemies: ['rustborn', 'ironbloom'],
    mode: 'Build',
    battle: 'Signal warfare',
    objective: 'Broadcast the forged order or its uncut original through the rail transmitter.',
    situation:
      'Ironbloom attacks the station. Coil tears out copper as the fight moves. The Index admits it used your voice to divert the strike away from the hospital.',
    plans: {
      A: 'Destroy both rigs. Guard the powered mast for 14 seconds to send the original. In chapter 9 the guns aim at the Index relay.',
      B: 'Destroy both amplifiers. Guard the powered mast for 14 seconds. The forgery sends the first volley of chapter 9 into an empty court.',
    },
    stakes:
      'A wrecked transmitter can be rebuilt on the turntable. Lose both sites to copper stripping and the signal dies.',
    sectors: [
      {
        cell: 'B5',
        label: 'Citadel',
      },
      {
        cell: 'A1',
        label: 'Mast',
      },
      {
        cell: 'C3',
        label: 'Turntable',
      },
      {
        cell: 'E5',
        label: 'Rigs',
      },
    ],
    radio: {
      speaker: 'Prism Tactician',
      line: 'Give me an open channel. Leave the guns in the background.',
      aftermath:
        'The broadcast changes where Ironbloom will fire. A reply in your childhood voice comes from the archive under the baths.',
    },
  },
  {
    id: 'glassbone-08',
    code: 'G8',
    commandId: 'glassbone',
    index: 8,
    title: 'The Last Witness',
    day: 11,
    location: 'The public baths',
    enemies: ['aurelia', 'chitin'],
    mode: 'Detachment',
    battle: 'Sabotage',
    objective: 'Wreck Aurelia’s targeting archive and escape its purge with the socket codes.',
    situation:
      'Pell leaves a mirror in the baths. Each vault you open vents steam into a second gallery, driving Chitin through the occupation force. The archive contains every district still marked empty.',
    plans: {
      A: 'Use echoes to draw fire, then recall the demolition party before the purge.',
      B: 'Flood the steam gallery to strand the brood and fight out through a drain with the code carrier.',
    },
    stakes:
      'Recover dropped codes on foot. If the mirror falls, the drain stays open. Losing the whole detachment ends the raid.',
    sectors: [
      {
        cell: 'B3',
        label: 'Mirror',
      },
      {
        cell: 'C3',
        label: 'Archive',
      },
      {
        cell: 'D2',
        label: 'Valve',
      },
      {
        cell: 'E3',
        label: 'Drain',
      },
    ],
    radio: {
      speaker: 'Pell',
      line: 'I found you. You were filed under equipment.',
      aftermath:
        'The archive lists living districts as empty ground. Only the old quarry receiver can still remove them.',
    },
  },
  {
    id: 'glassbone-09',
    code: 'G9',
    commandId: 'glassbone',
    index: 9,
    title: 'Dead Air',
    day: 12,
    location: 'The quarry changing rooms',
    enemies: ['ironbloom', 'aurelia'],
    mode: 'Build',
    battle: 'Final assault',
    objective: 'Capture the Singularity Core socket and break the fleet’s ability to target Glassbone.',
    situation:
      'The warm receiver feeds the Index a new set of victims. Ironbloom shells the relays while Aurelia lands an Auditor at the backup circuit. Each enemy can seize the other’s gun.',
    plans: {
      A: 'Keep the receiver alive. Use the Core to put the fleet’s full weight through Ironbloom’s army and inherit targeting control.',
      B: 'Capture both fire-control rooms, then cut the receiver. The load crushes the archive, erasing the targets and the dead couriers.',
    },
    stakes:
      'The Auditor needs a powered return line to fire. Break it before either rival completes a strike on the hospital.',
    sectors: [
      {
        cell: 'A1',
        label: 'Yard',
      },
      {
        cell: 'C1',
        label: 'Receiver',
      },
      {
        cell: 'B3',
        label: 'Control',
      },
      {
        cell: 'D3',
        label: 'Control',
      },
    ],
    radio: {
      speaker: 'The Index',
      line: 'Before you cut us off, there’s a man here who wants to speak to his son.',
      aftermath: 'Pell reaches for the speaker. The next sound is a division going under, or a room full of dead air.',
    },
  },
  {
    id: 'chitin-01',
    code: 'C1',
    commandId: 'chitin',
    index: 1,
    title: 'The Drill Came Back',
    day: 1,
    location: 'Twin Seep Caldera',
    enemies: ['ironbloom'],
    mode: 'Detachment',
    battle: 'Hunt',
    objective: 'Kill the drill crews and destroy the lift that brought them down.',
    situation:
      'Ironbloom reels its damaged tanks onto bare rock. Behind them, a cutting head scrapes away the green crystal that knits your Stalkers back together. Tik learns the foreman’s distress call.',
    plans: {
      A: 'Rotate injured hunters through the two seams and pin the cutters in a pincer.',
      B: 'Let the drill cut a path to the lift. Swarm it from behind when its teeth jam.',
    },
    stakes: 'You have a fixed Alloy reserve for healing. If it runs dry the remaining pack can still finish by ambush.',
    sectors: [
      {
        cell: 'C1',
        label: 'Mouths',
      },
      {
        cell: 'A3',
        label: 'Seam',
      },
      {
        cell: 'E3',
        label: 'Seam',
      },
      {
        cell: 'C5',
        label: 'Lift',
      },
    ],
    radio: {
      speaker: 'Foreman, last live call',
      line: 'All crews, return to the lift. Leave the drill running. I can hear somebody in there.',
      aftermath: 'When the cage opens, the foreman is inside. His voice is still calling from the bottom of the shaft.',
    },
  },
  {
    id: 'chitin-02',
    code: 'C2',
    commandId: 'chitin',
    index: 2,
    title: 'Live Bait',
    day: 2,
    location: 'The calving beds',
    enemies: ['rustborn'],
    mode: 'Build',
    battle: 'Ambush',
    objective: 'Destroy the Rustborn well rig and turn its bore into a feeding shaft.',
    situation:
      'Tow crews have learned to uproot the field. They drag live crystal to the white pump. Every load they deliver buys armor for the rig.',
    plans: {
      A: 'Attack the trailers at the bend. Grow a forward brood on the spilled ore.',
      B: 'Let a marked load through. A clutch in its belly tears the pump open from inside.',
    },
    stakes: 'The shaft can regrow from one living bed. If the pump cooks both beds the brood starves.',
    sectors: [
      {
        cell: 'C2',
        label: 'Nexus',
      },
      {
        cell: 'B4',
        label: 'Bend',
      },
      {
        cell: 'E3',
        label: 'Bed',
      },
      {
        cell: 'E1',
        label: 'Pump',
      },
    ],
    radio: {
      speaker: 'Tik',
      line: 'When I make the sound of thirst, they bring the water to me.',
      aftermath:
        'The brood pulls the pump apart. The bore shivers with the greater suction of the fleet’s brake reservoirs.',
    },
  },
  {
    id: 'chitin-03',
    code: 'C3',
    commandId: 'chitin',
    index: 3,
    title: 'Cut the Brake Lines',
    day: 4,
    location: 'Vitrix Basin',
    enemies: ['aurelia'],
    mode: 'Build',
    battle: 'Interdiction',
    objective: 'Rupture the Directorate’s three brake reservoirs before the fleet draws a full charge.',
    situation:
      'Shielded harvesters vacuum the basin dry. A damaged reservoir sprays Voltaic crystals. A gunshot there can cost you an entire pack.',
    plans: {
      A: 'Send fast Locust Skimmers through the exposed rear and rupture all three in succession.',
      B: 'Surround the refinery with Crushers and force the returning harvesters to queue beside a leaking tank.',
    },
    stakes: 'Each stolen load slows the charge. A full bank fires the sterilizers and ends the incursion.',
    sectors: [
      {
        cell: 'B5',
        label: 'Nexus',
      },
      {
        cell: 'B1',
        label: 'Tanks ×2',
      },
      {
        cell: 'D1',
        label: 'Tank',
      },
      {
        cell: 'C1',
        label: 'Refinery',
      },
    ],
    radio: {
      speaker: 'Directorate pilot',
      line: 'Control, that red line you said was a crack just took a corner.',
      aftermath:
        'A broken reservoir blows the salt off a buried air intake. Cold air carries six thousand versions of one voice.',
    },
  },
  {
    id: 'chitin-04',
    code: 'C4',
    commandId: 'chitin',
    index: 4,
    title: 'Ventilation',
    day: 5,
    location: 'Neon Undercity',
    enemies: ['glassbone'],
    mode: 'Turnaround',
    battle: 'Infiltration',
    objective: 'Turn the air system against Glassbone and wipe out its underground command post.',
    situation:
      'The Collective seals ducts behind your first pack. Its beams split through tight groups. A captured fan turns the lobby into a nest and opens production.',
    plans: {
      A: 'Use Weaver Mites to reverse the west fan and hatch attackers under the gun line.',
      B: 'Breach the east intake. Send armored bodies ahead in single file, then flood the rear stairs.',
    },
    stakes:
      'A lost fan closes that exit. The freight ramp remains open. If the last pack dies without a nest the hunt ends.',
    sectors: [
      {
        cell: 'A5',
        label: 'Vein',
      },
      {
        cell: 'A2',
        label: 'Fan',
      },
      {
        cell: 'E2',
        label: 'Intake',
      },
      {
        cell: 'E5',
        label: 'Command',
      },
    ],
    radio: {
      speaker: 'Long Mother',
      line: 'They keep their dead in the wind. Bite where it comes out.',
      aftermath:
        'The western ducts fill with eggs. A siege walker crosses the garden above, pressing a precise shape into each shell.',
    },
  },
  {
    id: 'chitin-05',
    code: 'C5',
    commandId: 'chitin',
    index: 5,
    title: 'Eat the Armor',
    day: 7,
    location: 'The salt gardens',
    enemies: ['aurelia', 'rustborn'],
    mode: 'Build',
    battle: 'Evolution',
    objective: 'Kill the Aurelia siege walker and consume its shielding works.',
    situation:
      'Rustborn tears the walker apart for resale even while it fires. Its cannon tracks the largest group. Newly molting Stalkers cannot scatter. Long Mother orders the first surface molt.',
    plans: {
      A: 'Pin the cannon with scattered Stalkers and grow Bile Ravagers behind cover to dissolve the armor.',
      B: 'Pounce on the tow crews. Spend their Alloy on regeneration and let weakened survivors draw the cannon into the Voltaic bed.',
    },
    stakes: 'If the walker is scrapped, kill the rig carrying its gun. A gun sold across the south ford ends the hunt.',
    sectors: [
      {
        cell: 'C3',
        label: 'Heart',
      },
      {
        cell: 'B3',
        label: 'Voltaic',
      },
      {
        cell: 'E2',
        label: 'Works',
      },
      {
        cell: 'E5',
        label: 'Ford',
      },
    ],
    radio: {
      speaker: 'Tik',
      line: 'It has a second skin that stops the sky. I want that one.',
      aftermath:
        'The first molt survives a direct hit. Long Mother turns the newborns toward the river and its two green belts.',
    },
  },
  {
    id: 'chitin-06',
    code: 'C6',
    commandId: 'chitin',
    index: 6,
    title: 'High Water',
    day: 8,
    location: 'Slag Delta, south instrument',
    enemies: ['ironbloom'],
    mode: 'Build',
    battle: 'Siege reversal',
    objective: 'Destroy North Scale before the flood takes your last deep nest.',
    situation:
      'The loaders feed your Hive-Titan. Rail-Howitzers hit them from dry terraces. A captured loader runs backward, drawing the green out of your attack lane.',
    plans: {
      A: 'Feed a counterattack under the gun crews through the old canal. A dead gun stays dead.',
      B: 'Abandon one loader. Lay a living bridge across the channel and take the scale from the front.',
    },
    stakes:
      'Loss of both feeds exposes the Titan. Brood can still win without it until the flood destroys the last deep nest.',
    sectors: [
      {
        cell: 'B5',
        label: 'Nest',
      },
      {
        cell: 'B3',
        label: 'Feed',
      },
      {
        cell: 'E1',
        label: 'Canal',
      },
      {
        cell: 'C2',
        label: 'Scale',
      },
    ],
    radio: {
      speaker: 'Ironbloom spotter',
      line: 'Stop ranging on the big one. The bridge is alive.',
      aftermath:
        'North Scale comes apart. From inside the foundation the brood can taste two pumps moving in opposite directions.',
    },
  },
  {
    id: 'chitin-07',
    code: 'C7',
    commandId: 'chitin',
    index: 7,
    title: 'Two Stomachs',
    day: 10,
    location: 'The filter run',
    enemies: ['glassbone', 'aurelia'],
    mode: 'Build',
    battle: 'Split front',
    objective: 'Grow a breach on both banks and destroy the two pump stations.',
    situation:
      'Glassbone freezes a channel to isolate one brood. Aurelia burns the other. Tik’s Living District can keep one crippled front fighting while the other eats through a pump.',
    plans: {
      A: 'Send Tik to the weaker bank. Hold B2 and D2 clear for four seconds with two ground units at each breach.',
      B: 'Break one pump to stop the freeze. Spend 85 Alloy to flood the pipe with reinforcements. One survivor can open a breach at a ruined pump.',
    },
    stakes: 'A dead nest can be regrown via the flooded pipe or a Matriarch. Loss of both reproductive lines is final.',
    sectors: [
      {
        cell: 'A4',
        label: 'Nest',
      },
      {
        cell: 'E4',
        label: 'Nest',
      },
      {
        cell: 'B1',
        label: 'Pump',
      },
      {
        cell: 'D1',
        label: 'Pump',
      },
    ],
    radio: {
      speaker: 'Long Mother',
      line: 'I have lost the taste of my left hand. Grow me another in the pipe.',
      aftermath: 'The pumps go quiet. Two sets of drill teeth answer from opposite sides of the caldera.',
    },
  },
  {
    id: 'chitin-08',
    code: 'C8',
    commandId: 'chitin',
    index: 8,
    title: 'The Deep Entrance',
    day: 11,
    location: 'Twin Seep, the deep entrance',
    enemies: ['rustborn', 'ironbloom'],
    mode: 'Build',
    battle: 'Encirclement',
    objective: 'Catch both drilling armies in the caldera and destroy their bore engines.',
    situation:
      'Ironbloom digs toward Pentad. Rustborn attacks the drills for scrap. Choose a breach for Tik to repeat the foreman’s recall call. Ironbloom reverses into it. Tow crews follow.',
    plans: {
      A: 'Fire Spore-Mortars on the first drill, or risk waiting for both to enter the trap.',
      B: 'Evolve Maw-Titans and hunt the engine hulls as they bunch in the market.',
    },
    stakes:
      'A captured drill still counts as prey. If a functioning engine exits, it seals your passage to the surface.',
    sectors: [
      {
        cell: 'C5',
        label: 'Hive',
      },
      {
        cell: 'A1',
        label: 'Ramp',
      },
      {
        cell: 'E1',
        label: 'Ramp',
      },
      {
        cell: 'C2',
        label: 'Market',
      },
    ],
    radio: {
      speaker: 'Tik, as the foreman',
      line: 'Send another lift.',
      aftermath:
        'The last bore opens the underside of Pentad. Four armies are fighting overhead. Tik can feel the ship through all of them.',
    },
  },
  {
    id: 'chitin-09',
    code: 'C9',
    commandId: 'chitin',
    index: 9,
    title: 'Open the Sky',
    day: 12,
    location: 'Under Pentad',
    enemies: ['aurelia', 'ironbloom', 'glassbone', 'rustborn'],
    mode: 'Build',
    battle: 'Final assault',
    objective: 'Take the Singularity Core and make the planetary grid feed the Covenant.',
    situation:
      'Four hostile armies fight over the throat. Their last shared fear is the ground. As the central plate breaks, the brood can attack the high berth or the roots that connect the ring-cities.',
    plans: {
      A: 'Infest the flagship clamps. With a live socket, launch a breeding mass into the orbital fleet.',
      B: 'Break the heat sinks and drive the Core’s load down the rich vein. The whole surface ruptures under the armies.',
    },
    stakes: 'The rivals fire on each other. Any rival that completes a purge at the throat can kill the deep colony.',
    sectors: [
      {
        cell: 'A4',
        label: 'Hive',
      },
      {
        cell: 'C3',
        label: 'Socket',
      },
      {
        cell: 'E3',
        label: 'Clamps',
      },
      {
        cell: 'C4',
        label: 'Vein',
      },
    ],
    radio: {
      speaker: 'Long Mother',
      line: 'Little hunter. Tell me how far up the warmth goes.',
      aftermath: 'A leg hooks the lip of the loading seal, or four cities split along the old feeding lines.',
    },
  },
  {
    id: 'aurelia-01',
    code: 'A1',
    commandId: 'aurelia',
    index: 1,
    title: 'A Perfect Landing',
    day: 1,
    location: 'Sunken Harbor',
    enemies: ['ironbloom'],
    mode: 'Detachment',
    battle: 'Beach assault',
    objective: 'Destroy the foundry guns shelling Berth Six and land the second assault company.',
    situation:
      'Your first landing crushed a foundry. Its surviving gunners have your approach sighted. Every shot knocks out a pier section. June hears an Ironbloom shift radio through the landing gear.',
    plans: {
      A: 'Feint at the near ramp and take the guns from behind with Outrider Coupes.',
      B: 'Risk the skimmers over open water, punching through between salvos to save a pier gun for chapter 2.',
    },
    stakes: 'A broken pier gives up a landing lane. Lose the launch before the guns fall and the company goes under.',
    sectors: [
      {
        cell: 'B5',
        label: 'Launch',
      },
      {
        cell: 'B4',
        label: 'Ramp',
      },
      {
        cell: 'D2',
        label: 'Berth',
      },
      {
        cell: 'C1',
        label: 'Guns',
      },
    ],
    radio: {
      speaker: 'June',
      line: 'First company ashore. I have somebody else’s casualty roll printing on my bridge.',
      aftermath:
        'June signs the landing sheet. Her copy lists every worker who was in the way. The fleet copy has one line missing.',
    },
  },
  {
    id: 'aurelia-02',
    code: 'A2',
    commandId: 'aurelia',
    index: 2,
    title: 'Brownout',
    day: 2,
    location: 'Helios Commons',
    enemies: ['glassbone'],
    mode: 'Build',
    battle: 'Power defense',
    objective: 'Keep one collector online and destroy the raiding force’s forward factory.',
    situation:
      'Glassbone bleeds power from one flank and raids the other. The same generators can feed your gun line or rush the reinforcements that will end the attacks.',
    plans: {
      A: 'Shed factory load to harden the collectors. Counterattack behind surviving Enforcers.',
      B: 'Cut the outer guns. Produce a strike group and hit the raiders while they are draining an empty line.',
    },
    stakes: 'A collector can be relit. Destruction of both collector housings strands the fleet.',
    sectors: [
      {
        cell: 'C4',
        label: 'Yard',
      },
      {
        cell: 'B2',
        label: 'West',
      },
      {
        cell: 'D2',
        label: 'East',
      },
      {
        cell: 'E1',
        label: 'Factory',
      },
    ],
    radio: {
      speaker: 'Orris',
      line: 'Turn off the pools, Lieutenant. We’ve been piping that sound into the nurseries for thirty years.',
      aftermath: 'The lights come up over empty tiles. The last reserve goes to the basin crews on the brake line.',
    },
  },
  {
    id: 'aurelia-03',
    code: 'A3',
    commandId: 'aurelia',
    index: 3,
    title: 'Scorched Earth',
    day: 4,
    location: 'Vitrix Basin',
    enemies: ['chitin'],
    mode: 'Build',
    battle: 'Extraction',
    objective: 'Charge a bank of brake cells and fire the basin sterilizers.',
    situation:
      'Chitin cracks reservoirs to open a path to the refinery. Your intake exposes roots for the burn crews. Overdrawing leaves your flank on volatile ground.',
    plans: {
      A: 'Mine the center, scorch exposed roots and sweep the brood with Centurions.',
      B: 'Take the rich outer shelf and fire on leaking tanks after your harvesters peel away.',
    },
    stakes: 'A cracked cell can be bypassed with a charged spare. If all three reservoirs rupture the bank is lost.',
    sectors: [
      {
        cell: 'C2',
        label: 'Base',
      },
      {
        cell: 'C1',
        label: 'Bank',
      },
      {
        cell: 'E3',
        label: 'Shelf',
      },
      {
        cell: 'C3',
        label: 'Gate',
      },
    ],
    radio: {
      speaker: 'June',
      line: 'I watched one of them crawl up out of the burn. It was carrying the others.',
      aftermath:
        'A track of green reaches the landing strut. The only workshop that can cut the foot free is moving out to sea.',
    },
  },
  {
    id: 'aurelia-04',
    code: 'A4',
    commandId: 'aurelia',
    index: 4,
    title: 'Prize Law',
    day: 5,
    location: 'The harbor exchange',
    enemies: ['rustborn'],
    mode: 'Turnaround',
    battle: 'Capture',
    objective: 'Seize the moving Rustborn yard and use its works to sink the salvage flotilla.',
    situation:
      'Coil packs the yard when your guns align. Its own bridge lifts behind it. Your Hostile Auditors can board when it deploys to service the barges.',
    plans: {
      A: 'Break the bridge motor at D4 or wait for a service stop. Keep an Auditor within 14 m of the open yard for four seconds.',
      B: 'Destroy the yard. Guard the portable lathe with armed ground troops for six seconds. An Auditor can rebuild it at the wreck.',
    },
    stakes:
      'A ruined hull leaves a portable lathe. Without the lathe or an Auditor, there is no way to take the works.',
    sectors: [
      {
        cell: 'B2',
        label: 'Dock',
      },
      {
        cell: 'D4',
        label: 'Motor',
      },
      {
        cell: 'C4',
        label: 'Span',
      },
      {
        cell: 'A3',
        label: 'Flotilla',
      },
    ],
    radio: {
      speaker: 'Auditor',
      line: 'We have possession of the engine room. The rest of the factory is making a break for it.',
      aftermath:
        'A Rustborn lathe cuts away the infested shoe. Under it is a firing mark from the guns on the ringline.',
    },
  },
  {
    id: 'aurelia-05',
    code: 'A5',
    commandId: 'aurelia',
    index: 5,
    title: 'Rolling Blackout',
    day: 7,
    location: 'Pentad Ringline',
    enemies: ['ironbloom', 'glassbone'],
    mode: 'Build',
    battle: 'Mobile defense',
    objective: 'Power the rail cannon and punch through the Ironbloom blockade.',
    situation:
      'The cannon takes current from whichever platform it passes. Glassbone strikes the dark side. Ironbloom advances behind blast walls when your shield domes blink out.',
    plans: {
      A: 'Use the relief loop to bank an extra shot at the cost of one exposed platform.',
      B: 'Shut the loop. Commit to one shot and spearhead the gap with shielded hover tanks.',
    },
    stakes:
      'A disabled cannon can be repaired at the depot. If it is destroyed, the armor must finish the breach unaided.',
    sectors: [
      {
        cell: 'C4',
        label: 'District',
      },
      {
        cell: 'D2',
        label: 'Loop',
      },
      {
        cell: 'E1',
        label: 'Depot',
      },
      {
        cell: 'C1',
        label: 'Blockade',
      },
    ],
    radio: {
      speaker: 'Orris',
      line: 'One car may pass without power. I’ll make the arrangements with the passengers.',
      aftermath:
        'The cannon clears the rail. A shot from beyond the horizon takes the next car apart. June follows the plume to Terrace Mesa.',
    },
  },
  {
    id: 'aurelia-06',
    code: 'A6',
    commandId: 'aurelia',
    index: 6,
    title: 'Catch and Release',
    day: 8,
    location: 'Terrace Mesa',
    enemies: ['rustborn'],
    mode: 'Build',
    battle: 'Orbital duel',
    objective: 'Establish orbital sight and neutralize the Thunderhead batteries hunting the launchpad.',
    situation:
      'Rustborn watches for the booster’s landing plume. Every catch invites a salvo at the pad. Recovered hardware buys a second pass over the concealed guns.',
    plans: {
      A: 'Catch under an Aegis Projector and use the pass to mark the whole ridge for counterfire.',
      B: 'Let the booster fall on the empty shelf. Raid the exposed battery during its reload and finance the next launch normally.',
    },
    stakes: 'A missed catch changes the bill. A team able to rebuild the port can still win.',
    sectors: [
      {
        cell: 'C5',
        label: 'Yard',
      },
      {
        cell: 'C4',
        label: 'Port',
      },
      {
        cell: 'C1',
        label: 'Ridge',
      },
      {
        cell: 'A3',
        label: 'Battery',
      },
    ],
    radio: {
      speaker: 'Flight control',
      line: 'Catch confirmed. Incoming. They’re aiming at the place we put our hands.',
      aftermath:
        'The last battery goes dark. Orbital cameras show two armies closing on the unfinished Spire at Helios.',
    },
  },
  {
    id: 'aurelia-07',
    code: 'A7',
    commandId: 'aurelia',
    index: 7,
    title: 'Hostile Takeover',
    day: 10,
    location: 'Helios Commons',
    enemies: ['chitin', 'ironbloom'],
    mode: 'Build',
    battle: 'Wonder race',
    objective: 'Complete the Sovereign Spire and use its beam to cut the siege ring.',
    situation:
      'Ironbloom fires on the highest powered structure. Chitin eats the buried grid. Each completed stage adds range and exposes another power line. Orris reserves its first shot for his escape craft’s path.',
    plans: {
      A: 'Stage the Spire behind redundant power. Bait the shells with a taller decoy mast.',
      B: 'Build on the dial and shoot a supply column with the first stage to starve the guns.',
    },
    stakes:
      'Lost power pauses the beam. Rebuild while the charge hall stands. If both the Spire and hall fall, the enemy closes the ring.',
    sectors: [
      {
        cell: 'C5',
        label: 'Citadel',
      },
      {
        cell: 'C3',
        label: 'Dial',
      },
      {
        cell: 'D2',
        label: 'Hall',
      },
      {
        cell: 'A2',
        label: 'Guns',
      },
    ],
    radio: {
      speaker: 'June',
      line: 'That ship you just cleared a lane for has one seat.',
      aftermath:
        'Orris transfers his flag. The empty fleet office is still transmitting an order over two stolen channels.',
    },
  },
  {
    id: 'aurelia-08',
    code: 'A8',
    commandId: 'aurelia',
    index: 8,
    title: 'Bailout',
    day: 11,
    location: 'Descent Yards',
    enemies: ['rustborn', 'glassbone'],
    mode: 'Turnaround',
    battle: 'Airborne raid',
    objective: 'Recover the flagship’s targeting authority from two rival boarding parties.',
    situation:
      'Coil cuts away the engines. Glassbone transmits copies of the strike order. In the fleet office June finds her altered landing report certifying that the foundry was empty.',
    plans: {
      A: 'Land at the office and open the outer pad. Keep the forged broadcast live to draw defenders away.',
      B: 'Storm the motors first. Burn the counterfeit antenna and save the reserve engines for chapter 9.',
    },
    stakes: 'If the office falls, recover its recorder from the shunter before either thief leaves the yards with it.',
    sectors: [
      {
        cell: 'A2',
        label: 'Pad',
      },
      {
        cell: 'C1',
        label: 'Office',
      },
      {
        cell: 'E5',
        label: 'Motors',
      },
      {
        cell: 'C5',
        label: 'Shunter',
      },
    ],
    radio: {
      speaker: 'June',
      line: 'There’s my name. There’s my seal. Somebody’s put a whole city in the margin.',
      aftermath:
        'The original lists occupied beds. The order in force clears all of them. June puts the flagship’s own couplers on the targeting board.',
    },
  },
  {
    id: 'aurelia-09',
    code: 'A9',
    commandId: 'aurelia',
    index: 9,
    title: 'Final Approach',
    day: 12,
    location: 'The public pier',
    enemies: ['ironbloom', 'chitin'],
    mode: 'Build',
    battle: 'Final assault',
    objective: 'Claim the Singularity Core and land the fleet through Ironbloom’s coastal batteries.',
    situation:
      'The gate guns rake the water as Chitin comes up inside the pier. June can restore shields only to survivors. Orris marks Triad’s remaining kilns as the landing bed.',
    plans: {
      A: 'Capture the range house and save the flagship. The descending carrier flattens the foundry and its last guns.',
      B: 'Shoot the couplers off your flagship. Burn it as ballast over the trench and land the transports without a capital ship.',
    },
    stakes: 'Break target lock by cutting a gun’s feed. Losing both transport groups ends the descent.',
    sectors: [
      {
        cell: 'D5',
        label: 'Citadel',
      },
      {
        cell: 'A5',
        label: 'Guns',
      },
      {
        cell: 'D3',
        label: 'Socket',
      },
      {
        cell: 'E1',
        label: 'Fleet',
      },
    ],
    radio: {
      speaker: 'Orris',
      line: 'Director, the people on this bridge can hear you selecting targets.',
      aftermath:
        'A young machine steps into black water beneath the banner, or the first rescue crew climbs onto a slab of gold.',
    },
  },
  {
    id: 'rustborn-01',
    code: 'R1',
    commandId: 'rustborn',
    index: 1,
    title: 'Finders Keepers',
    day: 1,
    location: 'Rustbasin Gulch',
    enemies: ['aurelia'],
    mode: 'Detachment',
    battle: 'Ambush',
    objective: 'Wreck the armored recovery column and steal its first working siege gun.',
    situation:
      'Aurelia sent a recovery team for the evidence buried in the gulch. Its gun outranges everything you brought. Coil points out the gunner has to turn the whole truck.',
    plans: {
      A: 'Bait the barrel around the hairpin with a Technical. Harpoon the rear vehicle to block the road.',
      B: 'Collapse the east bridge under the escort, then rebuild the gun from its wreck with the shop’s last parts.',
    },
    stakes:
      'If the rig dies, clear the garage winch’s line of fire. Let the gun leave the gulch and the prize is gone.',
    sectors: [
      {
        cell: 'A4',
        label: 'Garage',
      },
      {
        cell: 'D3',
        label: 'Blind turn',
      },
      {
        cell: 'D2',
        label: 'Bridge',
      },
      {
        cell: 'D4',
        label: 'Gun',
      },
    ],
    radio: {
      speaker: 'Coil',
      line: 'Never buy a gun that big. Let the owner bring it round and show you how it works.',
      aftermath: 'The gun’s sight holds a copy of Coil’s missing survey. The fee went to a Glassbone salvage account.',
    },
  },
  {
    id: 'rustborn-02',
    code: 'R2',
    commandId: 'rustborn',
    index: 2,
    title: 'Double or Nothing',
    day: 2,
    location: 'Nomad Badlands',
    enemies: ['glassbone'],
    mode: 'Build',
    battle: 'Salvage race',
    objective: 'Destroy the Glassbone reclaimers and smelt 300 Alloy from contested wrecks.',
    situation:
      'Your loaned rig feeds a field smelter. Each extra wreck on the chain pays a bonus. A snapped tow spills the loose scrap. Only processed salvage counts, even after you spend it.',
    plans: {
      A: 'Cash in each haul under the yard guns. The long trip lets the enemy strip a field.',
      B: 'Chain the middle and outer wrecks. Buy an early armored Technical and hunt the raiders.',
    },
    stakes:
      'Enemy wrecks drop all unprocessed cargo. Reserve convoys guarantee enough scrap. Lose the last yard and the smelter goes cold.',
    sectors: [
      {
        cell: 'B4',
        label: 'Yard',
      },
      {
        cell: 'B2',
        label: 'Wrecks',
      },
      {
        cell: 'D2',
        label: 'Wrecks',
      },
      {
        cell: 'E3',
        label: 'Wrecks',
      },
    ],
    radio: {
      speaker: 'Sunday',
      line: 'That was a school bus. I still have the little bowls.',
      aftermath: 'Three stolen casting dies turn up on the ledger. Coil signs for them on a line marked next of kin.',
    },
  },
  {
    id: 'rustborn-03',
    code: 'R3',
    commandId: 'rustborn',
    index: 3,
    title: 'Repossession',
    day: 3,
    location: 'Acid Bridgehead',
    enemies: ['ironbloom'],
    mode: 'Build',
    battle: 'Industrial raid',
    objective: 'Melt three Ironbloom dies under fire to put a rolling foundry on wheels.',
    situation:
      'Anvils push over the cart bridge. Each poured die arms another foundry gun. The magnet can pull your wrecks into the way. Coil wants the line moving even if the crews have to work in the open.',
    plans: {
      A: 'Buy time by stealing the bridge with a tow team. Cover the hook with diesel tanks.',
      B: 'Pull the armored column through the magnet and shear off its rear guard for scrap.',
    },
    stakes:
      'If a die goes into the river, dredge it at the south loop. Losing the shears and their spare defeats the raid.',
    sectors: [
      {
        cell: 'B5',
        label: 'Yard',
      },
      {
        cell: 'B1',
        label: 'Bridge',
      },
      {
        cell: 'C2',
        label: 'Magnet',
      },
      {
        cell: 'B3',
        label: 'Shears',
      },
    ],
    radio: {
      speaker: 'Coil',
      line: 'She’s steering a little left. Somebody fire the right gun.',
      aftermath:
        'The factory rolls out under its own power. An Aurelia cutter pulls alongside and claims it under the landing contract.',
    },
  },
  {
    id: 'rustborn-04',
    code: 'R4',
    commandId: 'rustborn',
    index: 4,
    title: 'Cut Me Loose',
    day: 5,
    location: 'Harbor Exchange',
    enemies: ['aurelia'],
    mode: 'Mobile',
    battle: 'Naval breakout',
    objective: 'Break the harbor cordon and destroy the Auditor ship hunting your workshop.',
    situation:
      'Aurelia boards every time the yard unfolds. Its hovercraft can cross beneath a raised span. Your guns need the deck down to get a clean line to the ship.',
    plans: {
      A: 'Deploy a stripped workshop as bait. Hit the boarding party while its carrier is docked.',
      B: 'Breach the intake. Drain the shallows and leave the ship exposed to fire from the bluff.',
    },
    stakes:
      'If boarded, steal your shop back before the carrier clears the harbor. A stolen or destroyed last workshop ends the breakout once beyond recovery.',
    sectors: [
      {
        cell: 'A4',
        label: 'Works',
      },
      {
        cell: 'C3',
        label: 'Span',
      },
      {
        cell: 'C2',
        label: 'Intake',
      },
      {
        cell: 'E1',
        label: 'Ship',
      },
    ],
    radio: {
      speaker: 'Sunday',
      line: 'You can have the stove when I’m finished with breakfast. Stand back.',
      aftermath:
        'The last boarding hook comes loose. A hot chain trailing behind the convoy pulls something living out of the sand.',
    },
  },
  {
    id: 'rustborn-05',
    code: 'R5',
    commandId: 'rustborn',
    index: 5,
    title: 'Steal the Factory',
    day: 6,
    location: 'Caravan Wastes',
    enemies: ['chitin', 'glassbone'],
    mode: 'Mobile',
    battle: 'Base migration',
    objective: 'Break the east blockade and disable Glassbone’s clamp works.',
    situation:
      'A crystal front follows the heat of whatever you leave running. The swarm arrives underneath it. The Collective has a working factory on the high road and no idea what is coming.',
    plans: {
      A: 'Fold your works early and take the long sand. Arrive with the workshop intact and the brood behind you.',
      B: 'Run the old plant hot as bait. While the swarm breaches Glassbone’s wall, steal a replacement on the ridge.',
    },
    stakes:
      'The oasis shop can build a last tank. The column is beaten only when no attackers or usable production sites remain.',
    sectors: [
      {
        cell: 'A3',
        label: 'District',
      },
      {
        cell: 'C2',
        label: 'Saddle',
      },
      {
        cell: 'E2',
        label: 'Oasis',
      },
      {
        cell: 'E5',
        label: 'Works',
      },
    ],
    radio: {
      speaker: 'Coil',
      line: 'Customer at the back door, Sunday. What’s the biggest thing we can afford to leave on?',
      aftermath: 'A launch flares over Terrace Mesa. Coil sketches a hundred axles under it on the windscreen.',
    },
  },
  {
    id: 'rustborn-06',
    code: 'R6',
    commandId: 'rustborn',
    index: 6,
    title: 'Shoot the Catch',
    day: 8,
    location: 'Terrace Mesa',
    enemies: ['aurelia'],
    mode: 'Build',
    battle: 'Counterbattery',
    objective: 'Destroy the orbital port and take its booster cradle for the road fleet.',
    situation:
      'Every Aurelia pass marks a different gun line. The returning booster exposes its catch terrace. Fire too early and the dome drinks the barrage. Stay put and the next pass finds you.',
    plans: {
      A: 'Split the Thunderheads. Draw the shield west and hit the catch from the high square.',
      B: 'Send Technicals up the blind shoulder. Cut power in sight of the spotters and fire through the gap.',
    },
    stakes:
      'A mangled cradle can be stripped from the wreck. Without guns or a way to build them the port is out of reach.',
    sectors: [
      {
        cell: 'E3',
        label: 'Yard',
      },
      {
        cell: 'C1',
        label: 'Ridge',
      },
      {
        cell: 'D2',
        label: 'Flank',
      },
      {
        cell: 'C4',
        label: 'Port',
      },
    ],
    radio: {
      speaker: 'Thunderhead crew',
      line: 'Got the catcher. Now who caught the rest of the bloody rocket?',
      aftermath:
        'A stolen cradle sticks out over both lanes. Two armies come for it at the estuary. Neither will let the other tow.',
    },
  },
  {
    id: 'rustborn-07',
    code: 'R7',
    commandId: 'rustborn',
    index: 7,
    title: 'Five Bridges Too Many',
    day: 10,
    location: 'Fivefold Estuary',
    enemies: ['glassbone', 'ironbloom'],
    mode: 'Build',
    battle: 'Demolition',
    objective: 'Break the encirclement and cut both enemy armies off from their depots.',
    situation:
      'Glassbone can skim the channels. Ironbloom must cross on steel. Both want your stolen cradle. A destroyed span leaves a pile your rigs can turn into guns.',
    plans: {
      A: 'Drop the high bridge behind Ironbloom. Force Glassbone to fight through the stranded armor.',
      B: 'Keep the spans intact. Raid the production yards by air, then attack the returning columns from both banks.',
    },
    stakes:
      'An isolated force still fires. Capture or wreck its last supply source. If an enemy extracts the cradle, the road fleet is trapped.',
    sectors: [
      {
        cell: 'A5',
        label: 'Citadel',
      },
      {
        cell: 'C2',
        label: 'High bridge',
      },
      {
        cell: 'E2',
        label: 'Depot',
      },
      {
        cell: 'D4',
        label: 'Span',
      },
    ],
    radio: {
      speaker: 'Sunday',
      line: 'That old road on your survey. Where’d you say we were living when you sold it?',
      aftermath:
        'A camp stove hangs in a tree above the water. Coil stops talking. The remaining road ends at a locked mine door.',
    },
  },
  {
    id: 'rustborn-08',
    code: 'R8',
    commandId: 'rustborn',
    index: 8,
    title: 'Build a Monster',
    day: 11,
    location: 'The uphill lane',
    enemies: ['chitin', 'ironbloom'],
    mode: 'Turnaround',
    battle: 'Wreck recovery',
    objective: 'Rebuild the Rust-Crown War-Rig and drive its salvage ram through the mine door.',
    situation:
      'Chitin guts the first assault. Ironbloom rushes salvage crawlers into the wrecks. Coil can revive an escort while the crew refits the rig. Sunday rolls her kitchen into the workshop slot.',
    plans: {
      A: 'Hold C3 for 14 seconds. Keep a Tow-Rig within 25 m of the chassis and two ground units on the wreck. Kill the crawlers first.',
      B: 'Strip two Brawlers at the workshop. Spend 190 Alloy to fit the spare chassis and ram the mine door.',
    },
    stakes:
      'A wreck drops its ram for a tractor to recover. The door holds if the ram is destroyed or every carrier is beyond repair.',
    sectors: [
      {
        cell: 'B4',
        label: 'Shop',
      },
      {
        cell: 'C3',
        label: 'Wreck',
      },
      {
        cell: 'E4',
        label: 'Crawlers',
      },
      {
        cell: 'E1',
        label: 'Door',
      },
    ],
    radio: {
      speaker: 'Coil',
      line: 'Sunday, I can get another axle. I can’t get another you.',
      aftermath:
        'The ram punches through. Sunday comes out on foot carrying one hot pan. The ship is low enough to hook.',
    },
  },
  {
    id: 'rustborn-09',
    code: 'R9',
    commandId: 'rustborn',
    index: 9,
    title: 'Grand Theft Orbit',
    day: 12,
    location: 'The mine road',
    enemies: ['aurelia', 'chitin'],
    mode: 'Mobile',
    battle: 'Final assault',
    objective: 'Seize the Singularity Core and lock your stolen booster cradle onto the flagship’s landing collar.',
    situation:
      'Aurelia is taking the road apart behind you. Chitin comes up through each abandoned yard. When the cradle bites, the weight of the fleet lifts the rear wheels of every truck.',
    plans: {
      A: 'Shoot the moorings and bolt the live cradle to the War-Rig. Dump the load into the mine and tow away a mobile weapons foundry.',
      B: 'Turn the cradle sideways and tear out every toll anchor on the mine road. The ship falls across the last chasm.',
    },
    stakes:
      'Lose a tow and the load rolls downhill into the passing bay. A successful fleet reclaim or a consumed cradle ends the heist.',
    sectors: [
      {
        cell: 'E4',
        label: 'Yard',
      },
      {
        cell: 'C3',
        label: 'Cradle',
      },
      {
        cell: 'C1',
        label: 'Socket',
      },
      {
        cell: 'A1',
        label: 'Moorings',
      },
    ],
    radio: {
      speaker: 'Sunday',
      line: 'I’ve got the first truck across. Am I charging the one behind it?',
      aftermath:
        'Coil hangs a chain across the road, or rides the captain’s chair down a bridge wide enough for everybody.',
    },
  },
] as const;
