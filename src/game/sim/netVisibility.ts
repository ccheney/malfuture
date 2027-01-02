/** Host-side disclosure policy. Never mutate the shared collection or an earlier baseline. */
import { MAP_SIZE, TILE_SIZE } from '../../engine/math.js';
import { buildingFootprintVisible } from '../fogMemory.js';
import { shouldEnterDefeatedObserver } from '../observerGate.js';
import type { SimNetEvent, Simulation } from '../simulation.js';
import type { NetSnapshot, NetTeamSnapshot, NetWorldState } from '../types.js';
import { isEnemySleeperHiddenToViewer, isEnemyUnitConcealedToViewer } from '../visibilityHelpers.js';
import type { NetCampaignSnapshotFields, NetFactionSnapshotFields } from './netCommands.js';

type Wire = NetSnapshot & NetFactionSnapshotFields & NetCampaignSnapshotFields;
export const guestVisibleSince = new WeakMap<object, number>();
const projectedAudience = new WeakMap<NetSnapshot, number>();
const activeHosts = new WeakSet<Simulation>();
export const baselineMatchesAudience = (snapshot: NetSnapshot, mask: number) =>
  projectedAudience.get(snapshot) === mask;
type Row = unknown[];
type Fields = Record<string, unknown>;
const rows = (data: unknown): Row[] => (Array.isArray(data) ? data : []);
const records = (data: unknown): Fields[] => (Array.isArray(data) ? data : []);

// The mask accounts for live diplomacy, which can differ from the initial alliance number.
// A defeated teammate sees the living allies' vision until the entire alliance is out.
export function snapshotAudience(sim: Simulation, slot: number): number {
  if (!sim.teams?.[slot]) return 0;
  if (
    shouldEnterDefeatedObserver({
      localTeam: slot,
      teams: sim.teams,
      gameOver: sim.gameOver,
      isAllyTeam: (a, b) => sim.isAllyTeam(a, b),
    })
  )
    return -1;
  let mask = 0;
  for (let i = 0; i < sim.teams.length; i++) {
    if (slot === i || sim.isAllyTeam(slot, i)) mask |= 1 << i;
  }
  return mask;
}

function publicTeam(t: NetTeamSnapshot): NetTeamSnapshot {
  // Team rows are partial on the wire (as for delta team patches).
  const { id, name, faction, colorIndex, allianceTeam, isHuman, isWaveDirector, siegeRole, defeated, surrendered } = t;
  return {
    id,
    name,
    faction,
    colorIndex,
    allianceTeam,
    isHuman,
    isWaveDirector,
    siegeRole,
    defeated,
    surrendered,
  } as NetTeamSnapshot;
}

const eventAudience = new WeakMap<object, number>();
type Visible = (x: unknown, z: unknown) => boolean;
type Ally = (team: unknown) => boolean;

function canSeeEvent(ev: Fields, visible: Visible, ally: Ally): boolean {
  const data = (ev.aud ?? ev.fx ?? ev) as Fields;
  switch (ev.k) {
    case 'selSwap':
    case 'loss':
      return ally(ev.team);
    case 'proj':
    case 'beam':
      return visible(ev.x0, ev.z0) && visible(ev.x1, ev.z1);
    case 'prop':
      // Terrain collision changes are global and must agree with world.props.
      return true;
    case 'clearCrystal':
    case 'flat':
      return visible(Number(ev.tx) * TILE_SIZE, Number(ev.tz) * TILE_SIZE);
    case 'aud':
      if (data.wx == null && data.x == null) return ally(data.team) || (data.team == null && data.kind === 'announce');
      return visible(data.wx ?? data.x, data.wz ?? data.z);
    case 'fx':
      if (data.tx != null && !visible(data.tx, data.tz)) return false;
      return visible(data.x, data.z);
    case 'rubble':
    case 'wreck':
    case 'crater':
    case 'removeWreck':
      return visible(data.x ?? data.wx, data.z ?? data.wz);
    default:
      return false;
  }
}

