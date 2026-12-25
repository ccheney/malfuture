/**
 * Adaptive Dual-Deck Music Engine for MALFUTURE.
 * Handles menu faction previews, ambient base-building rotation, combat escalation
 * with hysteresis, smooth dual-<audio> crossfades, and graceful missing-track fallback.
 */
import { getLocale, t } from '../i18n/format.js';
import { resolveAssetUrl } from './assetUrl.js';
import { AUDIBLE_LEVEL, audioRetryDelayMs, probeAudioFile } from './audioLoading.js';
import { EXPANSION_MUSIC_TRACKS } from './expansionAudio.js';
import { WAVE2_MUSIC_TRACKS } from './wave2Audio.js';

export type MusicMode = 'menu' | 'ambient' | 'battle' | 'cataclysm';
export type MusicPoolMode = MusicMode | 'beatless';

export interface MusicTrack {
  id: string;
  title: string;
  url: string;
  bpm: number;
  mood: 'ambient' | 'battle' | 'cataclysm' | string;
  beatless?: boolean;
  tag: string;
  themeScope?: 'solarpunk';
  available: boolean;
}

export interface MusicMapSlot {
  ambient: string;
  beatless: string;
  battle: string;
  cataclysm?: readonly string[];
  exclusivePool?: boolean;
}

export interface MusicCatalog {
  tracks: Record<string, MusicTrack>;
  maps: Record<string, MusicMapSlot>;
  factions: Record<string, MusicMapSlot>;
}

export interface MusicCatalogEntry {
  id: string;
  title: string;
  mood: string;
  beatless: boolean;
  bpm: number;
  tag: string;
}

export interface MusicEngineOptions {
  volume?: number;
  masterVolume?: number;
  crossfadeSec?: number;
  battleExitCrossfadeSec?: number;
}

export interface VoiceDuckOptions {
  factor?: number;
  attackSec?: number;
  releaseSec?: number;
  holdMs?: number;
  immediate?: boolean;
}

export interface MusicContextOptions {
  mode?: MusicMode;
  mapId?: string;
  mapSeed?: string | number;
  factionId?: string;
  themeMusic?: string;
  immediate?: boolean;
  /** The match has ended: settle on the mode given and drop combat heat, whatever mode came before. */
  matchOver?: boolean;
}

export interface DiscoveryStingerSpec {
  id: string;
  title: string;
  url: string;
  kitIds: readonly string[];
}

export interface MapIntroStingerSpec {
  id: string;
  mapId: string;
  title: string;
  url: string;
  bpm: number;
  key: string;
  ambientTrack: string;
}

export interface PlayTrackOptions {
  manual?: boolean;
  immediate?: boolean;
}

export interface MusicEngineState {
  unlocked: boolean;
  muted: boolean;
  pauseMuted: boolean;
  effectivelyMuted: boolean;
  volume: number;
  masterVolume: number;
  mode: MusicMode;
  manualMode: boolean;
  trackMood: string;
  totalTracks: number;
  mapId: string;
  factionId: string;
  trackId: string;
  title: string;
  bpm: number;
  tag: string;
  combatHeat: number;
  playing: boolean;
  readyState: number;
  crossfading: boolean;
  voiceDucking: boolean;
  voiceDuckFactor: number;
  inputDucking: boolean;
  inputDuckFactor: number;
}

interface MusicDeckAudio extends HTMLAudioElement {
  _loadSeq: number;
  _ready: boolean;
  _expectedTrackId: string | null;
  _mediaSource?: MediaElementAudioSourceNode | null;
  _gainNode?: GainNode | null;
  /** True once this deck's gain node feeds the shared music bus. */
  _webAudioRouted?: boolean;
}

interface CrossfadeState {
  active: boolean;
  elapsed: number;
  duration: number;
  fromIdx: number;
  toIdx: number;
}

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
const AMBIENT_TRACK_COUNT = Object.values(TRACK_MAP).filter(
  (t) => t && t.available !== false && t.mood === 'ambient' && !t.themeScope
).length;
const SOLARPUNK_AMBIENT_TRACK_COUNT = Object.values(TRACK_MAP).filter(
  (t) => t && t.available !== false && t.mood === 'ambient' && t.themeScope === 'solarpunk'
).length;

const RECENT_STORAGE_KEY = 'malfuture_music_recent_v1';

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
const MAX_RECENT_PER_MOOD = 6;
/** Fresh loads of one track the server does have, before the music moves on to another. */
const MAX_TRACK_RELOADS = 2;
/** Music that should be playing but has not moved or loaded anything for this long is started again. */
const STUCK_SEC = 20;
/** After four tracks in a row have failed, how long until the music tries once more. */
const GIVEN_UP_SEC = 300;
let _memoryRecentTracks: string[] = [];

/** Changes whenever a deck plays or loads something. */
function trackProgress(deck: HTMLAudioElement): number {
  const { buffered } = deck;
  return (deck.currentTime || 0) + (buffered?.length ? buffered.end(buffered.length - 1) : 0);
}

export class MusicEngine {
  volume: number;
  masterVolume: number;
  crossfadeSec: number;
  battleExitCrossfadeSec: number;
  /** The player's own mute. With it on, or a volume at zero, no track or stinger loads. */
  muted: boolean;
  /** Silent because other music has the floor (a campaign, the pentad opening); tracks still load and run on. */
  suppressed: boolean;
  pauseMuted: boolean;
  unlocked: boolean;
  mode: MusicMode;
  manualMode: boolean;
  mapId: string;
  mapSeed: string;
  factionId: string;
  themeMusic: string;
  combatHeat: number;
  sustainedCombatSec: number;
  calmSec: number;
  private _discoveredStingers: Set<string>;
  /** False until the first discovery check of a match has recorded what the fog already shows. */
  private _discoverySeeded: boolean;
  private _stingerEl: HTMLAudioElement | null;
  private _introStingerEl: HTMLAudioElement | null;
  private _introStingerSpecId: string | null;
  private _introStingerFadeTimer: ReturnType<typeof setInterval> | null;
  private _shuffleBag: string[];
  private _allTracksBag: string[];
  private _allTracksIndex: number;
  private _poolIndex: number;
  private _currentTrackId: string;
  _pendingStart: boolean;
  private _loadSeq: number;
  /** True when the current track was not loaded because nobody could hear it. */
  private _loadDeferred: boolean;
  private _resumeOnWake: boolean;
  private _consecutiveErrors: number;
  private _connectionFailures: number;
  private _trackReloads: number;
  private _errorRetryTimer: ReturnType<typeof setTimeout> | null;
  private _retryTrack: (() => void) | null;
  private _stuckSec: number;
  private _progress: number;
  private _decks: [MusicDeckAudio, MusicDeckAudio];
  private _activeIdx: number;
  private _fade: CrossfadeState;
  private _voiceDuckActive: boolean;
  private _voiceDuckTarget: number;
  private _voiceDuckCurrent: number;
  private _voiceDuckTauSec: number;
  private _voiceDuckTimer: ReturnType<typeof setTimeout> | null;
  private _inputDuckActive: boolean;
  private _inputDuckTarget: number;
  private _inputDuckCurrent: number;
  private _inputDuckTauSec: number;
  private _webAudioCtx: AudioContext | null;
  private _webAudioDest: AudioNode | null;
  private _webAudioLowpass: BiquadFilterNode | null;
  private _webAudioConnected: boolean;
  private _defeatMixActive: boolean;
  private _cachedState: MusicEngineState | null;
  private _cachedStateKey: string;

