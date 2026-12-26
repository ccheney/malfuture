/**
 * CorpBillboardAtlas — Chrome HTML-in-Canvas (`content="drawable"` + `gl.texElementSubImage2D`)
 * cyberpunk billboard atlas packing 72 standalone 2:1 SVG posters & megacorp logos
 * into a 2048x2048 RGBA8 mipmapped WebGL2 texture with seamless Canvas2D fallback.
 *
 * Grid layout (6 cols x 12 rows = 72 slots of 340x170 exact 2:1 px inside 2048x2048):
 *   - Slots  0..11 : 12 Retro-CRT Megacorp Logos (Varanex, Populix, Meridian Geodetic, ...)
 *   - Slots 12..15 : Nightlife, Clubs, Cabaret & Bars (incl. textless neon cocktail poster)
 *   - Slots 16..18 : Casinos, Pachinko & High-Stakes Dens (incl. textless pachinko spiral poster)
 *   - Slots 19..22 : Shopping Malls, Cyber-Optics, Ramen & Pawn Shops (incl. textless koi poster)
 *   - Slots 23..25 : Dystopian Civic PSAs (Acid Rain, Mind Backup, Glitch Surveillance)
 *   - Slots 26..28 : Sleazy Cyber-Injury & Neural-Wipe Ambulance-Chaser Attorneys
 *   - Slots 29..31 : Weird Cyberpunk Techno-Cults & Sects (incl. textless occult monolith poster)
 *   - Slots 32..35 : Esoteric Tech Recruitment Puzzles & ARGs (incl. textless morse star-map poster)
 *   - Slots 36..41 : 6 Industrial Megacorps (Heliox, Somnix, Kuroda, Voxel, Magline, Cryovex)
 *   - Slots 42..47 : 6 Textless Cyberpunk Art Posters (Oni, Jellyfish, Maneki-Bot, Launch, Cassette, Skull)
 *   - Slots 48..52 : Fight Pits, Capsule Hotels, 9D Braindance Cinema, Jazz Lounge & Retro Arcade
 *   - Slots 53..57 : Stim-Cafe, Jailbreak Kiosk, Synth-Pets, Off-World Movers & Armored Taxi
 *   - Slots 58..61 : Anti-Drone No-Fly Zone, Orbital Enlistment, Curfew & Counterfeit Vitrix PSAs
 *   - Slots 62..64 : Shady Debt Eraser, Sky-Condo Timeshare & 499% APR Chrome Payday Loans
 *   - Slots 65..67 : Quantum Tarot, Analog Front Resistance & Great Server Migration Cult
 *   - Slots 68..71 : Conway Life Glider, x86 ASM Crackme, Prime Regex Oracle & Textless Moiré Cipher
 *
 * Baked once as SVG assets decode, then the tiles leave the canvas: Chrome repaints every attached
 * tile whenever the canvas resolution changes. They return only when full quality needs another scale.
 */

import { resolveAssetUrl } from './assetUrl.js';
import {
  AtlasRectUploader,
  allocateAtlasTextureStorage,
  announceAtlasChange,
  computeScaledAtlasDimensions,
  createAtlasCanvas,
  createDrawableAtlasRoot,
  createMipmappedAtlasTexture,
  deleteAtlasTexture,
  detachAtlasDomBackend,
  fitsMaxTexForHtmlInCanvas,
  generateTextureMipmapsSafe,
  getAtlasMaxTextureSize,
  getEffectiveAtlasDpr,
  getRawDevicePixelRatio,
  uploadDrawableAtlasElements,
  uploadFallbackCanvasRects,
  type AtlasRect,
  type DrawableCanvasLike,
} from './atlasUtils.js';
import { SIGNAGE_CYBER_FONT_STACK, isHtmlInCanvasSupported } from './htmlSignageAtlas.js';

export const CORP_ATLAS_WIDTH = 2048;
export const CORP_ATLAS_HEIGHT = 2048;
export const CORP_ATLAS_COLS = 6;
export const CORP_ATLAS_ROWS = 12;
export const CORP_TILE_WIDTH = 340;
export const CORP_TILE_HEIGHT = 170;
/** How long each cycling billboard displays before switching to the next randomized sign (seconds). */
export const CORP_BILLBOARD_CYCLE_SEC = 10;
/** Brief CRT wipe pulse duration (seconds) right after a billboard switches artwork. */
export const CORP_BILLBOARD_TRANSITION_SEC = 0.4;

export type CorpBillboardCategory =
  | 'corp'
  | 'nightlife'
  | 'casino'
  | 'commerce'
  | 'psa'
  | 'legal'
  | 'scam'
  | 'cult'
  | 'puzzle';

export interface CorpBillboardMeta {
  readonly id: string;
  readonly name: string;
  readonly tagline: string;
  readonly category: CorpBillboardCategory;
  readonly url: string;
  readonly primary: string;
  readonly accent: string;
  readonly slotIndex: number;
  readonly textless?: boolean;
}

