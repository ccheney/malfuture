import { MAP_SIZE } from '../../src/engine/math.js';
import type { SurveyGridCoord as Coord } from '../../src/game/campaign/types.js';
import type { Pilot, Pilots } from './pilot.js';

function squad({ sim }: Pilot) {
  return sim.units.filter(
    (u) =>
      u.team === 0 &&
      !u.dead &&
      u.hp > 0 &&
      !u.isDecoy &&
      !u.isBroodling &&
      !u.garrisonedIn &&
      !u.flying &&
      !['harvester', 'salvager'].includes(u.type) &&
      !sim.legends.special(u.id)
  );
}
function send(p: Pilot, c: Coord, ids: number[]) {
  const { x, z } = p.map.campaign.cells[c].worldCenter;
  p.sim.issueMove(ids, x, z);
}
function capture(p: Pilot) {
  const { sim, move, wait } = p;
  const mite = () => squad(p).find((u) => u.type === 'engineer');
  if (!mite()) {
    sim.queueProduction(0, 'droid', 'engineer');
    if (!wait(() => !!mite(), 600)) return;
  }
  const e = sim.campaignRuntime!;
  const captured = (c: Coord) => e.getFlag('obj:' + p.def.id + ':coord:' + c) === true;
  const escorts = squad(p).filter((u) => u.type !== 'engineer');
  if (escorts.length < 2) {
    sim.queueProduction(0, 'droid', 'droid');
    return;
  }
  const [vent, ...west] = escorts;
  send(p, 'B2', [vent.id]);
  send(
    p,
    'A2',
    west.map((u) => u.id)
  );
  for (const c of ['C4', 'A2', 'E2'] as const) {
    const u = mite();
    if (!u) return;
    if (captured(c)) continue;
    move(c, [u.id], false);
    wait(() => captured(c), 340);
  }
}

function escort(p: Pilot) {
  const e = p.sim.campaignRuntime!;
  const carrier = () => Number(e.getFlag('cargo:unit'));
  if (!carrier()) {
    const stalker = squad(p).find((u) => u.type === 'droid');
    if (!stalker) {
      p.sim.queueProduction(0, 'droid', 'droid');
      p.wait(() => squad(p).some((u) => u.type === 'droid'));
      return;
    }
    if (e.getFlag('cargo:dropped')) {
      p.sim.issueMove(stalker.id, Number(e.getFlag('cargo:x')), Number(e.getFlag('cargo:z')));
    } else p.move('C3', [stalker.id], false);
    if (!p.wait(() => !!carrier())) return;
  }
  const escort = squad(p).filter((u) => u.id !== carrier());
  const flap = escort.find((u) => u.type === 'engineer') ?? escort[0];
  if (!flap) return;
  p.move(
    'C1',
    escort.filter((u) => u !== flap).map((u) => u.id)
  );
  p.move('C2', [flap.id], false);
  p.move('C1', [carrier()], false);
}

function feed(p: Pilot) {
  const { sim, def } = p;
  const e = sim.campaignRuntime!;
  if (sim.units.filter((u) => u.team === 0 && u.type === 'harvester').length < 2)
    sim.queueProduction(0, 'vehicle', 'harvester');
  for (let i = 0; i < 4; i++) sim.queueProduction(0, 'droid', 'droid');
  const posts = ['C3', 'B2', 'D2', 'C4'] as const;
  const guards = new Map<number, Coord>();
  p.wait(() => {
    if (e.getFlag('obj:' + def.id + ':done')) return true;
    if (sim.tick % 45 === 0) {
      const team = squad(p);
      for (const u of team) {
        let c = guards.get(u.id);
        if (!c) {
          const count = (post: Coord) => team.filter((g) => guards.get(g.id) === post).length;
          c = posts.reduce((a, b) => (count(a) <= count(b) ? a : b));
          guards.set(u.id, c);
        }
        const { x, z } = p.map.campaign.cells[c].worldCenter;
        if (Math.hypot(u.x - x, u.z - z) > 9) send(p, c, [u.id]);
      }
    }
    return false;
  }, 4200);
}