  constructor({
    volume = 0.5,
    masterVolume = 0.85,
    crossfadeSec = 2.0,
    battleExitCrossfadeSec = 1.0,
  }: MusicEngineOptions = {}) {
    this.volume = volume;
    this.masterVolume = masterVolume;
    this.crossfadeSec = crossfadeSec;
    this.battleExitCrossfadeSec = battleExitCrossfadeSec;
    this.muted = false;
    this.suppressed = false;
    this.pauseMuted = false;
    this.unlocked = false;

    this.mode = 'menu'; // 'menu' | 'ambient' | 'battle' | 'cataclysm'
    this.manualMode = false;
    this.mapId = 'rustbasin';
    this.mapSeed = '';
    this.factionId = 'ironbloom';
    this.themeMusic = '';

    this.combatHeat = 0;
    this.sustainedCombatSec = 0;
    this.calmSec = 0;
    this._discoveredStingers = new Set();
    this._discoverySeeded = false;
    this._stingerEl = null;
    this._introStingerEl = null;
    this._introStingerSpecId = null;
    this._introStingerFadeTimer = null;

    this._shuffleBag = [];
    this._allTracksBag = [];
    this._allTracksIndex = 0;
    this._poolIndex = 0;
    this._currentTrackId = '';
    this._resetShuffleBag(this.mode);
    this._currentTrackId = this._shuffleBag[0] || 'rustbasin-drift';
    if (this._currentTrackId) {
      this._recordRecentTrack(this._currentTrackId);
    }
    this._pendingStart = true;

    this._loadSeq = 0;
    this._loadDeferred = false;
    this._resumeOnWake = false;
    this._consecutiveErrors = 0;
    this._connectionFailures = 0;
    this._trackReloads = 0;
    this._errorRetryTimer = null;
    this._retryTrack = null;
    this._stuckSec = 0;
    this._progress = 0;

    this._decks = [this._createDeck(0), this._createDeck(1)];
    this._activeIdx = 0;
    this._cachedState = null;
    this._cachedStateKey = '';
    this._fade = {
      active: false,
      elapsed: 0,
      duration: crossfadeSec,
      fromIdx: 1,
      toIdx: 0,
    };

    // Automatic voice ducking envelope (~-5 dB when faction voices speak)
    this._voiceDuckActive = false;
    this._voiceDuckTarget = 1.0;
    this._voiceDuckCurrent = 1.0;
    this._voiceDuckTauSec = 0.04;
    this._voiceDuckTimer = null;

    // Push-to-talk microphone input ducking envelope
    this._inputDuckActive = false;
    this._inputDuckTarget = 1.0;
    this._inputDuckCurrent = 1.0;
    this._inputDuckTauSec = 0.04;
    this._webAudioCtx = null;
    this._webAudioDest = null;
    this._webAudioLowpass = null;
    this._webAudioConnected = false;
    this._defeatMixActive = false;
  }

  attachWebAudio(
    ctx: AudioContext | null,
    destination: AudioNode | null,
    lowpass: BiquadFilterNode | null = null
  ): boolean {
    if (
      !ctx ||
      !destination ||
      typeof ctx.createMediaElementSource !== 'function' ||
      typeof ctx.createGain !== 'function'
    ) {
      return false;
    }
    this._webAudioCtx = ctx;
    this._webAudioDest = destination;
    this._webAudioLowpass = lowpass;
    let connectedCount = 0;
    for (const deck of this._decks) {
      if (!deck) continue;
      try {
        if (!deck._mediaSource) {
          deck._mediaSource = ctx.createMediaElementSource(deck);
        }
        if (!deck._gainNode) {
          deck._gainNode = ctx.createGain();
          deck._gainNode.gain.value = 0;
          deck._mediaSource.connect(deck._gainNode);
        } else {
          try {
            deck._gainNode.disconnect();
          } catch {}
        }
        deck._gainNode.connect(destination);
        deck._webAudioRouted = true;
        connectedCount++;
      } catch {
        // This deck stays on its element volume. A deck routed before it keeps its gain node:
        // its element now plays only through the graph, so dropping the route would silence it.
        deck._webAudioRouted = false;
      }
    }
    this._webAudioConnected = connectedCount > 0;
    this._applyDeckVolumes();
    if (connectedCount > 0) this._syncMusicFilter();
    return connectedCount > 0;
  }

  setDefeatMixActive(active: boolean): void {
    this._defeatMixActive = Boolean(active);
    if (!this._defeatMixActive) {
      this._syncMusicFilter();
    }
  }

  private _syncMusicFilter(): void {
    if (!this._webAudioConnected || !this._webAudioLowpass || !this._webAudioCtx) return;
    if (this._defeatMixActive) return;
    const now = this._webAudioCtx.currentTime || 0;
    const isPauseMuffled = this.pauseMuted && this.mode !== 'menu' && !this.muted && !this.suppressed;
    const targetFreq = isPauseMuffled ? 520 : 20000;
    const tau = isPauseMuffled ? 0.08 : 0.14;
    this._webAudioLowpass.frequency.cancelScheduledValues?.(now);
    if (typeof this._webAudioLowpass.frequency.setTargetAtTime === 'function') {
      this._webAudioLowpass.frequency.setTargetAtTime(targetFreq, now, tau);
    } else {
      this._webAudioLowpass.frequency.value = targetFreq;
    }
  }

  private _computeTargetMusicVolume(): number {
    const duck = Math.min(this._voiceDuckCurrent ?? 1.0, this._inputDuckCurrent ?? 1.0);
    if (this._webAudioConnected) {
      if (this.muted || this.suppressed) return 0;
      const pauseFactor = this.pauseMuted && this.mode !== 'menu' ? 0.22 : 1.0;
      return this.volume * this.masterVolume * duck * pauseFactor;
    }
    return this.isEffectivelyMuted() ? 0 : this.volume * this.masterVolume * duck;
  }

  private _setDeckLevel(deck: MusicDeckAudio | undefined, level: number, immediate = false): void {
    if (!deck) return;
    const clamped = Math.max(0, Math.min(1, level));
    if (deck._webAudioRouted && deck._gainNode && this._webAudioCtx) {
      deck.volume = 1;
      const now = this._webAudioCtx.currentTime || 0;
      const g = deck._gainNode.gain;
      g.cancelScheduledValues?.(now);
      if (!immediate && typeof g.setTargetAtTime === 'function') {
        g.setTargetAtTime(clamped, now, 0.035);
      } else {
        g.value = clamped;
      }
    } else if (this._webAudioConnected && this.isEffectivelyMuted()) {
      // A deck left off the graph has no pause filter, so it mutes where routed decks muffle.
      deck.volume = 0;
    } else {
      deck.volume = clamped;
    }
  }

  private _clearVoiceDuckTimer(): void {
    if (this._voiceDuckTimer !== null) {
      clearTimeout(this._voiceDuckTimer);
      this._voiceDuckTimer = null;
    }
  }

  /**
   * Smoothly duck music during faction voice transmissions and restore afterward.
   */
  setVoiceDucking(
    active: boolean,
    { factor = 0.56, attackSec = 0.04, releaseSec = 0.25, holdMs = 0, immediate = false }: VoiceDuckOptions = {}
  ): void {
    this._clearVoiceDuckTimer();
    const isActive = Boolean(active);
    this._voiceDuckActive = isActive;
    const clampedFactor = Math.max(0.1, Math.min(1, Number.isFinite(factor) ? factor : 0.56));
    this._voiceDuckTarget = isActive ? clampedFactor : 1.0;
    this._voiceDuckTauSec = Math.max(0.01, isActive ? attackSec : releaseSec);
    if (immediate) {
      this._voiceDuckCurrent = this._voiceDuckTarget;
      this._applyDeckVolumes();
    }
    if (isActive && holdMs > 0) {
      this._voiceDuckTimer = setTimeout(() => {
        this._voiceDuckTimer = null;
        this.setVoiceDucking(false, { releaseSec });
      }, holdMs);
    }
  }

  /**
   * Smoothly duck music while the player holds the push-to-talk voice command mic.
   */
  setInputDucking(
    active: boolean,
    { factor = 0.28, attackSec = 0.04, releaseSec = 0.2, immediate = false }: VoiceDuckOptions = {}
  ): void {
    const isActive = Boolean(active);
    this._inputDuckActive = isActive;
    const clampedFactor = Math.max(0.05, Math.min(1, Number.isFinite(factor) ? factor : 0.28));
    this._inputDuckTarget = isActive ? clampedFactor : 1.0;
    this._inputDuckTauSec = Math.max(0.01, isActive ? attackSec : releaseSec);
    if (immediate) {
      this._inputDuckCurrent = this._inputDuckTarget;
      this._applyDeckVolumes();
    }
  }

  private _clearErrorRetryTimer(): void {
    if (this._errorRetryTimer !== null) {
      clearTimeout(this._errorRetryTimer);
      this._errorRetryTimer = null;
    }
    this._retryTrack = null;
  }

