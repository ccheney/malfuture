import { ink, iron, steel, paint, type Workshop } from '../environment/workshop.js';
import type { SignageMount } from '../../engine/render/signagePass.js';
import type { CampaignCommandId } from '../../game/campaign/types.js';

// One description serves both the physical casing and the live HTML atlas.
// A negative depth puts the display on the reverse side of a street corner.
function display(slotType: string, x: number, y: number, z: number, w: number, h: number): SignageMount {
  return { x, y, z, w, h, yaw: z < 0 ? Math.PI : 0, slotType, liveOnly: true };
}
const boards: Record<string, SignageMount[]> = {};
function screens(command: CampaignCommandId, hall: SignageMount, faces: Record<string, SignageMount>) {
  boards['campaign_home_' + command] = [hall];
  for (const [building, face] of Object.entries(faces)) boards['campaign_tower_' + command + '_' + building] = [face];
}
// The hall shows the faction poster. Use the civic atlas, never a player's
// yard health or a random advertisement in the command's central position.
screens('ironbloom', display('roster', 0, 13.06, 1.38, 6.14, 2.79), {
  crown: display('power', 0, 5.4, 5.94, 9.1, 2.05),
  crown2: display('wide', 0, 13.9, -4.72, 6.54, 2.96),
  tower: display('tall', -1.69, 10.65, 3.95, 2.94, 6.37),
  tower2: display('market', 0, 7.92, -3.82, 5.9, 2.65),
  tower4: display('maglev', 0, 5.87, 4.08, 6.41, 1.5),
  block: display('news', 0, 7.13, 3.75, 6.54, 1.47),
  gallery: display('maglev', 0, 7.72, 1.29, 4.23, 1.02),
  market: display('marquee', 0, 3.2, 1.27, 4.35, 1.02),
});
screens('glassbone', display('roster', 0, 11.52, 2.45, 5.47, 2.55), {
  crown: display('tall', -3.4, 13.56, 6.08, 3.98, 9.37),
  crown2: display('wide', 0, 10.35, -4.97, 7.8, 3.38),
  tower: display('hotel', 1.44, 12.13, -4.04, 3.17, 7.38),
  tower2: display('news', 0, 5.92, 4.16, 6.4, 1.48),
  tower4: display('market', 0, 9.83, -4.13, 5.92, 2.72),
  block2: display('marquee', 0, 7.76, 2.85, 5.78, 1.39),
  gallery: display('news', 0, 7.72, 1.29, 4.23, 1.02),
  market: display('market', 0, 3.65, 1.27, 4.08, 1.75),
});
screens('chitin', display('roster', 0, 10.41, 3.57, 4.77, 2.09), {
  crown: display('monument', 0, 7.78, 5.76, 5.05, 4.38),
  crown2: display('wide', 0, 5.85, -5.32, 7.1, 3.28),
  tower: display('harbor', 0, 6.14, -3.91, 5.62, 2.52),
  tower2: display('market', 0, 6.22, 4.11, 5.41, 2.59),
  tower4: display('tall', 1.11, 9.58, -3.68, 2.58, 5.7),
  block: display('news', 0, 4.72, 3.66, 5.62, 1.29),
  gallery: display('marquee', 0, 7.72, 1.29, 4.23, 1.02),
  market: display('monument', 0, 3.65, 1.27, 2.15, 1.82),
});
screens('aurelia', display('roster', 0, 12.84, 1.04, 5.12, 2.36), {
  crown: display('harbor', 0, 6.37, 6.17, 9.4, 4.15),
  crown2: display('hotel', -2.49, 10.82, -4.84, 3.48, 8.28),
  tower: display('news', 0, 6.65, -3.83, 7.46, 1.62),
  tower2: display('tall', 1.25, 10.65, 4.05, 2.78, 6.01),
  tower4: display('wide', 0, 9.6, -3.98, 6.26, 2.98),
  block: display('maglev', 0, 6.11, 3.66, 5.83, 1.31),
  gallery: display('harbor', 0, 7.72, 1.29, 4.15, 1.88),
  market: display('marquee', 0, 3.2, 1.27, 4.35, 1.02),
});
screens('rustborn', display('roster', 0, 9.71, 2.48, 5.79, 2.37), {
  crown: display('fuel', 0, 6.21, 6.21, 9.57, 2.17),
  crown2: display('highway', 0, 11.63, -4.27, 7.1, 3.1),
  tower: display('toll', 0, 5.81, -4.18, 6.66, 1.51),
  tower2: display('market', 0, 8.85, -4.32, 6.26, 2.86),
  tower4: display('news', 0, 10.6, 4.22, 6.78, 1.42),
  block2: display('tall', -1.52, 6.82, -3.81, 2.27, 4.88),
  gallery: display('fuel', 0, 7.72, 1.29, 4.23, 1.02),
  market: display('marquee', 0, 3.2, 1.27, 4.35, 1.02),
});
export const campaignScreens = boards;

const standby = paint([0.19, 0.33, 0.35], 0.16);
export function fitCampaignScreen(w: Workshop, id: string) {
  for (const { x, y, z, w: width, h } of boards[id] ?? []) {
    const side = Math.sign(z),
      thickness = Math.min(0.19, h * 0.079);
    const back = z - side * 0.24;
    w.box(x, y, back, width + 2 * thickness, h + 2 * thickness, 0.23, ink);
    // The inset slats remain visible when live signage is off.
    for (let i = -1; i <= 1; i++) w.box(x, y + i * h * 0.26, z - side * 0.097, width * 0.89, h * 0.095, 0.035, standby);
    for (const sign of [-1, 1]) {
      w.box(x, y + sign * (h + thickness) * 0.5, z - side * 0.135, width + 0.24, thickness, 0.17, iron);
      const anchor = x + width * 0.36 * sign;
      const reach = Math.min(2.24, Math.abs(back) - 0.16);
      w.box(anchor, y, back - side * reach * 0.5, 0.19, h * 0.48, reach, iron);
      w.box(x + sign * (width + thickness) * 0.5, y, z - side * 0.12, thickness, h * 0.76, 0.18, steel);
    }
  }
}