function crossing(p: Pilot) {
  const { sim, move, wait } = p;
  const e = sim.campaignRuntime!;
  const carrier = Number(e.getFlag('cargo:unit'));
  const crew = squad(p).filter((u) => u.id !== carrier);
  if (!crew.length) return;
  send(
    p,
    'C2',
    crew.slice(0, 1).map((u) => u.id)
  );
  move(
    'B2',
    crew.slice(1).map((u) => u.id),
    false
  );
  const grazer = () => sim.units.find((u) => u.team === 0 && u.type === 'harvester' && u.hp > 0);
  if (!grazer()) {
    sim.queueProduction(0, 'vehicle', 'harvester');
    if (!wait(() => !!grazer())) return;
  }
  const tile = Number(e.getFlag('ch09:root:B2'));
  if (sim.crystalSim.amount[tile] > 0) {
    const worker = grazer()!;
    if (worker.cargo > 0) {
      sim.issueReturnCargo(worker.id);
      if (!wait(() => worker.cargo === 0)) return;
    }
    sim.issueHarvest(worker.id, tile % MAP_SIZE, Math.floor(tile / MAP_SIZE));
    if (!wait(() => sim.crystalSim.amount[tile] === 0)) return;
  }
  move('B2', [carrier], false);
}

const done = (p: Pilot) => p.sim.campaignRuntime!.getFlag('obj:' + p.def.id + ':done') === true;
const fighters = (p: Pilot) =>
  squad(p)
    .filter((u) => u.weapon)
    .map((u) => u.id);

function lure(p: Pilot) {
  const stalkers = squad(p).filter((u) => u.type === 'droid');
  if (stalkers.length < 2) {
    p.sim.queueProduction(0, 'droid', 'droid');
    p.wait(() => squad(p).filter((u) => u.type === 'droid').length >= 2);
    return;
  }
  send(p, 'A1', [stalkers[0].id]);
  send(p, 'E2', [stalkers[1].id]);
  send(
    p,
    'B3',
    fighters(p).filter((id) => id !== stalkers[0].id && id !== stalkers[1].id)
  );
  for (let i = 0; i < 3; i++) p.sim.queueProduction(0, 'droid', 'droid');
  p.wait(() => {
    if (p.sim.tick % 80 === 0) {
      const available = fighters(p).filter(
        (id) =>
          (id !== stalkers[0].id || !!p.sim.campaignRuntime!.getFlag('obj:' + p.def.id + ':coord:A1')) &&
          (id !== stalkers[1].id || !!p.sim.campaignRuntime!.getFlag('obj:' + p.def.id + ':coord:E2'))
      );
      const pt = p.map.campaign.cells.B3.worldCenter;
      p.sim.issueMove(available, pt.x, pt.z, { attackMove: true });
    }
    return done(p);
  }, 2600);
}

function rescue(p: Pilot, from: Coord, to: Coord, ids: number[]) {
  const e = p.sim.campaignRuntime!,
    key = 'litter:' + from;
  const safe = () => e.getFlag(key + ':safe') === true;
  if (safe()) return;
  if (!e.getFlag(key)) {
    p.move(from, ids, false);
    if (!p.wait(() => !!e.getFlag(key), 550)) return;
  }
  const lead = Number(e.getFlag(key));
  p.move(to, [lead], false);
  p.wait(safe, 300);
}

function clutches(p: Pilot) {
  for (const from of ['A2', 'E3'] as const) {
    const skimmer = () => squad(p).find((u) => u.type === 'scout');
    if (!skimmer()) {
      p.sim.queueProduction(0, 'vehicle', 'scout');
      if (!p.wait(() => !!skimmer())) return;
    }
    rescue(p, from, 'B5', [skimmer()!.id]);
  }
  if (p.sim.campaignRuntime!.getFlag('litter:C3')) rescue(p, 'C3', 'B5', fighters(p));
  // Keep the last Skimmer on the east ramp, away from the returning column.
  const guard = squad(p).find((u) => u.type === 'scout');
  if (guard) {
    p.move('E3', [guard.id], false);
    p.move('E1', [guard.id], false);
  }
}

function deploy(p: Pilot) {
  const { sim, map } = p;
  for (const c of ['A4', 'E4'] as const) {
    const pt = map.campaign.cells[c].worldCenter;
    const nearby = (type: string) =>
      sim.buildings.find((b) => b.team === 0 && b.hp > 0 && b.type === type && Math.hypot(b.x - pt.x, b.z - pt.z) < 38);
    if (!nearby('yard')) {
      const m = squad(p).find((u) => u.type === 'mcv');
      if (!m) return;
      p.move(c, [m.id], false);
      if (!sim.deployMcv(0, m.id)) return;
    }
    const yard = nearby('yard');
    if (!yard || !p.wait(() => yard.buildProgress >= 1)) return;
    if (nearby('refinery')) continue;
    for (let r = 2; r <= 12 && !nearby('refinery'); r++)
      for (let dx = -r; dx <= r && !nearby('refinery'); dx++)
        for (let dz = -r; dz <= r && !nearby('refinery'); dz++) {
          if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
          const x = yard.tx + dx,
            z = yard.tz + dz;
          if (sim.getPlacementFailureReason(0, 'refinery', x, z) === null) sim.placeBuilding(0, 'refinery', x, z);
        }
  }
  p.wait(() => done(p));
}
function guardBanks(p: Pilot, limit: number) {
  const team = fighters(p);
  p.wait(() => {
    if (done(p)) return true;
    if (p.sim.tick % 100 === 0) {
      for (const [n, c] of (['A4', 'E4'] as const).entries()) {
        const pt = p.map.campaign.cells[c].worldCenter;
        const ids = team.filter((id, i) => {
          const u = p.sim.unitById.get(id);
          return i % 2 === n && u && Math.hypot(u.x - pt.x, u.z - pt.z) > 10;
        });
        if (ids.length) send(p, c, ids);
      }
    }
    return false;
  }, limit);
}

