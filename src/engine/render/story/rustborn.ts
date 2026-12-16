import { panTimes, schoolBellTimes } from '../../campaign/storyBells.js';
import { localModelId } from '../../../game/map/campaign/districtPlans.js';
import { player } from './prologue.js';
import { mantis } from './chitin.js';
import type { StoryStage } from './stage.js';

type Vec = [number, number, number];
type Pose = {
  walk?: number;
  left?: number | Vec;
  right?: number | Vec;
  spread?: number;
  turn?: number;
  nod?: number;
  pitch?: number;
  seat?: number;
  bare?: boolean;
  scale?: number;
};
const { sin, cos, PI, abs } = Math,
  rad = PI / 180,
  sides = [-1, 1];
const teal: Vec = [0.044, 0.411, 0.393],
  red: Vec = [0.738, 0.092, 0.052],
  yellow: Vec = [0.98, 0.593, 0.08],
  iron: Vec = [0.156, 0.202, 0.239],
  coal: Vec = [0.044, 0.061, 0.081],
  white: Vec = [0.979, 0.887, 0.697],
  wood: Vec = [0.411, 0.202, 0.096],
  gold: Vec = [0.934, 0.613, 0.16],
  sea: Vec = [0.061, 0.179, 0.234],
  cyan: Vec = [0.202, 0.918, 1],
  brown: Vec = [0.183, 0.112, 0.088],
  steel: Vec = [0.442, 0.516, 0.582];
function ease(x: number, a = 0, b = 1) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}
function bump(t: number, peak: number, radius: number) {
  return 1 - ease(abs(t - peak) / radius);
}
// Roads are blocked along +X. Match the +Z game meshes in a single place
// so that the same truck fits both sides of the canyon handoff.
type Vehicle = 'sunday' | 'school' | 'pickup' | 'tow' | 'skimmer' | 'suv' | 'wreck' | 'tractor';
export function roadVehicle(
  s: StoryStage,
  vehicle: Vehicle,
  x = 0,
  y = 0,
  z = 0,
  yaw = 0,
  k = 1,
  pitch = 0,
  roll = 0,
  travel = 0
) {
  const place = (model: string, scale: number) => s.put(model, x, y, z, yaw + 90, scale * k, -roll, pitch);
  if (vehicle === 'sunday') {
    place('campaign_road_sunday', 1.66);
    s.put('rbFilm_gingham', x, y, z, yaw, k, pitch, roll);
  } else if (vehicle === 'school') place('campaign_road_school', 2.15);
  else if (vehicle === 'skimmer') place('unit:aurelia:skimmer', 3.25);
  else if (vehicle === 'tow') place('unit:rustborn:towrig', 3.6);
  else if (vehicle === 'tractor') place('tracePickerTractor', 1.19);
  else if (vehicle === 'wreck') place('convoyWreckTruck', 1.47);
  else if (vehicle === 'suv') {
    place('groundCar', 10.16);
    s.put('rbFilm_surveyRoof', x, y, z, yaw, k, pitch, roll);
  } else {
    // The Technical carries passengers on the basin run. Sunday has bolted
    // a kitchen chair above the rear mount. Its wheelbases and bare
    // roll cage come unmodified from the Rustborn scout.
    const c = cos(yaw * rad),
      d = sin(yaw * rad),
      b = roll * rad;
    const chassis = 3.2 * k;
    place('unit:rustborn:scout:body', 3.2);
    for (const front of [false, true]) {
      const forward = front ? 0.382 : -0.372,
        r = front ? 0.192 : 0.218;
      const h = (forward * cos(b) - r * sin(b)) * chassis;
      s.put(
        front ? 'unit:rustborn:scout:axle1' : 'unit:rustborn:scout:axle0',
        x + h * c,
        y + chassis * (r * cos(b) + forward * sin(b)),
        z - h * d,
        yaw + 90,
        chassis,
        -roll + travel / (chassis * r * rad),
        pitch
      );
    }
    s.put('rbFilm_seats', x, y, z, yaw, k, pitch, roll);
  }
}

function overpass(s: StoryStage, y = 0, z = 0, yaw = 0) {
  const c = cos(yaw * rad),
    d = sin(yaw * rad);
  for (let i = -8; i <= 8; i++) {
    const x = 2.2 * i;
    s.put('bridge_span_solid', x * c, y + 3.063, z - x * d, yaw + 90);
    if (i % 3 === 0) s.put('bridgePierColumn', x * c, y, z - x * d, yaw, 1.086);
  }
}
function escarpment(s: StoryStage, x: number, z: number) {
  for (let i = -4; i <= 4; i++) {
    s.put('spSandstoneOutcrop', x + i * 3.208, 0.12, z - 1.592, 19 * i, 2.72 + 0.849 * cos(2.18 * i));
    if (i % 2) s.put('rockSpire', x + i * 3.11, 0, z - 3.886, 11 * i, 2.721);
  }
}

export function workshop(s: StoryStage) {
  const t = s.t,
    u = t / s.duration,
    v = ease(u);
  const put = (key: string, x = 0, y = 0, z = 0, yaw = 0, k = 1, pitch = 0, roll = 0) =>
    s.put('rbFilm_' + key, x, y, z, yaw, k, pitch, roll);
  const home = (key: string, x: number, y: number, z: number, yaw = 0, k = 0.5) =>
    s.put(localModelId('rustborn', true, key), x, y, z, yaw, k);
  const site = (key: string, x: number, y: number, z: number, yaw = 0, k = 0.5) =>
    s.put(localModelId('rustborn', false, key), x, y, z, yaw, k);
  const box = s.box.bind(s),
    aim = s.aim.bind(s);
  function cord(a: Vec, b: Vec, width = 0.037, color: Vec = brown) {
    const x = b[0] - a[0],
      y = b[1] - a[1],
      z = b[2] - a[2],
      l = Math.hypot(x, y, z);
    if (l > 0.001)
      box(
        (a[0] + b[0]) / 2,
        (a[1] + b[1]) / 2,
        (a[2] + b[2]) / 2,
        width,
        width,
        l,
        color,
        0,
        Math.atan2(x, z) / rad,
        -Math.atan2(y, Math.hypot(x, z)) / rad
      );
  }
  // Find the elbow in the plane of the reach. The pole points down
  // and outboard, keeping each bend clear of the other's work space.
  function reach(
    shoulder: Vec,
    tip: Vec,
    side: number,
    yaw: number,
    k: number,
    color: 'red' | 'teal' | 'gold' | 'claw'
  ) {
    const dx = tip[0] - shoulder[0],
      dy = tip[1] - shoulder[1],
      dz = tip[2] - shoulder[2];
    const span = Math.max(0.001, Math.hypot(dx, dy, dz)),
      a = yaw * rad;
    const outerX = cos(a) * side - 0.23 * sin(a),
      outerZ = -sin(a) * side - 0.23 * cos(a);
    const dot = (outerX * dx - dy + outerZ * dz) / (span * span);
    const px = outerX - dx * dot,
      py = -1 - dy * dot,
      pz = outerZ - dz * dot;
    const elbowDistance = Math.sqrt(Math.max(0, (0.547 * k) ** 2 - (span * 0.45) ** 2)) / (Math.hypot(px, py, pz) || 1);
    const elbow: Vec = [
      shoulder[0] + 0.426 * dx + elbowDistance * px,
      shoulder[1] + 0.426 * dy + elbowDistance * py,
      shoulder[2] + 0.426 * dz + elbowDistance * pz,
    ];
    const link = (start: Vec, end: Vec, id: string, hand = false) => {
      const x = end[0] - start[0],
        y = end[1] - start[1],
        z = end[2] - start[2];
      const angle = Math.atan2(x, z) / rad,
        tilt = -Math.atan2(y, Math.hypot(x, z)) / rad;
      const len = Math.hypot(x, y, z);
      if (len < 0.002) return;
      const size = Math.min(k * 0.859, len * 1.699);
      put(id, ...start, angle, hand ? len - size * 0.274 : len, tilt);
      if (hand) put(color + 'Palm', ...end, angle, size, tilt, side * 18);
    };
    put('socket', ...shoulder, yaw, k);
    link(shoulder, elbow, 'link');
    put('socket', ...elbow, yaw, k * 0.773);
    link(elbow, tip, color + 'Sleeve', true);
  }
  // Use the same GPU meshes and pivots as the two campaign Legends.
  // Body translation is applied once, independently of a raised hand.
  function actor(who: 'jack' | 'coil', x: number, y: number, z: number, yaw = 0, p: Pose = {}) {
    const jack = who === 'jack',
      k = (jack ? 0.814 : 0.665) * (p.scale ?? 1),
      pitch = p.pitch ?? 0;
    const stride = sin((p.walk ?? 0) * 5.86),
      lift = 0.071 * abs(stride);
    const a = yaw * rad,
      lean = pitch * rad;
    const at = (h: number, j: number, q: number): Vec => {
      const up = (j + 0.01 + lift) * cos(lean) - q * sin(lean);
      const forward = (j + 0.01 + lift) * sin(lean) + q * cos(lean);
      return [x + k * (h * cos(a) + forward * sin(a)), y + k * up, z + k * (forward * cos(a) - h * sin(a))];
    };
    const joint = jack ? 'legend:ironbloom:first:' : 'legend:rustborn:second:';
    s.put(jack ? 'rbFilm_jack_body' : joint + 'body', ...at(0, 0, 0), yaw, k, pitch);
    const head = at(0, 2.513, 0.055);
    const turn = yaw + (p.turn ?? 0),
      nod = pitch + Math.max(-33, Math.min(32, p.nod ?? 0)) + 1.89 * sin(3.3 * t),
      bank = 1.41 * sin(1.8 * t);
    s.put(jack ? 'rbFilm_jack_workerHead' : joint + 'workerHead', ...head, turn, k, nod, bank);
    if (!jack) {
      s.put('rbFilm_coilGoggles', ...head, turn, k, nod, bank);
      if (!p.bare) s.put(joint + 'axleCoil', ...at(0, 1.1, -0.329), yaw, k, pitch);
    }
    for (const d of sides) {
      const suffix = d === 1 ? 'R' : 'L';
      s.put(joint + 'leg' + suffix, ...at(d * 0.222, 1.08, 0), yaw, k, pitch + (p.seat ?? 0) + d * stride * 24);
      const arm = d === 1 ? p.right : p.left;
      const shoulder = at(d * (jack ? 0.83 : 0.649), 2.072, 0);
      if (Array.isArray(arm)) {
        put(jack ? 'jack_cowl' : 'coilCap', ...shoulder, yaw, k, pitch, d * 6);
        reach(shoulder, arm, d, yaw, k, jack ? 'red' : 'teal');
      } else {
        const angle = pitch + (arm ?? -d * stride * 18) + 1.62 * sin(2 * t + d),
          spread = d * Math.max(5, p.spread ?? 5);
        s.put(joint + 'workerArm' + suffix, ...shoulder, yaw, k, angle, spread);
        if (jack) put('jack_cowl', ...shoulder, yaw, k, angle, spread);
      }
    }
  }
  function worker(
    role: 'miner' | 'tourist' | 'broker' | 'post',
    x: number,
    y: number,
    z: number,
    yaw: number,
    k: number,
    distance = 0,
    left?: Vec,
    right?: Vec,
    look = 0
  ) {
    const stride = sin(distance * 5.81),
      lift = 0.042 * abs(stride),
      a = yaw * rad;
    const at = (i: number, j: number, m: number): Vec => [
      x + k * (i * cos(a) + m * sin(a)),
      y + k * (j + lift),
      z + k * (m * cos(a) - i * sin(a)),
    ];
    put(role, ...at(0, 0, 0), yaw, k);
    put(role + 'Head', ...at(0, 1.392, 0), yaw + look, k, 4 * sin(t * 2 + x));
    for (const d of sides) {
      s.put(
        'unit:rustborn:engineer:leg' + (d === 1 ? 'R' : 'L'),
        ...at(d * 0.146, 0.698, 0),
        yaw,
        k * 2.22,
        d * stride * 22
      );
      const target = (d === 1 ? right : left) ?? at(d * 0.364, 0.768, 0.364);
      reach(at(0.336 * d, 1.21, 0.023), target, d, yaw, 0.603 * k, role === 'miner' ? 'claw' : 'gold');
    }
  }
  function postal(x: number, y: number, z: number, yaw: number, k: number, distance = 0) {
    const a = yaw * rad;
    const grasp = (d: number): Vec => [
      x + k * (d * 0.387 * cos(a) + 0.46 * sin(a)),
      y + 0.993 * k,
      z + k * (-d * 0.387 * sin(a) + 0.46 * cos(a)),
    ];
    worker('post', x, y, z, yaw, k, distance, grasp(-1), grasp(1), 12 * sin(t * 2.5));
  }
  function sunday(x = 0, y = 0.039, z = 0, travel = 0, k = 1) {
    roadVehicle(s, 'sunday', x, y + 0.009 * sin(travel * 4), z, 0, k);
    // The little menu lights blink above the real counter.
    if (bump(t, 1.3, 0.12) > 0.6)
      box(x - 0.722 * k, y + 1.917 * k, z + 1.298 * k, 0.775 * k, 0.157 * k, 0.019 * k, coal);
    if (travel && k > 0.4) {
      s.fx('smoke', x + 1.853 * k, y + 5.066 * k, z - 0.759 * k, 0.36 * k, 0.44, -1.55 * k, 0.48 * k, 0, 9);
      s.fx('dust', x - 2.78 * k, y + 0.125 * k, z + 1.11 * k, 0.42 * k, 0.34, -0.958 * k, 0.1, 0, 17);
    }
  }
  function drive(
    school: boolean,
    x: number,
    y: number,
    z: number,
    yaw: number,
    k: number,
    distance: number,
    grade = 0
  ) {
    roadVehicle(s, school ? 'school' : 'pickup', x, y, z, yaw, k, 0, grade, distance);
    const aft = school ? 4.11 : 1.633;
    s.fx(
      'dust',
      x - aft * k * cos(yaw * rad),
      y + 0.107 - grade * 0.015,
      z + aft * k * sin(yaw * rad),
      0.46 * k,
      0.52,
      -0.831 * cos(yaw * rad),
      0.15,
      0.831 * sin(yaw * rad),
      21
    );
  }
  function highway(distance = 0) {
    put('pavement', -(distance % 4));
    overpass(s, 0.15, -12.7, -9);
    for (let j = -2; j <= 2; j++) s.put('streetLamp', 7 * j - (distance % 7), 0.031, -6, 0, 1.852);
  }
  function water(level = 0.21, acid = false) {
    s.water(0, level, 0, 46, 38);
    if (acid) {
      s.put('acidSluiceGate', -6.14, 0, -4.651, 17, 1.497);
      s.fx('mist', -3.2, level + 0.12, -1.9, 2.65, 0.61, 0.81, 0.23, 0.22, 23);
      s.fx('bubbles', -1.6, level + 0.014, 1.32, 1.16, 0.7, 0.1, 0.25, 0, 7);
    }
  }
  function counter(galley = true) {
    if (galley) {
      put('interior');
      // The kitchen serves the same tins and sandwich paper that stand
      // on the breakfast cart and ration tables back in Rust Basin.
      site('cheese', -0.841, 1.091, -2.306, -13, 0.306);
      site('lunchStack', 1.173, 1.09, -2.372, 0, 0.327);
    } else {
      s.put(localModelId('aurelia', false, 'deed'), -0.667, 1.001, -0.057, 11, 0.159);
    }
    put('table');
  }
  function garden(height = 1) {
    put('garden', 0, height);
    s.put('woodCiderApple', -1.932, height + 0.095, -0.539, 13, 0.695);
    s.put('groveBluebells', 1.758, height + 0.074, -0.886, 0, 0.588);
    s.put('spWildflowerTuft', -0.579, height, 0.881, 33, 0.291);
    for (const d of sides) s.put('spMossyLimestoneCrag', d * 1.672, height - 0.789, -0.446, 13 * d, 0.534);
    put('swing', 0, height + 2.814, 0, 0, 1, 14 * sin(t * 1.99));
  }
  function roadHouse(x: number, y: number, z: number, k = 0.55) {
    s.put('campaign_road_house', x, y, z, 90, k / 0.28);
  }
  return {
    drive,
    worker,
    postal,
    s,
    t,
    u,
    v,
    put,
    home,
    site,
    box,
    aim,
    cord,
    actor,
    sunday,
    highway,
    water,
    counter,
    garden,
    roadHouse,
  };
}
type SetUp = ReturnType<typeof workshop>;

