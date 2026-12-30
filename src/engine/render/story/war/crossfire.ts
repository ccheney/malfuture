import { roadVehicle, workshop } from '../rustborn.js';
import { mantis, tik } from '../chitin.js';
import { launchPose } from '../launch.js';
import type { StoryStage } from '../stage.js';
import {
  breach,
  ease,
  fire,
  frost,
  green,
  harbor,
  iron,
  link,
  pack,
  railLine,
  round,
  sides,
  steel,
  wreck,
} from './staging.js';

// Opposing routes share landmarks, traffic direction and distances. The
// command on the other bank sees the reverse angle on the same weapon.
export function shear(s: StoryStage, close: boolean) {
  const rust = s.command === 'rustborn',
    u = s.u;
  const lift = close ? ease(u, 0.134, 0.742) : 0;
  s.water(0, 0.386, 0, 51, 38);
  for (let j = -2; j <= 2; j++) s.put('dwDeck', 8 * j, 1.44, 0);
  s.put('magnetCrane', 2, 1.44, -6.653, -22, 1.72);
  s.put('campaign_site_castingBed', 11.8, 1.44, -0.55, -90, 0.74);
  const mx = 2.616 - 1.48 * lift;
  link(s, [2.06, 10.24, -5.823], [mx, 9.422, 0.073], 0.591, steel);
  for (const d of sides) link(s, [mx + d * 0.319, 9.52, 0], [mx + d * 0.437, 3.128 + 3.16 * lift, 0], 0.103);
  s.put('dwMagnet', mx, 2.035 + 3.16 * lift, 0, 0, 1, 0, 5 * lift);
  s.put('unitWreck', mx, 1.493 + 3.16 * lift, 0, 76, 2.97, 7, -6 * lift);
  if (lift > 0) s.fx('sparks', mx, 1.79 + 3.16 * lift, 0.32, 1.19, 0.93 * (1 - lift));
  for (let i = 0; i < 3; i++) s.put('unit:ironbloom:tank', -6.971 - i * 4.161 + u * 3.143, 1.45, 0.12, 90, 1.651);
  roadVehicle(s, 'tow', 7.207 - 0.38 * u, 1.47, 0.13, 180, 0.58);
  round(s, [-1.546, 2.839, 0.192], [7.189, 2.81, 0.135], 0.64, 0.916);
  if (close) s.aim(mx, 2.947 + 2.63 * lift, 0, 11.17 - 2.57 * u, (rust ? -28 : 22) + 9 * u, 3 + 8 * lift);
  else s.aim(0.78 - 1.14 * u, 2.012, 0, 20.34 - 4.66 * u, (rust ? -41 : 49) + 8 * u, 17 + 4 * u, 42);
}

export function sag(s: StoryStage, close: boolean, hit = false) {
  const glass = s.command === 'glassbone',
    u = s.u;
  const x = hit ? 0.96 : -10.83 + 15.73 * u;
  railLine(s, x, 1, hit);
  for (const d of sides) s.put('unit:ironbloom:railgun', d * 9.073, 0.032, 4.776, -d * 121, 2.049);
  if (hit) wreck(s, -5.743, 0, 1.679, 0.659, 83);
  if (close) {
    // Rack along the lower edge. As the heavy car arrives, the sleepers
    // flex below the carriage while the second car clears them cleanly.
    for (let i = -9; i <= 9; i++) {
      const px = i * 0.832;
      const press = Math.exp(-Math.pow((px - x) / 2.031, 2));
      s.box(px, 0.377 - 0.246 * press, -0.177, 0.805, 0.139, 0.131, steel);
      s.box(px, 0.456 - 0.246 * press, -0.178, 0.805, 0.041, 0.131, frost, 0.67);
    }
    s.aim(x * 0.63, 0.736, -0.362, 5.668 - 1.56 * u, glass ? -37 : 29, 2.52, 37);
  } else {
    round(s, [glass ? 5.851 : -5.851, 1.876, 3.404], [-3.61, 0.31, 0.017], 0.489, 1.27);
    s.aim(x * 0.44, 1.635, -1.413, 16.392 - 3.733 * u, (glass ? 37 : -37) + 7 * u, 18 - 12 * u, 42);
  }
}

