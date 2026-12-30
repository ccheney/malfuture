// Mission orders and tactical options. The battle scripts determine which plan succeeds.
export const commands = {
  ironbloom: {
    name: 'Ironbloom Syndicate',
    title: 'Strike Pay',
    role: 'Forge-Marshal',
  },
  glassbone: {
    name: 'Glassbone Collective',
    title: 'The Voice on the Order',
    role: 'Prism Tactician',
  },
  chitin: {
    name: 'Chitin Covenant',
    title: 'Everything Above Us',
    role: 'Swarm Oracle',
  },
  aurelia: {
    name: 'Aurelia Directorate',
    title: 'The Price of Water',
    role: 'Orbital Director',
  },
  rustborn: {
    name: 'Rustborn Nomads',
    title: 'Salvage Rights',
    role: 'Scrapjack',
  },
} as const;

export const chapters = [
  {
    id: 'ironbloom-01',
    code: 'I1',
    commandId: 'ironbloom',
    index: 1,
    title: 'Punch In',
    location: 'Triad Foundry',
    enemies: ['aurelia'],
    mode: 'Detachment',
    battle: 'Counterattack',
    objective: 'Destroy both targeting crawlers before the second landing.',
    situation:
      'Block the beam with a tank to delay the landing. Destroy either crawler to bring in two rocket teams at C4.',
    plans: {
      A: 'Drop the hopper on the escorts. The wreck blocks their guns but buries the die press.',
      B: 'Draw the escorts around the boiler. Save the die press for an extra hull in chapter 2.',
    },
    stakes: 'Interrupt either crawler to buy time. Protect the bunker and keep one gun in action.',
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
  },
  {
    id: 'ironbloom-02',
    code: 'I2',
    commandId: 'ironbloom',
    index: 2,
    title: 'Hot Metal',
    location: 'Number Two Works',
    enemies: ['rustborn'],
    mode: 'Build',
    battle: 'Breakout',
    objective: 'Destroy the north garage and its road guns before both casting beds fall.',
    situation: 'Each stolen hull reinforces the blockade. After the first pour, expect a tow rig at your power plant.',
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
  },
  {
    id: 'ironbloom-03',
    code: 'I3',
    commandId: 'ironbloom',
    index: 3,
    title: 'Paid in Full',
    location: 'Acid Bridgehead',
    enemies: ['rustborn'],
    mode: 'Build',
    battle: 'Interdiction',
    objective: 'Disable the shears before the third die melts.',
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
  },
  {
    id: 'ironbloom-04',
    code: 'I4',
    commandId: 'ironbloom',
    index: 4,
    title: 'The Black Car',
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
  },
  {
    id: 'ironbloom-05',
    code: 'I5',
    commandId: 'ironbloom',
    index: 5,
    title: 'Four Bridges',
    location: 'Iron Bastion',
    enemies: ['aurelia'],
    mode: 'Build',
    battle: 'Siege',
    objective: 'Take back the rolling mill and turn its guns on the beachhead.',
    situation: 'The bridge lifts under heavy armor. Hover units can still cross the pool.',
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
  },
  {
    id: 'ironbloom-06',
    code: 'I6',
    commandId: 'ironbloom',
    index: 6,
    title: 'The Weight of a Ship',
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
    stakes: 'Armor can replace lost guns. Hold North Scale.',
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
  },
  {
    id: 'ironbloom-07',
    code: 'I7',
    commandId: 'ironbloom',
    index: 7,
    title: 'Second Shift',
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
  },
  {
    id: 'ironbloom-08',
    code: 'I8',
    commandId: 'ironbloom',
    index: 8,
    title: 'Friendly Fire',
    location: 'The west approach',
    enemies: ['glassbone', 'aurelia'],
    mode: 'Build',
    battle: 'Breach',
    objective: 'Disable all three guns, breach the west wall and either open or destroy the cab.',
    situation: 'Spotters direct fire at A3. Disable two and secure C2 to open the cab.',
    plans: {
      A: 'Knock out the spotters and pry the cab open to secure a reserve battery for chapter 9.',
      B: 'Shoot through the cab to hit the magazine. The blast opens a second breach in chapter 9.',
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
  },
  {
    id: 'ironbloom-09',
    code: 'I9',
    commandId: 'ironbloom',
    index: 9,
    title: 'Return Fire',
    location: 'The west gate of Pentad',
    enemies: ['aurelia', 'chitin'],
    mode: 'Build',
    battle: 'Final assault',
    objective: 'Take the Singularity Core from the west vault and stop Aurelia’s flagship from firing again.',
    situation: 'Opening the vault starts the targeting pass. Cut power to the firing circuit to stall it.',
    plans: {
      A: 'Seize the range controls at E5 and order return fire.',
      B: 'Break both hinges at B2 and D2. Drop the arsenal at D4.',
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
  },
  {
    id: 'glassbone-01',
    code: 'G1',
    commandId: 'glassbone',
    index: 1,
    title: 'I Heard You Die',
    location: 'Blackout Megaplex',
    enemies: ['ironbloom'],
    mode: 'Detachment',
    battle: 'Ambush',
    objective: 'Silence both Ironbloom guns at A1 and D2.',
    situation: 'Intercept the scout before it calls a barrage on the stairs at E3.',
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
  },
  {
    id: 'glassbone-02',
    code: 'G2',
    commandId: 'glassbone',
    index: 2,
    title: 'Night Surgery',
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
    stakes: 'Each lost amplifier takes a turret offline. Hold the vault at C3.',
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
  },
  {
    id: 'glassbone-03',
    code: 'G3',
    commandId: 'glassbone',
    index: 3,
    title: 'The Highest Bidder',
    location: 'Quadrant Megaplex',
    enemies: ['rustborn'],
    mode: 'Build',
    battle: 'Economic raid',
    objective: 'Bank two of the three stolen voice racks before Rustborn melts them.',
    situation: 'The first rack costs 1350 Vitrix. Buying it brings an enemy tank to C3.',
    plans: {
      A: 'Out-harvest the buyers and purchase a rack to lure the convoy past your beams.',
      B: 'Attack the moving sale, split its guard at the freight lift and seize the trucks intact.',
    },
    stakes: 'Salvage racks from wrecks. Two melted racks mean defeat.',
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
  },
  {
    id: 'glassbone-04',
    code: 'G4',
    commandId: 'glassbone',
    index: 4,
    title: 'Two Trains Leave',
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
  },
  {
    id: 'glassbone-05',
    code: 'G5',
    commandId: 'glassbone',
    index: 5,
    title: 'The Wrong Voice',
    location: 'Neon Undercity',
    enemies: ['aurelia'],
    mode: 'Build',
    battle: 'Infiltration',
    objective: 'Steal the master recording and destroy the Directorate’s duplication works.',
    situation: 'The defenders follow the loudest signal. Use the repeater at B2 to draw them away from E2.',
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
  },
  {
    id: 'glassbone-06',
    code: 'G6',
    commandId: 'glassbone',
    index: 6,
    title: 'A Street Under Water',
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
  },
  {
    id: 'glassbone-07',
    code: 'G7',
    commandId: 'glassbone',
    index: 7,
    title: 'Open Channel',
    location: 'Blackout Megaplex',
    enemies: ['rustborn', 'ironbloom'],
    mode: 'Build',
    battle: 'Signal warfare',
    objective: 'Broadcast the forged order or its uncut original through the rail transmitter.',
    situation: 'Keep armed units near the mast at A1 and the turntable at C3 to stop the rigs stripping them.',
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
  },
  {
    id: 'glassbone-08',
    code: 'G8',
    commandId: 'glassbone',
    index: 8,
    title: 'The Last Witness',
    location: 'The public baths',
    enemies: ['aurelia', 'chitin'],
    mode: 'Detachment',
    battle: 'Sabotage',
    objective: 'Wreck Aurelia’s targeting archive and escape its purge with the socket codes.',
    situation: 'Breaking the valve at D2 clears the drain at E3 but cuts off the mirror at B3.',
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
  },
  {
    id: 'glassbone-09',
    code: 'G9',
    commandId: 'glassbone',
    index: 9,
    title: 'Dead Air',
    location: 'The quarry changing rooms',
    enemies: ['ironbloom', 'aurelia'],
    mode: 'Build',
    battle: 'Final assault',
    objective: 'Capture the Singularity Core socket and break the fleet’s ability to target Glassbone.',
    situation: 'Each fire-control room you take blocks one rail gun. Watch for the Auditor at E5.',
    plans: {
      A: 'Take the receiver at C1. Keep it powered to strike Ironbloom.',
      B: 'Capture both fire controls at B3 and D3, then sever the receiver at C1.',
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
  },
  {
    id: 'chitin-01',
    code: 'C1',
    commandId: 'chitin',
    index: 1,
    title: 'The Drill Came Back',
    location: 'Twin Seep Caldera',
    enemies: ['ironbloom'],
    mode: 'Detachment',
    battle: 'Hunt',
    objective: 'Kill the drill crews and destroy the lift that brought them down.',
    situation:
      'Ironbloom reels its damaged tanks onto bare rock. Behind them, a cutting head scrapes away the green crystal that knits your Stalkers back together.',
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
  },
  {
    id: 'chitin-02',
    code: 'C2',
    commandId: 'chitin',
    index: 2,
    title: 'Live Bait',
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
  },
  {
    id: 'chitin-03',
    code: 'C3',
    commandId: 'chitin',
    index: 3,
    title: 'Cut the Brake Lines',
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
  },
  {
    id: 'chitin-04',
    code: 'C4',
    commandId: 'chitin',
    index: 4,
    title: 'Ventilation',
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
  },
  {
    id: 'chitin-05',
    code: 'C5',
    commandId: 'chitin',
    index: 5,
    title: 'Eat the Armor',
    location: 'The salt gardens',
    enemies: ['aurelia', 'rustborn'],
    mode: 'Build',
    battle: 'Evolution',
    objective: 'Kill the Aurelia siege walker and consume its shielding works.',
    situation:
      'Rustborn tears the walker apart for resale even while it fires. Its cannon tracks the largest group. Newly molting Stalkers cannot scatter.',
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
  },
  {
    id: 'chitin-06',
    code: 'C6',
    commandId: 'chitin',
    index: 6,
    title: 'High Water',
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
  },
  {
    id: 'chitin-07',
    code: 'C7',
    commandId: 'chitin',
    index: 7,
    title: 'Two Stomachs',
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
  },
  {
    id: 'chitin-08',
    code: 'C8',
    commandId: 'chitin',
    index: 8,
    title: 'The Deep Entrance',
    location: 'Twin Seep, the deep entrance',
    enemies: ['rustborn', 'ironbloom'],
    mode: 'Build',
    battle: 'Encirclement',
    objective: 'Catch both drilling armies in the caldera and destroy their bore engines.',
    situation: 'Use Tik’s recall at a breach to lure the drills and tow crews into mortar range.',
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
  },
  {
    id: 'chitin-09',
    code: 'C9',
    commandId: 'chitin',
    index: 9,
    title: 'Open the Sky',
    location: 'Under Pentad',
    enemies: ['aurelia', 'ironbloom', 'glassbone', 'rustborn'],
    mode: 'Build',
    battle: 'Final assault',
    objective: 'Take the Singularity Core. Infest the flagship or rupture the vein.',
    situation: 'Disable the pylon at D2 to strip the clamps’ shields. Broken heat sinks grow fresh roots.',
    plans: {
      A: 'Infest the clamps at E3. If they break, anchor the wreck with a Mite.',
      B: 'Break the heat sinks at B3 and D3. Take the deep tap at C4.',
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
  },
  {
    id: 'aurelia-01',
    code: 'A1',
    commandId: 'aurelia',
    index: 1,
    title: 'A Perfect Landing',
    location: 'Sunken Harbor',
    enemies: ['ironbloom'],
    mode: 'Detachment',
    battle: 'Beach assault',
    objective: 'Destroy the foundry guns shelling Berth Six and land the second assault company.',
    situation: 'Protect the launch at B5. Send a scout to B4 to pull guards away from the guns at C1 and D1.',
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
  },
  {
    id: 'aurelia-02',
    code: 'A2',
    commandId: 'aurelia',
    index: 2,
    title: 'Brownout',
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
  },
  {
    id: 'aurelia-03',
    code: 'A3',
    commandId: 'aurelia',
    index: 3,
    title: 'Scorched Earth',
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
  },
  {
    id: 'aurelia-04',
    code: 'A4',
    commandId: 'aurelia',
    index: 4,
    title: 'Prize Law',
    location: 'The harbor exchange',
    enemies: ['rustborn'],
    mode: 'Turnaround',
    battle: 'Capture',
    objective: 'Seize the moving Rustborn yard and use its works to sink the salvage flotilla.',
    situation: 'Board the yard during a service stop. Once you control the workshop, sink all three barges.',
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
  },
  {
    id: 'aurelia-05',
    code: 'A5',
    commandId: 'aurelia',
    index: 5,
    title: 'Rolling Blackout',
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
  },
  {
    id: 'aurelia-06',
    code: 'A6',
    commandId: 'aurelia',
    index: 6,
    title: 'Catch and Release',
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
  },
  {
    id: 'aurelia-07',
    code: 'A7',
    commandId: 'aurelia',
    index: 7,
    title: 'Hostile Takeover',
    location: 'Helios Commons',
    enemies: ['chitin', 'ironbloom'],
    mode: 'Build',
    battle: 'Wonder race',
    objective: 'Complete the Sovereign Spire and use its beam to cut the siege ring.',
    situation:
      'Ironbloom fires on the highest powered structure. Chitin eats the buried grid. Each completed stage adds range and exposes another power line.',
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
  },
  {
    id: 'aurelia-08',
    code: 'A8',
    commandId: 'aurelia',
    index: 8,
    title: 'Bailout',
    location: 'Descent Yards',
    enemies: ['rustborn', 'glassbone'],
    mode: 'Turnaround',
    battle: 'Airborne raid',
    objective: 'Recover the flight recorder and either loop the broadcast or disable the antenna.',
    situation: 'Hold the office at C1 for six seconds. Destroy the cutter at E5 and secure the engines for mission 9.',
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
  },
  {
    id: 'aurelia-09',
    code: 'A9',
    commandId: 'aurelia',
    index: 9,
    title: 'Final Approach',
    location: 'The public pier',
    enemies: ['ironbloom', 'chitin'],
    mode: 'Build',
    battle: 'Final assault',
    objective: 'Claim the Singularity Core and land the fleet through Ironbloom’s coastal batteries.',
    situation:
      'Send the transports to C2 for ground reinforcements. If the flagship falls, take the emergency clamp there.',
    plans: {
      A: 'Hold the range house at A3 and land the flagship intact.',
      B: 'Break both couplers at E2. Release the flagship to land the transports.',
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
  },
  {
    id: 'rustborn-01',
    code: 'R1',
    commandId: 'rustborn',
    index: 1,
    title: 'Finders Keepers',
    location: 'Rustbasin Gulch',
    enemies: ['aurelia'],
    mode: 'Detachment',
    battle: 'Ambush',
    objective: 'Wreck the armored recovery column and steal its first working siege gun.',
    situation: 'The siege gun outranges your weapons. It has to turn the entire truck to aim.',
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
  },
  {
    id: 'rustborn-02',
    code: 'R2',
    commandId: 'rustborn',
    index: 2,
    title: 'Double or Nothing',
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
  },
  {
    id: 'rustborn-03',
    code: 'R3',
    commandId: 'rustborn',
    index: 3,
    title: 'Repossession',
    location: 'Acid Bridgehead',
    enemies: ['ironbloom'],
    mode: 'Build',
    battle: 'Industrial raid',
    objective: 'Melt three Ironbloom dies under fire to put a rolling foundry on wheels.',
    situation:
      'Anvils push over the cart bridge. Each poured die arms another foundry gun. The magnet can pull your wrecks into the way.',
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
  },
  {
    id: 'rustborn-04',
    code: 'R4',
    commandId: 'rustborn',
    index: 4,
    title: 'Cut Me Loose',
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
  },
  {
    id: 'rustborn-05',
    code: 'R5',
    commandId: 'rustborn',
    index: 5,
    title: 'Steal the Factory',
    location: 'Caravan Wastes',
    enemies: ['chitin', 'glassbone'],
    mode: 'Mobile',
    battle: 'Base migration',
    objective: 'Break the east blockade and disable Glassbone’s clamp works.',
    situation: 'The swarm follows heat. Keep a plant running to draw it toward the ridge factory.',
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
  },
  {
    id: 'rustborn-06',
    code: 'R6',
    commandId: 'rustborn',
    index: 6,
    title: 'Shoot the Catch',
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
  },
  {
    id: 'rustborn-07',
    code: 'R7',
    commandId: 'rustborn',
    index: 7,
    title: 'Five Bridges Too Many',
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
  },
  {
    id: 'rustborn-08',
    code: 'R8',
    commandId: 'rustborn',
    index: 8,
    title: 'Build a Monster',
    location: 'The uphill lane',
    enemies: ['chitin', 'ironbloom'],
    mode: 'Turnaround',
    battle: 'Wreck recovery',
    objective: 'Rebuild the Rust-Crown War-Rig and drive its salvage ram through the mine door.',
    situation:
      'Chitin guts the first assault. Ironbloom rushes salvage crawlers into the wrecks. Coil can revive an escort while the crew refits the rig.',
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
  },
  {
    id: 'rustborn-09',
    code: 'R9',
    commandId: 'rustborn',
    index: 9,
    title: 'Grand Theft Orbit',
    location: 'The mine road',
    enemies: ['aurelia', 'chitin'],
    mode: 'Mobile',
    battle: 'Final assault',
    objective: 'Seize the Singularity Core and lock your stolen booster cradle onto the flagship’s landing collar.',
    situation: 'Tow the cradle from C3 to C1. Drive off enemy crews before they reclaim it.',
    plans: {
      A: 'Break both moorings at A1 and B1. Bring a War-Rig to C1 to claim the foundry.',
      B: 'Destroy the three toll anchors at B2, D2 and C4. Sacrifice the cradle to bridge the chasm.',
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
  },
] as const;
