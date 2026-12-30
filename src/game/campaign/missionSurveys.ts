import type { CampaignMissionId, SurveyGridRows } from './types.js';

// Terrain labels are shared by map fixtures, live operations and the authoring tools.
// Loading a battlefield must not load the dialogue or objectives of an older mission.
interface MissionSurvey {
  readonly footprint: readonly [number, number];
  readonly gridRows: SurveyGridRows;
}

export const missionSurveys = {
  'ironbloom-01': {
    footprint: [60, 55],
    gridRows: [
      ['Clock tower', 'Gate 47', 'Payday steps', 'Smoking stacks', 'Whistle house'],
      ['Lost property', 'Parade road', 'Sand spill', 'Dryer', 'Old bus wash'],
      ['Boiler backs', "May's lay-by", 'Split hopper', 'Low pipe', 'Paint shed'],
      ['Laundry', 'Clothing line', 'Mold carts', "Brother's pit", 'Salvage exit'],
      ['Steam steps', 'Soup kitchen', 'Lunch court', 'Handcar rail', 'High wall'],
    ],
  },
  'ironbloom-02': {
    footprint: [80, 65],
    gridRows: [
      ['Washing line', 'West racks', 'Distant rail', 'East racks', 'Chimney lane'],
      ['Laundry gate', 'Footbridge', 'Channel', 'Cart span', 'Shift stairs'],
      ['West apron', 'Bed one', 'Crane aisle', 'Bed two', 'Cast-offs'],
      ['Locker room', 'West green', 'Yard', 'Power plinth', 'Refuge'],
      ['Scrap well', 'Turnaround', 'Bus gate', 'Canteen', 'Memorial'],
    ],
  },
  'ironbloom-03': {
    footprint: [110, 90],
    gridRows: [
      ['Upper rail', 'Yard', 'Clay ramp', 'Slag heap', 'Water tower'],
      ['Old bus', 'North loop', 'Wall apron', 'Weigh steps', 'Cutting sheds'],
      ['Broken road', 'Cart bridge', 'Scale house', 'Footbridge', 'Acid weir'],
      ['River wrecks', 'South loop', 'Crane rail', 'Mold shed', 'Deep cut'],
      ['Nomad road', 'Shears', "Clerk's car", 'Paint oven', 'Catch fence'],
    ],
  },
  'ironbloom-04': {
    footprint: [115, 120],
    gridRows: [
      ['Parcel yard', 'Records', 'North bend', 'Credit depot', 'Switch ramp'],
      ['West gap', 'West office', 'Fountain', 'Hotel lobby', 'East ramp'],
      ['Night crew', 'West stop', 'Holo mall', 'Bond stop', 'Bond office'],
      ['Canteen', 'Underpass', 'Scales', 'Underpass', 'Proof shop'],
      ['Hot scrap', 'Green', 'Works', 'Firing kilns', 'Spur'],
    ],
  },
  'ironbloom-05': {
    footprint: [130, 140],
    gridRows: [
      ['Ore tip', 'Windlass', 'High road', 'Power house', 'Model homes'],
      ['Dormitory', 'Forge stair', 'Cable walk', 'Crane court', 'Material ramp'],
      ['District', 'Scrap', 'Deep lock', 'Mill floor', 'Mill roof'],
      ['Green seam', "Strikers' cafe", 'Orange span', 'Employee stair', 'Loan lab'],
      ['Low road', 'Barges', 'Missing deck', 'Clinic', 'Catch pool'],
    ],
  },
  'ironbloom-06': {
    footprint: [145, 115],
    gridRows: [
      ['West ramp', 'Smelter', 'Citadel', 'Upper green', 'Vent'],
      ['Stone horn', 'Cutters', 'North scale', 'East horn', 'Barge yard'],
      ['Dock', 'West loader', 'Clay pit', 'East loader', 'Brine ford'],
      ['Intake', 'Drift boom', 'Spillway', 'Silt track', 'Pump huts'],
      ['Deep sea', 'Reed bed', 'Red buoy', 'South gauge', 'High shelf'],
    ],
  },
  'ironbloom-07': {
    footprint: [155, 145],
    gridRows: [
      ['Gate 47', 'Armature steps', 'Hall of Cranes', 'Board rooms', 'Guard ramp'],
      ['Clock', 'Tram junction', 'North fountain', 'Closed road', 'Freight shaft'],
      ["May's stop", 'Hall of Hands', 'Pole avenue', 'Hall of Fire', 'Heliport'],
      ['Lunch court', 'Green', 'Petition stairs', 'Old brick kiln', 'Vent'],
      ["Bathers' lane", 'Rail scrap', 'Citadel', 'Press shop', 'Outfall'],
    ],
  },
  'ironbloom-08': {
    footprint: [170, 110],
    gridRows: [
      ['Chilled tanks', 'Coolant walk', 'Repair gantry', 'Upper valve', 'Cab stair'],
      ['Green', 'Weir bridge', 'North shelf', 'Slag trench', 'Old cab'],
      ['Citadel', 'First rod', 'Second rod', 'Viaduct', 'Third rod'],
      ['Cutter shed', 'Drill court', 'South ramp', 'Test track', 'Motor shop'],
      ['Wreck pit', 'Ruined foundry', 'Underpass', 'Broken giants', 'False gate'],
    ],
  },
  'ironbloom-09': {
    footprint: [135, 150],
    gridRows: [
      ['Assembly hall', 'House roofs', 'Joint Yard', 'Ticket booths', 'Bowl green'],
      ['Tally stair', 'Left hinge', 'Gate cab', 'Right hinge', 'Brick works'],
      ['Staff steps', 'Hoist pit', 'Open well', 'Hoist pit', 'Service stair'],
      ['Credit arch', 'Toll apron', 'Divided road', 'Pier office', 'Red pavement'],
      ['West sump', 'Scrap', 'Customs house', 'Sea wall', 'Pier plate'],
    ],
  },
  'glassbone-01': {
    footprint: [55, 75],
    gridRows: [
      ['Switching yard', 'Ambulance bay', 'Glass doors', 'Night intake', 'Wards'],
      ['Power kiosk', 'Ramen sign', 'Old stop', 'Service ramp', 'Roof tanks'],
      ['Down stairs', 'Trench', 'Trench', 'Hinge deck', 'Rear stair'],
      ['Low alley', 'Torn lamps', 'Deck ramp', 'Parking', 'Capsule hotel'],
      ['Candle stall', 'Records booth', 'Dispatch', 'Washhouse', 'Salt alley'],
    ],
  },
  'glassbone-02': {
    footprint: [75, 90],
    gridRows: [
      ['Radiator', 'Cloister', 'Lotus pool', 'Old temple', 'North gate'],
      ['Dye shop', 'Blind alley', 'Third Eye', 'Bathhouse', 'Cut-price depot'],
      ['Green cache', 'Blue Dose', 'Pink landing', 'Stair market', 'Belladonna'],
      ['Cold green', 'Back court', 'Overflow', "Chemist's cross", 'Traffic booth'],
      ['Pump', 'Siphon bay', 'Arcology', 'Wing rack', 'Found steps'],
    ],
  },
  'glassbone-03': {
    footprint: [120, 120],
    gridRows: [
      ['Data walk', 'Hospital siding', 'Freight elevator', 'Sale station', 'Scrap exchange'],
      ['Western relay', 'Blue tiles', 'Gallery', 'White tiles', 'Eastern relay'],
      ['Copyist', 'Bank', 'Auction floor', 'Customs', 'Yard of ribs'],
      ['Green vein', 'Ochre tiles', 'Spiral road', 'Green tiles', 'Claim office'],
      ['Arcology', 'Scrap', 'Pawn salon', 'Southern relay', 'Bus turn'],
    ],
  },
  'glassbone-04': {
    footprint: [125, 70],
    gridRows: [
      ['Works', 'Cryo car park', 'Archive annex', 'Punch office', 'Sky post'],
      ['Scrap', 'Wax press', 'Queue yard', 'Bridge to Records', 'Night bank'],
      ['Brewery', 'Broken gate', 'Parcel arcade', 'Records', 'North bend'],
      ['Foliage', 'West gap', 'West office', 'Underpass', 'Fountain'],
      ['Night crew', 'Conveyor', 'West stop', 'Rail trench', 'Southern stairs'],
    ],
  },
  'glassbone-05': {
    footprint: [125, 130],
    gridRows: [
      ['Rooftop club', 'Ivy arch', 'Nursery call', 'Rain gardens', 'Rear stairs'],
      ['Freight arch', 'Violet branch', 'Cascade', 'Gold branch', 'Steam clinic'],
      ['Spare works', 'Plinth', 'Dispatch', 'Pumps', 'Silver branch'],
      ['Green', 'Ship ramp', 'Scrap', 'Covered dye pits', 'Forgotten chapel'],
      ['Receiving door', 'Capsule rooms', 'Night diners', 'End of line', 'Customs call'],
    ],
  },
  'glassbone-06': {
    footprint: [140, 125],
    gridRows: [
      ['Salt', 'Wind mast', 'Roof chimneys', 'Hotel wall', 'Dry well'],
      ['Reef', 'Sea lane', 'High sign', 'Hot bath', 'Tile ramp'],
      ['Dock', 'Car park', 'Submerged tram', 'Shop roofs', 'Night pier'],
      ['Radio', 'Front gardens', 'Corner shop', 'False terrace', 'Customs boats'],
      ['Citadel', 'Boat house', 'Baths queue', 'Old main', 'Collector gate'],
    ],
  },
  'glassbone-07': {
    footprint: [155, 145],
    gridRows: [
      ['Transmitter', 'High signal', 'Empty high street', 'Memorial', 'Tower park'],
      ['Through line', 'Arches', 'Wash siding', 'North stair', 'East signal'],
      ['Empty lot', 'Film club', 'Turntable', 'Straight road', 'Tram hotel'],
      ['Rear lane', 'South signal', 'Understudy', 'Empty terrace', 'Milk Street'],
      ['Scrap park', 'Citadel', 'Green', 'Hangars', 'Company yard'],
    ],
  },
  'glassbone-08': {
    footprint: [85, 80],
    gridRows: [
      ['Outer apron', 'Palm court', 'High board', 'Staff court', 'Storm shore'],
      ['Private baths', 'First light', 'Tile passage', 'Second light', 'Shoe lockers'],
      ['Back corridor', 'Mirror', 'Freight office', 'Service desk', 'Drain'],
      ['Treatment ward', 'Last light', 'Low landing', 'Third light', 'Open windows'],
      ['Sea', 'Damaged court', 'Mud', 'Pier steps', 'Towel deck'],
    ],
  },
  'glassbone-09': {
    footprint: [145, 95],
    gridRows: [
      ['Surface yard', 'Solar awning', 'Receiver port', 'Red freight', 'Service rim'],
      ['Lockers', 'Laundry court', 'Rail court', 'Dryers', 'Air intake'],
      ['Stair', 'Back of one', 'Back of two', 'Back of three', 'Kettle stairs'],
      ['Freight desk', 'Linen hall', 'Baskets', 'Last hooks', 'Filter plate'],
      ['Water glass', 'Low bath', 'Breach', 'Foul water', 'Mine lip'],
    ],
  },
  'chitin-01': {
    footprint: [65, 65],
    gridRows: [
      ['Dead pine', 'Root comb', 'Six mouths', 'Coral trees', 'Survey tent'],
      ['Fir saddle', 'Western eye', 'Thin ramp', 'Eastern eye', 'Loom moss'],
      ['Ragged green', 'Water', 'Bare cut', 'Water', 'Scent patch'],
      ['Old fox', 'Survey reel', 'Pegs', 'Bitter leaves', 'Fallen drill'],
      ['Mud fan', 'Orange stain', 'Spring', 'Small cave', 'Glass bank'],
    ],
  },
  'chitin-02': {
    footprint: [90, 85],
    gridRows: [
      ['Moss cup', 'West family', 'North trail', 'East family', 'White pump'],
      ['Left pocket', 'Outer rib', 'Nexus', 'Outer rib', 'Right pocket'],
      ['Fir', 'Nursery', 'Bowl', 'Wall sieve', 'Nursery green'],
      ['Hungry family', 'Scoop', 'Tail', 'Empty kitchen', 'Feet'],
      ['Tide pools', 'Drop', 'Turnstiles', 'Shallows', 'Tide pools'],
    ],
  },
  'chitin-03': {
    footprint: [115, 110],
    gridRows: [
      ['West flags', 'Fleet scales', 'Reserve gate', 'Fleet scales', 'White bed'],
      ['First clutch', 'West comb', 'First stop', 'Hatching trays', 'Shelf ramp'],
      ['Vent', 'Braid', 'Second clutch', 'Cutoff', 'Third clutch'],
      ['Stone road', 'Tasting bar', 'Descent', 'Milk carts', 'Empty beds'],
      ['Scrap basin', 'Nexus', 'Local green', 'Horn bend', 'Dry sieve'],
    ],
  },
  'chitin-04': {
    footprint: [115, 105],
    gridRows: [
      ['Truck ramp', 'Old union', 'Change room', 'Lift shop', 'Pipe heap'],
      ['West fan', 'Wool gallery', 'Number line', 'Bottle gallery', 'East fan'],
      ['Carpet row', 'Staff gate', 'Fern lobby', 'Canteen', 'Dry cleaner'],
      ['Scrap', 'Works', 'South fan', 'Tenements', "Cutters' camp"],
      ['Deep green', 'Drain', 'Low steps', 'Movie house', 'Upper road'],
    ],
  },
  'chitin-05': {
    footprint: [125, 125],
    gridRows: [
      ['Abandoned drill', 'Outer rain', 'Custody road', 'Enamel cliffs', 'Copper hedge'],
      ['Red landing', 'West bed', 'North turn', 'East bed', 'Reclaimer'],
      ['Scrap shelf', 'Voltaic', 'Heart', 'Green mouth', 'Roadstead'],
      ['Salt train', 'Factory ledge', 'South bed', 'Hook path', 'Reed ferry'],
      ['Green inlet', 'District', 'Biopsy pier', 'Sap works', 'South ford'],
    ],
  },
  'chitin-06': {
    footprint: [135, 115],
    gridRows: [
      ['Survey hut', 'North ford', 'Marker post', 'Fish auction', 'Old canal'],
      ['Warm ward', 'Red channel', 'Brace camp', 'Eel nursery', 'Low intake'],
      ['West spur', 'South scale', 'Shared ward', 'Ferry trail', 'Salt shelf'],
      ['Root bridge', 'Blue channel', 'Small ward', 'Bell pile', 'Sluice ramp'],
      ['Green', 'District', 'Mud turn', 'Scrap', 'High limestone'],
    ],
  },
  'chitin-07': {
    footprint: [145, 120],
    gridRows: [
      ['Flood garden', 'West pump', 'Stone rim', 'East pump', 'Work huts'],
      ['Willow stand', 'Fen shelf', 'Lower stairs', 'Copper shelf', 'Ore pit'],
      ['Filter mouth', 'Green', 'Old root', 'Scrap', 'Dry mouth'],
      ['Nest basin', 'Cattails', 'Workshop', 'Pressure tank', 'Nest terrace'],
      ['Sand tooth', 'West bed', 'Citadel', 'East bed', 'Air shaft'],
    ],
  },
  'chitin-08': {
    footprint: [175, 160],
    gridRows: [
      ['First crack', 'Two lakes', 'Cutting camp', 'Convoy turn', 'Moving wall'],
      ['Old fox', 'Spring', 'Market berm', 'Tar pits', 'Glass road'],
      ['West gang', 'Ash steps', 'Middle gang', 'Hollow', 'East gang'],
      ['West gate', 'West ledge', 'Dry parade', 'East ledge', 'East gate'],
      ['Low mouth', 'Warm scrap', 'Citadel', 'Rain beds', 'Lower mouth'],
    ],
  },
  'chitin-09': {
    footprint: [160, 75],
    gridRows: [
      ['Old stairs', 'Clear water', 'Wash drum', 'Leak', 'First light'],
      ['Change house', 'Thick root', 'Gravel', 'Sump', 'Haul ramp'],
      ['Plate', 'Nursery strip', 'Drain lip', 'Narrow bridge', 'Upper plate'],
      ['Citadel', 'Cartway', 'Rich vein', 'Marks', 'Road drain'],
      ['Scrap', 'Feed chute', 'Coal lift', 'Guard mouth', 'Fell light'],
    ],
  },
  'aurelia-01': {
    footprint: [75, 65],
    gridRows: [
      ['West wall', 'Number Nine cut', 'Gate house', 'Fair steps', 'Market roofs'],
      ['Rescue basin', 'Pilot light', 'Sluice apron', 'Berth six', 'Crane seat'],
      ['Mud lane', 'Pillars', 'Open water', 'Empty pier', 'Hotel ramp'],
      ['Lectern', 'Near ramp', 'Last span', 'Break', 'Slip hotel'],
      ['Freight shed', 'Gold launch', 'Tall standards', 'Hotel boats', 'Steam quay'],
    ],
  },
  'aurelia-02': {
    footprint: [80, 85],
    gridRows: [
      ['Sun stairs', 'West beds', 'Water wheel', 'East beds', 'Creeper bridge'],
      ['Steps', 'Warm house', 'Tree', 'Cold house', 'Arcades'],
      ['Guest pier', 'Trellis', 'Fountain', 'Sundial', "Visitors' path"],
      ['Green seam', 'Pottery walk', 'Citadel', 'Service street', 'Tea pavilion'],
      ['Weir', 'Intake', 'Shuttle stop', 'Bird baths', 'Canal'],
    ],
  },
  'aurelia-03': {
    footprint: [120, 125],
    gridRows: [
      ['Sunken rail', 'Wash gantry', 'Reserve cells', 'Pumice', 'Depot viaduct'],
      ['Wrecks', 'Black dock', 'Headquarters', 'Green', 'Old tram'],
      ['West weigh', 'Scales', 'Convoy gate', 'East weigh', 'White shelf'],
      ['Old fan', 'First cut', 'Crossover', 'Troughs', 'Last stop'],
      ['Braid', 'Mud', 'Second bed', 'Drain', 'Claw road'],
    ],
  },
  'aurelia-04': {
    footprint: [125, 120],
    gridRows: [
      ['District site', 'High water', 'Seal works', 'Laundry towers', 'Free exit'],
      ['Green bank', 'Dock', 'Intake', 'Bank house', 'Tollhouse'],
      ['Pier toll', 'Open sea', 'Fish toll', 'Open sea', 'Church toll'],
      ['Convoy entry', 'Tide stairs', 'Free span', 'Bridge wheel', 'Last booth'],
      ['Road camp', 'Salvage', 'Cold rooms', 'Wet market', 'Sawtooth turn'],
    ],
  },
  'aurelia-05': {
    footprint: [145, 135],
    gridRows: [
      ['West road', 'White ward', 'Throat', 'Advance board', 'Depot'],
      ['Long stairs', 'Mail shed', 'Switch', 'Relief loop', 'Hotel'],
      ['Power', 'Transfer', 'Staff arcade', 'Transfer', 'Arcade exit'],
      ['Side gate', 'Blue', 'District', 'Amber', 'Pump'],
      ['Scrap', 'West lift', 'Green', 'East lift', 'Empty garden'],
    ],
  },
  'aurelia-06': {
    footprint: [165, 150],
    gridRows: [
      ['Rock wind', 'Ledger road', 'High square', 'Rim vent', 'Weather office'],
      ['Folded rail', 'Fence', 'Long stairs', 'Dust scar', 'Depot'],
      ['West square', 'Black mesa', 'Sun square', 'Cracked road', 'Test convoy'],
      ['Short cut', 'Rise', 'Catch terrace', 'Lower vents', 'Green'],
      ['Freight shed', 'Alloy', 'Citadel', 'Camp', 'Caravan road'],
    ],
  },
  'aurelia-07': {
    footprint: [150, 150],
    gridRows: [
      ['Co-op', 'Green', 'Ringline', 'Upper docks', 'Cold stairs'],
      ['Maker yard', 'Tool lift', 'North steps', 'Charge hall', 'Government pier'],
      ['Scrap', 'West steps', 'Dial', 'East steps', 'Broadcast court'],
      ['Cypress bank', 'Warm house', 'Wheel', 'Cold house', 'Nursery lane'],
      ['Lower canal', 'Guest pier', 'Citadel', 'Private clinic', 'Weir'],
    ],
  },
  'aurelia-08': {
    footprint: [145, 135],
    gridRows: [
      ['Weather flags', 'Flight school', 'Fleet office', 'Private roof', 'Departure'],
      ['Outer pad', 'Roof garden', 'Relay roof', 'Walled court', 'Last cradle'],
      ['Green', 'Dispatch pad', 'Open well', 'Filing annex', 'Record office'],
      ['Citadel', 'Freight throat', 'Main ramp', 'Lift shed', 'Crew walk'],
      ['Scrap', 'Face shop', 'Shunter', 'Low ramp', 'Cloud motors'],
    ],
  },
  'aurelia-09': {
    footprint: [150, 115],
    gridRows: [
      ['Stair road', 'High rooms', 'Aquarium', 'Resort pier', 'Fleet berth'],
      ['Heavy toll', 'Hotel gate', 'Banquet room', 'Laundry mouth', 'Crane road'],
      ['Striker plate', 'Apron light', 'Deep water', 'Gatehouse', 'Road end'],
      ['Inner light', 'Broken sea wall', 'Buoy line', 'Fishing stage', 'Truck plate'],
      ['Gate 47', 'Reed shoal', 'Supply float', 'Citadel', 'Green'],
    ],
  },
  'rustborn-01': {
    footprint: [70, 60],
    gridRows: [
      ['Salt hills', 'Old drive', 'Tram wires', 'Stop', 'Nine cut'],
      ['West ford', 'Scrap barrel', 'Toll camp', 'East bridge', 'Wet ditch'],
      ['Marker fork', 'Dry wash', 'Acid', 'Blind turn', 'Galvanizing yard'],
      ['Garage', 'Low ramp', 'Old highway', 'Survey wreck', 'Hoist'],
      ['Fuel shed', 'Cattle grate', 'Spark plug', 'Wrong axle', 'Brine'],
    ],
  },
  'rustborn-02': {
    footprint: [85, 85],
    gridRows: [
      ['White ridge', 'Lookout', 'Cable cars', 'Scorched palms', 'Back road'],
      ['Entrance', 'Sign', 'Upper bend', 'Postcard hut', 'Old exit'],
      ['Visitor bay', 'Barracks lot', 'Chimney', 'Spill of ore', 'Toll cabin'],
      ['Low bend', 'Yard', 'Souvenirs', 'Lower return', 'Gate'],
      ['Rock arch', 'Burnt orchard', 'Drain', 'Tow office', 'Collector yard'],
    ],
  },
  'rustborn-03': {
    footprint: [115, 100],
    gridRows: [
      ['Broken road', 'Cart bridge', 'Weigh office', 'Footbridge', 'Hot bank'],
      ['River wrecks', 'South loop', 'Magnet', 'Mold shed', 'Rim'],
      ['Drop ramp', 'Shears', "Clerk's car", 'Paint oven', 'Clay stairs'],
      ['Green', 'Works lot', 'Gate scales', 'Scrap piles', 'Cinder drive'],
      ['Road camp', 'Yard', 'Buyer', 'Twisted bus', 'Private exit'],
    ],
  },
  'rustborn-04': {
    footprint: [145, 105],
    gridRows: [
      ['Upper pier', 'Inspection', 'Fish toll', 'Church toll', 'Free exit'],
      ['Printer loop', 'Tidal steps', 'Intake', 'Last booth', 'Brick climb'],
      ['Assembly', 'West drum', 'Free span', 'East drum', 'Hairpin'],
      ['Works', 'Bluff', 'Underwater line', 'Bridge wheel', 'Cold rooms'],
      ['Green', 'Wreck slope', 'Detour', 'Canopy', 'Market'],
    ],
  },
  'rustborn-05': {
    footprint: [180, 100],
    gridRows: [
      ['Toll riders', 'Wind notch', 'Cliff market', 'Salt track', 'Palm shelf'],
      ['Water still', 'Paper grove', 'Saddle', 'Long sand', 'Oasis'],
      ['District', 'Main pass', 'Folded roads', 'Bus row', 'Workshop'],
      ['Green', 'Hot wash', 'Spring', 'Dry canyon', 'Stone pans'],
      ['Scrap', 'Bidder camp', 'South gate', 'Crooked drain', 'Mirror yard'],
    ],
  },
  'rustborn-06': {
    footprint: [160, 150],
    gridRows: [
      ['Upper wind', 'Chin road', 'High square', 'Whistling vent', 'Bidders'],
      ['Water truck', 'Folded rail', 'Upper turn', 'Blind shoulder', 'Survey office'],
      ['West square', 'Black mesa', 'Sun square', 'Cracked road', 'Citadel'],
      ['North slope', 'Freight switch', 'Distant pad', 'Lower bend', 'Green'],
      ['School exit', 'School scale', 'Valley kitchen', 'Chalk road', 'Scrap'],
    ],
  },
  'rustborn-07': {
    footprint: [160, 160],
    gridRows: [
      ['Fish camp', 'Water', 'Bell plate', 'Lighthouse', 'Junk spur'],
      ['Net plate', 'Rope bridge', 'High bridge', 'Rail bridge', 'Coal plate'],
      ['Flats', 'Boat lift', 'Registry', 'Lost depot', 'Flats'],
      ['Wind', 'Mud bridge', 'Green', 'Glass bridge', 'Toll fleet'],
      ['Citadel', 'Tin plate', 'Outflow', 'Salt plate', 'Salt yard'],
    ],
  },
  'rustborn-08': {
    footprint: [175, 145],
    gridRows: [
      ['School tunnel', 'First turnout', 'Rim', 'Cable hill', 'Mine door'],
      ['Bus yard', 'Hook bend', 'Short cut', 'Upper toll', 'Ore road'],
      ['Old curve', 'Fuel', 'Decision', 'Climbing lane', 'Scree'],
      ['Green', 'Citadel', 'Cheap lane', 'Dry pit', 'Tower office'],
      ['Scrap', 'Employees', 'Payroll', 'Money house', 'Back lot'],
    ],
  },
  'rustborn-09': {
    footprint: [165, 120],
    gridRows: [
      ['Tide plate', 'Last asphalt', 'High gate', 'School turn', 'Lookout'],
      ['Fishing fleet', 'Gap', 'Tow shop', 'Hairpin', 'Collector camp'],
      ['Open water', 'Old exit', 'Passing bay', 'Ridge', 'Upper return'],
      ['Wet road', 'Gate house', 'Blind corner', 'Storeyard', 'Citadel'],
      ['Mine plate', 'Lamp', 'Rock fall', 'Scrap', 'Green'],
    ],
  },
} as const satisfies Readonly<Record<CampaignMissionId, MissionSurvey>>;
