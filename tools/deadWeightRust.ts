import { act, capture, construct, force, march, train, type Orders, type Trial } from './deadWeightOrders.js';
import { distance, type Battle } from '../src/game/sim/operations/war/battle.js';
import { friendly, lastLocation, works } from '../src/game/sim/operations/war/scrap/equipment.js';
import { trailer } from '../src/game/sim/operations/war/scrap/workshop.js';

function buildUp(b: Battle) {
  train(b, 'droid', ['rocket', 'droid']);
  train(b, 'vehicle', ['tank', 'scout']);
}

function ambush(bridge: boolean): Orders {
  return (b, t) => {
    if (!bridge) {
      const winch = friendly(b, 'towrig'),
        bikes = friendly(b, 'scout');
      const raiders = force(b).filter((u) => u.type !== 'towrig' && u.type !== 'scout');
      if (!b.flag('blocked')) {
        act(b, 'hook-tail');
        march(b, 'D3', [], false, winch);
        march(b, 'D3', [], false, bikes);
        if (t > 5) march(b, 'D4', [], false, raiders);
      } else if (b.unit('gun')) {
        march(b, 'D4', ['gun'], false, raiders);
        march(b, 'D2', ['armor'], false, [...winch, ...bikes]);
      } else if (b.unit('armor')) march(b, 'D2', ['armor']);
      else march(b, lastLocation(b, 'gun', 'D4'));
      return;
    }
    if (!b.flag('blocked')) {
      act(b, 'cut-east');
      march(b, 'D2', [], false);
      return;
    }
    if (b.unit('tail')) march(b, 'D3', ['tail']);
    else if (b.unit('armor')) march(b, 'D2', ['armor']);
    else if (b.unit('gun')) march(b, 'D4', ['gun'], true);
    else march(b, lastLocation(b, 'gun', 'D4'), [], t % 5 !== 0);
  };
}
function salvage(chain: boolean): Orders {
  return (b, t) => {
    construct(b);
    train(b, 'droid', ['rocket', 'droid']);
    if (!act(b, 'plate')) act(b, 'link');
    const rig = friendly(b, 'towrig');
    const target = chain && b.n('chain') === 1 ? 'E3' : b.n('load') > 0 ? 'B4' : chain ? 'D2' : 'B2';
    march(b, target, [], false, rig);
    const raid = force(b).filter((u) => u.type !== 'towrig');
    const to = t < 34 ? 'D2' : t < 57 ? 'E3' : 'E5';
    march(b, to, ['middle', 'outer'], false, raid);
  };
}
function dies(magnet: boolean): Orders {
  return (b, t) => {
    buildUp(b);
    const tactic = magnet ? 'reverse-magnet' : 'steal-span';
    if (!act(b, tactic)) ['pour-0', 'pour-1', 'pour-2'].some((id) => act(b, id));
    const route = magnet ? [1, 0, 2] : [2, 1, 0];
    const next = route.find((index) => !b.flag('melt' + index));
    if (next === undefined) return;
    const cell = b.get('die' + next) ? (['B1', 'C2', 'D3'] as const)[next] : b.owns('shears') ? 'B3' : 'B5';
    march(b, cell, [], t % 12 !== 0);
  };
}
function harbor(drain: boolean): Orders {
  return (b) => {
    buildUp(b);
    const ship = b.unit('ship');
    if (drain) {
      act(b, 'breach-intake');
      if (!b.disabled('intake')) march(b, 'C2', ['intake']);
      else if (!b.disabled('cordon')) march(b, 'C3', ['cordon']);
      else {
        act(b, 'bait');
        march(b, 'A4', ['ship']);
      }
    } else if (ship) {
      act(b, 'bait');
      march(b, 'A4', ['ship'], false);
    } else march(b, 'C3', ['cordon'], true);
  };
}
function migration(bait: boolean): Orders {
  return (b, t) => {
    buildUp(b);
    if (bait) {
      if (!act(b, 'broadcast-heat') && !act(b, 'take-factory')) act(b, 'battery');
      if (!b.flag('stole') && b.get('ridge')) return march(b, 'E3', [], false);
      // Hold the stolen factory through the counterattack. On Hard the
      // convoy needs a longer regroup before bringing the Brawler south.
      if (t < (b.hard ? 90 : 72)) return march(b, 'E3', [], true);
    } else {
      const trucks = friendly(b, 'mcv');
      if (t === 21) {
        act(b, 'fold');
        const yard = b.building('yard'),
          bay = works(b, 'droidbay')[0];
        if (bay) b.sim.executeNetCommand(0, 'packFacility', { buildingId: bay.id });
        if (yard) b.sim.executeNetCommand(0, 'packYard', { buildingId: yard.id });
      }
      for (const truck of trucks) {
        const yard = !truck.packedBuildingType;
        const goal = truck.packedBuildingType === 'droidbay' ? 'B3' : 'B2';
        if (distance(truck, b.at(goal)) > 12) march(b, goal, [], false, [truck]);
        else if (truck === trailer(b)) act(b, 'unfold');
        else b.sim.executeNetCommand(0, yard ? 'deployMcv' : 'deployTrailer', { unitId: truck.id });
      }
      if (t < 64) {
        march(b, 'B2', [], true);
        if (!trucks.length && t > 20) construct(b, ['power']);
        return;
      }
      if (!b.disabled('bank')) return march(b, 'E4', ['bank'], true);
    }
    if (!b.disabled('barricade')) march(b, 'D4', ['barricade'], true);
    else if (!b.disabled('bank')) march(b, 'E4', ['bank'], true);
    else march(b, 'E5', ['clamp'], true);
  };
}
function cradle(cut: boolean): Orders {
  return (b, t) => {
    train(b, 'droid', ['rocket', 'droid']);
    train(b, 'vehicle', ['siege', 'tank']);
    if (b.disabled('port')) {
      march(b, b.get('cradle') ?? 'C4', [], true);
      return;
    }
    if (!act(b, cut ? 'short' : 'split')) act(b, 'salvo');
    const guns = friendly(b, 'siege');
    const tech = friendly(b, 'scout');
    if (cut && !b.disabled('power')) march(b, 'D2', ['power'], false, tech);
    const crew = force(b).filter((u) => u.type !== 'siege' && (!cut || b.disabled('power') || u.type !== 'scout'));
    // Keep the assault column off the high square. A single orbital strike
    // on the guns can otherwise take out the crews needed to tow the prize.
    // Clear D2 to the north before turning west. Shooting the spotters
    // on the way to the ridge commits the convoy to the other plan.
    if (!cut && t < 26) {
      march(b, 'E1', [], false, crew);
      march(b, 'C1', [], false, guns.slice(0, 1));
      march(b, 'B1', [], false, guns.slice(1));
      return;
    }
    if (cut) march(b, 'C1', [], t > 38, crew);
    else if (b.flag('split')) march(b, 'C4', [], true, crew);
    else march(b, 'B2', [], t > 47, crew);
    march(b, 'C1', [], false, guns.slice(0, 1));
    march(b, cut ? 'C1' : 'B1', [], false, guns.slice(1));
  };
}
function bridges(high: boolean): Orders {
  return (b, t) => {
    const north = !b.disabled('north');
    const depot = north ? 'north' : 'east';
    const cell = north ? 'C1' : 'E2';
    if (high) {
      buildUp(b);
      const guard = force(b)
        .filter((u) => u.type === 'rocket')
        .slice(0, 6);
      const column = force(b).filter((u) => !guard.includes(u));
      march(b, 'A5', [], true, guard);
      if (!b.disabled('high')) {
        act(b, 'drop-high');
        return march(b, 'C2', [], true, column);
      }
      if (!b.disabled(depot)) return march(b, cell, [depot], north || !friendly(b, 'gunship').length, column);
    } else {
      // Against the stronger garrison on hard, release the rear guard
      // early once the northern depot falls and its column withdraws.
      const guns = force(b);
      const ground = guns.filter((u) => !u.flying);
      const home =
        t < 120 && (north || !b.hard)
          ? ground.filter((u) => u.type === 'rocket' || u.type === 'siege').slice(0, 10)
          : [];
      march(b, 'A5', [], true, home);
      // Use the field hangar to replace a lost wing while a depot still has
      // an unused bombing run. A convoy can arrive with fewer escorts.
      const replaceWing = t >= 80 && !friendly(b, 'gunship').length && !b.flag('drop:' + depot);
      train(b, 'vehicle', replaceWing ? ['gunship', 'tank'] : ['tank']);
      train(b, 'droid', ['rocket', 'droid']);
      // Give infantry a head start so they arrive during the EMP at C1.
      // Bombing E2 early would call its defenders home before we get there.
      const target = b.get(depot);
      if (target && target.team !== 0 && t >= 15 && (north || b.visible(target))) {
        const wing = guns.filter((u) => u.flying);
        act(b, 'bomb-' + depot);
        march(b, cell, b.flag('drop:' + depot) ? [depot] : [], false, wing);
      }
      if (!b.disabled(depot)) {
        const engineers = ground.filter((u) => u.isEngineer);
        const column = ground.filter((u) => !u.isEngineer && !home.includes(u));
        capture(b, depot, cell, engineers);
        return march(b, cell, [depot], true, column);
      }
    }
    if (b.flag('stolen')) {
      const convoy = b.unit('runner');
      march(b, convoy && b.visible(convoy) ? convoy : convoy ? 'D4' : lastLocation(b, 'case', 'A5'), ['runner']);
    }
  };
}
function monster(spare: boolean): Orders {
  return (b) => {
    const rig = b.unit('ram');
    if (!b.flag('built')) {
      if (spare) {
        if (!act(b, 'strip')) act(b, 'buy-ram');
      }
      if (!spare || b.flag('assembling')) march(b, 'C3', [], true);
      return;
    }
    if (!rig) {
      march(b, lastLocation(b, 'ram', 'C3'), [], false);
      return;
    }
    const guard = force(b).filter((u) => u.id !== rig.id);
    march(b, 'E1', ['pit'], true, guard);
    if (!b.flag('charging') && !act(b, 'ram-door')) march(b, 'E1', [], false, [rig]);
  };
}

function trial(orders: Orders, timeout = 275): Trial {
  return { timeout, orders };
}
export const rustborn: Record<string, Trial> = {
  R1A: trial(ambush(false)),
  R2A: trial(salvage(false)),
  R3A: trial(dies(false)),
  R4A: trial(harbor(false)),
  R5A: trial(migration(false)),
  R6A: trial(cradle(false)),
  R7A: trial(bridges(true)),
  R8A: trial(monster(false)),
};
export const rustbornAlt: Record<string, Trial> = {
  R1B: trial(ambush(true)),
  R2B: trial(salvage(true)),
  R3B: trial(dies(true)),
  R4B: trial(harbor(true)),
  R5B: trial(migration(true)),
  R6B: trial(cradle(true)),
  R7B: trial(bridges(false)),
  R8B: trial(monster(true)),
};
