import { Sculpt, paint } from '../../../assets/characters/sculpt.js';

// An empty loading berth. Painted lane ends and the overhead shutter remain
// in the same world space across the wide and both reverse angles.
export function depot() {
  const m = new Sculpt();
  const steel = paint('394151'),
    shade = paint('182336'),
    rail = paint('596176'),
    stripe = paint('dc8f43'),
    cyan = paint('74e8eb', 0.8),
    amber = paint('ff762d', 0.8);
  m.addBox(0, -4.21, 0, 80, 0.4, 50, steel);
  for (let i = -7; i <= 7; i++) {
    m.addBox(i * 3, -4.006, 0, 0.035, 0.018, 44, shade);
    m.addBox(0, -4.006, i * 3, 56, 0.018, 0.035, shade);
  }
  for (const sign of [-1, 1]) {
    m.addBox(0, -3.994, sign * 2, 41, 0.012, 0.11, stripe);
    for (let i = -8; i <= 8; i++)
      m.addBox(i * 1.5, -3.994, sign * 2.48, 0.48, 0.012, 0.61, { ...stripe, rot: [0, 0.5, 0] });
  }
  m.addBox(0, 3, -8, 70, 20, 1, shade);
  for (let i = -5; i <= 5; i++) {
    const x = i * 6;
    m.panel(steel, [x, 2, -7.52], [5.91, 13, 0.58]);
    for (let y = -3.6; y < 6; y += 0.66) m.addBox(x, y, -7.21, 5.45, 0.05, 0.14, shade);
    for (const offset of [-2.7, 2.7]) {
      m.panel(shade, [x + offset, 2, -7.04], [0.48, 14, 0.71]);
      m.panel(rail, [x + offset, 2, -6.68], [0.13, 14, 0.19]);
      m.addBox(x + offset, 2.8, -6.53, 0.11, 3, 0.1, i % 2 ? amber : cyan);
    }
    m.panel(shade, [x, 6.28, -6.92], [4.8, 0.96, 0.6]);
    for (let j = -1; j <= 1; j++) m.addBox(x + j * 1.34, 6.28, -6.55, 1.1, 0.24, 0.15, cyan);
    m.addBox(x, -2.08, -7.11, 5.32, 0.13, 0.12, stripe);
  }
  for (const s of [-1, 1]) {
    for (const [x, y, z] of [
      [6.9, -2.74, -3.36],
      [9.74, -2.74, -3.36],
      [8.25, -0.24, -3.8],
      [13, -2.74, -1.5],
    ]) {
      m.panel(shade, [s * x, y, z], [2.78, 2.52, 2.5]);
      m.panel(steel, [s * x, y, z + 1.2], [2.54, 2.09, 0.32]);
      for (const d of [-0.86, 0.86]) m.addBox(s * x + d, y, z, 0.13, 2.55, 2.8, rail);
      m.panel(stripe, [s * x, y + 0.41, z + 1.41], [1.24, 0.5, 0.08]);
      m.addBox(s * x, y + 0.43, z + 1.5, 0.63, 0.11, 0.09, shade);
    }
  }
  return m.build();
}
