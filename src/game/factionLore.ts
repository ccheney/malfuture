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
        desc: 'Core command hub. Supplies +40 Power, +500 VTX cap, +600 Alloy cap, +0.5 Alloy/s orbital drop-tether, and projects a 22-tile base influence zone. Upgradeable to Iron Monolith; pack into a Gantry Flag-Rig [U] to relocate.',
      },
      power: {
        name: 'Blast-Stack Turbine',
        short: 'BLAST STCK',
        desc: 'Generates +100 Grid Power and projects Furnace Overpressure within 3 tiles (+20%/+35% production speed & +15%/+25% turret fire rate, up to 2 stacks).',
      },
      refinery: {
        name: 'Smelter Refinery',
        short: 'REFINERY',
        desc: 'Refines raw Vitrix into Credits (20/s base, upgradable to T3, +1500 VTX cap). Includes 1 free Furnace Hauler.',
      },
      silo: {
        name: 'Pressurized Vat-Silo',
        short: 'VAT SILO',
        desc: 'Adds +5000 VTX credit capacity (upgradable to +10000 at Tier 2). Volatile bio-mineral blast on destruction.',
      },
      extractor: {
        name: 'Blast-Furnace Smelter',
        short: 'SMELTER',
        desc: 'Smelts raw Scrap into Alloy (5/s base, upgradable to T3, +300 Alloy cap). Spare capacity smelts overflow VTX into Alloy (4 VTX : 1 Alloy, up to 1/s) while VTX storage is 90% full or more. Includes 1 free Magnet-Crawler.',
      },
      alloysilo: {
        name: 'Ingot Gantry-Bunker',
        short: 'INGOT BAY',
        desc: 'Reinforced salvage ingot vault. Adds +5000 Alloy storage capacity (upgradable to +10000 at Tier 2).',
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
        desc: 'Flight deck for gunships, interceptors and troop dropships.',
      },
      wall: {
        name: 'Blast Wall',
        short: 'BLAST WALL',
        desc: 'Heavy riveted steel-plate barricade. Resists light fire; links seamlessly and upgrades to Reinforced Blast Walls & Citadel Forged-Walls.',
      },
      wallgate: {
        name: 'Blast Gatehouse',
        short: 'BLAST GATE',
        desc: 'Heavy pass-through steel gatehouse. Opens automatically for friendly armies & haulers while locking out enemies. Click onto a Blast Wall to convert.',
      },
      wallturret: {
        name: 'Bastion Gun-Wall',
        short: 'GUN WALL',
        desc: 'Long-range perimeter twin heavy autocannon cupola. Links flush with Blast Walls, converts walls in-place, and scales with Wall Tier upgrades.',
      },
      turret: {
        name: 'Twin-Flak Pillbox',
        short: 'PILLBOX',
        desc: 'Riveted twin autocannon pillbox. Targets ground and air.',
      },
      sam: {
        name: 'Quad-Flak SAM Cage',
        short: 'SAM CAGE',
        desc: 'Quad missile battery. Targets aircraft only.',
      },
      hive: {
        name: 'Hex-Cell Launch Citadel',
        short: 'HEX HIVE',
        desc: 'Autonomous VLS swarm turret (80-drone reserve). Launches returning micro-drone sorties and fabricates replacements over time.',
      },
      emptower: {
        name: 'Copper Arc-Pylon',
        short: 'ARC PYLON',
        desc: 'High-power microwave dome tower. Vaporizes incoming drone swarms/missiles, EMP-stuns machines, and unlocks Arc-Furnace Surge [X].',
      },
      obelisk: {
        name: 'Furnace Lance-Tower',
        short: 'LANCE TWR',
        desc: 'Industrial thermal focal tower firing concentrated Vitrix lances that ignite targets with sustained slag burn.',
      },
      artillery: {
        name: 'Earthshaker Battery',
        short: 'EARTHSHKR',
        desc: 'Long-range counter-battery siege howitzer (23.5 range, 6.0 min blind spot, ground-only). Punishes unescorted siege walkers and heavy armor columns from behind your wall line.',
      },
      repairbay: {
        name: 'Union Crane-Depot',
        short: 'CRANE DPK',
        desc: 'Dispatches 6 destroyable repair drones (44 HP/s each, costs Alloy) across your entire base influence to mend rigs, Blast Walls, and structures.',
      },
      radar: {
        name: 'Steel Radar-Array',
        short: 'RADAR ARY',
        desc: 'LEO uplink array unlocking Thermal Grid-Sweep [V], Blast-Trench Launchpad, Hex-Cell Launch Citadel, Copper Arc-Pylon, Slagjaws & Arc-Welder Spiders.',
      },
      launchpad: {
        name: 'Blast-Trench Launchpad',
        short: 'LAUNCHPAD',
        desc: 'Reusable Starship & Mechazilla spaceport. Build the Starship stack once, load 5 Starshield satellites per launch, catch both stages, and sweep FoW across 2 passes.',
      },
      tech: {
        name: 'Metallurgy Lab',
        short: 'METAL LAB',
        desc: 'Tier-3 industrial research foundry unlocking Crucible Land-Ships, Slag-Burner UGVs, Rail-Howitzers, Ironclad Juggernauts, and Orbital Slag-Silos.',
      },
      superweapon: {
        name: 'Orbital Slag-Silo',
        short: 'SLAG SILO',
        desc: 'Heavy kinetic slag uplink authorizing precision Orbital Slag-Hammers [C].',
      },
      geotap: {
        name: 'Deep-Bore Foundry Tap',
        short: 'BORE TAP',
        desc: 'Deep-shaft industrial tap generating +240 Grid Power and steady VTX trickle from thermal vents.',
      },
      sleeper: {
        name: 'Sub-Floor Blast-Trap',
        short: 'BLAST-TRAP',
        desc: 'Subterranean foundry ambush trap that erupts on proximity with shrapnel and micro-drones.',
      },
      relay_pylon: {
        name: 'High-Tension Stanchion',
        short: 'STANCHION',
        desc: 'Armored power stanchion extending base build influence (+14 tiles) and linking adjacent defenses.',
      },
      aegis_dome: {
        name: 'Blast-Field Projector',
        short: 'BLAST DOME',
        desc: 'Projects a 12-tile energy dome (1400 barrier HP, regenerates 22/s) shielding Union foundries from bombardment and orbital strikes.',
      },
      wonder: {
        name: 'Monolith of Labor',
        short: 'MONOLITH',
        desc: 'Monumental 3-stage industrial tower (+1000 VTX/Alloy cap). Completing Stage 3 radiates Union buffs and triggers Wonder Victory.',
      },
    }),
    units: Object.freeze({
      droid: {
        name: 'K-9 Striker',
        short: 'K-9 STRIKR',
        desc: 'Quadruped industrial hound-UGV with rapid pulse carbine. Fast, cheap, and rugged.',
      },
      rocket: {
        name: 'Tread-Mule Salvo',
        short: 'TREAD-MULE',
        desc: 'Tracked anti-armor and anti-air salvo UGV built to punch through heavy hulls.',
      },
      engineer: {
        name: 'Arc-Welder Spider',
        short: 'WELDER RIG',
        desc: 'Four-legged utility spider. Uses Alloy to weld friendly structures or captures enemy buildings on contact.',
      },
      purge: {
        name: 'Slag-Burner UGV',
        short: 'SLAG-BRNR',
        desc: 'Rad-hardened chem-sprayer rig. 100% Vitrix immune; clears infested crystal clusters and suppresses growth.',
      },
      harvester: {
        name: 'Furnace Hauler',
        short: 'FURNACE',
        desc: 'Heavy-gauge autonomous Vitrix hauler. Immune to corrosion; explodes if destroyed loaded.',
      },
      salvager: {
        name: 'Magnet-Crawler',
        short: 'MAG-CRWLR',
        desc: 'Autonomous salvage crawler gathering raw Scrap from scrap yards and wreckage for Blast-Furnace Smelters.',
      },
      mcv: {
        name: 'Gantry Flag-Rig',
        short: 'GANTRY RIG',
        desc: 'Heavy mobile command rig. Drive to clear 3×3 terrain and Deploy [U] into a Union Foundry-Yard.',
      },
      scout: {
        name: 'Cybertruck',
        short: 'CYBERTRUCK',
        desc: 'Heavy armored stainless-steel wedge recon rig (320 HP) with bed-mounted twin autocannon. Fast flanker and Salvage Relay capturer.',
      },
      flamer: {
        name: 'Blast-Furnace Tank',
        short: 'BLAST TANK',
        desc: 'Tracked incendiary tank that burns through Vitrix patches, deals +50% damage vs garrisons, and leaves targets ablaze.',
      },
      tank: {
        name: 'Anvil HK-Tank',
        short: 'ANVIL HK',
        desc: 'Heavy-tread hunter-killer battle tank. High-explosive shells trigger Voltaic detonations.',
      },
      siege: {
        name: 'Rail-Howitzer',
        short: 'HOWITZER',
        desc: 'Fragile long-range foundry siege walker with a close-range blind spot. Shells hardened fortifications from afar and detonates Voltaic veins; keep frontline escorts nearby.',
      },
      gunship: {
        name: 'Rivet-Hind VTOL',
        short: 'RIVET-HIND',
        desc: 'Heavy armored VTOL gunship crossing cliffs & acid rivers to raid enemy haulers.',
      },
      interceptor: {
        name: 'Kestrel Interceptor',
        short: 'KESTREL',
        desc: 'Armored escort fighter. Trades speed for hull strength. Targets aircraft only.',
      },
      dropship: {
        name: 'Foundry Mule',
        short: 'MULE',
        desc: 'Unarmed transport for 4 infantry. Loaded radius 48u. Refuels for 25s after landing. Passengers die in a crash.',
      },
      logistics: {
        name: 'Slagjaw',
        short: 'SLAGJAW',
        desc: 'Unarmed tracked forge. Three armored Hammerhead drones rivet allied units and drones back together. Uses Alloy.',
      },
      swarmer: {
        name: 'Six-Cell Hive-Truck',
        short: 'HIVE-TRUCK',
        desc: 'Mobile 120-drone launcher truck dispatching returning micro-drone sorties and fabricating replacements.',
      },
      empwalker: {
        name: 'Tesla-Goliath Mech',
        short: 'GOLIATH',
        desc: 'Mobile arc-coil walker intercepting hostile drone swarms mid-air and disabling enemy weapons.',
      },
      railgun: {
        name: 'Crucible Land-Ship',
        short: 'LAND-SHIP',
        desc: 'Long-range anti-armor sniper land-ship firing line-piercing hypersonic tungsten slugs that shred armored columns (weak vs structures).',
      },
      towrig: {
        name: 'Union Crane-Hauler',
        short: 'CRANE-RIG',
        desc: 'Heavy crane hauler with magnetic grapple tether. Reclaims wrecks into Alloy/VTX and welds friendly armor.',
      },
      skimmer: {
        name: 'Blower Air-Skiff',
        short: 'AIR-SKIFF',
        desc: 'Twin-fan ducted air-skiff skimming over acid channels with a fast rail-repeater.',
      },
      leviathan: {
        name: 'Ironclad Juggernaut',
        short: 'IRONCLAD',
        desc: 'Unarmed Union command crawler. Allies within 15 tiles deal 30% more damage and take 25% less. Heavy repair drones fly 20% faster.',
      },
    }),
    powers: Object.freeze({
      recon_sweep: {
        name: 'Thermal Grid-Sweep',
        short: 'GRID-SWEEP',
        desc: 'Sweeps thermal & SAR radar telemetry across a 13-tile sector through Fog of War for 12s.',
      },
      emp_shockwave: {
        name: 'Arc-Furnace Surge',
        short: 'ARC SURGE',
        desc: 'Copper Arc-Pylon pulse dome: vaporizes swarms/missiles in flight and EMP-stuns hostile machines for 5s.',
      },
      catalyst_strike: {
        name: 'Orbital Slag-Hammer',
        short: 'SLAG HAMMR',
        desc: 'Drops an orbital kinetic slag-beam (800 AoE DMG) and seeds volatile Voltaic vents on impact.',
      },
    }),
    research: Object.freeze({
      upg_rad_shield: {
        name: 'Lead-Lined Jackets',
        short: 'LEAD-LINE',
        desc: 'Grants +75% Vitrix corrosion resistance to K-9 Strikers & Tread-Mule Salvos.',
      },
      upg_harv_boost: {
        name: 'Overclocked Ripper Jaws',
        short: 'RIPPER JAW',
        desc: '+35% gather speed and +15 cargo capacity on both Furnace Haulers and Magnet-Crawlers.',
      },
      upg_crystal_cracking: {
        name: 'Blast-Kiln Cracking',
        short: 'KILN CRACK',
        desc: '+25% Smelter Refinery VTX/s processing cap and +15% Crystal Purity (more Credits per raw Vitrix).',
      },
      upg_scrap_smelting: {
        name: 'Induction Blast-Smelting',
        short: 'IND SMELT',
        desc: '+25% Blast-Furnace Smelter Alloy/s processing cap and +15% Scrap Reclamation (more Alloy per raw Scrap).',
      },
      upg_logistics_net: {
        name: 'Union Conveyor Mesh',
        short: 'CONVEYOR',
        desc: '-35% Furnace Hauler & Magnet-Crawler unload time, +50% raw hopper cap, and +10% efficiency on 2nd–4th facilities.',
      },
      upg_armor_hp: {
        name: 'Rolled Blast-Plate',
        short: 'BLAST PLT',
        desc: 'Reinforces all friendly combat units with +20% maximum HP.',
      },
      upg_voltaic_ammo: {
        name: 'Depleted-Slag Shells',
        short: 'SLAG SHELL',
        desc: 'Infuses shells & lances with Vitrix slag charge: +25% weapon damage.',
      },
      upg_sensors: {
        name: 'Union Watch-Optics',
        short: 'WATCH OPT',
        desc: '+3 sight range on all units & buildings; -35% Thermal Grid-Sweep cooldown.',
      },
      upg_power_grid: {
        name: 'Superheated Boiler Grid',
        short: 'BOILER GRD',
        desc: '+30% Power output on Union Foundry-Yards & Blast-Stack Turbines, and +20% Furnace Lance-Tower fire rate.',
      },
      upg_sat_optics: {
        name: 'Starshield Fire-Control',
        short: 'STARSHIELD FC',
        desc: 'Starshield LEO targeting feed: +20% weapon range, +4 sight & faster Starshield orbital passes.',
      },
      upg_ai_telemetry: {
        name: 'Foundry Ballistic Core',
        short: 'BALLISTIC',
        desc: 'Predictive industrial fire-control: +20% fire rate & live targeting brackets on hostile contacts.',
      },
      upg_swarm_ai: {
        name: 'Autonomous Launch-Racks',
        short: 'AUTO-RACKS',
        desc: '+4 drone clusters per Hex-Cell Launch Citadel / Six-Cell Hive-Truck salvo, +30% swarm speed/splash, & -25% Arc-Furnace Surge cooldown.',
      },
      upg_wall_t2: {
        name: 'Reinforced Blast Walls',
        short: 'BLAST T2',
        desc: 'Upgrades all Blast Walls & Bastion Gun-Walls to Tier 2: +65% max HP, reactive armor (-18% all damage), +15% Bastion Gun-Wall damage & +1.0 range.',
      },
      upg_wall_t3: {
        name: 'Citadel Forged-Walls',
        short: 'FORGED T3',
        desc: 'Upgrades all Blast Walls & Bastion Gun-Walls to Tier 3 Citadel armor: +145% total HP, -28% incoming damage, +10 HP/s self-repair & +25% Bastion Gun-Wall firepower.',
      },
      upg_edict_overdrive: {
        name: 'Double-Shift Overdrive',
        short: 'DBL SHIFT',
        desc: 'Unlocks the Double-Shift Overdrive Edict (+20% unit speed, fire rate & foundry speed for 45s at -10% power efficiency; 90s cooldown).',
      },
      upg_edict_silent_grid: {
        name: 'Blackout Shift',
        short: 'BLACKOUT',
        desc: 'Unlocks the Blackout Shift Edict (-40% enemy detection radius & -25% Metallurgy Lab research VTX cost for 45s; 90s cooldown).',
      },
      upg_edict_scorched: {
        name: 'Meltdown Strike',
        short: 'MELTDOWN',
        desc: 'Unlocks the Meltdown Strike Edict (+25% siege & structural damage + volatile exploding wrecks for 45s; 90s cooldown).',
      },
    }),
    directives: Object.freeze({
      martial_overdrive: {
        name: 'Double-Shift Overdrive',
        short: 'DBL SHIFT',
        desc: '+20% Move Speed, +20% ROF & +20% Foundry Speed at -10% Grid Power efficiency for 45s.',
      },
      silent_grid: {
        name: 'Blackout Shift',
        short: 'BLACKOUT',
        desc: '-40% Enemy Detect Radius & -25% Research VTX Cost for 45s.',
      },
      scorched_earth: {
        name: 'Meltdown Strike',
        short: 'MELTDOWN',
        desc: '+25% Siege & Building Damage + Volatile Exploding Wrecks for 45s.',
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
        desc: 'Faceted command arcology. Supplies +40 Power, +500 VTX cap, +600 Alloy cap, +0.5 Alloy/s orbital tether, and projects a 22-tile grid zone. Upgradeable to Obsidian Monolith; pack into an Arcology Carrier [U].',
      },
      power: {
        name: 'Torus Prism-Cell',
        short: 'TORUS CELL',
        desc: 'Generates +100 Grid Power. Low power halves assembly & prism cadence.',
      },
      refinery: {
        name: 'Prism Siphon-Terminal',
        short: 'TERMINAL',
        desc: 'Refines raw Vitrix into Credits (20/s base, upgradable to T3, +1500 VTX cap). Includes 1 free Prism Siphon-Barge.',
      },
      silo: {
        name: 'Faceted Prism-Vault',
        short: 'PRISM VLT',
        desc: 'Adds +5000 VTX capacity (upgradable to +10000 at Tier 2). Unstable optical blast upon breach.',
      },
      extractor: {
        name: 'Molecular Reclaimer',
        short: 'RECLAIMER',
        desc: 'Smelts raw Scrap into Alloy (5/s base, upgradable to T3, +300 Alloy cap). Spare capacity smelts overflow VTX into Alloy (4 VTX : 1 Alloy, up to 1/s) while VTX storage is 90% full or more. Includes 1 free Lattice Reclaimer.',
      },
      alloysilo: {
        name: 'Cryo-Alloy Pods',
        short: 'ALLOY PODS',
        desc: 'Chilled obsidian alloy storage pods (+5000 Alloy capacity, upgradable to +10000 at Tier 2).',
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
        desc: 'Flight deck for gunships, interceptors and troop dropships.',
      },
      wall: {
        name: 'Prism Barrier',
        short: 'PRISM WALL',
        desc: 'Ceramic-obsidian energy barrier pylon. Resists light fire; links seamlessly and upgrades to Tempered Prism Barriers & Monolith Aegis-Barriers.',
      },
      wallgate: {
        name: 'Aegis Portal',
        short: 'AEGIS GATE',
        desc: 'Force-field portal gatehouse dropping barriers for allied forces while blocking hostiles. Click onto a Prism Barrier to convert.',
      },
      wallturret: {
        name: 'Pulse Wall-Node',
        short: 'PULSE WALL',
        desc: 'Long-range perimeter twin pulse-laser pod integrated into Prism Barriers. Links flush and scales with Barrier upgrades.',
      },
      turret: {
        name: 'Delta Rail-Sentry',
        short: 'RAIL SNTRY',
        desc: 'Faceted perimeter rail-sentry targeting ground and air vectors.',
      },
      sam: {
        name: 'Prism Vector-SAM',
        short: 'VECTOR SAM',
        desc: 'Optical tracking battery. Targets aircraft only.',
      },
      hive: {
        name: 'VLS Honeycomb Deck',
        short: 'VLS DECK',
        desc: 'Autonomous VLS micro-drone honeycomb (80-drone reserve) launching precision interceptor sorties.',
      },
      emptower: {
        name: 'Obsidian Halo-Pylon',
        short: 'HALO PYLON',
        desc: 'Phase-null microwave dome vaporizing swarms/missiles, EMP-stunning electronics, and unlocking Phase-Null Pulse [X].',
      },
      obelisk: {
        name: 'Split-Prism Spire',
        short: 'PRISM SPR',
        desc: 'Focused multi-facet beam spire splitting shots onto 2 secondary targets across open sightlines.',
      },
      artillery: {
        name: 'Refractor Mortar-Spire',
        short: 'MORTAR SPR',
        desc: 'Long-range resonant plasma-mortar spire (23.5 range, 6.0 min blind spot, ground-only). Lobs high-arc counter-battery plasma onto hostile siege and heavy armor formations.',
      },
      repairbay: {
        name: 'Magnetic Nano-Cradle',
        short: 'NANO CRDL',
        desc: 'Dispatches 6 nanite repair drones (44 HP/s each, costs Alloy) across your build zone to restore frames and barriers.',
      },
      radar: {
        name: 'Telemetry Needle-Spire',
        short: 'NEEDLE',
        desc: 'Orbital vector uplink unlocking Optical Refraction Scan [V], Mass-Driver Launchpad, VLS Honeycomb Deck, Obsidian Halo-Pylon, Shardspines & Prism Gyro-Nodes.',
      },
      launchpad: {
        name: 'Mass-Driver Launchpad',
        short: 'MASS-DRV',
        desc: 'Electromagnetic Mechazilla spaceport. Build a reusable Starship stack once, load 5 Starshield satellites per launch, catch both stages, and sweep FoW across 2 passes.',
      },
      tech: {
        name: 'Refraction Synthesis Lab',
        short: 'SYNTH LAB',
        desc: 'Tier-3 photonics nexus unlocking Cauterizer Hexes, Parabola Rail-Arcs, Spectre Rail-Prongs, Monolith Apex-Arcs & Orbital Prism-Arrays.',
      },
      superweapon: {
        name: 'Orbital Prism-Array',
        short: 'PRISM ARY',
        desc: 'Space-mirror array authorizing precision Solar Refraction Beam [C] strikes.',
      },
      geotap: {
        name: 'Thermal Optic-Tap',
        short: 'OPTIC TAP',
        desc: 'Precision geothermal optic-siphon producing +240 Power and trickle revenue.',
      },
      sleeper: {
        name: 'Cloaked Shard-Cache',
        short: 'SHARD TRAP',
        desc: 'Stealth subsurface node deploying hunter shards and static pulse when hostiles cross.',
      },
      relay_pylon: {
        name: 'Refraction Relay-Node',
        short: 'RELAY NODE',
        desc: 'Low-cost obsidian grid conduit extending build radius (+16 tiles) and linking perimeter turrets.',
      },
      aegis_dome: {
        name: 'Prism Lattice-Dome',
        short: 'LATTICE',
        desc: 'Projects a 14-tile refractive barrier dome (1150 barrier HP, regenerates 18/s) against bombardment.',
      },
      wonder: {
        name: 'Refraction Obelisk',
        short: 'OBELISK',
        desc: 'Monumental 3-stage obsidian spire (+1000 VTX/Alloy cap). Completing Stage 3 triggers Wonder Victory.',
      },
    }),
    units: Object.freeze({
      droid: {
        name: 'Shard Skimmer',
        short: 'SHARD',
        desc: 'Stealth faceted hover-blade frame gliding over water and acid channels to sweep light targets.',
      },
      rocket: {
        name: 'Vector Tripod',
        short: 'VECTOR POD',
        desc: 'Tri-leg articulated optical missile tripod locking armor and aerial contacts.',
      },
      engineer: {
        name: 'Prism Gyro-Node',
        short: 'GYRO-NODE',
        desc: 'Autonomous gyroscopic node. Repairs friendly structures with Alloy or hijacks enemy facilities.',
      },
      purge: {
        name: 'Cauterizer Hex',
        short: 'CAUTERIZER',
        desc: 'Vitrix-immune sterile beam-sweeper purging crystalline contagion zones.',
      },
      harvester: {
        name: 'Prism Siphon-Barge',
        short: 'SIPHON',
        desc: 'Streamlined Vitrix siphon-barge. Immune to corrosion; detonates if destroyed full.',
      },
      salvager: {
        name: 'Lattice Reclaimer',
        short: 'RECLAIMER',
        desc: 'Autonomous magnetic reclaimer hauling raw Scrap from scrap yards and wreckage back to Molecular Reclaimers.',
      },
      mcv: {
        name: 'Arcology Carrier',
        short: 'ARCOLOGY',
        desc: 'Heavy stealth expansion chassis. Deploy [U] on open 3×3 terrain into a Stealth Arcology.',
      },
      scout: {
        name: 'Refractor Delta-Bike',
        short: 'DELTA-BIKE',
        desc: 'Supersonic delta-wing recon bike capturing Salvage Relays and flanking supply lines.',
      },
      flamer: {
        name: 'Helio-Lance Striker',
        short: 'HELIO-LANC',
        desc: 'High-heat optical plasma striker melting infantry lines and fortified bunkers.',
      },
      tank: {
        name: 'Obsidian Wraith',
        short: 'WRAITH',
        desc: 'Agile low-observable prism battle tank firing splitting beams that refract onto 2 nearby targets.',
      },
      siege: {
        name: 'Parabola Rail-Arc',
        short: 'PARABOLA',
        desc: 'Fragile long-range parabolic rail-artillery with a close-range blind spot. Shatters fortifications across high ground when screened by escorts.',
      },
      gunship: {
        name: 'Mirage Wing-VTOL',
        short: 'MIRAGE',
        desc: 'Razor-winged VTOL strike craft bypassing terrain and acid channels to raid enemy collectors.',
      },
      interceptor: {
        name: 'Shardwing Fighter',
        short: 'SHARDWING',
        desc: 'Light delta-wing fighter. Long reach, thin armor. Targets aircraft only.',
      },
      dropship: {
        name: 'Veil Manta',
        short: 'MANTA',
        desc: 'Unarmed transport for 4 infantry. Loaded radius 48u. Refuels for 25s after landing. Passengers die in a crash.',
      },
      logistics: {
        name: 'Shardspine',
        short: 'SHARDSPINE',
        desc: 'Unarmed hover rig. Three armored Splinter drones seal cracks in allied units and drones with refracted light. Uses Alloy.',
      },
      swarmer: {
        name: 'Prism Flat-Deck',
        short: 'FLAT-DECK',
        desc: 'Stealth flat-deck drone carrier (120-drone reserve) launching high-speed prism sorties.',
      },
      empwalker: {
        name: 'Halo Null-Stalker',
        short: 'NULL-HALO',
        desc: 'Null-field strider vaporizing enemy drone clouds and scrambling targeting optics.',
      },
      railgun: {
        name: 'Spectre Rail-Prong',
        short: 'SPECTRE',
        desc: 'Long-range anti-armor maglev sniper firing refracting hypersonic bolts that split across armored formations (not a siege crusher).',
      },
      towrig: {
        name: 'Tractor Siphon-Rig',
        short: 'TRACTOR',
        desc: 'Field recovery rig siphoning Alloy from battlefield wrecks while nanite-repairing vehicles.',
      },
      skimmer: {
        name: 'Refraction Dart',
        short: 'REFRACT DT',
        desc: 'High-velocity delta hover-dart skimming acid water with splitting prism beams.',
      },
      leviathan: {
        name: 'Monolith Apex-Arc',
        short: 'APEX-ARC',
        desc: 'Unarmed obsidian command vessel. Allies within 15 tiles deal 30% more damage and take 25% less. Heavy repair drones fly 20% faster.',
      },
    }),
    powers: Object.freeze({
      recon_sweep: {
        name: 'Optical Refraction Scan',
        short: 'OPTIC SCAN',
        desc: 'Refracts SAR & thermal surveillance across a 13-tile sector through Fog of War for 12s.',
      },
      emp_shockwave: {
        name: 'Phase-Null Pulse',
        short: 'PHASE NULL',
        desc: 'Obsidian Halo-Pylon pulse dome: vaporizes incoming swarms/missiles and EMP-stuns machines for 5s.',
      },
      catalyst_strike: {
        name: 'Solar Refraction Beam',
        short: 'REFRACT BM',
        desc: 'Focuses a space-mirror Vitrix beam (800 AoE DMG) leaving active Voltaic vents.',
      },
    }),
    research: Object.freeze({
      upg_rad_shield: {
        name: 'Obsidian Dielectric Coat',
        short: 'DIELECTRIC',
        desc: 'Grants +75% Vitrix corrosion resistance to Shard Skimmers & Vector Tripods.',
      },
      upg_harv_boost: {
        name: 'High-Flux Siphon Coils',
        short: 'FLUX COILS',
        desc: '+35% gather speed and +15 cargo capacity on both Prism Siphon-Barges and Lattice Reclaimers.',
      },
      upg_crystal_cracking: {
        name: 'Harmonic Crystal Cleaving',
        short: 'CLEAVING',
        desc: '+25% Prism Siphon-Terminal VTX/s processing cap and +15% Crystal Purity (more Credits per raw Vitrix).',
      },
      upg_scrap_smelting: {
        name: 'Phase-Arc Reclamation',
        short: 'PHASE ARC',
        desc: '+25% Molecular Reclaimer Alloy/s processing cap and +15% Scrap Reclamation (more Alloy per raw Scrap).',
      },
      upg_logistics_net: {
        name: 'Photonic Transit Lattice',
        short: 'TRANSIT NT',
        desc: '-35% Prism Siphon-Barge & Lattice Reclaimer unload time, +50% raw hopper cap, and +10% efficiency on 2nd–4th facilities.',
      },
      upg_armor_hp: {
        name: 'Carbon-Ceramic Weave',
        short: 'CERAMIC',
        desc: 'Reinforces all friendly combat units with +20% maximum HP.',
      },
      upg_voltaic_ammo: {
        name: 'Voltaic Prism-Lenses',
        short: 'PRISM LENS',
        desc: 'Amplifies beams & rail bolts with Vitrix resonance: +25% weapon damage.',
      },
      upg_sensors: {
        name: 'Deep-Refraction Optics',
        short: 'DEEP OPTIC',
        desc: '+3 sight range on all units & buildings; -35% Optical Refraction Scan cooldown.',
      },
      upg_power_grid: {
        name: 'Harmonic Capacitor Mesh',
        short: 'HARMONIC',
        desc: '+30% Power output on Stealth Arcologies & Torus Prism-Cells, and +20% Split-Prism Spire fire rate.',
      },
      upg_sat_optics: {
        name: 'Starshield Prism-HUD',
        short: 'STARSHIELD HD',
        desc: 'Starshield optical uplink: +20% weapon range, +4 sight & faster Starshield orbital passes.',
      },
      upg_ai_telemetry: {
        name: 'Vector-Lock Telemetry',
        short: 'VECTOR-LCK',
        desc: 'Predictive ballistic vector telemetry: +20% fire rate & live targeting brackets.',
      },
      upg_swarm_ai: {
        name: 'Swarm Refraction-Net',
        short: 'SWARM NET',
        desc: '+4 drone clusters per VLS Honeycomb Deck / Prism Flat-Deck salvo, +30% swarm speed/splash, & -25% Phase-Null Pulse cooldown.',
      },
      upg_wall_t2: {
        name: 'Tempered Prism Barriers',
        short: 'PRISM T2',
        desc: 'Upgrades all Prism Barriers & Pulse Wall-Nodes to Tier 2: +65% max HP, reactive armor (-18% all damage), +15% Pulse Wall-Node damage & +1.0 range.',
      },
      upg_wall_t3: {
        name: 'Monolith Aegis-Barriers',
        short: 'MONOLITH 3',
        desc: 'Upgrades all Prism Barriers & Pulse Wall-Nodes to Tier 3 Monolith armor: +145% total HP, -28% incoming damage, +10 HP/s self-repair & +25% Pulse Wall-Node firepower.',
      },
      upg_edict_overdrive: {
        name: 'Velocity Protocol',
        short: 'VELOCITY',
        desc: 'Unlocks Velocity Protocol (+20% unit speed, fire rate & assembly speed for 45s at -10% power efficiency; 90s cooldown).',
      },
      upg_edict_silent_grid: {
        name: 'Refractive Cloak',
        short: 'CLOAK GRID',
        desc: 'Unlocks Refractive Cloak (-40% enemy detection radius & -25% Refraction Synthesis Lab research VTX cost for 45s; 90s cooldown).',
      },
      upg_edict_scorched: {
        name: 'Thermal Shatter',
        short: 'SHATTER',
        desc: 'Unlocks Thermal Shatter (+25% siege & structural damage + volatile exploding wrecks for 45s; 90s cooldown).',
      },
    }),
    directives: Object.freeze({
      martial_overdrive: {
        name: 'Velocity Protocol',
        short: 'VELOCITY',
        desc: '+20% Velocity, +20% ROF & +20% Assembly Speed at -10% Power efficiency for 45s.',
      },
      silent_grid: {
        name: 'Refractive Cloak',
        short: 'CLOAK GRID',
        desc: '-40% Enemy Detect Radius & -25% Research VTX Cost for 45s.',
      },
      scorched_earth: {
        name: 'Thermal Shatter',
        short: 'SHATTER',
        desc: '+25% Siege & Building Damage + Volatile Shatter Wrecks for 45s.',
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
        desc: 'Living hive core. Supplies +40 Power, +500 VTX cap, +600 Alloy cap, +0.5 Alloy/s metabolic feed, and projects a 22-tile mycelial zone. Evolves to Apex Over-Hive; uproot into a Brood Matriarch [U].',
      },
      power: {
        name: 'Vitrix Bio-Sac',
        short: 'BIO-SAC',
        desc: 'Generates +100 Bio-Grid Power. Power deficit slows brood gestation & spire fire.',
      },
      refinery: {
        name: 'Vitrix Assimilator',
        short: 'ASSIMILATR',
        desc: 'Digests raw Vitrix into Credits (20/s base, upgradable to T3, +1500 VTX cap). Includes 1 free Myriapod Grazer.',
      },
      silo: {
        name: 'Nutrient Cyst-Cluster',
        short: 'CYST POD',
        desc: 'Stores +5000 VTX reserves (upgradable to +10000 at Tier 2). Ruptures in a toxic Vitrix burst if slain.',
      },
      extractor: {
        name: 'Slag-Siphon Maw',
        short: 'SIPHON MAW',
        desc: 'Digests raw Scrap into Alloy (5/s base, upgradable to T3, +300 Alloy cap). Spare capacity smelts overflow VTX into Alloy (4 VTX : 1 Alloy, up to 1/s) while VTX storage is 90% full or more. Includes 1 free Carrion Scarab.',
      },
      alloysilo: {
        name: 'Calcification Cistern',
        short: 'CISTERN',
        desc: 'Dense chitinous mineral vat adding +5000 Alloy storage capacity (upgradable to +10000 at Tier 2).',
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
        desc: 'Flight deck for gunships, interceptors and troop dropships.',
      },
      wall: {
        name: 'Carapace Rampart',
        short: 'RAMPART',
        desc: 'Bio-armored chitinous ridge with Vitrix spines (+6 HP/s self-regen). Links seamlessly and evolves into Spined Carapace Ramparts & Living Titan-Ramparts.',
      },
      wallgate: {
        name: 'Carapace Maw-Gate',
        short: 'MAW GATE',
        desc: 'Living chitin gatehouse (+6 HP/s regen) parting for brood creatures and grazers while sealing out foes. Click onto a Carapace Rampart to convert.',
      },
      wallturret: {
        name: 'Spine Wall-Nest',
        short: 'SPINE WALL',
        desc: 'Long-range regenerating perimeter bio-plasma dart nest integrated directly into Carapace Ramparts.',
      },
      turret: {
        name: 'Beetle Plasma-Nest',
        short: 'PLASMA NST',
        desc: 'Chitinous defensive node spitting high-velocity plasma barbs at ground and air threats.',
      },
      sam: {
        name: 'Spore-Flak Nest',
        short: 'SPORE NEST',
        desc: 'Seeker spores hunt aircraft only.',
      },
      hive: {
        name: 'Brood-Mound Hive',
        short: 'BROOD MND',
        desc: 'Living VLS locust-pod spire (110-locust reserve) rapidly regenerating returning winged swarmers.',
      },
      emptower: {
        name: 'Bio-Conduit Spire',
        short: 'CONDUIT',
        desc: 'Nerve-arc spire unleashing bio-static shockwaves that vaporize micro-swarms, stun machines, and unlock Bio-Static Shockwave [X].',
      },
      obelisk: {
        name: 'Four-Fang Crystal Spire',
        short: 'FANG SPIRE',
        desc: 'Resonant crystalline spire channeling corrosive Vitrix lances that strip enemy armor.',
      },
      artillery: {
        name: 'Bile-Lobber Cyst',
        short: 'BILE CYST',
        desc: 'Long-range organic counter-battery mortar cyst (23.5 range, 6.0 min blind spot, ground-only). Arcs pressurized caustic bile onto distant siege walkers and armored pushes.',
      },
      repairbay: {
        name: 'Symbiont Mend-Cradle',
        short: 'MEND CRDL',
        desc: 'Releases 6 symbiont mend-drones (44 HP/s each, costs Alloy) to knit damaged beasts, Ramparts, and bio-structures.',
      },
      radar: {
        name: 'Neural Cortex-Spire',
        short: 'CORTEX',
        desc: 'Telepathic sensory spire unlocking Pheromone Echolocation [V], Spore-Thruster Cradle, Brood-Mound Hive, Bio-Conduit Spire, Goreweavers & Weaver Mites.',
      },
      launchpad: {
        name: 'Spore-Thruster Cradle',
        short: 'ORBIT CRDL',
        desc: 'Organic bio-spire launchpad. Grow a reusable Starship stack once, load 5 Starshield satellites per launch, catch both stages in its pincers, and sweep FoW across 2 passes.',
      },
      tech: {
        name: 'Synapse Cathedral',
        short: 'SYNAPSE',
        desc: 'Tier-3 neural evolution nexus unlocking Bile Ravagers, Spore-Mortar Arachnids, Maw-Titans, Sovereign Hive-Titans & Catalyst Hive-Cathedral.',
      },
      superweapon: {
        name: 'Catalyst Hive-Cathedral',
        short: 'CATALYST',
        desc: 'Apex Vitrix resonance spire authorizing orbital Vitrix Spore-Cataclysm [C] blooms.',
      },
      geotap: {
        name: 'Geothermal Root-Tap',
        short: 'ROOT-TAP',
        desc: 'Mycelial taproot drawing +240 Power and metabolic trickle VTX from deep geothermal vents.',
      },
      sleeper: {
        name: 'Burrowed Ambush-Cyst',
        short: 'AMBUSH CST',
        desc: 'Cloaked subterranean cyst with extended 10.5-tile ambush reach erupting in acid-spores on hostile proximity.',
      },
      relay_pylon: {
        name: 'Mycelial Node-Spire',
        short: 'NODE-SPIRE',
        desc: 'Bioluminescent synapse relay extending mycelial creep influence (+14 tiles) and linking hive defenses.',
      },
      aegis_dome: {
        name: 'Spore-Canopy Membrane',
        short: 'CANOPY',
        desc: 'Projects a 12-tile bio-shield membrane (1400 barrier HP, regenerates 22/s) absorbing bombardment and orbital fire.',
      },
      wonder: {
        name: 'Apex Brood-Spire',
        short: 'APEX SPIRE',
        desc: 'Monumental 3-stage Hive-Spire (+1000 VTX/Alloy cap). Completing Stage 3 triggers global Covenant Ascendance.',
      },
    }),
    units: Object.freeze({
      droid: {
        name: 'Mantis Stalker',
        short: 'MANTIS',
        desc: 'Six-legged chitinous hunter leaping across crystal fields on rapid bio-carbine strikes.',
      },
      rocket: {
        name: 'Stinger Scorpid',
        short: 'SCORPID',
        desc: 'Spined arachnid bio-artillery launching piercing bio-darts at armor and flyers.',
      },
      engineer: {
        name: 'Weaver Mite',
        short: 'WEAVER',
        desc: 'Symbiotic mite. Uses Alloy to mend friendly bio-structures or infests enemy facilities.',
      },
      purge: {
        name: 'Bile Ravager',
        short: 'RAVAGER',
        desc: 'Caustic acid-sprayer bio-form immune to Vitrix fields; coats targets in armor-melting corrosion.',
      },
      harvester: {
        name: 'Myriapod Grazer',
        short: 'GRAZER',
        desc: 'Segmented Vitrix-grazing beast. Immune to radiation; bursts violently if killed laden.',
      },
      salvager: {
        name: 'Carrion Scarab',
        short: 'SCARAB',
        desc: 'Scavenger beetle collecting raw Scrap from scrap yards and wreckage for Slag-Siphon Maws.',
      },
      mcv: {
        name: 'Brood Matriarch',
        short: 'MATRIARCH',
        desc: 'Colossal hive queen carrier. Root [U] on clear 3×3 ground to blossom into a Brood Nexus.',
      },
      scout: {
        name: 'Locust Skimmer',
        short: 'LOCUST',
        desc: 'Whip-fast winged carapace scout seizing Salvage Relays and harassing workers.',
      },
      flamer: {
        name: 'Acid-Belcher',
        short: 'BELCHER',
        desc: 'Long-reach bio-siege beetle spewing heavy corrosive bile (+3 corrosion stacks) over squads and fortifications.',
      },
      tank: {
        name: 'Karkinos Crusher',
        short: 'KARKINOS',
        desc: 'Heavily armored crab-juggernaut whose plasma bolts ignite Voltaic veins.',
      },
      siege: {
        name: 'Spore-Mortar Arachnid',
        short: 'ARACHNID',
        desc: 'Fragile long-range siege arachnid with a close-range blind spot. Lobs corrosive spore-mortars into enemy citadels from behind brood escorts.',
      },
      gunship: {
        name: 'Venom-Wasp',
        short: 'VENOM-WASP',
        desc: 'Bio-organic winged flyer soaring over cliffs and acid channels with corrosive venom barbs.',
      },
      interceptor: {
        name: 'Needlewing Hunter',
        short: 'NEEDLEWING',
        desc: 'Swift hunter with corrosive barbs. Targets aircraft only.',
      },
      dropship: {
        name: 'Brood Beetle',
        short: 'BEETLE',
        desc: 'Unarmed transport for 4 infantry. Loaded radius 48u. Refuels for 25s after landing. Passengers die in a crash.',
      },
      logistics: {
        name: 'Goreweaver',
        short: 'GOREWEAVER',
        desc: 'Unarmed six-legged symbiont. Three armored Marrow Tick drones seal damage to allied units and drones with resin. Uses Alloy.',
      },
      swarmer: {
        name: 'Brood-Mother Carrier',
        short: 'BROOD-MTHR',
        desc: 'Living 160-locust brood vessel launching returning corrosive sorties that rapidly replenish.',
      },
      empwalker: {
        name: 'Synapse Arc-Strider',
        short: 'SYNAPSE',
        desc: 'Bio-static strider frying enemy micro-swarms in mid-air and paralyzing mechanical targets.',
      },
      railgun: {
        name: 'Maw-Titan',
        short: 'MAW-TITAN',
        desc: 'Long-range anti-armor crystalline bio-sniper projecting hypersonic Vitrix spikes through heavy hulls (specialist tank hunter, not a base crusher).',
      },
      towrig: {
        name: 'Graft-Beetle',
        short: 'GRAFT-BTL',
        desc: 'Symbiont recovery beetle towing wrecks into Alloy and knitting friendly carapace.',
      },
      skimmer: {
        name: 'Acid-Strider',
        short: 'STRIDER',
        desc: 'Fleet chitin hover-strider skimming acid basins with twin bio-rail barbs.',
      },
      leviathan: {
        name: 'Sovereign Hive-Titan',
        short: 'HIVE-TITAN',
        desc: 'Unarmed command organism. Allies within 15 tiles deal 30% more damage and take 25% less. Heavy repair drones fly 20% faster.',
      },
    }),
    powers: Object.freeze({
      recon_sweep: {
        name: 'Pheromone Echolocation',
        short: 'BROOD PING',
        desc: 'Sweeps heightened neural echolocation across a 13-tile sector through Fog of War for 12s.',
      },
      emp_shockwave: {
        name: 'Bio-Static Shockwave',
        short: 'BIO-STATIC',
        desc: 'Bio-Conduit Spire arc dome: vaporizes swarms/missiles mid-flight and paralyzes machines for 5s.',
      },
      catalyst_strike: {
        name: 'Vitrix Spore-Cataclysm',
        short: 'CATACLYSM',
        desc: 'Drops an orbital Vitrix bloom (800 AoE DMG) and seeds fresh Voltaic crystal vents.',
      },
    }),
    research: Object.freeze({
      upg_rad_shield: {
        name: 'Hardened Cuticle',
        short: 'CUTICLE',
        desc: 'Hardens bio-cuticle for +15% damage resistance while standing on Vitrix roots and crystal fields.',
      },
      upg_harv_boost: {
        name: 'Ravenous Mandibles',
        short: 'MANDIBLES',
        desc: '+35% gather speed and +15 cargo capacity on both Myriapod Grazers and Carrion Scarabs.',
      },
      upg_crystal_cracking: {
        name: 'Enzymatic Crystal Lysing',
        short: 'BIO-LYSING',
        desc: '+25% Vitrix Assimilator VTX/s processing cap and +15% Crystal Purity (more Credits per raw Vitrix).',
      },
      upg_scrap_smelting: {
        name: 'Acidic Slag Digestion',
        short: 'SLAG ACID',
        desc: '+25% Slag-Siphon Maw Alloy/s processing cap and +15% Scrap Reclamation (more Alloy per raw Scrap).',
      },
      upg_logistics_net: {
        name: 'Mycelial Vascular Web',
        short: 'VASCULAR',
        desc: '-35% Myriapod Grazer & Carrion Scarab unload time, +50% raw hopper cap, and +10% efficiency on 2nd–4th facilities.',
      },
      upg_armor_hp: {
        name: 'Calcified Chitin-Weave',
        short: 'CALCIFIED',
        desc: 'Hardens all brood forms with +20% maximum HP.',
      },
      upg_voltaic_ammo: {
        name: 'Venom-Charged Barbs',
        short: 'VENOM BARB',
        desc: 'Saturates bio-barbs & lances with Voltaic venom: +25% weapon damage.',
      },
      upg_sensors: {
        name: 'Compound-Eye Synapses',
        short: 'CMPND EYE',
        desc: '+3 sight range on all organisms & hives; -35% Pheromone Echolocation cooldown.',
      },
      upg_power_grid: {
        name: 'Pulsing Bio-Capacitors',
        short: 'BIO-CAP',
        desc: '+30% Power output on Brood Nexuses & Vitrix Bio-Sacs, and +20% Four-Fang Crystal Spire fire rate.',
      },
      upg_sat_optics: {
        name: 'Starshield Hive-Sight',
        short: 'STARSHIELD HS',
        desc: 'Starshield orbital brood-link: +20% attack range, +4 sight & faster Starshield orbital passes.',
      },
      upg_ai_telemetry: {
        name: 'Hive-Mind Predation',
        short: 'PREDATION',
        desc: 'Telepathic pack coordination: +20% attack rate & live prey targeting brackets.',
      },
      upg_swarm_ai: {
        name: 'Frenzied Brood-Instinct',
        short: 'FRENZY',
        desc: '+4 locust clusters per Brood-Mound Hive / Brood-Mother Carrier salvo, +30% swarm speed/splash, & -25% Bio-Static Shockwave cooldown.',
      },
      upg_wall_t2: {
        name: 'Spined Carapace Ramparts',
        short: 'CARAPACE 2',
        desc: 'Upgrades all Carapace Ramparts & Spine Wall-Nests to Tier 2: +65% max HP, reactive armor (-18% all damage), +15% Spine Wall-Nest damage & +1.0 range.',
      },
      upg_wall_t3: {
        name: 'Living Titan-Ramparts',
        short: 'TITAN T3',
        desc: 'Upgrades all Carapace Ramparts & Spine Wall-Nests to Tier 3 Titan carapace: +145% total HP, -28% incoming damage, +10 HP/s self-repair & +25% Spine Wall-Nest firepower.',
      },
      upg_edict_overdrive: {
        name: 'Swarm Frenzy',
        short: 'FRENZY',
        desc: 'Unlocks the Swarm Frenzy Hive Instinct (+20% speed, attack rate & gestation speed for 45s at -10% metabolic power; 90s cooldown).',
      },
      upg_edict_silent_grid: {
        name: 'Spore-Mist Veil',
        short: 'SPORE VEIL',
        desc: 'Unlocks Spore-Mist Veil (-40% enemy detection radius & -25% Synapse Cathedral evolution VTX cost for 45s; 90s cooldown).',
      },
      upg_edict_scorched: {
        name: 'Volatile Spore-Burst',
        short: 'SPORE BRST',
        desc: 'Unlocks Volatile Spore-Burst (+25% siege & structural damage + exploding brood wrecks for 45s; 90s cooldown).',
      },
    }),
    directives: Object.freeze({
      martial_overdrive: {
        name: 'Swarm Frenzy',
        short: 'FRENZY',
        desc: '+20% Brood Speed, +20% Attack Rate & +20% Gestation Speed at -10% Bio-Power for 45s.',
      },
      silent_grid: {
        name: 'Spore-Mist Veil',
        short: 'SPORE VEIL',
        desc: '-40% Enemy Detect Radius & -25% Evolution VTX Cost for 45s.',
      },
      scorched_earth: {
        name: 'Volatile Spore-Burst',
        short: 'SPORE BRST',
        desc: '+25% Siege & Building Damage + Volatile Spore-Burst Wrecks for 45s.',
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
        desc: 'Directorate command atrium (+15% grid power & reinforced shields). Supplies +40 Power, storage, +0.5 Alloy/s orbital drop, and 22-tile influence. Pack into an Executive Charter-Rig [U].',
      },
      power: {
        name: 'Helios Micro-Reactor',
        short: 'REACTOR',
        desc: 'Clean orbital micro-fusion cell generating +100 base Grid Power (+15% Aurelia bonus).',
      },
      refinery: {
        name: 'Orbital Assay Refinery',
        short: 'ASSAY',
        desc: 'Refines raw Vitrix into Credits (20/s base, upgradable to T3, +1500 VTX cap) with 1 complimentary Auric Assay-Rig.',
      },
      silo: {
        name: 'Cryo-Crystal Vault',
        short: 'CRYO VAULT',
        desc: 'Climate-locked Vitrix reserve cylinder (+5000 VTX cap, upgradable to +10000 at Tier 2). Volatile if breached.',
      },
      extractor: {
        name: 'Matter Reclaimer',
        short: 'M-RECLAIM',
        desc: 'Smelts raw Scrap into Alloy (5/s base, upgradable to T3, +300 Alloy cap). Spare capacity smelts overflow VTX into Alloy (4 VTX : 1 Alloy, up to 1/s) while VTX storage is 90% full or more. Includes 1 free Asset Liquidator.',
      },
      alloysilo: {
        name: 'Bullion Depository',
        short: 'BULLION',
        desc: 'Gilded corporate bullion vault adding +5000 Alloy capacity (upgradable to +10000 at Tier 2).',
      },
      droidbay: {
        name: 'Security Chassis Bay',
        short: 'SEC BAY',
        desc: 'Automated chassis line commissioning Vanguard Enforcers, Lance Fusiliers, Hostile Auditors, and Compliance Sterilizers.',
      },
      factory: {
        name: 'Hovercraft Works',
        short: 'HOVERWKS',
        desc: 'Zero-friction assembly works fabricating Auric Assay-Rigs, Asset Liquidators, Executive Charter-Rigs, Outrider Coupes, Solaris Sweepers, Centurion Hover-Tanks, Archon Siege-Walkers, Regent Drone-Barges, Nullifier Arbitrators, Hyperion Mag-Rails, Claims Recovery-Rigs, Valkyrie Skimmers, Praetors & Sovereign Dreadnoughts.',
      },
      helipad: {
        name: 'Stratolifter Deck',
        short: 'STRATODECK',
        desc: 'Flight deck for gunships, interceptors and troop dropships.',
      },
      wall: {
        name: 'Aegis Perimeter Barrier',
        short: 'BARRIER',
        desc: 'White ceramic-titanium barrier with gold trim. Links seamlessly and upgrades to Aegis Alloy Barriers & Sovereign Aegis-Walls.',
      },
      wallgate: {
        name: 'Vector Gatehouse',
        short: 'V-GATE',
        desc: 'Automated photonic pass-through gatehouse for Directorate convoys. Click onto an Aegis Perimeter Barrier to convert.',
      },
      wallturret: {
        name: 'Rail-Bastion Node',
        short: 'R-NODE',
        desc: 'Long-range perimeter rail-repeater bastion mounted directly atop Aegis barrier segments.',
      },
      turret: {
        name: 'Sentry Rail-Pod',
        short: 'SENTRY',
        desc: 'Precision twin-rail perimeter pod targeting ground and air raiders.',
      },
      sam: {
        name: 'Skyguard Lance Battery',
        short: 'SKYGUARD',
        desc: 'Long-range lances target aircraft only.',
      },
      hive: {
        name: 'Swarm Intercept Nest',
        short: 'INTERCEPT',
        desc: 'Automated micro-drone interceptor silo (80-drone reserve) launching agile sortie swarms.',
      },
      emptower: {
        name: 'Ion Suppression Obelisk',
        short: 'ION SPIRE',
        desc: 'High-output ion suppression pylon neutralizing incoming swarms/missiles, EMP-stunning machines, and unlocking Executive Ion Lockout [X].',
      },
      obelisk: {
        name: 'Solaris Beam Tower',
        short: 'SOLARIS',
        desc: 'Precision Solaris focal tower (14.5 range) firing concentrated energy beams at encroaching armor.',
      },
      artillery: {
        name: 'Mass-Driver Bastion',
        short: 'MASS-DRVR',
        desc: 'Long-range electromagnetic counter-battery cannon (23.5 range, 6.0 min blind spot, ground-only). Shells approaching siege walkers and heavy armor well beyond front-line walls.',
      },
      repairbay: {
        name: 'Nanite Dockyard',
        short: 'NANODOCK',
        desc: 'Dispatches 6 gold-trimmed nanite repair drones (44 HP/s each, costs Alloy) across the base perimeter.',
      },
      radar: {
        name: 'Orbital Telemetry Spire',
        short: 'TELEMETRY',
        desc: 'Orbital satellite telemetry spire unlocking LEO Compliance Sweep [V], Orbital Starshield Port, Swarm Intercept Nest, Ion Suppression Obelisk, Praetors & Hostile Auditors.',
      },
      launchpad: {
        name: 'Orbital Starshield Port',
        short: 'STAR PORT',
        desc: 'Premium Mechazilla spaceport. Build a reusable Starship stack once, load 5 Starshield satellites per launch, catch both stages, and sweep FoW across 2 passes.',
      },
      tech: {
        name: 'Executive R&D Nexus',
        short: 'R&D NEXUS',
        desc: 'Tier-3 corporate R&D nexus unlocking Compliance Sterilizers, Hyperion Mag-Rails, Sovereign Dreadnoughts, Celestial Aegis Projectors, and Sovereign Spires.',
      },
      superweapon: {
        name: 'Orbital Lance Uplink',
        short: 'ORBITAL',
        desc: 'Orbital kinetic lance uplink authorizing precision Orbital Lance Liquidations [C].',
      },
      geotap: {
        name: 'Thermal Siphon Rig',
        short: 'SIPHON',
        desc: 'Corporate thermal siphon tapping deep geothermal vents for +240 Power and trickle revenue.',
      },
      sleeper: {
        name: 'Sub-Floor Rail Ambush',
        short: 'AMBUSH',
        desc: 'Cloaked subterranean rail ambush pod that erupts when unauthorized hostiles close in.',
      },
      relay_pylon: {
        name: 'Luminal Grid Beacon',
        short: 'BEACON',
        desc: 'Sleek luminescent grid relay extending build radius (+14 tiles) and boosting adjacent defenses.',
      },
      aegis_dome: {
        name: 'Celestial Aegis Projector',
        short: 'AEGIS',
        desc: "Projects a 14-tile hexagonal energy barrier (1800 base HP + 15% Aurelia capacity, 30/s regen) and recharges allied units' personal shields (+12/s).",
      },
      wonder: {
        name: 'Sovereign Spire',
        short: 'SPIRE',
        desc: 'Gilded 3-stage orbital obelisk centerpiece (+1000 VTX/Alloy cap) radiating Directorate hegemony and triggering Wonder Victory.',
      },
    }),
    units: Object.freeze({
      droid: {
        name: 'Vanguard Enforcer',
        short: 'VANGUARD',
        desc: 'Fast corporate security trooper equipped with a precision pulse carbine.',
      },
      rocket: {
        name: 'Lance Fusilier',
        short: 'LANCE',
        desc: 'Guided micro-lance anti-armor and anti-air Directorate specialist.',
      },
      engineer: {
        name: 'Hostile Auditor',
        short: 'AUDITOR',
        desc: 'Field systems auditor. Repairs friendly structures with Alloy or seizes enemy assets.',
      },
      purge: {
        name: 'Compliance Sterilizer',
        short: 'STERILIZER',
        desc: 'Rad-sealed plasma sterilizer 100% immune to Vitrix field corrosion.',
      },
      harvester: {
        name: 'Auric Assay-Rig',
        short: 'AURIC RIG',
        desc: 'Hover-capable Auric Vitrix collector gliding over water and acid channels. Detonates if lost loaded.',
      },
      salvager: {
        name: 'Asset Liquidator',
        short: 'LIQUIDATOR',
        desc: 'Autonomous Directorate scrap liquidator gathering raw Scrap from scrap yards and wreckage for Matter Reclaimers.',
      },
      mcv: {
        name: 'Executive Charter-Rig',
        short: 'CHARTER',
        desc: 'Mobile command chassis that unfolds [U] on 3×3 terrain into a Directorate Citadel.',
      },
      scout: {
        name: 'Outrider Coupe',
        short: 'OUTRIDER',
        desc: 'Hover-capable luxury reconnaissance interceptor skimming water to capture Salvage Relays rapidly.',
      },
      flamer: {
        name: 'Solaris Sweeper',
        short: 'SWEEPER',
        desc: 'Close-range thermal plasma sweeper built to clear entrenched squads and fortifications.',
      },
      tank: {
        name: 'Centurion Hover-Tank',
        short: 'CENTURION',
        desc: 'Streamlined hover-tank gliding over water and firing on the move with heavy rail-shell punch.',
      },
      siege: {
        name: 'Archon Siege-Walker',
        short: 'ARCHON',
        desc: 'Fragile long-range Archon artillery walker with a close-range blind spot. Delivers high-arc structural bombardment behind armored escorts.',
      },
      gunship: {
        name: 'Seraph Gunship',
        short: 'SERAPH',
        desc: 'Agile Seraph VTOL strike craft bypassing cliffs and acid channels.',
      },
      interceptor: {
        name: 'Sunbird Interceptor',
        short: 'SUNBIRD',
        desc: 'Fastest interceptor in the fleet. Tight bursts target aircraft only.',
      },
      dropship: {
        name: 'Halo Barge',
        short: 'BARGE',
        desc: 'Unarmed transport for 4 infantry. Loaded radius 48u. Refuels for 25s after landing. Passengers die in a crash.',
      },
      logistics: {
        name: 'Praetor',
        short: 'PRAETOR',
        desc: 'Unarmed hover platform. Three armored Lictor drones press new armor onto allied units and drones. Uses Alloy.',
      },
      swarmer: {
        name: 'Regent Drone-Barge',
        short: 'REGENT',
        desc: 'Mobile micro-drone escort carrier (120-drone reserve) deploying returning hunter sorties.',
      },
      empwalker: {
        name: 'Nullifier Arbitrator',
        short: 'NULLIFIER',
        desc: 'Arbitrator disruption strider disabling enemy electronics and intercepting swarms.',
      },
      railgun: {
        name: 'Hyperion Mag-Rail',
        short: 'HYPERION',
        desc: 'Long-range anti-armor hover-sniper delivering hypersonic tungsten bolts through heavy vehicles (specialized tank destroyer, not a base crusher).',
      },
      towrig: {
        name: 'Claims Recovery-Rig',
        short: 'RECOVERY',
        desc: 'Armored recovery hauler equipped with magnetic salvage tether and nanite field crane.',
      },
      skimmer: {
        name: 'Valkyrie Skimmer',
        short: 'VALKYRIE',
        desc: 'Signature Aurelia hover-skimmer gliding over water and firing twin rail lances on the move.',
      },
      leviathan: {
        name: 'Sovereign Dreadnought',
        short: 'SOVEREIGN',
        desc: 'Unarmed orbital command ship. Allies within 15 tiles deal 30% more damage and take 25% less. Heavy repair drones fly 20% faster.',
      },
    }),
    powers: Object.freeze({
      recon_sweep: {
        name: 'LEO Compliance Sweep',
        short: 'LEO SWEEP',
        desc: 'Deploys high-resolution LEO thermal/SAR reconnaissance across a 13-tile sector for 12s.',
      },
      emp_shockwave: {
        name: 'Executive Ion Lockout',
        short: 'ION LOCK',
        desc: 'Ion Suppression Obelisk pulse dome: vaporizes swarms/missiles and EMP-stuns hostile assets for 5s.',
      },
      catalyst_strike: {
        name: 'Orbital Lance Liquidation',
        short: 'LANCE STRK',
        desc: 'Fires an orbital Vitrix lance strike (800 AoE DMG) and seeds volatile Voltaic vents.',
      },
    }),
    research: Object.freeze({
      upg_rad_shield: {
        name: 'Executive Haz-Seals',
        short: 'HAZ-SEALS',
        desc: 'Grants +75% Vitrix corrosion resistance to Vanguard Enforcers & Lance Fusiliers.',
      },
      upg_harv_boost: {
        name: 'High-Yield Assay Drives',
        short: 'ASSAY DRV',
        desc: '+35% gather speed and +15 cargo capacity on both Auric Assay-Rigs and Asset Liquidators.',
      },
      upg_crystal_cracking: {
        name: 'Centrifugal Assay Cracking',
        short: 'CENTRIFUGE',
        desc: '+25% Orbital Assay Refinery VTX/s processing cap and +15% Crystal Purity (more Credits per raw Vitrix).',
      },
      upg_scrap_smelting: {
        name: 'Arc-Plasma Bullionizing',
        short: 'BULLIONIZE',
        desc: '+25% Matter Reclaimer Alloy/s processing cap and +15% Scrap Reclamation (more Alloy per raw Scrap).',
      },
      upg_logistics_net: {
        name: 'Executive Supply Mesh',
        short: 'SUPPLY NET',
        desc: '-35% Auric Assay-Rig & Asset Liquidator unload time, +50% raw hopper cap, and +10% efficiency on 2nd–4th facilities.',
      },
      upg_armor_hp: {
        name: 'Gilded Composite Hulls',
        short: 'COMPOSITE',
        desc: 'Reinforces all Directorate forces with +20% maximum HP.',
      },
      upg_voltaic_ammo: {
        name: 'Tungsten-Vitrix Rounds',
        short: 'VTX ROUNDS',
        desc: 'Infuses precision munitions & beams with Vitrix charge: +25% weapon damage.',
      },
      upg_sensors: {
        name: 'Executive Threat-Optics',
        short: 'THREAT OPT',
        desc: '+3 sight range on all units & facilities; -35% LEO Compliance Sweep cooldown.',
      },
      upg_power_grid: {
        name: 'Helios Surplus Grid',
        short: 'HELIOS GRD',
        desc: '+30% Power output on Directorate Citadels & Helios Micro-Reactors, and +20% Solaris Beam Tower fire rate.',
      },
      upg_sat_optics: {
        name: 'Starshield Executive-Link',
        short: 'STARSHIELD EX',
        desc: 'Starshield corporate visor feed: +20% weapon range, +4 sight & faster Starshield orbital passes.',
      },
      upg_ai_telemetry: {
        name: 'Predictive Audit Mesh',
        short: 'AUDIT MESH',
        desc: 'Automated risk telemetry: +20% fire rate & live targeting brackets on hostile assets.',
      },
      upg_swarm_ai: {
        name: 'Interceptor Fleet AI',
        short: 'FLEET AI',
        desc: '+4 drone clusters per Swarm Intercept Nest / Regent Drone-Barge salvo, +30% swarm speed/splash, & -25% Executive Ion Lockout cooldown.',
      },
      upg_wall_t2: {
        name: 'Aegis Alloy Barriers',
        short: 'AEGIS T2',
        desc: 'Upgrades all Aegis Perimeter Barriers & Rail-Bastion Nodes to Tier 2: +65% max HP, reactive armor (-18% all damage), +15% Rail-Bastion Node damage & +1.0 range.',
      },
      upg_wall_t3: {
        name: 'Sovereign Aegis-Walls',
        short: 'SOVEREIGN3',
        desc: 'Upgrades all Aegis Perimeter Barriers & Rail-Bastion Nodes to Tier 3 Sovereign armor: +145% total HP, -28% incoming damage, +10 HP/s self-repair & +25% Rail-Bastion Node firepower.',
      },
      upg_edict_overdrive: {
        name: 'Quarterly Crunch Mandate',
        short: 'CRUNCH',
        desc: 'Unlocks Quarterly Crunch Mandate (+20% unit speed, fire rate & assembly speed for 45s at -10% power efficiency; 90s cooldown).',
      },
      upg_edict_silent_grid: {
        name: 'Off-Books NDA Protocol',
        short: 'NDA CLOAK',
        desc: 'Unlocks Off-Books NDA Protocol (-40% enemy detection radius & -25% Executive R&D Nexus research VTX cost for 45s; 90s cooldown).',
      },
      upg_edict_scorched: {
        name: 'Hostile Liquidation',
        short: 'LIQUIDATE',
        desc: 'Unlocks Hostile Liquidation (+25% siege & structural damage + volatile exploding wrecks for 45s; 90s cooldown).',
      },
    }),
    directives: Object.freeze({
      martial_overdrive: {
        name: 'Quarterly Crunch Mandate',
        short: 'CRUNCH',
        desc: '+20% Fleet Speed, +20% ROF & +20% Assembly Speed at -10% Power efficiency for 45s.',
      },
      silent_grid: {
        name: 'Off-Books NDA Protocol',
        short: 'NDA CLOAK',
        desc: '-40% Enemy Detect Radius & -25% R&D VTX Cost for 45s.',
      },
      scorched_earth: {
        name: 'Hostile Liquidation',
        short: 'LIQUIDATE',
        desc: '+25% Siege & Building Damage + Volatile Liquidated Wrecks for 45s.',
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
        desc: 'Welded convoy command hub. Supplies +40 Power, +500 VTX cap, +600 Alloy cap, +0.5 Alloy/s trickle, and 22-tile influence. Pack into a Nomad Land-Train [U].',
      },
      power: {
        name: 'Diesel Dynamo Stack',
        short: 'DYNAMO',
        desc: 'Generates +100 Grid Power. Low power halves garage build & turret fire speed.',
      },
      refinery: {
        name: 'Slag & Ore Crusher',
        short: 'CRUSHER',
        desc: 'Refines raw Vitrix into Credits (20/s base, upgradable to T3, +1500 VTX cap). Includes 1 free Guzzler Dozer.',
      },
      silo: {
        name: 'Bolted Hopper Tank',
        short: 'HOPPER',
        desc: 'Adds +5000 VTX capacity (upgradable to +10000 at Tier 2). Unstable fuel-crystal blast if blown apart.',
      },
      extractor: {
        name: 'Scrapyard Smelt-Kiln',
        short: 'SMELT-KILN',
        desc: 'Smelts raw Scrap into Alloy (5/s base, upgradable to T3, +300 Alloy cap). Spare capacity smelts overflow VTX into Alloy (4 VTX : 1 Alloy, up to 1/s) while VTX storage is 90% full or more. Includes 1 free Junk-Picker Rig.',
      },
      alloysilo: {
        name: 'Scrap Ingot Cage',
        short: 'INGOT CAGE',
        desc: 'Heavy welded salvage cage adding +5000 Alloy capacity (upgradable to +10000 at Tier 2).',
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
        desc: 'Flight deck for gunships, interceptors and troop dropships.',
      },
      wall: {
        name: 'Scrap-Plate Bulwark',
        short: 'BULWARK',
        desc: 'Layered scrap-steel barricade bulldozing obstacles. Links seamlessly and upgrades to Welded Ram-Bulwarks & Fortress Junk-Walls.',
      },
      wallgate: {
        name: 'Piston Blast-Gate',
        short: 'PISTON GT',
        desc: 'Hydraulic piston gate opening automatically for Nomad rigs while locking out enemies. Click onto a Scrap-Plate Bulwark to convert.',
      },
      wallturret: {
        name: 'Flak-Box Turret Wall',
        short: 'FLAK-WALL',
        desc: 'Long-range perimeter welded flak-box turret mounted atop Scrap-Plate Bulwarks.',
      },
      turret: {
        name: 'Rotary Junk-Bunker',
        short: 'JUNK-GUN',
        desc: 'Scrapyard twin-rotary flak bunker firing shrapnel splash rounds at ground and air raiders.',
      },
      sam: {
        name: 'Salvo Rocket Rack',
        short: 'ROCKET RK',
        desc: 'Salvaged rocket rack. Targets aircraft only.',
      },
      hive: {
        name: 'Rivet-Drone Cage',
        short: 'RIVET-CAGE',
        desc: 'Autonomous buzzsaw micro-drone cage (80-drone reserve) launching returning scavenger swarms.',
      },
      emptower: {
        name: 'Arc-Coil Tesla Rig',
        short: 'ARC-COIL',
        desc: 'Exposed-coil EMP tower frying hostile drones/missiles, stunning machines, and unlocking Overvolt Breaker Blast [X].',
      },
      obelisk: {
        name: 'Meltdown Lance Rig',
        short: 'MELTDOWN',
        desc: 'Short-range salvaged slag-plasma rig blasting clustered armor with wide 2.6-radius thermal splash.',
      },
      artillery: {
        name: 'Scrap-Howitzer Pit',
        short: 'HOWITZR PT',
        desc: 'Long-range salvaged diesel counter-battery pit (23.5 range, 6.0 min blind spot, ground-only). Pounds unescorted siege rigs and tank pushes from behind scrap bulwarks.',
      },
      repairbay: {
        name: 'Grease-Pit Crane Yard',
        short: 'CRANE YD',
        desc: 'Dispatches 6 welding repair drones (44 HP/s each, costs Alloy) across your convoy perimeter.',
      },
      radar: {
        name: 'Rig-Mast Dish Tower',
        short: 'RIG-MAST',
        desc: 'Tall convoy radar mast unlocking Scrap-Dish Ping [V], Scrap-Gantry Launchpad, Rivet-Drone Cage, Arc-Coil Tesla Rig, Pit Bosses & Wrench-Rats.',
      },
      launchpad: {
        name: 'Scrap-Gantry Launchpad',
        short: 'GANTRY PAD',
        desc: 'Wasteland crane-mast gantry. Weld a reusable Starship stack once, load 5 Starshield satellites per launch, grapple both stages back, and sweep FoW across 2 passes.',
      },
      tech: {
        name: 'Wasteland Skunkworks',
        short: 'SKUNKWKS',
        desc: 'Tier-3 tinkerer hub unlocking Tar-Spitters, Rail-Buster Halftracks, Rust-Crown War-Rigs, Scrap-Field Projectors & Hellfire Mortar Silos.',
      },
      superweapon: {
        name: 'Hellfire Mortar Silo',
        short: 'HELLFIRE',
        desc: 'Cataclysmic sky-mortar silo authorizing Hellfire Sky-Hammer [C] orbital strikes.',
      },
      geotap: {
        name: 'Borehole Steam Rig',
        short: 'BOREHOLE',
        desc: 'Jury-rigged borehole turbine tapping vents for +240 Power and trickle credits.',
      },
      sleeper: {
        name: 'Buried Junk Trap-Pod',
        short: 'TRAP-POD',
        desc: 'Hidden scrap ambush pod springing shrapnel & buzzsaw drones on passersby.',
      },
      relay_pylon: {
        name: 'Jumper-Cable Tower',
        short: 'JUMPER',
        desc: 'Welded power relay mast extending convoy influence (+14 tiles) and linking defenses.',
      },
      aegis_dome: {
        name: 'Scrap-Field Projector',
        short: 'SCRAP-SHD',
        desc: 'Projects a 12-tile electromagnetic scrap barrier dome (1400 barrier HP, regenerates 22/s) blocking bombardment.',
      },
      wonder: {
        name: 'Iron-Crown Colossus',
        short: 'COLOSSUS',
        desc: 'Monumental 3-stage Nomad scrap-citadel spire (+1000 VTX/Alloy cap). Stage 3 triggers Wonder Victory.',
      },
    }),
    units: Object.freeze({
      droid: {
        name: 'Scrapjack Gunner',
        short: 'SCRAPJACK',
        desc: 'Wasteland rifleman clad in welded scrap plates with a high-rate slug carbine (-12% Rustborn unit cost).',
      },
      rocket: {
        name: 'Pipe-Bomb Trooper',
        short: 'PIPE-BOMB',
        desc: 'Improvised EMP-salvo trooper dealing 1.6x damage vs energy shields with brief EMP disruption.',
      },
      engineer: {
        name: 'Wrench-Rat',
        short: 'WRENCH-RAT',
        desc: 'Nimble field mechanic. Patches Nomad structures with Alloy or hotwires enemy buildings.',
      },
      purge: {
        name: 'Tar-Spitter',
        short: 'TAR-SPITTR',
        desc: 'Hazmat-sealed slag-tar sprayer 100% immune to Vitrix corrosion.',
      },
      harvester: {
        name: 'Guzzler Dozer',
        short: 'GUZZLER',
        desc: 'Heavy-blade diesel Vitrix collector. Radiation-proof; blows wide if destroyed full.',
      },
      salvager: {
        name: 'Junk-Picker Rig',
        short: 'JUNK-PICKR',
        desc: 'Autonomous salvage hauler pulling +25% bonus raw Scrap from scrap yards and wreckage into Scrapyard Smelt-Kilns.',
      },
      mcv: {
        name: 'Nomad Land-Train',
        short: 'LAND-TRAIN',
        desc: 'Armored road-train headquarters. Park on 3×3 ground and Deploy [U] into a Convoy Rig-Citadel.',
      },
      scout: {
        name: 'Dune-Ripper Technical',
        short: 'DUNE-RIPPR',
        desc: 'Cheap stripped-down gun-truck technical seizing Salvage Relays and harassing exposed lines.',
      },
      flamer: {
        name: 'Afterburner Halftrack',
        short: 'AFTERBRNR',
        desc: 'High-speed diesel-torched halftrack rushing infantry and fortified nests.',
      },
      tank: {
        name: 'Brawler Diesel-Tank',
        short: 'BRAWLER',
        desc: 'Cheap, punchy diesel battle tank detonating Voltaic crystal clusters.',
      },
      siege: {
        name: 'Thunderhead Howitzer',
        short: 'THUNDERHD',
        desc: 'Fragile long-range mobile howitzer with a close-range blind spot. Pounds hardened bases from afar when guarded by brawler escorts.',
      },
      gunship: {
        name: 'Junk-Wasp Gyro',
        short: 'JUNK-GYRO',
        desc: 'Cobbled twin-rotor gunship raiding across cliffs and acid rivers.',
      },
      interceptor: {
        name: 'Backfire Fighter',
        short: 'BACKFIRE',
        desc: 'Low-cost interceptor with a patched hull. Targets aircraft only.',
      },
      dropship: {
        name: 'Skybus',
        short: 'SKYBUS',
        desc: 'Unarmed transport for 4 infantry. Loaded radius 48u. Refuels for 25s after landing. Passengers die in a crash.',
      },
      logistics: {
        name: 'Pit Boss',
        short: 'PIT BOSS',
        desc: 'Unarmed convoy workshop. Three armored Chain Dog drones weld patches onto allied units and drones. Uses Alloy.',
      },
      swarmer: {
        name: 'Buzzsaw Cage-Truck',
        short: 'BUZZSAW',
        desc: 'Caged 120-drone launch truck throwing returning buzzsaw sorties into enemy lines.',
      },
      empwalker: {
        name: 'Spark-Stomper Rig',
        short: 'STOMPER',
        desc: 'Spark-arc walker zapping enemy drone swarms out of the sky and shorting servos.',
      },
      railgun: {
        name: 'Rail-Buster Halftrack',
        short: 'RAIL-BUSTR',
        desc: 'Long-range anti-armor maglev sniper punching hypersonic bolts through heavy war-rigs (tank hunter, not a structure breaker).',
      },
      towrig: {
        name: 'Heavy Salvage Tow-Rig',
        short: 'TOW-RIG',
        desc: 'Iconic Nomad tow-rig (+25% wreck recovery) that harpoons live enemy vehicles (dragging & slowing -60%), reels wrecks for Alloy, and welds allies.',
      },
      skimmer: {
        name: 'Dust-Skiff Hover',
        short: 'DUST-SKIFF',
        desc: 'Fan-driven hover-skiff skimming acid rivers with a scavenged rail-cannon.',
      },
      leviathan: {
        name: 'Rust-Crown War-Rig',
        short: 'WAR-RIG',
        desc: 'Unarmed convoy command fortress. Allies within 15 tiles deal 30% more damage and take 25% less. Heavy repair drones fly 20% faster.',
      },
    }),
    powers: Object.freeze({
      recon_sweep: {
        name: 'Scrap-Dish Ping',
        short: 'DISH PING',
        desc: 'Bounces pirated orbital SAR radar across a 13-tile sector through Fog of War for 12s.',
      },
      emp_shockwave: {
        name: 'Overvolt Breaker Blast',
        short: 'OVERVOLT',
        desc: 'Arc-Coil Tesla Rig surge: fries incoming swarms/missiles and shorts out enemy electronics for 5s.',
      },
      catalyst_strike: {
        name: 'Hellfire Sky-Hammer',
        short: 'SKY-HAMMER',
        desc: 'Drops an orbital Vitrix sky-hammer (800 AoE DMG) and cracks open Voltaic vents.',
      },
    }),
    research: Object.freeze({
      upg_rad_shield: {
        name: 'Asbestos Weld-Plates',
        short: 'ASBESTOS',
        desc: 'Grants +75% Vitrix corrosion resistance to Scrapjack Gunners & Pipe-Bomb Troopers.',
      },
      upg_harv_boost: {
        name: 'Supercharged Dozer Blades',
        short: 'TURBO BLD',
        desc: '+35% gather speed and +15 cargo capacity on both Guzzler Dozers and Junk-Picker Rigs.',
      },
      upg_crystal_cracking: {
        name: 'Overpressured Ore Crushers',
        short: 'ORE CRUSH',
        desc: '+25% Slag & Ore Crusher VTX/s processing cap and +15% Crystal Purity (more Credits per raw Vitrix).',
      },
      upg_scrap_smelting: {
        name: 'Afterburner Kiln-Torches',
        short: 'KILN TORCH',
        desc: '+25% Scrapyard Smelt-Kiln Alloy/s processing cap and +15% Scrap Reclamation (more Alloy per raw Scrap).',
      },
      upg_logistics_net: {
        name: 'Convoy Hopper Chain',
        short: 'HOPPER CHN',
        desc: '-35% Guzzler Dozer & Junk-Picker Rig unload time, +50% raw hopper cap, and +10% efficiency on 2nd–4th facilities.',
      },
      upg_armor_hp: {
        name: 'Double-Welded Scrap Plate',
        short: 'WELD-PLATE',
        desc: 'Bolts extra scrap armor onto all Nomad combat rigs & crew (+20% HP).',
      },
      upg_voltaic_ammo: {
        name: 'Spiked Nitro-Charges',
        short: 'NITRO CHRG',
        desc: 'Packs Vitrix dust into shells & rivets: +25% weapon damage.',
      },
      upg_sensors: {
        name: 'Salvaged Periscope Rig',
        short: 'PERISCOPE',
        desc: '+3 sight range on all rigs & yards; -35% Scrap-Dish Ping cooldown.',
      },
      upg_power_grid: {
        name: 'Jumper-Wired Overboost',
        short: 'OVERBOOST',
        desc: '+30% Power output on Convoy Rig-Citadels & Diesel Dynamo Stacks, and +20% Meltdown Lance Rig fire rate.',
      },
      upg_sat_optics: {
        name: 'Pirated Starshield Tap',
        short: 'STARSHIELD TP',
        desc: 'Bootleg Starshield telemetry tap: +20% weapon range, +4 sight & faster Starshield orbital passes.',
      },
      upg_ai_telemetry: {
        name: 'Jury-Rigged Aimbot',
        short: 'SCRAP-AIM',
        desc: 'Hacked targeting suite: +20% fire rate & live targeting brackets on hostile contacts.',
      },
      upg_swarm_ai: {
        name: 'Overclocked Rivet-Swarm',
        short: 'RIVET AI',
        desc: '+4 drone clusters per Rivet-Drone Cage / Buzzsaw Cage-Truck salvo, +30% swarm speed/splash, & -25% Overvolt Breaker Blast cooldown.',
      },
      upg_wall_t2: {
        name: 'Welded Ram-Bulwarks',
        short: 'BULWARK T2',
        desc: 'Upgrades all Scrap-Plate Bulwarks & Flak-Box Turret Walls to Tier 2: +65% max HP, reactive armor (-18% all damage), +15% Flak-Box damage & +1.0 range.',
      },
      upg_wall_t3: {
        name: 'Fortress Junk-Walls',
        short: 'FORTRESS 3',
        desc: 'Upgrades all Scrap-Plate Bulwarks & Flak-Box Turret Walls to Tier 3 Fortress armor: +145% total HP, -28% incoming damage, +10 HP/s self-repair & +25% Flak-Box firepower.',
      },
      upg_edict_overdrive: {
        name: 'Nitro-Diesel Redline',
        short: 'REDLINE',
        desc: 'Unlocks Nitro-Diesel Redline (+20% rig speed, fire rate & garage speed for 45s at -10% dynamo efficiency; 90s cooldown).',
      },
      upg_edict_silent_grid: {
        name: 'Radio-Dead Convoy',
        short: 'RADIO DEAD',
        desc: 'Unlocks Radio-Dead Convoy (-40% enemy detection radius & -25% Wasteland Skunkworks research VTX cost for 45s; 90s cooldown).',
      },
      upg_edict_scorched: {
        name: 'Scrap-Bomb Stampede',
        short: 'SCRAP-BOMB',
        desc: 'Unlocks Scrap-Bomb Stampede (+25% siege & structural damage + exploding junk wrecks for 45s; 90s cooldown).',
      },
    }),
    directives: Object.freeze({
      martial_overdrive: {
        name: 'Nitro-Diesel Redline',
        short: 'REDLINE',
        desc: '+20% Rig Speed, +20% ROF & +20% Garage Speed at -10% Grid Power for 45s.',
      },
      silent_grid: {
        name: 'Radio-Dead Convoy',
        short: 'RADIO DEAD',
        desc: '-40% Enemy Detect Radius & -25% Skunkworks VTX Cost for 45s.',
      },
      scorched_earth: {
        name: 'Scrap-Bomb Stampede',
        short: 'SCRAP-BOMB',
        desc: '+25% Siege & Building Damage + Exploding Junk Wrecks for 45s.',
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
