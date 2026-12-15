import type { SurveyGridCoord } from '../../../campaign/types.js';

// Assets use +Z as front. Approximate widths in world units at scale 1.
// Monument <= 17 wide, hall <= 12, shop <= 7, detail <= 3.5, ground <= 9.
// Keep detail walk-through friendly and ground flat. Offsets are map tiles (2 units).
export type HomeSize = 'monument' | 'hall' | 'shop' | 'detail' | 'ground';
export type HomePlacement = readonly [key: string, dx: number, dz: number, yawRadians?: number, scale?: number];
export interface HomePlan {
  readonly sizes: Readonly<Record<string, HomeSize>>;
  // One or more local asset keys per cell, in priority order. First is featured.
  readonly cells: Readonly<Record<SurveyGridCoord, readonly string[]>>;
  // Offsets from player spawn, not from the clock / hall / arch. Negative Z is north.
  readonly arrival: readonly HomePlacement[];
  // Prepend featured assets to cells in the specified visit.
  readonly visits: Readonly<Record<1 | 2 | 3, Partial<Record<SurveyGridCoord, readonly string[]>>>>;
  // Decorative low props to group beside the roads and larger works.
  readonly street: readonly string[];
  // Large silhouettes along the back and side horizons.
  readonly skyline: readonly string[];
}
