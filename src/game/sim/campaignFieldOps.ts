import type { CampaignGameMap } from '../map/campaign/types.js';
import type { Simulation, SimUnitState } from '../simulation.js';
import type { CampaignRuntimeObjectiveDef, CampaignRuntimeStateSnapshot } from '../campaign/runtime/types.js';
import { FOUNDRY_RAIDS, CORE_PLATES, DELIVERY_LABELS, WATCHES } from '../campaign/runtime/fieldRules.js';
import { objectiveCoordVisitedFlag } from '../campaign/runtime/liveMissionBuilder.js';
import type { SurveyGridCoord } from '../campaign/types.js';
import { UNITS } from '../config.js';

type Field = Simulation & { map: CampaignGameMap };
type Unit = SimUnitState;
type State = CampaignRuntimeStateSnapshot;
type Point = { x: number; z: number };
const live = (u: Unit) => u.team === 0 && !u.dead && !u.isDecoy && u.hp > 0;
const fieldUnit = (u: Unit) => live(u) && !UNITS[u.type]?.flying && u.type !== 'harvester' && u.type !== 'salvager';
// A Legend escorts the Bell. Assign cargo to the detachment so a guest
// disabling or recalling the squad never silently takes the carrier role.
const relayCarriers: Readonly<Record<string, readonly [string, string]>> = {
  'ironbloom-09': ['droid', 'K-9 Striker'],
  'glassbone-09': ['engineer', 'Gyro-Node'],
  'aurelia-09': ['skimmer', 'skimmer'],
  'rustborn-09': ['scout', 'Technical'],
  'chitin-09': ['droid', 'Mantis Stalker'],
};
function carrierEligible(sim: Field, u: Unit) {
  const required = relayCarriers[sim.campaignRuntime!.scenarioId];
  return fieldUnit(u) && !u.garrisonedIn && !sim.legends.special(u.id) && (!required || u.type === required[0]);
}
const distance = (u: Point, p: Point) => Math.hypot(u.x - p.x, u.z - p.z);
const notice = (sim: Field, line: string, p: Point) => sim.pushAlert?.('campaign', line, p.x, p.z, 0);

export function stepWatch(
  sim: Field,
  state: State,
  def: CampaignRuntimeObjectiveDef,
  dt: number,
  hostile: (p: Point) => boolean,
  reinforce: (target: Point, n: number) => void
) {
  const engine = sim.campaignRuntime!;
  const watch = WATCHES[engine.scenarioId] ?? { posts: def.targetCoords ?? [], needed: 1, seconds: 12, raids: [] };
  const claimed = new Set<number>();
  const staffed: SurveyGridCoord[] = [];
  for (const coord of watch.posts) {
    const pos = sim.map.campaign.cells[coord].worldCenter;
    const guard = sim.units.find((u) => fieldUnit(u) && !claimed.has(u.id) && distance(u, pos) <= 12);
    const ready = !!guard && !hostile(pos);
    if (ready) {
      claimed.add(guard.id);
      staffed.push(coord);
    }
    const key = 'guard:' + coord;
    if (Boolean(state.flags[key]) !== ready) engine.setFlag(key, ready);
  }
  const key = 'hold_ms:' + def.id,
    previous = state.counters[key] ?? 0;
  const held = staffed.length >= watch.needed;
  const elapsed = held ? previous + Math.round(dt * 1000) : previous;
  if (elapsed !== previous) engine.setCounter(key, elapsed);
  if (staffed.length !== state.counters['watch:staffed']) engine.setCounter('watch:staffed', staffed.length);
  if (held) {
    for (const [i, at] of watch.raids.entries()) {
      if (previous >= at * 1000 || elapsed < at * 1000) continue;
      const coord = staffed[i % staffed.length],
        cell = sim.map.campaign.cells[coord];
      reinforce(cell.worldCenter, i);
      const destination = engine.scenarioId === 'ironbloom-02' ? FOUNDRY_RAIDS[i].target : cell.name;
      notice(sim, 'Approaching ' + destination + ' · raid ' + (i + 1) + ' of ' + watch.raids.length, cell.worldCenter);
    }
  }
  return held && elapsed >= watch.seconds * 1000;
}

export function attach(sim: Field, carrier: Unit, label: string) {
  const e = sim.campaignRuntime!;
  e.setFlag('cargo:unit', carrier.id);
  e.setFlag('cargo:name', label);
  e.setFlag('cargo:previous', String(e.getFlag('campaign:named_unit:' + carrier.id) ?? ''));
  e.setFlag('campaign:named_unit:' + carrier.id, label.toUpperCase());
  e.setAttachedParcel('carrier_' + carrier.id, label);
  e.setFlag('cargo:dropped', false);
  e.setFlag('cargo:x', carrier.x);
  e.setFlag('cargo:z', carrier.z);
  if (label === 'Medicine')
    e.setFlag('glassbone.m1.packet_carrier_color', carrier.id === e.getFlag('bike:yellow') ? 'yellow' : 'blue');
}
export function detach(sim: Field, unitId: number) {
  const e = sim.campaignRuntime!;
  e.setAttachedParcel('carrier_' + unitId, null);
  e.setFlag('campaign:named_unit:' + unitId, String(e.getFlag('cargo:previous') ?? ''));
  e.setFlag('cargo:unit', 0);
}

