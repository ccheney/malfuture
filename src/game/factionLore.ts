/**
 * Central Faction Lore Nomenclature & Helper Lookups for MALFUTURE (Issue #125).
 *
 * Single source of truth across all 5 playable factions:
 *   `ironbloom` | `glassbone` | `chitin` | `aurelia` | `rustborn`
 *
 * Preserves hard constraints:
 *   - Ironbloom Syndicate `scout` remains `Cybertruck` (`CYBERTRUCK`).
 *   - `Starshield` remains intact for the 5-satellite orbital constellation, launchpad payload,
 *     and orbital HUD status copy across every faction.
 *   - The launchpad's flight hardware is neutral text for every faction: Starship, Super Heavy /
 *     booster, Mechazilla, stage separation, catch and restack popups, the mission-phase telemetry
 *     labels (`STARSHIP_PHASE_LABELS`) and the BUILD STARSHIP STACK / LAUNCH STARSHIP buttons. Only the
 *     pad's own name goes through `getDefName` / `getDefShort` (e.g. the "... LOST" abort popup).
 *   - Neutral world features (Singularity Cores, Salvage Relays, Viridian/Voltaic/Starfire Vitrix,
 *     Supply Caches, Disasters) stay consistent across all factions for clear MP callouts.
 */

import { t } from '../i18n/format.js';
import type { FactionId } from './types.js';

export interface LoreEntry {
  readonly name: string;
  readonly short: string;
  readonly desc?: string;
}

export interface DirectiveLoreEntry {
  readonly name: string;
  readonly short: string;
  readonly desc: string;
}

export interface HoloCueOverride {
  readonly title: string;
  readonly subtitle: string;
}

export interface FactionLorePack {
  readonly id: FactionId;
  readonly callsign: string;
  readonly buildings: Readonly<Record<string, LoreEntry>>;
  readonly units: Readonly<Record<string, LoreEntry>>;
  readonly research: Readonly<Record<string, LoreEntry>>;
  readonly powers: Readonly<Record<string, LoreEntry>>;
  readonly directives: Readonly<Record<string, DirectiveLoreEntry>>;
  readonly yardTiers: Readonly<Record<number, string>>;
  readonly veterancy: readonly [string, string, string];
  readonly uiTabs: Readonly<Record<'structures' | 'droids' | 'vehicles' | 'research', string>>;
  readonly uiCategories: Readonly<Record<string, Readonly<Record<string, string>>>>;
  readonly roleTags: Readonly<Record<'droid' | 'vehicle' | 'air' | 'structure' | 'hero', string>>;
  readonly holoCues: Readonly<Record<string, HoloCueOverride>>;
}

export const PLAYABLE_FACTIONS: readonly FactionId[] = Object.freeze([
  'ironbloom',
  'glassbone',
  'chitin',
  'aurelia',
  'rustborn',
]);

export function normalizeFactionId(raw: string | null | undefined): FactionId {
  const key = String(raw || '').toLowerCase();
  if (key === 'glassbone' || key === 'chitin' || key === 'aurelia' || key === 'rustborn') {
    return key;
  }
  return 'ironbloom';
}