/** Reconnect and packet loss cannot retroactively reveal activity that took place in fog. */
export function rememberEventAudience(sim: Simulation, ev: SimNetEvent): void {
  if (!activeHosts.has(sim) && !sim.teams?.some((t, i) => t.isHuman && i !== sim.localTeam)) return;
  let mask = 0;
  for (let i = 0; i < sim.teams.length; i++) {
    const fog = sim.teamFogs?.[i];
    if (!fog) continue;
    const visible: Visible = (x, z) => typeof x === 'number' && typeof z === 'number' && !!fog.isWorldVisible?.(x, z);
    if (canSeeEvent(ev as unknown as Fields, visible, (t) => sim.isAllyTeam(i, Number(t)))) mask |= 1 << i;
  }
  eventAudience.set(ev, mask);
}

function projectWorld(world: NetWorldState, visible: Visible, ally: Ally): NetWorldState {
  const filterRuns = (runs: number[][], size: number) => {
    const result: number[][] = [];
    for (const run of runs) {
      let part: number[] | undefined;
      for (let i = 1; i < run.length; i++) {
        const index = run[0] + i - 1;
        if (!visible((index % size) * TILE_SIZE, Math.floor(index / size) * TILE_SIZE)) {
          part = undefined;
          continue;
        }
        if (!part) result.push((part = [index]));
        part.push(run[i]);
      }
    }
    return result;
  };
  return {
    after: world.after,
    corners: filterRuns(world.corners, MAP_SIZE + 1),
    scorch: filterRuns(world.scorch, MAP_SIZE),
    props: world.props,
    craters: world.craters.filter((r) => visible(r[0], r[1])),
    rubble: world.rubble.filter((r) => visible(r[1], r[3])),
    wreckage: world.wreckage.filter((r) => visible(r[1], r[3])),
    losses: world.losses.filter((r) => ally(r[3])),
  };
}

function projectUnit(row: Row, friendly: boolean, known: (id: unknown) => boolean): Row {
  const copy = row.slice();
  if (!friendly) {
    // Orders, cargo, harvest sites, carried units and their landing zones are private.
    copy[10] = 0;
    copy[18] = copy[23] = copy[24] = copy[27] = copy[28] = copy[29] = copy[32] = null;
    if (copy.length > 34) copy.length = 34;
  } else {
    if (Array.isArray(copy[18])) copy[18] = records(copy[18]).filter((w) => w.targetId == null || known(w.targetId));
    if (copy[23] != null && !known(copy[23])) copy[23] = copy[24] = null;
    for (const i of [28, 29]) {
      if (copy[i] == null || known(copy[i])) continue;
      copy[i] = null;
      copy[27] = null;
    }
  }
  if (copy[33]) {
    const status = { ...(copy[33] as Fields) };
    if (!friendly) {
      delete status.support;
      delete status.worker;
    }
    if (!known(status.hb)) delete status.hb;
    if (!known(status.do)) delete status.do;
    copy[33] = status;
  }
  return copy;
}

function projectDrone(row: Row, unit: boolean, ally: Ally, visible: Visible, known: (id: unknown) => boolean): Row[] {
  const x = unit ? 5 : 3;
  if (!ally(row[1]) && !visible(row[x], row[x + 2])) return [];
  const copy = row.slice();
  if (!known(copy[2])) copy[2] = null;
  if (!visible(copy[x + 8], copy[x + 10])) {
    copy[x + 7] = 0;
    copy[x + 8] = copy[x];
    copy[x + 9] = copy[x + 1];
    copy[x + 10] = copy[x + 2];
  }
  if (!ally(row[1])) copy.length = unit ? 17 : 14;
  return [copy];
}

