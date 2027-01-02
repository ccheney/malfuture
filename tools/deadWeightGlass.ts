import { act, capture, construct, force, march, train, type Trial, type Orders } from './deadWeightOrders.js';
import { fieldReport } from '../src/game/campaign/deadWeight/fieldOrders.js';

function channel(orders: Orders, timeout = 200): Trial {
  return {
    timeout,
    orders(b, t) {
      orders(b, t);
      if (t % 2 === 0) {
        train(b, 'vehicle', ['tank', 'scout']);
        train(b, 'droid', ['rocket', 'droid']);
      }
    },
  };
}

const stair = (blackout: boolean): Trial => ({
  timeout: 140,
  orders(b, t) {
    if (blackout) {
      if (t < 19) return march(b, 'A3');
      if (!b.disabled('light')) return march(b, 'A2', ['light']);
      if (!b.disabled('long')) return march(b, 'A1', ['long']);
      return march(b, 'D2', ['cross']);
    }
    // One bike changes the angle. The rest intercept the runner before
    // committing to the stair, then follow another scout to the long gun.
    const group = force(b),
      bikes = group.filter((u) => u.type === 'scout');
    if (!b.disabled('cross')) {
      march(b, 'D2', ['cross'], false, bikes.slice(0, 1));
      const screen = group.filter((u) => u !== bikes[0]);
      if (t < 8) march(b, 'C3', ['spotter'], true, screen);
      else march(b, 'D2', ['cross'], false, screen);
    } else {
      const first = b.rt.getState().checkpoints.find((c) => c.checkpointId.endsWith(':dw:1'));
      march(b, 'A1', ['long'], false, bikes.slice(-1));
      if (!bikes.length || t >= Math.ceil(first?.savedAtSimSec ?? 0) + 4)
        march(
          b,
          'A1',
          ['long'],
          false,
          group.filter((u) => u !== bikes.at(-1))
        );
    }
  },
});

const feeders = (strip: boolean): Trial => ({
  timeout: 160,
  orders(b, t) {
    if (t % 2 === 1) {
      construct(b, ['power', 'droidbay']);
      train(b, 'droid', ['rocket', 'droid']);
    }
    const east = strip ? !b.disabled('high') : b.disabled('low');
    const key = east ? 'high' : 'low',
      cell = east ? 'D2' : 'A3';
    if (strip) {
      const siphon = b.unit('siphon');
      if (siphon) march(b, cell, [], false, [siphon]);
    }
    capture(b, key, cell);
    march(
      b,
      cell,
      [key],
      false,
      force(b).filter((u) => !u.isEngineer)
    );
  },
});

const rack = (pay: boolean): Trial => ({
  timeout: 200,
  orders(b, t) {
    // Get the ambush to the crossing before the second truck leaves.
    if (pay && t < 10) return march(b, 'C3', [], true);
    if (pay && !b.flag('bought')) act(b, 'bid');
    if (t % 2 === 0 && (!pay || b.flag('bought') || b.player.credits >= 2350)) {
      train(b, 'vehicle', ['tank', 'scout']);
      train(b, 'droid', ['rocket', 'droid']);
    }
    if (pay && !b.flag('done1')) march(b, 'C3', [], true);
    else if (!pay && (b.hard || b.flag('done0')) && !b.flag('done1')) march(b, 'C1', [], true);
    else if (b.flag('once:diversion')) march(b, 'D3', [], true);
    else if (!b.flag('done0')) march(b, 'C3', [], true);
    else march(b, 'D3', [], true);
  },
});

const trainCar = (guns: boolean): Trial => ({
  timeout: 210,
  orders(b, t) {
    if (guns) {
      if (!b.owns('eastGun') && !b.owns('westGun')) {
        capture(b, 'eastGun', 'B2');
        march(
          b,
          'B2',
          [],
          true,
          force(b).filter((u) => !u.isEngineer)
        );
        return;
      }
      act(b, 'fire-battery');
    } else {
      if (!b.flag('dark')) act(b, 'dark');
      if (!b.flag('sent:twin')) act(b, 'twin');
      if (t < 10) return;
    }
    act(b, 'record');
    march(b, 'C4', [], true);
  },
});

