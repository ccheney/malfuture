import { TILE_SIZE, WORLD_SIZE } from '../../engine/math.js';
import { isCampaignConvoyUnit } from '../campaign/deadWeight/convoy.js';
import { FIELD_REVISION } from '../campaign/deadWeight/scenario.js';
import { campaignLegendMission } from '../campaign/runtime/legendAppearances.js';
import { UNITS } from '../config.js';
import { LEGEND_RADIUS_TILES, LEGENDS, type LegendSeats, type Memento } from '../legendRoster.js';
import type { Simulation, SimUnitState as Unit, SimBuildingState as Building } from '../simulation.js';
import type { FactionId, UnitState } from '../types.js';
import type { AttackerLike } from './combatDamage.js';
import { registerNamedHeroUnit } from './campaignMissionRuntime.js';
import { isEnemyUnitConcealedToViewer } from '../visibilityHelpers.js';
import { scrapHpMult } from './factionMechanics.js';
import { movementHeight } from './movementHeight.js';

export const LEGEND_RADIUS = LEGEND_RADIUS_TILES * TILE_SIZE;
type Point = { x: number; z: number };
type Mark = Point & { until: number; yaw: number };
type Wreck = Point & { pile: number; type: string; until: number; cost: number; amount: number };
type Channel = Point & {
  kind: 'awaken' | 'recall' | 'garage';
  ends: number;
  target: number;
  hp: number;
  passengers: number[];
};
export interface Legend extends Point {
  team: number;
  faction: FactionId;
  style: Memento;
  id: number;
  core: number;
  ready: number[];
  reviveAt: number;
  repair: number;
  disabledUntil: number;
  still: number;
  nextSave: number;
  stanceUntil: number;
  gateUntil: number;
  barrier: number;
  angle: number;
  sensor: number;
  heart: number;
  mark: Mark | null;
  pulse: number;
  trails: (Point & { until: number })[];
  channel: Channel | null;
  photo: (Point & { until: number; shields: [number, number][] }) | null;
  parts: number;
  wrecks: Wreck[];
  boost: number;
  boostUntil: number;
}
const excludedVehicles = new Set(['mcv', 'leviathan', 'siege', 'railgun', 'harvester', 'salvager']);
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z);
const usable = (b: Building, team: number) =>
  b.team === team && b.hp > 0 && b.buildProgress >= 1 && !b.poweredOff && !b.packing;
const factory = (b: Building) => ['factory', 'droidbay', 'helipad', 'yard'].includes(b.type);
const living = (u?: Unit): u is Unit => Boolean(u && u.hp > 0 && !u.garrisonedIn);
const closest = <T extends Point>(options: T[], point: Point) =>
  options.sort((a, b) => distance(a, point) - distance(b, point))[0];