function projectStrategy(
  data: Fields,
  ally: Ally,
  known: (id: unknown) => boolean,
  ownUnit: (id: unknown) => boolean,
  visible: Visible
) {
  const privateTeamMap = (value: unknown) =>
    Object.fromEntries(Object.entries((value as Fields) ?? {}).filter(([id]) => ally(Number(id))));
  return {
    marketPrice: data.marketPrice,
    diplomacy: data.diplomacy,
    logisticsDrones: rows(data.logisticsDrones).filter((r) => ally(r[1]) || visible(r[2], r[4])),
    shieldDomes: rows(data.shieldDomes).filter((r) => known(r[0])),
    directives: rows(data.directives).filter((r) => ally(r[0])),
    doctrines: privateTeamMap(data.doctrines),
    wonderStages: privateTeamMap(data.wonderStages),
    wonderVictory: data.wonderVictory,
    bounties: rows(data.bounties).filter((r) => ally(r[0])),
    lockdowns: rows(data.lockdowns).filter((r) => known(r[0])),
    sabotages: rows(data.sabotages).filter((r) => known(r[0])),
    blueprintBuffs: rows(data.blueprintBuffs).filter((r) => ally(r[0])),
    activeTows: rows(data.activeTows).filter((r) => ally(r[1]) && known(r[0])),
    towAuto: rows(data.towAuto).filter((r) => ownUnit(r[0])),
    towAutoFailed: rows(data.towAutoFailed).filter((r) => ownUnit(r[0])),
    towAutoHot: rows(data.towAutoHot).filter((r) => ally(r[0])),
    ugvPatrol: rows(data.ugvPatrol).filter((r) => ownUnit(r[0])),
  };
}

