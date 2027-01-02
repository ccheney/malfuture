import { CRYSTAL_VOLTAIC, detonateCrystal, type CrystalSimLike } from '../../../../crystalSim.js';
import { isEnemyUnitConcealedToViewer } from '../../../../visibilityHelpers.js';
import { startChitinMorph, type FactionMechanicsSimLike } from '../../../factionMechanics.js';
import { armed, distance, percent, type Battle, type Cell, type OperationScript } from '../battle.js';
import { outpost } from '../deployment.js';
import { erupt, grow } from './colony.js';

/** All aim points are fixed at acquisition. Splitting a pack, moving after
 * the warning or killing the firing unit before impact evades the shot. */
export function barrage(
  b: Battle,
  key: string,
  team: number,
  radius: number,
  range: number,
  damage: number,
  period: number,
  windup: number
): void {
  const source = b.get(key);
  if (!source || source.team !== team || source.empTimer > 0 || (source.kind === 'building' && source.poweredOff)) {
    b.set('firing:' + key, false);
    return;
  }
  if (!b.flag('firing:' + key)) {
    if (b.clock('reload:' + key, period * 0.6) > 0 || !b.every('scan:' + key, 0.5, 0.05)) return;
    const fog = b.sim.teamFogs[team];
    const seen = b.units.filter(
      (u) =>
        armed(u) &&
        b.sim.isEnemyTeam(team, u.team) &&
        !u.garrisonedIn &&
        distance(source, u) <= range &&
        fog?.isWorldVisible?.(u.x, u.z) &&
        !isEnemyUnitConcealedToViewer(u, b.sim, team)
    );
    if (!seen.length) return;
    const clusters = seen.map((u) => ({ u, size: seen.filter((o) => distance(u, o) <= radius).length }));
    const target = clusters.sort((a, c) => c.size - a.size || a.u.id - c.u.id)[0].u;
    b.set('aimX:' + key, target.x);
    b.set('aimZ:' + key, target.z);
    b.set('firing:' + key, true);
    b.reset('fire:' + key, windup);
    if (target.team === 0) b.say(target, 'Incoming fire on the marked ground!', 'load');
  }
  const aim = { x: b.n('aimX:' + key), z: b.n('aimZ:' + key) };
  const left = b.clock('fire:' + key, windup);
  if (b.visible(aim)) {
    b.fx('strike', aim, undefined, radius, 1 - left / windup, left <= 0);
    if (b.visible(source)) b.fx('rail', source, aim, 2, 1 - left / windup, left <= 0);
  }
  if (left > 0) return;
  b.blast(aim, radius, damage, team);
  if (b.visible(aim)) b.cue('hit');
  b.reset('reload:' + key, period);
  b.set('firing:' + key, false);
}

function seal(b: Battle, location: Cell): void {
  if (!b.owns('command', 1) || b.flag('sealed:' + location)) return;
  const bodies = b.troops(location, 13);
  if (bodies.length < 2 && !b.flag('warn:' + location)) return;
  if (b.once('seal:' + location)) {
    b.set('warn:' + location, true);
    b.say(location, 'The duct is closing.', 'load');
  }
  const left = b.clock('seal:' + location, 7);
  if (b.visible(b.at(location))) b.fx('warning', location, undefined, 12, 1 - left / 7);
  if (left > 0) return;
  b.blast(location, 12, 370);
  b.set('sealed:' + location, true);
  b.fx('blast', location, undefined, 12, 1, true);
}

