import { isEligibleCarrier } from '../../../../relicSystem.js';
import type { SimRelicEntry } from '../../../../types.js';
import type { Simulation, SimBuildingState } from '../../../../simulation.js';
import { distance, armed, live, seconds, type Battle, type Cell } from '../battle.js';
import { erupt } from '../brood/colony.js';

export interface Custody {
  core: SimRelicEntry;
  cell: Cell;
  owner: number;
  installed: boolean;
  powered: boolean;
  clear: boolean;
  message: string;
  warning: string;
}
export function seedStoryCore(sim: Simulation) {
  const rt = sim.campaignRuntime;
  if (rt?.getFlag('dw:storyCore') !== true) return;
  const x = rt.getFlag('dw:originalX'),
    z = rt.getFlag('dw:originalZ');
  if (typeof x !== 'number' || typeof z !== 'number') return;
  const item = sim.relics.spawnRelicAt?.(x, z, { source: 'pentad', expose: true, force: true, revealAt: 0 });
  if (!item) throw new Error('Could not seat the Singularity Core.');
  rt.setFlag('dw:original', item.id);
}

export function vault(b: Battle, cell: Cell, team: number, lines: Cell[]) {
  const plate = b.health(b.post('plate', cell, 'Core socket', team, 'tech', 'prize'), 4850);
  b.set('vault', cell);
  // The original sits on the apron, not inside the collision footprint.
  b.set('originalX', plate.x);
  b.set('originalZ', plate.z + plate.h + 3);
  for (const [i, c] of lines.entries()) {
    const faction = b.op.enemies[i];
    const raider = b.op.code === 'C9' && i >= 2;
    const link = b.post(
      'link' + (i + 1),
      c,
      raider ? 'Junction kit' : faction === 'chitin' ? 'Deep conduit' : 'Return line',
      i + 1,
      'power',
      'support'
    );
    b.health(link, raider ? 1450 : 2300);
  }
}

// A breach that is already under way stays on its announced tile,
// even if defenders clear the original target. The deep conduit is
// the supply line. Taking it seals the mouths that have yet to open.
export function conduitAttack(
  b: Battle,
  key: string,
  trigger: boolean,
  cell: Cell,
  troops: readonly string[],
  to: Cell,
  warning: number
) {
  const name = 'mouth:' + key;
  const pending = b.flag(name) === 'warning';
  if (!trigger && !pending) return;
  if (b.owns('link2', 2)) {
    erupt(b, key, 2, cell, troops, to, warning);
  } else if (pending) {
    if (b.owns(name, 2)) b.strike(name);
    b.set(name, 'sealed');
  }
}

function online(b: Battle, x: SimBuildingState | undefined) {
  return !!x && x.hp > 0 && !x.poweredOff && x.buildProgress >= 1 && x.empTimer <= 0 && !b.sim.teams[x.team].lowPower;
}

// A dropped Core and its beacon are public. Hostile crews may see the
// signal, never the surrounding force. The same ordinary vault theft,
// death, transport restrictions and slowed carry apply to all five sides.
function recovery(b: Battle, item: SimRelicEntry, team: number, owner: number) {
  if (!b.every('recover:' + team, 2.3, 9 + 5 * team)) return;
  const link = b.buildings.find(
    (x) => x.team === team && x.hp > 0 && b.sites.some((s) => s.key.startsWith('link') && s.id === x.id)
  );
  const key = 'recovery:' + team;
  if (!link) {
    b.set(key, 0);
    return;
  }
  const carrier = item.carrierId != null ? b.sim.unitById.get(item.carrierId) : undefined;
  if (owner === team) {
    b.set(key, 0);
    if (!carrier) return;
    const sites = b.buildings.filter(
      (x) => x.team === team && x.hp > 0 && (x.type === 'yard' || x.type === 'tech') && online(b, x)
    );
    const home = sites.sort((a, d) => distance(carrier, a) - distance(carrier, d))[0] ?? link;
    b.send(carrier.id, home);
    return;
  }
  const vault = item.socketBuildingId != null ? b.sim.buildingById.get(item.socketBuildingId) : undefined;
  const candidates = b.units.filter(
    (u) => u.team === team && live(u) && !b.sim.legends.special(u.id) && isEligibleCarrier(u)
  );
  const score = (u: (typeof candidates)[number]) =>
    distance(u, item) - (u.type === 'engineer' ? (vault ? 480 : 75) : 0);
  const crew = candidates.find((u) => u.id === b.n(key)) ?? candidates.sort((a, c) => score(a) - score(c))[0];
  if (!crew) {
    b.set(key, 0);
    return;
  }
  b.set(key, crew.id);
  if (vault && b.sim.teamFogs[team]?.isWorldVisible?.(vault.x, vault.z)) {
    if (crew.type === 'engineer' && distance(crew, vault) < 8) {
      const stolen = b.sim.relics.infiltrateSocket?.(crew, vault);
      if (stolen?.length) return;
    }
    b.sim.issueAttack(crew.id, vault.id, { requireSight: true });
  } else b.send(crew.id, item, !!carrier);
}