function roots({ s, t, u, v, put, box, aim, actor, sunday, highway, home, roadHouse, counter }: SetUp) {
  switch (s.art) {
    case 'r-hot-hub': {
      s.night(0.41);
      highway(3 * t);
      sunday(v * 3, 0.039, 1.7, t * 3 + 3 * v);
      s.fx('smoke', 3 * v - 2.718, 0.402, 3.015, 0.457, 0.91, -1.81, 0.521, 0.081, 47);
      s.fx('sparks', 3 * v - 2.718, 0.339, 3.019, 0.165, 0.52, -1.211, -0.073, 0.127);
      roadHouse(9, 0, 1.77);
      aim(-1.936 + 3 * v, 1.399, 2.273, 4.953 + 4.409 * v, 48 + 12 * v, 4);
      break;
    }
    case 'r-sixty':
      counter();
      box(0, 1.025, 0, 3.56, 0.046, 0.52, iron);
      for (let i = 0; i < 5; i++) put('serving', -1.743 + 0.653 * i + ((t * 0.672) % 0.653), 1.051);
      for (let j = 0; j < 11; j++) put('plate', 1.289, 1.002 + j * 0.039, -0.42);
      player(s, 'Father', -0.682, 0.063, -1.183, 18, {
        turn: 18 * v,
        nod: 22,
        bend: 12,
        right: [-0.266, 1.213, -0.712],
      });
      player(s, 'Girl', 0.288, 0.173, -0.939, -19, { nod: -17 + 32 * v, left: [0.097, 1.056, -0.65] });
      box(0.258, 0.108, -1.038, 0.479, 0.124, 0.443, wood);
      s.fx('steam', -0.55, 1.173, 0.05, 0.191, 0.72, 0.042, 0.432, 0, 3);
      aim(-1.18 + v * 1.97, 1.286, -0.147, 2.603, -39 + 15 * v, 6, 46);
      break;
    case 'r-unopposed':
      s.night(0.62);
      for (let i = 0; i < 9; i++) {
        const a = (2 * PI * i) / 9;
        home(i % 3 ? 'house' : 'office', 12 * sin(a), 0, 12 * cos(a), 180 + a / rad, 0.492);
        box(10 * sin(a), 2.41, 10 * cos(a), 0.491, 0.29, 0.313, white, ease(u, i * 0.08, i * 0.08 + 0.16));
      }
      sunday();
      aim(0, 1, 0, 30 - 10 * v, 14 + 18 * v, 68 - 7 * v, 47);
      break;
    case 'r-last-winter': {
      s.night(0.38);
      counter(false);
      home('toll', 0, 0, -7, 0, 0.621);
      actor('jack', -0.874, 0, -1.139 + 0.139 * v, 7, { right: [-0.225, 1.121, -0.711 + 0.511 * v], nod: 22 });
      actor('coil', 0.958, 0, -1.167, -5, {
        left: [0.497 + 0.123 * v, 1.243 - 0.226 * v, -0.343 - 0.371 * v],
        nod: 8 + 19 * v,
      });
      put('paper', -0.345, 1.027, -0.566 + 0.87 * v, 3, 1.45, -89);
      put('coin', 0.497 + 0.123 * v, 1.19 - 0.226 * v, -0.343 - 0.371 * v, 21, 0.774, -49 + 24 * v);
      s.fx('snow', 0, 0.012, -0.612, 4, 0.72, -0.29, -1.133, 0, 63);
      aim(0, 1.497, -0.538, 3.169 - 0.34 * v, 7 - 19 * v, 16);
      break;
    }
    case 'r-lien':
      s.put('campaign_road_sunday', 0, -0.867, -3.331, 180, 1.66);
      put('arch');
      put('door', -0.674, 0, 0);
      put('lien', 0.512, 1.016, 0.176, 0, 1, 4, 7 * sin(t * 4));
      aim(0.506, 0.85, 0.166, 1.016 - 0.371 * v, 29, 6);
      break;
    case 'r-short-shaft':
      put('garage');
      actor('jack', 1.489 + 0.192 * v, -0.563, 0.217, -71, {
        nod: 32,
        left: [0.647 + 0.443 * v, 0.251, -0.257],
        right: -17,
      });
      home('spares', -2.404, 0.01, -2.583, 21, 0.526);
      box(0, 0.063, 0, 3.055, 0.02, 1.237, white);
      for (const d of sides) {
        box(0, 0.078, 0.161 * d, 2.318, 0.006, 0.021, iron);
        box(1.15 * d, 0.079, 0, 0.021, 0.006, 0.335, iron);
      }
      put('axle', -0.309, 0.227, 0, 90);
      aim(0.41 + v * 0.271, 0.369, 0, 4.177 - 1.259 * v, 5, 59 - 11 * v);
      break;
    case 'r-wiper':
    case 'r-cup-ring': {
      const close = s.art === 'r-cup-ring';
      highway();
      roadVehicle(s, 'pickup', 0, 0, 0, -90);
      const lift = close ? 1 : ease(u, 0.61, 0.87);
      const x = -0.482 + 0.13 * lift,
        y = 1.671 + 0.214 * lift,
        z = 0.727 + 0.894 * lift;
      put('slip', x, y, z, 7 * lift, 1, -8 + 19 * lift, 6 + 2 * sin(t));
      const corner = (6 + 2 * sin(t)) * rad,
        tilt = (-8 + 19 * lift) * rad;
      const edgeX = 0.181 * cos(corner) + 0.176 * sin(corner);
      const edgeY = 0.181 * sin(corner) - 0.176 * cos(corner);
      put('redHand', x + edgeX, y + edgeY * cos(tilt), z + edgeY * sin(tilt) + 0.019, 224, 0.74, -28);
      box(-0.382, 1.481, 0.755, 0.89, 0.039, 0.051, coal, 0, 0, 0, 14 - 39 * lift);
      aim(x, y, z, close ? 1.11 - 0.215 * v : 3.453 - 1.423 * v, close ? 11 - 21 * v : 24 - 11 * v, close ? 5 : 13);
      break;
    }
  }
}

