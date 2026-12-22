import { MAP_SIZE } from '../../../engine/math.js';
import type { SurveyGridCoord as Coord } from '../../campaign/types.js';
import { UNITS } from '../../config.js';
import { CRYSTAL_VIRIDIAN } from '../../crystalSim.js';
import type { SimUnitState } from '../../simulation.js';
import { HARV_STATE } from '../harvesters.js';
import { spawnCrew } from './encounter.js';
import type { OperationContext as Field, OperationGoals } from './types.js';

type Marker = [Coord, string];
export const load = UNITS.harvester.cargoCapacity!;
export const friendly = (u: SimUnitState) => u.team === 0 && u.hp > 0 && !u.dead && !u.isDecoy && !u.garrisonedIn;

// Loose Vitrix survives on concrete. The tile index and the crystal simulation
// both round-trip through a checkpoint, including a partly eaten patch.
export function looseCrystal(f: Field, c: Coord, key: string, amount: number) {
  const { sim, engine } = f;
  const cs = sim.crystalSim;
  const placed = engine.getFlag(key);
  if (typeof placed === 'number') return cs.amount[placed];
  const { tx, tz } = sim.map.campaign.cells[c].center;
  for (let r = 0; r <= 3; r++)
    for (let dz = -r; dz <= r; dz++)
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
        const i = (tz + dz) * MAP_SIZE + tx + dx;
        if (
          !sim.map.walkGrid[i] ||
          cs.amount[i] ||
          sim.pathfinder.buildingGrid[i] ||
          sim.pathfinder.propGrid[i] ||
          sim.crystalObstructGrid?.[i]
        )
          continue;
        cs.amount[i] = amount;
        cs.variant[i] = CRYSTAL_VIRIDIAN;
        cs.loose[i] = 1;
        cs.growthScale[i] = 1;
        cs._dirty = true;
        engine.setFlag(key, i);
        return cs.amount[i];
      }
  return null;
}

// Receive the load before the Assimilator can turn it into income.
// Leave the worker in its normal unloading cycle to preserve queued orders.
export function takeLoad(u: SimUnitState) {
  const amount = u.cargo;
  u.cargo = u.cargoValue = u.cargoViridian = u.cargoVoltaic = u.cargoStarfire = u.cargoVariant = 0;
  return amount;
}

// Workers walking past the feed chute or a bed keep their cargo. Only
// a move ending at the site is a deliberate direct delivery.
export function deliveryAt(f: Field, c: Coord) {
  const { x, z } = f.sim.map.campaign.cells[c].worldCenter;
  return f
    .crew(c, 10, true)
    .find(
      (u) => u.type === 'harvester' && u.cargo > 0 && u.moveGoal && Math.hypot(u.moveGoal.x - x, u.moveGoal.z - z) <= 10
    );
}