// The last valid position is in the scenario snapshot. The unit may have been
// removed from the simulation entirely by the time this step observes a loss.
export function followCargo(sim: Field, state: State) {
  const engine = sim.campaignRuntime!,
    f = state.flags;
  const id = Number(f['cargo:unit'] ?? 0);
  const label = String(f['cargo:name'] ?? '');
  if (!id && !f['cargo:dropped']) return;
  const carrier = sim.units.find((u) => u.id === id && live(u));
  if (carrier) {
    engine.setFlag('cargo:x', carrier.x);
    engine.setFlag('cargo:z', carrier.z);
    return;
  }
  const point = { x: Number(f['cargo:x']), z: Number(f['cargo:z']) };
  if (id) {
    detach(sim, id);
    engine.setFlag('cargo:dropped', true);
    const crew = relayCarriers[engine.scenarioId]?.[1] ?? 'ground unit';
    notice(sim, label + ' dropped · send a ' + crew + ' to recover it', point);
  }
  const replacement = sim.units.find((u) => carrierEligible(sim, u) && distance(u, point) <= 5.5);
  if (replacement) {
    attach(sim, replacement, label);
    if (label === 'Medicine') engine.setFlag('glassbone.m1.packet_recovered_after_loss', true);
    notice(sim, label + ' recovered', replacement);
  }
}

export function initFieldActors(sim: Field, units: Unit[]) {
  const e = sim.campaignRuntime!;
  if (e.scenarioId === 'glassbone-01' && units[0]) {
    e.setFlag('bike:yellow', units[0].id);
    if (units[1]) e.setFlag('bike:blue', units[1].id);
    attach(sim, units[0], 'Medicine');
  }

  if (e.scenarioId === 'chitin-01') {
    e.setFlag('stalker:originals', true);
    for (const u of units) e.setFlag('stalker:' + u.id, true);
  }
}

export function stepFirstShift(sim: Field, state: State, dt: number) {
  const e = sim.campaignRuntime!,
    f = state.flags;
  const cells = sim.map.campaign.cells;
  // Resume older saves made before the original detachment had actor IDs.
  if (
    (e.scenarioId === 'chitin-01' && !f['stalker:originals']) ||
    (e.scenarioId === 'glassbone-01' && !f['bike:yellow'])
  ) {
    initFieldActors(sim, sim.units.filter(fieldUnit));
    return;
  }
  if (e.scenarioId === 'glassbone-01') {
    const bikes = sim.units.filter(fieldUnit);
    if (!bikes.length) e.setFlag('campaign:all_friendly_lost', true);
    if (!f['gb:mirror'] && bikes.some((u) => distance(u, cells.B5.worldCenter) < 9)) {
      e.setFlag('gb:mirror', true);
      notice(sim, 'Spare mirror aboard · one bike can bridge the trench', cells.B5.worldCenter);
    }
    if (f['gb:line'] && !f['gb:delivered']) {
      const time = (state.counters['gb:lamp_ms'] ?? 0) + Math.round(dt * 1000);
      e.setCounter('gb:lamp_ms', time);
      const left = Math.max(0, Math.ceil((150000 - time) / 30000));
      if (left !== f['gb:lamps']) e.setFlag('gb:lamps', left);
      if (left < 5 && time % 30000 < dt * 1000) notice(sim, left + ' backup lamps left', cells.D1.worldCenter);
      if (time >= 150000) e.setFlag('gb:blackout', true);
    }
  }
  if (e.scenarioId === 'chitin-01') {
    // A nonlethal jolt on the bare cut, followed by a visible recovery.
    if (!f['stalker:fence']) {
      const party = sim.units.filter((u) => live(u) && f['stalker:' + u.id]);
      const first = party.find((u) => distance(u, cells.C1.worldCenter) > 14);
      if (first) {
        e.setFlag('stalker:fence', true);
        const second = party.filter((u) => u !== first).sort((a, b) => distance(a, first) - distance(b, first))[0];
        for (const u of [first, second]) if (u) u.hp = Math.max(1, u.hp - Math.round(u.maxHp * 0.32));
        notice(sim, 'The fence caught the front pair. Living crystal will mend them.', first);
      }
    }
    for (const u of sim.units)
      if (
        live(u) &&
        f['stalker:' + u.id] &&
        u.hp < u.maxHp &&
        (distance(u, cells.A3.worldCenter) < 10 || distance(u, cells.E3.worldCenter) < 10)
      ) {
        u.hp = Math.min(u.maxHp, u.hp + u.maxHp * dt * 0.34);
      }
    if (!sim.units.some((u) => live(u) && f['stalker:' + u.id])) e.setFlag('campaign:all_friendly_lost', true);
  }
  if (e.scenarioId === 'rustborn-01' && !f['garage:repaired']) {
    if (!sim.units.some((u) => live(u) && u.type === 'towrig') || !sim.units.some((u) => live(u) && u.type === 'scout'))
      e.setFlag('garage:lost', true);
  }
}

