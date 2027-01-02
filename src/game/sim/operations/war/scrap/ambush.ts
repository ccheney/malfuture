import { shootSite } from '../ordnance.js';
import { armed, distance, live, percent, seconds, type Battle, type Cell, type OperationScript } from '../battle.js';
import { armedAt, bind, friendly, lastLocation, nearest, saveLocation, scatter, towAt } from './equipment.js';

const bypass = 'With the escort down, the gun is taking a detour through E3.';

// The gun commits to a position before it fires. A Technical can pull its
// barrel off the tow team. No shot tracks the player after the warning.
function volley(b: Battle) {
  const gun = b.unit('gun');
  if (!gun) return;
  // The carriage carries a single barrel. Do not let the standard siege AI
  // fire a second, unannounced shot at the winch while the decoy has its aim.
  gun.cooldown = Math.max(gun.cooldown, 0.5);
  if (b.flag('scuttled')) return;
  if (b.flag('paint')) {
    const lock = lastLocation(b, 'paint', 'D3');
    const remaining = b.clock('paint', 4);
    b.fx('warning', lock, undefined, 11, 1 - remaining / 4);
    if (b.visible(gun)) b.fx('laser', gun, lock, 4, 1 - remaining / 4);
    if (!remaining) {
      b.blast(lock, 11, 510);
      b.say(lock, 'The barrel is turning.', 'rail');
      b.set('paint', false);
      b.reset('reload', 13);
    }
    return;
  }
  if (b.clock('reload', 4) > 0) return;
  const decoy = nearest(
    gun,
    friendly(b, 'scout').filter((u) => distance(u, b.at('D3')) < 30)
  );
  const target =
    decoy ??
    nearest(
      gun,
      b.units.filter((u) => u.team === 0 && armed(u) && distance(u, gun) < 42)
    );
  if (!target) return;
  if (decoy) {
    b.set('baited', true);
    b.radio('R1', 'D3');
    if (b.once('line')) b.say('D3', 'The gun is tracking our Technical, leaving the rear axle exposed.', 'tow');
  }
  b.set('paint', true);
  saveLocation(b, 'paint', target);
  b.reset('paint', 4);
}

