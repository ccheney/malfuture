/**
 * Locked Moebius / Ligne-Claire / Borderlands Cyberpunk Palette.
 * Tuned directly against the user's valley & overgrown megacity references.
 */

export type RGB = [number, number, number];

export interface FactionPalette {
  name: string;
  primaryHex: string;
  secondaryHex: string;
  accentHex: string;
  glowHex: string;
  primary: RGB;
  secondary: RGB;
  accent: RGB;
  glow: RGB;
}

export interface PaletteFactions extends Record<string, FactionPalette> {
  ironbloom: FactionPalette;
  glassbone: FactionPalette;
  chitin: FactionPalette;
  aurelia: FactionPalette;
  rustborn: FactionPalette;
}

export interface PaletteConfig {
  inkHex: string;
  ink: RGB;
  shadowTint: RGB;
  fogExploredTint: RGB;
  haze: RGB;
  sunLight: RGB;
  skyAmbient: RGB;
  terrain: {
    dirt: RGB;
    dirtDark: RGB;
    sandstone: RGB;
    concrete: RGB;
    concreteLight: RGB;
    asphalt: RGB;
    marsh: RGB;
    seep: RGB;
    seepMint: RGB;
    cliff: RGB;
    megacity: RGB;
    water: RGB;
    ford: RGB;
    ramp: RGB;
  };
  metal: {
    gunmetal: RGB;
    deepSteel: RGB;
    chalk: RGB;
    rust: RGB;
  };
  factions: PaletteFactions;
  vitrix: {
    viridianCore: RGB;
    viridianMid: RGB;
    viridianDeep: RGB;
    viridianGlow: RGB;
    voltaicCore: RGB;
    voltaicMid: RGB;
    voltaicDeep: RGB;
    voltaicGlow: RGB;
  };
  foliage: {
    sunlit: RGB;
    olive: RGB;
    mid: RGB;
    deep: RGB;
    darkLeaf: RGB;
  };
  fx: {
    explosionCore: RGB;
    explosionOrange: RGB;
    smoke: RGB;
    selectGreen: RGB;
    attackRed: RGB;
    harvestCyan: RGB;
    gold: RGB;
  };
}

export interface TeamColor {
  index: number;
  id: string;
  name: string;
  hex: string;
  primaryHex: string;
  secondaryHex: string;
  accentHex: string;
  glowHex: string;
  rgb: RGB;
  primary: RGB;
  secondary: RGB;
  accent: RGB;
  glow: RGB;
}