function collection({ worker, s, t, u, v, put, box, aim, actor, highway, home, site, cord, counter }: SetUp) {
  switch (s.art) {
    case 'p-bay':
    case 'r-little-wheels': {
      put('garage');
      roadVehicle(s, 'tow', 0, 0.305, 0, -90);
      for (const d of sides) for (const z of [-2.07, 0.108, 2.192]) box(1.84 * d, 0.148, z, 1.01, 0.298, 1.777, wood);
      const slide = s.art === 'p-bay' ? ease(u, 0.12, 0.96) * 0.521 : 0.521 + 0.227 * v;
      box(0, 0.07, 2.464 + slide, 1.241, 0.106, 2.147, iron);
      actor('coil', 0, 0.612, 3.345 + slide, 0, {
        pitch: -90,
        left: [-0.287, 0.947, 1.718 + slide + 0.113 * sin(t * 4)],
        right: [0.327, 0.929, 1.787 + slide],
      });
      if (s.art === 'p-bay')
        s.fx('sparks', -0.287, 0.896, 1.718 + slide + 0.113 * sin(t * 4), 0.144, 0.587, -0.163, -0.301, 0.067, 5);
      if (s.art === 'p-bay') aim(0, 0.567, 2.695 + slide, 2.19, 17 - 13 * v, 1, 43);
      else aim(0, 0.404, 3.564 + slide, 1.381 - 0.117 * v, -18 + 23 * v, 1);
      break;
    }
    case '25':
      highway();
      roadVehicle(s, 'tow', -2.439, 0.04, -2, -29);
      roadVehicle(s, 'suv', 4, 0.041, -2, 14);
      actor('coil', 0.26, 0, 1.394, -15, { turn: 33 * v, nod: 11 - 22 * v, left: -31 * v });
      aim(0.611, 1.554, 0.67, 5.77 - 2.39 * v, -33 + 9 * v, -7);
      break;
    case 'r-gully': {
      site('surveyBed', -10, 0, -6, 0, 0.65);
      box(6.5, 1, 0, 12, 2, 8, wood);
      box(-3.75, 0.965, 0, 9.123, 0.47, 4.15, wood, 0, 0, 0, 17);
      escarpment(s, -1.156, -5.291);
      roadVehicle(s, 'tow', 5, 2, 0);
      const x = -6 + 3.944 * v,
        y = 0.523 + 1.211 * v;
      roadVehicle(s, 'suv', x, y, 0, 0, 1, 0, 17);
      cord([1.405, 5.041, 0], [x + 1.769, y + 1.55, 0], 0.063, steel);
      s.fx('dust', x - 1.447, y - 0.34, 0, 0.865, 0.746, -1.593, 0.119, 0.483, 4);
      aim(-0.656, 2.46, 0, 15.008 - 3.304 * v, 17 - 16 * v, 32, 41);
      break;
    }
    case 'r-rubbing':
      counter(false);
      s.put('nineTram', 0, 0, -3.25);
      s.put('nineTicket', 0, 1.021, 0, 0, 1.682);
      for (const d of sides)
        s.put(localModelId('ironbloom', false, 'punchedSlip'), 0.306 * d, 1.003, 0.289 * d, 74 + d * 23, 0.186);
      for (let j = 0; j < 4; j++) {
        const a = (j * PI) / 2 + 0.555,
          r = 0.787 + 0.143 * sin(t * 2.19 + j);
        put(
          ['claw', 'goldHand', 'tealHand', 'redHand'][j],
          sin(a) * r * 0.347,
          1.068,
          cos(a) * r * 0.164,
          180 + a / rad,
          0.641,
          23
        );
      }
      aim(-0.113 * v, 1, 0, 1.443 - 0.443 * v, -8, 67 + 10 * v);
      break;
    case 'r-best-pan':
      counter();
      put('pan', 0, 1.122, 0, 0, 1, 180);
      put('redHand', 0.124 + 0.189 * sin(4.18 * t) + 0.298 * v, 1.212, 0.02, 245, 0.869, 23);
      put('scrubber', 0.134 + 0.189 * sin(4.18 * t) + 0.298 * v, 1.16, 0.023, 0, 0.512);
      aim(0, 1.137, 0, 1.592 - 0.479 * v, 7, 60 + 17 * v);
      break;
    case 'r-front-seat':
      roadVehicle(s, 'pickup');
      s.put('nineTram', 0, 0, -4.114);
      actor('coil', -0.287, 0, 1.776, -134, {
        left: [0.351, 1.586 - 0.309 * bump(u, 0.736, 0.081), 0.746],
        turn: 47 - 31 * v,
        nod: 11 + 15 * v,
      });
      aim(0.031, 1.349, 1.121, 3.512 - 0.413 * v, 76 + 15 * v, 23 + 12 * v);
      break;
    case 'r-first-time':
      s.put('nineTram', -0.78, 0, -1.956);
      s.put('nineDriver', 0, 0.54, 0, 8 + 17 * v, 1, -4 * v);
      home('ramp', 0.629, 0.502, 0.083, 90, 0.269);
      s.put('tramLamp', -1.135, 0.014, 0.204, 7, 1.09);
      s.fx('rain', 0.367, 1.401, 0.29, 0.157, 0.321, 0, -0.733, 0, 2);
      aim(0.047, 2.096, 0.046, 2.082 - 0.591 * v, -16, -9);
      break;
    case 'r-teeth':
    case 'r-key-sales':
    case 'r-satchel': {
      if (s.art === 'r-teeth' && u < 0.35) {
        s.establish(61 - 9 * u, -36 + 24 * u, 31);
        break;
      }
      const jaws = s.art === 'r-satchel',
        sale = s.art === 'r-key-sales';
      s.put('campaign_home_alligator', 0, 0, 0, 0, 0.876);
      s.put('campaign_home_giraffe', 3.389, 0.031, -2.112, -19, 0.822);
      home('tickets', -4.85, 0, -3.2);
      home('menagerie', 0.52, 0.05, -6.32, 13, 0.61);
      put('key', 0.151, 1.006, 0.296, 5, 1.21, 33, 22);
      if (sale) {
        put('hawser', 1.783, 1.042 + 0.051 * v, 1.598, 0, 0.218);
        worker('broker', 2.11, 0, 1.009, -29, 1, 0, [1.783, 0.986 + 0.051 * v, 1.598], undefined, 9 * v);
        for (let j = -4; j <= 4; j++)
          put('key', 1.783 + 0.036 * j, 0.953 + 0.051 * v, 1.598, 0, 0.871, 0, 6 * j + 7 * sin(t * 2));
        aim(1.788, 1.052, 1.382, 1.902 - 1.194 * v, 11, 12);
      } else if (jaws) {
        // The actual attraction is already wedged open. The hook drags
        // the leather bag over the lip and the keys spill through the gap.
        const bag = 0.238 + 0.984 * v;
        put('hook', 0.646, 1.354, bag + 0.203, 0, 0.745, 0, -16 * v);
        cord([0.647, 1.582, bag + 0.203], [1.655, 4.047, 2.52], 0.023);
        box(0.051, 1.159, bag, 0.847, 0.287, 0.379, wood);
        box(0.044, 1.294, bag, 0.888, 0.071, 0.392, brown, 0, -19 * v);
        box(0.043, 1.217, bag + 0.201, 0.181, 0.124, 0.05, gold);
        for (let j = 0; j < 15; j++) {
          const fall = ease(u, 0.216 + j * 0.017, 0.716 + j * 0.017);
          put(
            'key',
            0.762 * sin(j * 3.46) * fall,
            1.105 - fall ** 2,
            bag + 0.123 + 0.817 * sin(j * 7.57) ** 2 * fall,
            j * 17,
            0.873,
            -82 * fall
          );
        }
        aim(0.097, 1.138 - 0.313 * v, 0.469 + v * 0.882, 2.27 + 0.395 * v, -17, 5 + 12 * v);
      } else aim(0, 1.762 - 0.697 * ease(u, 0.41, 1), 0.347, 6.61 - 5.299 * ease(u, 0.431, 1), 6, 7);
      break;
    }
    case 'r-backyards':
      s.night(0.348);
      put('garden', 0, 0.766, -4);
      home('house', 3, 0, -8);
      actor('coil', 0, 0, 0, -28, { right: [0.092, 1.445, 0.862], nod: 31 - 27 * v, turn: 16 - 36 * v });
      put('key', 0.092, 1.461, 0.915, 0, 1.368, 0, 11 * sin(t * 1.62));
      aim(0.045, 1.551, 0.568, 1.537 + 0.596 * v, 21 + 13 * v, 9);
      break;
  }
}

function outskirts({
  worker,
  s,
  put,
  t,
  v,
  u,
  aim,
  box,
  actor,
  home,
  site,
  highway,
  sunday,
  water,
  cord,
  roadHouse,
}: SetUp) {
  switch (s.art) {
    case 'r-view':
      if (u < 0.24) {
        s.establish(48 - 19 * u, -27 + 15 * u, 41);
        break;
      }
      highway(2 * t);
      site('openSun', -7, 0, -6, 4, 0.517);
      for (let i = -1; i <= 1; i++) roadVehicle(s, i === 1 ? 'tow' : i ? 'suv' : 'pickup', i * 6 + 4 * v, 0.044, 1.97);
      home('toll', 11, 0, -1, 0, 0.57);
      aim(1 + 3 * v, 1.08, 0, 16 - 4 * v, 25 - 16 * v, 22);
      break;
    case 'r-repo':
      s.put('cantileverSignMast', 0.966, 0.018, -0.416, -9, 0.831);
      box(0.61, 1.074, 0, 0.121, 2.15, 0.127, iron);
      put('cameraSign', 0, 1.909, 0, 0, 1, 0, -9 + 5 * v);
      put('goldHand', 1.067 - 0.471 * v, 2.175, 0.114, -89, 1, -4, 28);
      aim(0.266, 2.013, 0.079, 2.209 - 0.946 * v, -17, -11);
      break;
    case 'r-camera':
    case 'r-question': {
      const lowering = s.art === 'r-question',
        raise = lowering ? 1 - ease(u, 0.05, 0.54) : ease(u, 0.24, 0.84);
      const y = lowering ? 0 : 0.733 * (1 - ease(u, 0, 0.588));
      highway();
      roadVehicle(s, 'tow', -1.339, 0, -2.21);
      worker(
        'tourist',
        0,
        y,
        0,
        -8,
        1,
        0,
        [-0.145, y + 0.985 + 0.574 * raise, 0.492],
        [0.194, y + 0.983 + 0.574 * raise, 0.501],
        29 * (lowering ? v : 0)
      );
      put('camera', 0.021, y + 0.982 + 0.573 * raise, 0.498, -11, 1, 6 - 9 * raise, 6 * cos(t));
      if (!lowering && !s.reduced && u > 0.797 && u < 0.862) s.fx('flash', -0.035, 1.608, 0.71, 0.32, 0.81);
      if (lowering) aim(0, 1.432, 0.133, 1.783 - 0.413 * v, 29 - 21 * v, 3);
      else aim(0, 1.183 + y, 0.102, 4.312 - 2.103 * v, -24, 1);
      break;
    }
    case 'r-white':
      highway(1.71 * t);
      escarpment(s, 0, -6.104);
      for (let j = -3; j <= 3; j++) {
        const delay = ease(u, 0.057 * abs(j), 0.79 + 0.05 * abs(j));
        s.fx('mist', 3.242 * j, 4.22 - 2.289 * delay, -6.253, 2.347, 0.872, 0, -0.932, 1.274, j + 5);
        s.fx('trail', 3.153 * j, 4.86, -6.49, 0.209, 0.948, 0.533, -2.361 * delay - 0.127, 1.579 * delay, j + 11);
      }
      sunday(-4 + 5 * v, 0, 1.768, t * 4, 0.623);
      roadHouse(1 + 5 * v, 0, 1.768, 0.395);
      aim(0, 2.171, -2.207, 17.109 - 2.721 * v, 12, 14);
      break;
    case '26':
      highway();
      sunday(1, 0, -1.478);
      put('pie', 1.55 - 3.13 * v, 0.337 + 0.041 * abs(sin(9 * t)), 2.17, 0, 1, 77 + 11 * sin(t * 6), -203 * t);
      aim(1.47 - 3 * v, 0.677, 2.01, 3.07 - 1.216 * v, 9, 6, 47);
      break;
    case 'r-vacant':
    case 'r-feet':
      water(0.117, true);
      site('sortingRail', -5, 0, -3, 0, 0.66);
      s.put('campaign_site_weighbridge', 1.893, 0, -6.53, 11, 1.076);
      roadVehicle(s, 'wreck', -3.09, 0, 2.124, -39);
      s.put('weighbridgeShack', 0, 0, -0.916, 0, 1.484);
      box(0, 1.642, 0.866, 1.737, 0.811, 0.171, coal);
      box(0, 1.197, 1, 2.24, 0.098, 0.519, wood);
      put('scaleFace', 0.574, 1.661, 0.971);
      s.fx('sparks', -0.347, 1.267, 1.245, 0.145, 0.371, 0.114, 0.253, 0.078);
      box(0.578, 1.661, 1.147, 0.029, 0.5, 0.035, red, 0, 0, 0, 37 - 9 * v);
      if (s.art === 'r-vacant') aim(0, 1.397, 0, 11.639 - 4.48 * v, 19, 12);
      else {
        put('spider', -0.212, 1.282 + 0.017 * sin(t * 5), 0.857 + 0.312 * v, 11 - 27 * v, 1, 9 + 6 * sin(4 * t));
        aim(-0.156, 1.463, 1.076, 1.61 + 0.816 * ease(u, 0.603, 1), -23 + 19 * v, 4);
      }
      break;
    case 'r-shelf':
      water(0.646, true);
      for (let i = -1; i <= 1; i++)
        roadVehicle(
          s,
          'wreck',
          i * 2.61,
          i ? 0.039 : 0.227 + 1.214 * v,
          i ? -0.54 : 1.393 * v,
          -90,
          1,
          0,
          i ? -12 : 6 + 17 * v
        );
      cord([0, 1.379 + 1.759 * v, 1.87 + v], [0, 5, 4.513]);
      s.fx('spray', 0, 1.033 + 1.034 * v, 1.89 + v, 0.779, 0.827, -0.101, -1.091, 0.252, 9);
      s.fx('ripple', 0, 0.656, 2.122, 1.627, 0.756);
      aim(0, 1.166 + v, 0, 6.474 - 1.577 * v, 26, 1);
      break;
    case 'r-crossing':
      highway();
      box(-2.5, 0.723, 0, 0.289, 1.449, 0.306, yellow);
      for (let i = 0; i < 14; i++) {
        const a = 1.274 * (1 - v);
        box(
          -2.5 + (0.197 + 0.394 * i) * cos(a),
          1.471 + (0.197 + 0.394 * i) * sin(a),
          0,
          0.396,
          0.138,
          0.109,
          i % 2 ? white : red,
          0,
          0,
          0,
          a / rad
        );
      }
      for (let i = -1; i <= 1; i++) s.put('unit:ironbloom:engineer', 2.312 * i, 0, -5.79 + 3 * v, 7, 1.087);
      aim(0, 1.744, 0, 7.422 - 1.791 * v, -17, 12);
      break;
    case 'r-bells':
      highway(3 * t);
      put('mold', 0, 0.922);
      box(0, 0.747, -1.694, 12, 0.353, 3.637, iron);
      aim(-3.431 + v * 6.742, 1.571, -0.221, 2.197, 35 - 21 * v, 12);
      break;
    case 'r-rejects':
      s.night(0.451);
      sunday(1.404, 0.03, -4.216);
      s.fx('smoke', -1.107, 1, -1, 0.986, 0.572, 0.31, 1.97, 0.33);
      s.fx('sparks', -0.894, 1.331, -1.461, 0.548, 0.654, 0.47, 0.72, 0.19);
      box(0, 0.44, 0, 2.544, 0.869, 1.381, iron);
      for (let i = -2; i <= 2; i++)
        put('pan', i * 0.411, 1.016 + 0.113 * (i + 2), 0.053 * sin(i), -63 + i * 15, 1, 209 + 3 * i);
      aim(0.723, 1.303, -0.211, 2.229 + 2.197 * v, 26 - 18 * v, 24 - 14 * v);
      break;
    case 'r-lane': {
      highway();
      home('toll', 3, 0, -5, 2, 0.621);
      box(0, 0.046, 0, 0.111, 0.025, 9.747, white);
      actor('jack', -1.127, 0.03, -0.427, 38, { right: -26 * bump(u, 0.213, 0.19), nod: 18 - 24 * v });
      actor('coil', 1.151, 0.031, 0, -41, { spread: 68 * ease(u, 0.244, 0.57), turn: 26 * v, nod: -11 });
      aim(-0.41 + 0.928 * v, 1.38, 0, 4.066 - 0.711 * v, 13 - 23 * v, 6);
      break;
    }
    case 'r-office':
      water();
      overpass(s);
      home('office', 0, 3.56, 0, 0, 0.61);
      for (const d of sides)
        roadVehicle(s, 'skimmer', d * (9 - 4 * v), 3.515 + 0.661 * d, 3.604 * d, d > 0 ? 192 : -13, 0.777);
      aim(0, 4.399, 0, 14.742 - 2.7 * v, -19 + 28 * v, -9);
      break;
    case 'r-impact':
      site('streetPress', 0, 0, -0.621, 0, 0.338);
      box(0, 0.783, 0, 2.277, 1.415, 0.922, iron);
      for (let i = 0; i < 12; i++) {
        const y = 1.743 - ((i * 0.123 + ((t * 0.535) % 1.476)) % 1.476);
        box(0, y, 0.562, 0.918, 0.129, 0.029, white);
        box(0.034, y, 0.585, 0.582, 0.026, 0.017, coal);
        for (const d of sides) box(d * 0.408, y, 0.588, 0.028, 0.028, 0.017, brown);
      }
      box(0.282 * sin(t * 5), 1.612, 0.649 + 0.039 * sin(29 * t), 0.242, 0.181, 0.146, teal);
      aim(0, 1.429, 0.574, 1.55 - 0.211 * v, 24, 13);
      break;
    case 'r-span':
      water();
      overpass(s);
      overpass(s, 3, -9, -7);
      for (let i = -1; i <= 1; i++) roadHouse(-5.4 + 5.61 * i + 8.32 * u, 3.57, 0, 0.44);
      sunday(6.16 + 8.32 * u, 3.57, 0, t * 1.69, 0.721);
      aim(-3.552 + 6 * v, 3.741, 0, 14.184, 16 - 18 * v, 5);
      break;
    case 'r-lintel':
    case 'r-welcome': {
      const hit = s.art === 'r-lintel',
        b = hit ? bump(u, 0.58, 0.157) : 0;
      put('arch');
      put('door', -0.674, 0, 0, hit ? -87 * ease(u, 0, 0.38) : -88);
      actor('jack', 0, -0.197 + 0.068 * b, hit ? -1.55 + 2.37 * v : 0.921, 0, {
        walk: hit ? 2.18 * v : 0,
        right: hit ? 0 : -126 * (1 - v),
        turn: hit ? 0 : 48 * v,
        nod: hit ? 23 - 38 * b - 19 * ease(u, 0.711, 0.998) : 22 - 37 * v,
      });
      aim(
        0,
        hit ? 1.806 : 1.846,
        hit ? 0.74 * v : 0.941,
        hit ? 2.591 - 0.484 * v : 2.371,
        hit ? 7 : -22 + 11 * v,
        hit ? 4 : 18
      );
      break;
    }
    case 'r-fast':
      highway(7 * t);
      sunday(0, 0.04, 0, 7 * t);
      put('curtain', -2.12, 1.697, 1.717, 0, 1, 8 * sin(9 * t), 25 + 8 * sin(6 * t));
      aim(-0.711 + v * 0.508, 2.084, 1.541, 4.872 - 1.083 * v, -32, 4);
      break;
  }
}

