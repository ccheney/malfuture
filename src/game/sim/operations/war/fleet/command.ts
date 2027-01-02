import { launch, watchFire, impact } from '../ordnance.js';
import { getWonderStageCost } from '../../../../strategySystem.js';
import type { SimBuildingState } from '../../../../simulation.js';
import { armed, distance, live, percent, seconds, type Battle, type Cell, type OperationScript } from '../battle.js';
import { erupt } from '../brood/colony.js';
import { outpost, powerUp } from '../deployment.js';

function lit(a: SimBuildingState | undefined): a is SimBuildingState {
  return !!a && a.team === 0 && a.hp > 0 && a.buildProgress >= 1 && !a.poweredOff && !(a.empTimer > 0) && !a.lowPower;
}

function spire(b: Battle) {
  return b.buildings.find((a) => a.team === 0 && a.hp > 0 && a.type === 'wonder');
}

// The dial offers a fast placement at the exposed forward relay. A player
// placing the same Wonder via the ordinary construction tab can build in
// depth. Both use the normal price, footprint check, power and construction.
function laySpire(b: Battle) {
  const at = b.at('C3');
  const center = b.sim.map.worldToTile(at.x, at.z);
  for (let r = 2; r <= 10; r++) {
    for (let x = -r; x <= r; x++)
      for (let z = -r; z <= r; z++) {
        if (Math.max(Math.abs(x), Math.abs(z)) !== r) continue;
        const tx = center.tx + x - 2,
          tz = center.tz + z - 2;
        if (!b.sim.canPlaceBuilding(0, 'wonder', tx, tz)) continue;
        if (b.sim.placeBuilding(0, 'wonder', tx, tz)) return;
      }
  }
  b.say('C3', 'There’s no room on the dial. Extend the grid or build farther back.');
}

function raid(b: Battle, tower: SimBuildingState | undefined, stage: number) {
  const battery = b.get('guns');
  if (!battery || battery.team !== 2) return;
  const mast = b.building('mast');
  if (mast && mast.team === 0 && mast.poweredOff && b.action('light-mast', 'Light decoy', 'B3')) {
    mast.poweredOff = false;
    b.sim.recalculateEconomy();
    b.say(mast, 'The mast stands higher than the Spire, so it’ll draw the next salvo.', 'static');
  }
  const target = lit(mast) ? mast : lit(tower) ? tower : b.building('hall');
  const period = b.flag('starved') ? 87 : 38 - 3 * stage;
  if (!target) return;
  const left = b.clock('rain', 34);
  if (left <= 8) {
    if (target === tower && left >= 4) b.radio('A7', b.cell(target));
    b.fx('strike', battery, target, 11, 1 - left / 8, left < 0.46);
    b.pin(b.cell(target), 'Salvo ' + seconds(left), 'primary', true, target);
  }
  if (!left) {
    const damage = b.flag('starved') ? 226 : 561 + stage * 113;
    b.blast(target, 12, damage, 2);
    b.reset('rain', period);
    b.say(target, target === mast ? 'Decoy took the round.' : 'Impact on the highest live line.', 'hit');
  }
}

