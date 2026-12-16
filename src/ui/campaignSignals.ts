// A pair of LED clusters lives inside each physical destination board.
// Times are local to the spoken picture cut. Scrubbing and pausing never
// advance a second animation clock. Coordinates refer to the 2944×1648 art.
type Cluster = readonly [number, number, number, number, number, number];
interface Blink {
  at: number;
  lamps: readonly Cluster[];
}
const signals: Readonly<Record<string, readonly Blink[]>> = {
  'nine-may': [
    {
      at: 3050,
      lamps: [
        [750, 298, 489, 1187, 213, 403],
        [1426, 143, 350, 1930, 44, 252],
      ],
    },
    {
      at: 7950,
      lamps: [
        [750, 298, 489, 1187, 213, 403],
        [1426, 143, 350, 1930, 44, 252],
      ],
    },
  ],
  'shift-answer': [
    {
      at: 490,
      lamps: [
        [345, 263, 395, 638, 261, 394],
        [782, 259, 393, 1072, 257, 391],
      ],
    },
    {
      at: 4830,
      lamps: [
        [1794, 255, 396, 2123, 255, 396],
        [2264, 254, 396, 2588, 253, 397],
      ],
    },
  ],
};
export function boardBlink(art: string, elapsed: number) {
  const event = signals[art]?.find((b) => elapsed >= b.at && elapsed < b.at + 215);
  if (!event) return '';
  const polygon = event.lamps
    .map(([x, t, b, r, y, z]) =>
      [
        [x, t],
        [r, y],
        [r, z],
        [x, b],
        [x, t],
      ]
        .map((v) => v[0] / 29.44 + '% ' + v[1] / 16.48 + '%')
        .join(',')
    )
    .join(',');
  return 'polygon(' + polygon + ')';
}
