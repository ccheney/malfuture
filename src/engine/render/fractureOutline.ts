// Each edge runs clockwise, starting at the north-west corner. These are
// offsets in world units at the standard 384-unit width, sampled every six
// tiles. Use this contour to position the drifting fragments beyond the rim.
export const plateEdges = [
  [0, 3, 6, 4, 16, 17, 4, 2, 8, 5, 12, 26, 20, 8, 10, 3, 4, 13, 11, 6, 3, 4, 18, 16, 21, 6, 4, 7, 2, 14, 9, 4, 0],
  [0, 4, 3, 4, 14, 7, 9, 5, 15, 12, 25, 23, 9, 11, 3, 2, 12, 6, 4, 8, 7, 18, 21, 16, 24, 12, 5, 7, 3, 2, 6, 4, 0],
  [0, 5, 13, 7, 2, 5, 9, 8, 19, 27, 19, 5, 8, 1, 4, 12, 7, 16, 11, 3, 7, 5, 8, 18, 23, 19, 6, 3, 6, 4, 7, 3, 0],
  [0, 4, 5, 3, 3, 8, 10, 6, 15, 25, 19, 13, 8, 4, 8, 5, 12, 3, 1, 18, 20, 27, 25, 7, 10, 5, 8, 16, 8, 6, 10, 3, 0],
] as const;

export function plateReach(side: number, progress: number, width: number) {
  const levels = plateEdges[side];
  const at = Math.min(1, Math.max(0, progress)) * (levels.length - 1);
  const i = Math.min(levels.length - 2, Math.floor(at));
  return (levels[i] + (at - i) * (levels[i + 1] - levels[i])) * (width / 384);
}