export function skimmers(s: StoryStage, lowered: boolean, close = false) {
  const u = s.u;
  const shift = ease(u, 0.175, 0.791);
  const pitch = 57 * (lowered ? 1 - shift : shift);
  harbor(s, 0.467);
  for (const d of sides) {
    s.put('dwDeck', d * 11.936, 3.36, 0);
    const a = (pitch * Math.PI) / 180;
    s.put('dwDeck', d * (7.96 - 3.977 * Math.cos(a)), 3.36 + 3.977 * Math.sin(a), 0, 0, 1, 0, -d * pitch);
    s.put('bridgeSuspensionPylon', d * 8.06, 0, -2.734, 0, 1.235);
    s.put('unit:ironbloom:tank', d * 10.741, 3.364, 0, -90 * d, 1.483);
    const z = -8.34 + u * 13.34 + d * 1.719;
    s.put('unit:aurelia:skimmer', d * 1.966, 0.636 + 0.041 * Math.sin(4 * s.t), z, -7 * d, 1.836);
    s.fx('spray', d * 1.966, 0.58, z - 1.27, 0.733, 0.92, 0, 0.31, -0.71);
  }
  if (close) s.aim(0.254, 1.357, 1.176, 11.277 - 2.08 * u, 23 + 11 * u, 6);
  else s.aim(-1.72 + 2.1 * u, 3.69, 0, 20.82 - 1.61 * u, 12 + 12 * u, 19.37, 41);
}

export function basin(s: StoryStage, burn = false) {
  const underground = s.command === 'chitin',
    u = s.u;
  s.night(burn ? 0.65 : 0.31);
  for (let i = -1; i <= 1; i++) {
    const x = 6.098 * i;
    s.put('campaign_site_heliostat', x, 0, -8, -32 * i, 0.739);
    s.put('storageTankCluster', x, 0, -4.92, 0, 1.68);
    s.box(x, 0.41, -2.37, 0.383, 0.433, 4.831, iron);
    s.box(x, 0.622, -2.37, 0.114, 0.06, 4.831, burn ? fire : green, 0.801);
    const phase = ease(u, 0.3 + 0.13 * i, 0.52 + 0.13 * i);
    if (burn) {
      round(s, [x + 0.573, 11.87, -3.176], [x, 0.68, -0.52], 0.26 + 0.14 * i, 1.43);
      s.fx('fire', x, 0.529, -0.514, 1.86, phase);
      s.fx('smoke', x, 1.246, -0.494, 1.961, phase * 0.76);
    }
  }
  s.put('unit:aurelia:harvester', 3.179 + 1.01 * u, 0.068, -0.657, 81, 1.472);
  for (let i = -4; i <= 4; i++)
    s.put('viridian', i * 1.436, 0, 2.447 + 1.822 * Math.sin(i * 2.43), i * 42, 0.849 + 0.39 * Math.cos(i));
  mantis(s, -1.051, -0.925 + 0.934 * ease(u, 0.12, 0.612), 1.571, 8, 1.034, { reach: u, look: 9 - 16 * u });
  s.fx('spores', -1.15, 1.293, 1.577, 1.364, 0.72);
  if (underground) s.aim(-0.46, 1.524, 0.782, 7.143 + 4.349 * u, -29 + 11 * u, 5.1 + 9 * u, 42);
  else s.aim(0.217, 1.021, -0.684, 16.207 - 7.567 * u, 25 - 9 * u, 38 - 27 * u, 41);
}

export function exchange(s: StoryStage, open: boolean) {
  harbor(s);
  const rust = s.command === 'rustborn',
    u = s.u,
    hinge = 76 * (open ? 1 - ease(u) : ease(u, 0.34, 0.82));
  s.put('dwDeck', 0, 1.226, -0.847, 0, 1.37);
  s.put('building:rustborn:factory', 0, 1.245, -1.471, 0, 0.786);
  for (const d of sides) {
    const a = (hinge * Math.PI) / 180;
    const x = d * (5.457 + 3.181 * Math.cos(a)),
      h = 1.221 + 3.181 * Math.sin(a);
    s.put('dwDeck', x, h, -0.847, 0, 0.799, 0, hinge * d);
    const z = 5.75 + d * 2.633;
    s.put('unit:aurelia:skimmer', d * 9.17, 0.871, z, -d * 113, 1.857);
    const hx = d * (8.434 - 6.011 * ease(u, 0, 0.478)),
      hy = 1.679 + 3.461 * Math.sin(Math.PI * u);
    s.put('ibFilm_rigHook', hx, hy, 3.36 - 3.81 * u, 25 * d, 0.888, 0, d * 52 * u);
    link(s, [d * 9.17, 1.821, z], [hx, hy, 3.36 - 3.81 * u], 0.055, steel);
  }
  workshop(s).sunday(-0.649, 1.249, 1.142, 0, 0.618);
  if (open) s.aim(0.325, 1.921, 1.654, 10.342 + 5.371 * u, (rust ? -23 : 27) - 12 * u, 6 + 9 * u, 42);
  else s.aim(0.518, 2.362, -0.527, 25.871 - 6.261 * u, (rust ? 32 : -27) + 12 * u, 47 - 12 * u, 42);
}