export const ducts: OperationScript = {
  deploy(b) {
    b.post('fan', 'A2', 'West fan', 1, 'relay_pylon', 'support');
    b.post('intake', 'E2', 'Freight intake', 1, 'silo');
    b.post('command', 'E5', 'Air command', 1, 'factory');
    b.post('beam', 'D5', 'Prism gallery', 1, 'obelisk', 'support');
    grow(b, 'A5', 9);
  },
  step(b) {
    const fan = b.building('fan');
    if (fan?.team === 1) {
      const mites = b.troops(fan, 13).filter((u) => u.isEngineer);
      if (b.action('reverse', 'Reverse west fan', 'A2', mites.length > 0, 'A Weaver Mite must reach the fan'))
        b.seize('fan');
    }
    if (b.owns('fan')) {
      if (b.once('nest')) {
        b.radio('C4', 'A2');
        outpost(b, 'A2');
        grow(b, 'A2', 10);
        b.save(1);
      }
      if (b.hold('air', true, 5) >= 5) erupt(b, 'duct', 0, 'D5', ['purge', 'droid', 'droid', 'rocket'], 'E5', 7);
    }
    const open = b.disabled('intake');
    if (open && b.once('east')) {
      b.strike('beam', 1900);
      b.strike('command', 750);
      grow(b, 'E2', 9);
      b.say('E2', 'Reversing the airflow sent a pressure wave through the gallery.', 'breach');
      b.save(2);
    }
    if (!open && !b.owns('fan')) {
      seal(b, 'C3');
      seal(b, 'D4');
    }
    barrage(b, 'beam', 1, 6, 43, 285, 15, 4);
    const reversed = b.owns('fan') || open;
    if (b.disabled('command')) {
      b.set('halt:1', true);
      if (reversed || b.flag('once:nest')) b.win(b.flag('once:nest') ? 'A' : 'B');
    }
    if (!b.owns('fan')) b.mark('fan');
    b.targets('intake', 'command');
    b.pin('D4', 'Freight ramp', 'secondary');
    b.show(
      reversed ? 'Wipe out Air Command' : 'Take the fan or rupture the freight intake',
      b.owns('fan') ? 'Western nest growing' : open ? 'Intake open' : 'Two pressure locks',
      b.owns('beam', 1) ? 'Prism fire tracks packed bodies' : 'The gallery is open',
      'The freight ramp stays open'
    );
  },
};

function burnBed(b: Battle): boolean {
  const { tx, tz } = b.sim.map.campaign.cells.B3.center;
  const c = b.sim.crystalSim;
  for (let r = 0; r <= 8; r++) {
    for (let x = tx - r; x <= tx + r; x++)
      for (let z = tz - r; z <= tz + r; z++) {
        const i = z * b.sim.map.size + x;
        if (c.amount[i] && c.variant[i] === CRYSTAL_VOLTAIC) {
          return detonateCrystal(x, z, 1.3, b.sim as unknown as CrystalSimLike) > 0;
        }
      }
  }
  return false;
}

function molt(b: Battle): void {
  const candidate = b.units.find(
    (u) =>
      u.team === 0 && u.hp > 0 && u.type === 'droid' && !u.morphing && !u.garrisonedIn && distance(b.at('C3'), u) < 18
  );
  if (
    b.action(
      'molt',
      'Molt a Ravager',
      'C3',
      !!candidate && b.player.credits >= 260 && b.player.alloy >= 210,
      'A Stalker and its molt reserve must be at the heart'
    ) &&
    candidate &&
    startChitinMorph(b.sim as unknown as FactionMechanicsSimLike, 0, candidate.id, 'purge')
  ) {
    b.say(candidate, 'Cover the Stalker until its new shell hardens.', 'burrow');
  }
}

function siegeWalker(b: Battle): void {
  const walker = b.unit('walker');
  if (!walker) return;
  b.set('gunX', walker.x);
  b.set('gunZ', walker.z);
  if (b.owns('works', 1)) {
    if (b.every('armour', 6, 1)) {
      b.sim.caches.grantOvershield(walker, Math.min(550, (walker.overshield ?? 0) + 140), 7);
    }
    if (b.visible(walker)) b.fx('shield', walker, undefined, 8, (walker.overshield ?? 0) / 550, true);
  }
  if (!b.flag('baited')) {
    const prey = b.troops('B3', 19).filter(armed);
    if (b.action('draw', 'Expose the pack', 'B3', prey.length > 0, 'A live pack must reach the Voltaic bed')) {
      b.set('baited', true);
      b.set('route:walker', 0);
      b.send(walker.id, 'D2');
      b.say('B3', 'The walker has the scent.', 'load');
    }
    if (!b.flag('baited') && b.elapsed >= 26 && b.once('roll')) b.send(walker.id, 'C3', true);
  } else if (!b.flag('burned')) {
    if (b.near('walker', 'B3', 11)) {
      if (b.once('blast')) b.say('B3', 'The plate is cracking.', 'load');
      const delay = b.clock('bed', 3);
      b.fx('warning', 'B3', undefined, 12, 1 - delay / 3);
      if (!delay && burnBed(b)) {
        b.set('burned', true);
        b.strike(walker, 1750);
      }
    } else b.travel('walker', ['D2', 'C2', 'B2', 'B3'], false, 9);
  }
  barrage(b, 'walker', 1, 9, 47, 380, 14, 4.5);
}

