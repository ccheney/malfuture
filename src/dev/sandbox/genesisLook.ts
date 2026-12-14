import { Sculpt, paint, type Section } from '../../assets/characters/sculpt.js';

// Interpolate each cross-section along the lock so the highlights travel
// continuously from the crown to the tapered ends.
export function locks(m: Sculpt, tint: ReturnType<typeof paint>, keys: Section[], sides: number) {
  m.loft(tint, smoothSections(keys), sides);
}

export function smoothSections(keys: Section[]) {
  const rows: Section[] = [];
  for (let j = 0; j < keys.length - 1; j++) {
    const a = keys[Math.max(0, j - 1)],
      b = keys[j],
      c = keys[j + 1],
      d = keys[Math.min(keys.length - 1, j + 2)];
    for (const t of [0, 0.333, 0.667]) {
      const v = b.map((x, k) => {
        const before = a[k] ?? 0,
          after = c[k] ?? 0,
          last = d[k] ?? 0;
        return (
          (x ?? 0) * (1 - t) ** 2 * (1 + 2 * t) +
          after * t * t * (3 - 2 * t) +
          t * (1 - t) * ((after - before) * (1 - t) - (last - (x ?? 0)) * t) * 0.5
        );
      }) as Section;
      rows.push(v);
    }
  }
  rows.push(keys.at(-1)!);
  return rows;
}
