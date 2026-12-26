import { EXPANSION_MUSIC_TRACKS } from './expansionAudio.js';
import { WAVE2_MUSIC_TRACKS } from './wave2Audio.js';

import { t } from '../i18n/format.js';
import type {
  MusicMapSlot,
  MusicCatalog,
  MusicCatalogEntry,
  DiscoveryStingerSpec,
  MapIntroStingerSpec,
} from './music.js';
export const SOUNDTRACK_CATALOG: MusicCatalog = {
  tracks: {
    'rustbasin-drift': {
      id: 'rustbasin-drift',
      title: 'Rustbasin Drift',
      url: './assets/music/rustbasin-drift.mp3',
      bpm: 96,
      mood: 'ambient',
      tag: 'Rustbasin Gulch',
      available: true,
    },
    'causeway-neon': {
      id: 'causeway-neon',
      title: 'Causeway Neon',
      url: './assets/music/causeway-neon.mp3',
      bpm: 102,
      mood: 'battle',
      tag: 'Acid Bridgehead',
      available: true,
    },
    'voltaic-bloom': {
      id: 'voltaic-bloom',
      title: 'Voltaic Bloom',
      url: './assets/music/voltaic-bloom.mp3',
      bpm: 106,
      mood: 'ambient',
      tag: 'Twin Seep Caldera',
      available: true,
    },
    ...EXPANSION_MUSIC_TRACKS,
    ...WAVE2_MUSIC_TRACKS,
    'scrapyard-siege': {
      id: 'scrapyard-siege',
      title: 'Scrapyard Siege',
      url: './assets/music/scrapyard-siege.mp3',
      bpm: 128,
      mood: 'battle',
      tag: 'Rustbasin Battle',
      available: true,
    },
    'chasm-crossfire': {
      id: 'chasm-crossfire',
      title: 'Chasm Crossfire',
      url: './assets/music/chasm-crossfire.mp3',
      bpm: 134,
      mood: 'battle',
      tag: 'Bridgehead Battle',
      available: true,
    },
    'chain-detonation': {
      id: 'chain-detonation',
      title: 'Chain Detonation',
      url: './assets/music/chain-detonation.mp3',
      bpm: 140,
      mood: 'battle',
      tag: 'Caldera Battle',
      available: true,
    },
    'ironbloom-foundry': {
      id: 'ironbloom-foundry',
      title: 'Ironbloom Foundry',
      url: './assets/music/ironbloom-foundry.mp3',
      bpm: 98,
      mood: 'battle',
      tag: 'Ironbloom Command',
      available: true,
    },
    'blast-plate-advance': {
      id: 'blast-plate-advance',
      title: 'Blast-Plate Advance',
      url: './assets/music/blast-plate-advance.mp3',
      bpm: 130,
      mood: 'battle',
      tag: 'Ironbloom Battle',
      available: true,
    },
    'glassbone-resonance': {
      id: 'glassbone-resonance',
      title: 'Glassbone Resonance',
      url: './assets/music/glassbone-resonance.mp3',
      bpm: 112,
      mood: 'battle',
      tag: 'Glassbone Command',
      available: true,
    },
    'prism-overdrive': {
      id: 'prism-overdrive',
      title: 'Prism Overdrive',
      url: './assets/music/prism-overdrive.mp3',
      bpm: 142,
      mood: 'battle',
      tag: 'Glassbone Battle',
      available: true,
    },
    'dust-orbit': {
      id: 'dust-orbit',
      title: 'Dust Orbit',
      url: './assets/music/dust-orbit.mp3',
      bpm: 74,
      mood: 'ambient',
      tag: 'Orbital Drift',
      available: true,
    },
    'vitrix-nocturne': {
      id: 'vitrix-nocturne',
      title: 'Vitrix Nocturne',
      url: './assets/music/vitrix-nocturne.mp3',
      bpm: 80,
      mood: 'ambient',
      tag: 'Crystal Fog',
      available: true,
    },
    'slag-rain': {
      id: 'slag-rain',
      title: 'Slag Rain',
      url: './assets/music/slag-rain.mp3',
      bpm: 86,
      mood: 'ambient',
      tag: 'Megacity Mist',
      available: true,
    },
    'sublevel-haze': {
      id: 'sublevel-haze',
      title: 'Sublevel Haze',
      url: './assets/music/sublevel-haze.mp3',
      bpm: 90,
      mood: 'ambient',
      tag: 'Foundry Quiet',
      available: true,
    },
    'amber-relay': {
      id: 'amber-relay',
      title: 'Amber Relay',
      url: './assets/music/amber-relay.mp3',
      bpm: 94,
      mood: 'ambient',
      tag: 'Frontier Signal',
      available: true,
    },
    'crawler-crush': {
      id: 'crawler-crush',
      title: 'Crawler Crush',
      url: './assets/music/crawler-crush.mp3',
      bpm: 118,
      mood: 'battle',
      tag: 'Heavy Armor',
      available: true,
    },
    'railgun-protocol': {
      id: 'railgun-protocol',
      title: 'Railgun Protocol',
      url: './assets/music/railgun-protocol.mp3',
      bpm: 136,
      mood: 'battle',
      tag: 'Hypersonic Assault',
      available: true,
    },
    'swarm-blackout': {
      id: 'swarm-blackout',
      title: 'Swarm Blackout',
      url: './assets/music/swarm-blackout.mp3',
      bpm: 146,
      mood: 'battle',
      tag: 'Drone Swarm',
      available: true,
    },
    'meltdown-foundry': {
      id: 'meltdown-foundry',
      title: 'Meltdown Foundry',
      url: './assets/music/meltdown-foundry.mp3',
      bpm: 126,
      mood: 'battle',
      tag: 'Siege Escalation',
      available: true,
    },
    'mycelial-drift': {
      id: 'mycelial-drift',
      title: 'Mycelial Drift',
      url: './assets/music/mycelial-drift.mp3',
      bpm: 84,
      mood: 'ambient',
      tag: 'Chitin Command',
      available: true,
    },
    'neon-underpass': {
      id: 'neon-underpass',
      title: 'Neon Underpass',
      url: './assets/music/neon-underpass.mp3',
      bpm: 76,
      mood: 'ambient',
      tag: 'Night Sector',
      available: true,
    },
    'chrome-horizon': {
      id: 'chrome-horizon',
      title: 'Chrome Horizon',
      url: './assets/music/chrome-horizon.mp3',
      bpm: 88,
      mood: 'ambient',
      tag: 'Skyline Calm',
      available: true,
    },
    'acid-harbor': {
      id: 'acid-harbor',
      title: 'Acid Harbor',
      url: './assets/music/acid-harbor.mp3',
      bpm: 92,
      mood: 'battle',
      tag: 'Toxic Docks',
      available: true,
    },
    'ghost-frequency': {
      id: 'ghost-frequency',
      title: 'Ghost Frequency',
      url: './assets/music/ghost-frequency.mp3',
      bpm: 78,
      mood: 'ambient',
      tag: 'Dead Channel',
      available: true,
    },
    'monolith-pulse': {
      id: 'monolith-pulse',
      title: 'Monolith Pulse',
      url: './assets/music/monolith-pulse.mp3',
      bpm: 82,
      mood: 'ambient',
      tag: 'Sector Telemetry',
      available: true,
    },
    'sodium-rain': {
      id: 'sodium-rain',
      title: 'Sodium Rain',
      url: './assets/music/sodium-rain.mp3',
      bpm: 78,
      mood: 'ambient',
      tag: 'Wet Asphalt',
      available: true,
    },
    'verdigris-transit': {
      id: 'verdigris-transit',
      title: 'Verdigris Transit',
      url: './assets/music/verdigris-transit.mp3',
      bpm: 86,
      mood: 'ambient',
      tag: 'Maglev Dusk',
      available: true,
    },
    'meridian-drift': {
      id: 'meridian-drift',
      title: 'Meridian Drift',
      url: './assets/music/meridian-drift.mp3',
      bpm: 76,
      mood: 'ambient',
      tag: 'High Altitude',
      available: true,
    },
    'cobalt-conduit': {
      id: 'cobalt-conduit',
      title: 'Cobalt Conduit',
      url: './assets/music/cobalt-conduit.mp3',
      bpm: 88,
      mood: 'ambient',
      tag: 'Night Grid',
      available: true,
    },
    'citadel-vespers': {
      id: 'citadel-vespers',
      title: 'Citadel Vespers',
      url: './assets/music/citadel-vespers.mp3',
      bpm: 74,
      mood: 'ambient',
      tag: 'Aurelia Dusk',
      available: true,
    },
    'rustwind-relay': {
      id: 'rustwind-relay',
      title: 'Rustwind Relay',
      url: './assets/music/rustwind-relay.mp3',
      bpm: 84,
      mood: 'ambient',
      tag: 'Badlands Signal',
      available: true,
    },
    'bioluminescent-tide': {
      id: 'bioluminescent-tide',
      title: 'Bioluminescent Tide',
      url: './assets/music/bioluminescent-tide.mp3',
      bpm: 80,
      mood: 'ambient',
      tag: 'Spore Basin',
      available: true,
    },
    'overpass-lullaby': {
      id: 'overpass-lullaby',
      title: 'Overpass Lullaby',
      url: './assets/music/overpass-lullaby.mp3',
      bpm: 76,
      mood: 'ambient',
      tag: 'Empty Highway',
      available: true,
    },
    'halcyon-foundry': {
      id: 'halcyon-foundry',
      title: 'Halcyon Foundry',
      url: './assets/music/halcyon-foundry.mp3',
      bpm: 90,
      mood: 'ambient',
      tag: 'Night Shift',
      available: true,
    },
    'chitin-stampede': {
      id: 'chitin-stampede',
      title: 'Chitin Stampede',
      url: './assets/music/chitin-stampede.mp3',
      bpm: 144,
      mood: 'battle',
      tag: 'Chitin Battle',
      available: true,
    },
    'obsidian-breaker': {
      id: 'obsidian-breaker',
      title: 'Obsidian Breaker',
      url: './assets/music/obsidian-breaker.mp3',
      bpm: 122,
      mood: 'battle',
      tag: 'Siege Line',
      available: true,
    },
    'orbital-burn': {
      id: 'orbital-burn',
      title: 'Orbital Burn',
      url: './assets/music/orbital-burn.mp3',
      bpm: 138,
      mood: 'battle',
      tag: 'Orbital Strike',
      available: true,
    },
    'voltage-riot': {
      id: 'voltage-riot',
      title: 'Voltage Riot',
      url: './assets/music/voltage-riot.mp3',
      bpm: 132,
      mood: 'battle',
      tag: 'Street Warfare',
      available: true,
    },
    'megaplex-zero': {
      id: 'megaplex-zero',
      title: 'Megaplex Zero',
      url: './assets/music/megaplex-zero.mp3',
      bpm: 148,
      mood: 'battle',
      tag: 'Total War',
      available: true,
    },
    'skyline-mist': {
      id: 'skyline-mist',
      title: 'Skyline Mist',
      url: './assets/music/skyline-mist.mp3',
      bpm: 64,
      mood: 'ambient',
      beatless: true,
      tag: 'Pure Ambient',
      available: true,
    },
    'vitrix-wind': {
      id: 'vitrix-wind',
      title: 'Vitrix Wind',
      url: './assets/music/vitrix-wind.mp3',
      bpm: 60,
      mood: 'ambient',
      beatless: true,
      tag: 'Crystal Drift',
      available: true,
    },
    'solitude-tower': {
      id: 'solitude-tower',
      title: 'Solitude Tower',
      url: './assets/music/solitude-tower.mp3',
      bpm: 62,
      mood: 'ambient',
      beatless: true,
      tag: 'Noir Drone',
      available: true,
    },
    'neon-fog': {
      id: 'neon-fog',
      title: 'Neon Fog',
      url: './assets/music/neon-fog.mp3',
      bpm: 58,
      mood: 'ambient',
      beatless: true,
      tag: 'Rain Wash',
      available: true,
    },
    'glass-atrium': {
      id: 'glass-atrium',
      title: 'Glass Atrium',
      url: './assets/music/glass-atrium.mp3',
      bpm: 60,
      mood: 'ambient',
      beatless: true,
      tag: 'Crystal Air',
      available: true,
    },
    'rust-twilight': {
      id: 'rust-twilight',
      title: 'Rust Twilight',
      url: './assets/music/rust-twilight.mp3',
      bpm: 56,
      mood: 'ambient',
      beatless: true,
      tag: 'Dusk Horizon',
      available: true,
    },
    'orbital-drift': {
      id: 'orbital-drift',
      title: 'Orbital Drift',
      url: './assets/music/orbital-drift.mp3',
      bpm: 54,
      mood: 'ambient',
      beatless: true,
      tag: 'Zero-G Calm',
      available: true,
    },
    'spore-canopy': {
      id: 'spore-canopy',
      title: 'Spore Canopy',
      url: './assets/music/spore-canopy.mp3',
      bpm: 62,
      mood: 'ambient',
      beatless: true,
      tag: 'Bio Glow',
      available: true,
    },
    'rain-on-chrome': {
      id: 'rain-on-chrome',
      title: 'Rain on Chrome',
      url: './assets/music/rain-on-chrome.mp3',
      bpm: 60,
      mood: 'ambient',
      beatless: true,
      tag: 'Midnight Rain',
      available: true,
    },
    'quiet-foundry': {
      id: 'quiet-foundry',
      title: 'Quiet Foundry',
      url: './assets/music/quiet-foundry.mp3',
      bpm: 55,
      mood: 'ambient',
      beatless: true,
      tag: 'After Hours',
      available: true,
    },
    'amber-dusk': {
      id: 'amber-dusk',
      title: 'Amber Dusk',
      url: './assets/music/amber-dusk.mp3',
      bpm: 58,
      mood: 'ambient',
      beatless: true,
      tag: 'Golden Haze',
      available: true,
    },
    'cyber-sanctuary': {
      id: 'cyber-sanctuary',
      title: 'Cyber Sanctuary',
      url: './assets/music/cyber-sanctuary.mp3',
      bpm: 62,
      mood: 'ambient',
      beatless: true,
      tag: 'Inner Calm',
      available: true,
    },
    'distant-spire': {
      id: 'distant-spire',
      title: 'Distant Spire',
      url: './assets/music/distant-spire.mp3',
      bpm: 52,
      mood: 'ambient',
      beatless: true,
      tag: 'Deep Horizon',
      available: true,
    },
    'neon-solstice': {
      id: 'neon-solstice',
      title: 'Neon Solstice',
      url: './assets/music/neon-solstice.mp3',
      bpm: 56,
      mood: 'ambient',
      beatless: true,
      tag: 'Midnight Drift',
      available: true,
    },
    'velvet-megaplex': {
      id: 'velvet-megaplex',
      title: 'Velvet Megaplex',
      url: './assets/music/velvet-megaplex.mp3',
      bpm: 58,
      mood: 'ambient',
      beatless: true,
      tag: 'Soft Skyline',
      available: true,
    },
    'cobalt-drizzle': {
      id: 'cobalt-drizzle',
      title: 'Cobalt Drizzle',
      url: './assets/music/cobalt-drizzle.mp3',
      bpm: 60,
      mood: 'ambient',
      beatless: true,
      tag: 'Rain Echo',
      available: true,
    },
    'azure-overpass': {
      id: 'azure-overpass',
      title: 'Azure Overpass',
      url: './assets/music/azure-overpass.mp3',
      bpm: 58,
      mood: 'ambient',
      beatless: true,
      tag: 'Mist Highway',
      available: true,
    },
    'crystal-zenith': {
      id: 'crystal-zenith',
      title: 'Crystal Zenith',
      url: './assets/music/crystal-zenith.mp3',
      bpm: 62,
      mood: 'ambient',
      beatless: true,
      tag: 'Glass Horizon',
      available: true,
    },
    'prism-stillness': {
      id: 'prism-stillness',
      title: 'Prism Stillness',
      url: './assets/music/prism-stillness.mp3',
      bpm: 54,
      mood: 'ambient',
      beatless: true,
      tag: 'Vitrix Air',
      available: true,
    },
    'copper-horizon': {
      id: 'copper-horizon',
      title: 'Copper Horizon',
      url: './assets/music/copper-horizon.mp3',
      bpm: 56,
      mood: 'ambient',
      beatless: true,
      tag: 'Warm Dusk',
      available: true,
    },
    'sunken-garden': {
      id: 'sunken-garden',
      title: 'Sunken Garden',
      url: './assets/music/sunken-garden.mp3',
      bpm: 60,
      mood: 'ambient',
      beatless: true,
      tag: 'Bio Canopy',
      available: true,
    },
    'deep-telemetry': {
      id: 'deep-telemetry',
      title: 'Deep Telemetry',
      url: './assets/music/deep-telemetry.mp3',
      bpm: 52,
      mood: 'ambient',
      beatless: true,
      tag: 'Orbital Still',
      available: true,
    },
    'low-orbit-calm': {
      id: 'low-orbit-calm',
      title: 'Low Orbit Calm',
      url: './assets/music/low-orbit-calm.mp3',
      bpm: 54,
      mood: 'ambient',
      beatless: true,
      tag: 'Zero-G Haze',
      available: true,
    },
    // Phase 4 (#92): Suno v6 Theme-Pack Soundtrack Additions (8 cohesive tracks sharing the Phase 4 style block)
    'theme-frontier-dust-pulse': {
      id: 'theme-frontier-dust-pulse',
      title: 'Frontier Dust Pulse',
      url: './assets/music/theme-frontier-dust-pulse.mp3',
      bpm: 96,
      mood: 'ambient',
      tag: 'Frontier Wasteland Theme',
      available: true,
    },
    'theme-frontier-canyon-convoy': {
      id: 'theme-frontier-canyon-convoy',
      title: 'Frontier Canyon Convoy',
      url: './assets/music/theme-frontier-canyon-convoy.mp3',
      bpm: 122,
      mood: 'battle',
      tag: 'Frontier Convoy Battle',
      available: true,
    },
    'theme-blackout-neon-protocol': {
      id: 'theme-blackout-neon-protocol',
      title: 'Blackout Neon Protocol',
      url: './assets/music/theme-blackout-neon-protocol.mp3',
      bpm: 104,
      mood: 'ambient',
      tag: 'Neon Megacity Theme',
      available: true,
    },
    'theme-blackout-darksynth': {
      id: 'theme-blackout-darksynth',
      title: 'Blackout Darksynth',
      url: './assets/music/theme-blackout-darksynth.mp3',
      bpm: 128,
      mood: 'battle',
      tag: 'Neon Rain Battle',
      available: true,
    },
    'theme-sunken-harbor-tide': {
      id: 'theme-sunken-harbor-tide',
      title: 'Sunken Harbor Tide',
      url: './assets/music/theme-sunken-harbor-tide.mp3',
      bpm: 92,
      mood: 'ambient',
      tag: 'Sunken Harbor Theme',
      available: true,
    },
    'theme-sunken-toxic-drift': {
      id: 'theme-sunken-toxic-drift',
      title: 'Sunken Toxic Drift',
      url: './assets/music/theme-sunken-toxic-drift.mp3',
      bpm: 88,
      mood: 'ambient',
      beatless: true,
      tag: 'Acid Tide Calm',
      available: true,
    },
    'theme-voltaic-spire-resonance': {
      id: 'theme-voltaic-spire-resonance',
      title: 'Voltaic Spire Resonance',
      url: './assets/music/theme-voltaic-spire-resonance.mp3',
      bpm: 102,
      mood: 'ambient',
      tag: 'Voltaic & Crystal Theme',
      available: true,
    },
    'theme-foundry-smelter-drive': {
      id: 'theme-foundry-smelter-drive',
      title: 'Foundry Smelter Drive',
      url: './assets/music/theme-foundry-smelter-drive.mp3',
      bpm: 132,
      mood: 'battle',
      tag: 'Industrial Smelter Battle',
      available: true,
    },
    // Helios Commons (Solarpunk) — strictly theme-scoped soundtrack
    'solarpunk-canopy-morning': {
      id: 'solarpunk-canopy-morning',
      title: 'Canopy Morning',
      url: './assets/music/solarpunk-canopy-morning.mp3',
      bpm: 100,
      mood: 'ambient',
      tag: 'Helios Commons',
      themeScope: 'solarpunk',
      available: true,
    },
    'solarpunk-sunwell-stillness': {
      id: 'solarpunk-sunwell-stillness',
      title: 'Sunwell Stillness',
      url: './assets/music/solarpunk-sunwell-stillness.mp3',
      bpm: 76,
      mood: 'ambient',
      beatless: true,
      tag: 'Sunwell Calm',
      themeScope: 'solarpunk',
      available: true,
    },
    'solarpunk-helios-vanguard': {
      id: 'solarpunk-helios-vanguard',
      title: 'Helios Vanguard',
      url: './assets/music/solarpunk-helios-vanguard.mp3',
      bpm: 132,
      mood: 'battle',
      tag: 'Helios Battle',
      themeScope: 'solarpunk',
      available: true,
    },
    'solarpunk-solstice-surge': {
      id: 'solarpunk-solstice-surge',
      title: 'Solstice Surge',
      url: './assets/music/solarpunk-solstice-surge.mp3',
      bpm: 140,
      mood: 'cataclysm',
      tag: 'Solstice Defense',
      themeScope: 'solarpunk',
      available: true,
    },
    'solarpunk-equinox-reckoning': {
      id: 'solarpunk-equinox-reckoning',
      title: 'Equinox Reckoning',
      url: './assets/music/solarpunk-equinox-reckoning.mp3',
      bpm: 144,
      mood: 'cataclysm',
      tag: 'Equinox Climax',
      themeScope: 'solarpunk',
      available: true,
    },
  },
  maps: {
    // 2P maps
    rustbasin: {
      ambient: 'rustbasin-drift',
      beatless: 'rust-twilight',
      battle: 'scrapyard-siege',
    },
    bridgehead: {
      ambient: 'neon-underpass',
      beatless: 'neon-fog',
      battle: 'chasm-crossfire',
    },
    caldera: {
      ambient: 'voltaic-bloom',
      beatless: 'amber-dusk',
      battle: 'chain-detonation',
    },
    // 3P maps
    triad_foundry: {
      ambient: 'sublevel-haze',
      beatless: 'quiet-foundry',
      battle: 'meltdown-foundry',
    },
    hex_crossing: {
      ambient: 'amber-relay',
      beatless: 'glass-atrium',
      battle: 'railgun-protocol',
    },
    slag_delta: {
      ambient: 'slag-rain',
      beatless: 'rain-on-chrome',
      battle: 'crawler-crush',
    },
    // 4P maps
    quadrant_megaplex: {
      ambient: 'neon-underpass',
      beatless: 'skyline-mist',
      battle: 'megaplex-zero',
    },
    fourway_overpass: {
      ambient: 'chrome-horizon',
      beatless: 'solitude-tower',
      battle: 'voltage-riot',
    },
    vitrix_basin: {
      ambient: 'vitrix-nocturne',
      beatless: 'vitrix-wind',
      battle: 'swarm-blackout',
    },
    // 5P maps
    pentad_concourse: {
      ambient: 'dust-orbit',
      beatless: 'orbital-drift',
      battle: 'orbital-burn',
    },
    pentagon_caldera: {
      ambient: 'ghost-frequency',
      beatless: 'distant-spire',
      battle: 'obsidian-breaker',
    },
    fivefold_estuary: {
      ambient: 'slag-rain',
      beatless: 'rain-on-chrome',
      battle: 'railgun-protocol',
    },
    // 6P maps
    six_sector_ring: {
      ambient: 'dust-orbit',
      beatless: 'orbital-drift',
      battle: 'orbital-burn',
    },
    spire_citadel_hex: {
      ambient: 'ghost-frequency',
      beatless: 'distant-spire',
      battle: 'obsidian-breaker',
    },
    grand_causeway: {
      ambient: 'slag-rain',
      beatless: 'rain-on-chrome',
      battle: 'railgun-protocol',
    },
    // Expansion maps
    orbital_graveyard: {
      ambient: 'dust-orbit',
      beatless: 'orbital-drift',
      battle: 'dreadnought-fall',
    },
    maglev_ringline: {
      ambient: 'neon-underpass',
      beatless: 'skyline-mist',
      battle: 'singularity-chase',
    },
    pentad_ringline: {
      ambient: 'neon-underpass',
      beatless: 'skyline-mist',
      battle: 'singularity-chase',
    },
    shattered_causeway: {
      ambient: 'chrome-horizon',
      beatless: 'rain-on-chrome',
      battle: 'chasm-crossfire',
    },
    resonator_spire: {
      ambient: 'ghost-frequency',
      beatless: 'distant-spire',
      battle: 'obsidian-breaker',
    },
    blackout_megaplex: {
      ambient: 'vitrix-nocturne',
      beatless: 'neon-fog',
      battle: 'ion-maelstrom',
    },
    // Wave 2 signature maps
    sunken_harbor: {
      ambient: 'slag-rain',
      beatless: 'rain-on-chrome',
      battle: 'chasm-crossfire',
    },
    terrace_mesa: {
      ambient: 'dust-orbit',
      beatless: 'orbital-drift',
      battle: 'scrapyard-siege',
    },
    neon_undercity: {
      ambient: 'neon-underpass',
      beatless: 'skyline-mist',
      battle: 'megaplex-zero',
    },
    nomad_badlands: {
      ambient: 'rustbasin-drift',
      beatless: 'distant-spire',
      battle: 'nomad-convoy',
    },
    canyon_pentad: {
      ambient: 'rustbasin-drift',
      beatless: 'distant-spire',
      battle: 'nomad-convoy',
    },
    // Solarpunk skirmish map (2-6P) — strictly isolated Solarpunk pool
    helios_commons: {
      ambient: 'solarpunk-canopy-morning',
      beatless: 'solarpunk-sunwell-stillness',
      battle: 'solarpunk-helios-vanguard',
      cataclysm: ['solarpunk-solstice-surge', 'solarpunk-equinox-reckoning'],
      exclusivePool: true,
    },
  },
  factions: {
    ironbloom: {
      ambient: 'sublevel-haze',
      beatless: 'quiet-foundry',
      battle: 'blast-plate-advance',
    },
    glassbone: {
      ambient: 'vitrix-nocturne',
      beatless: 'cyber-sanctuary',
      battle: 'prism-overdrive',
    },
    chitin: {
      ambient: 'mycelial-drift',
      beatless: 'spore-canopy',
      battle: 'chitin-stampede',
    },
    aurelia: {
      ambient: 'chrome-horizon',
      beatless: 'cyber-sanctuary',
      battle: 'aurelia-citadel',
    },
    rustborn: {
      ambient: 'rustbasin-drift',
      beatless: 'quiet-foundry',
      battle: 'nomad-convoy',
    },
  },
};