// A working hall ships each prefabricated section exactly once. The siege
// can interrupt the shipment. Normal mining remains available after a loss.
function requisition(b: Battle, stage: number) {
  if (stage > 2 || b.flag('grant:' + stage)) return;
  const hall = b.building('hall');
  if (!lit(hall)) return;
  const wait = b.clock('freight:' + stage, stage === 1 ? 15 : 27);
  b.fx('load', hall, undefined, 9, 1 - wait / (stage === 1 ? 15 : 27));
  if (wait > 0) return;
  const price = getWonderStageCost(b.sim, 0);
  b.sim.depositCredits(0, price.vtx, hall.x, hall.z);
  b.sim.depositAlloy(0, price.alloy, { silent: true });
  b.set('grant:' + stage, true);
  b.say(hall, 'Use the new section to raise the Spire.', 'forge');
}
function beam(b: Battle, tower: SimBuildingState, stage: number) {
  requisition(b, stage);
  const onDial = distance(tower, b.at('C3')) <= 31;
  const relay = b.building('dial');
  if (stage < 3) {
    const price = getWonderStageCost(b.sim, 0);
    const cost = price.vtx + ' Vitrix · ' + price.alloy + ' Alloy';
    if (
      b.action(
        'advance',
        'Advance Spire',
        b.cell(tower),
        b.player.credits >= price.vtx && b.player.alloy >= price.alloy,
        cost
      )
    ) {
      b.sim.strategy.advanceWonder?.(0, tower.id);
    }
  }
  const charge = lit(tower) && !b.player.lowPower ? b.hold('beam', true, 11) : b.n('hold:beam');
  const ready = charge >= 11 && lit(tower) && !b.player.lowPower;
  b.fx('load', tower, undefined, 7, charge / 11, ready);
  const convoy = b.unit('column');
  if (convoy && !b.flag('delivered')) {
    const line = (onDial && lit(relay)) || stage >= 2;
    if (line && b.visible(convoy)) b.fx('laser', tower, convoy, 4, charge / 11);
    const visible = b.visible(convoy);
    const reason = !line ? 'Dial or stage 2 needed' : visible ? 'Charging' : 'No ranging solution';
    if (
      b.action(
        'cut-supply',
        'Strike column',
        b.cell(tower),
        line && ready && visible,
        reason,
        visible ? b.cell(convoy) : 'B3'
      )
    ) {
      launch(
        b,
        'cut-supply',
        tower,
        convoy,
        1.35,
        {
          site: 'column',
          message: 'Cutting off their supply column left the battery short of shells.',
        },
        true
      );
      b.set('firstLight', true);
      b.set('hold:beam', 0);
    }
  }
  if (
    stage >= 2 &&
    !b.disabled('guns') &&
    b.action('suppress', 'Silence the guns', b.cell(tower), ready, 'Beam charging', 'A2')
  ) {
    launch(b, 'suppress', tower, b.get('guns')!, 1.5, { site: 'guns', message: 'Gun line broken.' }, true);
    b.set('hold:beam', 0);
  }
  if (stage === 3 && !b.flag('lance') && b.action('lance', 'Cut the siege ring', 'A2', ready, 'Beam charging', 'E2')) {
    b.scan('A2', 9, 8);
    b.scan('E2', 9, 8);
    watchFire(b, tower, b.at('E2'), 6);
    b.set('lance', true);
    b.say(tower, 'Spire beam sweeping from A2 to E2.', 'load');
  }
  if (!b.flag('lance')) return;
  const left = b.clock('cut', 6, lit(tower) && !b.player.lowPower);
  if (!lit(tower) || b.player.lowPower) return;
  const end = b.at('E2'),
    start = b.at('A2'),
    t = 1 - left / 6;
  const point = { x: start.x + (end.x - start.x) * t, z: start.z + (end.z - start.z) * t };
  b.fx('laser', tower, point, 12, t, true);
  b.blast(point, 12, b.dt * 1280, 0);
  if (left <= 0) {
    b.strike('guns');
    b.strike('clutch');
    impact(b, 'E2', 10);
    b.win(b.flag('firstLight') ? 'B' : 'A');
  }
}