export interface CorpSlotDef {
  readonly index: number;
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

interface CorpTileRef {
  el: HTMLDivElement;
  img: HTMLImageElement;
  /** The artwork has loaded, or failed and left its text card for good. */
  settled: boolean;
  /** The settled tile has been copied into the texture. */
  baked: boolean;
}

interface CorpDomBackend {
  root: HTMLDivElement;
  tiles: CorpTileRef[];
  elToSlot: Map<unknown, number>;
  onPaint: (ev?: Event & { changedElements?: unknown[] }) => void;
}

const RAW_CORP_ENTRIES: ReadonlyArray<Omit<CorpBillboardMeta, 'url' | 'slotIndex'>> = [
  // 0..11: 12 Retro-CRT Megacorp Logos
  {
    id: 'varanex',
    name: 'VARANEX',
    tagline: 'ENGINEERED BIOLOGY / GENETIC SYSTEMS',
    category: 'corp',
    primary: '#52ff72',
    accent: '#ff2638',
  },
  {
    id: 'populix',
    name: 'POPULIX',
    tagline: 'CIVILIAN NETWORK / SOCIAL DATA SYSTEMS',
    category: 'corp',
    primary: '#329cff',
    accent: '#78ccff',
  },
  {
    id: 'meridian_geodetic',
    name: 'MERIDIAN GEODETIC',
    tagline: 'PLANETARY OBSERVATION NETWORK',
    category: 'corp',
    primary: '#f8ea26',
    accent: '#24a4ff',
  },
  {
    id: 'neulith',
    name: 'neulith',
    tagline: 'COGNITIVE PROCESSING INDUSTRIES',
    category: 'corp',
    primary: '#32a8ff',
    accent: '#f6fbff',
  },
  {
    id: 'zencred',
    name: 'ZenCred',
    tagline: 'GLOBAL CREDIT SYSTEMS',
    category: 'corp',
    primary: '#2ac8ff',
    accent: '#ffffff',
  },
  {
    id: 'volt_ram',
    name: 'VOLT RAM',
    tagline: 'BIOENERGY TECHNOLOGIES',
    category: 'corp',
    primary: '#ff281e',
    accent: '#ffe442',
  },
  {
    id: 'dynexo',
    name: 'dynexo',
    tagline: 'HUMAN PERFORMANCE SYSTEMS',
    category: 'corp',
    primary: '#58e4ff',
    accent: '#ff7218',
  },
  {
    id: 'calorix',
    name: 'Calorix',
    tagline: 'GLOBAL NUTRITION SYSTEMS',
    category: 'corp',
    primary: '#ffe022',
    accent: '#e41814',
  },
  {
    id: 'kubos',
    name: 'KUBOS',
    tagline: 'MODULAR HABITAT INDUSTRIES',
    category: 'corp',
    primary: '#ffe428',
    accent: '#1842ff',
  },
  {
    id: 'soltra',
    name: 'SOLTRA',
    tagline: 'WORLD DISTRIBUTION GROUP',
    category: 'corp',
    primary: '#ffa418',
    accent: '#ffffff',
  },
  {
    id: 'cyphra',
    name: 'cyphra',
    tagline: 'PERSONAL COMPUTING INDUSTRIES',
    category: 'corp',
    primary: '#ff1e7a',
    accent: '#1caaff',
  },
  {
    id: 'kargon',
    name: 'kargon',
    tagline: 'PLANETARY DISTRIBUTION NETWORK',
    category: 'corp',
    primary: '#ff8a18',
    accent: '#fff2b8',
  },

  // 12..15: Nightlife, Clubs, Cabaret & Bars
  {
    id: 'velvet_pulse',
    name: 'VELVET PULSE',
    tagline: 'SUB-LEVEL 04 · SYNTH BASS ALL NIGHT',
    category: 'nightlife',
    primary: '#ff28b8',
    accent: '#48f6ff',
  },
  {
    id: 'neon_lounge_poster',
    name: 'NEON LOUNGE',
    tagline: '',
    category: 'nightlife',
    primary: '#48f6ff',
    accent: '#ff2aa4',
    textless: true,
  },
  {
    id: 'crimson_velvet_cabaret',
    name: 'CRIMSON MIRAGE',
    tagline: 'MIDNIGHT CABARET · NO RECORDING',
    category: 'nightlife',
    primary: '#ff1e56',
    accent: '#c86eff',
  },
  {
    id: 'chrome_tiki_bar',
    name: 'RUST & TONIC',
    tagline: 'SYNTH-BOURBON · OPEN 24/7',
    category: 'nightlife',
    primary: '#ff881a',
    accent: '#28f0e2',
  },

  // 16..18: Casinos, Pachinko & High-Stakes Dens
  {
    id: 'jackpot_orbit',
    name: 'STARLIGHT CASINO',
    tagline: 'ZERO-G ROULETTE · INSTANT PAYOUTS',
    category: 'casino',
    primary: '#ffbe18',
    accent: '#ff243c',
  },
  {
    id: 'pachinko_spiral_poster',
    name: 'PACHINKO SPIRAL',
    tagline: '',
    category: 'casino',
    primary: '#ff28a8',
    accent: '#28f0ff',
    textless: true,
  },
  {
    id: 'black_spade_den',
    name: 'OBSIDIAN ACE',
    tagline: 'PRIVATE ODDS LOUNGE · SECTOR 09',
    category: 'casino',
    primary: '#18f09c',
    accent: '#ffe474',
  },

  // 19..22: Stores, Shopping Centers, Cyber-Optics, Ramen & Pawn
  {
    id: 'omni_plaza_mall',
    name: 'HYPERION GALLERIA',
    tagline: '420 LEVELS · DUTY-FREE CONCOURSE',
    category: 'commerce',
    primary: '#44f6dc',
    accent: '#ff78ac',
  },
  {
    id: 'chrome_optics_shop',
    name: 'DR. VEX OPTICS',
    tagline: 'NEW EYES IN 12 MINUTES',
    category: 'commerce',
    primary: '#32f4ff',
    accent: '#ff2868',
  },
  {
    id: 'ramen_koi_poster',
    name: 'CYBER KOI RAMEN',
    tagline: '',
    category: 'commerce',
    primary: '#ff3858',
    accent: '#ffe852',
    textless: true,
  },
  {
    id: 'scrap_pawn_depot',
    name: 'LUCKY 8 PAWN',
    tagline: 'WE BUY CHROME · INSTANT CASH',
    category: 'commerce',
    primary: '#ffe01a',
    accent: '#52ff6e',
  },

  // 23..25: Dystopian Civic PSAs
  {
    id: 'psa_acid_rain',
    name: 'ACID RAIN ADVISORY',
    tagline: 'PUBLIC SAFETY PSA · SEAL YOUR VISOR',
    category: 'psa',
    primary: '#d8ff1e',
    accent: '#ff2c24',
  },
  {
    id: 'psa_memory_backup',
    name: 'BACK UP YOUR MIND',
    tagline: 'CIVIC CONTINUITY NOTICE · SYNC EVERY 72H',
    category: 'psa',
    primary: '#42ecff',
    accent: '#ff5a7a',
  },
  {
    id: 'psa_report_glitch',
    name: 'SEE A GLITCH? REPORT IT.',
    tagline: 'SECTOR SECURITY · TIPS PAY 50 VTX',
    category: 'psa',
    primary: '#ff2436',
    accent: '#ffffff',
  },

  // 26..28: Sleazy Ambulance-Chaser Lawyers
  {
    id: 'law_chrome_injury',
    name: 'KRAUSS & VANE',
    tagline: 'MALFUNCTIONING CHROME? CALL 555-VOID',
    category: 'legal',
    primary: '#ffe422',
    accent: '#ff1e2e',
  },
  {
    id: 'law_orbital_slip',
    name: 'MARCUS KALL LAW',
    tagline: 'CRUSHED BY A DROP-POD? 1-800-DROP-LAW',
    category: 'legal',
    primary: '#ff6c14',
    accent: '#42f4ff',
  },
  {
    id: 'law_wrongful_wipe',
    name: 'SLYDE LAW GROUP',
    tagline: 'WRONGFUL MEMORY WIPE · PING //LAW.SLYDE',
    category: 'legal',
    primary: '#52ff42',
    accent: '#ff1e90',
  },

  // 29..31: Weird Cyberpunk Cults & Techno-Religions
  {
    id: 'cult_church_of_static',
    name: 'CHURCH OF THE PURE SIGNAL',
    tagline: 'TUNE TO 0.000 MHz · SHED THE STATIC',
    category: 'cult',
    primary: '#c084ff',
    accent: '#6ef6ff',
  },
  {
    id: 'cult_chrome_rapture',
    name: 'ORDER OF THE SIXTH REVISION',
    tagline: 'FLESH IS BETA · ASCEND TO VERSION 6.0',
    category: 'cult',
    primary: '#ffd448',
    accent: '#ff3c28',
  },
  {
    id: 'cult_singularity_monolith_poster',
    name: 'SINGULARITY MONOLITH',
    tagline: '',
    category: 'cult',
    primary: '#ffd448',
    accent: '#3cf8ff',
    textless: true,
  },

  // 32..35: Esoteric Tech Recruitment Puzzles & ARGs
  {
    id: 'puzzle_cicada_prime',
    name: '{ first 10-digit prime in e }.void',
    tagline: 'FIND US.',
    category: 'puzzle',
    primary: '#ffb828',
    accent: '#ffe272',
  },
  {
    id: 'puzzle_hex_labyrinth',
    name: 'XOR 0x2A -> PORT 4430',
    tagline: 'WE DO NOT POST JOBS._',
    category: 'puzzle',
    primary: '#3eff74',
    accent: '#8cffaa',
  },
  {
    id: 'puzzle_logic_gate',
    name: 'MIN(ABCD)2 -> //NULL.SYN/HIRE',
    tagline: 'Q = 1',
    category: 'puzzle',
    primary: '#42f2ff',
    accent: '#ffdf38',
  },
  {
    id: 'puzzle_morse_constellation_poster',
    name: 'MORSE CONSTELLATION',
    tagline: '',
    category: 'puzzle',
    primary: '#5ef4ff',
    accent: '#ffe264',
    textless: true,
  },

  // 36..41: 6 Industrial Megacorps (Batch 2)
  {
    id: 'heliox_aero',
    name: 'HELIOX',
    tagline: 'ORBITAL PROPULSION DYNAMICS',
    category: 'corp',
    primary: '#ff6a18',
    accent: '#42dcff',
  },
  {
    id: 'morpheus_pharma',
    name: 'SOMNIX',
    tagline: 'NEURAL SLEEP PHARMACEUTICALS',
    category: 'corp',
    primary: '#b874ff',
    accent: '#58ffdc',
  },
  {
    id: 'kuroda_heavy',
    name: 'KURODA',
    tagline: 'HEAVY ROBOTICS & EXOMECH',
    category: 'corp',
    primary: '#ff521c',
    accent: '#f4f6f8',
  },
  {
    id: 'sonix_audio',
    name: 'VOXEL',
    tagline: 'HOLO-ACOUSTIC ELECTRONICS',
    category: 'corp',
    primary: '#38f6dc',
    accent: '#ff3858',
  },
  {
    id: 'aether_transit',
    name: 'MAGLINE',
    tagline: 'CONTINENTAL HYPER-RAIL',
    category: 'corp',
    primary: '#62ff48',
    accent: '#42dcff',
  },
  {
    id: 'biovault_cryo',
    name: 'CRYOVEX',
    tagline: 'SUSPENDED ANIMATION VAULTS',
    category: 'corp',
    primary: '#5ef4ff',
    accent: '#eefcff',
  },

  // 42..47: 6 Textless Cyberpunk Visual Posters
  {
    id: 'poster_cyber_oni',
    name: 'CYBER ONI MASK',
    tagline: '',
    category: 'nightlife',
    primary: '#ff1e42',
    accent: '#3cf4ff',
    textless: true,
  },
  {
    id: 'poster_holo_jellyfish',
    name: 'HOLO JELLYFISH',
    tagline: '',
    category: 'nightlife',
    primary: '#38f4ff',
    accent: '#ff28c8',
    textless: true,
  },
  {
    id: 'poster_maneki_bot',
    name: 'MANEKI-BOT',
    tagline: '',
    category: 'commerce',
    primary: '#ff2442',
    accent: '#ffe038',
    textless: true,
  },
  {
    id: 'poster_orbital_launch',
    name: 'ORBITAL LAUNCH',
    tagline: '',
    category: 'corp',
    primary: '#ff343c',
    accent: '#48f4ff',
    textless: true,
  },
  {
    id: 'poster_synth_cassette',
    name: 'SYNTH CASSETTE',
    tagline: '',
    category: 'nightlife',
    primary: '#42f4ff',
    accent: '#ff2eb8',
    textless: true,
  },
  {
    id: 'poster_glitch_skull',
    name: 'GLITCH SKULL',
    tagline: '',
    category: 'cult',
    primary: '#ff2448',
    accent: '#32f6ff',
    textless: true,
  },

  // 48..52: Underground Entertainment, Hotels, Cinema, Jazz & Arcade
  {
    id: 'club_chrome_arena',
    name: 'IRON JAW ARENA',
    tagline: 'HEAVY AUGMENT BOUTS · TONIGHT 23:00',
    category: 'nightlife',
    primary: '#ff3818',
    accent: '#ffe038',
  },
  {
    id: 'hotel_neon_pods',
    name: 'SLEEPBOX',
    tagline: 'MICRO-CAPSULE HOTEL · VACANCY 14 VTX/HR',
    category: 'nightlife',
    primary: '#38f4ff',
    accent: '#52ff78',
  },
  {
    id: 'cinema_braindance',
    name: 'DREAMREX 9D',
    tagline: 'FULL-SENSORY NEURAL CINEMA',
    category: 'nightlife',
    primary: '#ff44c8',
    accent: '#48f6ff',
  },
  {
    id: 'bar_midnight_jazz',
    name: 'BLUE CHROME JAZZ',
    tagline: 'ROOFTOP 88 LOUNGE · SYNTHS & BRASS',
    category: 'nightlife',
    primary: '#3c9cff',
    accent: '#ffd858',
  },
  {
    id: 'arcade_hyper_poly',
    name: 'POLY-BLITZ ARCADE',
    tagline: 'INSERT CREDIT · 1000+ HOLO-CABINETS',
    category: 'casino',
    primary: '#ffe428',
    accent: '#52ff48',
  },

  // 53..57: Street Commerce, Services & Transit
  {
    id: 'shop_volt_coffee',
    name: 'BLACKOUT ESPRESSO',
    tagline: '24H STIM-CAFE · 400MG SYNTH-CAFFEINE',
    category: 'commerce',
    primary: '#ff9e24',
    accent: '#ffe438',
  },
  {
    id: 'shop_jailbreak_kiosk',
    name: 'ROOTKIT KIOSK',
    tagline: 'BYPASS CORP DRM IN 90 SECONDS',
    category: 'commerce',
    primary: '#48ff64',
    accent: '#ffe034',
  },
  {
    id: 'shop_cyber_pets',
    name: 'NEO-PAWS ROBO-PETS',
    tagline: 'ZERO ALLERGIES · 50-YEAR BATTERY',
    category: 'commerce',
    primary: '#ff7a98',
    accent: '#64f8dc',
  },
  {
    id: 'shop_offworld_movers',
    name: 'ESCAPE VELOCITY',
    tagline: 'ONE-WAY TO LAGRANGE-4 COLONY',
    category: 'commerce',
    primary: '#ffe668',
    accent: '#64f4ff',
  },
  {
    id: 'shop_armored_cab',
    name: 'APEX CAB',
    tagline: 'ARMORED EXPRESS TAXI · BULLETPROOF',
    category: 'commerce',
    primary: '#ffe01a',
    accent: '#48f4ff',
  },

  // 58..61: Dystopian Civic PSAs & Propaganda
  {
    id: 'psa_no_fly_drones',
    name: 'NO-FLY ZONE',
    tagline: 'UNREGISTERED DRONES INTERCEPTED BY EMP',
    category: 'psa',
    primary: '#ff2828',
    accent: '#ffe234',
  },
  {
    id: 'psa_enlist_orbital',
    name: 'THE ORBIT NEEDS YOU!',
    tagline: 'ENLIST IN SECTOR DEFENSE',
    category: 'psa',
    primary: '#d81824',
    accent: '#ffe668',
  },
  {
    id: 'psa_curfew_notice',
    name: 'CURFEW 02:00-05:00',
    tagline: 'AUTOMATED PATROLS ACTIVE IN ALL WARDS',
    category: 'psa',
    primary: '#ffaa18',
    accent: '#ffffff',
  },
  {
    id: 'psa_counterfeit_vitrix',
    name: 'TEST YOUR VITRIX',
    tagline: 'BOOTLEG SHARDS GO CRITICAL!',
    category: 'psa',
    primary: '#ff2898',
    accent: '#ffe838',
  },

  // 62..64: Sleazy Scams, Timeshares & Predatory Payday Loans
  {
    id: 'scam_debt_eraser',
    name: 'ERASE YOUR DEBT!',
    tagline: 'BALANCE --> 0.00 VTX · PING //GHOST.LEDGER',
    category: 'scam',
    primary: '#4eff72',
    accent: '#44f6ff',
  },
  {
    id: 'scam_orbital_condo',
    name: 'WIN A FREE SKY-CONDO!!',
    tagline: 'ABOVE THE SMOG LINE! · 90-MIN BRIEFING*',
    category: 'scam',
    primary: '#ff2498',
    accent: '#ffe838',
  },
  {
    id: 'scam_chrome_loans',
    name: 'FAST CHROME LOANS',
    tagline: '0% DOWN! · 499% APR · INSTANT IMPLANT',
    category: 'scam',
    primary: '#ffe422',
    accent: '#ff1e24',
  },

  // 65..67: Weird Cults, Fortune Parlors & Neo-Luddite Resistance
  {
    id: 'cult_quantum_tarot',
    name: 'QUANTUM TAROT',
    tagline: 'PROBABILITY ORACLE · NEON ALLEY BOOTH 07',
    category: 'cult',
    primary: '#ffd858',
    accent: '#64f4ff',
  },
  {
    id: 'cult_analog_resistance',
    name: 'UNPLUG YOUR SKULL',
    tagline: 'BURN THE GRID · REMAIN HUMAN',
    category: 'cult',
    primary: '#d81422',
    accent: '#f8f4ea',
  },
  {
    id: 'cult_server_migration',
    name: 'THE GREAT MIGRATION',
    tagline: 'THE SERVER SHALL REBOOT · T-MINUS 14 CYCLES',
    category: 'cult',
    primary: '#ff8a24',
    accent: '#ffe668',
  },

  // 68..71: Esoteric Tech Recruitment Puzzles & Cipher Art
  {
    id: 'puzzle_life_glider',
    name: 'GEN(0) --> GEN(2048)',
    tagline: 'SUBMIT HASH @ //LIFE.VOID',
    category: 'puzzle',
    primary: '#3cf6ff',
    accent: '#a8faff',
  },
  {
    id: 'puzzle_asm_crackme',
    name: 'JE //RING0.SYN/HIRED',
    tagline: 'MOV AX, 0xCAFE · XOR 0x1337 · ROL 4',
    category: 'puzzle',
    primary: '#ffb824',
    accent: '#52ff78',
  },
  {
    id: 'puzzle_regex_oracle',
    name: '^1?$|^(11+?)\\1+$',
    tagline: 'OTHERWISE: //PRIMES.SYS',
    category: 'puzzle',
    primary: '#b868ff',
    accent: '#58f4ff',
  },
  {
    id: 'puzzle_wave_interference_poster',
    name: 'WAVE INTERFERENCE',
    tagline: '',
    category: 'puzzle',
    primary: '#3cf4ff',
    accent: '#ff38b8',
    textless: true,
  },
];

export const CORP_BILLBOARD_LOGOS: readonly CorpBillboardMeta[] = Object.freeze(
  RAW_CORP_ENTRIES.map((entry, idx) =>
    Object.freeze({
      ...entry,
      url: `./assets/logos/${entry.id}.svg`,
      slotIndex: idx,
    })
  )
);

export const CORP_SLOTS: readonly CorpSlotDef[] = Object.freeze(
  CORP_BILLBOARD_LOGOS.map((logo, idx) => {
    const col = idx % CORP_ATLAS_COLS;
    const row = Math.floor(idx / CORP_ATLAS_COLS);
    return Object.freeze({
      index: idx,
      id: logo.id,
      x: col * CORP_TILE_WIDTH,
      y: row * CORP_TILE_HEIGHT,
      w: CORP_TILE_WIDTH,
      h: CORP_TILE_HEIGHT,
    });
  })
);

const CORP_SLOT_UVS: ReadonlyArray<[number, number, number, number]> = CORP_SLOTS.map((slot) => {
  const padX = 1.5 / CORP_ATLAS_WIDTH;
  const padY = 1.5 / CORP_ATLAS_HEIGHT;
  return [
    slot.x / CORP_ATLAS_WIDTH + padX,
    slot.y / CORP_ATLAS_HEIGHT + padY,
    (slot.x + slot.w) / CORP_ATLAS_WIDTH - padX,
    (slot.y + slot.h) / CORP_ATLAS_HEIGHT - padY,
  ];
});

/**
 * Return normalized `[u0, v0, u1, v1]` texture coordinates for corporate/cyberpunk billboard slot `slotIndex`.
 */
export function getCorpSlotUv(slotIndex: number): [number, number, number, number] {
  const count = CORP_SLOT_UVS.length;
  const norm = ((Math.floor(slotIndex) % count) + count) % count;
  return CORP_SLOT_UVS[norm];
}

// All odd numbers not divisible by 3 in [5..67] — every entry is coprime to 72,
// guaranteeing a full 72-billboard non-repeating cycle with distinct per-sign orderings.
const CORP_COPRIME_STRIDES: readonly number[] = [
  5, 7, 11, 13, 17, 19, 23, 25, 29, 31, 35, 37, 41, 43, 47, 49, 53, 55, 59, 61, 65, 67,
];

function mixUint32(x: number): number {
  let h = x >>> 0;
  h ^= h >>> 16;
  h = Math.imul(h, 0x7feb352d) >>> 0;
  h ^= h >>> 15;
  h = Math.imul(h, 0x846ca68b) >>> 0;
  h ^= h >>> 16;
  return h >>> 0;
}

export interface CyclingCorpBillboardPick {
  readonly slotIndex: number;
  readonly transitionPulse: number;
}

/**
 * Resolve which of the 72 SVG billboards a given world mount displays at visual clock `timeSec`.
 * Each mount has a unique staggered phase offset in `[0, 10s)`, a coprime non-repeating deck stride,
 * and a brief CRT wipe pulse when switching to the next randomized billboard every 10 seconds.
 */
export function resolveCyclingCorpBillboard(signHash: number, timeSec: number): CyclingCorpBillboardPick {
  const count = CORP_BILLBOARD_LOGOS.length;
  const h0 = mixUint32(signHash);
  const h1 = mixUint32(h0 ^ 0x517cc1b7);
  const h2 = mixUint32(h1 ^ 0x9e3779b9);

  const safeTime = Number.isFinite(timeSec) && timeSec > 0 ? timeSec : 0;
  const phaseSec = (h1 / 0x100000000) * CORP_BILLBOARD_CYCLE_SEC;
  const shifted = safeTime + phaseSec;
  const epoch = Math.floor(shifted / CORP_BILLBOARD_CYCLE_SEC);
  const cycleElapsed = shifted - epoch * CORP_BILLBOARD_CYCLE_SEC;

  const deckRound = Math.floor(epoch / count);
  const stepInDeck = epoch - deckRound * count;
  const startOffset = (h0 + Math.imul(deckRound, 29)) % count;
  const stride = CORP_COPRIME_STRIDES[(h2 + deckRound) % CORP_COPRIME_STRIDES.length];
  const slotIndex = (startOffset + stepInDeck * stride) % count;

  // Trigger a crisp 0.4s transition pulse only after live playback begins (never on static t=0 frames).
  const transitionPulse =
    safeTime > 0 && cycleElapsed < CORP_BILLBOARD_TRANSITION_SEC ? 1 - cycleElapsed / CORP_BILLBOARD_TRANSITION_SEC : 0;

  return { slotIndex, transitionPulse };
}

/** Rounding the canvas to whole pixels moves its scale by a fraction of this. Quality steps move it far more. */
const CORP_SCALE_TOLERANCE = 0.01;

const CORP_ATLAS_STYLE_ID = 'world-corp-billboard-atlas-styles';

function injectCorpAtlasStylesOnce(): void {
  if (typeof document === 'undefined') return;
  if (document.getElementById(CORP_ATLAS_STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = CORP_ATLAS_STYLE_ID;
  style.textContent = `
    #world-corp-billboard-atlas {
      position: relative;
      width: ${CORP_ATLAS_WIDTH}px;
      height: ${CORP_ATLAS_HEIGHT}px;
      overflow: hidden;
      pointer-events: none;
      background: #020306;
      color: #f2fbff;
      font-family: ${SIGNAGE_CYBER_FONT_STACK};
      user-select: none;
    }
    #world-corp-billboard-atlas .cb-tile {
      position: absolute;
      box-sizing: border-box;
      overflow: hidden;
      background: #020306;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
    }
    #world-corp-billboard-atlas .cb-tile > .cb-logo {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      object-fit: fill;
      display: block;
      opacity: 0;
    }
    #world-corp-billboard-atlas .cb-tile.is-loaded > .cb-logo {
      opacity: 1;
    }
    #world-corp-billboard-atlas .cb-tile > .cb-fallback {
      position: relative;
      z-index: 1;
      width: 100%;
      height: 100%;
      box-sizing: border-box;
      padding: 18px 22px;
      border: 3px solid var(--cb-primary, #2eeeff);
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 8px;
      text-align: center;
    }
    #world-corp-billboard-atlas .cb-tile.is-loaded > .cb-fallback {
      display: none;
    }
    #world-corp-billboard-atlas .cb-fb-title {
      font-size: 24px;
      font-weight: 900;
      letter-spacing: 0.08em;
      color: var(--cb-primary, #2eeeff);
      text-shadow: 0 0 12px var(--cb-primary, #2eeeff);
    }
    #world-corp-billboard-atlas .cb-fb-sub {
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.12em;
      color: var(--cb-accent, #ffffff);
    }
  `;
  document.head?.appendChild(style);
}

/**
 * Manages the 2048x2048 mipmapped WebGL2 cyberpunk billboard atlas packing 72 bespoke SVG logos
 * & posters via Chrome's HTML-in-Canvas Origin Trial (`gl.texElementSubImage2D`) with seamless
 * Canvas2D fallback (`gl.texSubImage2D`).
 */
export class CorpBillboardAtlas {
  gl: WebGL2RenderingContext;
  canvas: DrawableCanvasLike | null;
  width: number;
  height: number;
  enabled: boolean;
  useHtmlInCanvas: boolean;
  texture: WebGLTexture | null;
  lastUploadedSlots: number[];
  private _texWidth: number;
  private _texHeight: number;
  private _dom: CorpDomBackend | null;
  private _pendingDirtySlots: Set<number>;
  private _paintPending: boolean;
  /** Canvas width, height, DPR and quality step at the last scale check. */
  private _checkedCanvas: [number, number, number, number];
  private _fallbackCanvas: HTMLCanvasElement | OffscreenCanvas | null;
  private _fallbackCtx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
  private _rectUploader: AtlasRectUploader;
  private _fallbackSlots: readonly AtlasRect[];
  private _fallbackImages: Map<number, HTMLImageElement | null>;
  private _fallbackDirtySlots: Set<number>;
  private _fallbackFlushScheduled: boolean;
  private _disposed: boolean;

  constructor(gl: WebGL2RenderingContext, canvas: HTMLCanvasElement | null = null) {
    this.gl = gl;
    this.canvas = canvas;
    this.width = CORP_ATLAS_WIDTH;
    this.height = CORP_ATLAS_HEIGHT;
    this.enabled = true;
    this.useHtmlInCanvas = false;
    this.lastUploadedSlots = [];

    this.texture = createMipmappedAtlasTexture(gl, this.width, this.height);
    generateTextureMipmapsSafe(this.gl, this.texture);
    this._texWidth = this.width;
    this._texHeight = this.height;

    this._dom = null;
    this._pendingDirtySlots = new Set<number>();
    this._paintPending = false;
    this._checkedCanvas = [0, 0, 0, 0];

    this._fallbackCanvas = null;
    this._fallbackCtx = null;
    this._rectUploader = new AtlasRectUploader();
    this._fallbackSlots = CORP_SLOTS;
    this._fallbackImages = new Map();
    this._fallbackDirtySlots = new Set<number>();
    this._fallbackFlushScheduled = false;
    this._disposed = false;

    this._initBackend();
  }

  get texWidth(): number {
    return this._texWidth;
  }

  get texHeight(): number {
    return this._texHeight;
  }

  _fitsMaxTexForHtmlInCanvas(): boolean {
    return fitsMaxTexForHtmlInCanvas(this.gl, this.width);
  }

  private _ensureTextureSize(useDpr: boolean): boolean {
    if (!this.gl || !this.texture || this.gl.isContextLost?.()) return false;
    const { w, h } = computeScaledAtlasDimensions(this.gl, this.width, this.height, useDpr);
    if (this._texWidth === w && this._texHeight === h) return false;
    this._texWidth = w;
    this._texHeight = h;
    allocateAtlasTextureStorage(this.gl, this.texture, w, h);
    CORP_SLOTS.forEach((_, idx) => this._pendingDirtySlots.add(idx));
    return true;
  }

  private _requestDomPaint(): void {
    if (this._disposed || this._paintPending) return;
    if (typeof this.canvas?.requestPaint !== 'function') return;
    this._paintPending = true;
    try {
      this.canvas.requestPaint();
    } catch {
      this._paintPending = false;
    }
  }

  private _buildTileElement(slot: CorpSlotDef, slotIdx: number, elToSlot: Map<unknown, number>): CorpTileRef {
    const meta = CORP_BILLBOARD_LOGOS[slotIdx];
    const el = document.createElement('div');
    el.className = 'cb-tile';
    el.setAttribute('drawable', '');
    el.dataset.corp = meta.id;
    Object.assign(el.style, {
      left: `${slot.x}px`,
      top: `${slot.y}px`,
      width: `${slot.w}px`,
      height: `${slot.h}px`,
    });
    el.style.setProperty('--cb-primary', meta.primary);
    el.style.setProperty('--cb-accent', meta.accent);
    elToSlot.set(el, slotIdx);

    const fallback = document.createElement('div');
    fallback.className = 'cb-fallback';
    const titleEl = document.createElement('div');
    titleEl.className = 'cb-fb-title';
    titleEl.textContent = meta.textless ? '◈' : meta.name;
    fallback.appendChild(titleEl);
    if (meta.tagline) {
      const subEl = document.createElement('div');
      subEl.className = 'cb-fb-sub';
      subEl.textContent = meta.tagline;
      fallback.appendChild(subEl);
    }

    const img = document.createElement('img');
    img.className = 'cb-logo';
    img.alt = '';
    img.decoding = 'async';

    const ref: CorpTileRef = { el, img, settled: false, baked: false };
    const settle = (className: string) => {
      if (this._disposed || !this.useHtmlInCanvas) return;
      ref.settled = true;
      el.className = className;
      this._pendingDirtySlots.add(slotIdx);
      this._attachTiles();
    };
    img.addEventListener('load', () => settle('cb-tile is-loaded'));
    img.addEventListener('error', () => settle('cb-tile'));
    img.src = resolveAssetUrl(meta.url);

    el.appendChild(fallback);
    el.appendChild(img);
    this._pendingDirtySlots.add(slotIdx);
    return ref;
  }

  private _attachTiles(): void {
    const dom = this._dom;
    if (!dom || !this.canvas) return;
    if (!dom.root.parentNode) {
      CORP_SLOTS.forEach((_, idx) => this._pendingDirtySlots.add(idx));
      this.canvas.appendChild(dom.root);
    }
    this._requestDomPaint();
  }

  /** Chrome keeps no picture of the tiles while the canvas is hidden, such as behind the small screen card. */
  private _isCanvasHidden(): boolean {
    const rect = this.canvas?.getBoundingClientRect?.();
    return Boolean(rect && (rect.width <= 1 || rect.height <= 1));
  }

  /** Takes the tiles off the canvas, so Chrome stops repainting them, once the texture holds every one. */
  private _detachBakedTiles(dom: CorpDomBackend): void {
    for (const idx of this.lastUploadedSlots) dom.tiles[idx].baked = dom.tiles[idx].settled;
    dom.tiles.forEach((tile, idx) => {
      if (tile.settled && !tile.baked) this._pendingDirtySlots.add(idx);
    });
    if (this._pendingDirtySlots.size > 0) this._requestDomPaint();
    else if (dom.tiles.every((tile) => tile.settled)) dom.root.parentNode?.removeChild(dom.root);
  }

  /**
   * Call before each draw, after the canvas is sized. A finished texture keeps its scale through the
   * governor's quality steps (`perfLevel` above 0), and is baked again only when full quality needs
   * another scale (display or settings change) or the canvas has become finer than the texture.
   */
  update(perfLevel = 0): void {
    const { canvas, _dom: dom, _checkedCanvas: checked } = this;
    if (!canvas || !dom || dom.root.parentNode || this.gl.isContextLost?.()) return;
    const dpr = getRawDevicePixelRatio();
    if (checked[0] === canvas.width && checked[1] === canvas.height && checked[2] === dpr && checked[3] === perfLevel) {
      return;
    }
    if (this._isCanvasHidden()) return;
    this._checkedCanvas = [canvas.width, canvas.height, dpr, perfLevel];
    const change = (getEffectiveAtlasDpr(this.gl, this.width) * this.width) / this._texWidth - 1;
    if (change > CORP_SCALE_TOLERANCE || (perfLevel === 0 && change < -CORP_SCALE_TOLERANCE)) this._attachTiles();
  }

  private _handleDomPaint(ev?: Event & { changedElements?: unknown[] }): void {
    this._paintPending = false;
    const dom = this._dom;
    // Other atlases share this canvas and its paint events.
    if (this._disposed || !this.texture || !dom?.root.parentNode || this.gl.isContextLost?.()) return;
    // The browser paints every tile when the canvas comes back.
    if (this._isCanvasHidden()) return;
    try {
      const resized = this._ensureTextureSize(true);
      this.lastUploadedSlots = uploadDrawableAtlasElements({
        gl: this.gl,
        texture: this.texture,
        slots: CORP_SLOTS,
        elements: dom.tiles.map((t) => t.el),
        elToSlotIdx: dom.elToSlot,
        pendingDirtySlots: this._pendingDirtySlots,
        ev,
        resized,
        atlasWidth: this.width,
        atlasHeight: this.height,
        texWidth: this._texWidth,
        texHeight: this._texHeight,
      });
      this._detachBakedTiles(dom);
    } catch {
      this._teardownDomBackend();
      this._initFallbackCanvas();
    }
  }

  private _initBackend(): void {
    const targetCanvas = this.canvas;
    const canUseDom =
      targetCanvas && isHtmlInCanvasSupported(this.gl, targetCanvas) && this._fitsMaxTexForHtmlInCanvas();
    if (canUseDom) {
      try {
        injectCorpAtlasStylesOnce();
        const root = createDrawableAtlasRoot(targetCanvas, 'world-corp-billboard-atlas');
        const elToSlot = new Map<unknown, number>();
        const tiles = CORP_SLOTS.map((slot, idx) => {
          const ref = this._buildTileElement(slot, idx, elToSlot);
          root.appendChild(ref.el);
          return ref;
        });

        const onPaint = (ev?: Event & { changedElements?: unknown[] }) => this._handleDomPaint(ev);
        this._dom = { root, tiles, elToSlot, onPaint };
        targetCanvas.appendChild(root);
        targetCanvas.addEventListener('paint', onPaint);
        this.useHtmlInCanvas = true;
        this._ensureTextureSize(true);
        this._requestDomPaint();
      } catch {
        this._teardownDomBackend();
      }
    }

    if (!this.useHtmlInCanvas) {
      this._initFallbackCanvas();
    }
  }

  private _paintFallbackPlaceholder(
    ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
    slot: AtlasRect,
    meta: CorpBillboardMeta,
    scale = 1
  ): void {
    ctx.fillStyle = '#03050a';
    ctx.fillRect(slot.x, slot.y, slot.w, slot.h);

    ctx.strokeStyle = meta.primary;
    ctx.lineWidth = 3 * scale;
    const inset = 5 * scale;
    ctx.strokeRect(slot.x + inset, slot.y + inset, slot.w - inset * 2, slot.h - inset * 2);

    ctx.fillStyle = meta.primary;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `900 ${(meta.textless ? 40 : 24) * scale}px ${SIGNAGE_CYBER_FONT_STACK}`;
    ctx.fillText(meta.textless ? '◈' : meta.name, slot.x + slot.w * 0.5, slot.y + slot.h * 0.44, slot.w - 28 * scale);

    if (meta.tagline) {
      ctx.fillStyle = meta.accent;
      ctx.font = `700 ${11 * scale}px ${SIGNAGE_CYBER_FONT_STACK}`;
      ctx.fillText(meta.tagline, slot.x + slot.w * 0.5, slot.y + slot.h * 0.68, slot.w - 28 * scale);
    }
  }

  private _scheduleFallbackUpload(slotIdx: number): void {
    if (this._disposed) return;
    this._fallbackDirtySlots.add(slotIdx);
    if (this._fallbackFlushScheduled) return;
    this._fallbackFlushScheduled = true;
    const flush = () => {
      this._fallbackFlushScheduled = false;
      this._flushFallbackUploads();
    };
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(flush);
    } else {
      queueMicrotask(flush);
    }
  }

  private _flushFallbackUploads(): void {
    if (this._disposed || this.useHtmlInCanvas) return;
    const gl = this.gl;
    const ctx = this._fallbackCtx;
    if (!gl || !ctx || !this.texture || !this._fallbackCanvas || gl.isContextLost?.()) return;
    // One logo a frame: most arrive together, and Safari needs up to 90 ms to draw each.
    const [idx, next] = this._fallbackDirtySlots;
    if (idx === undefined) return;
    this._fallbackDirtySlots.delete(idx);
    if (next !== undefined) this._scheduleFallbackUpload(next);

    const slot = this._fallbackSlots[idx];
    const img = this._fallbackImages.get(idx);
    if (slot && img && img.complete && img.naturalWidth > 0) {
      ctx.imageSmoothingEnabled = true;
      if ('imageSmoothingQuality' in ctx) {
        (ctx as CanvasRenderingContext2D).imageSmoothingQuality = 'high';
      }
      ctx.fillStyle = '#020306';
      ctx.fillRect(slot.x, slot.y, slot.w, slot.h);
      ctx.drawImage(img, slot.x, slot.y, slot.w, slot.h);
      uploadFallbackCanvasRects(
        gl,
        this.texture,
        this._fallbackCanvas,
        this._rectUploader,
        this._fallbackSlots,
        [idx],
        false
      );
      this.lastUploadedSlots = [idx];
      announceAtlasChange(this.canvas);
    }
    this._settleFallbackLogo(idx);
  }

  /** The logo is in the texture, or has failed and keeps its text card. After the last one the canvas is not needed. */
  private _settleFallbackLogo(slotIdx: number): void {
    this._fallbackImages.set(slotIdx, null);
    if (Array.from(this._fallbackImages.values()).some((img) => img)) return;
    generateTextureMipmapsSafe(this.gl, this.texture);
    this._filterFallback(this.gl.LINEAR_MIPMAP_LINEAR);
    // Safari holds on to the memory of a canvas until its size is 0.
    if (this._fallbackCanvas) this._fallbackCanvas.width = this._fallbackCanvas.height = 0;
    this._fallbackCanvas = null;
    this._fallbackCtx = null;
    this._rectUploader.dispose();
  }

  private _filterFallback(filter: number): void {
    const gl = this.gl;
    if (!this.texture || gl.isContextLost?.()) return;
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.bindTexture(gl.TEXTURE_2D, null);
  }

  private _initFallbackCanvas(): void {
    this.useHtmlInCanvas = false;
    // Supersample fallback Canvas2D to 4096x4096 (680x340 per 2:1 SVG) whenever GPU maxTextureSize allows,
    // preserving full 512x256 SVG detail even without Chrome's HTML-in-Canvas Origin Trial enabled.
    const maxTex = getAtlasMaxTextureSize(this.gl);
    const scale = maxTex >= this.width * 2 && maxTex >= this.height * 2 ? 2 : 1;
    const targetW = this.width * scale;
    const targetH = this.height * scale;
    this._fallbackSlots =
      scale === 1
        ? CORP_SLOTS
        : CORP_SLOTS.map((s) => ({
            x: s.x * scale,
            y: s.y * scale,
            w: s.w * scale,
            h: s.h * scale,
          }));
    if (this.texture && !this.gl.isContextLost?.() && (this._texWidth !== targetW || this._texHeight !== targetH)) {
      this._texWidth = targetW;
      this._texHeight = targetH;
      allocateAtlasTextureStorage(this.gl, this.texture, targetW, targetH);
    }
    const canvas = createAtlasCanvas(targetW, targetH);
    const ctx = canvas ? canvas.getContext('2d') : null;
    this._fallbackCanvas = canvas;
    this._fallbackCtx = ctx;
    if (!ctx || !canvas) return;

    ctx.fillStyle = '#020306';
    ctx.fillRect(0, 0, targetW, targetH);
    this._fallbackSlots.forEach((slot, idx) =>
      this._paintFallbackPlaceholder(ctx, slot, CORP_BILLBOARD_LOGOS[idx], scale)
    );

    if (this.texture) {
      const allSlots = this._fallbackSlots.map((_, i) => i);
      uploadFallbackCanvasRects(this.gl, this.texture, canvas, this._rectUploader, this._fallbackSlots, allSlots);
      this.lastUploadedSlots = allSlots;
    }

    if (typeof Image === 'undefined') return;
    this._filterFallback(this.gl.LINEAR);
    CORP_BILLBOARD_LOGOS.forEach((meta, idx) => {
      try {
        const img = new Image();
        img.decoding = 'async';
        img.onload = () => this._scheduleFallbackUpload(idx);
        img.onerror = () => this._settleFallbackLogo(idx);
        img.src = resolveAssetUrl(meta.url);
        this._fallbackImages.set(idx, img);
      } catch {
        this._fallbackImages.set(idx, null);
      }
    });
  }

  private _teardownDomBackend(): void {
    if (this._dom) {
      detachAtlasDomBackend(this.canvas, this._dom.onPaint, this._dom.root);
      this._dom.elToSlot.clear();
      this._dom = null;
    }
    this._pendingDirtySlots.clear();
    this._paintPending = false;
    this.useHtmlInCanvas = false;
  }

  dispose(freeGpu = true): void {
    this._disposed = true;
    this._teardownDomBackend();
    deleteAtlasTexture(this.gl, this.texture, freeGpu);
    this.texture = null;
    this._fallbackCanvas = null;
    this._fallbackCtx = null;
    this._rectUploader.dispose();
    this._fallbackImages.clear();
    this._fallbackDirtySlots.clear();
  }
}