export const TRACK_MAP = SOUNDTRACK_CATALOG.tracks;

const MUSIC_MOOD_DEFAULTS: Readonly<Record<string, string>> = Object.freeze({
  ambient: 'Ambient',
  battle: 'Battle',
  cataclysm: 'Cataclysm',
  menu: 'Menu',
  beatless: 'Beatless',
});

export function toMusicTagKey(tag: string): string {
  const slug = String(tag || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '');
  return `music.tag.${slug}`;
}

export function getTrackDisplayTitle(trackId: string, fallback?: string): string {
  const canonical = fallback ?? TRACK_MAP[trackId]?.title ?? trackId;
  return t(`music.track.${trackId}.title`, undefined, canonical);
}

export function getTrackDisplayTag(tag: string, fallback?: string): string {
  const raw = tag || fallback || '';
  if (!raw) return '';
  return t(toMusicTagKey(raw), undefined, fallback ?? raw);
}

export function getTrackDisplayMood(mood: string, fallback?: string): string {
  const key = String(mood || '').toLowerCase();
  const canonical = fallback ?? MUSIC_MOOD_DEFAULTS[key] ?? (key ? key.charAt(0).toUpperCase() + key.slice(1) : '');
  return key ? t(`music.mood.${key}`, undefined, canonical) : canonical;
}

