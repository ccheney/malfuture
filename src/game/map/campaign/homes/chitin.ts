import type { HomePlan } from './types.js';

const front = -Math.PI / 4;

export const chitinPlan: HomePlan = {
  sizes: {
    vault: 'monument',
    pump: 'monument',
    library: 'monument',
    berths: 'hall',
    hole: 'hall',
    laundry: 'hall',
    expedition: 'hall',
    canopy: 'shop',
    cradle: 'shop',
    hearth: 'shop',
    chair: 'shop',
    post: 'shop',
    spoons: 'shop',
    egg: 'detail',
    cup: 'detail',
    mite: 'detail',
    lamp: 'detail',
    bloom: 'detail',
    moths: 'detail',
    runnel: 'ground',
    web: 'ground',
  },
  // The open centre of a second rib frames the high end of the hall.
  // Small parties come down the steps on opposite sides of the lane.
  arrival: [
    ['vault', 12, -12, front, 1.16],
    ['berths', -2, -15, -0.35, 1.12],
    ['berths', 15, 2, -1.16, 0.87],
    ['canopy', -10, -6, 0.42],
    ['cradle', 8, 10, -1.68],
    ['bloom', -6, -2, front],
    ['mite', -5, 1, 1.56],
    ['mite', -6, 2, 1.08, 0.71],
    ['lamp', 3, 6, front],
    ['moths', 5, 5, front],
    ['web', -5, 5, front],
    ['runnel', -9, 9, front],
    ['lamp', -10, 6, 0.37],
    ['bloom', -6, 10, -1.24],
  ],
  // Follow the ribs on the west and the five peepholes on the east.
  // The pump, memory harp and drain mark the fall of the floor down C.
  cells: {
    A1: ['vault', 'canopy', 'bloom', 'moths'],
    B1: ['cradle', 'berths', 'web', 'mite'],
    C1: ['pump', 'runnel', 'lamp', 'moths'],
    D1: ['berths', 'vault', 'cradle', 'bloom'],
    E1: ['hole', 'cradle', 'web', 'moths'],

    A2: ['canopy', 'vault', 'moths', 'bloom'],
    B2: ['vault', 'berths', 'canopy', 'lamp'],
    C2: ['library', 'berths', 'runnel', 'mite'],
    D2: ['canopy', 'berths', 'runnel', 'mite'],
    E2: ['hole', 'canopy', 'bloom', 'web'],

    A3: ['chair', 'berths', 'web', 'moths'],
    B3: ['canopy', 'cradle', 'mite', 'bloom'],
    C3: ['runnel', 'bloom', 'mite', 'web'],
    D3: ['cradle', 'canopy', 'lamp', 'mite'],
    E3: ['hole', 'cup', 'cradle', 'mite'],

    A4: ['expedition', 'canopy', 'web', 'mite'],
    B4: ['runnel', 'canopy', 'berths', 'mite'],
    C4: ['canopy', 'runnel', 'mite', 'bloom'],
    D4: ['berths', 'runnel', 'bloom', 'mite'],
    E4: ['hole', 'berths', 'runnel', 'moths'],

    A5: ['expedition', 'vault', 'mite', 'web'],
    B5: ['vault', 'canopy', 'lamp', 'mite'],
    C5: ['spoons', 'runnel', 'mite', 'bloom'],
    D5: ['canopy', 'web', 'bloom', 'moths'],
    E5: ['hole', 'vault', 'web', 'lamp'],
  },
  visits: {
    1: {
      B1: ['moths', 'canopy'],
      C1: ['web'],
      D3: ['web'],
      D4: ['lamp'],
      C5: ['egg'],
    },
    2: {
      A2: ['lamp'],
      D2: ['lamp'],
      B4: ['web'],
      C4: ['laundry'],
      A5: ['lamp'],
      B5: ['moths'],
      C5: ['post'],
    },
    3: {
      A3: ['mite'],
      B3: ['moths'],
      C3: ['hearth'],
      D3: ['moths'],
      E3: ['web'],
      E5: ['mite', 'cradle'],
    },
  },
  street: ['lamp', 'mite', 'bloom', 'mite', 'moths'],
  skyline: ['vault', 'berths', 'vault', 'expedition', 'berths', 'vault'],
};