export const FACTION_LORE: Readonly<Record<FactionId, FactionLorePack>> = Object.freeze({
  ironbloom: {
    id: 'ironbloom',
    callsign: 'FORGE-MARSHAL',
    yardTiers: Object.freeze({
      1: 'Forge Outpost',
      2: 'Union Hall',
      3: 'Blast Citadel',
      4: 'Iron Monolith',
    }),
    veterancy: ['Recruit', 'Hardened', 'Forge-Elite'],
    uiTabs: Object.freeze({
      structures: 'FOUNDRY',
      droids: 'UGVs',
      vehicles: 'ARMOR',
      research: 'TECH',
    }),
    uiCategories: Object.freeze({
      structures: {
        economy: 'SMELTER & LOGISTICS',
        production: 'FOUNDRY BAYS',
        fortifications: 'BLAST FORTIFICATIONS',
        defenses: 'PERIMETER TURRETS',
        tech: 'HEAVY LAB & STRIKE',
      },
      droids: {
        combat: 'COMBAT UGVs',
        specialist: 'WELDERS & HAZMAT',
      },
      vehicles: {
        economy: 'HAULERS & RIGS',
        combat: 'HEAVY ARMOR & SIEGE',
        drone_air: 'HIVE TRUCKS & VTOL',
      },
      research: {
        economy: 'BOILER & HARVEST',
        combat: 'ARMOR & SLAG SHELLS',
        fortifications: 'BLAST WALL TIERS',
        tactical: 'OPTICS & LAUNCH RACKS',
        edicts: 'UNION OVERRIDES',
      },
    }),
    roleTags: Object.freeze({
      droid: 'UGV',
      vehicle: 'Armor',
      air: 'VTOL',
      structure: 'Foundry',
      hero: 'Juggernaut',
    }),
    buildings: Object.freeze({
      yard: {
        name: 'Union Foundry-Yard',
        short: 'FOUNDRY HQ',
        desc: 'The yard supplies 40 Power and 0.5 Alloy/s, stores 500 VTX and 600 Alloy, and supports construction within 22 tiles. Upgrade it to an Iron Monolith or pack it into a Gantry Flag-Rig [U] to move out.',
      },
      power: {
        name: 'Blast-Stack Turbine',
        short: 'BLAST STCK',
        desc: 'Each turbine provides 100 Power and gives buildings within 3 tiles Furnace Overpressure. One speeds production by 20% and turret fire by 15%, while a second raises those bonuses to 35% and 25%.',
      },
      refinery: {
        name: 'Smelter Refinery',
        short: 'REFINERY',
        desc: 'A free Furnace Hauler feeds raw Vitrix to the refinery, which adds 1500 VTX storage and starts at 20 Credits/s. Upgrade through Tier 3 to process more.',
      },
      silo: {
        name: 'Pressurized Vat-Silo',
        short: 'VAT SILO',
        desc: 'This silo holds 5000 VTX, or 10000 at Tier 2. Leave room around it in case it blows.',
      },
      extractor: {
        name: 'Blast-Furnace Smelter',
        short: 'SMELTER',
        desc: 'A free Magnet-Crawler brings Scrap to the smelter, which stores 300 Alloy and produces up to 5 Alloy/s before upgrades through Tier 3. Once VTX storage is 90% full, spare capacity turns 4 VTX into 1 Alloy at up to 1 Alloy/s.',
      },
      alloysilo: {
        name: 'Ingot Gantry-Bunker',
        short: 'INGOT BAY',
        desc: 'The bunker holds 5000 Alloy in reinforced vaults, doubling to 10000 at Tier 2.',
      },
      droidbay: {
        name: 'UGV Assembly Bunker',
        short: 'UGV BUNKER',
        desc: 'Fabricates K-9 Strikers, Tread-Mule Salvos, Arc-Welder Spiders, and Slag-Burner UGVs.',
      },
      factory: {
        name: 'Heavy War-Foundry',
        short: 'WAR FOUNDR',
        desc: 'Assembles Furnace Haulers, Magnet-Crawlers, Gantry Flag-Rigs, Cybertrucks, Blast-Furnace Tanks, Anvil HK-Tanks, Rail-Howitzers, Six-Cell Hive-Trucks, Tesla-Goliath Mechs, Crucible Land-Ships, Union Crane-Haulers, Blower Air-Skiffs, Slagjaws & Ironclad Juggernauts.',
      },
      helipad: {
        name: 'Armored VTOL Deck',
        short: 'VTOL DECK',
        desc: 'This armored deck launches gunships, interceptors and troop dropships.',
      },
      wall: {
        name: 'Blast Wall',
        short: 'BLAST WALL',
        desc: 'Riveted steel plates link up to stop light fire. Upgrade the line to Reinforced Blast Walls and then Citadel Forged-Walls.',
      },
      wallgate: {
        name: 'Blast Gatehouse',
        short: 'BLAST GATE',
        desc: 'Convert a Blast Wall into a gate that opens for friendly troops and haulers, then closes behind them to keep the enemy out.',
      },
      wallturret: {
        name: 'Bastion Gun-Wall',
        short: 'GUN WALL',
        desc: 'Twin long-range autocannons fit directly onto a Blast Wall and improve with each wall upgrade.',
      },
      turret: {
        name: 'Twin-Flak Pillbox',
        short: 'PILLBOX',
        desc: 'Twin autocannons engage troops on the ground and aircraft overhead.',
      },
      sam: {
        name: 'Quad-Flak SAM Cage',
        short: 'SAM CAGE',
        desc: 'Four missile launchers cover the sky, leaving ground defense to the rest of the line.',
      },
      hive: {
        name: 'Hex-Cell Launch Citadel',
        short: 'HEX HIVE',
        desc: 'The turret sends micro-drones out from a reserve of 80, recovers survivors and builds replacements between sorties.',
      },
      emptower: {
        name: 'Copper Arc-Pylon',
        short: 'ARC PYLON',
        desc: 'A microwave dome destroys incoming drones and missiles while its EMP stuns enemy machines. It also unlocks Arc-Furnace Surge [X].',
      },
      obelisk: {
        name: 'Furnace Lance-Tower',
        short: 'LANCE TWR',
        desc: 'The tower focuses Vitrix into a lance that coats its target in burning slag.',
      },
      artillery: {
        name: 'Earthshaker Battery',
        short: 'EARTHSHKR',
        desc: 'The howitzer can hit ground targets out to 23.5 range, but it needs a wall or an escort to cover its 6.0 blind spot.',
      },
      repairbay: {
        name: 'Union Crane-Depot',
        short: 'CRANE DPK',
        desc: 'Six repair drones spend Alloy to mend rigs, Blast Walls and structures anywhere in your base. Each restores 44 HP/s and can be shot down.',
      },
      radar: {
        name: 'Steel Radar-Array',
        short: 'RADAR ARY',
        desc: 'The array links to orbit for Thermal Grid-Sweep [V] and unlocks the Blast-Trench Launchpad, Hex-Cell Launch Citadel, Copper Arc-Pylon, Slagjaws and Arc-Welder Spiders.',
      },
      launchpad: {
        name: 'Blast-Trench Launchpad',
        short: 'LAUNCHPAD',
        desc: 'A single Starship stack carries 5 Starshield satellites per launch. While they scout through the Fog of War over 2 passes, Mechazilla catches both stages for reuse.',
      },
      tech: {
        name: 'Metallurgy Lab',
        short: 'METAL LAB',
        desc: 'Tier 3 metallurgy unlocks Crucible Land-Ships, Slag-Burner UGVs, Rail-Howitzers, Ironclad Juggernauts and Orbital Slag-Silos.',
      },
      superweapon: {
        name: 'Orbital Slag-Silo',
        short: 'SLAG SILO',
        desc: 'The silo guides an Orbital Slag-Hammer [C] onto a target you designate.',
      },
      geotap: {
        name: 'Deep-Bore Foundry Tap',
        short: 'BORE TAP',
        desc: 'A deep bore draws 240 Power and a steady flow of VTX from a thermal vent.',
      },
      sleeper: {
        name: 'Sub-Floor Blast-Trap',
        short: 'BLAST-TRAP',
        desc: 'When an enemy comes close, the buried trap erupts in a spray of shrapnel and micro-drones.',
      },
      relay_pylon: {
        name: 'High-Tension Stanchion',
        short: 'STANCHION',
        desc: 'The stanchion lets you build within 16 tiles and helps adjacent turrets fire 15% faster.',
      },
      aegis_dome: {
        name: 'Blast-Field Projector',
        short: 'BLAST DOME',
        desc: 'The dome shields foundries within 7 tiles from incoming fire.',
      },
      wonder: {
        name: 'Monolith of Labor',
        short: 'MONOLITH',
        desc: 'The tower adds 1000 storage for both VTX and Alloy as you build it in 3 stages. Finishing Stage 3 grants Union bonuses and starts the Wonder victory countdown.',
      },
    }),
    units: Object.freeze({
      droid: {
        name: 'K-9 Striker',
        short: 'K-9 STRIKR',
        desc: 'A rugged four-legged chassis lets this cheap, fast hound take its pulse carbine to the front.',
      },
      rocket: {
        name: 'Tread-Mule Salvo',
        short: 'TREAD-MULE',
        desc: 'A tracked launcher fires rocket salvos that punch through heavy armor and bring down aircraft.',
      },
      engineer: {
        name: 'Arc-Welder Spider',
        short: 'WELDER RIG',
        desc: 'The Spider spends Alloy to weld friendly structures back together or captures an enemy building on contact.',
      },
      purge: {
        name: 'Slag-Burner UGV',
        short: 'SLAG-BRNR',
        desc: 'With 100% immunity to Vitrix, the sprayer can drive into a crystal field to clear clusters and suppress regrowth.',
      },
      harvester: {
        name: 'Furnace Hauler',
        short: 'FURNACE',
        desc: 'This hauler collects Vitrix automatically and shrugs off corrosion, but a full load will explode if the hauler is destroyed.',
      },
      salvager: {
        name: 'Magnet-Crawler',
        short: 'MAG-CRWLR',
        desc: 'The crawler gathers Scrap from salvage yards and wrecks, then brings it back to the Blast-Furnace Smelter.',
      },
      mcv: {
        name: 'Gantry Flag-Rig',
        short: 'GANTRY RIG',
        desc: 'On a clear 3×3 site, deploy the rig [U] to set up a Union Foundry-Yard.',
      },
      scout: {
        name: 'Cybertruck',
        short: 'CYBERTRUCK',
        desc: 'The Cybertruck’s stainless-steel wedge gives it 660 base HP. Its speed and bed-mounted twin autocannon make it a good pick for flank raids and Salvage Relay captures.',
      },
      flamer: {
        name: 'Blast-Furnace Tank',
        short: 'BLAST TANK',
        desc: 'This tracked tank burns through Vitrix and sets its targets alight, dealing 50% extra damage to garrisons.',
      },
      tank: {
        name: 'Anvil HK-Tank',
        short: 'ANVIL HK',
        desc: 'The tank’s high-explosive shells can set off Voltaic deposits under enemy armor.',
      },
      siege: {
        name: 'Rail-Howitzer',
        short: 'HOWITZER',
        desc: 'The walker can shell fortifications and detonate Voltaic veins from well behind the line. Keep an escort close to cover the blind spot around its fragile hull.',
      },
      gunship: {
        name: 'Rivet-Hind VTOL',
        short: 'RIVET-HIND',
        desc: 'Heavy armor lets this gunship cross cliffs and acid rivers under fire to reach enemy haulers.',
      },
      interceptor: {
        name: 'Kestrel Interceptor',
        short: 'KESTREL',
        desc: 'This escort gives up speed for thicker armor and fires only at aircraft.',
      },
      dropship: {
        name: 'Foundry Mule',
        short: 'MULE',
        desc: 'An unarmed dropship carries 4 infantry within a 48u radius and needs 25s to refuel after landing. If it goes down, everyone aboard dies.',
      },
      logistics: {
        name: 'Slagjaw',
        short: 'SLAGJAW',
        desc: 'Three armored Hammerhead drones fly from this unarmed forge, spending Alloy to repair friendly units and drones under fire.',
      },
      swarmer: {
        name: 'Six-Cell Hive-Truck',
        short: 'HIVE-TRUCK',
        desc: 'This truck launches sorties from a stock of 120 micro-drones and replaces any that fail to return.',
      },
      empwalker: {
        name: 'Tesla-Goliath Mech',
        short: 'GOLIATH',
        desc: 'The walker’s arc coils intercept drone swarms in flight and disable enemy weapons.',
      },
      railgun: {
        name: 'Crucible Land-Ship',
        short: 'LAND-SHIP',
        desc: 'A tungsten slug can pierce several armored vehicles in line, but does little damage to buildings.',
      },
      towrig: {
        name: 'Union Crane-Hauler',
        short: 'CRANE-RIG',
        desc: 'The hauler snags wrecks with a magnetic grapple to recover Alloy and VTX. Its welding gear also repairs friendly armor.',
      },
      skimmer: {
        name: 'Blower Air-Skiff',
        short: 'AIR-SKIFF',
        desc: 'Twin ducted fans carry the skiff across acid channels as its rail repeater pours fire into the far bank.',
      },
      leviathan: {
        name: 'Ironclad Juggernaut',
        short: 'IRONCLAD',
        desc: 'Keep the unarmed command crawler within 15 tiles of your line so allies deal 30% more damage and take 25% less. Heavy repair drones also fly 20% faster.',
      },
    }),
    powers: Object.freeze({
      recon_sweep: {
        name: 'Thermal Grid-Sweep',
        short: 'GRID-SWEEP',
        desc: 'Thermal imaging and radar reveal an 18-tile radius through the Fog of War for 15s.',
      },
      emp_shockwave: {
        name: 'Arc-Furnace Surge',
        short: 'ARC SURGE',
        desc: 'The Copper Arc-Pylon destroys airborne swarms and missiles in a pulse that stuns enemy machines for 5s.',
      },
      catalyst_strike: {
        name: 'Orbital Slag-Hammer',
        short: 'SLAG HAMMR',
        desc: 'The strike deals 960 base damage and weakens building armor for 12s, leaving molten slag and up to 4 Voltaic vents.',
      },
    }),
    research: Object.freeze({
      upg_rad_shield: {
        name: 'Lead-Lined Jackets',
        short: 'LEAD-LINE',
        desc: 'K-9 Strikers and Tread-Mule Salvos gain 75% more resistance to Vitrix corrosion.',
      },
      upg_harv_boost: {
        name: 'Overclocked Ripper Jaws',
        short: 'RIPPER JAW',
        desc: 'Furnace Haulers and Magnet-Crawlers gather 35% faster and carry 15 more per load.',
      },
      upg_crystal_cracking: {
        name: 'Blast-Kiln Cracking',
        short: 'KILN CRACK',
        desc: 'Smelter Refineries process 25% more VTX per second and extract 15% more Credits from each load of raw Vitrix.',
      },
      upg_scrap_smelting: {
        name: 'Induction Blast-Smelting',
        short: 'IND SMELT',
        desc: 'Blast-Furnace Smelters can produce 25% more Alloy per second and recover 15% more from each load of Scrap.',
      },
      upg_logistics_net: {
        name: 'Union Conveyor Mesh',
        short: 'CONVEYOR',
        desc: 'Furnace Haulers and Magnet-Crawlers spend 35% less time unloading. Hoppers hold 50% more raw material, and the second through fourth facilities run 10% more efficiently.',
      },
      upg_armor_hp: {
        name: 'Rolled Blast-Plate',
        short: 'BLAST PLT',
        desc: 'Reinforces all friendly combat units with +20% maximum HP.',
      },
      upg_voltaic_ammo: {
        name: 'Depleted-Slag Shells',
        short: 'SLAG SHELL',
        desc: 'A charge of Vitrix slag gives shells and lances 25% more damage.',
      },
      upg_sensors: {
        name: 'Union Watch-Optics',
        short: 'WATCH OPT',
        desc: 'Units and buildings gain 3 sight range, and Thermal Grid-Sweep recharges in 22s instead of 35s.',
      },
      upg_power_grid: {
        name: 'Superheated Boiler Grid',
        short: 'BOILER GRD',
        desc: 'Union Foundry-Yards and Blast-Stack Turbines generate 30% more Power, letting Furnace Lance-Towers fire 20% faster.',
      },
      upg_sat_optics: {
        name: 'Starshield Fire-Control',
        short: 'STARSHIELD FC',
        desc: 'Starshield makes faster passes and feeds your gunners targeting data for 20% more weapon range and 4 extra sight.',
      },
      upg_ai_telemetry: {
        name: 'Foundry Ballistic Core',
        short: 'BALLISTIC',
        desc: 'Predictive fire control marks hostile contacts with targeting brackets and raises the rate of fire by 20%.',
      },
      upg_swarm_ai: {
        name: 'Autonomous Launch-Racks',
        short: 'AUTO-RACKS',
        desc: 'Hex-Cell Launch Citadels and Six-Cell Hive-Trucks send 6 more drones per salvo, with 30% more speed and a 30% wider blast radius. Arc-Furnace Surge recharges in 34s instead of 45s.',
      },
      upg_wall_t2: {
        name: 'Reinforced Blast Walls',
        short: 'BLAST T2',
        desc: 'Tier 2 Blast Walls and Bastion Gun-Walls gain 75% more HP and take 20% less damage. Their guns gain 15% more damage and 1.5 range.',
      },
      upg_wall_t3: {
        name: 'Citadel Forged-Walls',
        short: 'FORGED T3',
        desc: 'Tier 3 Citadel armor gives Blast Walls and Bastion Gun-Walls 160% more HP, 32% less incoming damage and 14 HP/s self-repair. Their guns gain 25% more damage and 3.0 range.',
      },
      upg_edict_overdrive: {
        name: 'Double-Shift Overdrive',
        short: 'DBL SHIFT',
        desc: 'Unlock Double-Shift Overdrive to boost movement, fire rate and production by 20% for 45s. Power efficiency drops 10% during the shift, and the edict has a 90s cooldown.',
      },
      upg_edict_silent_grid: {
        name: 'Blackout Shift',
        short: 'BLACKOUT',
        desc: 'Unlock Blackout Shift to cut enemy detection radius by 40% and Metallurgy Lab research costs by 25% in VTX for 45s. The edict has a 90s cooldown.',
      },
      upg_edict_scorched: {
        name: 'Meltdown Strike',
        short: 'MELTDOWN',
        desc: 'Unlock Meltdown Strike to make your wrecks explode and increase damage to buildings by 25% for 45s. The edict takes 90s to recharge.',
      },
    }),
    directives: Object.freeze({
      martial_overdrive: {
        name: 'Double-Shift Overdrive',
        short: 'DBL SHIFT',
        desc: 'For 45s, the foundry runs 20% faster and units move and fire 20% faster at a cost of 10% grid efficiency.',
      },
      silent_grid: {
        name: 'Blackout Shift',
        short: 'BLACKOUT',
        desc: 'Blackout Shift shrinks enemy detection radius by 40% and cuts the VTX cost of research by 25% for 45s.',
      },
      scorched_earth: {
        name: 'Meltdown Strike',
        short: 'MELTDOWN',
        desc: 'For 45s, your attacks deal 25% more damage to buildings and your wrecks explode.',
      },
    }),
    holoCues: Object.freeze({
      yard_under_attack: { title: 'FOUNDRY-YARD HIT', subtitle: 'Union command foundry under enemy fire!' },
      yard_critical: { title: 'FOUNDRY INTEGRITY CRITICAL', subtitle: 'SIGNAL DEGRADING // DEFEND THE YARD!' },
      yard_lost: { title: 'FOUNDRY UPLINK LOST', subtitle: 'Union Foundry-Yard destroyed.' },
      harvester_under_attack: { title: 'FURNACE HAULER UNDER FIRE', subtitle: 'Escort Vitrix haulers on the line.' },
      superweapon_ready: { title: 'SLAG-HAMMER READY', subtitle: 'Orbital Slag-Silo charged and locked.' },
      low_power: { title: 'LOW GRID POWER', subtitle: 'Construct additional Blast-Stack Turbines.' },
      silos_full: { title: 'VATS AT CAPACITY', subtitle: 'Build Pressurized Vat-Silos to store Vitrix.' },
    }),
  },

  glassbone: {
    id: 'glassbone',
    callsign: 'PRISM TACTICIAN',
    yardTiers: Object.freeze({
      1: 'Prism Outpost',
      2: 'Sector Arcology',
      3: 'Refraction Spire',
      4: 'Obsidian Monolith',
    }),
    veterancy: ['Calibrated', 'Vector', 'Apex-Prism'],
    uiTabs: Object.freeze({
      structures: 'GRID',
      droids: 'FRAMES',
      vehicles: 'HOVER',
      research: 'OPTICS',
    }),
    uiCategories: Object.freeze({
      structures: {
        economy: 'PHOTONIC GRID & VAULTS',
        production: 'PRISM PAVILIONS',
        fortifications: 'PRISM BARRIERS',
        defenses: 'REFRACTION TURRETS',
        tech: 'SYNTHESIS & ORBITAL',
      },
      droids: {
        combat: 'STEALTH FRAMES',
        specialist: 'OPTIC UTILITY',
      },
      vehicles: {
        economy: 'SIPHONS & CARRIERS',
        combat: 'VECTOR ARMOR & RAILS',
        drone_air: 'STEALTH AIR & SWARMS',
      },
      research: {
        economy: 'HARMONIC & SIPHON',
        combat: 'CERAMIC & PRISM LENS',
        fortifications: 'BARRIER MATRIX',
        tactical: 'OPTICS & VECTOR LOCK',
        edicts: 'GRID PROTOCOLS',
      },
    }),
    roleTags: Object.freeze({
      droid: 'Frame',
      vehicle: 'Hover',
      air: 'Wing',
      structure: 'Arcology',
      hero: 'Apex-Arc',
    }),
    buildings: Object.freeze({
      yard: {
        name: 'Stealth Arcology',
        short: 'ARCOLOGY',
        desc: 'The arcology supports construction within 22 tiles, supplies 40 Power and 0.5 Alloy/s, and stores 500 VTX and 600 Alloy. Upgrade it to an Obsidian Monolith or fold it into an Arcology Carrier [U].',
      },
      power: {
        name: 'Torus Prism-Cell',
        short: 'TORUS CELL',
        desc: 'Each cell supplies 100 Power to keep assembly lines and prism batteries running at full speed.',
      },
      refinery: {
        name: 'Prism Siphon-Terminal',
        short: 'TERMINAL',
        desc: 'The terminal comes with a free Prism Siphon-Barge and storage for 1500 VTX. It produces up to 20 Credits/s from raw Vitrix before upgrades through Tier 3.',
      },
      silo: {
        name: 'Faceted Prism-Vault',
        short: 'PRISM VLT',
        desc: 'The silo holds 5000 VTX, or 10000 at Tier 2. A breach releases the stored energy in a flash.',
      },
      extractor: {
        name: 'Molecular Reclaimer',
        short: 'RECLAIMER',
        desc: 'A free Lattice Reclaimer brings Scrap to the plant, which stores 300 Alloy and produces up to 5 Alloy/s before upgrades through Tier 3. Once VTX storage is 90% full, spare capacity turns 4 VTX into 1 Alloy at up to 1 Alloy/s.',
      },
      alloysilo: {
        name: 'Cryo-Alloy Pods',
        short: 'ALLOY PODS',
        desc: 'Chilled obsidian pods hold 5000 Alloy at first and 10000 at Tier 2.',
      },
      droidbay: {
        name: 'Delta-Frame Pavilion',
        short: 'PAVILION',
        desc: 'Assembles Shard Skimmers, Vector Tripods, Prism Gyro-Nodes, and Cauterizer Hexes.',
      },
      factory: {
        name: 'Gull-Wing Hangar',
        short: 'HANGAR',
        desc: 'Fabricates Prism Siphon-Barges, Lattice Reclaimers, Arcology Carriers, Refractor Delta-Bikes, Helio-Lance Strikers, Obsidian Wraiths, Parabola Rail-Arcs, Prism Flat-Decks, Halo Null-Stalkers, Spectre Rail-Prongs, Tractor Siphon-Rigs, Refraction Darts, Shardspines & Monolith Apex-Arcs.',
      },
      helipad: {
        name: 'Diamond Stealth-Pad',
        short: 'STEALTH PD',
        desc: 'The flight deck launches gunships, interceptors and troop dropships.',
      },
      wall: {
        name: 'Prism Barrier',
        short: 'PRISM WALL',
        desc: 'Linked obsidian pylons stop light fire. Strengthen the line with Tempered Prism Barriers and then Monolith Aegis-Barriers.',
      },
      wallgate: {
        name: 'Aegis Portal',
        short: 'AEGIS GATE',
        desc: 'Convert a Prism Barrier into a gate that drops its field for friendly traffic and keeps it up against enemies.',
      },
      wallturret: {
        name: 'Pulse Wall-Node',
        short: 'PULSE WALL',
        desc: 'Twin pulse lasers give a Prism Barrier long-range fire and improve with each barrier upgrade.',
      },
      turret: {
        name: 'Delta Rail-Sentry',
        short: 'RAIL SNTRY',
        desc: 'The sentry tracks targets on the ground and in the air with its railgun.',
      },
      sam: {
        name: 'Prism Vector-SAM',
        short: 'VECTOR SAM',
        desc: 'Optical sights guide this battery’s missiles onto aircraft only.',
      },
      hive: {
        name: 'VLS Honeycomb Deck',
        short: 'VLS DECK',
        desc: 'The honeycomb holds 80 micro-drones and launches them in waves to intercept attackers.',
      },
      emptower: {
        name: 'Obsidian Halo-Pylon',
        short: 'HALO PYLON',
        desc: 'Its microwave field burns out incoming swarms and missiles, stuns machines and unlocks Phase-Null Pulse [X].',
      },
      obelisk: {
        name: 'Split-Prism Spire',
        short: 'PRISM SPR',
        desc: 'The spire refracts each beam onto 2 more targets in clear sight of the first.',
      },
      artillery: {
        name: 'Refractor Mortar-Spire',
        short: 'MORTAR SPR',
        desc: 'The plasma mortar arcs shots over your front line to hit ground targets at 6.0 to 23.5 range, well beyond most returning fire.',
      },
      repairbay: {
        name: 'Magnetic Nano-Cradle',
        short: 'NANO CRDL',
        desc: 'Six nanite drones use Alloy to repair frames and barriers throughout your build area, each restoring 44 HP/s.',
      },
      radar: {
        name: 'Telemetry Needle-Spire',
        short: 'NEEDLE',
        desc: 'The orbital link unlocks Optical Refraction Scan [V], the Mass-Driver Launchpad, VLS Honeycomb Deck, Obsidian Halo-Pylon, Shardspines and Prism Gyro-Nodes.',
      },
      launchpad: {
        name: 'Mass-Driver Launchpad',
        short: 'MASS-DRV',
        desc: 'Launch 5 Starshield satellites for 2 reconnaissance passes through the Fog of War. Mechazilla catches both stages of the Starship stack for the next launch.',
      },
      tech: {
        name: 'Refraction Synthesis Lab',
        short: 'SYNTH LAB',
        desc: 'Tier 3 photonics unlocks Cauterizer Hexes, Parabola Rail-Arcs, Spectre Rail-Prongs, Monolith Apex-Arcs and Orbital Prism-Arrays.',
      },
      superweapon: {
        name: 'Orbital Prism-Array',
        short: 'PRISM ARY',
        desc: 'Space mirrors focus the Solar Refraction Beam [C] along a line of enemy targets.',
      },
      geotap: {
        name: 'Thermal Optic-Tap',
        short: 'OPTIC TAP',
        desc: 'The siphon draws 240 Power and steady revenue from a geothermal vent.',
      },
      sleeper: {
        name: 'Cloaked Shard-Cache',
        short: 'SHARD TRAP',
        desc: 'This concealed node releases hunter shards and a burst of static when enemies cross it.',
      },
      relay_pylon: {
        name: 'Refraction Relay-Node',
        short: 'RELAY NODE',
        desc: 'This relay lets you build within 16 tiles. Its optical field can cloak stationary Glassbone units within 10 tiles.',
      },
      aegis_dome: {
        name: 'Prism Lattice-Dome',
        short: 'LATTICE',
        desc: 'The dome protects a 7-tile radius with a 2600 HP barrier that recovers 36 HP/s between bombardments.',
      },
      wonder: {
        name: 'Refraction Obelisk',
        short: 'OBELISK',
        desc: 'This obsidian spire adds 1000 storage for both VTX and Alloy. Finish all 3 stages to start the Wonder victory countdown.',
      },
    }),
    units: Object.freeze({
      droid: {
        name: 'Shard Skimmer',
        short: 'SHARD',
        desc: 'A cloaked hover blade glides across water and acid channels to surprise light targets.',
      },
      rocket: {
        name: 'Vector Tripod',
        short: 'VECTOR POD',
        desc: 'Three articulated legs steady the launcher as it locks onto armor and aircraft.',
      },
      engineer: {
        name: 'Prism Gyro-Node',
        short: 'GYRO-NODE',
        desc: 'This gyroscopic drone uses Alloy to repair friendly structures and can hijack enemy facilities.',
      },
      purge: {
        name: 'Cauterizer Hex',
        short: 'CAUTERIZER',
        desc: 'Its sterile beam clears crystal growth while a sealed hull keeps the sweeper immune to Vitrix.',
      },
      harvester: {
        name: 'Prism Siphon-Barge',
        short: 'SIPHON',
        desc: 'The barge can siphon Vitrix without taking corrosion damage, but it explodes if destroyed with a full hold.',
      },
      salvager: {
        name: 'Lattice Reclaimer',
        short: 'RECLAIMER',
        desc: 'The magnetic collector pulls raw Scrap from wrecks and salvage yards, then delivers it to a Molecular Reclaimer.',
      },
      mcv: {
        name: 'Arcology Carrier',
        short: 'ARCOLOGY',
        desc: 'Deploy the carrier [U] on a clear 3×3 site to establish a Stealth Arcology.',
      },
      scout: {
        name: 'Refractor Delta-Bike',
        short: 'DELTA-BIKE',
        desc: 'The Delta-Bike races ahead to capture Salvage Relays or slip around a flank and raid a supply line.',
      },
      flamer: {
        name: 'Helio-Lance Striker',
        short: 'HELIO-LANC',
        desc: 'A concentrated jet of plasma cuts through infantry and burns out fortified bunkers.',
      },
      tank: {
        name: 'Obsidian Wraith',
        short: 'WRAITH',
        desc: 'This agile tank can fire into a formation and split the beam onto 2 nearby targets.',
      },
      siege: {
        name: 'Parabola Rail-Arc',
        short: 'PARABOLA',
        desc: 'Rail artillery can break a fortification from beyond the front line, but a flanking force can slip inside its minimum range.',
      },
      gunship: {
        name: 'Mirage Wing-VTOL',
        short: 'MIRAGE',
        desc: 'A razor-winged gunship can fly straight over cliffs and acid channels to reach enemy collectors.',
      },
      interceptor: {
        name: 'Shardwing Fighter',
        short: 'SHARDWING',
        desc: 'A long firing range lets this lightly armored fighter engage other aircraft from a safe distance. It can only fire at air targets.',
      },
      dropship: {
        name: 'Veil Manta',
        short: 'MANTA',
        desc: 'An unarmed dropship carries 4 infantry within a 48u radius and needs 25s to refuel after landing. If it goes down, everyone aboard dies.',
      },
      logistics: {
        name: 'Shardspine',
        short: 'SHARDSPINE',
        desc: 'An unarmed hover rig carries three armored Splinter drones that use Alloy and refracted light to repair friendly units and drones.',
      },
      swarmer: {
        name: 'Prism Flat-Deck',
        short: 'FLAT-DECK',
        desc: 'The flat deck conceals a reserve of 120 drones ready to launch in fast waves.',
      },
      empwalker: {
        name: 'Halo Null-Stalker',
        short: 'NULL-HALO',
        desc: 'The walker’s null field destroys incoming drones and scrambles enemy targeting optics.',
      },
      railgun: {
        name: 'Spectre Rail-Prong',
        short: 'SPECTRE',
        desc: 'A hypersonic rail bolt splits across a column of armor at long range, though it loses much of its punch against structures.',
      },
      towrig: {
        name: 'Tractor Siphon-Rig',
        short: 'TRACTOR',
        desc: 'The rig extracts Alloy from wrecks and sends nanites to repair friendly vehicles.',
      },
      skimmer: {
        name: 'Refraction Dart',
        short: 'REFRACT DT',
        desc: 'This fast hovercraft crosses acid channels and splits its beam across targets on the far bank.',
      },
      leviathan: {
        name: 'Monolith Apex-Arc',
        short: 'APEX-ARC',
        desc: 'The obsidian vessel carries no guns of its own, but allies within 15 tiles deal 30% more damage and take 25% less. Heavy repair drones fly 20% faster.',
      },
    }),
    powers: Object.freeze({
      recon_sweep: {
        name: 'Optical Refraction Scan',
        short: 'OPTIC SCAN',
        desc: 'A thermal and radar sweep reveals an 18-tile radius through the Fog of War for 15s.',
      },
      emp_shockwave: {
        name: 'Phase-Null Pulse',
        short: 'PHASE NULL',
        desc: 'The Obsidian Halo-Pylon destroys incoming swarms and missiles in a pulse that stuns machines for 5s.',
      },
      catalyst_strike: {
        name: 'Solar Refraction Beam',
        short: 'REFRACT BM',
        desc: 'Orbital mirrors sweep an 11-tile line with an 800-damage beam, making a column of vehicles an ideal target.',
      },
    }),
    research: Object.freeze({
      upg_rad_shield: {
        name: 'Obsidian Dielectric Coat',
        short: 'DIELECTRIC',
        desc: 'Shard Skimmers and Vector Tripods gain 75% more resistance to Vitrix corrosion.',
      },
      upg_harv_boost: {
        name: 'High-Flux Siphon Coils',
        short: 'FLUX COILS',
        desc: 'Prism Siphon-Barges and Lattice Reclaimers gather 35% faster and carry 15 more per load.',
      },
      upg_crystal_cracking: {
        name: 'Harmonic Crystal Cleaving',
        short: 'CLEAVING',
        desc: 'Prism Siphon-Terminals process 25% more VTX per second and extract 15% more Credits from each load of raw Vitrix.',
      },
      upg_scrap_smelting: {
        name: 'Phase-Arc Reclamation',
        short: 'PHASE ARC',
        desc: 'Molecular Reclaimers can produce 25% more Alloy per second and recover 15% more from each load of Scrap.',
      },
      upg_logistics_net: {
        name: 'Photonic Transit Lattice',
        short: 'TRANSIT NT',
        desc: 'Prism Siphon-Barges and Lattice Reclaimers spend 35% less time unloading. Hoppers hold 50% more raw material, and the second through fourth facilities run 10% more efficiently.',
      },
      upg_armor_hp: {
        name: 'Carbon-Ceramic Weave',
        short: 'CERAMIC',
        desc: 'Reinforces all friendly combat units with +20% maximum HP.',
      },
      upg_voltaic_ammo: {
        name: 'Voltaic Prism-Lenses',
        short: 'PRISM LENS',
        desc: 'Vitrix resonance increases the damage of beams and rail bolts by 25%.',
      },
      upg_sensors: {
        name: 'Deep-Refraction Optics',
        short: 'DEEP OPTIC',
        desc: 'Units and buildings gain 3 sight range, and Optical Refraction Scan recharges in 22s instead of 35s.',
      },
      upg_power_grid: {
        name: 'Harmonic Capacitor Mesh',
        short: 'HARMONIC',
        desc: 'Stealth Arcologies and Torus Prism-Cells produce 30% more Power, while Split-Prism Spires fire 20% faster.',
      },
      upg_sat_optics: {
        name: 'Starshield Prism-HUD',
        short: 'STARSHIELD HD',
        desc: 'A faster Starshield orbit improves targeting, increasing weapon range by 20% and sight by 4.',
      },
      upg_ai_telemetry: {
        name: 'Vector-Lock Telemetry',
        short: 'VECTOR-LCK',
        desc: 'Predictive optics mark hostile targets with brackets and raise the rate of fire by 20%.',
      },
      upg_swarm_ai: {
        name: 'Swarm Refraction-Net',
        short: 'SWARM NET',
        desc: 'VLS Honeycomb Decks and Prism Flat-Decks send 6 more drones per salvo, with 30% more speed and a 30% wider blast radius. Phase-Null Pulse recharges in 34s instead of 45s.',
      },
      upg_wall_t2: {
        name: 'Tempered Prism Barriers',
        short: 'PRISM T2',
        desc: 'Tier 2 Prism Barriers and Pulse Wall-Nodes gain 75% more HP and take 20% less damage. Their guns gain 15% more damage and 1.5 range.',
      },
      upg_wall_t3: {
        name: 'Monolith Aegis-Barriers',
        short: 'MONOLITH 3',
        desc: 'Tier 3 Monolith armor gives Prism Barriers and Pulse Wall-Nodes 160% more HP, 32% less incoming damage and 14 HP/s self-repair. Their guns gain 25% more damage and 3.0 range.',
      },
      upg_edict_overdrive: {
        name: 'Velocity Protocol',
        short: 'VELOCITY',
        desc: 'Unlock Velocity Protocol to speed movement, fire and assembly by 20% for 45s. The grid loses 10% efficiency while active, and the protocol has a 90s cooldown.',
      },
      upg_edict_silent_grid: {
        name: 'Refractive Cloak',
        short: 'CLOAK GRID',
        desc: 'Unlock Refractive Cloak to shrink enemy detection radius by 40% and cut VTX research costs at the Refraction Synthesis Lab by 25% for 45s. The cloak has a 90s cooldown.',
      },
      upg_edict_scorched: {
        name: 'Thermal Shatter',
        short: 'SHATTER',
        desc: 'Unlock Thermal Shatter to make your wrecks explode and increase damage to buildings by 25% for 45s. The edict takes 90s to recharge.',
      },
    }),
    directives: Object.freeze({
      martial_overdrive: {
        name: 'Velocity Protocol',
        short: 'VELOCITY',
        desc: 'For 45s, units move and fire 20% faster and assembly speeds up by 20% at a cost of 10% power efficiency.',
      },
      silent_grid: {
        name: 'Refractive Cloak',
        short: 'CLOAK GRID',
        desc: 'Refractive Cloak shrinks enemy detection radius by 40% and cuts the VTX cost of research by 25% for 45s.',
      },
      scorched_earth: {
        name: 'Thermal Shatter',
        short: 'SHATTER',
        desc: 'For 45s, your attacks deal 25% more damage to buildings and your wrecks explode.',
      },
    }),
    holoCues: Object.freeze({
      yard_under_attack: { title: 'ARCOLOGY ENVELOPE HIT', subtitle: 'Stealth Arcology under hostile fire!' },
      yard_critical: { title: 'ARCOLOGY HULL FRACTURING', subtitle: 'REFRACTION FAILING // DEFEND ARCOLOGY!' },
      yard_lost: { title: 'ARCOLOGY UPLINK SEVERED', subtitle: 'Stealth Arcology lost.' },
      harvester_under_attack: { title: 'SIPHON-BARGE UNDER FIRE', subtitle: 'Reroute escorts to Vitrix siphons.' },
      superweapon_ready: { title: 'REFRACTION BEAM READY', subtitle: 'Orbital Prism-Array aligned on target.' },
      low_power: { title: 'CAPACITOR DEFICIT', subtitle: 'Deploy additional Torus Prism-Cells.' },
      silos_full: { title: 'PRISM-VAULTS FULL', subtitle: 'Construct Faceted Prism-Vaults for Vitrix.' },
    }),
  },

  chitin: {
    id: 'chitin',
    callsign: 'SWARM ORACLE',
    yardTiers: Object.freeze({
      1: 'Spore Pod',
      2: 'Brood Warren',
      3: 'Hive Heart',
      4: 'Apex Over-Hive',
    }),
    veterancy: ['Spawn', 'Molted', 'Alpha-Brood'],
    uiTabs: Object.freeze({
      structures: 'HIVE',
      droids: 'BROOD',
      vehicles: 'BEASTS',
      research: 'EVOLVE',
    }),
    uiCategories: Object.freeze({
      structures: {
        economy: 'METABOLIC & CYSTS',
        production: 'SPAWN CHAMBERS',
        fortifications: 'CARAPACE RAMPARTS',
        defenses: 'SPIRE & BIO-NESTS',
        tech: 'SYNAPSE & CATACLYSM',
      },
      droids: {
        combat: 'BROOD STALKERS',
        specialist: 'SYMBIONT STRAINS',
      },
      vehicles: {
        economy: 'GRAZERS & MATRIARCHS',
        combat: 'CRUSHERS & TITANS',
        drone_air: 'BROOD CARRIERS & FLYERS',
      },
      research: {
        economy: 'METABOLISM & HARVEST',
        combat: 'CARAPACE & VENOM',
        fortifications: 'RAMPART EVOLUTION',
        tactical: 'SYNAPSE & SWARM',
        edicts: 'HIVE INSTINCTS',
      },
    }),
    roleTags: Object.freeze({
      droid: 'Brood',
      vehicle: 'Beast',
      air: 'Flier',
      structure: 'Organism',
      hero: 'Hive-Titan',
    }),
    buildings: Object.freeze({
      yard: {
        name: 'Brood Nexus',
        short: 'BROOD HUB',
        desc: 'The hive spreads its roots over 22 tiles, supplies 40 Power and 0.5 Alloy/s, and stores 500 VTX and 600 Alloy. Grow it into an Apex Over-Hive or uproot it as a Brood Matriarch [U].',
      },
      power: {
        name: 'Vitrix Bio-Sac',
        short: 'BIO-SAC',
        desc: 'Each sac feeds 100 Power into the hive, keeping the brood growing and the spires firing.',
      },
      refinery: {
        name: 'Vitrix Assimilator',
        short: 'ASSIMILATR',
        desc: 'The hive sends a free Myriapod Grazer to feed the Assimilator, which stores 1500 VTX and digests raw Vitrix for up to 20 Credits/s before upgrades through Tier 3.',
      },
      silo: {
        name: 'Nutrient Cyst-Cluster',
        short: 'CYST POD',
        desc: 'The sac holds 5000 VTX, or 10000 at Tier 2, and bursts in a toxic spray when it dies.',
      },
      extractor: {
        name: 'Slag-Siphon Maw',
        short: 'SIPHON MAW',
        desc: 'A free Carrion Scarab brings Scrap to the Maw, which stores 300 Alloy and digests up to 5 Alloy/s before upgrades through Tier 3. At 90% VTX storage or higher, it can also turn 4 VTX into 1 Alloy at up to 1 Alloy/s.',
      },
      alloysilo: {
        name: 'Calcification Cistern',
        short: 'CISTERN',
        desc: 'The vat grows a second chamber at Tier 2, doubling its Alloy capacity from 5000 to 10000.',
      },
      droidbay: {
        name: 'Larval Incubator',
        short: 'INCUBATOR',
        desc: 'Gestates Mantis Stalkers, Stinger Scorpids, Weaver Mites, and Bile Ravagers.',
      },
      factory: {
        name: 'Ribcage Bio-Forge',
        short: 'BIO-FORGE',
        desc: 'Spawns Myriapod Grazers, Carrion Scarabs, Brood Matriarchs, Locust Skimmers, Acid-Belchers, Karkinos Crushers, Spore-Mortar Arachnids, Brood-Mother Carriers, Synapse Arc-Striders, Maw-Titans, Graft-Beetles, Acid-Striders, Goreweavers & Sovereign Hive-Titans.',
      },
      helipad: {
        name: 'Chitin Perch-Roost',
        short: 'ROOST',
        desc: 'The brood launches gunships, interceptors and troop dropships from this roost.',
      },
      wall: {
        name: 'Carapace Rampart',
        short: 'RAMPART',
        desc: 'Joined ramparts mend their own shells at 6 HP/s and evolve into Spined Carapace Ramparts, then Living Titan-Ramparts.',
      },
      wallgate: {
        name: 'Carapace Maw-Gate',
        short: 'MAW GATE',
        desc: 'A Carapace Rampart can grow a gate that parts for the brood and seals itself against enemies. The gate heals 6 HP/s.',
      },
      wallturret: {
        name: 'Spine Wall-Nest',
        short: 'SPINE WALL',
        desc: 'A nest growing on a Carapace Rampart fires plasma darts at distant targets and heals between attacks.',
      },
      turret: {
        name: 'Beetle Plasma-Nest',
        short: 'PLASMA NST',
        desc: 'The node spits plasma barbs at ground troops and aircraft.',
      },
      sam: {
        name: 'Spore-Flak Nest',
        short: 'SPORE NEST',
        desc: 'Seeker spores hunt aircraft only.',
      },
      hive: {
        name: 'Brood-Mound Hive',
        short: 'BROOD MND',
        desc: 'The spire shelters 110 locusts and quickly breeds replacements for any lost on a sortie.',
      },
      emptower: {
        name: 'Bio-Conduit Spire',
        short: 'CONDUIT',
        desc: 'The spire unleashes a burst of static that destroys drone swarms and stuns machines. It also unlocks Bio-Static Shockwave [X].',
      },
      obelisk: {
        name: 'Four-Fang Crystal Spire',
        short: 'FANG SPIRE',
        desc: 'The spire channels Vitrix into a corrosive lance that strips armor from its target.',
      },
      artillery: {
        name: 'Bile-Lobber Cyst',
        short: 'BILE CYST',
        desc: 'This mortar hurls bile at ground targets from 6.0 to 23.5 range. A screen of hunters can stop anything that slips inside its reach.',
      },
      repairbay: {
        name: 'Symbiont Mend-Cradle',
        short: 'MEND CRDL',
        desc: 'Six symbionts use Alloy to mend wounded beasts, ramparts and hive structures at 44 HP/s each.',
      },
      radar: {
        name: 'Neural Cortex-Spire',
        short: 'CORTEX',
        desc: 'The sensory spire unlocks Pheromone Echolocation [V], the Spore-Thruster Cradle, Brood-Mound Hive, Bio-Conduit Spire, Goreweavers and Weaver Mites.',
      },
      launchpad: {
        name: 'Spore-Thruster Cradle',
        short: 'ORBIT CRDL',
        desc: 'Each Starship launch carries 5 Starshield satellites that scout through the Fog of War over 2 passes. The spire catches both stages in its pincers for reuse.',
      },
      tech: {
        name: 'Synapse Cathedral',
        short: 'SYNAPSE',
        desc: 'Tier 3 evolution unlocks Bile Ravagers, Spore-Mortar Arachnids, Maw-Titans, Sovereign Hive-Titans and the Catalyst Hive-Cathedral.',
      },
      superweapon: {
        name: 'Catalyst Hive-Cathedral',
        short: 'CATALYST',
        desc: 'The spire calls down a Vitrix Spore-Cataclysm [C] to spread the brood’s roots behind enemy lines.',
      },
      geotap: {
        name: 'Geothermal Root-Tap',
        short: 'ROOT-TAP',
        desc: 'The taproot feeds on heat from a deep vent to provide 240 Power and a steady trickle of VTX.',
      },
      sleeper: {
        name: 'Burrowed Ambush-Cyst',
        short: 'AMBUSH CST',
        desc: 'A hidden cyst erupts in acid spores when enemies come within 10.5 tiles.',
      },
      relay_pylon: {
        name: 'Mycelial Node-Spire',
        short: 'NODE-SPIRE',
        desc: 'The spire grows Viridian Vitrix within 9 tiles to feed the brood and lets the hive build within 16 tiles.',
      },
      aegis_dome: {
        name: 'Spore-Canopy Membrane',
        short: 'CANOPY',
        desc: 'The membrane absorbs incoming fire to protect the brood within a 7-tile radius.',
      },
      wonder: {
        name: 'Apex Brood-Spire',
        short: 'APEX SPIRE',
        desc: 'The Hive-Spire holds an extra 1000 VTX and 1000 Alloy. Grow it through all 3 stages to begin the countdown to Covenant Ascendance.',
      },
    }),
    units: Object.freeze({
      droid: {
        name: 'Mantis Stalker',
        short: 'MANTIS',
        desc: 'The six-legged hunter leaps across crystal fields to bring its rapid-fire carbine within striking distance.',
      },
      rocket: {
        name: 'Stinger Scorpid',
        short: 'SCORPID',
        desc: 'The Scorpid fires piercing darts at armored targets and aircraft.',
      },
      engineer: {
        name: 'Weaver Mite',
        short: 'WEAVER',
        desc: 'The mite uses Alloy to heal friendly structures and can infest enemy facilities.',
      },
      purge: {
        name: 'Bile Ravager',
        short: 'RAVAGER',
        desc: 'Immune to Vitrix, the Ravager can hunt in crystal fields and spray enemies with acid that eats through armor.',
      },
      harvester: {
        name: 'Myriapod Grazer',
        short: 'GRAZER',
        desc: 'The Grazer feeds on Vitrix without taking radiation damage, but killing one with a full belly sets off a violent blast.',
      },
      salvager: {
        name: 'Carrion Scarab',
        short: 'SCARAB',
        desc: 'The Scarab picks Scrap from salvage yards and wrecks to feed the Slag-Siphon Maws.',
      },
      mcv: {
        name: 'Brood Matriarch',
        short: 'MATRIARCH',
        desc: 'Root the Matriarch [U] on a clear 3×3 patch of ground to grow a Brood Nexus.',
      },
      scout: {
        name: 'Locust Skimmer',
        short: 'LOCUST',
        desc: 'This winged scout darts ahead of the swarm to seize Salvage Relays and harass workers.',
      },
      flamer: {
        name: 'Acid-Belcher',
        short: 'BELCHER',
        desc: 'The beetle spits bile over long distances, coating squads and fortifications in 3 stacks of corrosion.',
      },
      tank: {
        name: 'Karkinos Crusher',
        short: 'KARKINOS',
        desc: 'This armored crab fires plasma bolts that can ignite a Voltaic vein beneath an enemy column.',
      },
      siege: {
        name: 'Spore-Mortar Arachnid',
        short: 'ARACHNID',
        desc: 'The arachnid lobs corrosive spores into fortifications from behind the brood. Its thin shell and short-range blind spot leave it vulnerable if its escorts fall.',
      },
      gunship: {
        name: 'Venom-Wasp',
        short: 'VENOM-WASP',
        desc: 'The flyer clears cliffs and acid channels to rain venom barbs on exposed targets.',
      },
      interceptor: {
        name: 'Needlewing Hunter',
        short: 'NEEDLEWING',
        desc: 'This swift hunter reserves its corrosive barbs for enemy aircraft.',
      },
      dropship: {
        name: 'Brood Beetle',
        short: 'BEETLE',
        desc: 'An unarmed dropship carries 4 infantry within a 48u radius and needs 25s to refuel after landing. If it goes down, everyone aboard dies.',
      },
      logistics: {
        name: 'Goreweaver',
        short: 'GOREWEAVER',
        desc: 'Three armored Marrow Tick drones live on this unarmed six-legged host. They use Alloy and resin to mend friendly units and drones.',
      },
      swarmer: {
        name: 'Brood-Mother Carrier',
        short: 'BROOD-MTHR',
        desc: 'The carrier launches corrosive attacks from a brood of 160 locusts and rapidly replaces losses as survivors return.',
      },
      empwalker: {
        name: 'Synapse Arc-Strider',
        short: 'SYNAPSE',
        desc: 'A burst of static fries incoming drones and paralyzes mechanical targets.',
      },
      railgun: {
        name: 'Maw-Titan',
        short: 'MAW-TITAN',
        desc: 'A single Vitrix spike can pierce heavy tank armor at long range, though it does little against a fortified base.',
      },
      towrig: {
        name: 'Graft-Beetle',
        short: 'GRAFT-BTL',
        desc: 'The beetle drags wrecks away to recover Alloy and knits damaged shells back together.',
      },
      skimmer: {
        name: 'Acid-Strider',
        short: 'STRIDER',
        desc: 'Twin barbs let this fast strider attack from the surface of an acid basin.',
      },
      leviathan: {
        name: 'Sovereign Hive-Titan',
        short: 'HIVE-TITAN',
        desc: 'The command organism has no weapons of its own, but allies within 15 tiles deal 30% more damage and take 25% less. Heavy repair drones fly 20% faster.',
      },
    }),
    powers: Object.freeze({
      recon_sweep: {
        name: 'Pheromone Echolocation',
        short: 'BROOD PING',
        desc: 'Echolocation reveals an 18-tile radius through the Fog of War for 15s.',
      },
      emp_shockwave: {
        name: 'Bio-Static Shockwave',
        short: 'BIO-STATIC',
        desc: 'The Bio-Conduit Spire releases a pulse that destroys incoming swarms and missiles and paralyzes machines for 5s.',
      },
      catalyst_strike: {
        name: 'Vitrix Spore-Cataclysm',
        short: 'CATACLYSM',
        desc: 'Six sporeling bursts strike around the target as Viridian Vitrix takes root in a 4-tile radius.',
      },
    }),
    research: Object.freeze({
      upg_rad_shield: {
        name: 'Hardened Cuticle',
        short: 'CUTICLE',
        desc: 'On Vitrix roots or crystal fields, a hardened shell lets the brood resist 15% more damage.',
      },
      upg_harv_boost: {
        name: 'Ravenous Mandibles',
        short: 'MANDIBLES',
        desc: 'Myriapod Grazers and Carrion Scarabs gather 35% faster and carry 15 more per load.',
      },
      upg_crystal_cracking: {
        name: 'Enzymatic Crystal Lysing',
        short: 'BIO-LYSING',
        desc: 'Vitrix Assimilators process 25% more VTX per second and extract 15% more Credits from each load of raw Vitrix.',
      },
      upg_scrap_smelting: {
        name: 'Acidic Slag Digestion',
        short: 'SLAG ACID',
        desc: 'Slag-Siphon Maws can digest 25% more Alloy per second and recover 15% more from each load of Scrap.',
      },
      upg_logistics_net: {
        name: 'Mycelial Vascular Web',
        short: 'VASCULAR',
        desc: 'Myriapod Grazers and Carrion Scarabs spend 35% less time unloading. Hoppers hold 50% more raw material, and the second through fourth facilities run 10% more efficiently.',
      },
      upg_armor_hp: {
        name: 'Calcified Chitin-Weave',
        short: 'CALCIFIED',
        desc: 'Hardens all brood forms with +20% maximum HP.',
      },
      upg_voltaic_ammo: {
        name: 'Venom-Charged Barbs',
        short: 'VENOM BARB',
        desc: 'Voltaic venom increases the damage of barbs and lances by 25%.',
      },
      upg_sensors: {
        name: 'Compound-Eye Synapses',
        short: 'CMPND EYE',
        desc: 'Organisms and hives gain 3 sight range, and Pheromone Echolocation recharges in 22s instead of 35s.',
      },
      upg_power_grid: {
        name: 'Pulsing Bio-Capacitors',
        short: 'BIO-CAP',
        desc: 'Brood Nexuses and Vitrix Bio-Sacs generate 30% more Power, while Four-Fang Crystal Spires fire 20% faster.',
      },
      upg_sat_optics: {
        name: 'Starshield Hive-Sight',
        short: 'STARSHIELD HS',
        desc: 'Faster Starshield passes extend the brood’s attack range by 20% and sight by 4.',
      },
      upg_ai_telemetry: {
        name: 'Hive-Mind Predation',
        short: 'PREDATION',
        desc: 'The pack marks prey with targeting brackets and attacks 20% faster.',
      },
      upg_swarm_ai: {
        name: 'Frenzied Brood-Instinct',
        short: 'FRENZY',
        desc: 'Brood-Mound Hives and Brood-Mother Carriers release 6 more locusts per salvo, with 30% more speed and a 30% wider blast radius. Bio-Static Shockwave recharges in 34s instead of 45s.',
      },
      upg_wall_t2: {
        name: 'Spined Carapace Ramparts',
        short: 'CARAPACE 2',
        desc: 'Tier 2 Carapace Ramparts and Spine Wall-Nests gain 75% more HP and take 20% less damage. The nests gain 15% more damage and 1.5 range.',
      },
      upg_wall_t3: {
        name: 'Living Titan-Ramparts',
        short: 'TITAN T3',
        desc: 'Tier 3 Titan carapace gives Carapace Ramparts and Spine Wall-Nests 160% more HP, 32% less incoming damage and an extra 14 HP/s of healing. The nests gain 25% more damage and 3.0 range.',
      },
      upg_edict_overdrive: {
        name: 'Swarm Frenzy',
        short: 'FRENZY',
        desc: 'Unlock Swarm Frenzy to speed movement, attacks and gestation by 20% for 45s. The hive loses 10% power efficiency while active, and the instinct has a 90s cooldown.',
      },
      upg_edict_silent_grid: {
        name: 'Spore-Mist Veil',
        short: 'SPORE VEIL',
        desc: 'Unlock Spore-Mist Veil to shrink enemy detection radius by 40% and cut VTX evolution costs at the Synapse Cathedral by 25% for 45s. The veil has a 90s cooldown.',
      },
      upg_edict_scorched: {
        name: 'Volatile Spore-Burst',
        short: 'SPORE BRST',
        desc: 'Unlock Volatile Spore-Burst to make your wrecks explode and increase damage to buildings by 25% for 45s. The edict takes 90s to recharge.',
      },
    }),
    directives: Object.freeze({
      martial_overdrive: {
        name: 'Swarm Frenzy',
        short: 'FRENZY',
        desc: 'For 45s, the brood moves, attacks and grows 20% faster while the hive loses 10% power efficiency.',
      },
      silent_grid: {
        name: 'Spore-Mist Veil',
        short: 'SPORE VEIL',
        desc: 'Spore-Mist Veil shrinks enemy detection radius by 40% and cuts the VTX cost of evolution by 25% for 45s.',
      },
      scorched_earth: {
        name: 'Volatile Spore-Burst',
        short: 'SPORE BRST',
        desc: 'For 45s, your attacks deal 25% more damage to buildings and your wrecks explode.',
      },
    }),
    holoCues: Object.freeze({
      yard_under_attack: { title: 'BROOD NEXUS WOUNDED', subtitle: 'The central Hive Nexus is under attack!' },
      yard_critical: { title: 'NEXUS CARAPACE BREACHED', subtitle: 'SWARM LINK FAILING // DEFEND THE NEXUS!' },
      yard_lost: { title: 'HIVE SYNAPSE SEVERED', subtitle: 'Brood Nexus destroyed.' },
      harvester_under_attack: { title: 'GRAZER UNDER ATTACK', subtitle: 'Protect feeding Myriapod Grazers.' },
      superweapon_ready: { title: 'CATACLYSM BLOOM READY', subtitle: 'Catalyst Hive-Cathedral fully charged.' },
      low_power: { title: 'METABOLIC DEFICIT', subtitle: 'Grow additional Vitrix Bio-Sacs.' },
      silos_full: { title: 'CYSTS AT CAPACITY', subtitle: 'Grow Nutrient Cyst-Clusters for Vitrix.' },
    }),
  },

  aurelia: {
    id: 'aurelia',
    callsign: 'ORBITAL DIRECTOR',
    yardTiers: Object.freeze({
      1: 'Branch Office',
      2: 'Regional HQ',
      3: 'Corporate Tower',
      4: 'Sovereign Monolith',
    }),
    veterancy: ['Associate', 'Senior', 'Executive'],
    uiTabs: Object.freeze({
      structures: 'ASSETS',
      droids: 'SECURITY',
      vehicles: 'FLEET',
      research: 'R&D',
    }),
    uiCategories: Object.freeze({
      structures: {
        economy: 'CORPORATE ASSETS',
        production: 'ASSEMBLY DIVISIONS',
        fortifications: 'AEGIS PERIMETER',
        defenses: 'SENTRY & ORBITAL GRID',
        tech: 'EXECUTIVE R&D & LANCE',
      },
      droids: {
        combat: 'SECURITY PERSONNEL',
        specialist: 'AUDIT & STERILIZE',
      },
      vehicles: {
        economy: 'ASSAY & CHARTER',
        combat: 'HOVER FLEET & RAILS',
        drone_air: 'ESCORT & STRATODECK',
      },
      research: {
        economy: 'ASSAY & HELIOS GRID',
        combat: 'COMPOSITE & VTX ROUNDS',
        fortifications: 'AEGIS BARRIER TIERS',
        tactical: 'TELEMETRY & FLEET AI',
        edicts: 'BOARD MANDATES',
      },
    }),
    roleTags: Object.freeze({
      droid: 'Security',
      vehicle: 'Fleet',
      air: 'Air-Wing',
      structure: 'Facility',
      hero: 'Dreadnought',
    }),
    buildings: Object.freeze({
      yard: {
        name: 'Directorate Citadel',
        short: 'CITADEL',
        desc: 'The Citadel supplies 40 base Power and 0.5 Alloy/s, with storage for 500 VTX and 600 Alloy. Aurelia boosts grid output and shields by 15%. To move your 22-tile building radius, pack the Citadel into an Executive Charter-Rig [U].',
      },
      power: {
        name: 'Helios Micro-Reactor',
        short: 'REACTOR',
        desc: 'A compact fusion reactor generates 100 Power before Aurelia’s 15% bonus.',
      },
      refinery: {
        name: 'Orbital Assay Refinery',
        short: 'ASSAY',
        desc: 'A free Auric Assay-Rig brings raw Vitrix to the refinery, which stores 1500 VTX and produces up to 20 Credits/s before upgrades through Tier 3.',
      },
      silo: {
        name: 'Cryo-Crystal Vault',
        short: 'CRYO VAULT',
        desc: 'The cylinder holds 5000 VTX, or 10000 at Tier 2. Keep it clear of the reactor in case it explodes.',
      },
      extractor: {
        name: 'Matter Reclaimer',
        short: 'M-RECLAIM',
        desc: 'A free Asset Liquidator brings Scrap to the plant, which stores 300 Alloy and produces up to 5 Alloy/s before upgrades through Tier 3. Once VTX storage is 90% full, spare capacity turns 4 VTX into 1 Alloy at up to 1 Alloy/s.',
      },
      alloysilo: {
        name: 'Bullion Depository',
        short: 'BULLION',
        desc: 'The gold vault holds 5000 Alloy and doubles its capacity to 10000 at Tier 2.',
      },
      droidbay: {
        name: 'Security Chassis Bay',
        short: 'SEC BAY',
        desc: 'This automated line builds Vanguard Enforcers, Lance Fusiliers, Hostile Auditors and Compliance Sterilizers.',
      },
      factory: {
        name: 'Hovercraft Works',
        short: 'HOVERWKS',
        desc: 'The works build Auric Assay-Rigs, Asset Liquidators, Executive Charter-Rigs, Outrider Coupes, Solaris Sweepers, Centurion Hover-Tanks, Archon Siege-Walkers, Regent Drone-Barges, Nullifier Arbitrators, Hyperion Mag-Rails, Claims Recovery-Rigs, Valkyrie Skimmers, Praetors and Sovereign Dreadnoughts.',
      },
      helipad: {
        name: 'Stratolifter Deck',
        short: 'STRATODECK',
        desc: 'The flight deck launches gunships, interceptors and troop dropships.',
      },
      wall: {
        name: 'Aegis Perimeter Barrier',
        short: 'BARRIER',
        desc: 'Interlocking ceramic plates form a continuous barrier. Upgrade the line to Aegis Alloy Barriers and then Sovereign Aegis-Walls.',
      },
      wallgate: {
        name: 'Vector Gatehouse',
        short: 'V-GATE',
        desc: 'Fit an Aegis Perimeter Barrier with a gate to let friendly convoys through while holding the line against enemy troops.',
      },
      wallturret: {
        name: 'Rail-Bastion Node',
        short: 'R-NODE',
        desc: 'A rail repeater mounted on an Aegis Perimeter Barrier can cover an approach from long range.',
      },
      turret: {
        name: 'Sentry Rail-Pod',
        short: 'SENTRY',
        desc: 'Twin railguns track raiders on the ground and in the air.',
      },
      sam: {
        name: 'Skyguard Lance Battery',
        short: 'SKYGUARD',
        desc: 'Long-range lances target aircraft only.',
      },
      hive: {
        name: 'Swarm Intercept Nest',
        short: 'INTERCEPT',
        desc: 'The silo dispatches interceptors in waves from a reserve of 80 micro-drones.',
      },
      emptower: {
        name: 'Ion Suppression Obelisk',
        short: 'ION SPIRE',
        desc: 'The ion field destroys incoming swarms and missiles, stuns enemy machines and unlocks Executive Ion Lockout [X].',
      },
      obelisk: {
        name: 'Solaris Beam Tower',
        short: 'SOLARIS',
        desc: 'The tower focuses a beam on advancing armor at up to 14.5 range.',
      },
      artillery: {
        name: 'Mass-Driver Bastion',
        short: 'MASS-DRVR',
        desc: 'The cannon can pick off siege walkers and tanks from 6.0 to 23.5 range. It needs cover against aircraft and anything that closes inside its firing arc.',
      },
      repairbay: {
        name: 'Nanite Dockyard',
        short: 'NANODOCK',
        desc: 'Six nanite drones use Alloy to repair damage throughout your base, each restoring 44 HP/s.',
      },
      radar: {
        name: 'Orbital Telemetry Spire',
        short: 'TELEMETRY',
        desc: 'The orbital link unlocks LEO Compliance Sweep [V], the Orbital Starshield Port, Swarm Intercept Nest, Ion Suppression Obelisk, Praetors and Hostile Auditors.',
      },
      launchpad: {
        name: 'Orbital Starshield Port',
        short: 'STAR PORT',
        desc: 'A Starship stack puts 5 Starshield satellites into orbit to scout through the Fog of War over 2 passes. Mechazilla catches both stages for the next launch.',
      },
      tech: {
        name: 'Executive R&D Nexus',
        short: 'R&D NEXUS',
        desc: 'Tier 3 research unlocks Compliance Sterilizers, Hyperion Mag-Rails, Sovereign Dreadnoughts, Celestial Aegis Projectors and Sovereign Spires.',
      },
      superweapon: {
        name: 'Orbital Lance Uplink',
        short: 'ORBITAL',
        desc: 'The uplink guides the kinetic lances of Orbital Lance Liquidation [C] onto enemy targets.',
      },
      geotap: {
        name: 'Thermal Siphon Rig',
        short: 'SIPHON',
        desc: 'The siphon draws 240 Power and a steady flow of VTX from a geothermal vent.',
      },
      sleeper: {
        name: 'Sub-Floor Rail Ambush',
        short: 'AMBUSH',
        desc: 'The pod stays hidden underground until enemy troops come within range of its railgun.',
      },
      relay_pylon: {
        name: 'Luminal Grid Beacon',
        short: 'BEACON',
        desc: 'With radar online you can drop a beacon on visible ground, then build within 16 tiles of it.',
      },
      aegis_dome: {
        name: 'Celestial Aegis Projector',
        short: 'AEGIS',
        desc: 'The dome covers a 7-tile radius and restores 12 HP/s to allied shields. Aurelia adds 15% to its 3200 base HP and 48 HP/s recharge rate.',
      },
      wonder: {
        name: 'Sovereign Spire',
        short: 'SPIRE',
        desc: 'The spire holds an extra 1000 VTX and 1000 Alloy. Finish all 3 stages to start the Wonder victory countdown.',
      },
    }),
    units: Object.freeze({
      droid: {
        name: 'Vanguard Enforcer',
        short: 'VANGUARD',
        desc: 'A lightweight pulse carbine lets this fast security trooper keep up with a raid.',
      },
      rocket: {
        name: 'Lance Fusilier',
        short: 'LANCE',
        desc: 'Guided micro-lances let one specialist cover the line against heavy armor and aircraft.',
      },
      engineer: {
        name: 'Hostile Auditor',
        short: 'AUDITOR',
        desc: 'The Auditor uses Alloy to repair friendly buildings and can seize enemy facilities.',
      },
      purge: {
        name: 'Compliance Sterilizer',
        short: 'STERILIZER',
        desc: 'A sealed suit gives this plasma specialist full protection from corrosion in Vitrix fields.',
      },
      harvester: {
        name: 'Auric Assay-Rig',
        short: 'AURIC RIG',
        desc: 'The rig can cross open water and acid channels to harvest Vitrix. Destroying a loaded rig sets off an explosion.',
      },
      salvager: {
        name: 'Asset Liquidator',
        short: 'LIQUIDATOR',
        desc: 'The collector strips Scrap from wrecks and salvage yards and delivers it to a Matter Reclaimer.',
      },
      mcv: {
        name: 'Executive Charter-Rig',
        short: 'CHARTER',
        desc: 'Deploy the rig [U] on a clear 3×3 site to establish a Directorate Citadel.',
      },
      scout: {
        name: 'Outrider Coupe',
        short: 'OUTRIDER',
        desc: 'The Coupe can skim straight across water to reach a Salvage Relay ahead of enemy scouts.',
      },
      flamer: {
        name: 'Solaris Sweeper',
        short: 'SWEEPER',
        desc: 'A short-range jet of plasma burns squads out of their fortifications.',
      },
      tank: {
        name: 'Centurion Hover-Tank',
        short: 'CENTURION',
        desc: 'The tank fires heavy rail shells on the move, even as it glides over water.',
      },
      siege: {
        name: 'Archon Siege-Walker',
        short: 'ARCHON',
        desc: 'The Archon arcs shells over its escorts to hit distant buildings. Keep the escorts close to cover the blind spot around its thin hull.',
      },
      gunship: {
        name: 'Seraph Gunship',
        short: 'SERAPH',
        desc: 'The Seraph flies over cliffs and acid channels to strike behind the line.',
      },
      interceptor: {
        name: 'Sunbird Interceptor',
        short: 'SUNBIRD',
        desc: 'The fleet’s fastest interceptor fires short bursts at enemy aircraft only.',
      },
      dropship: {
        name: 'Halo Barge',
        short: 'BARGE',
        desc: 'An unarmed dropship carries 4 infantry within a 48u radius and needs 25s to refuel after landing. If it goes down, everyone aboard dies.',
      },
      logistics: {
        name: 'Praetor',
        short: 'PRAETOR',
        desc: 'Three armored Lictor drones fly from this unarmed hover platform, using Alloy to replace damaged plating on friendly units and drones.',
      },
      swarmer: {
        name: 'Regent Drone-Barge',
        short: 'REGENT',
        desc: 'The barge carries 120 micro-drones and recovers surviving hunters after each sortie.',
      },
      empwalker: {
        name: 'Nullifier Arbitrator',
        short: 'NULLIFIER',
        desc: 'The Arbitrator disables enemy electronics and intercepts drone swarms as they approach.',
      },
      railgun: {
        name: 'Hyperion Mag-Rail',
        short: 'HYPERION',
        desc: 'A tungsten bolt can punch through heavy vehicles from long range, though it does little to fortifications.',
      },
      towrig: {
        name: 'Claims Recovery-Rig',
        short: 'RECOVERY',
        desc: 'The rig uses a magnetic tether to haul wrecks away for salvage and a nanite crane to repair damaged armor.',
      },
      skimmer: {
        name: 'Valkyrie Skimmer',
        short: 'VALKYRIE',
        desc: 'The skimmer can race across open water while firing both rail lances at targets on shore.',
      },
      leviathan: {
        name: 'Sovereign Dreadnought',
        short: 'SOVEREIGN',
        desc: 'This orbital command ship carries no guns, but allies within 15 tiles deal 30% more damage and take 25% less. Heavy repair drones fly 20% faster.',
      },
    }),
    powers: Object.freeze({
      recon_sweep: {
        name: 'LEO Compliance Sweep',
        short: 'LEO SWEEP',
        desc: 'Thermal sensors and radar in low orbit reveal an 18-tile radius through the Fog of War for 15s.',
      },
      emp_shockwave: {
        name: 'Executive Ion Lockout',
        short: 'ION LOCK',
        desc: 'The Ion Suppression Obelisk emits a pulse that destroys swarms and missiles and stuns enemy machines for 5s.',
      },
      catalyst_strike: {
        name: 'Orbital Lance Liquidation',
        short: 'LANCE STRK',
        desc: 'Three orbital lances seek out the most valuable enemies near the target, dealing 400 damage each.',
      },
    }),
    research: Object.freeze({
      upg_rad_shield: {
        name: 'Executive Haz-Seals',
        short: 'HAZ-SEALS',
        desc: 'Vanguard Enforcers and Lance Fusiliers gain 75% more resistance to Vitrix corrosion.',
      },
      upg_harv_boost: {
        name: 'High-Yield Assay Drives',
        short: 'ASSAY DRV',
        desc: 'Auric Assay-Rigs and Asset Liquidators gather 35% faster and carry 15 more per load.',
      },
      upg_crystal_cracking: {
        name: 'Centrifugal Assay Cracking',
        short: 'CENTRIFUGE',
        desc: 'Orbital Assay Refineries process 25% more VTX per second and extract 15% more Credits from each load of raw Vitrix.',
      },
      upg_scrap_smelting: {
        name: 'Arc-Plasma Bullionizing',
        short: 'BULLIONIZE',
        desc: 'Matter Reclaimers can produce 25% more Alloy per second and recover 15% more from each load of Scrap.',
      },
      upg_logistics_net: {
        name: 'Executive Supply Mesh',
        short: 'SUPPLY NET',
        desc: 'Auric Assay-Rigs and Asset Liquidators spend 35% less time unloading. Hoppers hold 50% more raw material, and the second through fourth facilities run 10% more efficiently.',
      },
      upg_armor_hp: {
        name: 'Gilded Composite Hulls',
        short: 'COMPOSITE',
        desc: 'Reinforces all Directorate forces with +20% maximum HP.',
      },
      upg_voltaic_ammo: {
        name: 'Tungsten-Vitrix Rounds',
        short: 'VTX ROUNDS',
        desc: 'Charging rounds and beams with Vitrix increases weapon damage by 25%.',
      },
      upg_sensors: {
        name: 'Executive Threat-Optics',
        short: 'THREAT OPT',
        desc: 'Units and buildings gain 3 sight range, and LEO Compliance Sweep recharges in 22s instead of 35s.',
      },
      upg_power_grid: {
        name: 'Helios Surplus Grid',
        short: 'HELIOS GRD',
        desc: 'Directorate Citadels and Helios Micro-Reactors generate 30% more Power, while Solaris Beam Towers fire 20% faster.',
      },
      upg_sat_optics: {
        name: 'Starshield Executive-Link',
        short: 'STARSHIELD EX',
        desc: 'Faster Starshield passes extend weapon range by 20% and sight by 4.',
      },
      upg_ai_telemetry: {
        name: 'Predictive Audit Mesh',
        short: 'AUDIT MESH',
        desc: 'Automated tracking marks hostile contacts with targeting brackets and raises the rate of fire by 20%.',
      },
      upg_swarm_ai: {
        name: 'Interceptor Fleet AI',
        short: 'FLEET AI',
        desc: 'Swarm Intercept Nests and Regent Drone-Barges launch 6 more drones per salvo, with 30% more speed and a 30% wider blast radius. Executive Ion Lockout recharges in 34s instead of 45s.',
      },
      upg_wall_t2: {
        name: 'Aegis Alloy Barriers',
        short: 'AEGIS T2',
        desc: 'Tier 2 Aegis Perimeter Barriers and Rail-Bastion Nodes gain 75% more HP and take 20% less damage. Their guns gain 15% more damage and 1.5 range.',
      },
      upg_wall_t3: {
        name: 'Sovereign Aegis-Walls',
        short: 'SOVEREIGN3',
        desc: 'Tier 3 Sovereign armor gives Aegis Perimeter Barriers and Rail-Bastion Nodes 160% more HP, 32% less incoming damage and 14 HP/s self-repair. Their guns gain 25% more damage and 3.0 range.',
      },
      upg_edict_overdrive: {
        name: 'Quarterly Crunch Mandate',
        short: 'CRUNCH',
        desc: 'Unlock Quarterly Crunch Mandate to speed movement, fire and assembly by 20% for 45s. The grid loses 10% efficiency while active, and the mandate has a 90s cooldown.',
      },
      upg_edict_silent_grid: {
        name: 'Off-Books NDA Protocol',
        short: 'NDA CLOAK',
        desc: 'Unlock Off-Books NDA Protocol to shrink enemy detection radius by 40% and cut VTX research costs at the Executive R&D Nexus by 25% for 45s. The protocol has a 90s cooldown.',
      },
      upg_edict_scorched: {
        name: 'Hostile Liquidation',
        short: 'LIQUIDATE',
        desc: 'Unlock Hostile Liquidation to make your wrecks explode and increase damage to buildings by 25% for 45s. The edict takes 90s to recharge.',
      },
    }),
    directives: Object.freeze({
      martial_overdrive: {
        name: 'Quarterly Crunch Mandate',
        short: 'CRUNCH',
        desc: 'For 45s, units move and fire 20% faster and assembly speeds up by 20% at a cost of 10% power efficiency.',
      },
      silent_grid: {
        name: 'Off-Books NDA Protocol',
        short: 'NDA CLOAK',
        desc: 'Off-Books NDA Protocol shrinks enemy detection radius by 40% and cuts the VTX cost of research by 25% for 45s.',
      },
      scorched_earth: {
        name: 'Hostile Liquidation',
        short: 'LIQUIDATE',
        desc: 'For 45s, your attacks deal 25% more damage to buildings and your wrecks explode.',
      },
    }),
    holoCues: Object.freeze({
      yard_under_attack: { title: 'CITADEL UNDER FIRE', subtitle: 'Directorate Citadel perimeter breached!' },
      yard_critical: { title: 'CITADEL SHIELDS FAILING', subtitle: 'EXECUTIVE LINK DEGRADING // DEFEND CITADEL!' },
      yard_lost: { title: 'EXECUTIVE UPLINK TERMINATED', subtitle: 'Directorate Citadel lost.' },
      harvester_under_attack: { title: 'ASSAY-RIG UNDER FIRE', subtitle: 'Dispatch security escort to Auric assets.' },
      superweapon_ready: { title: 'ORBITAL LANCE AUTHORIZED', subtitle: 'Directorate Orbital Lance charged.' },
      low_power: { title: 'GRID MARGIN DEFICIT', subtitle: 'Commission additional Helios Micro-Reactors.' },
      silos_full: { title: 'CRYO-VAULTS FULL', subtitle: 'Construct Cryo-Crystal Vaults for Vitrix.' },
    }),
  },

  rustborn: {
    id: 'rustborn',
    callsign: 'SCRAPJACK',
    yardTiers: Object.freeze({
      1: 'Convoy Camp',
      2: 'Scrap Stronghold',
      3: 'War-Yard Fortress',
      4: 'Rust-Crown Citadel',
    }),
    veterancy: ['Rookie', 'Road-Dog', 'Warlord'],
    uiTabs: Object.freeze({
      structures: 'YARD',
      droids: 'CREW',
      vehicles: 'RIGS',
      research: 'JUNK',
    }),
    uiCategories: Object.freeze({
      structures: {
        economy: 'KILNS & CRUSHERS',
        production: 'GARAGES & BAYS',
        fortifications: 'SCRAP BULWARKS',
        defenses: 'JUNK TURRETS & COILS',
        tech: 'SKUNKWORKS & HELLFIRE',
      },
      droids: {
        combat: 'CONVOY CREW',
        specialist: 'WRENCH & TAR',
      },
      vehicles: {
        economy: 'DOZERS & TOW-RIGS',
        combat: 'WAR RIGS & HOWITZERS',
        drone_air: 'BUZZSAWS & GYROS',
      },
      research: {
        economy: 'BLADES & OVERBOOST',
        combat: 'WELD-PLATE & NITRO',
        fortifications: 'BULWARK PLATING',
        tactical: 'PERISCOPE & AIMBOT',
        edicts: 'CONVOY OVERRIDES',
      },
    }),
    roleTags: Object.freeze({
      droid: 'Crew',
      vehicle: 'War-Rig',
      air: 'Gyro',
      structure: 'Yard',
      hero: 'War-Rig HQ',
    }),
    buildings: Object.freeze({
      yard: {
        name: 'Convoy Rig-Citadel',
        short: 'RIG-HUB',
        desc: 'The hub supplies 40 Power and 0.5 Alloy/s, stores 500 VTX and 600 Alloy, and lets the convoy build within 22 tiles. Pack it into a Nomad Land-Train [U] to move on.',
      },
      power: {
        name: 'Diesel Dynamo Stack',
        short: 'DYNAMO',
        desc: 'Each diesel stack feeds 100 Power into the grid to keep the garages working and the turrets firing.',
      },
      refinery: {
        name: 'Slag & Ore Crusher',
        short: 'CRUSHER',
        desc: 'A free Guzzler Dozer feeds Vitrix to the crusher, which holds 1500 VTX and produces up to 20 Credits/s before upgrades through Tier 3.',
      },
      silo: {
        name: 'Bolted Hopper Tank',
        short: 'HOPPER',
        desc: 'The tank can hold 5000 VTX, or 10000 at Tier 2. A direct hit can set off the fuel inside.',
      },
      extractor: {
        name: 'Scrapyard Smelt-Kiln',
        short: 'SMELT-KILN',
        desc: 'A free Junk-Picker Rig brings Scrap to the kiln, which stores 300 Alloy and produces up to 5 Alloy/s before upgrades through Tier 3. Once VTX storage is 90% full, spare capacity turns 4 VTX into 1 Alloy at up to 1 Alloy/s.',
      },
      alloysilo: {
        name: 'Scrap Ingot Cage',
        short: 'INGOT CAGE',
        desc: 'A second layer of welded cages at Tier 2 doubles Alloy storage from 5000 to 10000.',
      },
      droidbay: {
        name: 'Junk-Forge Barracks',
        short: 'JUNK-BAY',
        desc: 'Equips Scrapjack Gunners, Pipe-Bomb Troopers, Wrench-Rats, and Tar-Spitters.',
      },
      factory: {
        name: 'Diesel War-Garage',
        short: 'GARAGE',
        desc: 'Builds Guzzler Dozers, Junk-Picker Rigs, Nomad Land-Trains, Dune-Ripper Technicals, Afterburner Halftracks, Brawler Diesel-Tanks, Thunderhead Howitzers, Buzzsaw Cage-Trucks, Spark-Stomper Rigs, Rail-Buster Halftracks, Heavy Salvage Tow-Rigs, Dust-Skiff Hovers, Pit Bosses & Rust-Crown War-Rigs.',
      },
      helipad: {
        name: 'Rotor-Scrap Pad',
        short: 'ROTORPAD',
        desc: 'Gunships, interceptors and troop dropships fly from this reinforced deck.',
      },
      wall: {
        name: 'Scrap-Plate Bulwark',
        short: 'BULWARK',
        desc: 'Overlapping plates of scrap steel join to form a barricade. Upgrade the line to Welded Ram-Bulwarks and then Fortress Junk-Walls.',
      },
      wallgate: {
        name: 'Piston Blast-Gate',
        short: 'PISTON GT',
        desc: 'Convert a Scrap-Plate Bulwark into a hydraulic gate that opens for the convoy and locks enemies out.',
      },
      wallturret: {
        name: 'Flak-Box Turret Wall',
        short: 'FLAK-WALL',
        desc: 'A flak turret welded to a Scrap-Plate Bulwark can cover an approach from long range.',
      },
      turret: {
        name: 'Rotary Junk-Bunker',
        short: 'JUNK-GUN',
        desc: 'Twin rotary guns scatter shrapnel through groups of attackers on the ground and in the air.',
      },
      sam: {
        name: 'Salvo Rocket Rack',
        short: 'ROCKET RK',
        desc: 'This salvaged rocket rack fires only at aircraft.',
      },
      hive: {
        name: 'Rivet-Drone Cage',
        short: 'RIVET-CAGE',
        desc: 'The cage holds 80 buzzsaw drones and collects the survivors of each sortie for the next wave.',
      },
      emptower: {
        name: 'Arc-Coil Tesla Rig',
        short: 'ARC-COIL',
        desc: 'An exposed coil fries incoming drones and missiles, stuns machines and unlocks Overvolt Breaker Blast [X].',
      },
      obelisk: {
        name: 'Meltdown Lance Rig',
        short: 'MELTDOWN',
        desc: 'At close range the rig showers armor in molten slag, hitting everything within a 2.6 radius of impact.',
      },
      artillery: {
        name: 'Scrap-Howitzer Pit',
        short: 'HOWITZR PT',
        desc: 'From behind the bulwarks, crews can shell approaching tanks and siege rigs at 6.0 to 23.5 range. The pit needs cover against aircraft and close attacks.',
      },
      repairbay: {
        name: 'Grease-Pit Crane Yard',
        short: 'CRANE YD',
        desc: 'Six welding drones use Alloy to patch up the convoy’s base at 44 HP/s each.',
      },
      radar: {
        name: 'Rig-Mast Dish Tower',
        short: 'RIG-MAST',
        desc: 'The convoy’s radar mast unlocks Scrap-Dish Ping [V], the Scrap-Gantry Launchpad, Rivet-Drone Cage, Arc-Coil Tesla Rig, Pit Bosses and Wrench-Rats.',
      },
      launchpad: {
        name: 'Scrap-Gantry Launchpad',
        short: 'GANTRY PAD',
        desc: 'The gantry launches 5 Starshield satellites on a Starship stack to scout through the Fog of War over 2 passes. Its cranes catch both stages for reuse.',
      },
      tech: {
        name: 'Wasteland Skunkworks',
        short: 'SKUNKWKS',
        desc: 'Tier 3 workshops unlock Tar-Spitters, Rail-Buster Halftracks, Rust-Crown War-Rigs, Scrap-Field Projectors and Hellfire Mortar Silos.',
      },
      superweapon: {
        name: 'Hellfire Mortar Silo',
        short: 'HELLFIRE',
        desc: 'The silo fires a Hellfire Sky-Hammer [C] barrage that leaves mines among the shell craters.',
      },
      geotap: {
        name: 'Borehole Steam Rig',
        short: 'BOREHOLE',
        desc: 'A salvaged turbine draws 240 Power and a trickle of VTX from a geothermal vent.',
      },
      sleeper: {
        name: 'Buried Junk Trap-Pod',
        short: 'TRAP-POD',
        desc: 'The pod hides in the scrap until enemies come close, then springs a trap of shrapnel and buzzsaw drones.',
      },
      relay_pylon: {
        name: 'Jumper-Cable Tower',
        short: 'JUMPER',
        desc: 'The tower lets you build within 16 tiles. Set it within 5 tiles of an enemy power source or a Street Transformer to tap an extra 45 Power.',
      },
      aegis_dome: {
        name: 'Scrap-Field Projector',
        short: 'SCRAP-SHD',
        desc: 'The electromagnetic dome absorbs incoming fire across a 7-tile radius.',
      },
      wonder: {
        name: 'Iron-Crown Colossus',
        short: 'COLOSSUS',
        desc: 'The spire adds 1000 VTX and 1000 Alloy storage to the convoy. Finish all 3 stages to start the Wonder victory countdown.',
      },
    }),
    units: Object.freeze({
      droid: {
        name: 'Scrapjack Gunner',
        short: 'SCRAPJACK',
        desc: 'Scrap armor and a rapid-fire carbine make this rifleman cheap to equip, especially with the Rustborn’s 12% discount on units.',
      },
      rocket: {
        name: 'Pipe-Bomb Trooper',
        short: 'PIPE-BOMB',
        desc: 'Each salvo briefly disrupts enemy electronics and deals 1.6× damage to shields.',
      },
      engineer: {
        name: 'Wrench-Rat',
        short: 'WRENCH-RAT',
        desc: 'The mechanic spends Alloy to patch up friendly structures and can hotwire enemy buildings.',
      },
      purge: {
        name: 'Tar-Spitter',
        short: 'TAR-SPITTR',
        desc: 'A sealed suit makes this tar sprayer immune to Vitrix corrosion.',
      },
      harvester: {
        name: 'Guzzler Dozer',
        short: 'GUZZLER',
        desc: 'The dozer plows through Vitrix without taking radiation damage, but a full load explodes if the rig is destroyed.',
      },
      salvager: {
        name: 'Junk-Picker Rig',
        short: 'JUNK-PICKR',
        desc: 'The rig strips 25% more Scrap from wrecks and salvage yards and hauls it to the Scrapyard Smelt-Kiln.',
      },
      mcv: {
        name: 'Nomad Land-Train',
        short: 'LAND-TRAIN',
        desc: 'Park the train on a clear 3×3 site and deploy it [U] as a Convoy Rig-Citadel.',
      },
      scout: {
        name: 'Dune-Ripper Technical',
        short: 'DUNE-RIPPR',
        desc: 'A stripped-down gun truck can slip past the front line to raid a convoy or seize a Salvage Relay.',
      },
      flamer: {
        name: 'Afterburner Halftrack',
        short: 'AFTERBRNR',
        desc: 'The halftrack rushes entrenched infantry and burns them out with a diesel torch.',
      },
      tank: {
        name: 'Brawler Diesel-Tank',
        short: 'BRAWLER',
        desc: 'This cheap diesel tank can detonate Voltaic crystals under an enemy formation.',
      },
      siege: {
        name: 'Thunderhead Howitzer',
        short: 'THUNDERHD',
        desc: 'The howitzer can pound a base from behind your Brawlers. Keep them close to catch anything that slips inside the gun’s minimum range.',
      },
      gunship: {
        name: 'Junk-Wasp Gyro',
        short: 'JUNK-GYRO',
        desc: 'Twin rotors carry the gunship over cliffs and acid rivers to strike behind enemy lines.',
      },
      interceptor: {
        name: 'Backfire Fighter',
        short: 'BACKFIRE',
        desc: 'A patched hull keeps the price down on this fighter, which fires only at aircraft.',
      },
      dropship: {
        name: 'Skybus',
        short: 'SKYBUS',
        desc: 'An unarmed dropship carries 4 infantry within a 48u radius and needs 25s to refuel after landing. If it goes down, everyone aboard dies.',
      },
      logistics: {
        name: 'Pit Boss',
        short: 'PIT BOSS',
        desc: 'Three armored Chain Dog drones launch from this unarmed workshop, using Alloy to weld fresh plates onto friendly units and drones.',
      },
      swarmer: {
        name: 'Buzzsaw Cage-Truck',
        short: 'BUZZSAW',
        desc: 'The truck carries 120 buzzsaw drones and recovers survivors for the next wave.',
      },
      empwalker: {
        name: 'Spark-Stomper Rig',
        short: 'STOMPER',
        desc: 'The walker fires arcs of electricity that knock drones out of the sky and short out enemy servos.',
      },
      railgun: {
        name: 'Rail-Buster Halftrack',
        short: 'RAIL-BUSTR',
        desc: 'A maglev railgun can punch through heavy rigs at long range, but it does little to reinforced buildings.',
      },
      towrig: {
        name: 'Heavy Salvage Tow-Rig',
        short: 'TOW-RIG',
        desc: 'A harpoon drags enemy vehicles toward the rig and slows them by 60%. The crew also repairs friendly armor and recovers 25% more from wrecks.',
      },
      skimmer: {
        name: 'Dust-Skiff Hover',
        short: 'DUST-SKIFF',
        desc: 'The skiff’s fans carry a salvaged rail cannon across acid rivers.',
      },
      leviathan: {
        name: 'Rust-Crown War-Rig',
        short: 'WAR-RIG',
        desc: 'The unarmed command rig travels with the convoy so allies within 15 tiles deal 30% more damage and take 25% less. Heavy repair drones fly 20% faster.',
      },
    }),
    powers: Object.freeze({
      recon_sweep: {
        name: 'Scrap-Dish Ping',
        short: 'DISH PING',
        desc: 'A stolen radar signal reveals an 18-tile radius through the Fog of War for 15s.',
      },
      emp_shockwave: {
        name: 'Overvolt Breaker Blast',
        short: 'OVERVOLT',
        desc: 'The Arc-Coil Tesla Rig burns through incoming swarms and missiles in a surge that shorts out enemy electronics for 5s.',
      },
      catalyst_strike: {
        name: 'Hellfire Sky-Hammer',
        short: 'SKY-HAMMER',
        desc: 'The barrage scatters 14 shells for 100 damage apiece and leaves 6 mines armed for 45s.',
      },
    }),
    research: Object.freeze({
      upg_rad_shield: {
        name: 'Asbestos Weld-Plates',
        short: 'ASBESTOS',
        desc: 'Scrapjack Gunners and Pipe-Bomb Troopers gain 75% more resistance to Vitrix corrosion.',
      },
      upg_harv_boost: {
        name: 'Supercharged Dozer Blades',
        short: 'TURBO BLD',
        desc: 'Guzzler Dozers and Junk-Picker Rigs gather 35% faster and carry 15 more per load.',
      },
      upg_crystal_cracking: {
        name: 'Overpressured Ore Crushers',
        short: 'ORE CRUSH',
        desc: 'Slag & Ore Crushers process 25% more VTX per second and extract 15% more Credits from each load of raw Vitrix.',
      },
      upg_scrap_smelting: {
        name: 'Afterburner Kiln-Torches',
        short: 'KILN TORCH',
        desc: 'Scrapyard Smelt-Kilns can produce 25% more Alloy per second and recover 15% more from each load of Scrap.',
      },
      upg_logistics_net: {
        name: 'Convoy Hopper Chain',
        short: 'HOPPER CHN',
        desc: 'Guzzler Dozers and Junk-Picker Rigs spend 35% less time unloading. Hoppers hold 50% more raw material, and the second through fourth facilities run 10% more efficiently.',
      },
      upg_armor_hp: {
        name: 'Double-Welded Scrap Plate',
        short: 'WELD-PLATE',
        desc: 'Extra layers of scrap armor give all Nomad combat rigs and crew 20% more HP.',
      },
      upg_voltaic_ammo: {
        name: 'Spiked Nitro-Charges',
        short: 'NITRO CHRG',
        desc: 'Packing shells and rivets with Vitrix dust increases weapon damage by 25%.',
      },
      upg_sensors: {
        name: 'Salvaged Periscope Rig',
        short: 'PERISCOPE',
        desc: 'Rigs and yards gain 3 sight range, and Scrap-Dish Ping recharges in 22s instead of 35s.',
      },
      upg_power_grid: {
        name: 'Jumper-Wired Overboost',
        short: 'OVERBOOST',
        desc: 'Convoy Rig-Citadels and Diesel Dynamo Stacks generate 30% more Power, while Meltdown Lance Rigs fire 20% faster.',
      },
      upg_sat_optics: {
        name: 'Pirated Starshield Tap',
        short: 'STARSHIELD TP',
        desc: 'Tapping into faster Starshield passes gives gunners 20% more weapon range and 4 extra sight.',
      },
      upg_ai_telemetry: {
        name: 'Jury-Rigged Aimbot',
        short: 'SCRAP-AIM',
        desc: 'A modified sight marks hostile contacts with targeting brackets and raises the rate of fire by 20%.',
      },
      upg_swarm_ai: {
        name: 'Overclocked Rivet-Swarm',
        short: 'RIVET AI',
        desc: 'Rivet-Drone Cages and Buzzsaw Cage-Trucks launch 6 more drones per salvo, with 30% more speed and a 30% wider blast radius. Overvolt Breaker Blast recharges in 34s instead of 45s.',
      },
      upg_wall_t2: {
        name: 'Welded Ram-Bulwarks',
        short: 'BULWARK T2',
        desc: 'Tier 2 Scrap-Plate Bulwarks and Flak-Box Turret Walls gain 75% more HP and take 20% less damage. Their guns gain 15% more damage and 1.5 range.',
      },
      upg_wall_t3: {
        name: 'Fortress Junk-Walls',
        short: 'FORTRESS 3',
        desc: 'Tier 3 Fortress armor gives Scrap-Plate Bulwarks and Flak-Box Turret Walls 160% more HP, 32% less incoming damage and 14 HP/s self-repair. Their guns gain 25% more damage and 3.0 range.',
      },
      upg_edict_overdrive: {
        name: 'Nitro-Diesel Redline',
        short: 'REDLINE',
        desc: 'Unlock Nitro-Diesel Redline to speed movement, fire and production by 20% for 45s. Dynamos lose 10% efficiency while active, and the edict has a 90s cooldown.',
      },
      upg_edict_silent_grid: {
        name: 'Radio-Dead Convoy',
        short: 'RADIO DEAD',
        desc: 'Unlock Radio-Dead Convoy to shrink enemy detection radius by 40% and cut VTX research costs at the Wasteland Skunkworks by 25% for 45s. The edict has a 90s cooldown.',
      },
      upg_edict_scorched: {
        name: 'Scrap-Bomb Stampede',
        short: 'SCRAP-BOMB',
        desc: 'Unlock Scrap-Bomb Stampede to make your wrecks explode and increase damage to buildings by 25% for 45s. The edict takes 90s to recharge.',
      },
    }),
    directives: Object.freeze({
      martial_overdrive: {
        name: 'Nitro-Diesel Redline',
        short: 'REDLINE',
        desc: 'For 45s, the rigs move and fire 20% faster and garages work 20% faster at a cost of 10% power efficiency.',
      },
      silent_grid: {
        name: 'Radio-Dead Convoy',
        short: 'RADIO DEAD',
        desc: 'Radio-Dead Convoy shrinks enemy detection radius by 40% and cuts the VTX cost of research by 25% for 45s.',
      },
      scorched_earth: {
        name: 'Scrap-Bomb Stampede',
        short: 'SCRAP-BOMB',
        desc: 'For 45s, your attacks deal 25% more damage to buildings and your wrecks explode.',
      },
    }),
    holoCues: Object.freeze({
      yard_under_attack: { title: 'RIG-CITADEL UNDER FIRE', subtitle: 'Enemy raiders hitting the Convoy Hub!' },
      yard_critical: { title: 'RIG-HUB FALLING APART', subtitle: 'ALL CREWS BACK TO CAMP // DEFEND HQ!' },
      yard_lost: { title: 'CONVOY SIGNAL DEAD', subtitle: 'Convoy Rig-Citadel wrecked.' },
      harvester_under_attack: { title: 'GUZZLER UNDER FIRE', subtitle: 'Watch the flanks on the Guzzler Dozers!' },
      superweapon_ready: { title: 'HELLFIRE LOCKED', subtitle: 'Hellfire Mortar Silo ready to fire.' },
      low_power: { title: 'DYNAMOS CHOKING', subtitle: 'Bolt down another Diesel Dynamo Stack!' },
      silos_full: { title: 'HOPPERS JAM-PACKED', subtitle: 'Weld up another Bolted Hopper Tank.' },
    }),
  },
});

