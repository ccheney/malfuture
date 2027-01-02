import { bindSite } from '../sites.js';
import { LAUNCHPAD_CONFIG } from '../../../../config.js';
import { launch } from '../ordnance.js';
import type { SimBuildingState } from '../../../../simulation.js';
import { armed, distance, seconds, type Battle, type Cell, type OperationScript } from '../battle.js';

const wall = ['west', 'gate', 'east'];
function consumePlatform(b: Battle, key: string) {
  const site = b.building(key);
  if (!site || site.team !== 0 || site.poweredOff || site.empTimer > 0 || b.player.lowPower) return false;
  b.reset('blackout:' + key, 31);
  site.empTimer = 31;
  for (const node of b.buildings) {
    if (node.hp > 0 && node.team === 0 && node.type === 'aegis_dome' && distance(node, site) < 29) node.empTimer = 31;
  }
  b.sim.recalculateEconomy();
  b.add('shots', 1);
  b.say(site, 'Glassbone is crossing the flank where we lost power.', 'static');
  b.radio('A5');
  const attack = b.spawn(2, key === 'loop' ? 'D1' : 'A3', ['scout', 'droid', 'droid']);
  b.send(
    attack.map((u) => u.id),
    site,
    true
  );
  b.save(1);
  return true;
}

function depot(b: Battle) {
  const car = b.unit('cannon');
  if (!car || car.team !== 0) return false;
  const repair = car.hp < car.maxHp * 0.29 || car.empTimer > 0;
  if (repair && !b.flag('repair') && b.owns('depot') && b.action('recover-cannon', 'Recall cannon', 'E1')) {
    b.set('repair', true);
    b.set('inBattery', false);
    b.send(car.id, 'E1');
  }
  if (!b.flag('repair')) return false;
  if (!b.owns('depot')) {
    b.set('repair', false);
    return false;
  }
  if (!b.near('cannon', 'E1', 16)) {
    if (b.every('recall', 4)) b.send(car.id, 'E1');
  } else {
    car.hp = Math.min(car.maxHp, car.hp + 157 * b.dt);
    car.empTimer = 0;
    if (car.hp === car.maxHp) {
      b.set('repair', false);
      b.set('route:cannon', 0);
    }
  }
  return !!b.flag('repair');
}

function fireRail(b: Battle, repair: boolean) {
  const car = b.unit('cannon');
  const locked = b.flag('shotAt');
  // The firing platform may have gone offline or been destroyed since launch.
  // A wall already breached by other troops cannot redirect this round.
  if (typeof locked === 'string' && locked) {
    const focus = b.get(locked);
    const left = b.clock('firing', 0);
    if (car && focus) b.fx('laser', car, focus, 10, 1 - left / 3.4, left < 0.42);
    if (!left) {
      b.add('shots', -1);
      b.set('shotAt', '');
      b.reset('reload', 8);
      if (focus && focus.team !== 0) {
        b.blast(focus, 8.8, 860, 0);
        b.strike(focus);
        b.say(b.cell(focus), 'The rail gun breached the wall. Send the tanks through!', 'rail');
        b.save(2);
      }
    }
    return;
  }
  if (!car || !b.owns('cannon') || car.empTimer > 0 || repair || !b.flag('route')) return;
  const target = wall.find((k) => !b.disabled(k));
  if (!target) return;
  const reload = b.clock('reload', 0);
  const focus = b.get(target)!;
  if (
    b.n('shots') > 0 &&
    b.action('salvo', 'Fire rail cannon', b.cell(car), reload <= 0, 'Cycling ' + seconds(reload), b.cell(focus))
  ) {
    launch(b, 'salvo', car, focus, 3.4);
    b.set('shotAt', target);
    b.reset('firing', 3.4);
  }
}