export const findersKeepers: OperationScript = {
  deploy(b) {
    b.health(b.post('winch', 'A4', 'Garage winch', 0, 'repairbay', 'protect'), 1700);
    const bridge = b.health(b.post('bridge', 'D2', 'East bridge', 1, 'wallgate', 'hazard'), 940);
    // Driving the convoy into an ambush must not commit Coil to demolishing
    // the bridge. An explicit shot, the field order or splash can drop it.
    b.set('manual:' + bridge.id, true);
    const gun = b.health(b.pawn('gun', 'D4', 'Siege gun', 1, 'siege', 'prize'), 1480);
    saveLocation(b, 'gun', gun);
    b.pawn('tail', 'D3', 'Rear axle', 1, 'tank');
    b.pawn('armor', 'D2', 'Armored escort', 1, 'scout');
    b.scan('D4', 12, 14);
    b.scan('D2', 10, 13);
  },
  step(b) {
    const tail = b.unit('tail'),
      escort = b.unit('armor');
    const bridge = b.get('bridge');
    const garage = b.building('winch')?.team === 0;
    const gun = b.unit('gun');
    const hook = friendly(b, 'towrig')[0];
    if (!garage && !hook) return b.fail('With both winches gone, we couldn’t haul the gun out.');
    if (gun) saveLocation(b, 'gun', gun);
    const wreck = lastLocation(b, 'gun', 'D4');
    const pressure = b.troops('D3', 45).length > 0 || (gun && gun.hp < gun.maxHp) || !escort || !tail || !bridge;
    const pullout = b.deadline('pullout', 62);
    // The driver can break away early under fire. Show the same clock that
    // sends the convoy out, including while contact is interrupted.
    const departure = pressure && pullout > 0 ? Math.min(pullout, b.clock('contact', 24)) : pullout;
    const marching = departure === 0;
    if (tail) b.mark('tail');
    if (tail && !b.flag('detour')) {
      const near = towAt(b, tail, 30);
      const line = b.flag('baited') || !escort || tail.hp < tail.maxHp * 0.7;
      if (
        b.action(
          'hook-tail',
          'Harpoon rear axle',
          'D3',
          !!near && !!line,
          near ? 'Draw the barrel with a Technical' : 'Tow-Rig within 30 m'
        )
      ) {
        b.fx('tow', near!, tail, 5, 1, true);
        b.set('blocked', true);
        b.strike(tail);
        scatter(b, tail, 80);
        if (gun) b.sim.issueStop(gun.id);
        b.say('D3', 'The rear axle is blocking the road. Hit the escort now!', 'tow');
        b.save(1);
      }
    }
    if (bridge && !b.flag('detour')) {
      b.mark('bridge');
      shootSite(b, 'cut-east', 'Drop east bridge', 'D2', 'bridge', 29, 'Guns within 29 m');
    }
    if (!b.get('bridge') && !b.flag('detour') && b.once('bridge-down')) {
      b.set('blocked', true);
      b.set('scuttled', true);
      if (gun) b.sim.issueStop(gun.id);
      b.blast('D2', 26, 3000, 0);
      if (gun && distance(gun, b.at('D2')) > 26) b.strike(gun, 510);
      scatter(b, 'D2', 110);
      b.say('D2', 'The bridge dropped the gun, but we can rebuild it from the wreck.', 'breach');
      b.save(1);
    }
    if (gun && live(gun)) {
      if (marching && !b.flag('blocked')) {
        // Losing radio contact with the forward escort warns the driver
        // off the bridge. A truck already on the span has to run for it.
        if (!escort && !b.near('gun', 'D2', 28) && b.n('route:gun') < 2 && !b.flag('detour')) {
          b.set('detour', true);
          b.set('route:gun', 0);
          b.say('E3', bypass, 'tow');
        }
        const path: Cell[] = b.flag('detour') ? ['E3', 'E2', 'E1'] : ['D3', 'D2', 'E1'];
        if (b.travel('gun', path, false, 13)) return b.fail('The recovery column escaped the gulch with the gun.');
        b.pin('E1', 'Exit', 'extract', true);
      }
      volley(b);
      if (b.flag('detour') && !b.visible(gun)) b.pin('E3', 'Siege gun', 'primary', true);
      else b.mark('gun', !!marching);
    } else {
      if (b.once('wrecked')) {
        scatter(b, wreck, 85);
        b.say(wreck, 'Clear a path for the winch so we can recover the intact barrel.', 'hit');
        b.save(2);
      }
      b.pin(b.cell(wreck), 'Gun wreck', 'extract', true, wreck);
    }
    const enemies = Number(!!b.unit('tail')) + Number(!!b.unit('armor'));
    const clear = !enemies && !b.enemy(wreck, 16).some(armed);
    const seized = !gun || gun.hp <= 0 || (!!b.flag('blocked') && gun.hp < gun.maxHp * 0.35);
    const winch = towAt(b, wreck, 21);
    const canLift = clear && seized && (!!winch || (garage && armedAt(b, wreck, 18)));
    const progress = b.hold('lift', canLift, winch ? 3 : 6, 1.5);
    if (canLift) {
      b.fx('tow', winch ?? b.at('A4'), wreck, 7, progress / (winch ? 3 : 6), true);
      if (progress >= (winch ? 3 : 6)) {
        if (gun) b.strike(gun);
        const weapon = b.spawn(0, b.cell(wreck), ['siege'])[0];
        if (weapon) bind(b, 'captured', 'Stolen siege gun', weapon, 'prize');
        b.result('recovered', !!weapon);
        return b.win(b.flag('scuttled') ? 'B' : 'A');
      }
    }
    b.show(
      seized ? 'Break the escort and winch the gun clear.' : 'Cripple the siege gun and wreck both escorts.',
      'Escorts ' +
        (2 - enemies) +
        '/2 · ' +
        (canLift
          ? 'Winching ' + Math.round(progress) + 's'
          : gun
            ? b.visible(gun)
              ? 'Gun ' + percent(gun)
              : 'Gun out of sight'
            : 'Barrel intact'),
      b.flag('blocked')
        ? 'Road blocked'
        : !gun
          ? 'Clear a path for the winch so we can recover the intact barrel.'
          : b.flag('detour')
            ? bypass
            : marching
              ? 'Gun leaving for E1'
              : 'Convoy departs in ' + seconds(departure),
      canLift
        ? 'Hold the perimeter.'
        : !hook
          ? 'Garage winch needs a gun crew at the wreck.'
          : seized
            ? 'Bring a Tow-Rig within 21 m or have a gun crew use the garage winch.'
            : 'A Technical at D3 can draw the next shot. Pull clear once they mark the ground.'
    );
  },
};