  private _createDeck(idx: number): MusicDeckAudio {
    const audio = new Audio() as MusicDeckAudio;
    audio.preload = 'auto';
    audio.loop = false;
    audio.volume = 0;
    audio._loadSeq = 0;
    audio._ready = false;
    audio._expectedTrackId = null;

    const markReady = (): void => {
      if (
        audio._loadSeq === this._loadSeq &&
        audio.dataset?.trackId &&
        audio.dataset.trackId === audio._expectedTrackId
      ) {
        audio._ready = true;
        this._consecutiveErrors = 0;
        this._connectionFailures = 0;
      }
    };

    audio.addEventListener('loadedmetadata', markReady);
    audio.addEventListener('canplay', markReady);

    audio.addEventListener('ended', () => {
      if (
        this._activeIdx === idx &&
        !this._fade.active &&
        audio._ready &&
        audio._loadSeq === this._loadSeq &&
        audio.dataset?.trackId === this._currentTrackId &&
        audio.currentTime > 1.0
      ) {
        this._advanceTrack(false);
      }
    });

    audio.addEventListener('error', () => {
      const errCode = audio.error?.code;
      if (audio._loadSeq !== this._loadSeq || this._activeIdx !== idx || !audio.src || errCode === 1) {
        return;
      }

      this._recoverTrack(audio, errCode);
    });

    return audio;
  }

  /**
   * A track failed. If the server cannot be reached, keep asking, further and further apart, and pick
   * the track up where it stopped. If the file is missing or does not decode, move on to another track.
   */
  private _recoverTrack(deck: MusicDeckAudio, errCode: number | undefined): void {
    this._clearErrorRetryTimer();
    const seq = this._loadSeq;
    const trackId = deck._expectedTrackId ?? '';
    const stoppedAt = deck.currentTime || 0;
    const progress = trackProgress(deck);
    const retry = async (): Promise<void> => {
      this._clearErrorRetryTimer();
      if (this._loadSeq !== seq || trackId !== this._currentTrackId) return;
      if (!this._isWanted()) {
        this._deferLoad();
        return;
      }
      const file = errCode === 3 ? 'broken' : await probeAudioFile(resolveAssetUrl(TRACK_MAP[trackId].url));
      if (this._loadSeq !== seq) return;
      // A deck that was only stuck, not broken, may have moved on by itself.
      if (!deck.error && trackProgress(deck) !== progress) return;
      if (file === 'unreachable') {
        this._connectionFailures++;
        this._recoverTrack(deck, errCode);
        return;
      }
      if (file === 'found' && this._trackReloads < MAX_TRACK_RELOADS) {
        this._trackReloads++;
        this._loadDeck(deck, trackId, stoppedAt);
        if (this.unlocked) this._safePlay(deck);
        return;
      }
      if (file === 'missing') TRACK_MAP[trackId].available = false;
      this._consecutiveErrors++;
      if (this._consecutiveErrors <= 3) this._ensureValidTrack(false);
    };
    this._retryTrack = () => void retry();
    this._errorRetryTimer = setTimeout(this._retryTrack, audioRetryDelayMs(this._connectionFailures));
  }

  /** The browser says the connection is back: retry a failed track now. */
  retryLoads(): void {
    if (!this._retryTrack) return;
    this._connectionFailures = 0;
    this._retryTrack();
  }