function bile(b: Battle): void {
  for (const key of ['walker', 'works']) {
    const plate = b.get(key);
    if (!plate || plate.team === 0 || !b.visible(plate)) continue;
    const ravagers = b
      .troops(plate, 11)
      .filter(
        (u) => u.type === 'purge' && !u.empTimer && (u.attackTargetId === plate.id || u._engagedTargetId === plate.id)
      );
    if (!ravagers.length || !b.every('bile:' + key, 1, 0.2)) continue;
    b.fx('load', ravagers[0], plate, 3, 1, true);
    if (plate.kind === 'unit') plate.overshield = 0;
    b.strike(plate, 145 * Math.min(3, ravagers.length));
    if (b.once('skin')) b.say(plate, 'Bile eating through the shield skin.', 'hit');
  }
}

/** A single recoverable gun. A rival that steals it has to physically cross
 * the ford with its tow rig. Killing the carrier leaves no second gun. */
function salvage(b: Battle): void {
  const rig = b.unit('salvage');
  if (!rig) {
    const scrap = { x: b.n('rigX'), z: b.n('rigZ') };
    if (b.troops(scrap, 13).some(armed) && b.once('salvage')) {
      b.player.alloy = Math.min(b.player.alloyStorageCap, b.player.alloy + 185);
      b.say(scrap, 'Alloy from the winch is feeding the recovery beds.', 'tow');
    }
    return;
  }
  b.set('rigX', rig.x);
  b.set('rigZ', rig.z);
  if (b.flag('claimed')) {
    if (b.travel('salvage', ['E4', 'E5'], false, 12)) b.fail('The gun crossed the south ford.');
    if (b.visible(rig)) b.fx('tow', rig, undefined, 6, 1, true);
    b.mark('salvage', true, 'Stolen siege gun');
    return;
  }
  const gun = { x: b.n('gunX'), z: b.n('gunZ') };
  const walker = b.unit('walker');
  const fog = b.sim.teamFogs[2];
  const seen = fog?.isWorldVisible?.(gun.x, gun.z);
  if (!seen) {
    if (b.elapsed >= 8 && b.every('search', 5, 0.5)) b.send(rig.id, 'D3');
    return;
  }
  if (!b.every('tow', 1, 0.1)) return;
  if (distance(rig, gun) > 6) b.send(rig.id, gun);
  else if (walker) {
    b.sim.issueAttack(rig.id, walker.id, { requireSight: true });
  } else {
    const wreck = b.sim.wreckage.find((w) => distance(w, gun) < 6);
    if (wreck) b.sim.strategy.towTarget(rig, { kind: 'wreck', id: wreck.id });
    b.set('claimed', true);
    b.set('route:salvage', 0);
    b.say('E5', 'Stop the Rustborn winch before it gets the gun across the ford.', 'tow');
    b.radio('C5');
    b.save(2);
  }
}

export const armor: OperationScript = {
  deploy(b) {
    const walker = b.health(b.pawn('walker', 'D3', 'Siege walker', 1, 'railgun'), 3650);
    b.set('gunX', walker.x);
    b.set('gunZ', walker.z);
    b.post('works', 'E2', 'Shield works', 1, 'aegis_dome');
    b.pawn('salvage', 'E5', 'Recovery winch', 2, 'towrig');
    grow(b, 'B3', 9, CRYSTAL_VOLTAIC);
  },
  step(b) {
    molt(b);
    siegeWalker(b);
    bile(b);
    salvage(b);
    if (b.ended) return;
    const taken = b.flag('claimed') && b.unit('salvage');
    if (b.disabled('works')) {
      b.set('halt:1', true);
      if (b.once('works')) {
        grow(b, 'E2', 10);
        b.save(1);
      }
    }
    if (!b.unit('walker')) b.save(1);
    const feeding = b.disabled('works') && b.secure('E2', 17);
    const eaten = b.hold('eaten', feeding, 3);
    if (eaten >= 3 && !b.unit('walker') && !taken) b.win(b.flag('burned') ? 'B' : 'A');
    if (!taken) b.targets('walker', 'salvage');
    if (eaten < 3) b.pin('E2', 'Shield works', 'primary');
    b.pin('B3', 'Voltaic bed', 'secondary');
    const walker = b.unit('walker');
    b.show(
      taken
        ? 'Destroy the winch hauling the siege gun'
        : walker
          ? 'Kill the siege walker'
          : 'Consume the shielding works',
      walker && b.visible(walker)
        ? 'Walker ' + percent(walker)
        : eaten >= 3
          ? 'Works consumed'
          : 'Hold the works · ' + Math.floor(eaten) + '/3',
      taken ? 'Gun bound for the south ford' : 'The cannon marks the largest visible pack',
      'A molting Stalker can’t dodge a shell'
    );
  },
};