const counterSignal = (alarm: boolean) =>
  channel((b, t) => {
    if (alarm && !b.flag('alarm')) {
      act(b, 'alarm');
      if (!b.owns('repeater'))
        capture(
          b,
          'repeater',
          'B2',
          force(b)
            .filter((u) => u.isEngineer)
            .slice(0, 1)
        );
      const army = force(b).filter((u) => !u.isEngineer);
      march(b, 'B2', [], true, army.slice(0, 4));
      march(b, 'C3', [], false, army.slice(4));
      return;
    }
    if (!alarm && t === 1) act(b, 'sing');
    capture(b, 'works', 'E2');
    march(
      b,
      'E2',
      ['works'],
      b.disabled('works'),
      force(b).filter((u) => !u.isEngineer)
    );
  });

const sonar = (pier: boolean) =>
  channel((b, t) => {
    if (pier && t === 1) act(b, 'divert');
    if (!b.disabled('west')) march(b, 'B2', ['west']);
    else march(b, 'D2', ['east']);
  });

const signal = (original: boolean) =>
  channel((b, t) => {
    act(b, original ? 'uncut' : 'forgery');
    act(b, 'rebuild');
    if (b.player.lowPower) construct(b, ['power', 'power', 'power']);
    const keys = original ? ['rig1', 'rig2'] : ['original', 'copy'];
    const key = keys.find((k) => !b.disabled(k));
    if (!b.owns('mast') && b.get('mast') && (original || !key)) capture(b, 'mast', 'A1');
    const troops = force(b).filter((u) => !u.isEngineer);
    if (!original && key && b.hard) {
      if (t > 25) capture(b, 'mast', 'A1');
      // Keep four escorts with the engineers so the demolition team has
      // enough firepower to silence both amplifiers before the rig arrives.
      march(b, key === 'original' ? 'B2' : 'C2', [key], false, troops.slice(4));
      march(b, t < 25 ? 'B2' : 'A1', [], true, troops.slice(0, 4));
      return;
    }
    if (!original && key) capture(b, key, key === 'original' ? 'B2' : 'C2');
    // A rebuilt mast is on the turntable, away from the original site.
    const mast = b.get('mast');
    if (!mast) march(b, 'C3', [], true, troops);
    else if (!key) march(b, b.cell(mast), [], true, troops);
    else if (original) march(b, t < 30 ? 'C3' : 'B2', [key], true, troops);
    else march(b, key === 'original' ? 'B2' : 'C2', [key], false, troops);
  });

const witness = (steam: boolean): Trial => ({
  timeout: 165,
  orders(b) {
    const carrier = b.sim.unitById.get(b.n('courier'));
    if (steam && !b.disabled('valve')) march(b, 'D2', ['valve']);
    else if (!b.disabled('archive')) march(b, 'C3', ['archive']);
    else if (!carrier) {
      const p = fieldReport(b.rt)?.pins.find((p) => p.label === 'Dropped codes');
      march(b, p?.x !== undefined && p.z !== undefined ? { x: p.x, z: p.z } : 'C3');
    } else march(b, steam ? 'E3' : 'B3');
  },
});

export const glassbone: Record<string, Trial> = {
  G1A: stair(false),
  G1B: stair(true),
  G2A: feeders(true),
  G2B: feeders(false),
  G3A: rack(true),
  G3B: rack(false),
  G4A: trainCar(false),
  G4B: trainCar(true),
  G5A: counterSignal(false),
  G5B: counterSignal(true),
  G6A: sonar(false),
  G6B: sonar(true),
  G7A: signal(true),
  G7B: signal(false),
  G8A: witness(false),
  G8B: witness(true),
};