export function getFactionLore(factionId: string | null | undefined): FactionLorePack {
  return FACTION_LORE[normalizeFactionId(factionId)];
}

export function lookupFactionDefEntry(
  defId: string | null | undefined,
  factionId: string | null | undefined
): LoreEntry | null {
  if (!defId || !factionId) return null;
  const key = String(factionId).toLowerCase() as FactionId;
  if (!PLAYABLE_FACTIONS.includes(key)) return null;
  const pack = FACTION_LORE[key];
  let category: 'building' | 'unit' | 'research' | 'power' | null = null;
  let entry: LoreEntry | undefined;
  if (pack.buildings[defId]) {
    category = 'building';
    entry = pack.buildings[defId];
  } else if (pack.units[defId]) {
    category = 'unit';
    entry = pack.units[defId];
  } else if (pack.research[defId]) {
    category = 'research';
    entry = pack.research[defId];
  } else if (pack.powers[defId]) {
    category = 'power';
    entry = pack.powers[defId];
  }
  if (!category || !entry) return null;
  const prefix = `lore.${key}.${category}.${defId}`;
  const name = t(`${prefix}.name`, undefined, entry.name);
  const short = t(`${prefix}.short`, undefined, entry.short);
  const desc = entry.desc !== undefined ? t(`${prefix}.desc`, undefined, entry.desc) : undefined;
  if (name === entry.name && short === entry.short && desc === entry.desc) {
    return entry;
  }
  return desc !== undefined ? { name, short, desc } : { name, short };
}