export const blackout: OperationScript = {
  deploy(b) {
    b.post('platform', 'B4', 'West platform', 0, 'power', 'protect');
    b.post('loop', 'D2', 'Relief loop', 0, 'power', 'support');
    b.post('depot', 'E1', 'Train depot', 0, 'repairbay', 'support');
    b.post('dome', 'B4', 'Platform dome', 0, 'aegis_dome', 'support');
    b.health(b.pawn('cannon', 'C4', 'Rail cannon', 0, 'railgun', 'support', false), 2250);
    for (const [i, k] of wall.entries())
      b.health(
        b.post(
          k,
          i === 0 ? 'B1' : i === 2 ? 'D1' : 'C1',
          i === 1 ? 'Blast gate' : 'Embrasure',
          1,
          i === 1 ? 'wallgate' : 'wallturret'
        ),
        i === 1 ? 2430 : 1510
      );
    b.scan('C1', 19);
  },
  step(b) {
    const hits = b.count(wall),
      loop = b.flag('route') === 'loop';
    if (hits === wall.length) return b.win(loop ? 'A' : 'B');
    const car = b.unit('cannon');
    const repair = depot(b);
    if (car && !b.flag('route')) {
      if (b.action('loop', 'Bank two shots', 'D2', b.owns('loop'), 'Loop lost')) b.set('route', 'loop');
      if (b.action('single', 'Seal the loop', 'B4')) {
        b.set('route', 'single');
        const line = b.get('loop');
        if (line && line.team === 0) {
          // Leave the platform live and carry the relief charge forward.
          const escort = b.units.filter((u) => u.team === 0 && u.type === 'tank' && u.hp > 0);
          for (const tank of escort) {
            b.sim.caches.grantOvershield(tank, 650, 65);
          }
          b.say(line, 'The hover tanks have sixty-five seconds of extra protection.', 'load');
        }
      }
    }
    if (car && b.flag('route') && !repair) {
      const detour = b.flag('route') === 'loop';
      const path: Cell[] = detour ? ['B4', 'C4', 'D2', 'C2'] : ['B4', 'C3', 'C2'];
      const last = b.n('route:cannon');
      const at = b.at(last ? path[Math.min(last - 1, path.length - 1)] : 'C4');
      const next = b.at(path[Math.min(last, path.length - 1)]);
      b.fx('rail', at, next, 3, distance(at, car) / Math.max(1, distance(at, next)), true);
      if (!b.flag('inBattery') && b.travel('cannon', path, false, 14)) b.set('inBattery', true);
      for (const [key, cell] of [
        ['platform', 'B4'],
        ['loop', 'D2'],
      ] as const) {
        if ((!detour && key === 'loop') || b.flag('draw:' + key) || !b.near('cannon', cell, 21)) continue;
        if (consumePlatform(b, key)) b.set('draw:' + key, true);
      }
    }
    fireRail(b, repair);
    const potential = !!car && b.owns('cannon');
    if (potential) b.mark('cannon', repair);
    for (const k of ['platform', 'loop']) {
      const a = b.get(k);
      if (!a) continue;
      const left = b.clock('blackout:' + k, 0);
      if (left > 0) {
        b.fx('jam', a, undefined, 14, left / 31);
        b.mark(k, true, 'Dark ' + seconds(left));
      }
    }
    b.targets(...wall);
    b.show(
      !b.flag('route') && potential ? 'Choose the power route' : 'Breach the blockade',
      hits + '/3 positions · ' + (potential ? b.n('shots') + ' shots' : 'Cannon lost'),
      repair
        ? 'Cannon returning to the depot.'
        : potential
          ? 'The train drains each platform it crosses.'
          : 'The wall is still vulnerable to your army.',
      loop ? 'The second draw leaves the east flank dark.' : 'A covered attack can finish the breach.'
    );
  },
};

const guns = ['ridge', 'valley'];
const shelf = 'E4';
const portAlive = (a: SimBuildingState) => a.team === 0 && a.hp > 0 && a.type === 'launchpad';
function protection(b: Battle, port: SimBuildingState) {
  return b.buildings.find(
    (a) =>
      a.team === 0 &&
      a.hp > 0 &&
      a.type === 'aegis_dome' &&
      a.buildProgress >= 1 &&
      !a.poweredOff &&
      !(a.empTimer > 0) &&
      !a.lowPower &&
      (a.shieldHp ?? 1) > 0 &&
      distance(a, port) <= 14
  );
}
function counterfire(b: Battle) {
  const left = b.clock('reload', 0);
  if (!left) return;
  for (const key of guns) {
    const piece = b.building(key);
    if (!piece || piece.team !== 1) continue;
    piece.empTimer = Math.max(piece.empTimer, 0.42);
    const crew = b.troops(piece, 26).filter(armed);
    if (crew.length >= 2 && b.every('rear:' + key, 2, 0.36)) b.strike(piece, 650);
  }
  const key = guns.find((k) => !b.disabled(k));
  if (
    key &&
    b.flag('marked') &&
    b.action('counterfire', 'Fire orbital mark', 'C4', true, undefined, key === 'ridge' ? 'C1' : 'A3')
  ) {
    const gun = b.building(key)!;
    launch(b, 'counterfire', b.get('port') ?? 'C4', gun, 2, {
      site: key,
      splash: 681,
      message: 'Battery neutralized.',
    });
    b.set('marked', false);
  }
}