function photograph({ s, t, u, v, put, aim, actor, sunday, highway, cord }: SetUp) {
  if (s.art === 'r-portrait' && u < 0.388) {
    s.establish(56 - 11 * u, 17 + 24 * u, 35);
    return;
  }
  switch (s.art) {
    case 'r-portrait':
      highway();
      sunday(-8 + 10 * u, 0.046, -1.284, 10 * u);
      s.put(localModelId('rustborn', true, 'camera'), 0, 0, 2.776, 180, 0.256);
      if (!s.reduced && u > 0.637 && u < 0.687) s.fx('flash', 0, 1.46, 2.207, 0.516, 0.818);
      aim(0.123, 1.532, 1.244, 3.864, -18 + 12 * v, 8);
      break;
    case 'r-hitch':
      highway();
      roadVehicle(s, 'tow', 7.947, 0, 0);
      s.put(localModelId('rustborn', true, 'horizon'), 0, 0, 0, 0, 0.525);
      cord([2.987, 1.021, 0], [4.084, 0.425, 0], 0.129, steel);
      actor('coil', 4.613, 0, 0.816, -168, { right: [4.096, 1.514 - 0.574 * v, 0.165], nod: 15 + 16 * v });
      put('hook', 4.091, 1.375 - 0.703 * v, 0, 0, 1.443, 0, 15 - 12 * v);
      cord([4.317, 2.038, 0], [4.091, 1.794 - 0.703 * v, 0]);
      aim(4.294, 1.042, 0.193, 4.735 - 2.47 * v, 41, 3);
      break;
    case 'r-level':
      highway(4 * t);
      sunday(0, 0.045, -2, 4 * t);
      s.put(localModelId('rustborn', true, 'horizon'), -2.043 + 2.043 * v, 0.04, 0.927, 0, 0.525);
      aim(2.007, 0.559, 0.083, 4.312, -48, 2);
      break;
    case 'r-canvas':
      highway(4 * t);
      s.put(localModelId('rustborn', true, 'horizon'), 0, 0.039, 0, -179 * v, 0.525);
      aim(0.544, 3.431 - 0.83 * v, 0, 8.33 - 4.064 * v, -8 + 18 * v, 10);
      break;
    case 'r-slow':
      highway(4 * t);
      s.put(localModelId('rustborn', true, 'horizon'), 5.091, 0.038, 1.341, 180, 0.525);
      sunday(1.941 - 5.782 * u * u, 0.039, -2.207, 4 * t - 5.782 * u * u);
      aim(0.667 - 2 * v, 1.475, -1.821, 8.307, -18 + 18 * v, 9);
      break;
  }
}