export function listAmbientSoundtrackTracks(sortByTitle = false, themeScope?: 'solarpunk' | null): MusicCatalogEntry[] {
  const tracks = Object.values(TRACK_MAP).filter((track) => {
    if (!track || track.available === false || track.mood !== 'ambient') return false;
    if (themeScope === 'solarpunk') return track.themeScope === 'solarpunk';
    return !track.themeScope;
  });
  const entries = tracks.map((track) => ({
    id: track.id,
    title: getTrackDisplayTitle(track.id, track.title),
    mood: track.mood,
    beatless: Boolean(track.beatless),
    bpm: track.bpm,
    tag: getTrackDisplayTag(track.tag, track.tag),
  }));
  return sortByTitle ? entries.sort((a, b) => a.title.localeCompare(b.title)) : entries;
}
export const AMBIENT_TRACK_COUNT = Object.values(TRACK_MAP).filter(
  (t) => t && t.available !== false && t.mood === 'ambient' && !t.themeScope
).length;
export const SOLARPUNK_AMBIENT_TRACK_COUNT = Object.values(TRACK_MAP).filter(
  (t) => t && t.available !== false && t.mood === 'ambient' && t.themeScope === 'solarpunk'
).length;

export const RECENT_STORAGE_KEY = 'malfuture_music_recent_v1';