export function getFactionCallsign(factionId: string | null | undefined): string {
  const pack = getFactionLore(factionId);
  return t(`lore.${pack.id}.callsign`, undefined, pack.callsign);
}

export function getYardTierName(tier: number, factionId: string | null | undefined): string {
  const pack = getFactionLore(factionId);
  const clamped = Math.max(1, Math.min(4, Math.round(Number(tier) || 1)));
  const fallback = pack.yardTiers[clamped];
  if (fallback) return t(`lore.${pack.id}.yardTier.${clamped}`, undefined, fallback);
  return t('lore.fallback.yardTier', { tier: clamped }, `HQ Tier ${clamped}`);
}

export function getVetRankName(rank: number, factionId: string | null | undefined): string {
  const pack = getFactionLore(factionId);
  const idx = Math.max(0, Math.min(2, Math.round(Number(rank) || 0)));
  const fallback = pack.veterancy[idx];
  if (fallback) return t(`lore.${pack.id}.veterancy.${idx}`, undefined, fallback);
  return t('lore.fallback.veterancy', undefined, 'Recruit');
}

export function getDirectiveText(directiveId: string, factionId: string | null | undefined): DirectiveLoreEntry {
  const pack = getFactionLore(factionId);
  const entry = pack.directives[directiveId];
  if (entry) {
    const prefix = `lore.${pack.id}.directive.${directiveId}`;
    const name = t(`${prefix}.name`, undefined, entry.name);
    const short = t(`${prefix}.short`, undefined, entry.short);
    const desc = t(`${prefix}.desc`, undefined, entry.desc);
    if (name === entry.name && short === entry.short && desc === entry.desc) {
      return entry;
    }
    return { name, short, desc };
  }
  return {
    name: directiveId,
    short: directiveId.toUpperCase(),
    desc: '',
  };
}