function survey({ s, t, u, v, put, box, aim, actor, sunday, highway, water, cord, counter, garden, site }: SetUp) {
  switch (s.art) {
    case '27':
    case 'r-pencil':
    case 'r-kite':
    case 'r-plot':
    case 'r-trace':
    case 'r-three': {
      put('interior');
      put('chart', 0, 0.059);
      if (s.art === 'r-pencil' || s.art === 'r-trace') {
        // The mechanical chart, old brass collar and stylus are the
        // chapter objective. Scroll the tracing strip beneath the nib.
        site('floorChart', 0, -0.455, -0.123, 0, 0.308);
      } else {
        // Keep the blank square visible before Jack completes the outline.
        if (s.art === 'r-three') s.put(localModelId('aurelia', false, 'surveyPins'), 0.045, 0.092, 0.007, 0, 0.142);
        else s.put(localModelId('aurelia', false, 'soilTrace'), -0.186, 0.089, -0.362, 11, 0.151);
      }
      if (s.art === '27') {
        const edge = -0.713 + 1.557 * v;
        actor('jack', edge + 0.469, -0.582, -1.129, -4, {
          nod: 31,
          left: [edge, 0.411, -0.59],
          right: [edge + 1.092, 0.347, -0.727],
        });
        box((edge + 1.3) / 2, 0.133, 0, 1.346 - edge, 0.05, 1.791, teal);
        put('spool', edge, 0.297, 0, 0, 1, 0, -507 * v);
        aim(-0.319 + 0.483 * v, 0.623 - 0.421 * v, 0, 3.317 - 0.411 * v, -14 + 23 * v, 33 + 14 * v);
      } else if (s.art === 'r-three') {
        for (let j = -1; j <= 1; j++) {
          const fall = 1 - ease(u, 0.263 * (j + 1), 0.263 * (j + 1) + 0.23);
          put('ring', 0.657 * j, 0.113, 0.271 * j, 0, 0.429);
          put('pen', 0.657 * j, 0.123 + 0.594 * fall, 0.271 * j, 0, 1.341, 0, -14 * j);
        }
        aim(0, 0.163, 0, 2.931 - 0.494 * v, -11, 79);
      } else if (s.art === 'r-pencil' || s.art === 'r-trace') {
        const still = s.art === 'r-trace';
        s.night(still ? 0.11 : 0.583);
        const x = -0.827 + 1.652 * u;
        const travel = still ? 0 : 0.048 * sin(x * 41);
        const trace = (f: number) => (still ? 0.216 : 0.216 + 0.048 * sin(f * 41) - travel);
        for (let j = 0; j < 22; j++) {
          const a = -j * 0.053,
            b = a - 0.054;
          cord([a, 0.109, trace(x + a)], [b, 0.109, trace(x + b)], 0.014, coal);
          if (still)
            cord(
              [a, 0.109, -0.173 * bump(a - x, -0.24, 0.21)],
              [b, 0.109, -0.173 * bump(b - x, -0.24, 0.21)],
              0.013,
              coal
            );
        }
        const shake = still ? 0 : 0.015 * sin(t * 9);
        aim(-0.123, 0.237 + shake, 0.209, 0.914 + 0.358 * v, 57 - 30 * v, 15);
      } else {
        const draw = s.art === 'r-kite';
        for (const d of sides) box(0.047, 0.107, 0.363 * d, 0.717, 0.017, 0.023, coal);
        box(0.404, 0.107, 0, 0.023, 0.017, 0.734, coal);
        box(-0.318, 0.107, draw ? 0.362 * (1 - v) : 0, 0.021, 0.017, draw ? 0.725 * v + 0.001 : 0.725, coal);
        put('pen', -0.319, 0.132, draw ? 0.363 - 0.725 * v : 0.078, 0, 1.962, 0, draw ? -19 : -72);
        if (draw) put('redHand', -0.258, 0.285, 0.362 - 0.725 * v, -89, 0.782, 15, 36);
        aim(
          draw ? -0.083 : -0.342,
          0.101,
          0.046,
          draw ? 1.753 - 0.278 * v : 1.011 - 0.296 * v,
          draw ? -13 : 28,
          draw ? 59 : 31
        );
      }
      break;
    }
    case 'r-rattle':
    case 'r-still': {
      counter();
      const jump = s.art === 'r-rattle';
      for (let i = -2; i <= 2; i++) {
        const a = jump ? Math.max(0, sin((t - 0.33 - 0.087 * i) * 4)) ** 2 : 0;
        put('plate', 0.522 * i, 1.014);
        put('cup', 0.522 * i, 1.064 + 0.167 * a, 0, 0, 1, 0, 11 * a);
        if (a > 0.17) s.fx('spray', 0.522 * i, 1.247 + 0.167 * a, 0, 0.099, 0.632 * a, 0.032, 0.194, 0, i + 4);
      }
      box(0.183, 1.071, 0.169, 0.246, 0.017, 0.039, steel, 0, 16);
      aim(
        jump ? -1.003 + 1.411 * v : 0.044,
        1.198,
        0.018,
        jump ? 1.765 : 0.781 - 0.122 * v,
        jump ? 51 : 17 - 25 * v,
        jump ? 7 : 19
      );
      break;
    }
    case 'r-auction':
      highway(t * 5);
      sunday(2 + 3 * v, 0.051, 2, t * 5);
      for (let i = -1; i <= 1; i++) {
        const x = -6 + 3 * i + 4 * v,
          z = 2.297 * i;
        roadVehicle(s, 'suv', x, 0.037, z, 0, 0.742);
        box(x, 1.919, z, 1.226, 0.39, 0.227, gold, 0.446);
      }
      aim(0, 1, 0, 16.431, 27 - 12 * v, 48 + 12 * v);
      break;
    case 'r-missing':
      garden(0.79 + 3.8 * v);
      s.fx('dust', 0, 0.745 + 3.79 * v, 0, 2.381, 0.669, 0.113, -1.773, -0.07, 34);
      for (const d of sides) s.fx('dust', d * 2.128, 0.714 + 3.8 * v, 0.847, 0.689, 0.61, 0.074, -1.811, 0, d + 3);
      aim(0, 1.427 + 3.34 * v, 0, 7.648, 23 - 9 * v, 6 - 18 * v);
      break;
    case 'r-terraces':
      box(-5.777, 2, 0, 11.371, 4, 12, wood);
      for (const d of sides) {
        box(-5.77, 4.036, 5 * d, 10, 0.05, 0.191, white);
        box(-5.77 + 5 * d, 4.036, 0, 0.191, 0.05, 10, white);
      }
      roadVehicle(s, 'sunday', -5.77 + 3.12 * sin(u * PI), 4.06, 3.12 * cos(u * PI), u * 180, 0.571);
      site('fishScale', 5.011, 0, -3.622, 0, 0.49);
      roadVehicle(s, 'school', 8 - 6 * v, 0.05, 0, 180, 0.608);
      aim(-1 + 3 * v, 2, 0, 20.644, -9, 59 + 9 * v);
      break;
    case '28':
    case 'r-fare':
    case 'r-list': {
      counter();
      const flip = s.art === 'r-list',
        fare = s.art === 'r-fare';
      const x = flip ? 0 : fare ? 0.147 : 0.045 * sin(7 * t),
        y = flip ? 0.792 + 0.29 * sin(u * PI) : fare ? 0.972 + 0.05 * v : 0.789 + 0.009 * sin(12 * t);
      const hover = 0.795 + 0.012 * cos(t * 3);
      s.put('auFilm_juneHull', 0, hover - 0.08, -0.852, 0, 0.526);
      s.put(
        'auFilm_juneHead',
        0,
        hover + 0.877,
        -0.852,
        fare ? 27 * v : 6 * sin(t * 1.22),
        0.526,
        fare ? -7 * v : 14,
        3 * sin(2 * t)
      );
      s.put('auFilm_pencil', x, y, -0.852);
      put('serving', -0.572, 1.001, -0.134);
      put('paper', 0.129, 1.022 + (flip ? 0.395 * sin(u * PI) : 0), -0.199, 0, 1, -90 + (flip ? 180 * v : 0));
      if (flip) aim(0.121, 1.206, -0.224, 1.249 - 0.134 * v, -23, 39);
      else
        aim(
          0,
          fare ? 1.622 : 1.565 - 0.258 * v,
          -0.561,
          fare ? 1.963 : 3.287 - 1.251 * v,
          12 - 28 * v,
          fare ? 24 : 12 + 14 * v
        );
      break;
    }
    case 'r-turns': {
      water();
      put('ring', 0, 0.501, 0, 0, 8.27);
      put('ring', 0, 0.425, 0, 0, 9.069);
      for (let j = 0; j < 12; j++) {
        const a = (j * PI) / 6;
        box(4.37 * sin(a), 0.466, 4.37 * cos(a), 0.389, 0.11, 0.367, gold, 0.208, a / rad);
      }
      const height = 1.11 + 4.51 * v;
      s.put('skyGardenTerrace', 0, height, 0, 17, 1.335);
      s.put('skybridgeTwin', -0.384, height + 1.456, -0.261, 16, 0.269);
      s.put('roadsideGuardrail', 0.176, height + 0.724, 1.614, 17, 1.137);
      s.fx('steam', 0, 0.42, 0, 3.173, 0.674, 0.03, 1.067, 0.13);
      s.fx('beam', 0, 0.521, 0, 0.418, 0.673, 0, 0.438 + 4.51 * v, 0);

      for (let i = 0; i < 40; i++) {
        const a = (i * PI) / 20;
        box(5.443 * sin(a), 0.612, 5.443 * cos(a), 0.234, 0.389, 0.276, white, ease(u, i * 0.018, i * 0.018 + 0.13));
      }
      aim(0, 2.848 + 3.311 * v, 0, 15.163 + 3.344 * v, -27 + 33 * v, 24 - 8 * v);
      break;
    }
  }
}

function toll({ s, t, u, v, put, box, aim, actor, sunday, water, home, counter }: SetUp) {
  switch (s.art) {
    case 'r-vote': {
      counter();
      put('radio', -0.566, 1.02, 0.041);
      const salute = ease(u, 0.099, 0.377);
      actor('jack', 0.192, 0.054 + 0.086 * abs(sin(t * 7)), -1.142, 5, {
        left: -145 * salute,
        right: -153 * salute,
        spread: 13,
        nod: -18,
      });
      box(-0.679, 1.23, 0.141, 0.082, 0.077, 0.027, cyan, 0.892 * salute);
      aim(0.014, 1.562, -0.467, 3.014 + v * 0.416, 17, -5);
      break;
    }
    case 'r-freight':
      box(0, 1.62, 0, 5.34, 2, 0.14, sea, 0.241);
      for (let j = -2; j <= 2; j++) {
        box(j, 1.622, 0.083, 0.929, 0.875, 0.039, coal);
        if (j === 1) put('fragile', j, 1.585, 0.188, 0, 1.427);
        else if (j) put('parcel', j, 1.35, 0.34, 0, 1.239);
      }
      sunday(0, 1.385, 0.294, 0, 0.129);
      box(0, 1.135, 0.148, 0.899, 0.064, 0.051, red, 0.92 * v);
      aim(-1.171 + v * 1.43, 1.525, 0.226, 3.7 - 1.82 * v, 31 - 14 * v, 4);
      break;
    case 'r-charter':
    case 'r-price': {
      const coin = s.art === 'r-price';
      counter(false);
      put('paper', 0, 1.015, 0, 0, 1.561, -90);
      put('coin', -0.121, 1.039, 0.184, 0, 0.664, -90);
      if (coin) put('coin', 0.179 - 0.081 * v, 1.058 + 0.189 * (1 - v), 0.089, 0, 0.98, -90 * v, 372 * v);
      else {
        put('paper', 0.103 + 0.392 * v, 1.051, 0.037, 0, 1.304, -89);
        put('goldHand', 0.291 + 0.392 * v, 1.107, 0.129, -105, 0.824, 19);
      }
      aim(0.027, 1.102, 0.099, coin ? 0.932 - 0.284 * v : 1.539 - 0.294 * v, 16, 49 + 12 * v);
      break;
    }
    case 'r-five':
      water();
      home('office', 0, 0.21, 0, 0, 0.432);
      for (let i = 0; i < 5; i++) {
        const angle = 72 * i,
          a = angle * rad;
        const r = 11 - 2 * ease(u, 0.093 * i, 0.48 + 0.093 * i);
        for (let j = 0; j < 11; j++) {
          const along = 1.536 + j * 0.979;
          s.put('bridge_span_solid', along * sin(a), 0.221, along * cos(a), angle, 0.445);
        }
        box(
          9 * sin(a),
          0.462,
          9 * cos(a),
          1.856,
          0.057,
          1.984,
          gold,
          0.58 * ease(u, 0.347 + i * 0.11, 0.467 + i * 0.11),
          angle
        );
        roadVehicle(s, 'pickup', r * sin(a), 0.498, r * cos(a), angle + 90, 0.553, 0, 0, 11 - r);
      }
      aim(0, 0.173, 0, 34.455 - 3.031 * v, 13 - 8 * v, 82, 45);
      break;
    case 'r-proof':
      home('office', 0, 0, -6, 0, 0.584);
      actor('coil', 0, 0.069, -0.834 + 2.511 * u, 6, {
        walk: 2.511 * u,
        left: [-0.526, 1.427 + 0.069 * sin(4 * t), -0.156 + 2.511 * u],
        nod: -9 * v,
      });
      put('paper', -0.421, 1.62 + 0.069 * sin(4 * t), -0.094 + 2.511 * u, 0, 1, 0, -6 + 4 * sin(t * 4));
      aim(-0.112, 1.281, -0.813 + 2.56 * u, 3.355 - 0.902 * v, -15, 9);
      break;
    case 'r-brick':
    case 'r-answer': {
      const answer = s.art === 'r-answer';
      s.night(0.72);
      s.put(localModelId('rustborn', false, 'streetPress'), -1.924, -0.614, -1.102, 0, 0.462);
      // The brick and white switch are part of the actual five-lane
      // street press. Follow the cable upward to its lamp.
      s.fx('glow', 0.021, 1.885, 0.194, 0.147, 0.719 + 0.111 * sin(4 * t));
      for (let j = -8; j <= 8; j++) {
        const y = 3.017 + 0.629 * sin(j * 0.54);
        s.put('spSandstoneOutcrop', j * 1.968, y - 3.228, -11.021, 4 * j, 2.294);
        s.put('streetLamp', j * 1.968, y - 0.616, -9.511, 0, 0.863);
        if (answer)
          s.fx(
            'glow',
            j * 1.968,
            y + 1.048,
            -9.334,
            0.34,
            0.933 * ease(u, 0.053 * (j + 8), 0.053 * (j + 8) + 0.091),
            0,
            0,
            0,
            j + 8
          );
      }
      if (answer) aim(-3 + 6 * v, 2.851, -7.376, 12.35, 5, 6);
      else aim(0.021, 0.842 + 0.417 * v, 0.047, 1.434 + 0.974 * v, -23 + 9 * v, 14 - 5 * v);
      break;
    }
  }
}