const FRONTIER_PACK: MusicMapSlot = {
  ambient: 'theme-frontier-dust-pulse',
  beatless: 'theme-sunken-toxic-drift',
  battle: 'theme-frontier-canyon-convoy',
};
const BLACKOUT_PACK: MusicMapSlot = {
  ambient: 'theme-blackout-neon-protocol',
  beatless: 'theme-sunken-toxic-drift',
  battle: 'theme-blackout-darksynth',
};
const HARBOR_PACK: MusicMapSlot = {
  ambient: 'theme-sunken-harbor-tide',
  beatless: 'theme-sunken-toxic-drift',
  battle: 'theme-frontier-canyon-convoy',
};
const VOLTAIC_PACK: MusicMapSlot = {
  ambient: 'theme-voltaic-spire-resonance',
  beatless: 'theme-sunken-toxic-drift',
  battle: 'theme-foundry-smelter-drive',
};
const SOLARPUNK_PACK: MusicMapSlot = {
  ambient: 'solarpunk-canopy-morning',
  beatless: 'solarpunk-sunwell-stillness',
  battle: 'solarpunk-helios-vanguard',
  cataclysm: ['solarpunk-solstice-surge', 'solarpunk-equinox-reckoning'],
  exclusivePool: true,
};

/** Maps every `MapTheme.music` cue from `src/game/map/mapThemes.ts` to cohesive Phase 4 theme packs (#92). */
export const THEME_MUSIC_PACKS: Readonly<Record<string, MusicMapSlot>> = {
  frontier_rust: FRONTIER_PACK,
  bridgehead_march: FRONTIER_PACK,
  mesa_horizon: FRONTIER_PACK,
  nomad_convoy: FRONTIER_PACK,
  graveyard_dirge: FRONTIER_PACK,
  neon_pulse: BLACKOUT_PACK,
  blackout_protocol: BLACKOUT_PACK,
  undercity_neon: BLACKOUT_PACK,
  ringline_velocity: BLACKOUT_PACK,
  six_sector_groove: BLACKOUT_PACK,
  toxic_drift: HARBOR_PACK,
  causeway_beat: HARBOR_PACK,
  shattered_sea: HARBOR_PACK,
  sunken_port: HARBOR_PACK,
  grand_theater: HARBOR_PACK,
  reactor_surge: VOLTAIC_PACK,
  smelter_drive: VOLTAIC_PACK,
  nexus_vector: VOLTAIC_PACK,
  basin_tension: VOLTAIC_PACK,
  citadel_ascent: VOLTAIC_PACK,
  monolith_hymn: VOLTAIC_PACK,
  solarpunk_commons: SOLARPUNK_PACK,
};