function fresh(team: number, faction: FactionId, style: Memento): Legend {
  return {
    team,
    faction,
    style,
    id: 0,
    x: 0,
    z: 0,
    core: 0,
    ready: [0, 0, 0],
    reviveAt: 0,
    repair: 0,
    disabledUntil: 0,
    still: 0,
    nextSave: 0,
    stanceUntil: 0,
    gateUntil: 0,
    barrier: 0,
    angle: 0,
    sensor: 0,
    heart: 0,
    mark: null,
    pulse: 0,
    trails: [],
    channel: null,
    photo: null,
    parts: 0,
    wrecks: [],
    boost: 0,
    boostUntil: 0,
  };
}
export class LegendSystem {
  readonly sim: Simulation;
  roster: Legend[] = [];
  // Match state owns the identities. The ordinary ground chassis handles
  // pathfinding and selection without adding a trainable unit to the factory.
  constructor(sim: Simulation, seats?: LegendSeats) {
    this.sim = sim;
    if (!seats || sim.gameMode !== 'skirmish' || sim.campaignRuntime) return;
    for (const [team, player] of sim.teams.entries()) {
      const faction = player.faction as FactionId;
      const style = seats[team]?.[faction];
      if (!player.isHuman || !Object.hasOwn(LEGENDS, faction) || (style !== 'first' && style !== 'second')) continue;
      const hero = fresh(team, faction, style);
      const yard = this.yard(team);
      if (yard && this.deploy(hero, yard)) this.roster.push(hero);
    }
  }
  // Story powers are scoped to the current battle. Never create a
  // relic, spend the Singularity Core, or consult an earned Skirmish seat here.
  appearance(l: Legend) {
    const rt = this.sim.campaignRuntime;
    if (l.team !== 0 || rt?.definition.commandId !== l.faction) return;
    return campaignLegendMission(rt);
  }
  joinStory(at: Point, inspection?: Unit) {
    const rt = this.sim.campaignRuntime;
    if (!rt || this.active || !campaignLegendMission(rt)) return;
    const scenario = rt.definition;
    if (this.sim.teams[0]?.faction !== scenario.commandId) return;
    const memorial =
      scenario.commandId === 'ironbloom' &&
      (rt.getFlag('ironbloom.venn_alive') === false || rt.getFlag('dw:result:I8:venn') === false);
    const tapping = scenario.commandId === 'glassbone' && rt.getFlag('glassbone.m2.rill_released') === false;
    const hero = fresh(0, scenario.commandId, memorial || tapping ? 'second' : 'first');
    if (inspection) {
      if (scenario.id !== 'glassbone-08' || inspection.team !== 0 || inspection.type !== 'scout' || !living(inspection))
        return;
      this.assign(hero, inspection, false);
    } else if (!this.deploy(hero, at, 'story')) return;
    if (hero.faction === 'rustborn') hero.parts = 4;
    this.roster.push(hero);
    return hero;
  }
  signatureAvailable(l: Legend) {
    return !!l.core || !!this.appearance(l);
  }
  get active() {
    return this.roster.length > 0;
  }
  get(team: number) {
    return this.roster.find((l) => l.team === team);
  }
  unit(id: number) {
    return id ? this.sim.unitById.get(id) : undefined;
  }
  owner(id: number) {
    return id ? this.roster.find((l) => l.id === id) : undefined;
  }
  special(id: number) {
    return (
      !!id &&
      this.roster.some(
        (l) => l.id === id || l.sensor === id || l.heart === id || (this.unit(id)?.decoyOwnerId === l.id && !!l.id)
      )
    );
  }
  bound(id: number) {
    return Boolean(this.owner(id)?.core);
  }
  yard(team: number) {
    return this.sim.buildings.find((b) => b.type === 'yard' && usable(b, team));
  }
  serialize() {
    return this.active ? { roster: structuredClone(this.roster) } : null;
  }
  restore(data?: Record<string, unknown> | null) {
    this.roster = Array.isArray(data?.roster) ? structuredClone(data.roster) : [];
    for (const l of this.roster) {
      const u = this.unit(l.id);
      if (u) this.configure(l, u);
      for (const d of this.sim.units)
        if (d.isDecoy && (d.id === l.heart || d.id === l.sensor || d.decoyOwnerId === l.id)) {
          if (d.id === l.heart || d.id === l.sensor) d.speed = 0;
          d.weapon = null;
          d.popCost = 0;
          d.sight = d.id === l.heart ? 9 : d.id === l.sensor && l.faction === 'glassbone' ? 10 : 0;
        }
    }
  }
  private configure(l: Legend, u: Unit) {
    u.popCost = 0;
    // Scout movement and targeting, with a light sidearm and a fortified hull.
    u.weapon = { damage: 12, range: 11, cooldown: 0.9, projectile: 'tracer', speed: 36, splash: 0, canHitAir: true };
    const hull = l.faction === 'ironbloom' ? 2200 : l.faction === 'rustborn' ? 2050 : 1850;
    // Keep the fitted hull separate from scrap armor on both save and network restore.
    u._baseMaxHp = Math.round(hull * (l.core ? 1.2 : 1));
    const maximum = Math.round(u._baseMaxHp * scrapHpMult(u.scrapTier));
    if (u.maxHp !== maximum && u.maxHp > 0) u.hp = Math.min(maximum, (u.hp * maximum) / u.maxHp);
    u.maxHp = maximum;
    u.speed = l.faction === 'glassbone' ? 7 : 5.2;
    u.sight = l.faction === 'glassbone' ? 11 + Math.min(6, Math.floor(l.still)) : 10;
    u.vetRank = 0;
    u.vetXp = 0;
  }
  private deploy(l: Legend, at: Point, recovery: 'yard' | 'field' | 'story' = 'yard') {
    const u = this.sim.spawnUnit(l.team, 'scout', at.x, at.z + (recovery === 'yard' ? 5 : 0));
    if (!u) return false;
    this.assign(l, u, recovery === 'field');
    return true;
  }
  private assign(l: Legend, u: Unit, field: boolean) {
    // Field recovery and Yard rebuilds both replace the original chassis.
    registerNamedHeroUnit(this.sim, u, LEGENDS[l.faction].name);
    l.id = u.id;
    l.x = u.x;
    l.z = u.z;
    l.repair = 0;
    l.reviveAt = 0;
    this.configure(l, u);
    u.hp = field ? Math.round(u.maxHp * 0.4) : u.maxHp;
  }
  private flash(l: Legend, at: Point, radius = 5) {
    this.sim.pushEffect({
      type: 'emp_ring',
      x: at.x,
      y: this.sim.map.getHeightAtWorld(at.x, at.z) + 0.4,
      z: at.z,
      radius,
      color: LEGENDS[l.faction].color,
      life: 0.75,
      maxLife: 0.75,
    });
  }
  private controlled(l: Legend) {
    const u = this.unit(l.id);
    return living(u) && u.team === l.team && u.empTimer <= 0 && l.disabledUntil <= this.sim.time ? u : undefined;
  }
  eligibleAlly(u: Unit, team: number) {
    return (
      living(u) &&
      u.team === team &&
      !this.special(u.id) &&
      !u.isDecoy &&
      !u.flying &&
      !u.hasRelicId &&
      !u.passengerCount &&
      !isCampaignConvoyUnit(this.sim, u.id) &&
      !excludedVehicles.has(u.type)
    );
  }
  private nearby(l: Legend, range = 12) {
    return this.sim.units.filter((u) => this.eligibleAlly(u, l.team) && distance(u, l) <= range);
  }
  private lastWitness(l: Legend) {
    const rt = this.sim.campaignRuntime;
    if (
      l.faction === 'glassbone' &&
      this.appearance(l) === 'glassbone-08' &&
      rt?.getFlag('dw:revision') === FIELD_REVISION
    )
      return rt;
  }
  private recallTarget(l: Legend) {
    const sensor = this.unit(l.sensor);
    if (living(sensor)) return sensor;
    // The bath mirror is already installed when Pell arrives. Street Eyes
    // still takes precedence, and flooding the baths cuts off this exit.
    const rt = this.lastWitness(l);
    if (!rt) return;
    const valve = this.sim.buildingById.get(Number(rt.getFlag('dw:site:valve')));
    if (!valve || valve.hp <= 0 || valve.team === l.team) return;
    const mirror = this.sim.buildingById.get(Number(rt.getFlag('dw:site:mirror')));
    return mirror && mirror.hp > 0 && mirror.team === l.team ? mirror : undefined;
  }
  private recallParty(l: Legend) {
    const party = this.nearby(l);
    const courier = this.lastWitness(l)?.getFlag('dw:courier');
    const seat = party.findIndex((u) => u.id === courier);
    if (seat > 0) party.unshift(...party.splice(seat, 1));
    return party.slice(0, 5).map((u) => u.id);
  }
  private vehicles(l: Legend) {
    // The three Shard Skimmers on the stair mission use the droid
    // chassis. Pell can project them even in this yardless chapter.
    const skimmers = this.appearance(l) === 'glassbone-08';
    return this.nearby(l).filter((u) => u.category === 'vehicle' || (skimmers && u.type === 'droid'));
  }
  socket(l: Legend, coreId?: number) {
    const u = this.unit(l.id);
    if (this.sim.campaignRuntime || !living(u) || l.core || u.hasRelicId || this.sim.mutators.relics === false) return;
    return this.sim.relics.relics.find(
      (r) =>
        r.socketTeam === l.team &&
        r.carrierId == null &&
        (coreId === undefined || r.id === coreId) &&
        this.sim.buildings.some(
          (b) =>
            b.id === r.socketBuildingId &&
            (b.type === 'yard' || b.type === 'tech') &&
            usable(b, l.team) &&
            Math.hypot(
              Math.max(0, Math.abs(u.x - b.x) - (b.w * TILE_SIZE) / 2),
              Math.max(0, Math.abs(u.z - b.z) - (b.h * TILE_SIZE) / 2)
            ) <= 4.5
        )
    );
  }
  private markTarget(l: Legend, point: Point) {
    return closest(
      this.sim.units.filter(
        (u) =>
          living(u) &&
          this.sim.isEnemyTeam(l.team, u.team) &&
          distance(l, u) <= 9 * TILE_SIZE &&
          distance(point, u) < 4 &&
          this.sim.getTeamFog(l.team).isWorldVisible?.(u.x, u.z) &&
          !isEnemyUnitConcealedToViewer(u, this.sim, l.team)
      ),
      point
    );
  }
  private broken(l: Legend) {
    return closest(
      this.vehicles(l).filter((u) => u.hp < u.maxHp * 0.4),
      l
    );
  }
  private wreck(l: Legend, id?: number) {
    return closest(
      l.wrecks.filter(
        (w) =>
          w.until > this.sim.time &&
          (id === undefined || w.pile === id) &&
          distance(l, w) <= 12 &&
          this.sim.scrapFields.some((f) => f.id === w.pile && f.amount >= w.amount && f.amount > 0)
      ),
      l
    );
  }
  private canBuild(l: Legend, w?: Wreck) {
    if (!w || this.sim.teams[l.team].alloy < w.cost) return false;
    // R8's convoy has no Yard. Reclaiming a fallen escort restores an
    // existing crew slot, even with zero capacity for ordinary recruitment.
    if (
      l.faction === 'rustborn' &&
      this.appearance(l) === 'rustborn-08' &&
      this.sim.campaignRuntime?.getFlag('dw:revision') === FIELD_REVISION
    )
      return true;
    const pop = this.sim.getPopUsage(l.team);
    return pop.used + pop.queued + (UNITS[w.type]?.popCost ?? 1) <= pop.cap;
  }
  private inPhoto(l: Legend) {
    return this.sim.units.filter((u) => living(u) && u.team === l.team && !u.isDecoy && distance(u, l) <= 12);
  }
  private redistribution(l: Legend) {
    const friends = this.inPhoto(l).filter((u) => u.maxShieldHp);
    return {
      donors: friends.filter((u) => u.hp >= u.maxHp * 0.6 && (u.shieldHp ?? 0) > 1),
      patients: friends.filter((u) => u.hp < u.maxHp * 0.4 && (u.shieldHp ?? 0) < (u.maxShieldHp ?? 0)),
    };
  }
  canAct(team: number, p: Record<string, unknown>): boolean {
    const l = this.get(team),
      ts = this.sim.teams[team],
      now = this.sim.time,
      a = p.action;
    if (!l || !ts || ts.defeated || l.channel || typeof a !== 'number' || !Number.isInteger(a) || a < 0 || a > 4)
      return false;
    if (a === 4) return !l.id && now >= l.reviveAt && !!this.yard(team) && ts.credits >= 450;
    const u = this.controlled(l);
    if (!u || (l.stanceUntil > now && !(l.faction === 'ironbloom' && a === 1))) return false;
    if (a === 3) return typeof p.coreId === 'number' && !!this.socket(l, p.coreId);
    if (
      a >= LEGENDS[l.faction].actions.length ||
      now < l.ready[a] ||
      (a === LEGENDS[l.faction].actions.length - 1 && !this.signatureAvailable(l))
    )
      return false;
    const x = typeof p.x === 'number' ? p.x : 0,
      z = typeof p.z === 'number' ? p.z : 0;
    if (
      this.needsPoint(l, a) &&
      (typeof p.x !== 'number' ||
        typeof p.z !== 'number' ||
        !Number.isFinite(x + z) ||
        x < 0 ||
        z < 0 ||
        x >= WORLD_SIZE ||
        z >= WORLD_SIZE)
    )
      return false;
    switch (l.faction) {
      case 'glassbone':
        return a === 0 || (a === 1 ? this.vehicles(l).length > 0 : !!this.recallTarget(l) && !!this.nearby(l).length);
      case 'aurelia': {
        if (a === 1) return !!this.markTarget(l, { x, z });
        if (a === 2) return this.inPhoto(l).some((v) => (v.shieldHp ?? 0) > 0);
        const { patients, donors } = this.redistribution(l);
        return !!patients.length && !!donors.length;
      }
      case 'rustborn':
        return a === 0 ? l.parts > 0 : a === 1 ? !!this.broken(l) : this.canBuild(l, this.wreck(l));
      default:
        return true;
    }
  }
  needsPoint(l: Legend, a: number) {
    return a === 1 && ['glassbone', 'ironbloom', 'aurelia'].includes(l.faction);
  }
  act(team: number, p: Record<string, unknown>) {
    if (!this.canAct(team, p)) return false;
    const l = this.get(team)!,
      a = Number(p.action),
      now = this.sim.time;
    if (a === 4) {
      if (!this.deploy(l, this.yard(team)!)) return false;
      this.sim.teams[team].credits -= 450;
      return true;
    }
    const u = this.unit(l.id)!;
    const channel = (kind: Channel['kind'], duration: number, target: number, passengers: number[] = []) => {
      l.channel = { kind, target, ends: now + duration, x: u.x, z: u.z, hp: u.hp, passengers };
    };
    if (a === 3) {
      channel('awaken', 20, Number(p.coreId));
      this.flash(l, u);
      return true;
    }
    const point = { x: typeof p.x === 'number' ? p.x : u.x, z: typeof p.z === 'number' ? p.z : u.z };
    switch (l.faction) {
      case 'ironbloom':
        if (a === 0) l.stanceUntil = now + 12;
        else {
          l.angle = Math.atan2(point.x - u.x, point.z - u.z);
          l.gateUntil = now + 15;
          l.barrier = 600;
        }
        break;
      case 'glassbone':
        if (a === 0) this.place(l, false, 45);
        if (a === 1)
          for (const v of this.vehicles(l).slice(0, 6)) {
            const d = this.echo(l, v, v.type, 10, 1);
            if (d) this.sim.issueMove([d.id], point.x, point.z, { attackMove: false });
          }
        if (a === 2) channel('recall', 3, this.recallTarget(l)!.id, this.recallParty(l));
        break;
      case 'chitin':
        if (a === 0) this.place(l, false, 35);
        if (a === 1) {
          for (const other of this.roster)
            if (other.id && this.sim.isEnemyTeam(team, other.team) && distance(l, other) <= 14)
              other.disabledUntil = now + 10;
          for (const v of this.sim.units)
            if (
              living(v) &&
              this.sim.isEnemyTeam(team, v.team) &&
              distance(v, u) <= 14 &&
              ['engineer', 'repair', 'medic', 'shield'].includes(v.type)
            )
              v.empTimer = Math.max(v.empTimer, 5);
        }
        if (a === 2) this.place(l, true, 40);
        break;
      case 'aurelia':
        if (a === 0) {
          const { donors, patients } = this.redistribution(l);
          for (const d of donors) {
            let supply = (d.shieldHp ?? 0) / 2;
            for (const v of patients) {
              const delta = Math.min(supply, (v.maxShieldHp ?? 0) - (v.shieldHp ?? 0));
              v.shieldHp = (v.shieldHp ?? 0) + delta;
              d.shieldHp = (d.shieldHp ?? 0) - delta;
              supply -= delta;
            }
          }
        }
        if (a === 1) {
          const v = this.markTarget(l, point)!;
          l.mark = { x: v.x, z: v.z, yaw: v.yaw, until: now + 18 };
        } else if (a === 2)
          l.photo = { x: u.x, z: u.z, until: now + 6, shields: this.inPhoto(l).map((v) => [v.id, v.shieldHp ?? 0]) };
        break;
      case 'rustborn':
        if (a === 0) {
          l.stanceUntil = now + 18;
          l.pulse = 0;
        }
        if (a === 1) {
          l.boost = this.broken(l)!.id;
          l.boostUntil = now + 8;
        }
        if (a === 2) channel('garage', 12, this.wreck(l)!.pile);
        break;
    }
    l.ready[a] =
      now + (a === LEGENDS[l.faction].actions.length - 1 ? (l.faction === 'chitin' ? 135 : 120) : a === 0 ? 60 : 75);
    this.flash(l, u, 10);
    return true;
  }
  private echo(l: Legend, p: Point, type: string, duration: number, hp: number) {
    const d = this.sim.spawnUnit(l.team, type, p.x, p.z);
    if (d) {
      d.isDecoy = true;
      d.decoyOwnerId = l.id;
      d.decoyTimer = duration;
      d.hp = d.maxHp = hp;
      d.weapon = null;
      d.sight = 0;
      d.popCost = 0;
      d.shieldHp = d.maxShieldHp = 0;
    }
    return d;
  }
  private place(l: Legend, heart: boolean, duration: number) {
    const key = heart ? 'heart' : 'sensor',
      prev = this.unit(l[key]);
    if (prev) prev.hp = 0;
    const d = this.echo(l, l, 'scout', duration, heart ? 380 : 90);
    if (d) {
      l[key] = d.id;
      d.sight = heart ? 9 : l.faction === 'glassbone' ? 10 : 0;
      d.speed = 0;
    }
  }
  private advance(l: Legend, u: Unit) {
    const c = l.channel!;
    const target = c.kind === 'recall' ? this.recallTarget(l) : undefined;
    const wreck = c.kind === 'garage' ? this.wreck(l, c.target) : undefined;
    const socket = c.kind === 'awaken' ? this.socket(l, c.target) : undefined;
    const valid =
      c.kind === 'awaken' ? !!socket : c.kind === 'garage' ? this.canBuild(l, wreck) : target?.id === c.target;
    if (!valid || distance(c, u) > 0.85 || u.hp < c.hp || !this.controlled(l)) {
      l.channel = null;
      return;
    }
    if (this.sim.time < c.ends) return;
    l.channel = null;
    if (socket) {
      // Keep the original entry in circulation. canAct and advance check the
      // same socket, so another action can take it until this tick.
      l.core = socket.id;
      Object.assign(socket, {
        socketTeam: -1,
        socketBuildingId: null,
        carrierTeam: l.team,
        carrierId: l.id,
        exposed: false,
        x: u.x,
        y: u.y,
        z: u.z,
      });
      this.sim.relics.markNetDirty();
      this.configure(l, u);
      this.sim.pushEffect({
        type: 'emp_ring',
        x: u.x,
        y: u.y,
        z: u.z,
        radius: 8,
        color: '#ffe685',
        life: 1.6,
        maxLife: 1.6,
      });
      this.flash(l, u, 14);
    } else if (wreck) {
      const pile = this.sim.scrapFields.find((f) => f.id === wreck.pile);
      const rebuilt = pile && this.sim.spawnUnit(l.team, wreck.type, wreck.x, wreck.z);
      if (!rebuilt || !pile) return;
      pile.amount = 0;
      this.sim.teams[l.team].alloy -= wreck.cost;
      rebuilt.hp = Math.round(rebuilt.maxHp * 0.4);
      rebuilt.vetRank = 0;
      rebuilt.vetXp = 0;
      this.flash(l, rebuilt);
    } else if (target) {
      const landings: Point[] = [];
      for (const id of c.passengers) {
        const v = this.unit(id);
        if (!v || !this.eligibleAlly(v, l.team) || distance(v, u) > 12) continue;
        for (let i = 0; i < 24; i++) {
          const x = target.x + Math.sin(i * 2.4) * (2 + i * 0.2),
            z = target.z + Math.cos(i * 2.4) * (2 + i * 0.2);
          if (
            !this.sim.pathfinder.isWorldWalkable(x, z, {
              teamAlliance: this.sim._getAlliance(l.team),
              teamId: l.team,
              movementClass: v.movementClass,
            }) ||
            landings.some((p) => distance(p, { x, z }) < 2)
          )
            continue;
          landings.push({ x, z });
          v.x = v.prevX = x;
          v.z = v.prevZ = z;
          v.y = movementHeight(this.sim, v, x, z);
          this.sim.issueMove([id], x, z, { attackMove: false });
          this.flash(l, v, 2);
          break;
        }
      }
    }
  }
  onDeath(v: Unit, pileId?: number) {
    const now = this.sim.time;
    const fallen = this.owner(v.id);
    for (const l of this.roster) {
      if (l === fallen) {
        this.sim.relics.dropLegendCore(v);
        for (const id of [l.sensor, l.heart]) {
          const d = this.unit(id);
          if (d) d.hp = 0;
        }
        Object.assign(l, fresh(l.team, l.faction, l.style), {
          x: v.x,
          z: v.z,
          reviveAt: now + 90,
          ready: l.ready,
          nextSave: l.nextSave,
        });
        continue;
      }
      if (fallen || !this.controlled(l) || v.isDecoy || this.special(v.id)) continue;
      if (l.faction === 'chitin' && v.team === l.team) {
        const h = this.unit(l.heart);
        if (living(h) && distance(v, h) < 12) {
          h.hp = Math.min(h.maxHp, h.hp + 35);
          this.heal(l, h, 10, 32);
        }
      }
      if (l.faction !== 'rustborn' || v.flying || v.category !== 'vehicle' || distance(l, v) > 15) continue;
      l.parts = Math.min(6, l.parts + 1);
      const pile = this.sim.scrapFields.find((f) => f.id === pileId);
      if (
        pile &&
        v.team === l.team &&
        !v.hasRelicId &&
        !v.passengerCount &&
        !isCampaignConvoyUnit(this.sim, v.id) &&
        !excludedVehicles.has(v.type)
      ) {
        l.wrecks.push({
          x: v.x,
          z: v.z,
          pile: pile.id,
          amount: pile.amount,
          type: v.type,
          cost: Math.ceil((UNITS[v.type]?.alloyCost ?? 0) * 0.5),
          until: now + 40,
        });
      }
    }
  }
  // Use the live position, including movement since the last Legend tick.
  auraSource(l: Legend, u: UnitState) {
    if (u.team !== l.team || u.id === l.id || u.isDecoy || u.hp <= 0 || u.garrisonedIn) return;
    const hero = this.controlled(l);
    if (hero && distance(hero, u) <= LEGEND_RADIUS) return hero;
  }
  fireRate(u: UnitState) {
    if (!this.active) return 1;
    const l = this.get(u.team);
    return l?.faction === 'glassbone' && this.auraSource(l, u) ? 1.1 : 1;
  }
  mobility(u: UnitState) {
    if (!this.active) return 1;
    const l = this.get(u.team);
    if (!l) return 1;
    if (l.heart === u.id || l.sensor === u.id) return 0;
    if (l.faction !== 'rustborn') return 1;
    if (l.id === u.id) return l.stanceUntil > this.sim.time ? 0 : 1;
    if (l.boost === u.id && l.boostUntil > this.sim.time) return 1.5;
    return this.auraSource(l, u) ? 1.1 : 1;
  }
  production(b: Building) {
    const l = this.get(b.team);
    if (!l || !this.controlled(l)) return 1;
    if (l.faction === 'ironbloom' && b.hp < b.maxHp * 0.3 && distance(l, b) < 12) return 1.2;
    const ts = this.sim.teams[b.team];
    if (l.faction !== 'aurelia' || !ts.lowPower || !factory(b)) return 1;
    const facilities = this.sim.buildings
      .filter((v) => usable(v, b.team) && factory(v))
      .sort((a, c) => distance(a, l) - distance(c, l));
    if (facilities.length < 2 || distance(facilities[0], l) > 12) return 1;
    return facilities[0] === b ? 1 / Math.max(0.5, ts.powerFactor) : facilities.at(-1) === b ? 0 : 1;
  }
  intercept(v: Unit | Building, source: AttackerLike | null, damage: number) {
    if (!source || source.team === undefined || !this.sim.isEnemyTeam(v.team, source.team)) return damage;
    const now = this.sim.time;
    let reduction = 0;
    for (const l of this.roster) {
      if (l.faction !== 'ironbloom' || !this.sim.isAllyTeam(l.team, v.team)) continue;
      const hero = this.controlled(l);
      if (!hero) continue;
      const range = distance(hero, v);
      const covered = v.kind === 'unit' && this.auraSource(l, v);
      if (covered) {
        // React to wounded troops automatically. A player may still call for
        // protection early. Both paths share the same timers and capacity.
        if (v.hp <= v.maxHp * 0.5 && source.x != null && source.z != null && now >= l.ready[1])
          this.act(l.team, { action: 1, x: source.x, z: source.z });
        if (v.hp <= v.maxHp * 0.75 && now >= l.ready[0]) this.act(l.team, { action: 0 });
        reduction = Math.max(reduction, l.stanceUntil > now ? 0.3 : 0.15);
      }
      if (!covered && range > 12) continue;
      if (l.gateUntil > now && l.barrier > 0 && source.x != null && source.z != null) {
        const dx = Math.sin(l.angle),
          dz = Math.cos(l.angle);
        const start = (source.x - hero.x) * dx + (source.z - hero.z) * dz;
        const end = (v.x - hero.x) * dx + (v.z - hero.z) * dz;
        if (start > 2 && end <= 2) {
          const absorbed = Math.min(l.barrier, damage);
          damage -= absorbed;
          l.barrier -= absorbed;
        }
      }
      if (l.stanceUntil > now) reduction = Math.max(reduction, 0.3);
      if (v.kind === 'building' && l.nextSave <= now && v.hp - damage * (1 - reduction) <= 0 && v.buildProgress >= 1) {
        l.nextSave = now + 60;
        this.flash(l, v);
        return Math.max(0, v.hp - 1);
      }
    }
    return damage * (1 - reduction);
  }
  hurt(unit: Unit) {
    const hero = this.owner(unit.id);
    if (hero?.channel) hero.channel = null;
  }
  private heal(l: Legend, p: Point, r: number, amount: number) {
    for (const v of this.sim.units)
      if (living(v) && !v.isDecoy && v.team === l.team && distance(v, p) < r) v.hp = Math.min(v.maxHp, v.hp + amount);
  }
  private pulse(l: Legend, now: number) {
    l.pulse = now + 1;
    if (l.faction === 'chitin' || l.faction === 'aurelia') {
      for (const u of this.sim.units) {
        if (!this.auraSource(l, u)) continue;
        if (l.faction === 'chitin') u.hp = Math.min(u.maxHp, u.hp + 5);
        else if (u.maxShieldHp && !u.empTimer) u.shieldHp = Math.min(u.maxShieldHp, (u.shieldHp ?? 0) + 6);
      }
    }
    if (l.faction === 'rustborn' && l.stanceUntil > now && l.parts) {
      const damaged = this.vehicles(l).filter((v) => v.hp < v.maxHp);
      if (damaged.length) {
        l.parts--;
        for (const v of damaged) v.hp = Math.min(v.maxHp, v.hp + 50);
      }
    }
    if (l.faction !== 'chitin') return;
    const heart = this.unit(l.heart),
      shell = this.unit(l.sensor);
    if (living(heart)) this.heal(l, heart, 12, 12);
    if (living(shell)) {
      const moving = this.sim.units.find(
        (v) =>
          living(v) && this.sim.isEnemyTeam(l.team, v.team) && distance(v, shell) < 16 && Math.hypot(v.vx, v.vz) > 0.5
      );
      if (moving)
        l.mark = { x: shell.x, z: shell.z, yaw: Math.atan2(moving.x - shell.x, moving.z - shell.z), until: now + 2 };
    }
    l.trails = l.trails.filter((t) => t.until > now);
    for (const v of this.nearby(l).slice(0, 12))
      if (Math.hypot(v.vx, v.vz) > 0.3) l.trails.push({ x: v.x, z: v.z, until: now + 4 });
    for (const v of this.sim.units)
      if (living(v) && v.team === l.team && !v.isDecoy && l.trails.some((t) => distance(v, t) < 3))
        v.hp = Math.min(v.maxHp, v.hp + 5);
  }
  update(dt: number) {
    const now = this.sim.time;
    for (const l of this.roster) {
      if (this.sim.teams[l.team].defeated && !l.id) continue;
      if (!l.id) {
        const medic = this.sim.units.some(
          (v) => living(v) && v.team === l.team && v.isEngineer && !v.empTimer && distance(v, l) < 4
        );
        l.repair = medic ? l.repair + dt : 0;
        if (l.repair >= 8) this.deploy(l, l, 'field');
        continue;
      }
      const u = this.unit(l.id);
      if (u?.garrisonedIn && u.hp > 0) continue;
      if (!living(u)) {
        if (u) this.onDeath(u);
        else {
          if (l.core) this.sim.relics.dropFromCarrier(l.id, 'killed');
          l.id = l.core = 0;
          l.reviveAt = now + 90;
          l.channel = null;
        }
        continue;
      }
      if (l.core) {
        const core = this.sim.relics.relics.find((c) => c.id === l.core);
        if (core && (core.x !== u.x || core.y !== u.y || core.z !== u.z)) {
          core.x = u.x;
          core.y = u.y;
          core.z = u.z;
          this.sim.relics.markNetDirty();
        }
      }
      if (l.channel) this.advance(l, u);
      l.still = distance(l, u) > 0.01 ? 0 : l.still + dt;
      l.x = u.x;
      l.z = u.z;
      if (l.faction === 'glassbone') u.sight = 11 + Math.min(6, Math.floor(l.still));
      if (l.mark && l.mark.until < now) l.mark = null;
      if (l.wrecks.length) l.wrecks = l.wrecks.filter((w) => w.until > now);
      if (!this.controlled(l)) {
        l.photo = null;
        continue;
      }
      if (l.pulse <= now) this.pulse(l, now);
      if (l.photo && l.photo.until <= now) {
        for (const [id, amount] of l.photo.shields) {
          const v = this.unit(id);
          if (living(v) && v.team === l.team && distance(v, l.photo) <= 12)
            v.shieldHp = Math.min(v.maxShieldHp ?? 0, Math.max(v.shieldHp ?? 0, amount));
        }
        this.flash(l, l.photo, 12);
        l.photo = null;
      }
    }
  }
}