function axle({ worker, drive, s, t, u, v, postal, box, put, aim, actor, roadHouse, highway, sunday }: SetUp) {
  switch (s.art) {
    case 'r-renumber':
      if (u < 0.274) {
        s.establish(59 - 19 * u, 29 - 38 * u, 34);
        break;
      }
      highway(3 * t);
      roadHouse(0, 0, -0.339);
      roadHouse(-11 + 15 * v, 0, -4.199);
      postal(0, 0.029, 2.07, 133 - 77 * v, 1);
      put('coin', 0.424, 1.031, 1.729, 0, 1, -11, 121 * t);
      aim(0, 1.37, 1.928, 3.79 + v * 4.194, 38 - 26 * v, 14);
      break;
    case 'r-wages':
      roadHouse(0, 0.217, -0.775, 0.536);
      put('parcel', 0.372, 0.329, 2.201, 11, 1.33);
      box(0.362, 0.162, 2.201, 1, 0.324, 0.729, wood);
      put('rubber', 0, 0.931, 0.993 + 0.69 * v, 0, 1.865, 0, 21 * v);
      for (let j = -1; j <= 1; j++)
        worker(
          'broker',
          j * 1.187,
          0,
          1.036 + 0.477 * v + 1.122 * (1 - abs(j)),
          -76 * j + 180 * (1 - abs(j)) + 9 * sin(t * 2 + j),
          0.633
        );
      aim(0.111, 1.022, 1.341, 4.651 - 0.835 * v, -24, 15);
      break;
    case 'r-sugar':
      put('arch');
      put('door', -0.674, 0, 0, -92);
      s.put('stoveAndFuelCans', 0.006, 0.032, -0.471, 0, 0.619);
      box(0, 0.242, 0, 0.968, 0.471, 0.968, iron);
      put('pan', 0, 0.48);
      s.fx('steam', 0, 0.621, 0, 0.231, 0.797, 0.041, 0.747, 0);
      for (let j = 0; j < 7; j++)
        put(
          'hawser',
          0.812 + 0.123 * j + 0.02 * sin(9 * t),
          0.443 - 0.047 * j + 0.076 * sin(t * 9 - j * 0.5),
          0.481,
          j % 2 ? 78 : 0,
          0.136
        );
      aim(0.89 - 0.596 * v, 0.426, 0.333, 2.215, -26, 9);
      break;
    case 'r-gone':
      put('garage');
      s.put(localModelId('rustborn', true, 'emptyLift'), 0, 0, -2.63, 0, 0.48);
      actor('jack', -1.966 + 0.866 * v, 0.03, 2.7 - 2.484 * v, 155, { walk: 2.61 * v, turn: -37 * v });
      put('table', 1.345, 0, -1.004);
      put('spool', 1.356, 1.212, -0.996, 89);
      aim(-0.38 + 0.47 * v, 1.489, 0.896, 6.631, -19, 9);
      break;
    case 'r-sheet':
      put('garage');
      s.put(localModelId('rustborn', true, 'emptyLift'), 0, 0, -2.63, 0, 0.48);
      put('table');
      put('spool', 0, 1.202, 0);
      s.fx('glow', 0, 1.211, -0.883, 0.178, 0.661);
      aim(0, 1.208, 0, 1.884 - 0.631 * v, 17 - 17 * v, 8 - 8 * v, 32);
      break;
    case '29':
    case 'r-class':
    case 'r-locker': {
      put('aisle');
      for (let j = -3; j <= 3; j++)
        for (const d of sides)
          s.put(
            j % 2 ? 'alleyRepairYard' : 'worksTireStop',
            6.918 * d,
            0,
            j * 5.019 + ((3 * t) % 5.019),
            -d * 90,
            1.94
          );
      if (s.art === 'r-class') {
        aim(0, 1.127, -2.889, 3.891 - 1.66 * v, -8 + 14 * v, 6, 52);
      } else {
        const point = s.art === 'r-locker';
        const steer = point ? 0 : sin(2.41 * t);
        const grip = (d: number): Vec => [
          d * 0.38 * cos(steer * 29 * rad),
          0.935 + 0.352 * d * sin(steer * 29 * rad),
          0.687 - 0.142 * d * sin(steer * 29 * rad),
        ];
        actor('coil', 0, -0.271, 0.084, 1, {
          seat: -82,
          right: grip(1),
          left: point ? [-0.383 - 0.726 * v, 0.934 + 0.33 * v, 0.687 - 0.71 * v] : grip(-1),
          nod: 11,
          turn: point ? -51 * v : 13 * sin(t * 1.29),
          bare: true,
        });
        put('steering', 0, 0.935, 0.691, 0, 1, -22, 29 * steer);
        box(0, 0.555, 1.045, 3.943, 0.913, 0.584, teal);
        put('locker', -1.509, 0.06, -0.345);
        aim(
          point ? -0.093 - 1.11 * v : 0,
          1.269,
          0.129,
          point ? 2.946 : 3.017 - 1.231 * v,
          point ? -9 : 19 - 32 * v,
          7
        );
      }
      break;
    }
    case 'r-u-turn': {
      highway();
      const a = PI * u;
      drive(true, 4.512 * sin(a), 0.051, 4.512 * cos(a), 180 * u, 0.711, 4.512 * a);
      for (let j = -1; j <= 1; j++) {
        const b = a + 1.248 + 0.312 * j;
        roadVehicle(s, 'tractor', 4.519 * sin(b), 0.059, 4.519 * cos(b), b / rad, 0.925);
      }
      aim(2, 1.37, 0, 15.545, 26 - 28 * v, 44);
      break;
    }
    case 'r-fit':
      put('aisle');
      put('locker');
      s.put(localModelId('rustborn', false, 'measure'), -0.291, 1.042, -0.187, 0, 0.242, -90);
      put('axle', 0, 1.002, 0.017, 0, 1, -90);
      box(0, 0.172, 0, 0.689, 0.061, 0.599, white);
      for (const d of sides) box(0, 1.011 + 0.791 * d, -0.137, 0.583, 0.037, 0.063, white);
      aim(0, 0.799 + 0.541 * v, 0.198, 3.204 - 1.341 * v, 9, 7);
      break;
    case 'r-maker':
      put('aisle');
      s.put(localModelId('rustborn', false, 'rollCall'), -0.481, 0, -2.19, 0, 0.287);
      put('axle', 0, 1.314, 0, 74 * (1 - v));
      for (const d of sides)
        put(
          'redHand',
          d * (0.357 * sin(74 * (1 - v) * rad) + 0.083 * cos(74 * (1 - v) * rad)),
          1.333,
          d * (0.357 * cos(74 * (1 - v) * rad) - 0.083 * sin(74 * (1 - v) * rad)),
          -d * 117,
          0.941,
          -18,
          16 * v
        );
      aim(0, 1.314, 0.599, 1.91 - 1.11 * v, -6, 13 - 11 * v);
      break;
    case 'r-carry': {
      const x = -1.77 + 2.663 * u;
      sunday(2.482, 0, -3.351);
      const lift = 0.05 * abs(sin(x * 5.86));
      actor('jack', x, 0, 0, 63, {
        walk: x,
        right: [x + 1.064, 1.621 + lift, -0.139],
        left: [x + 0.743, 1.197 + lift, 0.719],
        nod: 26,
      });
      actor('coil', x + 0.386, 0.907 + lift, 0.948, -27, {
        bare: true,
        nod: 37,
        turn: 19,
        seat: 44,
        pitch: -53,
        right: -18,
        left: -11,
      });
      aim(x + 0.57, 1.451, 0.197, 3.781 + 0.468 * v, -61 + 14 * v, 12);
      break;
    }
  }
}

function canyon({ drive, s, t, u, v, box, put, aim, actor, highway, sunday, cord, site }: SetUp) {
  switch (s.art) {
    case 'r-mine': {
      s.night(0.476);
      s.put('mineHeadframe', 0, 0, -4.751, 0, 1.636);
      for (const d of sides) s.put('spSandstoneOutcrop', d * 4.39, 0.073, -3.494, d * 14, 3.107);
      s.fx('mist', 0, 0.081, -2.114, 1.292, 0.347, 0, 0.091, 0.329, 12);
      box(0, 0.048, 0, 1.584, 0.093, 1.459, gold);
      const lower = ease(u, 0.122, 0.759);
      mantis(s, 0, 0.076, -1.55, 0, 1, { reach: 1, nod: lower });
      s.put('zFilm_case', 0, 0.815 - 0.719 * lower, 0);
      aim(0, 0.813 - 0.256 * v, -0.412, 4.291 - 1.324 * v, -41 + 17 * v, 13);
      break;
    }
    case 'r-passenger': {
      roadVehicle(s, 'pickup');
      const y = 1.712 - 0.451 * v,
        z = 1.921 - 1.416 * v;
      s.put('zFilm_case', 0.394, y, z, 0, 0.759);
      for (const d of sides) put('redHand', 0.394 + 0.288 * d, y + 0.108, z + 0.059, 180 + 38 * d, 0.972, 12);
      s.fx('glow', 0.394, y + 0.14, z + 0.31, 0.17, 0.61 * ease(u, 0.623, 0.921));
      aim(0.394, 1.842 - 0.441 * v, z, 1.491 - 0.271 * v, 9, 18);
      break;
    }
    case 'r-climb':
      escarpment(s, 0, -7);
      put('pavement', 0, 2.61, 0, 0, 1, 0, 8);
      drive(false, -6 + 11 * u, 2.655 + (-6 + 11 * u) * Math.tan(8 * rad), 2.232, 0, 1, 11 * u, 8);
      s.put('zFilm_case', -5.785 + 11 * u, 3.952 + (-6 + 11 * u) * Math.tan(8 * rad), 2.732, 0, 0.759, 0, 8);
      drive(true, 6 - 12 * u, 2.655 + (6 - 12 * u) * Math.tan(8 * rad), -2.31, 180, 0.788, 12 * u, -8);
      aim(-1 + 2 * v, 3.945, 0, 12.671, 47 - 28 * v, 17);
      break;
    case 'r-wrecks':
    case 'r-last-one': {
      const last = s.art === 'r-last-one',
        lift = last ? 3.644 * ease(u, 0.051, 0.711) : 0;
      highway();
      escarpment(s, 0, -7);
      roadVehicle(s, 'tow', 4.821, 0.04, -1.97);
      if (!last) for (const d of sides) roadVehicle(s, 'wreck', d * 2.81, 0.04, d * 0.954 + 1.593, d * 41);
      roadVehicle(s, 'wreck', 0.893, 0.061 + lift, 1.144, 5 - 13 * v, 1, 0, 8 * sin(t * 2.133));
      if (last) {
        put('bridle', 0.893, 1.619 + lift, 1.144, 5 - 13 * v, 1, 0, 8 * sin(t * 2.133));
        cord([1.06, 4.597, -1.936], [1.051, 6.623, 1.134], 0.221, yellow);
        cord([1.051, 6.623, 1.134], [0.893, 2.492 + lift, 1.144], 0.074, steel);
        const passing = 7.107 * ease(u, 0.404, 0.998);
        drive(true, -6.71 + passing, 0.056, 1.39, 0, 0.574, passing);
        aim(0.592, 1.334 + 1.724 * v, 0, 9.314, -14, -5);
      } else {
        drive(false, -6.79 + 2.377 * v, 0.052, 1.466, 0, 1, 2.377 * v);
        s.put('zFilm_case', -6.395 + 2.377 * v, 1.313, 1.966, 0, 0.759);
        aim(0.44, 1.405, 0.359, 10.179 - 3.016 * v, 39, 22);
      }
      break;
    }
    case 'r-bell-rope':
    case 'z-tractor-bell': {
      const ring = s.art === 'z-tractor-bell';
      const a = ring ? schoolSwing(s) : sin(t * 2.597) * 0.763;
      put('aisle');
      s.put(localModelId('rustborn', false, 'rollCall'), 0, 0.128, -6.551, 0, 0.272);
      put('bell', 0, 2.896, 0, 0, 1, 0, a / rad);
      const x = 0.713 * sin(a),
        y = 2.896 - 0.713 * cos(a);
      cord([x, y, 0.034], [2.011 * sin(a), 0.774 + 0.639 * abs(sin(a)), 0.345], 0.058, white);
      if (ring) {
        const graspHeight = 1.526 + 0.314 * abs(sin(a));
        const f = (y - graspHeight) / (y - 0.774 - 0.639 * abs(sin(a)));
        put('claw', x + f * (2.011 * sin(a) - x), graspHeight, 0.034 + 0.311 * f, 180, 1.104, -52);
        s.fx('rain', x, y, 0.045, 0.108, 0.242, 0, -0.627, 0, 11);
        aim(0, 2.216, 0, 2.196, -12 + 19 * v, -31);
      } else aim(0, 2.093, 0, 2.992 - 0.498 * v, 19 - 33 * v, -9);
      break;
    }
    case 'r-surge':
      highway();
      s.water(0, 0.237, -7.66 + 4.984 * v, 34, 12.913, 0, 0.984);
      s.fx('spray', 0, 0.338, -1.27 + 4.984 * v, 2.333, 0.879, 0.12, 0.506, 1.163, 14);
      s.fx('mist', -3.417, 0.239, -1.21 + 4.984 * v, 2.024, 0.84, 0.159, 0.141, 1.777, 16);
      site('tools', -0.586, 0.359, -1.46 + 4.822 * v, 7 * t, 0.53);
      aim(0, 0.25, 0, 10.489, 23, 62);
      break;
    case 'r-transfer': {
      highway(4 * t);
      roadVehicle(s, 'pickup', 0, 0.059, -1.64, 0, 1, 0, 0, 4 * t);
      const along = ease(u, 0, 0.422),
        pass = ease(u, 0.231, 0.928),
        meet = ease(u, 0.286, 0.502);
      s.water(0, 0.081, 6.159, 38, 12.056, 0, 0.392);
      roadVehicle(s, 'skimmer', -2.286 + 2.318 * along, 0, 3.107);
      s.fx('spray', -2.317 + 2.212 * along, 0.024, 4.83, 0.719, 0.62, -2.173, 0.154, 0.238);
      s.fx('trail', -2.267 + 2.317 * along, 1.053, 4.872, 0.128, 0.918, -3.187, 0.053, 0, 6);
      const height = 1.32 + 0.33 * pass + 0.389 * sin(pass * PI),
        z = -1.137 + 2.69 * pass;
      s.put('zFilm_case', 0.393, height, z, 0, 0.759);
      // Jack leans out as the skimmer draws level. Its retrieval grip
      // takes the load at the sill before his hand returns to the cab.
      const release = ease(u, 0.537, 0.689);
      actor('jack', -0.587, 0.625, -1.232 + 0.152 * sin(pass * PI), 8, {
        right: [0.262 - 0.16 * release, 1.496 + 0.379 * sin(pass * PI), Math.min(z - 0.279, -0.306) - 0.51 * release],
        left: [-1.249, 1.765, -0.692],
        nod: 21,
        seat: -77,
        scale: 0.794,
      });
      const reach = 1.912 - (1.912 - z - 0.283) * meet;
      const grasp = height + 0.129 + 0.422 * (1 - meet);
      put('receiver', 0.394, grasp, reach, 180, 1);
      cord([0.327, 1.879, 3.08], [0.394, grasp, reach + 0.191], 0.105, gold);
      aim(0.034, 1.749, 0.61, 7.134, -34 + 21 * v, 52);
      break;
    }
    case '30':
      s.water(0, 0.307, 0, 46, 38, 0, 0.49);
      roadVehicle(s, 'skimmer', 0, 0.041, 0);
      // A close view of the polished fairing catches the diner in motion.
      put('reflection', -0.201, 1.139, 2.116);
      sunday(-0.644 + 0.824 * v, 0.912, 2.176, t * 3, 0.112);
      s.fx('spray', -1.723, 0.374, 2.511, 0.832, 0.844, -2.601, 0.267, 0.171, 56);
      s.fx('trail', -1.298, 1.613, 2.021, 0.062, 0.552, 1.584, 0, 0, 7);
      aim(-0.496 + 0.537 * v, 1.125, 2.272, 3.741 - 2.629 * v, -26 + 29 * v, 4);
      break;
    case 'r-curtains':
      roadVehicle(s, 'skimmer', 0.242 * sin(t), 0.12, -2.813);
      put('reflection', 0.242 * sin(t), 1.325, -0.697, 0, 1.368);
      s.water(0, 0.21, -4.89, 28, 8.467, 0, 0.29);
      s.fx('spray', -0.219, 0.24, -0.36, 0.723, 0.591, -0.87, 0.187, 0.04);
      for (const d of sides) put('curtain', 1.02 * d, 0.903, 0.178, 0, 1.149, -23 + 12 * sin(5 * t), 13 * d);
      box(0, 0.806, 0.313, 3, 0.16, 1.047, teal);
      put('cup', -0.39, 0.898, 0.435, 0, 1, 0, 4 * sin(t * 12));
      aim(-0.091, 1.29, 0.314, 2.523 + 0.346 * v, 9 - 16 * v, 4);
      break;
  }
}