function plume(b: Battle, port: SimBuildingState, divert: boolean) {
  const hit = divert ? b.at(shelf) : port;
  const cover = !divert && protection(b, port);
  if (divert) {
    // The booster is spent. The ordinary launch command must buy a new
    // stack, even though its satellite payload is already in orbit.
    port.rocketStage = 'empty';
    port.rocketTimer = port.rocketProgress = port.rocketDuration = 0;
    port.missionPhase = '';
    b.blast(hit, 13, 1450);
  }
  const sources = guns.filter((k) => !b.disabled(k));
  if (divert && sources.length === 2) b.radio('A6');
  for (const k of sources) {
    const gun = b.get(k)!;
    b.scan(gun, divert ? 43 : 31, 13);
    b.fx('strike', gun, hit, 8, 1, true);
  }
  if (cover && sources.length) {
    cover.shieldHp = Math.max(0, (cover.shieldHp ?? 2600) - 813 * sources.length);
    b.set('marked', true);
  } else if (!divert) b.strike(port, 892 * sources.length);
  b.result('catch', !divert);
  b.set('returned', true);
  b.reset('reload', divert ? 42 : 30);
  b.say(
    hit,
    divert
      ? 'The salvo hit the empty shelf, buying us time while they reload.'
      : cover
        ? 'The shield held long enough to mark the ridge for counterfire.'
        : 'Firing on the pad gave away both batteries.',
    'hit'
  );
  b.save(2);
}

function flight(b: Battle, port: SimBuildingState) {
  const sat = b.sim.orbitalSats[0];
  const r = sat.launchingRockets.find((a) => a.buildingId === port.id);
  if (!r) return false;
  const entry = 'flight:' + r.id;
  if (b.once(entry)) {
    b.set('divert', false);
    b.save(1);
  }
  if (r.age < 7 && !b.flag('divert') && b.action('divert', 'Divert to shelf', shelf)) b.set('divert', true);
  const divert = !!b.flag('divert');
  if (r.satsDeployed && !b.flag('sight')) {
    b.set('sight', true);
    b.scan('C1', 23, 14);
    b.scan('A3', 23, 14);
  }
  const aim = divert ? b.at(shelf) : port;
  if (divert && r.age > 6.95) {
    // Change the physical return point only after separation. The pose
    // sampler uses this pad frame on the next step and in restored saves.
    const t = Math.min(1, Math.max(0, (r.age - 6.95) / 5.21));
    const f = t * t * (3 - 2 * t);
    r.padX = port.x + (aim.x - port.x) * f;
    r.padZ = port.z + (aim.z - port.z) * f;
  }
  const landing = divert ? 12.24 : 13.06;
  const time = landing - r.age;
  if (!b.flag('salvo:' + r.id)) {
    if (time <= 7) {
      b.pin(divert ? shelf : b.cell(port), 'Impact ' + seconds(time), 'primary', true);
      for (const key of guns) if (!b.disabled(key)) b.fx('strike', b.get(key)!, aim, 10, 1 - time / 7);
    }
    if (r.satsDeployed && (divert ? time <= 0 : r.booster.caught)) {
      b.set('salvo:' + r.id, true);
      plume(b, port, divert);
      if (divert) sat.launchingRockets.splice(sat.launchingRockets.indexOf(r), 1);
    }
  }
  return true;
}