// A returning load scents the Stalkers. The family is a real friendly Grazer
// following the scent to the fork. It can join the workforce once it arrives.
const families = [
  ['B1', 'A1', 'West family'],
  ['D1', 'E2', 'East family'],
  ['A4', 'B4', 'Hungry family'],
] as const;
function supper(f: Field) {
  const { engine, sim } = f;
  const markers: Marker[] = [];
  const fed = sim.stats[0].harvested > 0;
  const timeKey = 'hold_ms:' + f.def.id;
  const previous = f.state.counters[timeKey] ?? 0;
  let safe = 0;
  for (const [origin, fork, name] of families) {
    if (f.visited(fork)) {
      safe++;
      continue;
    }
    if (fork === 'B4' && !previous) continue;
    const key = 'ch02:family:' + fork;
    const scent =
      fed && f.crew(fork, engine.difficulty === 'gentle' ? 14 : 10).some((u) => u.type === 'droid' && !u.isBroodling);
    let adult = sim.unitById.get(Number(engine.getFlag(key)));
    if ((!adult || !friendly(adult)) && scent) {
      [adult] = spawnCrew(sim, 0, origin, ['harvester']);
      if (adult) {
        engine.setFlag(key, adult.id);
        engine.setFlag('campaign:named_unit:' + adult.id, name.toUpperCase());
        f.say(origin, name + ' turning inland. Keep a Stalker at ' + fork + '.');
      }
    }
    if (adult && friendly(adult)) {
      if (scent && f.crew(fork, 11, true).includes(adult)) {
        f.visit(fork);
        safe++;
        f.say(fork, name + ' is eating in safety.');
        continue;
      }
      const p = sim.map.campaign.cells[fork].worldCenter;
      if (!adult.moveGoal || Math.hypot(adult.moveGoal.x - p.x, adult.moveGoal.z - p.z) > 2)
        sim.issueMove(adult.id, p.x, p.z);
    }
    markers.push([fork, scent ? 'Wait for family' : 'Stalker · lure']);
  }
  // The nursery at B3 and its living field at E3 are separate. The last
  // shoot can be grazed by mistake, so a warden can start another.
  const green = looseCrystal(f, 'E3', 'ch02:green', load * 4);
  if (!green) {
    markers.push(['E3', 'Stalker · replant']);
    if (f.crew('E3').some((u) => u.type === 'droid' && !u.isBroodling)) engine.setFlag('ch02:green', false);
  }
  const nursery = f.crew('B3').some((u) => !u.flying && !!u.weapon && !u.isBroodling) && !f.hostile('B3', 12);
  if (safe >= 2 && previous >= 42000 && green && nursery) return true;
  if (safe && nursery && green) {
    const elapsed = Math.min(42000, previous + Math.round(f.dt * 1000));
    if (elapsed !== previous) engine.setCounter(timeKey, elapsed);
    for (const at of [8000, 24000]) {
      if (previous >= at || elapsed < at) continue;
      spawnCrew(sim, 1, 'A4', at === 8000 ? ['droid', 'droid'] : ['droid'], 'B3');
      f.say('A4', 'Rust cutters behind the hungry family. Hold the nursery.');
    }
  }
  markers.push(['B3', nursery ? 'Nursery guarded' : 'Defend nursery']);
  f.guide(
    !green
      ? 'Send a Mantis Stalker to E3 to replant the nursery field.'
      : !fed
        ? 'Bring a Grazer load back to the Assimilator. Its scent turns the families inland.'
        : safe < 2
          ? 'Leave a Mantis Stalker at each of two forks until the families reach them. Guard the nursery at B3.'
          : 'Hold B3 against the cutters until the last adults pass.',
    safe + '/3 safe · ' + Math.ceil((42000 - previous) / 1000) + ' s',
    markers
  );
  return false;
}

const banks = [
  ['A4', 'A5', 'A3'],
  ['E4', 'E5', 'E3'],
] as const;
function local(f: Field, c: Coord, type: string) {
  const p = f.sim.map.campaign.cells[c].worldCenter;
  return f.sim.buildings.filter(
    (b) =>
      b.team === 0 &&
      b.type === type &&
      b.hp > 0 &&
      !b.packing &&
      (b.buildProgress ?? 1) >= 1 &&
      Math.hypot(b.x - p.x, b.z - p.z) <= (type === 'yard' ? 39 : 54)
  );
}

function establish(f: Field) {
  const markers: Marker[] = [];
  for (const [bank, bed] of banks) {
    if (!local(f, bank, 'yard').length) markers.push([bank, 'Deploy Matriarch']);
    else {
      looseCrystal(f, bed, 'ch07:bed:' + bank, load * 6);
      if (!local(f, bank, 'refinery').length) markers.push([bank, 'Grow Assimilator']);
    }
  }
  if (!markers.length) {
    f.engine.setFlag('ch07:rooted', true);
    f.say('C3', 'Tik has cut the link. Each nest must feed its own.');
    return true;
  }
  f.guide(
    'Deploy a Brood Matriarch near A4 and another near E4. Grow an Assimilator beside each new Nexus.',
    2 - markers.length + '/2 nests',
    markers
  );
  return false;
}