  private _fisherYatesShuffle<T>(items: readonly T[]): T[] {
    const arr = items.slice();
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = arr[i];
      arr[i] = arr[j];
      arr[j] = tmp;
    }
    return arr;
  }

  private _trimRecentByMood(list: readonly string[]): string[] {
    const counts = { ambient: 0, battle: 0, cataclysm: 0 };
    const keptRev: string[] = [];
    for (let i = list.length - 1; i >= 0; i--) {
      const id = list[i];
      const track = TRACK_MAP[id];
      if (!track) continue;
      const mood = track.mood === 'cataclysm' ? 'cataclysm' : track.mood === 'battle' ? 'battle' : 'ambient';
      if (counts[mood] < MAX_RECENT_PER_MOOD) {
        counts[mood]++;
        keptRev.push(id);
      }
    }
    return keptRev.reverse();
  }

  private _loadRecentTracks(): string[] {
    try {
      if (typeof localStorage !== 'undefined' && localStorage) {
        const raw = localStorage.getItem(RECENT_STORAGE_KEY);
        if (raw) {
          const parsed: unknown = JSON.parse(raw);
          if (Array.isArray(parsed)) {
            const valid = parsed.filter((id): id is string => typeof id === 'string' && Boolean(TRACK_MAP[id]));
            return this._trimRecentByMood(valid);
          }
        }
        return [];
      }
    } catch {
      // Ignore storage read errors (private browsing / sandboxed iframes)
    }
    return this._trimRecentByMood(_memoryRecentTracks);
  }

  private _recordRecentTrack(trackId: string): void {
    if (!trackId || !TRACK_MAP[trackId]) return;
    const recent = this._loadRecentTracks().filter((id) => id !== trackId);
    recent.push(trackId);
    const trimmed = this._trimRecentByMood(recent);
    _memoryRecentTracks = trimmed.slice();
    try {
      if (typeof localStorage !== 'undefined' && localStorage) {
        localStorage.setItem(RECENT_STORAGE_KEY, JSON.stringify(trimmed));
      }
    } catch {
      // Ignore storage write errors (quota / private browsing)
    }
  }

  private _getExclusiveSlot(mode: MusicPoolMode = this.mode): MusicMapSlot | undefined {
    if (mode === 'menu') return undefined;
    const mapSlot = SOUNDTRACK_CATALOG.maps[this.mapId];
    if (mapSlot?.exclusivePool) return mapSlot;
    const themeSlot = this.themeMusic ? THEME_MUSIC_PACKS[this.themeMusic] : undefined;
    if (themeSlot?.exclusivePool) return themeSlot;
    return undefined;
  }

  private _pickAvailableUnique(ids: readonly (string | undefined)[]): string[] {
    const out: string[] = [];
    for (const id of ids) {
      if (!id || out.includes(id)) continue;
      const track = TRACK_MAP[id];
      if (track && track.available !== false) {
        out.push(id);
      }
    }
    return out;
  }

  /**
   * Shuffle `ids` so tracks not heard lately come first in random order, then recently heard ones from
   * the least to the most recent, with the current track last. A change of song never repeats the
   * song just heard while another is available.
   */
  private _shuffleFreshFirst(ids: readonly string[]): string[] {
    const recent = this._loadRecentTracks();
    const recentRank = new Map<string, number>();
    recent.forEach((id, i) => recentRank.set(id, i));
    if (this._currentTrackId) recentRank.set(this._currentTrackId, recent.length);
    const fresh = ids.filter((id) => !recentRank.has(id));
    const heard = ids.filter((id) => recentRank.has(id));
    heard.sort((a, b) => (recentRank.get(a) ?? 0) - (recentRank.get(b) ?? 0));
    return [...this._fisherYatesShuffle(fresh), ...heard];
  }

  /**
   * The play order for a mode. The map's and theme pack's own tracks lead only when `preferMapSlots` is
   * set, at the start of a match; every later change of song (into battle, cataclysm or back to calm,
   * or a finished bag) shuffles the whole mood. Maps with `exclusivePool` shuffle strictly among their
   * own songs and ignore the rest of the catalog.
   */
  private _resolvePool(mode: MusicPoolMode = this.mode, preferMapSlots = false): string[] {
    const mapSlot = mode !== 'menu' && preferMapSlots ? SOUNDTRACK_CATALOG.maps[this.mapId] : undefined;
    const factionSlot = mode === 'menu' && this.factionId ? SOUNDTRACK_CATALOG.factions[this.factionId] : undefined;
    const exclusiveSlot = this._getExclusiveSlot(mode);

    // Strictly isolated theme pool (e.g., Helios Commons Solarpunk): shuffle only this map's songs, ignore all others.
    if (exclusiveSlot) {
      if (mode === 'cataclysm') {
        const cat = this._shuffleFreshFirst(this._pickAvailableUnique(exclusiveSlot.cataclysm ?? []));
        const battle = this._pickAvailableUnique([exclusiveSlot.battle]).filter((id) => !cat.includes(id));
        return [...cat, ...battle];
      }
      if (mode === 'battle') {
        const battle = this._pickAvailableUnique([exclusiveSlot.battle]);
        const cat = this._pickAvailableUnique(exclusiveSlot.cataclysm ?? []).filter((id) => !battle.includes(id));
        if (preferMapSlots) {
          return [...battle, ...this._shuffleFreshFirst(cat)];
        }
        return this._shuffleFreshFirst([...battle, ...cat]);
      }
      if (mode === 'beatless') {
        return this._pickAvailableUnique([exclusiveSlot.beatless]);
      }
      const calm = this._pickAvailableUnique([exclusiveSlot.ambient, exclusiveSlot.beatless]);
      return preferMapSlots ? calm : this._shuffleFreshFirst(calm);
    }

    // Standard (non-exclusive) pool: filter out all theme-scoped tracks so Solarpunk never leaks into cyberpunk maps or menu.
    if (mode === 'cataclysm') {
      const avail = Object.values(TRACK_MAP).filter((t) => t && t.available !== false && !t.themeScope);
      const cat = avail.filter((t) => t.mood === 'cataclysm').map((t) => t.id);
      if (cat.length > 0) {
        return this._shuffleFreshFirst(cat);
      }
      const battle = avail.filter((t) => t.mood === 'battle').map((t) => t.id);
      return this._shuffleFreshFirst(battle);
    }

    const allAvail = Object.values(TRACK_MAP).filter((t) => t && t.available !== false && !t.themeScope);
    let moodAvail: MusicTrack[];
    if (mode === 'battle') {
      moodAvail = allAvail.filter((t) => t.mood === 'battle' || t.mood === 'cataclysm');
    } else if (mode === 'beatless') {
      moodAvail = allAvail.filter((t) => t.mood === 'ambient' && Boolean(t.beatless));
    } else {
      moodAvail = allAvail.filter((t) => t.mood === 'ambient');
    }

    const eligibleIds = (moodAvail.length > 0 ? moodAvail : allAvail).map((t) => t.id);
    const eligibleSet = new Set(eligibleIds);

    const preferredIds: string[] = [];
    if (mapSlot) {
      const candidates =
        mode === 'battle'
          ? [mapSlot.battle]
          : mode === 'beatless'
            ? [mapSlot.beatless]
            : [mapSlot.ambient, mapSlot.beatless];
      for (const id of candidates) {
        if (id && eligibleSet.has(id) && !preferredIds.includes(id)) {
          preferredIds.push(id);
        }
      }
    }
    if (factionSlot) {
      for (const id of [factionSlot.ambient, factionSlot.beatless]) {
        if (id && eligibleSet.has(id) && !preferredIds.includes(id)) {
          preferredIds.push(id);
        }
      }
    }
    // The map's own slots lead (#35); its theme pack's tracks follow in the same pool, and lead on a
    // procedural map, which has no slots of its own (#92).
    const themeSlot =
      mode !== 'menu' && preferMapSlots && this.themeMusic ? THEME_MUSIC_PACKS[this.themeMusic] : undefined;
    if (themeSlot) {
      const themeCandidates =
        mode === 'battle'
          ? [themeSlot.battle]
          : mode === 'beatless'
            ? [themeSlot.beatless]
            : [themeSlot.ambient, themeSlot.beatless];
      for (const id of themeCandidates) {
        if (id && eligibleSet.has(id) && !preferredIds.includes(id)) {
          preferredIds.push(id);
        }
      }
    }

    const preferredSet = new Set(preferredIds);
    const restIds = eligibleIds.filter((id) => !preferredSet.has(id));

    return [...preferredIds, ...this._shuffleFreshFirst(restIds)];
  }

  private _resolveAllTracksPool(): string[] {
    const exclusiveSlot = this._getExclusiveSlot(this.mode);
    if (exclusiveSlot) {
      const calm = this._pickAvailableUnique([exclusiveSlot.ambient, exclusiveSlot.beatless]).filter(
        (id) => TRACK_MAP[id]?.mood === 'ambient'
      );
      return this._shuffleFreshFirst(calm);
    }
    // Only calm/ambient non-scoped tracks belong in the standard jukebox shuffle list; battle/cataclysm tracks play strictly in combat
    const calmAvail = Object.values(TRACK_MAP).filter(
      (t) => t && t.available !== false && !t.themeScope && t.mood === 'ambient'
    );
    return this._shuffleFreshFirst(calmAvail.map((t) => t.id));
  }

  getCatalog(): MusicCatalogEntry[] {
    // Expose only calm/ambient tracks matching the active map's theme scope; battle music plays strictly in battle
    return listAmbientSoundtrackTracks(true, this._getExclusiveSlot(this.mode) ? 'solarpunk' : null);
  }

  private _resetAllTracksBag(): string[] {
    this._allTracksBag = this._resolveAllTracksPool();
    this._allTracksIndex = 0;
    return this._allTracksBag;
  }

  private _resetShuffleBag(mode: MusicMode = this.mode, preferMapSlots = false): string[] {
    this._shuffleBag = this._resolvePool(mode, preferMapSlots);
    this._poolIndex = 0;
    return this._shuffleBag;
  }

  tryAutoplay(onStateChange: ((state: MusicEngineState) => void) | null = null): Promise<boolean> {
    if (!this._currentTrackId) {
      const bag = this._resetShuffleBag(this.mode);
      if (bag.length > 0) this._currentTrackId = bag[0];
    }
    const track = TRACK_MAP[this._currentTrackId];
    if (!track || track.available === false) return Promise.resolve(false);

    const deck = this._decks[this._activeIdx];
    if (!deck) return Promise.resolve(false);

    if (!this._isWanted()) {
      this._pendingStart = true;
      onStateChange?.(this.getState());
      return Promise.resolve(false);
    }
    if (deck.dataset?.trackId !== track.id || !deck.src || this._loadDeferred || deck.error) {
      this._loadDeck(deck, track.id);
    }
    this._setDeckLevel(deck, this._computeTargetMusicVolume(), true);

    if (this.isEffectivelyMuted()) {
      this._pendingStart = true;
      onStateChange?.(this.getState());
      return Promise.resolve(false);
    }

    try {
      const p = deck.play();
      if (p && typeof p.then === 'function') {
        return p
          .then(() => {
            this.unlocked = true;
            this._pendingStart = false;
            // The track may have been changed while this one was starting.
            if (track.id !== this._currentTrackId) this._playTrackOnAlternateDeck(this._currentTrackId, true);
            onStateChange?.(this.getState());
            return true;
          })
          .catch(() => {
            // A key press may have started the music while this was waiting for the file.
            if (!this.unlocked) this._pendingStart = true;
            onStateChange?.(this.getState());
            return false;
          });
      }
      this.unlocked = true;
      this._pendingStart = false;
      onStateChange?.(this.getState());
      return Promise.resolve(true);
    } catch {
      this.unlocked = false;
      this._pendingStart = true;
      onStateChange?.(this.getState());
      return Promise.resolve(false);
    }
  }

  unlock(): void {
    if (!this.unlocked) {
      this.unlocked = true;
    }
    if (this._pendingStart) {
      this._pendingStart = false;
      const deck = this._decks[this._activeIdx];
      if (deck && deck.dataset?.trackId === this._currentTrackId && deck.src && !this._loadDeferred && !deck.error) {
        this._applyDeckVolumes();
        this._safePlay(deck);
      } else {
        this._playTrackOnAlternateDeck(this._currentTrackId, true);
      }
    } else {
      const deck = this._decks[this._activeIdx];
      if (deck && deck.paused && deck.src && !this._loadDeferred && !this.isEffectivelyMuted()) {
        this._safePlay(deck);
      }
    }
  }

  setContext({
    mode,
    mapId,
    mapSeed,
    factionId,
    themeMusic,
    immediate = false,
    matchOver = false,
  }: MusicContextOptions = {}): void {
    const prevMode = this.mode;
    let changed = false;
    let modeChanged = false;
    const isMatchStart = mapId !== undefined || mapSeed !== undefined;

    // The mode is taken as given. The cataclysm exit picks battle or ambient itself from the
    // combat heat, and the end of a match asks for ambient and means it.
    const nextMode = mode;

    if (nextMode && nextMode !== this.mode) {
      this.mode = nextMode;
      changed = true;
      modeChanged = true;
    }
    if (mapId && mapId !== this.mapId) {
      this.mapId = mapId;
      changed = true;
    }
    if (mapSeed !== undefined) {
      const nextSeed = String(mapSeed ?? '');
      if (nextSeed !== this.mapSeed) {
        this.mapSeed = nextSeed;
        changed = true;
      }
    }
    if (factionId && factionId !== this.factionId) {
      this.factionId = factionId;
      changed = true;
    }
    if (themeMusic !== undefined && themeMusic !== this.themeMusic) {
      this.themeMusic = themeMusic || '';
      changed = true;
    }
    if (isMatchStart) {
      this._discoveredStingers.clear();
      this._discoverySeeded = false;
    }

    if (nextMode === 'menu' || isMatchStart || matchOver || (nextMode === 'ambient' && prevMode !== 'cataclysm')) {
      this.combatHeat = 0;
      this.sustainedCombatSec = 0;
      this.calmSec = 0;
    }

    if (modeChanged) {
      this._applyDeckVolumes();
      this._syncMusicFilter();
    }

    if (!changed && !isMatchStart) return;

    // On initial locked boot in menu mode, keep the fresh track already shuffled in constructor
    if (this._pendingStart && !this.unlocked && !modeChanged && prevMode === 'menu' && this.mode === 'menu') {
      return;
    }

    if (isMatchStart || modeChanged) {
      this._resetAllTracksBag();
    }
    // The map's own song opens a match; every later change of mode shuffles.
    const bag = this._resetShuffleBag(this.mode, isMatchStart);
    const targetId = bag[0];
    if (targetId && (isMatchStart || targetId !== this._currentTrackId)) {
      this._switchToTrack(targetId, immediate, isMatchStart);
    }
  }

  previewFaction(factionId: string): void {
    if (!factionId || !SOUNDTRACK_CATALOG.factions[factionId]) return;
    const changed = factionId !== this.factionId;
    this.factionId = factionId;
    if (this.mode !== 'menu' || !changed) return;
    const bag = this._resetShuffleBag('menu');
    const targetId = bag[0];
    if (targetId && targetId !== this._currentTrackId) {
      this._switchToTrack(targetId, false);
    }
  }

  notifyCombat(weight = 1, urgent = false): void {
    if (this.mode === 'menu' || this.manualMode) return;
    this.combatHeat = Math.min(8.5, this.combatHeat + weight);
    if (urgent) {
      this.combatHeat = Math.max(this.combatHeat, 6.0);
      this.sustainedCombatSec = Math.max(this.sustainedCombatSec, 1.8);
    }
  }

  playTrack(trackId: string, { manual = true, immediate = false }: PlayTrackOptions = {}): boolean {
    const track = TRACK_MAP[trackId];
    if (!track || track.available === false) return false;
    if (manual && track.mood !== 'ambient') return false;
    this.manualMode = Boolean(manual);
    this._clearErrorRetryTimer();
    if (!this._allTracksBag || this._allTracksBag.length === 0) {
      this._resetAllTracksBag();
    }
    const idx = this._allTracksBag.indexOf(trackId);
    if (idx >= 0) this._allTracksIndex = idx;
    this._switchToTrack(trackId, immediate, true);
    return true;
  }

  setManualMode(enabled: boolean): void {
    this.manualMode = Boolean(enabled);
    if (!this.manualMode) {
      this._resetShuffleBag(this.mode);
    }
  }

  private _stepAllTracks(dir = 1): void {
    // During active combat in Auto-Mood mode, skip within combat tracks; otherwise strictly shuffle calm ambient tracks
    if (!this.manualMode && (this.mode === 'battle' || this.mode === 'cataclysm')) {
      const pureCataclysm = this.mode === 'cataclysm' && !this._getExclusiveSlot(this.mode);
      this._shuffleBag = (this._shuffleBag || []).filter((id) => {
        const t = TRACK_MAP[id];
        if (!t || t.available === false) return false;
        return pureCataclysm ? t.mood === 'cataclysm' : t.mood === 'battle' || t.mood === 'cataclysm';
      });
      if (this._shuffleBag.length === 0) this._resetShuffleBag(this.mode);
      if (this._shuffleBag.length === 0) return;
      const curIdx = this._shuffleBag.indexOf(this._currentTrackId);
      let nextIdx = (curIdx >= 0 ? curIdx : this._poolIndex) + dir;
      if (nextIdx >= this._shuffleBag.length) {
        this._resetShuffleBag(this.mode);
        nextIdx = 0;
      } else if (nextIdx < 0) {
        nextIdx = this._shuffleBag.length - 1;
      }
      this._poolIndex = nextIdx;
      this._switchToTrack(this._shuffleBag[this._poolIndex], false, true);
      return;
    }

    this._allTracksBag = (this._allTracksBag || []).filter((id) => {
      const t = TRACK_MAP[id];
      return Boolean(t && t.available !== false && t.mood === 'ambient');
    });
    if (this._allTracksBag.length === 0) {
      this._resetAllTracksBag();
    }
    if (this._allTracksBag.length === 0) return;

    const curIdx = this._allTracksBag.indexOf(this._currentTrackId);
    let nextIdx = (curIdx >= 0 ? curIdx : this._allTracksIndex) + dir;
    if (nextIdx >= this._allTracksBag.length) {
      this._resetAllTracksBag();
      nextIdx = 0;
    } else if (nextIdx < 0) {
      nextIdx = this._allTracksBag.length - 1;
    }
    this._allTracksIndex = nextIdx;
    const targetId = this._allTracksBag[this._allTracksIndex];
    this._switchToTrack(targetId, false, true);
  }

  nextTrack(): void {
    this._stepAllTracks(1);
  }

  prevTrack(): void {
    this._stepAllTracks(-1);
  }

  isEffectivelyMuted(): boolean {
    return this.muted || this.suppressed || (this.pauseMuted && this.mode !== 'menu');
  }

  setPauseMuted(paused: boolean): void {
    this.pauseMuted = Boolean(paused);
    this._applyDeckVolumes();
    this._syncMusicFilter();
  }

  setMuted(muted: boolean): void {
    this.muted = Boolean(muted);
    this._applyDeckVolumes();
    this._syncMusicFilter();
    this._loadIfWanted();
  }

  setSuppressed(suppressed: boolean): void {
    this.suppressed = Boolean(suppressed);
    this._applyDeckVolumes();
    this._syncMusicFilter();
  }

  setVolume(vol: number): void {
    this.volume = Math.max(0, Math.min(1, Number(vol) || 0));
    this._applyDeckVolumes();
    this._loadIfWanted();
  }

  setMasterVolume(vol: number): void {
    this.masterVolume = Math.max(0, Math.min(1, Number(vol) || 0));
    this._applyDeckVolumes();
    this._loadIfWanted();
  }

  /** Whether the player has music on at all. Pausing or giving way to other music does not turn it off. */
  private _isWanted(): boolean {
    return !this.muted && this.volume > AUDIBLE_LEVEL && this.masterVolume > AUDIBLE_LEVEL;
  }

  /** Off by the player's settings, so nothing here could be heard. */
  isSilent(): boolean {
    return !this._isWanted();
  }

  /** Leave the current track unloaded, and stop the one it replaces, until the player turns music on. */
  private _deferLoad(): void {
    this._clearErrorRetryTimer();
    this._loadDeferred = true;
    this._loadSeq++;
    this._stopFade();
    for (const deck of this._decks) deck.pause();
  }

  private _loadIfWanted(): void {
    if (this._loadDeferred && this.unlocked && this._isWanted()) {
      this._playTrackOnAlternateDeck(this._currentTrackId, true);
    }
  }

  private _stopFade(): void {
    if (!this._fade.active) return;
    this._fade.active = false;
    this._decks[this._fade.fromIdx].pause();
    this._applyDeckVolumes();
  }

  /** Hold the decks while nobody can hear them (see syncAudioSleep in main.ts), and let them run on after. */
  setAsleep(asleep: boolean): void {
    const deck = this._decks[this._activeIdx];
    if (asleep) {
      this._stopFade();
      this._resumeOnWake ||= !deck.paused;
      deck.pause();
    } else if (this._resumeOnWake) {
      this._resumeOnWake = false;
      if (!this._loadDeferred && deck.paused) this._safePlay(deck);
    }
  }

  update(rawDt: number): void {
    const dt = Math.min(Math.max(rawDt || 0, 0), 0.25);

    // Combat intensity hysteresis during active gameplay (disabled while in manual jukebox play)
    if (!this.manualMode && (this.mode === 'ambient' || this.mode === 'battle' || this.mode === 'cataclysm')) {
      const decayRate = this.mode === 'battle' || this.mode === 'cataclysm' ? 2.6 : 0.95;
      this.combatHeat = Math.max(0, this.combatHeat - dt * decayRate);
      if (this.combatHeat >= 3.2) {
        this.sustainedCombatSec += dt;
        this.calmSec = 0;
      } else {
        this.calmSec += dt;
        this.sustainedCombatSec = Math.max(0, this.sustainedCombatSec - dt * 1.8);
      }

      if (this.mode === 'ambient' && (this.sustainedCombatSec >= 1.6 || this.combatHeat >= 6.0)) {
        this._transitionMode('battle');
      } else if (this.mode === 'battle' && this.calmSec >= 3.0 && this.combatHeat < 0.8) {
        this._transitionMode('ambient', this.battleExitCrossfadeSec);
      }
    }

    // Advance smooth voice & PTT input ducking envelopes
    let duckChanged = false;
    if (Math.abs(this._voiceDuckTarget - this._voiceDuckCurrent) > 0.001) {
      const alpha = 1 - Math.exp(-dt / Math.max(0.01, this._voiceDuckTauSec));
      this._voiceDuckCurrent += (this._voiceDuckTarget - this._voiceDuckCurrent) * alpha;
      if (Math.abs(this._voiceDuckTarget - this._voiceDuckCurrent) <= 0.002) {
        this._voiceDuckCurrent = this._voiceDuckTarget;
      }
      duckChanged = true;
    }
    if (Math.abs(this._inputDuckTarget - this._inputDuckCurrent) > 0.001) {
      const alpha = 1 - Math.exp(-dt / Math.max(0.01, this._inputDuckTauSec));
      this._inputDuckCurrent += (this._inputDuckTarget - this._inputDuckCurrent) * alpha;
      if (Math.abs(this._inputDuckTarget - this._inputDuckCurrent) <= 0.002) {
        this._inputDuckCurrent = this._inputDuckTarget;
      }
      duckChanged = true;
    }
    if (duckChanged) {
      this._applyDeckVolumes();
    }

    // Advance crossfade envelope
    if (this._fade.active) {
      this._fade.elapsed += dt;
      if (this._fade.elapsed >= this._fade.duration) {
        this._fade.active = false;
        const oldDeck = this._decks[this._fade.fromIdx];
        if (oldDeck) {
          this._setDeckLevel(oldDeck, 0, true);
          oldDeck.pause();
        }
      }
      this._applyDeckVolumes();
    }

    this._watchForStuckTrack(dt);

    // Proactive seamless loop / rotation before track ends
    const activeDeck = this._decks[this._activeIdx];
    if (
      this.unlocked &&
      !this._fade.active &&
      activeDeck &&
      activeDeck._ready === true &&
      activeDeck._loadSeq === this._loadSeq &&
      activeDeck.dataset?.trackId === this._currentTrackId &&
      (activeDeck.readyState ?? 0) >= 2 &&
      !activeDeck.paused &&
      !activeDeck.ended &&
      activeDeck.currentTime > 2.0 &&
      Number.isFinite(activeDeck.duration) &&
      activeDeck.duration > 6 &&
      activeDeck.currentTime >= activeDeck.duration - (this.crossfadeSec + 0.6)
    ) {
      this._advanceTrack(false);
    }
  }

  /**
   * Safety net: a dead connection does not always raise an error, and a track can stop for reasons nobody
   * reported. While the player should hear music, a track that neither moves nor loads is recovered.
   */
  private _watchForStuckTrack(dt: number): void {
    const deck = this._decks[this._activeIdx];
    const stopped = deck.paused && !deck.ended && !deck.error;
    const running = !this._webAudioConnected || this._webAudioCtx?.state === 'running';
    const ours = this.unlocked && !this._pendingStart && !this._loadDeferred && this._isWanted();
    const progress = trackProgress(deck);
    if (progress !== this._progress || stopped || !running || !ours || this._errorRetryTimer !== null) {
      this._progress = progress;
      this._stuckSec = 0;
      return;
    }
    this._stuckSec += dt;
    const givenUp = this._consecutiveErrors > 3;
    if (this._stuckSec < (givenUp ? GIVEN_UP_SEC : STUCK_SEC)) return;
    this._stuckSec = 0;
    if (deck.ended) {
      this._advanceTrack(false);
    } else if (givenUp) {
      this._consecutiveErrors = 0;
      this._ensureValidTrack(false);
    } else {
      this._recoverTrack(deck, deck.error?.code);
    }
  }

  private _transitionMode(newMode: MusicMode, fadeDurationSec: number | null = null): void {
    if (newMode === this.mode) return;
    this.mode = newMode;
    this.sustainedCombatSec = 0;
    this.calmSec = 0;
    const bag = this._resetShuffleBag(newMode);
    const targetId = bag[0];
    if (targetId && targetId !== this._currentTrackId) {
      this._switchToTrack(targetId, false, false, fadeDurationSec);
    }
  }

  private _advanceTrack(immediate = false): void {
    if (this.manualMode) {
      this._stepAllTracks(1);
      return;
    }
    // Prune any unavailable tracks from the active shuffle bag
    this._shuffleBag = this._shuffleBag.filter((id) => {
      const t = TRACK_MAP[id];
      return Boolean(t && t.available !== false);
    });

    if (this._shuffleBag.length === 0) {
      this._resetShuffleBag(this.mode);
    }
    if (this._shuffleBag.length === 0) return;

    if (this._shuffleBag.length === 1) {
      this._poolIndex = 0;
      this._switchToTrack(this._shuffleBag[0], immediate, true);
      return;
    }

    const curIdx = this._shuffleBag.indexOf(this._currentTrackId);
    const nextIdx = curIdx >= 0 ? curIdx + 1 : this._poolIndex + 1;
    if (nextIdx >= this._shuffleBag.length) {
      // Completed full shuffle bag without repeats; build a fresh bag avoiding recent tracks
      this._resetShuffleBag(this.mode);
      this._poolIndex = 0;
    } else {
      this._poolIndex = nextIdx;
    }

    const targetId = this._shuffleBag[this._poolIndex];
    this._switchToTrack(targetId, immediate, true);
  }

  private _ensureValidTrack(immediate = false): void {
    const bag = this._resetShuffleBag(this.mode);
    if (bag.length === 0) return;
    this._poolIndex = 0;
    this._switchToTrack(bag[0], immediate, true);
  }

  private _switchToTrack(
    trackId: string,
    immediate = false,
    forceReplay = false,
    fadeDurationSec: number | null = null
  ): void {
    const track = TRACK_MAP[trackId];
    if (!track || track.available === false) return;
    if (!forceReplay && this._currentTrackId === trackId && !this._pendingStart) {
      const deck = this._decks[this._activeIdx];
      if (deck && !deck.paused) return;
    }

    this._clearErrorRetryTimer();
    this._trackReloads = 0;
    this._currentTrackId = trackId;
    this._recordRecentTrack(trackId);
    if (!this.unlocked) {
      this._pendingStart = true;
      return;
    }
    this._pendingStart = false;
    this._playTrackOnAlternateDeck(trackId, immediate, fadeDurationSec);
  }

  private _playTrackOnAlternateDeck(trackId: string, immediate = false, fadeDurationSec: number | null = null): void {
    const track = TRACK_MAP[trackId];
    if (!track || track.available === false) return;
    if (!this._isWanted()) {
      this._deferLoad();
      return;
    }

    this._clearErrorRetryTimer();

    const fromIdx = this._activeIdx;
    const toIdx = 1 - fromIdx;
    const fromDeck = this._decks[fromIdx];
    const toDeck = this._decks[toIdx];

    const fromPlaying = Boolean(
      fromDeck &&
      fromDeck._ready &&
      (fromDeck.readyState ?? 0) >= 2 &&
      !fromDeck.paused &&
      !fromDeck.ended &&
      fromDeck.src
    );

    try {
      toDeck.pause();
    } catch {}
    this._loadDeck(toDeck, trackId);

    this._activeIdx = toIdx;

    if (immediate || !fromPlaying) {
      this._fade.active = false;
      if (fromDeck) {
        this._setDeckLevel(fromDeck, 0, true);
        fromDeck.pause();
      }
      this._setDeckLevel(toDeck, this._computeTargetMusicVolume(), true);
    } else {
      this._setDeckLevel(toDeck, 0, true);
      const fadeDur =
        typeof fadeDurationSec === 'number' && Number.isFinite(fadeDurationSec) ? fadeDurationSec : this.crossfadeSec;
      this._fade = {
        active: true,
        elapsed: 0,
        duration: Math.max(0.4, fadeDur),
        fromIdx,
        toIdx,
      };
    }

    this._safePlay(toDeck);
  }

  private _loadDeck(deck: MusicDeckAudio, trackId: string, startAt = 0): void {
    this._loadDeferred = false;
    deck._loadSeq = ++this._loadSeq;
    deck._ready = false;
    deck._expectedTrackId = trackId;
    if (deck.dataset) deck.dataset.trackId = trackId;
    deck.src = resolveAssetUrl(TRACK_MAP[trackId].url);
    try {
      deck.currentTime = 0;
    } catch {}
    try {
      deck.load?.();
      if (startAt > 0) deck.currentTime = startAt;
    } catch {}
  }

  private _safePlay(deck: MusicDeckAudio): void {
    try {
      const p = deck.play();
      if (p && typeof p.catch === 'function') {
        p.catch((err: unknown) => {
          const errName = err instanceof Error ? err.name : (err as { name?: string } | null)?.name;
          // A later call may have been allowed, in a key press, before this refusal arrived.
          if (errName === 'AbortError' || !deck.paused) return;
          if (!err || errName === 'NotAllowedError') {
            this.unlocked = false;
            this._pendingStart = true;
          }
        });
      }
    } catch (err: unknown) {
      const errName = err instanceof Error ? err.name : (err as { name?: string } | null)?.name;
      if (!err || errName !== 'AbortError') {
        this.unlocked = false;
        this._pendingStart = true;
      }
    }
  }

  private _applyDeckVolumes(): void {
    const stingerMuted = this.isEffectivelyMuted();
    if (this._stingerEl) {
      this._stingerEl.volume = stingerMuted ? 0 : Math.max(0, Math.min(1, this.volume * this.masterVolume * 0.9));
    }
    if (this._introStingerEl && (this._introStingerFadeTimer === null || stingerMuted)) {
      this._introStingerEl.volume = stingerMuted ? 0 : Math.max(0, Math.min(1, this.volume * this.masterVolume * 0.92));
    }
    const targetVol = this._computeTargetMusicVolume();
    if (!this._fade.active) {
      const activeDeck = this._decks[this._activeIdx];
      const otherDeck = this._decks[1 - this._activeIdx];
      this._setDeckLevel(activeDeck, targetVol);
      this._setDeckLevel(otherDeck, 0);
      return;
    }

    const t = Math.max(0, Math.min(1, this._fade.elapsed / Math.max(0.01, this._fade.duration)));
    // Equal-power crossfade curve
    const fadeIn = Math.sin(t * Math.PI * 0.5);
    const fadeOut = Math.cos(t * Math.PI * 0.5);
    const fromDeck = this._decks[this._fade.fromIdx];
    const toDeck = this._decks[this._fade.toIdx];
    this._setDeckLevel(fromDeck, targetVol * fadeOut, true);
    this._setDeckLevel(toDeck, targetVol * fadeIn, true);
  }

  getState(): MusicEngineState {
    const track = TRACK_MAP[this._currentTrackId] || null;
    const deck = this._decks[this._activeIdx];
    const effMuted = this.isEffectivelyMuted();
    const combatHeat = Number(this.combatHeat.toFixed(2));
    const playing = Boolean(deck && !deck.paused && !this._pendingStart);
    const readyState = deck ? deck.readyState : 0;
    const crossfading = this._fade.active;
    const voiceDuckFactor = Number((this._voiceDuckCurrent ?? 1).toFixed(3));
    const inputDuckFactor = Number((this._inputDuckCurrent ?? 1).toFixed(3));
    const locale = getLocale();
    const key = `${locale}:${this.unlocked ? 1 : 0}:${this.muted || this.suppressed ? 1 : 0}:${this.pauseMuted ? 1 : 0}:${effMuted ? 1 : 0}:${this.volume}:${this.masterVolume}:${this.mode}:${this.manualMode ? 1 : 0}:${this.mapId}:${this.factionId}:${this._currentTrackId}:${combatHeat}:${playing ? 1 : 0}:${readyState}:${crossfading ? 1 : 0}:${this._voiceDuckActive ? 1 : 0}:${voiceDuckFactor}:${this._inputDuckActive ? 1 : 0}:${inputDuckFactor}`;
    if (this._cachedState && this._cachedStateKey === key) {
      return this._cachedState;
    }
    this._cachedStateKey = key;
    this._cachedState = {
      unlocked: this.unlocked,
      muted: this.muted || this.suppressed,
      pauseMuted: this.pauseMuted,
      effectivelyMuted: effMuted,
      volume: this.volume,
      masterVolume: this.masterVolume,
      mode: this.mode,
      manualMode: this.manualMode,
      trackMood: track ? track.mood : this.mode,
      totalTracks: this._getExclusiveSlot(this.mode) ? SOLARPUNK_AMBIENT_TRACK_COUNT : AMBIENT_TRACK_COUNT,
      mapId: this.mapId,
      factionId: this.factionId,
      trackId: this._currentTrackId,
      title: track ? getTrackDisplayTitle(track.id, track.title) : t('music.offline', undefined, 'OFFLINE'),
      bpm: track ? track.bpm : 0,
      tag: track ? getTrackDisplayTag(track.tag, track.tag) : '',
      combatHeat,
      playing,
      readyState,
      crossfading,
      voiceDucking: this._voiceDuckActive,
      voiceDuckFactor,
      inputDucking: this._inputDuckActive,
      inputDuckFactor,
    };
    return this._cachedState;
  }

  /**
   * Read-only landmark discovery check (#92). A discovery cue plays once per kind: the first time a
   * tier-1 landmark of that kind is explored. The first check of a match records every landmark the
   * fog already shows (the starting view, or the explored fog of a loaded save) without playing
   * anything. Reads the local fog through `isExplored`; never mutates `sim`.
   */
  checkLandmarkDiscovery(
    sim: {
      tick?: number;
      map?: {
        size?: number;
        sceneSites?: ReadonlyArray<{ id?: string; kitId?: string; tx?: number; tz?: number }>;
      } | null;
      fog?: {
        isExplored?: (tx: number, tz: number) => boolean;
      } | null;
    } | null
  ): string | null {
    if (!sim?.map?.sceneSites || !sim.fog || typeof sim.fog.isExplored !== 'function') return null;
    if ((sim.tick ?? 0) < 4) return null;
    const fog = sim.fog as { isExplored: (tx: number, tz: number) => boolean };
    const size = sim.map.size || 192;
    // A discovery cue waits while the intro stinger still rings, so the two never play over each other
    if (this._discoverySeeded && this.isIntroStingerAudible()) return null;
    const seeding = !this._discoverySeeded;
    this._discoverySeeded = true;

    for (let i = 0; i < sim.map.sceneSites.length; i++) {
      const site = sim.map.sceneSites[i];
      if (!site || !site.kitId) continue;
      const spec = resolveDiscoveryStinger(site.kitId);
      if (!spec || this._discoveredStingers.has(spec.id)) continue;
      const tx = Math.max(0, Math.min(size - 1, Math.round(site.tx ?? 0)));
      const tz = Math.max(0, Math.min(size - 1, Math.round(site.tz ?? 0)));
      if (!fog.isExplored(tx, tz)) continue;
      this._discoveredStingers.add(spec.id);
      if (seeding) continue;
      this.playDiscoveryStinger(spec.id);
      return spec.id;
    }
    return null;
  }

  playDiscoveryStinger(stingerOrKitId: string): boolean {
    const spec = DISCOVERY_STINGERS.find((s) => s.id === stingerOrKitId) ?? resolveDiscoveryStinger(stingerOrKitId);
    if (!spec) return false;
    this._discoveredStingers.add(spec.id);
    if (!this.unlocked || this.isEffectivelyMuted() || !this._isWanted()) return false;
    this.setVoiceDucking(true, { factor: 0.45, holdMs: 1800, attackSec: 0.08, releaseSec: 0.5 });
    try {
      if (typeof Audio !== 'undefined') {
        const audio = this._stingerEl ?? new Audio();
        this._stingerEl = audio;
        audio.src = resolveAssetUrl(spec.url);
        audio.volume = Math.max(0, Math.min(1, this.volume * this.masterVolume * 0.9));
        audio.currentTime = 0;
        const p = audio.play?.();
        if (p && typeof p.catch === 'function') p.catch(() => {});
        return true;
      }
    } catch {
      // Headless / restricted Audio environment
    }
    return false;
  }

  getDiscoveredStingers(): string[] {
    return DISCOVERY_STINGERS.map((s) => s.id).filter((id) => this._discoveredStingers.has(id));
  }

  /**
   * Track the music opens into at intro hand-over: the ambient track the map's stinger was made for, so the
   * stinger and the track share tempo and key (#106). Falls back to the normal ambient pool when unavailable.
   */
  resolveIntroHandOverTrack(mapId?: string, themeMusic?: string): string | null {
    const spec = resolveIntroStinger(mapId ?? this.mapId, themeMusic ?? this.themeMusic);
    const track = TRACK_MAP[spec.ambientTrack];
    return track && track.available !== false ? track.id : null;
  }

  /** Beatless pad that plays under the intro until the hand-over (the map's own beatless slot). */
  resolveIntroPadTrack(mapId?: string): string | null {
    const id = mapId ?? this.mapId;
    const slotId =
      SOUNDTRACK_CATALOG.maps[id]?.beatless ??
      SOUNDTRACK_CATALOG.maps[resolveIntroStinger(id, this.themeMusic).mapId]?.beatless;
    const slotTrack = slotId ? TRACK_MAP[slotId] : undefined;
    if (slotTrack && slotTrack.available !== false) return slotTrack.id;
    const fallback = Object.values(TRACK_MAP).find(
      (t) => t && t.available !== false && !t.themeScope && t.mood === 'ambient' && t.beatless
    );
    return fallback ? fallback.id : null;
  }

  private _applyMatchContextFields(ctx: MusicContextOptions): void {
    if (ctx.mapId) this.mapId = ctx.mapId;
    if (ctx.mapSeed !== undefined) this.mapSeed = String(ctx.mapSeed ?? '');
    if (ctx.factionId) this.factionId = ctx.factionId;
    if (ctx.themeMusic !== undefined) this.themeMusic = ctx.themeMusic || '';
    this._discoveredStingers.clear();
    this._discoverySeeded = false;
    this.combatHeat = 0;
    this.sustainedCombatSec = 0;
    this.calmSec = 0;
  }

  /**
   * Intro opening (#104 "music stripped back to a pad"): set the match context and play the map's beatless
   * slot instead of a menu track.
   */
  startIntroPad(ctx: MusicContextOptions = {}): void {
    const modeChanged = this.mode !== 'ambient';
    this.mode = 'ambient';
    this._applyMatchContextFields(ctx);
    if (modeChanged) this._applyDeckVolumes();
    this._resetAllTracksBag();
    this._resetShuffleBag('ambient');
    const padId = this.resolveIntroPadTrack(this.mapId);
    if (padId) this._switchToTrack(padId, Boolean(ctx.immediate), true);
  }

  /**
   * Intro hand-over (#106 "the music opens into the ambient track"): open the ambient track the stinger was
   * matched to, then continue with the normal ambient rotation.
   */
  openIntroAmbient(ctx: MusicContextOptions = {}): void {
    const modeChanged = this.mode !== 'ambient';
    this.mode = 'ambient';
    this._applyMatchContextFields(ctx);
    if (modeChanged) this._applyDeckVolumes();
    const bag = this._resetShuffleBag('ambient');
    const handOverId = this.resolveIntroHandOverTrack(this.mapId, this.themeMusic);
    if (handOverId) {
      const idx = bag.indexOf(handOverId);
      if (idx > 0) {
        bag.splice(idx, 1);
        bag.unshift(handOverId);
      } else if (idx < 0) {
        bag.unshift(handOverId);
      }
      this._poolIndex = 0;
    }
    const targetId = bag[0];
    if (targetId && targetId !== this._currentTrackId) {
      this._switchToTrack(targetId, Boolean(ctx.immediate), true);
    }
  }

  private _ensureIntroStingerEl(spec: MapIntroStingerSpec): HTMLAudioElement | null {
    if (typeof Audio === 'undefined') return null;
    const audio = this._introStingerEl ?? new Audio();
    this._introStingerEl = audio;
    if (this._introStingerSpecId !== spec.id || audio.error) {
      // Only reassign the source for a different map or after a failure, so a preloaded file is not fetched again
      this._introStingerSpecId = spec.id;
      audio.preload = 'auto';
      audio.src = resolveAssetUrl(spec.url);
      audio.load?.();
    }
    return audio;
  }

  /** True while the intro stinger is playing (including its skip fade). */
  isIntroStingerAudible(): boolean {
    const el = this._introStingerEl;
    return Boolean(el && !el.paused && !el.ended && el.volume > 0);
  }

  /** Fetch the map's stinger during warm-up so the hit is not late on first play. */
  preloadIntroStinger(mapId?: string, themeMusic?: string): boolean {
    if (!this._isWanted()) return false;
    const spec = resolveIntroStinger(mapId ?? this.mapId, themeMusic ?? this.themeMusic);
    try {
      return Boolean(this._ensureIntroStingerEl(spec));
    } catch {
      return false;
    }
  }

  /**
   * Play the map-matched intro stinger with the title card (#106), ducking the pad under it.
   * If playback cannot start, the duck is released at once.
   */
  playIntroStinger(mapId?: string, themeMusic?: string): boolean {
    const spec = resolveIntroStinger(mapId ?? this.mapId, themeMusic ?? this.themeMusic);
    if (!this.unlocked || this.isEffectivelyMuted() || !this._isWanted()) return false;
    this._clearIntroStingerFade();
    try {
      const audio = this._ensureIntroStingerEl(spec);
      if (!audio) return false;
      this.setVoiceDucking(true, { factor: 0.28, holdMs: 4200, attackSec: 0.08, releaseSec: 0.7 });
      audio.volume = Math.max(0, Math.min(1, this.volume * this.masterVolume * 0.92));
      audio.currentTime = 0;
      const p = audio.play?.();
      if (p && typeof p.catch === 'function') {
        p.catch(() => this.setVoiceDucking(false, { releaseSec: 0.3 }));
      }
      return true;
    } catch {
      this.setVoiceDucking(false, { releaseSec: 0.3 });
    }
    return false;
  }

  private _clearIntroStingerFade(): void {
    if (this._introStingerFadeTimer !== null) {
      clearInterval(this._introStingerFadeTimer);
      this._introStingerFadeTimer = null;
    }
  }

  /**
   * Stop the intro stinger. `fadeSec > 0` fades it out (used on skip); 0 cuts it (new match, loaded save).
   */
  stopIntroStinger({ fadeSec = 0 }: { fadeSec?: number } = {}): void {
    this._clearIntroStingerFade();
    const audio = this._introStingerEl;
    const finish = () => {
      try {
        if (audio) {
          audio.pause?.();
          audio.currentTime = 0;
        }
      } catch {
        // Ignore headless Audio cleanup errors
      }
    };
    if (audio && fadeSec > 0 && !audio.paused && typeof setInterval === 'function') {
      const startVol = audio.volume;
      const steps = Math.max(1, Math.round((fadeSec * 1000) / 25));
      let step = 0;
      this._introStingerFadeTimer = setInterval(() => {
        step++;
        try {
          audio.volume = this.isEffectivelyMuted()
            ? 0
            : Math.max(0, Math.min(startVol, this.volume * this.masterVolume * 0.92) * (1 - step / steps));
        } catch {
          // Ignore
        }
        if (step >= steps) {
          this._clearIntroStingerFade();
          finish();
        }
      }, 25);
    } else {
      finish();
    }
    this.setVoiceDucking(false, { releaseSec: 0.45 });
  }
}