export function hexToRgb(hex: string): RGB {
  const clean = hex.replace('#', '');
  const n = parseInt(clean, 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

export interface SolarpunkMapLike {
  id?: string | null;
  theme?: string | null;
  mapTheme?: {
    id?: string | null;
    assetPack?: string | null;
    signTone?: string | null;
    [key: string]: unknown;
  } | null;
  [key: string]: unknown;
}

/**
 * Strict isolation predicate for Solarpunk maps (e.g. `helios_commons`).
 * Returns false for all existing cyberpunk maps so their visuals remain pixel-identical.
 */
export function isSolarpunkMap(map: SolarpunkMapLike | object | null | undefined): boolean {
  if (!map || typeof map !== 'object') return false;
  const m = map as SolarpunkMapLike;
  return (
    m.theme === 'solarpunk' ||
    m.mapTheme?.assetPack === 'solarpunk' ||
    m.mapTheme?.signTone === 'solarpunk' ||
    m.id === 'helios_commons' ||
    m.mapTheme?.id === 'helios_commons'
  );
}

/**
 * District neon / architectural glow styles:
 * - 0..9: Cyberpunk district styles
 * - 10: Dead / Abandoned placeholder (`DEAD_COLOR_STYLE`)
 * - 11..14: Dedicated Solarpunk wards (all strictly outside MALFUTURE's 4 hazard hue bands, #80)
 *
 * Each entry holds two emissive colours (glow A, glow B) in linear RGB matching `propInstanced.vert`.
 */
export const DISTRICT_STYLE_NEONS: ReadonlyArray<readonly [number, number, number, number, number, number]> = [
  [1.0, 0.18, 0.62, 0.18, 0.94, 1.0], // 0: Neo-Tokyo Magenta
  [1.0, 0.66, 0.18, 1.0, 0.92, 0.62], // 1: Brutalist Terracotta
  [0.2, 0.96, 0.56, 0.1, 0.8, 0.78], // 2: Bio-Corp Ceramic
  [1.0, 0.22, 0.28, 1.0, 0.52, 0.14], // 3: Syndicate Crimson
  [0.22, 0.6, 1.0, 0.82, 0.96, 1.0], // 4: Arcology Cobalt
  [0.76, 1.0, 0.22, 1.0, 0.68, 0.14], // 5: Acid Ochre Yard
  [0.68, 0.32, 1.0, 1.0, 0.36, 0.56], // 6: Ultraviolet Market
  [1.0, 0.82, 0.28, 0.28, 0.9, 0.88], // 7: Chalk Solar-Tech
  [1.0, 0.42, 0.12, 0.34, 0.95, 0.68], // 8: Verdigris Foundry
  [0.95, 0.18, 0.24, 0.34, 0.72, 1.0], // 9: Stealth Blacknet
  [0.09, 0.1, 0.11, 0.11, 0.11, 0.12], // 10: Dead / Abandoned (DEAD_COLOR_STYLE)
  [0.937, 0.773, 0.416, 0.282, 0.749, 0.706], // 11: Solarpunk Terracotta & Brass Ward (#efc56a / #48bfb4)
  [0.361, 0.788, 0.722, 0.941, 0.812, 0.49], // 12: Solarpunk Travertine & Sage Ward (#5cc9b8 / #f0cf7d)
  [0.91, 0.549, 0.408, 0.384, 0.8, 0.722], // 13: Solarpunk Cedar & Copper Ward (#e88c68 / #62ccb8)
  [0.949, 0.788, 0.408, 0.322, 0.659, 0.784], // 14: Solarpunk Chalk & Ochre Ward (#f2c968 / #52a8c8)
];

/** Painted hull and trim of each district style, matching `resolveBuildingPalette` in `propInstanced.vert`. */
export const DISTRICT_STYLE_PAINT: ReadonlyArray<{ hull: RGB; trim: RGB }> = [
  { hull: [0.35, 0.33, 0.47], trim: [0.6, 0.62, 0.72] }, // 0: Neo-Tokyo Magenta
  { hull: [0.56, 0.36, 0.28], trim: [0.28, 0.26, 0.27] }, // 1: Brutalist Terracotta
  { hull: [0.76, 0.78, 0.74], trim: [0.22, 0.28, 0.3] }, // 2: Bio-Corp Ceramic
  { hull: [0.37, 0.26, 0.29], trim: [0.66, 0.24, 0.24] }, // 3: Syndicate Crimson
  { hull: [0.35, 0.47, 0.64], trim: [0.68, 0.74, 0.82] }, // 4: Arcology Cobalt
  { hull: [0.64, 0.52, 0.26], trim: [0.25, 0.27, 0.31] }, // 5: Acid Ochre Yard
  { hull: [0.37, 0.28, 0.55], trim: [0.62, 0.46, 0.34] }, // 6: Ultraviolet Market
  { hull: [0.74, 0.71, 0.64], trim: [0.34, 0.38, 0.44] }, // 7: Chalk Solar-Tech
  { hull: [0.29, 0.47, 0.43], trim: [0.58, 0.34, 0.22] }, // 8: Verdigris Foundry
  { hull: [0.25, 0.29, 0.36], trim: [0.42, 0.48, 0.56] }, // 9: Stealth Blacknet
  { hull: [0.52, 0.49, 0.43], trim: [0.45, 0.27, 0.18] }, // 10: Dead / Abandoned (DEAD_COLOR_STYLE)
  { hull: [0.722, 0.463, 0.329], trim: [0.549, 0.427, 0.275] }, // 11: Solarpunk: Terracotta & Brass Ward
  { hull: [0.831, 0.8, 0.722], trim: [0.329, 0.471, 0.392] }, // 12: Solarpunk: Travertine & Sage Ward
  { hull: [0.612, 0.435, 0.306], trim: [0.302, 0.522, 0.471] }, // 13: Solarpunk: Cedar & Copper Ward
  { hull: [0.875, 0.843, 0.769], trim: [0.69, 0.545, 0.322] }, // 14: Solarpunk: Chalk & Ochre Ward
];

/**
 * Locked Solarpunk terrain & freshwater surface colors (used only when `isSolarpunkMap(map)` is true).
 */
export const SOLARPUNK_TERRAIN_PALETTE = {
  concrete: hexToRgb('#c8bfa8'),
  concreteLight: hexToRgb('#d8d0bc'),
  asphalt: hexToRgb('#a89d86'),
  asphaltLight: hexToRgb('#bfb59d'),
  marsh: hexToRgb('#467255'),
  marshHighlight: hexToRgb('#5e8a5c'),
  waterDeep: hexToRgb('#146d7a'),
  waterMid: hexToRgb('#2496a3'),
  waterCrest: hexToRgb('#6cd2d6'),
  fordShallow: hexToRgb('#4eb0a2'),
  fordPebble: hexToRgb('#c8bfa4'),
  cliffDark: hexToRgb('#9b8566'),
  cliffLight: hexToRgb('#c4ad87'),
  ramp: hexToRgb('#bfb49c'),
  dayHaze: hexToRgb('#bfe0d4'),
  twilightHaze: hexToRgb('#243d4c'),
} as const;

export const PALETTE: PaletteConfig = {
  inkHex: '#111318',
  ink: hexToRgb('#111318'),
  shadowTint: hexToRgb('#1c2436'),
  fogExploredTint: hexToRgb('#2a3c4f'),
  haze: hexToRgb('#9cc6b4'), // Pale sunlit-mint horizon mist
  sunLight: [1.2, 1.09, 0.89],
  skyAmbient: [0.41, 0.5, 0.64],

  terrain: {
    dirt: hexToRgb('#9d6146'), // Weathered ochre-sienna wasteland earth
    dirtDark: hexToRgb('#744533'),
    sandstone: hexToRgb('#c89368'), // Ochre cliff ledges
    concrete: hexToRgb('#505964'), // Dark cyberpunk ferro-slate industrial base
    concreteLight: hexToRgb('#616c78'),
    asphalt: hexToRgb('#343c47'),
    marsh: hexToRgb('#2d5444'),
    seep: hexToRgb('#86db63'), // Luminous chartreuse river water
    seepMint: hexToRgb('#aef288'), // Bright mint river highlight
    cliff: hexToRgb('#6e483a'),
    megacity: hexToRgb('#323f4f'),
    water: hexToRgb('#1a6f82'),
    ford: hexToRgb('#3d9399'),
    ramp: hexToRgb('#7a6c5e'),
  },

  metal: {
    gunmetal: hexToRgb('#465362'),
    deepSteel: hexToRgb('#2a333f'),
    chalk: hexToRgb('#e4dcc8'), // Weathered chalk-white industrial rover/armor
    rust: hexToRgb('#b35238'),
  },

  factions: {
    ironbloom: {
      name: 'Ironbloom Syndicate',
      primaryHex: '#e25236',
      secondaryHex: '#e8b339',
      accentHex: '#e4dcc8',
      glowHex: '#ff7a52',
      primary: hexToRgb('#e25236'),
      secondary: hexToRgb('#e8b339'),
      accent: hexToRgb('#e4dcc8'),
      glow: hexToRgb('#ff7a52'),
    },
    glassbone: {
      name: 'Glassbone Collective',
      primaryHex: '#2b9bf0',
      secondaryHex: '#f5c438',
      accentHex: '#2b3646',
      glowHex: '#5ec4ff',
      primary: hexToRgb('#2b9bf0'),
      secondary: hexToRgb('#f5c438'),
      accent: hexToRgb('#2b3646'),
      glow: hexToRgb('#5ec4ff'),
    },
    chitin: {
      name: 'Chitin Covenant',
      primaryHex: '#c842ff',
      secondaryHex: '#9eff38',
      accentHex: '#2d1b3d',
      glowHex: '#e07bff',
      primary: hexToRgb('#c842ff'),
      secondary: hexToRgb('#9eff38'),
      accent: hexToRgb('#2d1b3d'),
      glow: hexToRgb('#e07bff'),
    },
    aurelia: {
      name: 'Aurelia Directorate',
      primaryHex: '#dce8f5',
      secondaryHex: '#f2c144',
      accentHex: '#1a2d4a',
      glowHex: '#38e8ff',
      primary: hexToRgb('#dce8f5'),
      secondary: hexToRgb('#f2c144'),
      accent: hexToRgb('#1a2d4a'),
      glow: hexToRgb('#38e8ff'),
    },
    rustborn: {
      name: 'Rustborn Nomads',
      primaryHex: '#d96326',
      secondaryHex: '#f2a92c',
      accentHex: '#3a241b',
      glowHex: '#ff8533',
      primary: hexToRgb('#d96326'),
      secondary: hexToRgb('#f2a92c'),
      accent: hexToRgb('#3a241b'),
      glow: hexToRgb('#ff8533'),
    },
  },

  vitrix: {
    viridianCore: hexToRgb('#a8ff4a'),
    viridianMid: hexToRgb('#3ce86e'),
    viridianDeep: hexToRgb('#0f8c54'),
    viridianGlow: hexToRgb('#6bff78'),

    voltaicCore: hexToRgb('#c6ffff'),
    voltaicMid: hexToRgb('#2cf6ff'),
    voltaicDeep: hexToRgb('#0c7da6'),
    voltaicGlow: hexToRgb('#4df5ff'),
  },

  foliage: {
    sunlit: hexToRgb('#78a848'),
    olive: hexToRgb('#4c7c3b'),
    mid: hexToRgb('#325930'),
    deep: hexToRgb('#182e24'),
    darkLeaf: hexToRgb('#26452e'),
  },

  fx: {
    explosionCore: hexToRgb('#fff2a6'),
    explosionOrange: hexToRgb('#ff6b2b'),
    smoke: hexToRgb('#363e4a'),
    selectGreen: hexToRgb('#8bff54'),
    attackRed: hexToRgb('#ff463d'),
    harvestCyan: hexToRgb('#3ef7ff'),
    gold: hexToRgb('#f5c438'),
  },
};

/**
 * 6-Player Team Color Schemes for 2P/3P/4P/6P skirmishes.
 * Ensures even mirror-faction AI commanders remain crisp & distinct
 * across 3D unit paint, HP bars, tactical brackets, and minimap icons.
 */
export const TEAM_COLORS: TeamColor[] = [
  {
    index: 0,
    id: 'vermilion',
    name: 'Vermilion',
    hex: '#e25236',
    primaryHex: '#e25236',
    secondaryHex: '#e8b339',
    accentHex: '#e4dcc8',
    glowHex: '#ff7a52',
    rgb: hexToRgb('#e25236'),
    primary: hexToRgb('#e25236'),
    secondary: hexToRgb('#e8b339'),
    accent: hexToRgb('#e4dcc8'),
    glow: hexToRgb('#ff7a52'),
  },
  {
    index: 1,
    id: 'cobalt',
    name: 'Cobalt',
    hex: '#2b9bf0',
    primaryHex: '#2b9bf0',
    secondaryHex: '#f5c438',
    accentHex: '#2b3646',
    glowHex: '#5ec4ff',
    rgb: hexToRgb('#2b9bf0'),
    primary: hexToRgb('#2b9bf0'),
    secondary: hexToRgb('#f5c438'),
    accent: hexToRgb('#2b3646'),
    glow: hexToRgb('#5ec4ff'),
  },
  {
    index: 2,
    id: 'orchid',
    name: 'Orchid',
    hex: '#c842ff',
    primaryHex: '#c842ff',
    secondaryHex: '#9eff38',
    accentHex: '#2d1b3d',
    glowHex: '#e07bff',
    rgb: hexToRgb('#c842ff'),
    primary: hexToRgb('#c842ff'),
    secondary: hexToRgb('#9eff38'),
    accent: hexToRgb('#2d1b3d'),
    glow: hexToRgb('#e07bff'),
  },
  {
    index: 3,
    id: 'solar',
    name: 'Solar Gold',
    hex: '#ffbe2e',
    primaryHex: '#ffbe2e',
    secondaryHex: '#fff0a8',
    accentHex: '#3b2e16',
    glowHex: '#ffd76a',
    rgb: hexToRgb('#ffbe2e'),
    primary: hexToRgb('#ffbe2e'),
    secondary: hexToRgb('#fff0a8'),
    accent: hexToRgb('#3b2e16'),
    glow: hexToRgb('#ffd76a'),
  },
  {
    index: 4,
    id: 'emerald',
    name: 'Bio-Mint',
    hex: '#26e698',
    primaryHex: '#26e698',
    secondaryHex: '#9cffe0',
    accentHex: '#15382c',
    glowHex: '#5effbe',
    rgb: hexToRgb('#26e698'),
    primary: hexToRgb('#26e698'),
    secondary: hexToRgb('#9cffe0'),
    accent: hexToRgb('#15382c'),
    glow: hexToRgb('#5effbe'),
  },
  {
    index: 5,
    id: 'magenta',
    name: 'Neon Rose',
    hex: '#ff3d8b',
    primaryHex: '#ff3d8b',
    secondaryHex: '#ffc2dc',
    accentHex: '#3c182a',
    glowHex: '#ff78b0',
    rgb: hexToRgb('#ff3d8b'),
    primary: hexToRgb('#ff3d8b'),
    secondary: hexToRgb('#ffc2dc'),
    accent: hexToRgb('#3c182a'),
    glow: hexToRgb('#ff78b0'),
  },
];

export type ColorblindMode = 'normal' | 'deuteranopia' | 'protanopia' | 'tritanopia' | 'high_contrast';

export const COLORBLIND_MODES: readonly ColorblindMode[] = Object.freeze([
  'normal',
  'deuteranopia',
  'protanopia',
  'tritanopia',
  'high_contrast',
] as const);

export interface SemanticPalette {
  friendlyHex: string;
  allyHex: string;
  enemyHex: string;
  neutralHex: string;
  hpHighHex: string;
  hpMidHex: string;
  hpLowHex: string;
  validHex: string;
  invalidHex: string;
  warningHex: string;
  friendlyRgb: RGB;
  allyRgb: RGB;
  enemyRgb: RGB;
  validRgb: RGB;
  invalidRgb: RGB;
}

function makeTeamColor(
  index: number,
  id: string,
  name: string,
  primaryHex: string,
  secondaryHex: string,
  accentHex: string,
  glowHex: string
): TeamColor {
  return {
    index,
    id,
    name,
    hex: primaryHex,
    primaryHex,
    secondaryHex,
    accentHex,
    glowHex,
    rgb: hexToRgb(primaryHex),
    primary: hexToRgb(primaryHex),
    secondary: hexToRgb(secondaryHex),
    accent: hexToRgb(accentHex),
    glow: hexToRgb(glowHex),
  };
}

/*
 * Team presets for the colour-vision modes. Every primary stays clear of the mode's own-side, ally,
 * neutral, HP-high/mid and valid colours (SEMANTIC_PALETTES below), as seen with that colour-vision
 * deficiency, so an enemy team never reads as friendly, unowned or healthy. A team may share the red
 * family of the semantic enemy colour: that is the colour an enemy is meant to have.
 */
const DEUTER_PROTAN_TEAMS: readonly TeamColor[] = [
  makeTeamColor(0, 'okabe-blue', 'Cobalt Signal', '#0072b2', '#56b4e9', '#e4eff8', '#4db8ff'),
  makeTeamColor(1, 'okabe-vermilion', 'Burnt Vermilion', '#d55e00', '#f0e442', '#3a1a08', '#ff8533'),
  makeTeamColor(2, 'okabe-chalk', 'Chalk White', '#f2f2f2', '#0072b2', '#1c2026', '#ffffff'),
  makeTeamColor(3, 'okabe-violet', 'Violet Pulse', '#6f6cff', '#d6d5ff', '#1a1940', '#9c9aff'),
  makeTeamColor(4, 'okabe-umber', 'Burnt Umber', '#a8693f', '#f0d2b8', '#2b1a0f', '#d08a5a'),
  makeTeamColor(5, 'okabe-mint', 'Pale Mint', '#b3ffb3', '#ffffff', '#16301a', '#d6ffd6'),
];

const TRITAN_TEAMS: readonly TeamColor[] = [
  makeTeamColor(0, 'tritan-crimson', 'Signal Crimson', '#d55e00', '#ffd670', '#3a170a', '#ff8847'),
  makeTeamColor(1, 'tritan-violet', 'Deep Violet', '#9a5cff', '#e2d4ff', '#1f1238', '#b98cff'),
  makeTeamColor(2, 'tritan-magenta', 'Neon Rose', '#ff5fe0', '#ffe0f7', '#38122f', '#ff94ec'),
  makeTeamColor(3, 'tritan-chalk', 'Chalk White', '#f2f2f2', '#d55e00', '#1c2026', '#ffffff'),
  makeTeamColor(4, 'tritan-lime', 'Pale Lime', '#b8ff70', '#ffffff', '#1d300c', '#d4ffa6'),
  makeTeamColor(5, 'tritan-cobalt', 'Deep Cobalt', '#1f7fd6', '#9ed9ff', '#0c2233', '#42b3ff'),
];

const HIGH_CONTRAST_TEAMS: readonly TeamColor[] = [
  makeTeamColor(0, 'hc-blue', 'Hyper Blue', '#3d9bff', '#ffffff', '#06162b', '#7dbdff'),
  makeTeamColor(1, 'hc-orange', 'Hyper Orange', '#ff7b00', '#ffffff', '#2b1300', '#ffa64d'),
  makeTeamColor(2, 'hc-rose', 'Hyper Rose', '#ff1f6a', '#ffffff', '#2b0614', '#ff6b9c'),
  makeTeamColor(3, 'hc-white', 'Pure Chalk', '#ffffff', '#3d9bff', '#161c24', '#ffffff'),
  makeTeamColor(4, 'hc-violet', 'Hyper Violet', '#b36bff', '#ffffff', '#1e0b33', '#cf9cff'),
  makeTeamColor(5, 'hc-olive', 'Hyper Olive', '#7a9900', '#ffffff', '#1a2100', '#a6cc1a'),
];

export const COLORBLIND_TEAM_PRESETS: Readonly<Record<ColorblindMode, readonly TeamColor[]>> = Object.freeze({
  normal: TEAM_COLORS,
  deuteranopia: DEUTER_PROTAN_TEAMS,
  protanopia: DEUTER_PROTAN_TEAMS,
  tritanopia: TRITAN_TEAMS,
  high_contrast: HIGH_CONTRAST_TEAMS,
});

function makeSemantic(
  friendlyHex: string,
  allyHex: string,
  enemyHex: string,
  neutralHex: string,
  hpHighHex: string,
  hpMidHex: string,
  hpLowHex: string,
  validHex: string,
  invalidHex: string,
  warningHex: string
): SemanticPalette {
  return {
    friendlyHex,
    allyHex,
    enemyHex,
    neutralHex,
    hpHighHex,
    hpMidHex,
    hpLowHex,
    validHex,
    invalidHex,
    warningHex,
    friendlyRgb: hexToRgb(friendlyHex),
    allyRgb: hexToRgb(allyHex),
    enemyRgb: hexToRgb(enemyHex),
    validRgb: hexToRgb(validHex),
    invalidRgb: hexToRgb(invalidHex),
  };
}

export const SEMANTIC_PALETTES: Readonly<Record<ColorblindMode, SemanticPalette>> = Object.freeze({
  // Standard mode keeps the HUD colours from before the colour-vision modes: the HP ramp, order
  // markers and wall-line outline.
  normal: makeSemantic(
    '#8bff54',
    '#3ef7ff',
    '#ff463d',
    '#f5c438',
    '#8bff54',
    '#f5c438',
    '#ff463d',
    '#3df2b8',
    '#ff5a52',
    '#f5c438'
  ),
  deuteranopia: makeSemantic(
    '#56b4e9',
    '#cc79a7',
    '#d55e00',
    '#f0e442',
    '#56b4e9',
    '#f0e442',
    '#d55e00',
    '#56b4e9',
    '#d55e00',
    '#f0e442'
  ),
  protanopia: makeSemantic(
    '#56b4e9',
    '#cc79a7',
    '#e69f00',
    '#f0e442',
    '#56b4e9',
    '#f0e442',
    '#d55e00',
    '#56b4e9',
    '#e69f00',
    '#f0e442'
  ),
  tritanopia: makeSemantic(
    '#00d4a6',
    '#cc79a7',
    '#ff4655',
    '#ffd645',
    '#00d4a6',
    '#ffd645',
    '#ff4655',
    '#00d4a6',
    '#ff4655',
    '#ffd645'
  ),
  high_contrast: makeSemantic(
    '#00f6ff',
    '#ff4df0',
    '#ff5252',
    '#ffe600',
    '#a8ff4a',
    '#ffe600',
    '#ff5252',
    '#a8ff4a',
    '#ff5252',
    '#ffe600'
  ),
});

let _activeColorblindMode: ColorblindMode = 'normal';

export function normalizeColorblindMode(raw: unknown): ColorblindMode {
  if (
    raw === 'normal' ||
    raw === 'deuteranopia' ||
    raw === 'protanopia' ||
    raw === 'tritanopia' ||
    raw === 'high_contrast'
  ) {
    return raw;
  }
  return 'normal';
}

export function getActiveColorblindMode(): ColorblindMode {
  return _activeColorblindMode;
}

export function setActiveColorblindMode(mode: unknown): ColorblindMode {
  _activeColorblindMode = normalizeColorblindMode(mode);
  return _activeColorblindMode;
}

export function getTeamColor(index = 0, mode?: ColorblindMode): TeamColor {
  const preset = COLORBLIND_TEAM_PRESETS[mode ? normalizeColorblindMode(mode) : _activeColorblindMode] || TEAM_COLORS;
  const n = preset.length;
  const idx = (((index | 0) % n) + n) % n;
  return preset[idx];
}

export function getSemanticPalette(mode?: ColorblindMode): SemanticPalette {
  const resolved = mode ? normalizeColorblindMode(mode) : _activeColorblindMode;
  return SEMANTIC_PALETTES[resolved] || SEMANTIC_PALETTES.normal;
}

const _paletteByMode = new Map<ColorblindMode, PaletteConfig>();

/** PALETTE with the friend/foe FX colours of a colour-vision mode. Built once per mode, so render passes can call it per frame. */
export function getPalette(mode?: ColorblindMode): PaletteConfig {
  const resolved = mode ? normalizeColorblindMode(mode) : _activeColorblindMode;
  if (resolved === 'normal') return PALETTE;
  const cached = _paletteByMode.get(resolved);
  if (cached) return cached;
  const sem = SEMANTIC_PALETTES[resolved];
  const built: PaletteConfig = {
    ...PALETTE,
    fx: {
      ...PALETTE.fx,
      selectGreen: sem.friendlyRgb,
      attackRed: sem.enemyRgb,
      harvestCyan: sem.allyRgb,
      gold: hexToRgb(sem.neutralHex),
    },
  };
  _paletteByMode.set(resolved, built);
  return built;
}