// Local feeding diverts a real load once, before normal unloading. The central
// Assimilator cannot feed either bank. A direct move also works if a Grazer
// keeps choosing the southern route.
function defend(f: Field) {
  const { sim, engine } = f;
  // An old checkpoint can start this watch with only the central refinery.
  if (!engine.getFlag('ch07:rooted') && !establish(f)) return false;
  const key = 'hold_ms:' + f.def.id;
  const previous = f.state.counters[key] ?? 0;
  const markers: Marker[] = [];
  let guarded = 0;
  const counts = [];
  for (const [bank, bed] of banks) {
    if (!local(f, bank, 'yard').length) {
      engine.setFlag('ch07:nest_lost', true);
      return false;
    }
    const here = local(f, bank, 'refinery');
    const ready = f.crew(bank, 20).some((u) => !u.flying && !u.isBroodling && !!u.weapon) && !f.hostile(bank, 14);
    if (ready) guarded++;
    const name = 'ch07:fed:' + bank;
    let amount = f.state.counters[name] ?? 0;
    if (here.length && amount < load * 3) {
      const worker =
        sim.units.find(
          (u) =>
            friendly(u) &&
            u.type === 'harvester' &&
            u.cargo > 0 &&
            u.state === HARV_STATE.UNLOADING &&
            here.some((b) => b.id === u.targetRefineryId)
        ) ?? deliveryAt(f, bank);
      if (worker) {
        amount = Math.min(load * 3, amount + takeLoad(worker));
        engine.setCounter(name, amount);
        if (amount === load * 3) f.say(bank, 'A full generation fed at this nest.');
      }
    }
    counts.push(Math.floor(amount / load));
    markers.push([
      bank,
      !here.length ? 'Grow Assimilator' : !ready ? 'Defend nest' : amount < load * 3 ? 'Feed nest' : 'Nest fed',
    ]);
    if (amount < load * 3) {
      const pasture = 'ch07:bed:' + bank;
      if (looseCrystal(f, bed, pasture, load * 6)) markers.push([bed, 'Graze']);
      // A first bank may have fed the ordinary stores for a long time
      // before the second was ready. Its living Nexus can reseed the bed.
      else engine.setFlag(pasture, false);
    }
  }
  let elapsed = previous;
  if (guarded === 2 && previous < 240000) {
    elapsed = Math.min(240000, previous + Math.round(f.dt * 1000));
    engine.setCounter(key, elapsed);
    for (const at of [21000, 76000, 141000, 200000]) {
      if (previous >= at || elapsed < at) continue;
      const [bank, , mouth] = banks[at === 21000 || at === 141000 ? 0 : 1];
      spawnCrew(
        sim,
        1,
        mouth,
        engine.difficulty === 'gentle' ? ['droid'] : at < 141000 ? ['droid', 'droid'] : ['rocket', 'droid'],
        bank
      );
      f.say(mouth, 'Long Mother’s collectors are heading for ' + bank + '.');
    }
  }
  if (guarded === 2 && elapsed >= 240000 && counts.every((n) => n === 3)) return true;
  f.guide(
    'Keep armed guards at both nests. Deliver three Grazer loads to each local Assimilator or directly to its nest.',
    'West ' + counts[0] + '/3 · East ' + counts[1] + '/3 · ' + Math.ceil((240000 - elapsed) / 1000) + ' s',
    markers
  );
  return false;
}

export const chitinNests: OperationGoals = {
  'chitin-02:turn-hungry-families': { title: 'Turn two families inland and protect the nursery', step: supper },
  'chitin-07:establish-twin-nests': { title: 'Root and feed a nest on each bank', step: establish },
  'chitin-07:hold-through-severance': { title: 'Feed and defend the separated nests for four minutes', step: defend },
};