export const takeover: OperationScript = {
  deploy(b) {
    b.health(b.post('hall', 'D2', 'Charge hall', 0, 'tech', 'protect'), 5100);
    b.post('dial', 'C3', 'Firing dial', 0, 'relay_pylon', 'support');
    const mast = b.health(b.post('mast', 'B3', 'Decoy mast', 0, 'radar', 'support'), 3190);
    mast.poweredOff = true;
    b.health(b.post('guns', 'A2', 'Siege battery', 2, 'artillery'), 2140);
    b.health(b.pawn('column', 'B2', 'Ammunition carrier', 2, 'logistics'), 1740);
    b.post('clutch', 'E2', 'Feeding nest', 1, 'hive');
    b.post('breaker', 'C4', 'Auxiliary grid', 0, 'power', 'protect');
    powerUp(b, 'C5');
  },
  step(b) {
    const tower = spire(b);
    if (!tower && !b.owns('hall')) return b.fail('We lost the charge hall and had no Spire left to break the siege.');
    if (b.once('stock')) {
      b.sim.depositAlloy(0, 1160, { silent: true });
      b.say('D2', 'The hall has released its construction reserve.', 'forge');
    }
    const stage =
      tower && tower.buildProgress >= 1 ? (b.sim.strategy.wonderStages?.[tower.id] ?? tower.wonderStage ?? 1) : 0;
    if (tower) b.set('built', true);
    else {
      b.set('hold:beam', 0);
      b.set('lance', false);
      b.reset('cut', 6);
      if (
        b.action(
          'raise-dial',
          'Raise Spire on dial',
          'C3',
          b.owns('dial') && b.sim.canAffordBuilding(0, 'wonder'),
          'Dial, tech and construction funds'
        )
      )
        laySpire(b);
    }
    if (!b.unit('column') && !b.flag('starved') && !b.flag('delivered')) {
      b.set('starved', true);
      b.reset('rain', 73);
    }
    if (b.unit('column') && !b.flag('delivered')) {
      if (b.elapsed > 56 && b.travel('column', ['B3', 'A2'], false, 14)) {
        b.set('delivered', true);
        b.reset('rain', 9);
        b.say('A2', 'Fresh ammunition on the hill.', 'rail');
      }
      if (stage === 1 && b.every('column-sweep', 2, 0)) b.scan('B2', 2.3, 12);
      b.mark('column');
    }
    raid(b, tower, stage);
    if (!b.disabled('clutch')) {
      for (let i = 1; i <= stage; i++) {
        const seam: Cell = i === 1 ? 'B3' : i === 2 ? 'D3' : 'C4';
        erupt(b, 'wire' + i, 1, seam, ['droid', 'droid', 'droid', 'rocket', 'tank'], 'D2', 15);
      }
    }
    if (stage && tower) {
      b.save(stage, lit(tower));
      beam(b, tower, stage);
    } else b.pin('C3', 'Firing dial', 'secondary');
    b.mark('hall');
    b.targets('guns', 'clutch');
    const metric = tower
      ? stage
        ? 'Stage ' + stage + '/3 · Charge ' + Math.floor((100 * b.n('hold:beam')) / 11) + '%'
        : 'Construction ' + Math.floor(100 * tower.buildProgress) + '%'
      : 'Hall ' + percent(b.get('hall'));
    b.show(
      stage < 3 ? 'Complete the Sovereign Spire' : 'Fire through the siege ring',
      metric,
      b.player.lowPower
        ? 'The beam needs more power to resume firing.'
        : b.disabled('guns')
          ? 'West battery down.'
          : 'Salvo in ' + seconds(b.n('clock:rain', 34)) + ' · Highest live line.',
      stage > 0 && stage < 3 && b.get('hall') && !b.flag('grant:' + stage)
        ? 'Charge hall · Next shipment ' + seconds(b.n('clock:freight:' + stage, stage === 1 ? 15 : 27))
        : b.flag('starved')
          ? 'The battery has to ration shells after losing the train.'
          : 'A Spire on C3 can destroy the supply column at stage one.'
    );
  },
};

function boardingCrew(b: Battle, where: Cell) {
  return b.troops(where, 21).filter((u) => !u.flying);
}

