// Run with bun tools/bench/weapon-ranges.mjs. No terrain or GPU work is timed here.
import { drawWeaponRanges } from '../../src/engine/render/weaponRange.ts';
import { UNITS } from '../../src/game/config.ts';

for (const step of [2, 24]) {
  for (const n of [1, 8, 50, 100, 200]) {
    const selection = Array.from({ length: n }, (_, i) => ({
      entity: { weapon: UNITS.droid.weapon, team: 0, type: 'droid' },
      x: 100 + (i % 15) * step,
      z: 100 + Math.floor(i / 15) * step,
    }));
    let lines = 0;
    const ctx = {
      ignoreFog: true,
      _pushGroundLine() {
        lines++;
      },
      sampleTerrainHeight() {
        return 0;
      },
    };
    const times = [];
    for (let i = 0; i < 70; i++) {
      lines = 0;
      const t = performance.now();
      drawWeaponRanges(ctx, { localTeam: 0 }, selection);
      if (i >= 20) times.push(performance.now() - t);
    }
    times.sort((a, b) => a - b);
    console.log({ step, n, lines, medianMs: +times[25].toFixed(4), p95Ms: +times[47].toFixed(4) });
  }
}
