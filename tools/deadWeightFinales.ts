import { act, force, march, train, type Trial } from './deadWeightOrders.js';
import { distance, armed, live, type Battle, type Cell } from '../src/game/sim/operations/war/battle.js';
import type { Plan } from '../src/game/campaign/deadWeight/book.js';
import { fieldReport } from '../src/game/campaign/deadWeight/fieldOrders.js';

type Squad = ReturnType<typeof force>;
function attack(b: Battle, party: Squad, cell: Cell, key: string, capture = false) {
  const target = b.get(key);
  const crew = party.filter((u) => u.isEngineer),
    guns = party.filter((u) => u.weapon && u.type !== 'towrig');
  if (!target || target.team === 0) {
    march(b, cell, [], true, party);
    return;
  }
  if (capture && crew.length && b.visible(target) && 'tx' in target) {
    b.sim.issueEngineerAction(crew[0].id, target.id);
    march(b, cell, [], true, guns);
  } else march(b, cell, [key], true, party);
}

function fieldCrew(b: Battle, party: Squad) {
  const core = b.sim.relics.relics[0];
  const bearer = party.find((u) => u.hasRelicId);
  const engineer = party.find((u) => u.isEngineer && !u.hasRelicId);
  const door = b.building('plate');
  const report = fieldReport(b.rt)!;
  const cell = b.flag('vault') as Cell;
  const vault = b.at(cell);
  if (report.actions.some((a) => a.id === 'refit-core' && a.available)) return act(b, 'refit-core');
  if (bearer) {
    const yard = b.get('yard');
    if (door && door.team === 0) b.send(bearer.id, door);
    else if (yard) b.send(bearer.id, yard);
  }
  const forceHere = party.filter((u) => !u.hasRelicId);
  const goal = bearer ? vault : core;
  const socket = core.socketBuildingId && b.sim.buildingById.get(core.socketBuildingId);
  if (socket && socket.team === 0) return false;
  if (socket && socket.team > 0 && b.visible(socket)) {
    if (engineer) b.sim.issueEngineerAction(engineer.id, socket.id);
    march(
      b,
      goal,
      [],
      true,
      forceHere.filter((u) => u !== engineer)
    );
    if (!engineer)
      b.sim.issueAttack(
        forceHere.map((u) => u.id),
        socket.id,
        { requireSight: true }
      );
  } else {
    if (core.carrierId == null && core.socketBuildingId == null && act(b, 'recover')) return true;
    if (door && door.team !== 0 && engineer && b.visible(door)) b.sim.issueEngineerAction(engineer.id, door.id);
    march(
      b,
      goal,
      [],
      true,
      forceHere.filter((u) => u !== engineer || !door || !b.visible(door))
    );
  }
  return false;
}
function target(b: Battle, plan: Plan, party: Squad) {
  const first = plan === 'A';
  switch (b.op.code) {
    case 'G9':
      if (first) attack(b, party, 'C1', 'receiver', true);
      else if (!b.owns('west')) attack(b, party, 'B3', 'west', true);
      else attack(b, party, 'D3', 'east', true);
      break;
    case 'I9':
      if (first) attack(b, party, 'E5', 'range', true);
      else if (!b.disabled('west')) attack(b, party, 'B2', 'west');
      else attack(b, party, 'D2', 'east');
      break;
    case 'C9':
      if (first) attack(b, party, 'E3', 'clamps', true);
      else if (!b.disabled('west')) attack(b, party, 'B3', 'west');
      else if (!b.disabled('east')) attack(b, party, 'D3', 'east');
      else attack(b, party, 'C4', 'tap', true);
      break;
    case 'A9':
      if (first) attack(b, party, 'A3', 'range', true);
      else attack(b, party, 'E2', !b.disabled('coupler1') ? 'coupler1' : 'coupler2');
      break;
    case 'R9':
      if (!b.owns('collar')) attack(b, party, 'C1', 'collar', true);
      else if (first) attack(b, party, !b.disabled('moor2') ? 'B1' : 'A1', !b.disabled('moor2') ? 'moor2' : 'moor1');
      else if (!b.disabled('toll3')) attack(b, party, 'C4', 'toll3');
      else if (!b.disabled('toll2')) attack(b, party, 'D2', 'toll2');
      else attack(b, party, 'B2', 'toll1');
  }
}
function pilot(plan: Plan): Trial {
  return {
    timeout: 390,
    orders(b, t) {
      const report = fieldReport(b.rt);
      if (!report) return;
      if (b.op.code === 'C9' && plan === 'A' && act(b, 'blind-west')) return;
      if (act(b, 'confirm') || act(b, 'arm-' + plan.toLowerCase())) return;
      if (b.player.lowPower) {
        const home = b.get('yard') ?? b.buildings.find((x) => x.team === 0 && x.hp > 0);
        if (home && t % 4 === 0) {
          const nearby = b.sim.map.worldToTile(home.x, home.z);
          outer: for (let r = 4; r <= 14; r++)
            for (let i = -r; i <= r; i++) {
              for (const [dx, dz] of [
                [r, i],
                [-r, i],
                [i, r],
                [i, -r],
              ]) {
                if (b.sim.canPlaceBuilding(0, 'power', nearby.tx + dx, nearby.tz + dz)) {
                  b.sim.placeBuilding(0, 'power', nearby.tx + dx, nearby.tz + dz);
                  break outer;
                }
              }
            }
        }
      }
      if (!b.player.lowPower) {
        const mechanics = force(b).filter((u) => u.isEngineer).length;
        const needMite =
          (b.op.code === 'C9' && plan === 'A' && !b.owns('clamps') && mechanics < 3) ||
          (b.op.code === 'G9' && plan === 'B' && !b.owns('east') && mechanics < 2);
        if (needMite) train(b, 'droid', ['engineer']);
        else {
          if (b.op.code !== 'R9' || b.player.credits > 950) train(b, 'vehicle', ['tank', 'scout']);
          if (b.op.code !== 'R9' || b.player.credits > 850)
            train(b, 'droid', force(b).some((u) => u.isEngineer) ? ['rocket', 'droid'] : ['engineer']);
        }
      }
      const team = force(b);
      if (b.op.code === 'R9') {
        const load = b.unit('cradle'),
          rigs = team.filter((u) => u.type === 'towrig' || u.type === 'leviathan');
        if (plan === 'A' && act(b, 'rebuild-rig')) return;
        if (load) {
          if (!b.flag('haul') && act(b, 'hitch')) return;
          march(b, b.flag('haul') ? 'C1' : load, [], false, rigs);
        }
      }
      const squad = team.filter((u) => u.type !== 'towrig' && u.type !== 'leviathan');
      const core = b.sim.relics.relics[0];
      const safe = core.socketTeam === 0 || core.carrierTeam === 0;
      const base = b.get('yard');
      const reserve = squad.filter(
        (u) =>
          !u.isEngineer &&
          !u.hasRelicId &&
          base &&
          distance(u, base) < 28 &&
          b.enemy(base, 28).some((e) => armed(e) && b.visible(e) && live(e))
      );
      const ready = squad.filter((u) => !reserve.includes(u));
      const lock =
        b.flag('choice') === plan ||
        report.actions.find((a) => a.id === 'arm-' + plan.toLowerCase())?.reason === 'Socket contested';
      const homeGuard =
        b.op.code === 'I9' && plan === 'B'
          ? ready.filter((u) => armed(u) && !u.hasRelicId && u.type !== 'siege').slice(-5)
          : [];
      if (homeGuard.length && base) march(b, base, [], true, homeGuard);
      const mobile = ready.filter((u) => !homeGuard.includes(u));
      const mid = mobile
        .filter((u) => armed(u) && !u.hasRelicId && u.type !== 'siege')
        .slice(0, b.op.code === 'R9' ? 9 : b.op.code === 'G9' && plan === 'B' && t < 55 ? 18 : 5);
      if (!safe || core.carrierTeam === 0) {
        if (fieldCrew(b, mobile)) return;
      } else {
        const sentries = lock ? mobile : mid;
        const targets = b.enemy(core, 32).filter((u) => b.visible(u));
        const enemy = targets.find((u) => u.isEngineer) ?? targets.find((u) => armed(u) && distance(u, core) < 20);
        if (enemy)
          b.sim.issueAttack(
            sentries.map((u) => u.id),
            enemy.id,
            { requireSight: true }
          );
        else march(b, core, [], true, sentries);
        if (!lock)
          target(
            b,
            plan,
            mobile.filter((u) => !u.hasRelicId && !sentries.includes(u))
          );
      }
      if (b.op.code === 'A9' && t > 25 && !b.flag('run')) act(b, 'descent');
    },
  };
}
export const finales: Record<string, Trial> = {};
for (const code of ['I9', 'G9', 'C9', 'A9', 'R9'])
  for (const route of ['A', 'B'] as const) finales[code + route] = pilot(route);