/** Eight 2-second Suno discovery cues played once when exploring Tier-1 landmarks (#92). */
export const DISCOVERY_STINGERS: readonly DiscoveryStingerSpec[] = [
  {
    id: 'toll-checkpoint',
    title: 'Highway Toll Discovery',
    url: './assets/music/stingers/discover-toll-checkpoint.mp3',
    kitIds: ['highway_toll_checkpoint', 'sector_edge_blast_portal', 'border_wall_checkpoint'],
  },
  {
    id: 'cargo-harbor',
    title: 'Cargo Harbor Discovery',
    url: './assets/music/stingers/discover-cargo-harbor.mp3',
    kitIds: ['waterfront_cargo_harbor', 'logistics_helipad_depot', 'container_freight_yard'],
  },
  {
    id: 'orbital-wreck',
    title: 'Convoy Wreck Discovery',
    url: './assets/music/stingers/discover-orbital-wreck.mp3',
    kitIds: ['convoy_wreckage', 'orbital_refuel_stop', 'crashed_ship'],
  },
  {
    id: 'geothermal-flare',
    title: 'Geothermal Flare Discovery',
    url: './assets/music/stingers/discover-geothermal-flare.mp3',
    kitIds: ['geothermal_flare_station', 'refinery_flare_works', 'landfill_flare_pit'],
  },
  {
    id: 'monorail-overpass',
    title: 'Monorail Overpass Discovery',
    url: './assets/music/stingers/discover-monorail-overpass.mp3',
    kitIds: ['monorail_transfer_overpass'],
  },
  {
    id: 'bio-glade',
    title: 'Bio Conservatory Discovery',
    url: './assets/music/stingers/discover-bio-glade.mp3',
    kitIds: ['bio_conservatory_glade', 'greenhouse_farm'],
  },
  {
    id: 'tunnel-portal',
    title: 'Tunnel & Sluice Discovery',
    url: './assets/music/stingers/discover-tunnel-portal.mp3',
    kitIds: ['tunnel_portal_deck', 'acid_sluice_control'],
  },
  {
    id: 'grid-substation',
    title: 'Grid Substation Discovery',
    url: './assets/music/stingers/discover-grid-substation.mp3',
    kitIds: ['grid_power_substation', 'substation_switchyard', 'tank_farm_depot'],
  },
  // Helios Commons (Solarpunk) discovery stingers
  {
    id: 'sp-supertree',
    title: 'Helios Conservatory Discovery',
    url: './assets/music/stingers/discover-sp-supertree.mp3',
    kitIds: ['sp_helios_conservatory'],
  },
  {
    id: 'sp-waterwheel',
    title: 'Waterwheel Aqueduct Discovery',
    url: './assets/music/stingers/discover-sp-waterwheel.mp3',
    kitIds: ['sp_waterwheel_aqueduct'],
  },
  {
    id: 'sp-market',
    title: 'Artisan Market Discovery',
    url: './assets/music/stingers/discover-sp-market.mp3',
    kitIds: ['sp_artisan_market'],
  },
];