export function delta(s: StoryStage, broken: boolean, close = false) {
  const u = s.u,
    swept = ease(u, 0.17, 0.79);
  s.night(0.537);
  s.water(0, 0.381, 0, 43, 38, 0, broken ? u : 0);
  for (const d of sides) {
    s.put('dwDeck', d * 7.71, 0.934, -0.476, 0, 1.199);
    s.put('campaign_quarry_loader', d * 8.662, 0.953, -0.398, -90 * d, 1.271, broken ? 13 : 0, broken ? d * 18 : 0);
    s.put('campaign_tower_ironbloom_tower', d * 13.678, 0, -12.399, 17 * d, 1.07);
    s.put('unit:ironbloom:siege', d * 6.41, 0.934, 1.532, -106 * d, 1.176);
    s.fx('spray', d * 2.491, 0.397, -0.861, 1.328, 0.73, d * 0.6, 0.34, 0.44);
  }
  if (broken) breach(s, 0, 0, 0.731 + 0.23 * swept, 1.21);
  s.put('unit:chitin:leviathan', 0, 0.12, -3.948 + u * 1.823, -8, 1.982, 2, 0);
  pack(s, 0, 0.371, 2.149, u, 0.776);
  if (!broken) round(s, [-4.772, 1.889, 1.52], [-1.37, 2.32, -1.864], 0.42, 1.234);
  if (close) s.aim(-0.328, 1.946, -1.521, 8.756 + 2.376 * u, -11 + 29 * u, 3.18, 39);
  else s.aim(0.43, 1.657, 0, 21.821 - 3.912 * u, s.command === 'chitin' ? -21 : 25, 16.28 + 11 * u, 40);
}

export function catchBooster(s: StoryStage, firing: boolean) {
  const rust = s.command === 'rustborn';
  const u = s.u;
  const age = firing ? 11.683 + 2.344 * u : 7.871 + 3.747 * u;
  const site = { x: 0, y: 0, z: -2.061, scale: 1.077, age, mode: 'flight' } as const;
  const { booster } = launchPose(site).rocket;
  s.launch(site.x, site.y, site.z, site.scale, age, 'flight');
  s.night(0.38);
  for (const d of sides) {
    s.put('campaign_site_skyLift', d * 12.66, 0, -11.449, -24 * d, 1.54);
    s.put('unit:rustborn:siege', d * 9.595, 0, 3.819, -122 * d, 1.997);
    s.fx('steam', booster.x + d * 0.759, booster.y - 0.274, booster.z, 0.974, 0.83, d * 1.04, -1.564, 0.17);
    if (firing) round(s, [d * 7.143, 2.132, 2.134], [d * 1.426, 4.367, -2], 0.553 + 0.17 * d, 1.42);
  }
  if (firing) s.aim(0.32, 4.416, -2.05, 16.213 + 5.096 * u, rust ? -41 : 28, 7 + 12 * u, 39);
  else
    s.aim(booster.x, booster.y + 1.446, booster.z, 13.634 + 2.823 * u, (rust ? -29 : 19) + 11 * u, rust ? -12 : 26, 41);
}

export function jaws(s: StoryStage, alive: boolean) {
  const u = s.u;
  s.water(0, 0.293, 0, 48, 41);
  for (const d of sides) s.put('campaign_site_tideGate', d * 7.729, 0, -9, 18 * d, 1.341);
  s.put('unit:chitin:leviathan', -0.412, alive ? 0.112 : 1.26, -1.729, 18, 1.924, 0, alive ? 3 : 101);
  if (!alive) s.fx('smoke', 0.321, 0.776, -1.29, 1.361, 0.781);
  s.put('dwDeck', 0, 1.337 + u * 0.43, 2.028, 0, 0.567, 5, 4 * u);
  for (const d of sides) tik(s, d * 1.584, 0.219, 3.062, -12 * d, 0.714, { reach: 1, look: 12 * d * u });
  s.aim(0, 1.421, 1.576, 11.371 - 2.172 * u, -16 + 5 * u, 9.6, 37);
}