function enemyLoad(b: Battle, owner: number, item: SimRelicEntry, powered: boolean) {
  const lines = b.sites.filter((s) => s.key.startsWith('link'));
  const link = lines.map((s) => b.building(s.key)).find((x) => x?.team === owner && online(b, x));
  const prior = b.n('lastOwner', -1);
  if (prior !== owner) {
    b.set('lastOwner', owner);
    b.set('hostileLoad', 0);
  }
  if (owner <= 0) return '';
  const faction = b.op.enemies[owner - 1];
  const holder = faction[0].toUpperCase() + faction.slice(1);
  if (!link || !powered) return holder + ' has the Core · return line offline';
  const full = b.gentle ? 120 : b.hard ? 62 : 86;
  const t = b.add('hostileLoad', b.dt);
  const point = b.cell(link);
  // A charging circuit is a visible signal. A marker references the
  // surveyed junction, never a hidden unit on either end of the line.
  b.pin(point, 'Cut return line', 'primary', true);
  b.fx('laser', item, link, 9, t / full, t >= full - 10);
  if (t >= full)
    b.fail(
      holder +
        (b.op.code === 'C9'
          ? ' used the Core to burn out the hive.'
          : ' kept the return line powered long enough to fire the Core.')
    );
  return holder + ' firing in ' + seconds(full - t) + ' · cut ' + point;
}

export function custody(b: Battle): Custody {
  const core = b.sim.relics.relics.find((r) => r.id === b.n('original'));
  if (!core) throw new Error('Missing Singularity Core in ' + b.op.id);
  const cell = b.cell(core);
  const plate = b.building('plate');
  const room = b.flag('vault') as Cell;
  const carrier = core.carrierId != null ? b.sim.unitById.get(core.carrierId) : undefined;
  const socket = core.socketBuildingId != null ? b.sim.buildingById.get(core.socketBuildingId) : undefined;
  const owner = carrier?.team ?? socket?.team ?? -1;
  const close = distance(core, plate ?? b.at(room)) < 19;
  const posted = b.secure(plate ?? room, 18);
  const crew = posted && b.troops(plate ?? room, 18).some((u) => !u.flying && u.team === 0);
  if (plate?.team !== 0 && (!socket || socket.id !== plate?.id) && crew && b.hold('switchboard', true, 5) >= 5) {
    if (plate) b.seize('plate');
    else if (b.action('refit-core', 'Refit field socket', room, true))
      b.post('plate', room, 'Field socket', 0, 'tech', 'support');
    if (b.owns('plate') && b.once('plate'))
      b.say(room, 'Taking the control room brought the field socket online.', 'load');
  } else if (!crew) b.hold('switchboard', false, 5);
  const junction =
    owner > 0
      ? b.sites
          .filter((s) => s.key.startsWith('link'))
          .map((s) => b.building(s.key))
          .find((x) => x?.team === owner && distance(core, x) <= 12)
      : undefined;
  const station = socket ?? junction ?? (owner === 0 && plate?.team === 0 && close ? plate : undefined);
  const installed = !!station;
  const powered = online(b, station);
  const clear = !!station && !b.enemy(station, 13, station.team).some(armed);
  const free = owner === -1 && core.socketBuildingId == null && core.carrierId == null;
  if (free) {
    const near = b.units
      .filter((u) => u.team === 0 && isEligibleCarrier(u) && !b.sim.legends.special(u.id) && distance(u, core) < 24)
      .sort((a, d) => distance(a, core) - distance(d, core));
    if (near[0] && b.action('recover', 'Recover Core', cell, true)) b.send(near[0].id, core);
  }
  if (carrier?.team === 0 && b.owns('plate') && !close && b.action('dock', 'Return to socket', room))
    b.send(carrier.id, plate!);
  for (let t = 1; t < b.sim.teams.length; t++) recovery(b, core, t, owner);
  // Finite raiders can take a surviving junction by fighting for it.
  for (const s of b.sites) {
    if (!s.key.startsWith('link')) continue;
    const link = b.building(s.key);
    if (!link) continue;
    const claim = b.units.find(
      (u) => live(u) && u.team !== link.team && u.type === 'engineer' && distance(u, link) < 10
    );
    if (claim && !b.enemy(link, 14, claim.team).some(armed) && b.hold('jumper' + s.id, true, 5) >= 5) {
      b.seize(s.key, claim.team);
      b.set('hold:jumper' + s.id, 0);
    } else if (!claim) b.hold('jumper' + s.id, false, 5);
  }
  const warning = enemyLoad(b, owner, core, powered);
  const message = free
    ? 'Core loose · ' + cell
    : owner > 0
      ? 'Enemy custody · ' + cell
      : !installed
        ? 'Carrier · ' + cell + ' · field socket ' + room
        : !powered
          ? 'Socket unpowered'
          : !clear
            ? 'Socket contested'
            : 'Core secured · ' + cell;
  b.fx('core', core, undefined, 5, 1, powered);
  b.pin(cell, 'Singularity Core', owner === 0 ? 'secondary' : 'primary', owner > 0, core);
  if (!installed && room !== cell) b.pin(room, 'Field socket', 'extract');
  if (owner === 0 && powered) b.save(1, clear);
  return { core, owner, installed, powered, clear, cell, message, warning };
}