export function resolveDiscoveryStinger(kitId: string): DiscoveryStingerSpec | null {
  if (!kitId) return null;
  for (let i = 0; i < DISCOVERY_STINGERS.length; i++) {
    const spec = DISCOVERY_STINGERS[i];
    if (spec.kitIds.includes(kitId)) {
      const title = getStingerDisplayLabel(spec.id, spec.title);
      return title === spec.title ? spec : { ...spec, title };
    }
  }
  return null;
}

/**
 * Twenty-seven match-intro stingers at their paired ambient tracks' tempos (#106).
 * `key` is the strongest key reading measured from the file, not the key asked for. On a short one-shot the
 * mode is approximate, and so is the tonic where the fifth is as loud as the root. Every tonic is one its
 * ambient track reads in. `fourway_overpass`, `grand_causeway`, `slag_delta` and `sunken_harbor` are takes
 * shifted up one semitone to get there, and three of them stay a loose match (Phase 6 stinger provenance).
 */
export const MAP_INTRO_STINGERS: Readonly<Record<string, MapIntroStingerSpec>> = {
  rustbasin: {
    id: 'intro-rustbasin',
    mapId: 'rustbasin',
    title: 'Rustbasin Intro Stinger',
    url: './assets/music/stingers/intro-rustbasin.mp3',
    bpm: 96,
    key: 'F',
    ambientTrack: 'rustbasin-drift',
  },
  bridgehead: {
    id: 'intro-bridgehead',
    mapId: 'bridgehead',
    title: 'Bridgehead Intro Stinger',
    url: './assets/music/stingers/intro-bridgehead.mp3',
    bpm: 76,
    key: 'C',
    ambientTrack: 'neon-underpass',
  },
  caldera: {
    id: 'intro-caldera',
    mapId: 'caldera',
    title: 'Caldera Intro Stinger',
    url: './assets/music/stingers/intro-caldera.mp3',
    bpm: 106,
    key: 'F',
    ambientTrack: 'voltaic-bloom',
  },
  triad_foundry: {
    id: 'intro-triad_foundry',
    mapId: 'triad_foundry',
    title: 'Triad Foundry Intro Stinger',
    url: './assets/music/stingers/intro-triad_foundry.mp3',
    bpm: 90,
    key: 'C',
    ambientTrack: 'sublevel-haze',
  },
  hex_crossing: {
    id: 'intro-hex_crossing',
    mapId: 'hex_crossing',
    title: 'Hex Crossing Intro Stinger',
    url: './assets/music/stingers/intro-hex_crossing.mp3',
    bpm: 94,
    key: 'D',
    ambientTrack: 'amber-relay',
  },
  slag_delta: {
    id: 'intro-slag_delta',
    mapId: 'slag_delta',
    title: 'Slag Delta Intro Stinger',
    url: './assets/music/stingers/intro-slag_delta.mp3',
    bpm: 86,
    key: 'Eb',
    ambientTrack: 'slag-rain',
  },
  quadrant_megaplex: {
    id: 'intro-quadrant_megaplex',
    mapId: 'quadrant_megaplex',
    title: 'Quadrant Megaplex Intro Stinger',
    url: './assets/music/stingers/intro-quadrant_megaplex.mp3',
    bpm: 76,
    key: 'C',
    ambientTrack: 'neon-underpass',
  },
  fourway_overpass: {
    id: 'intro-fourway_overpass',
    mapId: 'fourway_overpass',
    title: 'Fourway Overpass Intro Stinger',
    url: './assets/music/stingers/intro-fourway_overpass.mp3',
    bpm: 88,
    key: 'Eb',
    ambientTrack: 'chrome-horizon',
  },
  vitrix_basin: {
    id: 'intro-vitrix_basin',
    mapId: 'vitrix_basin',
    title: 'Vitrix Basin Intro Stinger',
    url: './assets/music/stingers/intro-vitrix_basin.mp3',
    bpm: 80,
    key: 'Cm',
    ambientTrack: 'vitrix-nocturne',
  },
  pentad_concourse: {
    id: 'intro-pentad_concourse',
    mapId: 'pentad_concourse',
    title: 'Pentad Concourse Intro Stinger',
    url: './assets/music/stingers/intro-pentad_concourse.mp3',
    bpm: 74,
    key: 'C',
    ambientTrack: 'dust-orbit',
  },
  pentagon_caldera: {
    id: 'intro-pentagon_caldera',
    mapId: 'pentagon_caldera',
    title: 'Pentagon Caldera Intro Stinger',
    url: './assets/music/stingers/intro-pentagon_caldera.mp3',
    bpm: 78,
    key: 'Cm',
    ambientTrack: 'ghost-frequency',
  },
  fivefold_estuary: {
    id: 'intro-fivefold_estuary',
    mapId: 'fivefold_estuary',
    title: 'Fivefold Estuary Intro Stinger',
    url: './assets/music/stingers/intro-fivefold_estuary.mp3',
    bpm: 86,
    key: 'Eb',
    ambientTrack: 'slag-rain',
  },
  pentad_ringline: {
    id: 'intro-pentad_ringline',
    mapId: 'pentad_ringline',
    title: 'Pentad Ringline Intro Stinger',
    url: './assets/music/stingers/intro-pentad_ringline.mp3',
    bpm: 76,
    key: 'C',
    ambientTrack: 'neon-underpass',
  },
  canyon_pentad: {
    id: 'intro-canyon_pentad',
    mapId: 'canyon_pentad',
    title: 'Canyon Pentad Intro Stinger',
    url: './assets/music/stingers/intro-canyon_pentad.mp3',
    bpm: 96,
    key: 'F',
    ambientTrack: 'rustbasin-drift',
  },
  six_sector_ring: {
    id: 'intro-six_sector_ring',
    mapId: 'six_sector_ring',
    title: 'Six Sector Ring Intro Stinger',
    url: './assets/music/stingers/intro-six_sector_ring.mp3',
    bpm: 74,
    key: 'C',
    ambientTrack: 'dust-orbit',
  },
  spire_citadel_hex: {
    id: 'intro-spire_citadel_hex',
    mapId: 'spire_citadel_hex',
    title: 'Spire Citadel Hex Intro Stinger',
    url: './assets/music/stingers/intro-spire_citadel_hex.mp3',
    bpm: 78,
    key: 'Cm',
    ambientTrack: 'ghost-frequency',
  },
  grand_causeway: {
    id: 'intro-grand_causeway',
    mapId: 'grand_causeway',
    title: 'Grand Causeway Intro Stinger',
    url: './assets/music/stingers/intro-grand_causeway.mp3',
    bpm: 86,
    key: 'Eb',
    ambientTrack: 'slag-rain',
  },
  orbital_graveyard: {
    id: 'intro-orbital_graveyard',
    mapId: 'orbital_graveyard',
    title: 'Orbital Graveyard Intro Stinger',
    url: './assets/music/stingers/intro-orbital_graveyard.mp3',
    bpm: 74,
    key: 'C',
    ambientTrack: 'dust-orbit',
  },
  maglev_ringline: {
    id: 'intro-maglev_ringline',
    mapId: 'maglev_ringline',
    title: 'Maglev Ringline Intro Stinger',
    url: './assets/music/stingers/intro-maglev_ringline.mp3',
    bpm: 76,
    key: 'C',
    ambientTrack: 'neon-underpass',
  },
  shattered_causeway: {
    id: 'intro-shattered_causeway',
    mapId: 'shattered_causeway',
    title: 'Shattered Causeway Intro Stinger',
    url: './assets/music/stingers/intro-shattered_causeway.mp3',
    bpm: 88,
    key: 'Eb',
    ambientTrack: 'chrome-horizon',
  },
  resonator_spire: {
    id: 'intro-resonator_spire',
    mapId: 'resonator_spire',
    title: 'Resonator Spire Intro Stinger',
    url: './assets/music/stingers/intro-resonator_spire.mp3',
    bpm: 78,
    key: 'Cm',
    ambientTrack: 'ghost-frequency',
  },
  blackout_megaplex: {
    id: 'intro-blackout_megaplex',
    mapId: 'blackout_megaplex',
    title: 'Blackout Megaplex Intro Stinger',
    url: './assets/music/stingers/intro-blackout_megaplex.mp3',
    bpm: 80,
    key: 'C',
    ambientTrack: 'vitrix-nocturne',
  },
  sunken_harbor: {
    id: 'intro-sunken_harbor',
    mapId: 'sunken_harbor',
    title: 'Sunken Harbor Intro Stinger',
    url: './assets/music/stingers/intro-sunken_harbor.mp3',
    bpm: 86,
    key: 'Eb',
    ambientTrack: 'slag-rain',
  },
  terrace_mesa: {
    id: 'intro-terrace_mesa',
    mapId: 'terrace_mesa',
    title: 'Terrace Mesa Intro Stinger',
    url: './assets/music/stingers/intro-terrace_mesa.mp3',
    bpm: 74,
    key: 'C',
    ambientTrack: 'dust-orbit',
  },
  neon_undercity: {
    id: 'intro-neon_undercity',
    mapId: 'neon_undercity',
    title: 'Neon Undercity Intro Stinger',
    url: './assets/music/stingers/intro-neon_undercity.mp3',
    bpm: 76,
    key: 'C',
    ambientTrack: 'neon-underpass',
  },
  nomad_badlands: {
    id: 'intro-nomad_badlands',
    mapId: 'nomad_badlands',
    title: 'Nomad Badlands Intro Stinger',
    url: './assets/music/stingers/intro-nomad_badlands.mp3',
    bpm: 96,
    key: 'F',
    ambientTrack: 'rustbasin-drift',
  },
  helios_commons: {
    id: 'intro-helios_commons',
    mapId: 'helios_commons',
    title: 'Helios Commons Intro Stinger',
    url: './assets/music/stingers/intro-helios_commons.mp3',
    bpm: 100,
    key: 'D',
    ambientTrack: 'solarpunk-canopy-morning',
  },
};