export function getUiTabLabel(
  tab: 'structures' | 'droids' | 'vehicles' | 'research' | string,
  factionId: string | null | undefined
): string {
  const pack = getFactionLore(factionId);
  if (tab === 'structures' || tab === 'droids' || tab === 'vehicles' || tab === 'research') {
    return t(`lore.${pack.id}.uiTab.${tab}`, undefined, pack.uiTabs[tab]);
  }
  return String(tab).toUpperCase();
}

export function getUiCategoryLabel(tab: string, categoryId: string, factionId: string | null | undefined): string {
  const pack = getFactionLore(factionId);
  const fallback = pack.uiCategories[tab]?.[categoryId];
  if (fallback) return t(`lore.${pack.id}.uiCategory.${tab}.${categoryId}`, undefined, fallback);
  return categoryId.toUpperCase();
}

export function getRoleTagLabel(
  role: 'droid' | 'vehicle' | 'air' | 'structure' | 'hero' | string,
  factionId: string | null | undefined
): string {
  const pack = getFactionLore(factionId);
  if (role === 'droid' || role === 'vehicle' || role === 'air' || role === 'structure' || role === 'hero') {
    return t(`lore.${pack.id}.roleTag.${role}`, undefined, pack.roleTags[role]);
  }
  return role;
}