export function projectSnapshot(sim: Simulation, source: Wire, mask: number): Wire {
  activeHosts.add(sim);
  if (mask === -1) return source;
  const ally: Ally = (team) =>
    typeof team === 'number' && team >= 0 && team < sim.teams.length && Boolean(mask & (1 << team));
  // In non-transitive alliances avoid borrowing the vision of an ally's other partners.
  let viewer = sim.teams.findIndex((team, i) => ally(i) && !team.defeated && snapshotAudience(sim, i) === mask);
  if (viewer < 0) viewer = sim.teams.findIndex((team, i) => ally(i) && !team.defeated);
  const fog = viewer >= 0 ? sim.getTeamFog(viewer) : undefined;
  const visible: Visible = (x, z) => typeof x === 'number' && typeof z === 'number' && !!fog?.isWorldVisible?.(x, z);
  const byUnit = new Map(sim.units.map((u) => [u.id, u]));
  const byBuilding = new Map(sim.buildings.map((b) => [b.id, b]));
  const unitRows = source.units.filter((row) => {
    if (ally(row[2])) return true;
    const u = byUnit.get(Number(row[0]));
    return !!u && visible(u.x, u.z) && !isEnemyUnitConcealedToViewer(u, sim, viewer);
  });
  const buildings = source.buildings.flatMap((row) => {
    if (ally(row[2])) return [row];
    const b = byBuilding.get(Number(row[0]));
    if (!fog || !b || !buildingFootprintVisible(fog, b) || isEnemySleeperHiddenToViewer(b, sim, viewer)) return [];
    const copy = row.slice();
    copy[9] = copy[10] = copy[13] = copy[14] = 0;
    copy[21] = copy[22] = null;
    return [copy];
  });
  const ids = new Set([...unitRows, ...buildings].map((r) => r[0]));
  const known = (id: unknown) => ids.has(id);
  const ownUnit = (id: unknown) => ally(byUnit.get(Number(id))?.team);
  const units = unitRows.map((row) => projectUnit(row, ally(row[2]), known));
  const events = source.events?.filter((ev) => {
    const original = eventAudience.get(ev);
    if (original !== undefined && !(original & mask)) return false;
    if (!canSeeEvent(ev, visible, ally)) return false;
    if (ev.k === 'proj' && ((ev.id != null && !known(ev.id)) || (ev.tid != null && !known(ev.tid)))) return false;
    const effect = (ev.aud ?? ev.fx ?? ev) as Fields;
    return ['targetId', 'sourceUnitId', 'unitId', 'buildingId', 'attackerId'].every(
      (k) => effect[k] == null || known(effect[k])
    );
  });
  const sats = source.orbitalSats?.map((sat, team) =>
    ally(team) ? sat : { team, active: false, launchingRockets: [], burnupSats: [] }
  );
  const at = (x: number, z: number) => (row: Row) => visible(row[x], row[z]);
  const crystals = source.crystals && {
    // Sight can change while the underlying crystal grid's version stays fixed.
    version: source.netSeq ?? source.tick,
    tiles: source.crystals.tiles.filter((r) => fog?.grid?.[r[0]] === 2),
    seepReserves: source.crystals.seepReserves.map((reserve, i) => {
      const node = sim.map.seepNodes?.[i];
      return node && visible(node.tx * TILE_SIZE, node.tz * TILE_SIZE) ? reserve : 0;
    }),
  };
  const out: Wire = {
    ...source,
    teams: source.teams.map((t) => (ally(t.id) ? t : publicTeam(t))),
    units,
    buildings,
    events,
    crystals,
    ...(source.world && { world: projectWorld(source.world, visible, ally) }),
    activeSwarms: source.activeSwarms?.flatMap((row) => {
      if (ally(row[1])) return [row];
      if (!visible(row[3], row[5])) return [];
      const copy = row.slice();
      copy[11] = null;
      copy[6] = copy[13] = copy[3];
      copy[16] = copy[14] = copy[4];
      copy[7] = copy[15] = copy[5];
      return [copy];
    }),
    repairDrones: source.repairDrones?.flatMap((r) => projectDrone(r, false, ally, visible, known)),
    unitRepairDrones: source.unitRepairDrones?.flatMap((r) => projectDrone(r, true, ally, visible, known)),
    salvageNodes: source.salvageNodes?.filter((r, i) => {
      const n = sim.salvageNodes[i];
      return ally(r[1]) || (n && visible(n.x, n.z));
    }),
    scrapFields: source.scrapFields?.filter(at(3, 5)),
    orbitalSats: sats,
    orbitalSat: sats?.[0] ?? null,
    structuralBreakups: source.structuralBreakups?.filter(
      (b) => ally(b.team) || (!b.concealed && visible(b.x, b.z) && (!b.crash || visible(b.crash.x, b.crash.z)))
    ),
    reconZones: source.reconZones?.filter((r) => ally(r.team)),
    visionReveals: source.visionReveals?.filter((r) => ally(r.team)),
    slagPools: source.slagPools?.filter(at(2, 3)),
    photonicLinks: source.photonicLinks?.filter((r) => known(r[1]) && known(r[2])),
    scrapCrates: source.scrapCrates?.filter(at(1, 3)),
    craterMines: source.craterMines?.filter((r) => ally(r[1])),
  };
  const visibleObjects = (data: unknown, objects: Fields[] = []) => {
    const seen = new Set(objects.filter((obj) => visible(obj.x, obj.z) || ally(obj.owner)).map((obj) => obj.id));
    return rows(data).filter((row) => seen.has(row[0]));
  };
  if (source.worldMechanics) {
    const w = source.worldMechanics;
    const live = sim.worldMechanics;
    const maglev = live.maglev as { waystations?: Fields[] } | null | undefined;
    out.worldMechanics = {
      ...w,
      techLandmarks: visibleObjects(w.techLandmarks, live.techLandmarks),
      garrisons: visibleObjects(w.garrisons, live.garrisons),
      bridges: visibleObjects(w.bridges, live.bridges),
      holoBridgeTimers: visibleObjects(w.holoBridgeTimers, live.bridges),
      chokes: visibleObjects(w.chokes, live.collapsibleChokes),
      sacredSites: visibleObjects(w.sacredSites, live.sacredSites),
      waystations: visibleObjects(w.waystations, maglev?.waystations),
      skydropCooldowns: Object.fromEntries(
        Object.entries((w.skydropCooldowns as Fields) ?? {}).filter(([team]) => ally(Number(team)))
      ),
    };
  }
  if (source.hazards) {
    const h = source.hazards;
    out.hazards = {
      geoVents: visibleObjects(h.geoVents, sim.hazards.geoVents),
      streetTransformers: visibleObjects(h.streetTransformers, sim.hazards.streetTransformers),
      cryoLeaks: visibleObjects(h.cryoLeaks, sim.hazards.cryoLeaks),
    };
  }
  if (source.disasters)
    out.disasters = {
      ...source.disasters,
      crashedHulks: records(source.disasters.crashedHulks).filter((h) => visible(h.x, h.z)),
      lightningBolts: records(source.disasters.lightningBolts).filter((h) => visible(h.x, h.z)),
    };
  if (source.strategy) out.strategy = projectStrategy(source.strategy, ally, known, ownUnit, visible);
  if (source.sleepers)
    out.sleepers = { sleepers: rows(source.sleepers.sleepers).filter((r) => ally(r[2]) || known(r[1])) };
  if (source.legends) out.legends = { roster: records(source.legends.roster).filter((r) => ally(r.team)) };
  if (source.relics)
    out.relics = {
      ...source.relics,
      relics: rows(source.relics.relics).filter((r) => {
        // Only allies have the Legend roster. Other clients would treat this
        // as ordinary cargo, attach a public beacon and slow the visible unit.
        const carrier = r[4];
        if (typeof carrier === 'number' && sim.legends?.bound(carrier)) return ally(r[5]) && known(carrier);
        return visible(r[1], r[3]) && (carrier == null || known(carrier)) && (r[6] == null || known(r[6]));
      }),
      dropBunkerCooldowns: Object.fromEntries(
        Object.entries((source.relics.dropBunkerCooldowns as Fields) ?? {}).filter(([key]) => known(Number(key)))
      ),
    };
  if (source.caches)
    out.caches = {
      ...source.caches,
      caches: rows(source.caches.caches).filter(at(2, 4)),
      vaults: rows(source.caches.vaults).filter(at(1, 3)),
      neutralEntities: rows(source.caches.neutralEntities).filter(at(3, 5)),
    };
  if (source.doomsday && sim.doomsday && viewer >= 0) {
    const { teams, pendingStrikes } = sim.doomsday.getState(viewer);
    const revealedStrikes = new Set(pendingStrikes.filter((s) => s.revealed).map((s) => s.id));
    // Global objective counts and alerts remain available without sending the
    // buildings or strike destinations behind them.
    const publicTeams = teams.map((t) => {
      if (ally(t.team)) return t;
      const { lowPower: _power, ...objective } = t;
      return { ...objective, cannons: t.cannons.map(({ lowPower: _low, poweredOff: _off, ...c }) => c) };
    });
    out.doomsday = {
      ...source.doomsday,
      publicTelemetry: { teams: publicTeams, pendingStrikes },
      launchers: rows(source.doomsday.launchers).filter((r) => known(r[0])),
      pendingStrikes: rows(source.doomsday.pendingStrikes).filter((r) => revealedStrikes.has(Number(r[0]))),
      announcements: rows(source.doomsday.announcements).map((r) =>
        ally(r[2]) || visible(r[8], r[9]) ? r : [...r.slice(0, 8), null, null, r[10]]
      ),
    };
  } else out.doomsday = null;
  if (source.tacticalGauntlet)
    out.tacticalGauntlet = {
      ...source.tacticalGauntlet,
      unitOrders: records(source.tacticalGauntlet.unitOrders).filter((r) => ownUnit(r.unitId)),
      pendingSkydrops: records(source.tacticalGauntlet.pendingSkydrops).filter((r) => ally(r.team)),
    };
  // The global sequence advances on unseen deaths as well as visible ones.
  delete out.nextDebrisId;
  // The campaign runtime is a save record with private enemy orders and
  // complete terrain. Only the full simulation view may carry it.
  delete out.campaign;
  projectedAudience.set(out, mask);
  return out;
}