export const release: OperationScript = {
  deploy(b) {
    b.health(b.post('ridge', 'C1', 'Ridge Thunderhead', 1, 'artillery'), 2350);
    b.health(b.post('valley', 'A3', 'Valley Thunderhead', 1, 'artillery'), 2030);
  },
  step(b) {
    const ports = b.buildings.filter(portAlive);
    const port =
      ports.find((a) => a.rocketStage === 'launching') ??
      ports.find((a) => a.rocketStage === 'ready_to_launch') ??
      ports[0];
    if (port && b.n('site:port') !== port.id) {
      bindSite(b.sim, {
        key: 'port',
        label: 'Starshield Port',
        cell: b.cell(port),
        team: 0,
        id: port.id,
        role: 'protect',
        kind: 'building',
      });
    }
    const sight = !!b.flag('sight');
    if (sight && !b.flag('returned') && !b.sim.orbitalSats[0].launchingRockets.length) {
      b.set('returned', true);
      b.set('divert', true);
      b.result('catch', false);
      b.say('C4', 'Our Starshields are still on station despite the loss of the port.', 'hit');
    }
    const down = b.count(guns);
    if (down === 2 && sight && b.flag('returned')) return b.win(b.flag('divert') ? 'B' : 'A');
    const yard = b.buildings.some((a) => a.team === 0 && a.type === 'yard' && a.hp > 0);
    if (
      !sight &&
      !port &&
      !yard &&
      !b.units.some((u) => u.team === 0 && u.hp > 0 && u.type === 'mcv') &&
      !b.flag('returned')
    )
      return b.fail('We lost the port and our last construction rig before the booster returned.');
    counterfire(b);
    let detail = sight ? 'The surviving Starshields can direct your ground attack.' : 'Build the orbital launchpad.';
    if (port) {
      const mission = flight(b, port);
      const dome = protection(b, port);
      if (dome) b.fx('shield', dome, undefined, 14, 1, true);
      b.pin(b.cell(port), 'Port', 'secondary', false, port);
      if (mission)
        detail = b.flag('divert')
          ? 'Shelf E4 takes the impact.'
          : dome
            ? 'Aegis coverage online.'
            : 'The catch lane is exposed. You have seven seconds to divert.';
      else if (port.rocketStage === 'ready_to_launch') {
        if (
          b.action(
            'orbital-launch',
            'Launch Starshields',
            b.cell(port),
            !port.poweredOff && !(port.empTimer > 0),
            'Port offline'
          )
        ) {
          if (b.sim.launchpadAction(0, port.id, 'launch')) b.cue('flight');
        }
        detail = 'A shield within 14 m protects the catch.';
      } else if (port.buildProgress < 1) {
        detail = 'Build the orbital launchpad.' + ' · ' + Math.floor(port.buildProgress * 100) + '%';
      } else {
        const stage = port.rocketStage || 'empty';
        const rocket = stage === 'empty' || stage === 'building_rocket';
        const label = rocket ? 'Assemble Starship' : 'Build Starshields';
        const cost = Math.round(
          (rocket ? LAUNCHPAD_CONFIG.rocketCost : LAUNCHPAD_CONFIG.satCost) * (b.sim.getFaction(0).costMult ?? 1)
        );
        const alloy = rocket ? LAUNCHPAD_CONFIG.rocketAlloy : LAUNCHPAD_CONFIG.satAlloy;
        if (stage === 'empty' || stage === 'rocket_ready') {
          detail = label + ' · ' + cost + ' Vitrix · ' + alloy + ' Alloy';
          const online = !port.poweredOff && !port.empTimer;
          if (
            b.action(
              rocket ? 'assemble-ship' : 'load-shields',
              label,
              b.cell(port),
              online && b.player.credits >= cost && b.player.alloy >= alloy,
              online ? detail : 'Port offline'
            )
          )
            b.sim.launchpadAction(0, port.id, rocket ? 'build_rocket' : 'build_sat');
        } else detail = label + ' · ' + Math.floor((port.rocketProgress ?? 0) * 100) + '%';
      }
    }
    b.targets(...guns);
    const reload = b.n('clock:reload');
    b.show(
      sight ? 'Neutralize both batteries' : 'Establish orbital sight',
      b.flag('staging')
        ? 'Enemy offensive in ' + seconds(b.n('clock:muster'))
        : down + '/2 guns · ' + (sight ? 'In orbit' : 'No orbital sight'),
      reload ? 'Batteries reloading · ' + seconds(reload) : detail,
      reload ? 'Two guns within 26 m can fire into the open breech.' : 'Divert to E4 or catch under an Aegis dome.'
    );
  },
};
