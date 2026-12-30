import { act, construct, force, march, train, type Trial } from './deadWeightOrders.js';
import { armed, distance, live, type Battle, type Cell } from '../src/game/sim/operations/war/battle.js';

// All decisions here are ordinary player orders. The alternate pilots exercise
// the second solution on the same battlefield, with the same economy and fog.
function direct(b: Battle, cell: Cell, keys: string[], group = force(b), fight = false) {
  march(
    b,
    cell,
    keys,
    fight,
    group.filter((u) => u.type !== 'railgun' || u.id !== b.n('site:cannon'))
  );
}
function overrun(b: Battle, key: string, cell: Cell) {
  const site = b.building(key);
  if (site && b.visible(site))
    for (const u of force(b)) {
      if (u.type === 'engineer' && u.engineerTargetId !== site.id) b.sim.issueEngineerAction(u.id, site.id);
    }
  direct(
    b,
    cell,
    [key],
    force(b).filter((u) => !u.engineerTargetId)
  );
}
function reinforce(b: Battle) {
  train(b, 'vehicle', ['tank', 'scout']);
  train(b, 'droid', ['rocket', 'droid']);
}
function coverPort(b: Battle) {
  const pad = b.get('port');
  if (!pad || b.buildings.some((a) => a.type === 'aegis_dome' && a.team === 0)) return;
  const c = b.sim.map.worldToTile(pad.x, pad.z);
  for (let r = 1; r <= 6; r++)
    for (let x = -r; x <= r; x++)
      for (let z = -r; z <= r; z++) {
        if (Math.max(Math.abs(x), Math.abs(z)) !== r) continue;
        const tx = c.tx + x - 1,
          tz = c.tz + z - 1;
        if (b.sim.canPlaceBuilding(0, 'aegis_dome', tx, tz) && b.sim.placeBuilding(0, 'aegis_dome', tx, tz)) return;
      }
}
function choices(alt: boolean): Record<string, Trial> {
  return {
    A1: {
      timeout: 115,
      orders(b) {
        const scouts = force(b).filter((u) => u.type === 'scout');
        const boats = force(b).filter((u) => u.type === 'skimmer');
        if (alt && !b.flag('water')) march(b, 'D2', [], false, [...scouts, ...boats]);
        if (!alt && !b.flag('bypass')) march(b, b.flag('feint') ? 'B1' : 'B4', [], false, scouts);
        const shots = alt ? b.flag('water') : b.flag('bypass');
        const front = force(b).filter((u) => shots || (u.type !== 'scout' && u.type !== 'skimmer'));
        direct(b, b.disabled('southGun') ? 'D1' : 'C1', shots ? ['southGun', 'northGun'] : [], front, true);
      },
    },
    A2: {
      timeout: 200,
      orders(b, time) {
        if (alt || time >= (b.hard ? 14 : 28)) act(b, alt ? 'relief' : 'harden');
        construct(b, ['refinery', 'droidbay']);
        train(b, 'droid', ['rocket', 'droid']);
        if (!alt && !b.hard && time < 27) march(b, 'D2', [], true);
        else if (alt || b.hard) overrun(b, 'raiders', 'E1');
        else direct(b, 'E1', ['raiders']);
      },
    },
    A3: {
      timeout: 144,
      orders(b, time) {
        const cell = alt ? 'E3' : 'C3';
        const field = force(b).filter(armed);
        if (!b.flag('burn') && (!alt || b.n('draw:E3') < 30)) march(b, cell, [], false, field);
        else if (alt && b.n('draw:E3') >= 30) {
          const haulers = b.units.filter(
            (u) => u.type === 'harvester' && u.team === 0 && live(u) && distance(u, b.at('E3')) < 20
          );
          if (b.n('draw:E3') >= 42 && haulers.length)
            b.send(
              haulers.map((u) => u.id),
              'C2'
            );
        }
        if (act(b, 'fire-bank') || act(b, alt ? 'rupture' : 'scorch-roots')) return;
        if (time % 6 === 1) act(b, alt ? 'draw-e3' : 'draw-c3');
      },
    },
    A4: {
      timeout: 210,
      orders(b) {
        if (!b.flag('taken')) {
          if (alt) {
            if (b.get('yardship')) direct(b, 'C4', ['yardship']);
            else if (b.get('lathe')) march(b, b.get('lathe')!);
          } else {
            direct(b, 'D4', ['motor'], force(b).filter(armed));
            if (!b.get('motor')) {
              const yard = b.get('yardship');
              const current = yard && b.visible(yard) ? yard : 'C4';
              march(
                b,
                current,
                [],
                false,
                force(b).filter((u) => u.type === 'engineer')
              );
              if (yard && b.visible(yard)) march(b, yard, [], true, force(b).filter(armed));
            }
          }
          return;
        }
        reinforce(b);
        direct(b, b.get('cruiser') ? 'B4' : 'A3', ['cruiser', 'breaker', 'tug']);
      },
    },
    A5: {
      timeout: 215,
      orders(b, time) {
        reinforce(b);
        if (!act(b, alt ? 'single' : 'loop')) act(b, 'salvo');
        if (time > (alt ? 11 : 37)) {
          const front = !b.disabled('gate') ? 'C1' : !b.disabled('east') ? 'D1' : 'B1';
          direct(b, front, ['gate', 'east', 'west']);
        }
      },
    },
    A6: {
      timeout: 260,
      orders(b, time) {
        if (!alt && time === 1) coverPort(b);
        if (time > (alt ? 0 : 24) && !act(b, 'orbital-launch') && !act(b, 'counterfire') && alt) act(b, 'divert');
        reinforce(b);
        if (alt && time > 4) {
          if (b.get('valley')) direct(b, 'A3', ['valley']);
          else overrun(b, 'ridge', 'C1');
        } else if (!alt && time > 29) direct(b, b.get('valley') ? 'A3' : 'C1', ['valley', 'ridge']);
      },
    },
    A7: {
      timeout: 190,
      orders(b) {
        march(b, 'C3', [], true);
        if (act(b, 'raise-dial') || (!alt && act(b, 'light-mast')) || (alt && act(b, 'cut-supply'))) return;
        if (act(b, 'lance')) return;
        if (!alt || b.flag('firstLight')) act(b, 'advance');
      },
    },
    A8: {
      timeout: 245,
      orders(b, time) {
        const carriers = b.units.filter((u) => u.team === 0 && u.type === 'dropship' && live(u));
        const air = force(b).filter((u) => u.flying);
        const ground = force(b).filter((u) => !u.flying);
        if (!alt && !b.flag('decoy')) {
          march(b, 'A2');
          act(b, 'false-report');
          return;
        }
        if (alt && b.get('motors') && !b.owns('motors') && time < 80) {
          march(b, 'E5', [], false, b.gentle ? carriers : carriers.slice(0, 1));
          direct(b, 'E5', ['shear'], air);
          if (!b.get('shear') && !ground.some((u) => u.isEngineer && b.cell(u) === 'E5')) act(b, 'drop-e5');
          if (!b.gentle) march(b, 'C1', [], false, carriers.slice(1));
          return;
        }
        march(b, 'C1', [], false, carriers);
        act(b, 'drop-c1');
        if (!b.flag('authority')) march(b, 'C1', [], false, ground);
        if (alt) direct(b, 'E1', ['antenna'], b.flag('authority') ? force(b) : air);
        if (!b.get('office') && !b.flag('authority')) direct(b, 'C5', ['shunter']);
      },
    },
  };
}
export const fleetTrials: Record<string, Trial> = {};
for (const plan of ['A', 'B']) {
  for (const [code, trial] of Object.entries(choices(plan === 'B'))) fleetTrials[code + plan] = trial;
}