export function getHoloCueMeta(
  cue: string,
  factionId: string | null | undefined,
  fallback?: HoloCueOverride | null
): HoloCueOverride {
  if (factionId) {
    const pack = getFactionLore(factionId);
    const over = pack.holoCues[cue];
    if (over) {
      const title = t(`lore.${pack.id}.holoCue.${cue}.title`, undefined, over.title);
      const subtitle = t(`lore.${pack.id}.holoCue.${cue}.subtitle`, undefined, over.subtitle);
      if (title === over.title && subtitle === over.subtitle) {
        return over;
      }
      return { title, subtitle };
    }
  }
  if (fallback) return fallback;
  return {
    title: t('lore.fallback.holoCue.title', undefined, 'TACTICAL ALERT'),
    subtitle: t('lore.fallback.holoCue.subtitle', undefined, 'Orbital command transmission.'),
  };
}

export function getTechTreeEraHeaders(
  factionId: string | null | undefined
): ReadonlyArray<{ col: number; title: string; sub: string }> {
  const pack = getFactionLore(factionId);
  const bShort = (id: string) => {
    const entry = pack.buildings[id];
    return entry ? t(`lore.${pack.id}.building.${id}.short`, undefined, entry.short) : id.toUpperCase();
  };
  const power = bShort('power');
  const refinery = bShort('refinery');
  const droidbay = bShort('droidbay');
  const factory = bShort('factory');
  const radar = bShort('radar');
  const emptower = bShort('emptower');
  const hive = bShort('hive');
  const tech = bShort('tech');
  return [
    { col: 0, title: t('lore.techTree.era.0.title', undefined, '01 // ORBITAL DROP'), sub: bShort('yard') },
    {
      col: 1,
      title: t('lore.techTree.era.1.title', undefined, '02 // CORE GRID'),
      sub: t('lore.techTree.era.1.sub', { power, refinery }, `${power} & ${refinery}`),
    },
    {
      col: 2,
      title: t('lore.techTree.era.2.title', undefined, '03 // SECTOR ASSEMBLY'),
      sub: t('lore.techTree.era.2.sub', { droidbay, factory }, `${droidbay} & ${factory}`),
    },
    {
      col: 3,
      title: t('lore.techTree.era.3.title', undefined, '04 // TACTICAL UPLINKS'),
      sub: t('lore.techTree.era.3.sub', { radar }, `Defense & ${radar}`),
    },
    {
      col: 4,
      title: t('lore.techTree.era.4.title', undefined, '05 // SWARM & TECH'),
      sub: t('lore.techTree.era.4.sub', { emptower, hive, tech }, `${emptower}, ${hive} & ${tech}`),
    },
    {
      col: 5,
      title: t('lore.techTree.era.5.title', undefined, '06 // APEX SYSTEMS'),
      sub: t('lore.techTree.era.5.sub', undefined, 'Tier-3 Mastery'),
    },
    { col: 6, title: t('lore.techTree.era.6.title', undefined, '07 // ORBITAL STRIKE'), sub: bShort('superweapon') },
  ];
}