// Each incoming transport carries one reserve squad in addition to its
// regular airlift capacity. The player has to fly the hull into the drop zone.
function reserve(b: Battle) {
  const fresh = b.units.filter(
    (u) => u.team === 0 && live(u) && u.type === 'dropship' && !b.flag('used:' + u.id) && b.flag('reserve:' + u.id)
  );
  const zones: Cell[] = ['A2', 'C1', 'E5'];
  if (!b.building('office') && !b.flag('authority')) zones.push('C5');
  for (const zone of zones) {
    const ship = fresh.find((u) => distance(u, b.at(zone)) < 18 && !(u.empTimer > 0));
    if (!ship) continue;
    if (!b.action('drop-' + zone.toLowerCase(), 'Deploy reserve', zone)) continue;
    b.set('used:' + ship.id, true);
    b.spawn(0, zone, ['engineer', 'droid', 'droid', 'rocket']);
    b.say(zone, 'Boarding section on the deck.', 'flight');
  }
  const crews = b.units.some(
    (u) => u.team === 0 && live(u) && !b.sim.legends.special(u.id) && (!u.flying || u.passengers?.length)
  );
  const works = b.buildings.some((a) => a.team === 0 && a.hp > 0 && ['droidbay', 'yard'].includes(a.type));
  if (!crews && !fresh.length && !works && !b.flag('authority'))
    b.fail('We lost the last crew that could board the wreck and recover the flight recorder.');
}
function boardingParty(b: Battle) {
  reserve(b);
  if (!b.owns('pad') && !b.disabled('pad') && boardingCrew(b, 'A2').length && b.ready('pad', 17)) b.seize('pad');
  if ((b.owns('pad') || (b.disabled('pad') && b.secure('A2', 19))) && b.once('pad')) {
    outpost(b, 'A2', 3);
    powerUp(b, 'A2');
    b.spawn(0, 'A2', ['engineer', 'rocket', 'droid', 'droid']);
    b.say('A2', 'Reinforcements have landed on the pad we captured.', 'flight');
    b.save(1);
  }
  const liveBand = !b.disabled('antenna');
  if (
    liveBand &&
    !b.flag('decoy') &&
    b.action(
      'false-report',
      'Loop stolen orders',
      'C1',
      b.owns('pad') || b.troops('C1', 25).length > 0,
      'Secure pad or reach office'
    )
  ) {
    b.set('decoy', true);
    const screen = b.troops('C1', 33, 2).filter(armed);
    if (screen.length)
      b.send(
        screen.map((u) => u.id),
        'E5',
        true
      );
    b.say('C1', 'The guards are following the broadcast to the motors.', 'static');
    b.scan('C1', 25);
  }
  const shear = b.unit('shear');
  const assault = boardingCrew(b, 'E5');
  const working = !b.flag('evacuated') && !!shear && b.near('shear', 'E5', 28) && !assault.length;
  const left = b.deadline('tools', 88, working);
  if (!left && !b.flag('enginesLost')) {
    b.set('enginesLost', true);
    b.strike('motors');
    b.say('E5', 'Reserve tow engines cut loose.', 'hit');
  }
  const engineer = assault.some((u) => u.type === 'engineer');
  const disarmed = !shear && b.owns('motors', 1) && !!assault.length;
  const seized = b.hold('motors', disarmed && engineer, 2.5, 0.5);
  if (disarmed && (seized >= 2.5 || b.secure('E5', 20))) b.seize('motors');
  if (b.owns('motors') && b.once('engines')) {
    b.set('evacuated', true);
    b.spawn(0, 'E5', ['gunship', 'engineer']);
    b.say('E5', 'The spare engines are airborne and can make one more tow.', 'flight');
    b.save(1);
  }
}

