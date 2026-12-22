import type { HomePlan } from './types.js';

const garage = -Math.PI / 4;

export const rustbornPlan: HomePlan = {
  sizes: {
    sunday: 'monument',
    school: 'monument',
    magnet: 'monument',
    menagerie: 'monument',
    toll: 'monument',
    office: 'monument',
    dynamo: 'hall',
    house: 'hall',
    belt: 'hall',
    lift: 'hall',
    emptyLift: 'hall',
    horizon: 'hall',
    doors: 'hall',
    cab: 'shop',
    tickets: 'shop',
    camera: 'shop',
    windpump: 'shop',
    canteen: 'shop',
    pump: 'detail',
    spares: 'detail',
    fitter: 'detail',
    post: 'detail',
    ramp: 'ground',
  },
  // The road runs diagonally between the two garage beds. The crane slews
  // over the rear apron. A driver leaving the counter can see right down
  // the ramps, past the open service bays and out onto the salt highway.
  arrival: [
    ['magnet', 12, -12, garage, 1.11],
    ['dynamo', 1, -15, -0.34],
    ['house', 15, -1, -1.15],
    ['belt', -11, -8, 0.16, 0.96],
    ['cab', 8, 10, -1.87, 0.97],
    ['canteen', -8, -1, 0.32, 0.88],
    ['pump', -4, -2, 0.16],
    ['spares', 4, 4, garage],
    ['fitter', 2, 6, -1.31],
    ['ramp', -6, 6, garage],
    ['spares', -8, 3, garage],
    ['pump', -2, 9, garage],
  ],
  cells: {
    // Engines on the shoulders. The frontage loop takes over the northern
    // approach, then the deed office straddles three stretches of highway.
    A1: ['windpump', 'magnet', 'spares', 'pump'],
    B1: ['canteen', 'cab', 'pump', 'spares'],
    C1: ['dynamo', 'cab', 'ramp', 'fitter'],
    D1: ['windpump', 'house', 'pump', 'spares'],
    E1: ['cab', 'canteen', 'pump', 'ramp'],

    A2: ['belt', 'canteen', 'spares', 'fitter'],
    B2: ['cab', 'house', 'fitter', 'ramp'],
    C2: ['cab', 'dynamo', 'pump', 'spares'],
    D2: ['house', 'windpump', 'pump', 'ramp'],
    E2: ['school', 'magnet', 'spares', 'fitter'],

    // The axle changes state at B3. Keep both versions out of generic
    // infill, even when the player returns to an earlier stop in the archive.
    A3: ['windpump', 'canteen', 'pump', 'spares'],
    B3: ['magnet', 'spares', 'fitter', 'ramp'],
    C3: ['dynamo', 'canteen', 'pump', 'fitter'],
    D3: ['cab', 'belt', 'spares', 'ramp'],
    E3: ['magnet', 'dynamo', 'spares', 'fitter'],

    A4: ['magnet', 'house', 'pump', 'fitter'],
    B4: ['cab', 'windpump', 'ramp', 'spares'],
    C4: ['sunday', 'canteen', 'pump', 'ramp'],
    D4: ['house', 'canteen', 'fitter', 'spares'],
    E4: ['house', 'cab', 'ramp', 'spares'],

    A5: ['canteen', 'windpump', 'pump', 'fitter'],
    B5: ['house', 'canteen', 'spares', 'pump'],
    C5: ['cab', 'ramp', 'fitter', 'pump'],
    D5: ['house', 'canteen', 'spares', 'ramp'],
    E5: ['windpump', 'magnet', 'fitter', 'pump'],
  },
  visits: {
    // The original two-headed giraffe and alligator stand at B5 and E5.
    1: {
      B3: ['lift'],
      A5: ['tickets'],
      B5: ['tickets'],
      D5: ['menagerie'],
      E5: ['tickets'],
    },
    2: {
      B3: ['lift'],
      B1: ['toll'],
      D1: ['toll'],
      E1: ['toll'],
      B2: ['horizon'],
      A3: ['camera'],
      B4: ['camera'],
      D4: ['horizon'],
      B5: ['toll'],
      E5: ['toll'],
    },
    3: {
      B1: ['office'],
      C1: ['office'],
      D1: ['office'],
      E1: ['doors', 'post'],
      D2: ['doors', 'post'],
      B3: ['emptyLift'],
      D3: ['house', 'post'],
      E4: ['doors', 'post'],
      B5: ['doors', 'post'],
      D5: ['doors', 'post'],
      E5: ['school', 'post'],
    },
  },
  street: ['spares', 'pump', 'fitter', 'spares'],
  skyline: ['dynamo', 'house', 'magnet', 'windpump', 'school', 'dynamo', 'magnet'],
};