function schoolSwing(s: StoryStage) {
  const beats = schoolBellTimes(s.tractors);
  if (s.reduced) return beats.length ? 0.137 : 0;
  let angle = 0;
  for (let i = 0; i < beats.length; i++) {
    const age = s.time - beats[i] / 1000;
    angle += (i % 2 ? -1 : 1) * (0.546 * bump(age, 0, 0.401) - 0.128 * bump(age, 0.461, 0.314));
  }
  return angle;
}

function landing(stage: SetUp) {
  const { worker, s, t, v, u, put, box, aim, actor, counter, sunday, cord } = stage;
  switch (s.art) {
    case 'z-mine-water':
      roadVehicle(s, 'school');
      for (let j = 1; j <= 4; j++) {
        const x = 0.779 * j,
          y = 2.687 + 0.024 * sin(t * 3 + j);
        put('minerHead', x, y, 1.525, 8 * sin(t + j), 0.792);
        put('miner', x, y - 1.092, 1.424, 0, 0.792);
        put('socket', x, y - 0.09, 1.516, 0, 0.767);
        s.fx('glow', x, y + 0.319, 1.838, 0.126, 0.646);
      }
      s.water(2.91, 0.081, 2.451, 1.339 + 3.214 * v, 1.563, 0, 0.17);
      s.fx('rain', 2.919, 1.581, 1.669, 0.473, 0.897, 0.051, -1.459, 0.382, 30);
      s.fx('spray', 2.933, 0.108, 2.048, 0.529, 0.748, 0.062, 0.391, 0.39, 31);
      s.fx('ripple', 2.911, 0.089, 2.141, 0.617, 0.896);
      aim(2.85, 1.559, 1.627, 5.644 - 1.05 * v, -12, -2);
      break;
    case 'z-serving':
    case 'z-making-room': {
      const close = s.art === 'z-making-room';
      sunday(0, 0.042, 0);
      for (const d of sides) put('hook', -0.698 + 1.153 * d, 2.149, 1.884, 0, 0.387, 0, 6 * sin(2 * t));
      if (close) {
        box(0.13, 0.226, 2.56, 1.028, 0.448, 0.785, steel);
        actor('coil', 0.13, 0.478, 2.56, -19, { bare: true, turn: -25 + 47 * v, nod: -22 + 31 * v, left: -33 });
        aim(-0.017, 2.072, 2.448, 2.041, 41 - 27 * v, 4);
      } else aim(-0.821, 1.845, 0.211, 8.396 - 3.195 * v, 26 - 12 * v, 9);
      break;
    }
    case 'z-absent':
      sunday();
      for (let j = -4; j <= 4; j++) {
        const x = -0.65 + 0.343 * j + (j === 4 ? 0.315 : 0);
        put('sandwich', x, 1.642 + 0.044 * bump(u, (j + 4) * 0.1, 0.081), 1.448, 10 * j);
        put('coin', x, 1.751, 1.302, 0, 0.434);
      }
      aim(-1.84 + 2.756 * v, 1.752, 1.414, 1.677 - 0.583 * v, 43 - 19 * v, 17);
      break;
    case 'z-pie-tin': {
      const flight = ease(u, 0.121, 0.7),
        gap = 1.29 * (1 - ease(u, 0.46, 0.989));
      actor('coil', 0.427, 0.062, -1.003, 0, {
        bare: true,
        left: [0.071, 1.263 + 0.371 * sin(flight * PI) - 0.304 * flight, -0.512 + 0.313 * bump(u, 0.273, 0.193)],
        nod: 11,
      });
      put(
        'pie',
        0.071,
        1.282 + 0.372 * sin(flight * PI) - 0.344 * flight,
        -0.338 + 2.47 * flight,
        415 * flight,
        1,
        26 * flight,
        18 * sin(PI * flight)
      );
      for (const d of sides) s.put('zFilm_panel', (gap + 1.251) * d, 0, 0.524);
      aim(0, 1.417 - 0.42 * flight, 0.475 + 1.682 * flight, 2.292 - 0.895 * flight, -8, 13);
      break;
    }
    case 'z-pickle':
      put('aisle');
      worker(
        'miner',
        0.38,
        0.071,
        -0.538,
        -27,
        1,
        0,
        [-0.138, 1.287 + 0.142 * v, 0.119],
        [0.173, 1.336, -0.208],
        10 * v
      );
      put('radio', 0.156, 1.295, -0.189);
      put('table');
      put('sandwich', -0.309, 1.012, 0.109);
      put('pickle', -0.142, 1.313 + 0.142 * v, 0.169, 18, 1, 0, 26);
      aim(-0.132, 1.315, 0.233, 1.396 - 0.281 * v, 16, 9);
      break;
    case 'z-tractor-bell':
      canyon(stage);
      break;
    case 'z-unspool': {
      roadVehicle(s, 'school', -3.596, 0, -6.124, 0, 0.516);
      put('bell', -3.596, 3.056, -5.937, 0, 0.694, 0, schoolSwing(s) / rad);
      sunday(1.911, 3.009 * v, -3.162, 0, 0.671);
      box(1.881, 3.009 * v - 0.13, -3.162, 5.82, 0.25, 2.646, steel);
      put('reel', -0.641, 1.002, 0, 0, 1.111, 0, 293 * v);
      for (const d of sides) cord([-0.64, 1.002, -0.491], [-0.64 + d * 0.46, 0, -0.491], 0.147, steel);
      const drop = ease(u, 0.481, 0.911);
      s.fx('steam', 0.812, 1.083 * v, -3.262, 1.017, 0.634, 0, 1.213, 0, 9);
      put('hawser', -0.541 + 0.68 * v, 1.01 - 0.726 * drop, 0.468, 0, 1.219, -76 * drop, 313 * u);
      cord([-0.046, 1.562 - 1.254 * drop, 0.483], [1.513, 3.014 * v, -2.108], 0.069);
      aim(-0.247, 1.291 + 1.474 * v, -0.141, 5.471 + 2.877 * v, -19 + 16 * v, 9);
      break;
    }
    case 'z-pan': {
      const hit = s.reduced ? 0 : Math.max(...panTimes.map((at) => bump(s.time, at / 1000, 0.216)));
      counter();
      put('stove', 0, 1.003);
      put('pan', -0.144, 1.116, 0, 0, 1, 0, 0.74 * hit);
      const y = 1.459 - 0.278 * hit;
      put('pliers', -0.076, y, 0.076, 26, 1.27, 0, 33 - 9 * hit);
      const grip = 0.246 * 1.27,
        angle = (33 - 9 * hit) * rad;
      put(
        'tealHand',
        -0.076 + grip * cos(angle) * cos(26 * rad),
        y + grip * sin(angle) + 0.019,
        0.076 - grip * cos(angle) * sin(26 * rad),
        -59,
        0.817,
        13
      );
      if (hit > 0.759) s.fx('sparks', -0.082, 1.18, 0.098, 0.104, 0.852 * hit, -0.08, 0.157, 0.01, 12);
      aim(0.051, 1.367, 0, 1.195 - 0.134 * v, -22 + 15 * v, 29);
      break;
    }
  }
}

