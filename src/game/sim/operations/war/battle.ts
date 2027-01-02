import { isEnemySleeperHiddenToViewer, isEnemyUnitConcealedToViewer } from '../../../visibilityHelpers.js';
import { LINES, type FieldLine } from '../../../campaign/deadWeight/lines.js';
import { recordDispatch } from '../../../campaign/deadWeight/dispatchLog.js';
import type { WarVisual, WarVisualKind } from '../../../campaign/deadWeight/visuals.js';
import type { Plan, WarOperation } from '../../../campaign/deadWeight/book.js';
import {
  fieldReport,
  type FieldAction,
  type FieldPin,
  type FieldReport,
} from '../../../campaign/deadWeight/fieldOrders.js';
import type { SurveyGridCoord } from '../../../campaign/types.js';
import type { SimUnitState } from '../../../simulation.js';
import type { Field } from '../types.js';
import { actor, bindSite, group, sectorOf, spawnSiteBuilding, warSites, type WarActor, type WarSite } from './sites.js';

export type Cell = SurveyGridCoord;
type Point = { x: number; z: number };
type Place = Cell | Point;
type Value = boolean | number | string;
const cuePriority = (id: string) =>
  ['load', 'breach', 'burrow', 'rail'].includes(id) ? 3 : ['volley', 'burn', 'hit', 'flight'].includes(id) ? 2 : 1;

export const repeat = (n: number, type: string): string[] => Array.from({ length: n }, () => type);
export const live = (u: SimUnitState) => u.hp > 0 && !u.dead && !u.isDecoy;
export const combatant = (u: SimUnitState) => live(u) && !['harvester', 'salvager', 'mcv'].includes(u.type);
export const armed = (u: SimUnitState) => combatant(u) && !!u.weapon;
export function distance(a: Point, b: Point) {
  return Math.hypot(a.x - b.x, a.z - b.z);
}
export function distanceToLine(p: Point, a: Point, b: Point) {
  const dx = b.x - a.x,
    dz = b.z - a.z;
  const t = Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(p.x - a.x - t * dx, p.z - a.z - t * dz);
}
export const percent = (a: WarActor | undefined) => (a ? Math.ceil((100 * a.hp) / a.maxHp) + '%' : 'lost');
export const seconds = (time: number) => Math.max(0, Math.ceil(time)) + 's';

