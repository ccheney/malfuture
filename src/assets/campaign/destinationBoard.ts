import { Workshop, amber, ink, iron, paint, type Paint } from '../environment/workshop.js';
import type { CpuMesh, ModelDef } from '../models.js';

const leds = { may: paint([1, 0.54, 0.055], 1.26), brother: paint([0.1, 1, 0.74], 1.12) };

// The route board belongs above the windshield. The repeater at the back
// keeps the acknowledgment legible from the chase camera.
export function fitRouteBoard(model: ModelDef<CpuMesh>, driver: 'may' | 'brother') {
  const lens = new Workshop();
  const frame = new Workshop();
  const housing = new Workshop();
  const tall = driver === 'may';
  for (const end of [-1, 1]) {
    housing.box(0, 2.285, end * 1.796, 1.69, 0.465, 0.436, iron);
    housing.box(0, 2.301, end * 2.022, 1.585, 0.391, 0.038, ink);
    housing.box(0, 2.503, end * 1.94, 1.74, 0.044, 0.34, iron);
    for (const s of [-1, 1]) {
      // Unlit matrix cells and two narrow, independently colored status lamps.
      for (let j = -1; j <= 1; j++)
        housing.box(s * 0.675, 2.3 + 0.088 * j, end * 2.046, 0.052, 0.046, 0.012, j === 0 ? leds[driver] : iron);
      for (let col = -1; col <= 1; col++)
        for (let row = -1; row <= 1; row++) {
          if (!tall && row === 1 && col === s) continue;
          lens.box(
            s * 0.276 + col * 0.073,
            (tall ? 0.079 : 0.067) * row,
            end * 2.059,
            0.061,
            tall ? 0.069 : 0.055,
            0.026,
            leds[driver]
          );
        }
      // Flat roof repeaters for the overhead tactical view.
      frame.box(s * 0.276, 0, end * 1.775, 0.243, 0.026, 0.21, leds[driver]);
    }
    housing.box(0, 2.524, end * 1.775, 1.38, 0.038, 0.35, ink);
  }
  model.parts.board = { mesh: housing.build(), pivot: [0, 0, 0], parent: null };
  const role = tall ? 'may' : 'brother';
  model.parts[role + 'Eyes'] = { mesh: lens.build(), pivot: [0, 2.302, 0], parent: null };
  model.parts[role + 'Roof'] = { mesh: frame.build(), pivot: [0, 2.56, 0], parent: null };
  return model;
}

// Sunday uses the same convention on her menu display, above the worktop.
export function kitchenDisplay(w: Workshop, x: number, y: number, z: number, scale: number, glow: Paint = amber) {
  w.box(x, y, z, 1.26 * scale, 0.415 * scale, 0.09 * scale, ink);
  for (const s of [-1, 1]) {
    for (let n = -1; n <= 1; n++)
      w.box(
        x + (s * 0.245 + n * 0.079) * scale,
        y,
        z + 0.063 * scale,
        0.064 * scale,
        (0.17 - Math.abs(n) * 0.035) * scale,
        0.04 * scale,
        glow
      );
  }
}