function homecoming({ worker, s, t, u, v, put, box, aim, actor, highway, sunday, cord, counter, garden }: SetUp) {
  switch (s.art) {
    case 'z-home-soil':
    case 'z-kite-truck': {
      const school = s.art === 'z-kite-truck',
        x = -5.113 + 5.681 * ease(u, 0, 0.628);
      highway();
      roadVehicle(s, 'pickup', x, 0.042, 0, 0, 1, 0, 0, x + 5.113);
      if (school) roadVehicle(s, 'school', 0.544, 0, -4, 0, 0.71);
      else sunday(1.47, 0.045, -3.409);
      const h = school ? 1.231 * ease(u, 0.594, 1) : 0;
      put('sack', x - 1.27, 1.263 + h, 0.542, 0, 0.752);
      if (school) cord([x - 1.27, 1.727 + h, 0.542], [x - 1.663, 5.111, 0.48]);
      s.fx('dust', x - 1.741, 0.081, 0.313, 0.426, 0.692, -0.96, 0.152, 0.032, 4);
      aim(x - 1.193, 1.613 + 0.711 * h, 0.416, 7.926 - 5.259 * v, 28 - 13 * v, 13 + 6 * v);
      break;
    }
    case 'z-address':
    case 'z-road-name': {
      const reverse = s.art === 'z-road-name';
      counter(false);
      put('sack', 0, 1.006);
      put('paper', 0.111, 1.552 + 0.054 * v, 0.196 + 0.049 * v, reverse ? -17 : 12, 0.474, 14 * v, 19 - 11 * v);
      put('redHand', 0.209, 1.552 + 0.062 * v, 0.202 + 0.052 * v + (reverse ? 0.026 : -0.016), -91, 0.761, 16);
      aim(0.076, 1.547, 0.171, 1.224 - 0.627 * v, reverse ? 22 : -18, 13);
      break;
    }
    case 'z-under-swing':
    case 'z-old-lot': {
      const dig = s.art === 'z-old-lot';
      garden(0.82);
      put('dirtPatch', 0, 0.824, 0.452);
      const y = 0.863 + (dig ? 0.316 * v : 0);
      box(0.059, y, 0.483, 0.319, 0.034, 0.246, steel, 0, 0, 12);
      cord([0.183, y, 0.491], [1.313, 1.883, 0.619], 0.043, wood);
      put('coin', 0, y + 0.074, 0.488, 0, 0.721, -69, 9);
      aim(0, 1.716 - 0.777 * v, 0.246, 5.517 - 3.991 * v, dig ? -24 : 24, dig ? 9 : 33);
      break;
    }
    case 'z-tray':
    case 'z-one-stone': {
      const back = s.art === 'z-one-stone';
      counter();
      put('tray', 0, 1.004);
      const x = back ? 0.351 - 0.351 * v : -0.429 + 0.721 * v,
        y = back ? 1.334 - 0.219 * v : 1.119;
      for (let j = -3; j <= 3; j++) put('stone', 0.157 * j, 1.111, -0.21, 17 * j, 0.674);
      put('stone', x, y, 0.061);
      put('redHand', x + 0.047, y + 0.073, 0.054, -84, 0.719, 22);
      if (back) put('goldHand', x - 0.048, y + 0.058, 0.023, 89, 0.472, 11);
      aim(x, y + 0.037, 0.041, back ? 0.633 - 0.133 * v : 2.12 - 0.888 * v, back ? 13 : -17, back ? 26 : 34);
      break;
    }
    case 'z-half':
    case 'z-hubcap':
    case 'z-water': {
      const half = s.art === 'z-half',
        water = s.art === 'z-water';
      put('aisle');
      put('table');
      // The school uses transplanted pots from Kite for the other
      // windows. The improvised planter at the front stays a hubcap.
      s.put(localModelId('aurelia', false, 'seedTray'), 0.683, 1.01, -0.246, 0, 0.207);
      put('hubcap', 0, 1.048, 0.038);
      put('dirtPatch', 0, 1.125, 0.042, 0, 0.816);
      for (let j = -1; j <= 1; j++) put('potato', 0.163 * j, 1.191, 0.071 + 0.062 * sin(j), -22 * j);
      if (half) {
        put('sack', -0.617, 1.012, 0, 0, 0.619);
        put('redHand', -0.562 + 0.562 * v, 1.51 - 0.218 * v, 0.051, -67, 0.843, 24);
        aim(-0.162, 1.208, 0, 1.716 - 0.284 * v, 8, 68);
      } else if (water) {
        for (let j = -1; j <= 1; j++) {
          const canY = 1.31 + 0.126 * sin(t + j);
          worker(
            'miner',
            0.759 * j,
            0.039,
            -1.06,
            -j * 22,
            0.947,
            0,
            [0.429 * j - 0.141, canY + 0.11, -0.551],
            [0.429 * j + 0.141, canY - 0.022, -0.63],
            -9 * j
          );
          put('can', 0.429 * j, 1.31 + 0.126 * sin(t + j), -0.499, -j * 26, 0.887, 29 + 9 * sin(t + j));
        }
        s.fx('rain', -0.148, 1.334, -0.071, 0.049, 0.61, 0.02, -0.192, 0);
        put('paper', 0.764 - 0.122 * v, 1.161 + 0.289 * v, 0.554, -17, 0.772);
        put('redHand', 0.913 - 0.122 * v, 1.147 + 0.277 * v, 0.606, -90, 0.758, 15);
        aim(0.112, 1.421, -0.183, 3.129 - 0.491 * v, 12, 11);
      } else {
        for (const d of sides) box(d * 1.061, 1.335, 0.623, 0.093, 1.852, 0.099, yellow);
        box(0, 0.957, 0.475, 2.394, 0.142, 0.612, yellow);
        aim(0.033, 1.234, 0, 1.893 - 0.392 * v, 23, 14);
      }
      break;
    }
    case 'z-supper':
    case 'z-open-line': {
      const radio = s.art === 'z-open-line';
      counter();
      actor('coil', 0.087, 0.12, -1.073, -9, {
        bare: true,
        left: radio ? [-0.379, 1.287, -0.264] : [-0.433, 1.703 + 0.076 * sin(t * 2), -0.438],
        nod: 8 + 9 * sin(3 * t),
        turn: -11 + 24 * v,
      });
      if (radio) put('radio', -0.331, 1.013, -0.172);
      else put('potato', -0.433, 1.738 + 0.076 * sin(t * 2), -0.411, 0, 1.522);
      put('plate', 0.441, 1.013, 0.173);
      aim(0, 1.683 - 0.142 * v, -0.599, radio ? 2.262 : 1.631 + v * 0.425, 21 - 29 * v, 8);
      break;
    }
  }
}

// The drivetrain idles on the last digit. Two sets of three knocks are
// sampled from the closing sound cue relative to its own start.
const knocks = [2.645, 2.865, 3.275, 3.97, 4.315, 4.67];
function stationary({ s, t, u, v, postal, put, box, aim, sunday, highway, roadHouse, actor, counter }: SetUp) {
  switch (s.art) {
    case 'z-mileage':
    case 'z-turnover':
    case 'z-turn-off':
    case 'z-still': {
      const turn = s.art === 'z-turn-off' || s.art === 'z-still';
      if (s.art === 'z-still' && u > 0.618) {
        const progress = ease(u, 0.62, 0.81);
        sunday(0, 0, 0, 2 * progress);
        aim(-2.182, 0.587, 1.415, 2.171 - 0.419 * v, 29, 4);
        break;
      }
      counter();
      put('cluster', 0, 1.315, 0);
      const ticker = turn ? ease(u, 0.039, 0.539) : 0;
      for (let i = 0; i < 6; i++) {
        const step = turn ? ease(u, 0.055 * (5 - i), 0.055 * (5 - i) + 0.167) : 0;
        put('gauge', -0.408 + i * 0.159, 1.325, 0.31, 0, 1, -90 + 90 * step + (turn ? 0 : 2 * sin(t * 14 + i)));
      }
      s.put('unit:rustborn:towrig:flywheel', 0.631, 1.318, 0.212, -90, 0.718, turn ? 124 * ticker : 26 * t);
      box(-0.708, 1.311, 0.241, 0.097, 0.159, 0.052, red, u > 0.66 && turn ? 0 : 0.84);
      aim(
        turn ? 0 : 0.485 - 0.332 * v,
        1.314,
        0.361,
        turn ? 1.588 - 0.134 * v : 0.898 + 0.33 * v,
        turn ? 9 - 8 * v : -35 + 12 * v,
        7
      );
      break;
    }
    case 'z-board':
    case 'z-crossing': {
      const near = s.art === 'z-board',
        step = ease(u, 0.614, 0.981);
      highway(5 * t);
      const gap = 1.26 * (1 - ease(u, 0.19, 0.619));
      sunday(near ? -2.961 : -1.11, 0.051, -2.648 - gap, 5 * t);
      roadHouse(0.261, 0.042, 2.735 + gap);
      for (const d of sides) box(0, 0.454, d * (0.634 + gap), 4.116, 0.194, 1.257, d === 1 ? yellow : red);
      actor('jack', 0, 0.564, 1.011 + gap - 1.813 * step, 180, { walk: 2.04 * step });
      if (near) aim(0, 0.742, 0.59 + gap * 0.52 - 1.208 * step, 4.461, -88, 29 + 9 * v);
      else aim(0, 1.343, 0, 11.455 - 1.968 * v, -81, 9);
      break;
    }
    case 'z-post':
    case 'z-mailman': {
      const inside = s.art === 'z-post',
        z = -1.64 + 2.781 * u;
      put('arch');
      put('door', -0.674, 0, 0, -94);
      postal(0, 0.057, z, 5, 0.914, z);
      for (const d of sides)
        for (let j = 0; j < 2; j++) put('parcel', d * 0.285, 0.879 + 0.286 * j, z + 0.427, 3 * d, 0.82);
      put('paper', 0.189 + 0.612 * v, 1.632 - 0.741 * v, z + 0.557, 49 * t, 0.479, -57 * t, 27 * t);
      aim(0, inside ? 1.125 : 0.854, z + 0.161, inside ? 2.596 : 2.91, inside ? 6 : -8, inside ? 12 : -12);
      break;
    }
    case 'z-knock':
    case 'z-knuckles': {
      const fist = s.art === 'z-knuckles';
      const tap = knocks.reduce((n, k) => n + bump(t, k, 0.111), 0);
      if (fist) s.put('campaign_road_sunday', 0, -0.867, -3.331, 180, 1.66);
      else s.put('streetLamp', 0.22, 0, -2.111, 0, 1.061);
      put('arch');
      put('door', -0.674, 0, -tap * 0.026, 1.21 * tap);
      if (fist) {
        put('wrist', -0.271, 0.852, 0.348 - 0.208 * tap, 132, 1.117, -17, 78);
        aim(-0.246, 0.834, 0.104, 1.218 - 0.159 * v, -29, 6);
      } else {
        box(0.275, 0.976, 0.18, 0.47, 0.077, 0.331, wood);
        put('cup', 0.263, 1.022, 0.203, 0, 1, 0, tap * 2);
        if (tap > 0.056) s.fx('ripple', 0.263, 1.224, 0.203, 0.124, tap);
        aim(0.085, 1.312, 0.063, 1.583 - 0.19 * v, 36, 8);
      }
      break;
    }
    case 'z-let-in':
    case 'z-somebody': {
      const jack = s.art === 'z-let-in',
        open = jack ? ease(u, 0.799, 1) : 0;
      put('arch');
      put('door', -0.673, 0, 0.011, -77 * open);
      if (jack) {
        actor('jack', 0, -0.216, -1.34 + 0.811 * v, 0, {
          walk: 0.811 * v,
          nod: 16,
          turn: 13 - 21 * v,
          right: [
            0.728 - 0.222 * ease(u, 0.638, 0.797) + 0.251 * ease(u, 0.87, 0.978),
            0.711 + 0.297 * ease(u, 0.638, 0.813),
            -0.96 + 0.887 * ease(u, 0.16, 0.796) + 0.273 * bump(u, 0.87, 0.063) - 0.232 * ease(u, 0.89, 0.996),
          ],
        });
        box(0, 1.451, -3.012, 4.581, 2.902, 0.13, wood);
        aim(0, 1.281, 0.083, 3.244 - 0.412 * v, -11 + 13 * v, 7);
      } else {
        put('arrival');
        s.put(localModelId('rustborn', false, 'lunchStack'), -1.887, 1.031, 1.923, 0, 0.187);
        put('table', -1.791, 0, 1.603, 90);
        put('chair', -0.861, 0.046, 1.39, -83);
        put('chair', -0.902, 0.046, 2.422, -98);
        for (let j = -1; j <= 1; j++) put('serving', -1.346, 1.02, 1.613 + j * 0.891);
        put('visitor', -0.079 + 0.025 * sin(1.881 * t), 0, -0.313, -5 + 11 * v);
        aim(-0.308, 1.181, 0.289, 4.761 - 0.719 * v, -16 + 7 * v, 7);
      }
      break;
    }
  }
}

export function rustborn(s: StoryStage) {
  const stage = workshop(s);
  switch (s.id) {
    case 'rustborn-prologue':
      return roots(stage);
    case 'rustborn-01':
    case 'rustborn-visit-1':
      return collection(stage);
    case 'rustborn-02':
    case 'rustborn-03':
    case 'rustborn-04':
      return outskirts(stage);
    case 'rustborn-visit-2':
      return photograph(stage);
    case 'rustborn-05':
    case 'rustborn-06':
      return survey(stage);
    case 'rustborn-07':
      return toll(stage);
    case 'rustborn-visit-3':
    case 'rustborn-08':
      return axle(stage);
    case 'rustborn-09':
      return canyon(stage);
    case 'landing-rustborn':
    case 'lift-rustborn-0':
    case 'lift-rustborn-1':
      return landing(stage);
    case 'after-rustborn':
    case 'after-rustborn-school':
      homecoming(stage);
      stationary(stage);
  }
}
