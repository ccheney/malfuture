/**
 * Locked Moebius / Ligne-Claire / Borderlands Cyberpunk Palette.
 * Tuned directly against the user's valley & overgrown megacity references.
 */

export function hexToRgb(hex) {
  const clean = hex.replace('#', '');
  const n = parseInt(clean, 16);
  return [
    ((n >> 16) & 255) / 255,
    ((n >> 8) & 255) / 255,
    (n & 255) / 255,
  ];
}

export const PALETTE = {
  inkHex: '#111318',
  ink: hexToRgb('#111318'),
  shadowTint: hexToRgb('#1c2436'),
  fogExploredTint: hexToRgb('#1c2a34'),
  haze: hexToRgb('#9cc6b4'), // Pale sunlit-mint horizon mist
  sunLight: [1.0, 0.94, 0.84],
  skyAmbient: [0.38, 0.45, 0.54],

  terrain: {
    dirt: hexToRgb('#9d6146'),       // Weathered ochre-sienna wasteland earth
    dirtDark: hexToRgb('#744533'),
    sandstone: hexToRgb('#c89368'),  // Ochre cliff ledges
    concrete: hexToRgb('#505964'),   // Dark cyberpunk ferro-slate industrial base
    concreteLight: hexToRgb('#616c78'),
    asphalt: hexToRgb('#343c47'),
    marsh: hexToRgb('#2d5444'),
    seep: hexToRgb('#86db63'),       // Luminous chartreuse river water
    seepMint: hexToRgb('#aef288'),   // Bright mint river highlight
    cliff: hexToRgb('#6e483a'),
    megacity: hexToRgb('#323f4f'),
  },

  metal: {
    gunmetal: hexToRgb('#465362'),
    deepSteel: hexToRgb('#2a333f'),
    chalk: hexToRgb('#e4dcc8'),      // Weathered chalk-white industrial rover/armor
    rust: hexToRgb('#b35238'),
  },

  factions: {
    ironbloom: {
      primaryHex: '#e25236',
      secondaryHex: '#e8b339',
      accentHex: '#e4dcc8',
      primary: hexToRgb('#e25236'),
      secondary: hexToRgb('#e8b339'),
      accent: hexToRgb('#e4dcc8'),
    },
    glassbone: {
      primaryHex: '#2b9bf0',
      secondaryHex: '#f5c438',
      accentHex: '#2b3646',
      primary: hexToRgb('#2b9bf0'),
      secondary: hexToRgb('#f5c438'),
      accent: hexToRgb('#2b3646'),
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