export function getStingerDisplayLabel(stingerId: string, fallback?: string): string {
  const disc = DISCOVERY_STINGERS.find((s) => s.id === stingerId);
  const intro = disc
    ? undefined
    : (MAP_INTRO_STINGERS[stingerId] ?? Object.values(MAP_INTRO_STINGERS).find((s) => s.id === stingerId));
  const resolvedId = disc?.id ?? intro?.id ?? stingerId;
  const canonical = fallback ?? disc?.title ?? intro?.title ?? stingerId;
  return t(`music.stinger.${resolvedId}`, undefined, canonical);
}

/** Curated companion cues for operations that share an existing soundtrack and its ambient hand-over. */
export const OPERATION_INTRO_CUES: Readonly<Record<string, string>> = {
  bastion_caldera: 'vitrix_basin',
  spire_causeway: 'fourway_overpass',
  deadlock_precinct: 'neon_undercity',
  caravan_wastes: 'nomad_badlands',
  monolith_citadel: 'caldera',
  iron_bastion: 'quadrant_megaplex',
  gauntlet_blackout: 'blackout_megaplex',
  gauntlet_cryo_pass: 'rustbasin',
  gauntlet_causeway: 'shattered_causeway',
};

export function resolveIntroStinger(mapId?: string, themeMusic?: string): MapIntroStingerSpec {
  const cue = mapId && Object.hasOwn(OPERATION_INTRO_CUES, mapId) ? OPERATION_INTRO_CUES[mapId] : mapId;
  let spec: MapIntroStingerSpec;
  if (cue && Object.hasOwn(MAP_INTRO_STINGERS, cue)) {
    spec = MAP_INTRO_STINGERS[cue];
  } else {
    const key = (themeMusic || '').toLowerCase();
    const pack = THEME_MUSIC_PACKS[key];
    if (pack === SOLARPUNK_PACK || key.includes('solarpunk') || key.includes('helios')) {
      spec = MAP_INTRO_STINGERS.helios_commons;
    } else if (
      pack === BLACKOUT_PACK ||
      key.includes('megacity') ||
      key.includes('blackout') ||
      key.includes('neon') ||
      key.includes('ringline')
    ) {
      spec = MAP_INTRO_STINGERS.blackout_megaplex;
    } else if (
      pack === HARBOR_PACK ||
      key.includes('acid') ||
      key.includes('harbor') ||
      key.includes('sunken') ||
      key.includes('toxic')
    ) {
      spec = MAP_INTRO_STINGERS.slag_delta;
    } else if (
      pack === VOLTAIC_PACK ||
      key.includes('voltaic') ||
      key.includes('reactor') ||
      key.includes('smelter') ||
      key.includes('citadel')
    ) {
      spec = MAP_INTRO_STINGERS.caldera;
    } else {
      spec = MAP_INTRO_STINGERS.rustbasin;
    }
  }
  const title = getStingerDisplayLabel(spec.id, spec.title);
  return title === spec.title ? spec : { ...spec, title };
}