// A Battle is an ephemeral view of one simulation tick. Never put mutable
// mission state in a closure. All timers, objectives and route indices live
// in campaignRuntime and survive replays, snapshots and checkpoint rollback.
export class Battle {
  readonly rt;
  readonly actions: FieldAction[] = [];
  readonly pins: FieldPin[] = [];
  private checkpoint = -1;
  private buildingDestroyed = false;
  private report?: FieldReport;
  readonly sim: Field;
  readonly op: WarOperation;
  readonly dt: number;
  readonly visuals: WarVisual[] = [];
  constructor(sim: Field, op: WarOperation, dt: number) {
    this.sim = sim;
    this.op = op;
    this.dt = dt;
    this.rt = sim.campaignRuntime!;
  }
  get now() {
    return this.sim.time;
  }
  get elapsed() {
    return this.flag('staging') ? 0 : this.now - this.n('attackStart');
  }
  get hard() {
    return this.rt.difficulty === 'hard';
  }
  get gentle() {
    return this.rt.difficulty === 'gentle';
  }
  get player() {
    return this.sim.teams[0];
  }
  get units() {
    return this.sim.units;
  }
  get buildings() {
    return this.sim.buildings;
  }
  get sites() {
    return warSites(this.sim);
  }
  get ended() {
    return !!(this.flag('lost') || this.flag('win'));
  }
  flag(key: string) {
    return this.rt.getFlag('dw:' + key);
  }
  set<T extends Value>(key: string, value: T) {
    this.rt.setFlag('dw:' + key, value);
    return value;
  }
  n(key: string, initial = 0) {
    const v = this.flag(key);
    return typeof v === 'number' ? v : initial;
  }
  add(key: string, delta: number) {
    return this.set(key, this.n(key) + delta);
  }
  once(key: string) {
    if (this.flag('once:' + key)) return false;
    return this.set('once:' + key, true);
  }
  past(code: string, key?: string) {
    return this.flag(key ? 'result:' + code + ':' + key : 'plan:' + code);
  }
  result(key: string, value: Value) {
    this.set('result:' + this.op.code + ':' + key, value);
  }
  clock(key: string, duration: number, on = true) {
    if (!on) return this.n('clock:' + key, duration);
    return this.set('clock:' + key, Math.max(0, this.n('clock:' + key, duration) - this.dt));
  }
  reset(key: string, duration: number) {
    this.set('clock:' + key, duration);
  }
  // Relative deadlines start on contact, never during a briefing.
  deadline(key: string, duration: number, on = true) {
    return this.clock(key, duration * (this.hard ? 0.88 : this.gentle ? 1.32 : 1), on);
  }
  hold(key: string, active: boolean, duration: number, decay = 0) {
    const k = 'hold:' + key;
    return this.set(
      k,
      Math.min(duration, Math.max(0, active ? this.n(k) + this.dt : decay ? this.n(k) - this.dt * decay : 0))
    );
  }
  every(key: string, interval: number, first = interval) {
    if (this.clock('period:' + key, first) > 0) return false;
    this.reset('period:' + key, interval);
    return true;
  }
  at(p: Place) {
    return typeof p === 'string' ? this.sim.map.campaign.cells[p].worldCenter : p;
  }
  cell(p: Point) {
    return sectorOf(this.sim, p.x, p.z);
  }
  private concealed(p: Point) {
    if (!('kind' in p && 'team' in p)) return false;
    const actor = p as WarActor;
    return actor.kind === 'unit'
      ? !!actor.garrisonedIn || isEnemyUnitConcealedToViewer(actor, this.sim, 0)
      : isEnemySleeperHiddenToViewer(actor, this.sim, 0);
  }
  visible(p: Point) {
    return !!this.sim.teamFogs?.[0]?.isWorldVisible?.(p.x, p.z) && !this.concealed(p);
  }
  scan(p: Place, seconds = 8, radiusTiles = 12, team = 0) {
    const { x, z } = this.at(p);
    const tile = this.sim.map.worldToTile(x, z);
    this.sim.reconZones.push({ team, x, z, tx: tile.tx, tz: tile.tz, radiusTiles, life: seconds, maxLife: seconds });
  }
  radioSent(key: keyof typeof LINES) {
    return this.flag('once:radio:' + key);
  }
  /** Keep the combat report and its sound effect independent of radio.
   * The once flag travels with the checkpoint, even when the log rolls over. */
  radio(key: keyof typeof LINES, cell?: Cell) {
    const line = LINES[key];
    if (this.ended || !this.once('radio:' + key)) return;
    recordDispatch(this.rt, { at: this.now, cell, message: line.text, voice: line.id });
  }
  say(p: Place, report: string | FieldLine, effect?: string) {
    const pt = this.at(p);
    // A grid square is a broadcast. Only a currently observed actor can
    // supply a more precise bearing to the HUD or its alert jump.
    const cell = typeof p === 'string' ? p : this.visible(pt) ? this.cell(pt) : undefined;
    if (!cell && 'team' in pt && pt.team !== 0) return;
    const message = typeof report === 'string' ? report : report.text;
    const voice = typeof report === 'string' ? undefined : report.id;
    recordDispatch(this.rt, { at: this.now, cell, message, voice });
    if (cell) this.sim.pushAlert('campaign', message, pt.x, pt.z, 0);
    if (effect) this.cue(effect);
  }
  cue(id: string) {
    const prefix = this.sim.tick + '|';
    const previous = this.flag('cue');
    if (
      typeof previous === 'string' &&
      previous.startsWith(prefix) &&
      cuePriority(previous.slice(prefix.length)) > cuePriority(id)
    )
      return;
    this.set('cue', prefix + id);
  }
  post(key: string, cell: Cell, label: string, team: number, type: string, role: WarSite['role'] = 'target', tier = 1) {
    const b = spawnSiteBuilding(this.sim, team, cell, type, tier, this.sites.length);
    bindSite(this.sim, { key, cell, label, team, id: b.id, kind: 'building', role });
    // A demolition target is a choice. Passing squads leave the switch
    // intact unless directly ordered to attack it. Splash still matters.
    if (role === 'hazard' && ['I1:hopper', 'I4:bridge', 'I5:weight'].includes(this.op.code + ':' + key))
      this.set('manual:' + b.id, true);
    return b;
  }
  spawn(team: number, cell: Cell, types: readonly string[], hold = false) {
    return group(this.sim, team, cell, types, hold);
  }
  pawn(
    key: string,
    cell: Cell,
    label: string,
    team: number,
    type: string,
    role: WarSite['role'] = 'target',
    hold = true
  ) {
    const u = this.spawn(team, cell, [type], hold)[0];
    if (!u) throw new Error('Cannot deploy ' + key + ' in ' + this.op.code);
    bindSite(this.sim, { key, cell, label, team, id: u.id, kind: 'unit', role });
    return u;
  }
  health<T extends WarActor>(a: T, hp: number) {
    if (!('tx' in a)) {
      const scale = hp / Math.max(1, a.maxHp);
      this.set('hull:' + a.id, this.n('hull:' + a.id, 1) * scale);
      if (a._baseMaxHp) a._baseMaxHp = Math.round(a._baseMaxHp * scale);
    }
    a.hp = a.maxHp = hp;
    return a;
  }
  get(key: string) {
    const site = this.sites.find((s) => s.key === key);
    return site ? actor(this.sim, site) : undefined;
  }
  unit(key: string) {
    const u = this.sim.unitById.get(this.n('site:' + key));
    return u && live(u) ? u : undefined;
  }
  building(key: string) {
    const b = this.sim.buildingById.get(this.n('site:' + key));
    return b && b.hp > 0 ? b : undefined;
  }
  owns(key: string, team = 0) {
    return this.get(key)?.team === team;
  }
  disabled(key: string) {
    const a = this.get(key);
    return !a || a.team === 0;
  }
  count(keys: readonly string[]) {
    return keys.filter((k) => this.disabled(k)).length;
  }
  combatants(p: Place, radius = 17, team = 0) {
    const center = this.at(p);
    return this.units.filter(
      (u) => u.team === team && combatant(u) && !u.garrisonedIn && distance(center, u) <= radius
    );
  }
  // Legends share the scout chassis but cannot replace a Technical,
  // a boarding party or the squad needed to take an objective.
  troops(p: Place, radius = 17, team = 0) {
    return this.combatants(p, radius, team).filter((u) => !this.sim.legends.special(u.id));
  }
  enemy(p: Place, radius = 16, team = 0) {
    const center = this.at(p);
    return this.units.filter(
      (u) => u.team !== team && combatant(u) && !u.garrisonedIn && distance(center, u) <= radius
    );
  }
  secure(p: Place, radius = 16, need = 1) {
    return this.troops(p, radius).filter((u) => !u.flying).length >= need && !this.enemy(p, radius).some(armed);
  }
  near(key: string, cell: Place, radius = 14) {
    const a = this.get(key);
    return !!a && distance(a, this.at(cell)) <= radius;
  }
  ready(key: string, radius = 16, need = 1) {
    const a = this.get(key);
    return !!a && this.secure(a, radius, need);
  }
  strike(target: string | WarActor | undefined, amount = 1e7, attacker?: SimUnitState) {
    const a = typeof target === 'string' ? this.get(target) : target;
    if (!a || a.hp <= 0) return;
    if ('tx' in a) {
      this.sim.damageBuilding(a, amount, attacker);
      if (a.hp <= 0) this.buildingDestroyed = true;
    } else this.sim.damageUnit(a, amount, attacker);
  }
  blast(p: Place, radius: number, amount: number, immuneTeam = -1) {
    const center = this.at(p);
    for (const a of [...this.units, ...this.buildings]) {
      if (a.team !== immuneTeam && a.hp > 0 && distance(center, a) <= radius) this.strike(a, amount);
    }
  }
  // A field seizure is used for installations with a staffed override. Regular
  // Sapper captures still go through the normal combat code and also count.
  seize(key: string, team = 0) {
    const b = this.building(key);
    if (!b || b.team === team) return;
    b.team = team;
    b.allianceTeam = this.sim._getAlliance(team);
    b.repairing = false;
    b.poweredOff = false;
    b.lowPower = false;
    b.cooldown = 0;
    for (const dr of this.sim.repairDrones)
      if (dr.depotId === b.id) {
        dr.team = team;
        dr.targetId = null;
        dr.phase = 'returning';
        dr.beamActive = false;
      }
    this.sim._bldSpatialVer++;
    this.sim._influenceVersion++;
    this.sim.pathfinder.updateBuildingObstacles(this.buildings, this.sim.teams);
    this.sim._updateWallConnections();
    this.sim.recalculateEconomy();
    this.sim._rebuildInfluenceField();
  }
  send(ids: number | number[], to: Place, attackMove = false) {
    const p = this.at(to);
    this.sim.issueMove(ids, p.x, p.z, { attackMove });
  }
  // Advance only on arrival. Re-path stopped movers after a change of ownership
  // or a blocked road, without snapping them across contested ground.
  travel(key: string, route: readonly Place[], attackMove = false, radius = 10) {
    const u = this.unit(key);
    if (!u) return false;
    const cursor = 'route:' + key;
    let i = this.n(cursor);
    while (i < route.length && distance(u, this.at(route[i])) <= radius) i++;
    if (i >= route.length) {
      this.set(cursor, i);
      return true;
    }
    if (this.flag(cursor) !== i || this.every('march:' + key, 4, 3)) {
      this.set(cursor, i);
      this.send(u.id, route[i], attackMove);
    }
    return false;
  }
  fx(kind: WarVisualKind, source: Place, dest?: Place, radius = 6, progress = 0, active = false) {
    const a = this.at(source),
      b = dest ? this.at(dest) : undefined;
    // The renderer clips beams against terrain sight. Do not give it
    // a hidden actor's coordinates even on an otherwise visible tile.
    if (this.concealed(a) || (b && this.concealed(b))) return;
    this.visuals.push({
      kind,
      x: a.x,
      z: a.z,
      tx: b?.x,
      tz: b?.z,
      radius,
      progress: Math.min(1, Math.max(0, progress)),
      active,
    });
  }
  pin(cell: Cell, label: string, tone: FieldPin['tone'] = 'primary', urgent = false, p?: Point) {
    // An unseen enemy cannot leak coordinates into UI, logs or the minimap.
    const xy = p && this.visible(p) ? { x: p.x, z: p.z } : {};
    this.pins.push({ cell, label, tone, urgent, ...xy });
  }
  mark(key: string, urgent = false, label?: string) {
    const s = this.sites.find((a) => a.key === key);
    if (!s) return;
    const a = actor(this.sim, s);
    if (!a) return;
    const cell = a.team === 0 || this.visible(a) ? this.cell(a) : s.cell;
    this.pin(cell, label ?? s.label, a.team === 0 ? 'secondary' : 'primary', urgent, a);
  }
  targets(...keys: string[]) {
    for (const k of keys) if (!this.disabled(k)) this.mark(k);
  }
  action(id: string, label: string, cell: Cell | undefined, available = true, reason?: string, target?: Cell) {
    this.actions.push({ id, label, cell, target, available, reason: available ? undefined : reason });
    return available && this.flag('issued') === id;
  }
  show(task: string, metric: string, threat = '', opportunity = '', goal?: FieldReport['goal']) {
    this.report = { goal, task, metric, threat, opportunity, actions: this.actions, pins: this.pins };
  }
  save(index: number, viable = true) {
    if (viable && index > this.n('saved', -1)) this.checkpoint = Math.max(index, this.checkpoint);
  }
  win(plan: Plan) {
    if (this.flag('lost')) return;
    this.set('plan:' + this.op.code, plan);
    this.set('win', true);
  }
  fail(reason: string) {
    if (this.flag('lost')) return;
    const report = fieldReport(this.rt);
    if (report) this.set('lastMetric', report.metric);
    recordDispatch(this.rt, { at: this.now, message: reason });
    this.set('reason', reason);
    this.set('lost', true);
  }
  finish() {
    // Mission scripts run after normal combat cleanup. Settle their
    // demolitions before the next tick uses power and pathing.
    if (this.buildingDestroyed) this.sim._cleanupDead();
    const issued = this.flag('issued');
    if (issued) {
      // A report published during the same tick as a commitment describes
      // pre-order conditions. Retire the consumed option immediately.
      this.set('issued', '');
      const previous = this.report ?? fieldReport(this.rt);
      const replacing =
        !this.report || issued === 'arm-a' || issued === 'arm-b' || issued === 'confirm' || issued === 'cancel';
      if (previous)
        this.report = { ...previous, actions: replacing ? [] : previous.actions.filter((a) => a.id !== issued) };
    }
    if (this.visuals.length || this.flag('visuals'))
      this.set('visuals', this.visuals.length ? JSON.stringify(this.visuals) : '');
    if (this.ended) {
      this.show(
        this.flag('win') ? 'Objective complete' : 'Operation lost',
        this.flag('win') ? this.op.title : String(this.flag('lastMetric') ?? '')
      );
      this.actions.length = 0;
    }
    if (this.report) this.set('report', JSON.stringify(this.report));
    if (this.ended || this.checkpoint < 0) return;
    this.set('saved', this.checkpoint);
    this.rt.requestCheckpoint(
      this.op.id + ':dw:' + this.checkpoint,
      this.sim as unknown as Parameters<typeof this.rt.requestCheckpoint>[1]
    );
  }
}
export interface OperationScript {
  deploy(b: Battle): void;
  step(b: Battle): void;
}