export function stepStreetEyes(sim: Field, state: State, def: CampaignRuntimeObjectiveDef) {
  const e = sim.campaignRuntime!,
    cells = sim.map.campaign.cells;
  const d4 = sim.units.find((u) => fieldUnit(u) && distance(u, cells.D4.worldCenter) <= 10.5);
  const deck = objectiveCoordVisitedFlag(def.id, 'D4');
  const mirror = state.flags['gb:mirror'] || e.difficulty === 'gentle';
  const lit = !!d4 || !!(mirror && state.flags[deck]);
  if (lit !== Boolean(state.flags[deck])) e.setFlag(deck, lit);
  if (!lit) return false;
  if (!sim.units.some((u) => fieldUnit(u) && u.id !== d4?.id && distance(u, cells.B2.worldCenter) <= 10.5))
    return false;
  e.setFlag(objectiveCoordVisitedFlag(def.id, 'B2'), true);
  e.setFlag('gb:line', true);
  e.setFlag('glassbone.m1.solo_mirror_whistle', !d4);
  notice(sim, 'Street eyes linked · five lamps at the night intake', cells.D1.worldCenter);
  return true;
}

export function cargoStop(
  sim: Field,
  state: State,
  def: CampaignRuntimeObjectiveDef,
  coords: readonly SurveyGridCoord[],
  dt: number
) {
  const engine = sim.campaignRuntime!,
    id = engine.scenarioId;
  const core = CORE_PLATES[id];
  const medicine = id === 'glassbone-01',
    tow = id === 'rustborn-01';
  const label = core ? 'Singularity Core' : DELIVERY_LABELS[id];
  if (!label) return false;
  const stops = coords;
  const next = stops.find((c) => !state.flags[objectiveCoordVisitedFlag(def.id, c)]);
  if (!next) return true;
  const pos = sim.map.campaign.cells[next].worldCenter;
  if (id === 'aurelia-01' && next === 'C4') {
    if (!sim.units.some((u) => fieldUnit(u) && distance(u, pos) <= 10.5)) return false;
    const elapsed = (state.counters['soma:boarding'] ?? 0) + Math.round(dt * 1000);
    engine.setCounter('soma:boarding', elapsed);
    if (elapsed % 3000 === 0) notice(sim, 'Survey cart ' + elapsed / 3000 + ' of 3 clear', pos);
    if (elapsed < 9000) return false;
  }
  let carrier = sim.units.find((u) => live(u) && u.id === engine.getFlag('cargo:unit'));
  if (!carrier) {
    if (engine.getFlag('cargo:dropped')) return false;
    // Old checkpoints can start in the middle of a route, before custody was recorded.
    const candidates = sim.units.filter((u) => carrierEligible(sim, u) && distance(u, pos) <= 10.5);
    carrier = tow ? candidates.find((u) => u.type === 'towrig') : candidates[0];
    if (!carrier) return false;
    attach(sim, carrier, label);
    notice(sim, label + ' aboard', carrier);
  }
  if (distance(carrier, pos) > 10.5) return false;
  engine.setFlag(objectiveCoordVisitedFlag(def.id, next), true);
  if (next !== stops.at(-1)) return false;
  if ((core && next !== core[1]) || (id === 'aurelia-01' && def.kind === 'escort')) return true;
  if (tow) {
    const technical = sim.units.find((u) => live(u) && u.type === 'scout');
    if (!technical || distance(technical, pos) > 11) {
      engine.setFlag(objectiveCoordVisitedFlag(def.id, next), false);
      if (!engine.getFlag('garage:waiting')) notice(sim, 'Bring the Technical into the garage for repairs', pos);
      engine.setFlag('garage:waiting', true);
      return false;
    }
    technical.hp = technical.maxHp;
    engine.setFlag('garage:repaired', true);
    notice(sim, 'Technical repaired · either vehicle can make the stop', pos);
  }
  if (medicine) engine.setFlag('gb:delivered', true);
  detach(sim, carrier.id);
  return true;
}
