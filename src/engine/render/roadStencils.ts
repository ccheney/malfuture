// Road words and arrows retain RA. Use BG for six more two-ink stencils at the
// same resolution. Hue values 1..6 of the straight arrow select these tiles.
export function paintRoadStencils(atlas: Uint8Array, width: number, firstTile: number): void {
  const side = Math.floor(width / 4);
  for (let i = 0; i < 6; i++) {
    const tile = firstTile + i;
    const offset = ((tile >> 2) * width + (tile & 3)) * side;
    for (let v = 0; v < side; v++)
      for (let u = 0; u < side; u++) {
        const idx = (offset + v * width + u) * 4;
        const x = Math.abs((u + 0.5) / side - 0.5),
          y = (v + 0.5) / side - 0.5;
        const d = Math.abs(y);
        let chalk = false,
          ochre = false;
        switch (i) {
          case 0: {
            // Paired chevrons with reflective shoulder tabs
            const peak = y - 0.64 * x;
            chalk = x < 0.29 && (Math.abs(peak + 0.31) < 0.049 || Math.abs(peak + 0.07) < 0.049);
            ochre = x > 0.22 && x < 0.29 && y > 0.27 && y < 0.35;
            break;
          }
          case 1: {
            // Express lane lozenge
            const edge = x * 1.68 + d;
            chalk = edge > 0.29 && edge < 0.39;
            ochre = x < 0.032 && d < 0.15;
            break;
          }
          case 2: // Tapered rumble bars
            chalk = x < 0.32 && (Math.abs(y - 0.23) < 0.055 || Math.abs(y) < 0.037 || Math.abs(y + 0.19) < 0.026);
            ochre = x > 0.35 && x < 0.39 && d < 0.29;
            break;
          case 3: {
            // Divided lane, stencil breaks at the fork
            const prong = x + y * 0.58;
            chalk = (x < 0.038 && y > 0 && y < 0.36) || (y < -0.04 && y > -0.27 && Math.abs(prong) < 0.039);
            ochre = y > -0.35 && y < -0.16 && x < 0.27 && x > y + 0.36;
            break;
          }
          case 4: // Freight lane hash marks
            chalk = x > 0.3 && x < 0.34 && d < 0.32;
            ochre = x < 0.25 && d < 0.31 && (y + 0.61 * x + 0.48) % 0.17 < 0.082;
            break;
          case 5: {
            // Yield teeth
            const tooth = Math.abs(x - Math.round(x / 0.238) * 0.238);
            chalk = x < 0.34 && y > -0.18 && y < 0.19 && tooth < (0.19 - y) * 0.255;
            ochre = x < 0.355 && Math.abs(y + 0.29) < 0.03;
          }
        }
        atlas[idx + 2] = chalk ? 255 : 0;
        atlas[idx + 1] = ochre ? 255 : 0;
      }
  }
}
