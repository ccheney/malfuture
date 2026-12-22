import type { SurveyGridCoord } from '../../campaign/types.js';
import type { SimUnitState } from '../../simulation.js';
import { cargoStop } from '../campaignFieldOps.js';
import { spawnCrew } from './encounter.js';
import type { Field, OperationContext } from './types.js';

export type Marker = [SurveyGridCoord, string];
export function driver(sim: Field, key: string) {
  const u = sim.unitById.get(Number(sim.campaignRuntime!.getFlag(key)));
  return u && u.team === 0 && !u.dead && u.hp > 0 ? u : undefined;
}

export function nameDriver(sim: Field, key: string, unit: SimUnitState, name: string) {
  const e = sim.campaignRuntime!;
  if (unit.type === 'towrig') sim.setUnitStance(unit.id, 'hold');
  e.setFlag(key, unit.id);
  e.setFlag('campaign:named_unit:' + unit.id, name.toUpperCase());
}

export function near(sim: Field, u: { x: number; z: number }, coord: SurveyGridCoord, radius = 10.5) {
  const p = sim.map.campaign.cells[coord].worldCenter;
  return Math.hypot(u.x - p.x, u.z - p.z) <= radius;
}

export function addWreck(sim: Field, key: string, coord: SurveyGridCoord, dx = 0, dz = 0, scale = 1.4) {
  const p = sim.map.campaign.cells[coord].worldCenter;
  sim._pushWreckage(p.x + dx, p.z + dz, scale, 0, dx + dz);
  sim.campaignRuntime!.setFlag(key, sim.wreckage.at(-1)!.id);
}

// The garage has no refinery. Latch using the normal tow tether, then
// let the garage take the wreck when both vehicles arrive for the weld.
export function surveyCar({ sim, state, engine, def, dt, guide, crew }: OperationContext) {
  const key = 'rb01:wreck';
  if (!engine.getFlag(key) && !state.flags['cargo:unit']) addWreck(sim, key, 'D4');
  const id = Number(engine.getFlag(key));
  if (!state.flags['cargo:unit']) {
    const rig = crew('D4').find((u) => u.type === 'towrig');
    const latched = rig && rig.towingTargetKind === 'wreck' && rig.towingTargetId === id;
    if (!rig || (!latched && !sim.strategy.towTarget(rig, { kind: 'wreck', id }))) {
      guide('Drive the Tow-Rig within hook range of the survey car.', undefined, [['D4', 'Hook the wreck']]);
      return false;
    }
  }
  if (!cargoStop(sim, state, def, ['D4', 'A4'], dt)) {
    guide('Bring both the loaded Tow-Rig and the Technical back for repairs.', 'Wreck in tow', [['A4', 'Garage']]);
    return false;
  }
  const at = sim.wreckage.findIndex((w) => w.id === id);
  if (at >= 0) {
    sim.wreckage.splice(at, 1);
    sim.wreckageVersion++;
  }
  return true;
}

const visitors = ['Newsreel truck', 'Cold truck', 'Pleasure coach'];
export function touristRoad({ sim, state, guide, engine, crew, hostile, visit, say }: OperationContext) {
  if (!state.flags['rb02:open']) {
    if (!crew('B2').some((u) => u.type === 'droid')) {
      guide('Send a Gunner up the hill to turn the OPEN board toward the road.', undefined, [['B2', 'Gunner · open']]);
      return false;
    }
    engine.setFlag('rb02:open', true);
    say('B2', 'Road open. Three trucks coming in. The collectors are after our sign.');
    spawnCrew(sim, 1, 'D5', ['droid'], 'B2');
  }
  const paid = state.counters['rb02:paid'] ?? 0;
  const key = 'rb02:truck:' + paid;
  if (!engine.getFlag(key)) {
    const [truck] = spawnCrew(sim, 0, 'A2', ['towrig']);
    if (!truck) return false;
    nameDriver(sim, key, truck, visitors[paid]);
    if (paid === 1) {
      spawnCrew(sim, 1, 'E5', engine.difficulty === 'hard' ? ['scout', 'droid'] : ['scout'], 'D5');
      say('D5', 'They moved the sign to the tow office. Bring it back before the coach leaves.');
    }
    if (paid === 2 && engine.difficulty !== 'gentle') spawnCrew(sim, 1, 'E5', ['droid'], 'E4');
  }
  const truck = driver(sim, key);
  if (!truck) {
    engine.setFlag('rb02:truck_lost', true);
    return false;
  }
  const markers: Marker[] = [];
  let signed = Boolean(state.flags['rb02:sign']);
  if (paid && !signed) {
    let carrier = driver(sim, 'rb02:carrier');
    const old = Number(state.flags['rb02:carrier']);
    if (old && !carrier) {
      engine.setAttachedParcel('carrier_' + old, null);
      engine.setFlag('rb02:carrier', 0);
      say('D5', 'The sign is back at the tow office.');
    }
    if (!carrier) {
      const courier = crew('D5').find((u) => u.type === 'droid' || u.type === 'scout');
      if (courier && !hostile('D5', 10)) {
        carrier = courier;
        engine.setFlag('rb02:carrier', courier.id);
        engine.setAttachedParcel('carrier_' + courier.id, 'Town sign');
      }
    }
    if (carrier && near(sim, carrier, 'B2')) {
      engine.setAttachedParcel('carrier_' + carrier.id, null);
      engine.setFlag('rb02:sign', true);
      engine.setFlag('rb02:carrier', 0);
      signed = true;
      visit('B2');
      say('B2', 'SUNDAY. Right way round this time.');
    } else markers.push(carrier ? ['B2', 'Return the sign'] : ['D5', 'Recover the sign']);
  }
  // The driver insists on using the designated road. A waiting coach
  // stays at the gate while a separate crew returns the town sign.
  const bend = paid === 1 ? 'D4' : 'C2';
  const passed = key + ':bend';
  if (!state.flags[passed] && near(sim, truck, bend)) engine.setFlag(passed, true);
  const destination = engine.getFlag(passed) ? 'E4' : bend;
  const waiting = destination === 'E4' && near(sim, truck, 'E4');
  const contested = waiting && hostile('E4', 12);
  if (waiting && !contested && (paid < 2 || signed)) {
    engine.setCounter('rb02:paid', paid + 1);
    engine.setFlag('campaign:named_unit:' + truck.id, visitors[paid].toUpperCase() + ' · PAID');
    const fee = sim.depositCredits(0, 150);
    say('E4', visitors[paid] + ' through' + (fee >= 1 ? ' · ' + Math.floor(fee) + ' Vitrix' : ''));
    if (paid === 2) {
      visit('E4');
      return true;
    }
  }
  if (!waiting || contested) markers.push([destination, contested ? 'Clear the gate' : visitors[paid]]);
  guide(
    contested
      ? 'Drive the collectors away from the gate so the driver can pay.'
      : waiting && !signed && paid === 2
        ? 'The coach is waiting. Send a Gunner or Technical for the sign and bring it to the post.'
        : 'Drive the ' +
          visitors[paid].toLowerCase() +
          ' from the entrance through the marked bend to the gate.' +
          (paid && !signed ? ' Bring the sign back with a Gunner or Technical.' : ''),
    paid + '/3 fares' + (signed ? ' · Sign up' : ''),
    markers
  );
  return false;
}