function wards(p: Pilot) {
  for (const c of ['A2', 'C3', 'C4'] as const) rescue(p, c, 'E5', fighters(p));
}

function gangs(p: Pilot) {
  for (const [from, to] of [
    ['A3', 'A5'],
    ['E3', 'E5'],
    ['C3', 'C5'],
  ] as const) {
    if (p.sim.campaignRuntime!.getFlag('litter:' + from + ':safe')) continue;
    const crew = fighters(p);
    p.move(from, crew);
    p.move(to, crew);
    rescue(p, from, to, crew);
  }
}

function galleries(p: Pilot) {
  const tanks = squad(p)
    .filter((u) => u.type === 'tank')
    .map((u) => u.id);
  if (tanks.length) {
    p.sim.executeNetCommand(0, 'morphUnit', { unitIds: tanks.slice(0, 2), morphType: 'siege' });
    p.wait(() => squad(p).filter((u) => u.type === 'siege').length >= 2, 200);
  }
  const siege = squad(p)
    .filter((u) => u.type === 'siege')
    .map((u) => u.id);
  const mites = squad(p)
    .filter((u) => u.type === 'engineer')
    .map((u) => u.id);
  for (const [n, c] of (['A4', 'E4'] as const).entries()) {
    if (p.sim.campaignRuntime!.getFlag('obj:' + p.def.id + ':coord:' + c)) continue;
    const leaders = siege.length ? [siege[n % siege.length]] : mites;
    const helpers = fighters(p).filter((id, i) => !siege.includes(id) && i % 2 === n);
    p.move(c, helpers);
    p.move(c, leaders, false);
    p.wait(() => !!p.sim.campaignRuntime!.getFlag('obj:' + p.def.id + ':coord:' + c), 300);
  }
  guardBanks(p, 2200);
}

export const chitinPilots: Pilots = {
  'chitin-01:reach-warm-spring': (p) => {
    p.move('C5');
  },
  'chitin-01:heal-on-green': (p) => {
    p.move('A3');
    p.wait(() => squad(p).every((u) => u.hp === u.maxHp), 180);
    p.move('E3');
  },
  'chitin-02:turn-hungry-families': lure,
  'chitin-03:evacuate-clutches': clutches,
  'chitin-04:echo-shafts': (p) => {
    p.build('radar');
    const pt = p.map.campaign.cells.C4.worldCenter;
    p.sim.castPower(0, 'recon_sweep', pt.x, pt.z);
  },
  'chitin-05:power-cathedral': (p) => {
    p.build('tech');
    p.sim.strategy.chooseDoctrine?.(0, 'chitin_symbiosis');
  },
  'chitin-06:repel-survey-column': (p) => {
    p.move('C2', fighters(p));
    p.wait(() => done(p), 500);
  },
  'chitin-06:evacuate-three-wards': wards,
  'chitin-07:establish-twin-nests': deploy,
  'chitin-07:hold-through-severance': (p) => guardBanks(p, 6100),
  'chitin-08:evacuate-work-gangs': gangs,
  'chitin-08:collapse-side-galleries': galleries,
  'chitin-09:take-bell-concrete': (p) => {
    p.move(
      'A3',
      squad(p)
        .filter((u) => u.type === 'droid')
        .map((u) => u.id),
      false
    );
  },
  'chitin-09:handoff-mine-ramp': (p) => {
    const id = Number(p.sim.campaignRuntime!.getFlag('cargo:unit'));
    p.move(
      'E3',
      fighters(p).filter((n) => n !== id)
    );
    p.move('E3', [id], false);
  },
  'chitin-04:capture-fans': capture,
  'chitin-04:reach-wet-harness': escort,
  'chitin-05:complete-three-molts': feed,
  'chitin-09:graze-dry-path': crossing,
};
