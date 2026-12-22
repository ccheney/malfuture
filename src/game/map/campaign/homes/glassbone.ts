import type { HomePlan } from './types.js';

const office = -Math.PI / 4;

export const glassbonePlan: HomePlan = {
  sizes: {
    exchange: 'monument',
    piano: 'monument',
    landing: 'hall',
    terraces: 'monument',
    mast: 'monument',
    terminus: 'monument',
    post: 'hall',
    press: 'hall',
    loom: 'hall',
    projector: 'hall',
    westSteps: 'hall',
    recordSteps: 'hall',
    eastSteps: 'hall',
    canalSteps: 'hall',
    earpiece: 'shop',
    cleaner: 'shop',
    records: 'shop',
    fish: 'shop',
    fitting: 'shop',
    firstMail: 'detail',
    fourthMail: 'detail',
    seventhMail: 'detail',
    chair: 'detail',
    pickup: 'detail',
    courier: 'detail',
    bearer: 'detail',
    dog: 'detail',
    postbox: 'detail',
    dryingMat: 'ground',
    chalk: 'ground',
  },
  // The exchange looks down over the mail bridge. Hold the diagonal
  // between the shop windows open all the way out to the tram lane.
  arrival: [
    ['exchange', 12, -12, office, 1.09],
    ['terraces', -2, -15, -0.24],
    ['post', 15, 1, -1.26],
    ['cleaner', -10, -6, 0.31],
    ['fitting', 8, 10, -1.68],
    ['postbox', -5, -2, 0.1, 1.08],
    ['courier', -3, -3, 0.59, 1.13],
    ['bearer', -6, 2, 0.91, 1.21],
    ['dryingMat', 2, 7, office],
    ['courier', 4, 5, -1.23, 1.17],
    ['pickup', 1, 4, office],
  ],
  cells: {
    // Piano lessons above the public stair. The garment mills and the
    // drying lines continue east to the upper roof beside the fallen mast.
    A1: ['terminus', 'terraces', 'courier', 'postbox'],
    B1: ['terraces', 'cleaner', 'dryingMat', 'courier'],
    C1: ['piano', 'terraces', 'postbox', 'bearer'],
    D1: ['loom', 'fitting', 'cleaner', 'dryingMat'],
    E1: ['earpiece', 'exchange', 'postbox', 'courier'],
    A2: ['terminus', 'records', 'bearer', 'courier'],
    B2: ['post', 'terraces', 'postbox', 'pickup'],
    C2: ['post', 'cleaner', 'bearer', 'postbox'],
    D2: ['fitting', 'loom', 'dryingMat', 'courier'],
    E2: ['terraces', 'post', 'dryingMat', 'bearer'],

    // Westbound tram, office and boardinghouse passage. The drain marks
    // the turn toward the three swaying aerials at the lookout.
    A3: ['terminus', 'cleaner', 'postbox', 'courier'],
    B3: ['cleaner', 'postbox', 'dryingMat', 'pickup'],
    C3: ['terraces', 'fitting', 'cleaner', 'courier'],
    D3: ['press', 'loom', 'dryingMat', 'bearer'],
    E3: ['mast', 'fitting', 'courier', 'postbox'],

    // The four rival canal households come forward on the second visit.
    A4: ['terraces', 'fish', 'bearer', 'postbox'],
    B4: ['records', 'terraces', 'courier', 'postbox'],
    C4: ['landing', 'exchange', 'bearer', 'postbox'],
    D4: ['fitting', 'cleaner', 'dryingMat', 'courier'],
    E4: ['terraces', 'landing', 'dryingMat', 'postbox'],

    // South shopfronts. The third outing adds a chalk rectangle at
    // each address and a projector beside the middle bay.
    A5: ['fish', 'courier', 'postbox'],
    B5: ['dog', 'records', 'postbox', 'bearer'],
    C5: ['fitting', 'fish', 'courier', 'postbox'],
    D5: ['cleaner', 'fitting', 'bearer', 'postbox'],
    E5: ['earpiece', 'courier', 'postbox'],
  },
  visits: {
    1: {
      A3: ['chair'],
      B3: ['firstMail'],
      C2: ['pickup'],
      D2: ['bearer'],
      E2: ['courier'],
      E3: ['bearer'],
      E4: ['courier'],
      E5: ['bearer'],
    },
    2: {
      A3: ['chair'],
      B3: ['fourthMail'],
      D3: ['courier'],
      A4: ['westSteps'],
      B4: ['recordSteps'],
      D4: ['eastSteps'],
      E4: ['canalSteps'],
    },
    3: {
      A1: ['chair'],
      B3: ['seventhMail'],
      A5: ['chalk'],
      B5: ['chalk'],
      C5: ['projector', 'chalk'],
      D5: ['chalk'],
      E5: ['chalk'],
    },
  },
  street: ['courier', 'pickup', 'postbox', 'bearer', 'pickup'],
  skyline: ['terraces', 'loom', 'exchange', 'terraces', 'post', 'loom'],
};