function escape(b: Battle) {
  if (b.once('shunt')) {
    b.pawn('shunter', 'C5', 'Recorder shunter', 1, 'logistics');
    b.scan('C5', 21, 16);
    const pursuers = b.spawn(2, 'D4', ['skimmer', 'rocket', 'droid']);
    b.send(
      pursuers.map((u) => u.id),
      'C5',
      true
    );
    b.say('C5', 'Cut off the shunter before the thieves escape with the flight recorder.', 'rail');
    b.radio('A8', 'C5');
  }
  const car = b.unit('shunter');
  if (car) {
    b.set('wreckX', car.x);
    b.set('wreckZ', car.z);
    b.mark('shunter', true);
    if (b.elapsed > 0 && b.deadline('shuttle', 31) <= 0 && b.travel('shunter', ['D5', 'E5'], false, 10))
      return b.fail('Rustborn got the flight recorder out through the engine yard.');
    return;
  }
  const point = { x: b.n('wreckX'), z: b.n('wreckZ') };
  const us = b.troops(point, 15).some((u) => !u.flying),
    them = b.enemy(point, 14).some((u) => !u.flying);
  const secondsLeft = 16 - b.hold('lift', them && !us, 16, 1);
  if (secondsLeft <= 0) return b.fail('The boarding party took the recorder from the wreck and escaped.');
  if (b.hold('salvage', us, 3, 1) >= 3) b.set('authority', true);
  b.pin(b.cell(point), 'Recorder wreck', 'primary', true, point);
  if (b.visible(point)) b.fx('load', point, undefined, 15, b.n('hold:salvage') / 3);
}

export const bailout: OperationScript = {
  deploy(b) {
    b.health(b.post('pad', 'A2', 'Outer pad', 2, 'helipad'), 1800);
    b.health(b.post('office', 'C1', 'Fleet office', 2, 'radar'), 3970);
    b.health(b.post('antenna', 'E1', 'Forgery antenna', 2, 'relay_pylon'), 1300);
    b.health(b.post('motors', 'E5', 'Reserve engines', 1, 'factory'), 3470);
    b.health(b.pawn('shear', 'E5', 'Cutting rig', 1, 'towrig'), 1150);
    for (const u of b.units) if (u.type === 'dropship' && u.team === 0) b.set('reserve:' + u.id, true);
    b.scan('A2', 18);
    b.scan('E5', 13);
  },
  step(b) {
    boardingParty(b);
    const office = b.building('office');
    if (!office && !b.flag('authority')) escape(b);
    else if (office && !b.flag('authority')) {
      const troops = b.troops(office, 18);
      const auditor = troops.some((u) => u.type === 'engineer');
      const clear = auditor || (troops.some((u) => !u.flying) && !b.enemy(office, 14).some(armed));
      const open = b.hold('unlock', clear, 6, 0.43);
      if (open >= 6 || b.owns('office')) {
        b.seize('office');
        b.set('authority', true);
        b.save(2);
        b.say(office, 'June has the flight recorder.', 'static');
      } else {
        b.mark('office', true, 'Recover order');
        if (b.visible(office)) b.fx('load', office, undefined, 16, open / 6);
      }
    }
    if (b.ended) return;
    const engines = !!b.flag('evacuated');
    if (b.flag('authority') && (b.flag('decoy') || b.disabled('antenna'))) {
      b.result('engines', engines);
      return b.win(b.flag('decoy') ? 'A' : 'B');
    }
    b.targets('pad', 'shear', 'antenna');
    if (b.get('motors')) b.mark('motors', !engines);
    const band = b.flag('decoy') ? 'Looping orders' : b.disabled('antenna') ? 'Antenna down' : 'Forgery live';
    b.show(
      b.flag('authority')
        ? 'Deny the counterfeit band'
        : !office
          ? 'Intercept the flight recorder'
          : 'Take back the fleet office',
      band +
        ' · ' +
        (engines
          ? 'Engines safe'
          : !b.get('motors')
            ? 'Reserve lost'
            : !b.get('shear')
              ? 'Board motors · ' + Math.floor(40 * b.n('hold:motors')) + '%'
              : 'Shears ' + seconds(b.n('clock:tools', 88))),
      office ? 'Auditors can open the office under fire.' : 'Ground crews can lift the recorder at a wreck.',
      'Land a reserve squad from each dropship at A2, C1 or E5.'
    );
  },
};
