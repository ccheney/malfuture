import { distance, live, type Battle, type Cell, type OperationScript } from '../battle.js';
import { bind, drop, friendly, lastLocation, nearest, saveLocation, works } from './equipment.js';

const lots = ['B2', 'D2', 'E3'] as const;
const reclaimers = ['middle', 'outer'] as const;

/** The rig carries unprocessed scrap. Linking a different wreck before cashing
 * in increases yield but exposes the entire chain if the tow is destroyed. */
function towChain(b: Battle) {
  const load = b.n('load');
  const rig = load ? b.sim.unitById.get(b.n('loaded')) : friendly(b, 'towrig')[0];
  if (!rig || !live(rig)) {
    if (load) {
      const where = lastLocation(b, 'loaded', 'D2');
      drop(b, where, load);
      b.say(where, 'Cable snapped. Loose scrap on the road.', 'tow');
      b.set('load', 0);
      b.set('chain', 0);
      b.set('previous', '');
    }
    return;
  }
  saveLocation(b, 'loaded', rig);
  const plant = nearest(rig, works(b, 'extractor'));
  if (load && plant && distance(plant, rig) < 16) {
    const paid = b.sim.depositRawScrap(0, load, { silent: true, worldX: plant.x, worldZ: plant.z });
    if (paid > 0) {
      b.set('load', Math.max(0, load - paid));
      if (paid >= load) {
        b.say(plant, 'Load banked. Furnace running.', 'forge');
        b.save(1);
        b.set('chain', 0);
        b.set('previous', '');
      }
    }
    return;
  }
  const cell = lots.find((c) => distance(b.at(c), rig) < 24 && c !== b.flag('previous'));
  const heap = cell
    ? nearest(
        rig,
        b.sim.scrapFields.filter((p) => p.amount >= 1 && distance(p, b.at(cell)) < 26)
      )
    : undefined;
  if (load) {
    b.fx('tow', rig, { x: rig.x - Math.sin(rig.yaw) * 7, z: rig.z - Math.cos(rig.yaw) * 7 }, 4, b.n('chain') / 3, true);
    if (plant) b.pin(b.cell(plant), 'Unload chain', 'extract', false, plant);
  }
  const links = b.n('chain');
  if (links >= 3) return;
  if (
    b.action(
      'link',
      'Hook wreck' + (links ? ' · +' + links * 25 + '%' : ''),
      cell,
      !!heap,
      'Tow-Rig at a fresh wreck'
    ) &&
    heap &&
    cell
  ) {
    const lifted = Math.min(122, Math.floor(heap.amount));
    heap.amount -= lifted;
    b.add('load', Math.round(lifted * (1 + 0.25 * links)));
    b.set('loaded', rig.id);
    b.add('chain', 1);
    b.set('previous', cell);
    if (links) b.set('chained', true);
    b.say(rig, links ? 'Chain extended. Keep the rig alive.' : 'Load secured. Return or risk another hook.', 'tow');
  }
}

function contest(b: Battle) {
  for (const key of reclaimers) {
    const truck = b.unit(key);
    if (truck) {
      saveLocation(b, key, truck);
      b.set(key + ':cargo', Math.max(0, truck.cargo || 0));
      b.mark(key);
    } else if (b.once('spill:' + key)) {
      const wreck = lastLocation(b, key, key === 'middle' ? 'D2' : 'E3');
      drop(b, wreck, b.n(key + ':cargo') + 85);
      if (b.visible(wreck)) b.say(wreck, 'Reclaimer down. Its cargo is ours for the taking.', 'hit');
    }
  }
  for (const cell of lots) {
    const p = b.at(cell);
    const exposed = b.visible(p);
    if (exposed && !b.sim.scrapFields.some((f) => f.amount > 0 && distance(f, p) <= 26)) continue;
    b.pin(cell, 'Wreck field', 'secondary');
  }
  const available = b.sim.scrapFields.reduce((sum, p) => sum + p.amount, 0);
  if (available < 360 && b.every('supply', 42, 4)) {
    const cell: Cell = b.n('reserve') % 2 ? 'D2' : 'B2';
    b.add('reserve', 1);
    drop(b, cell, 380);
    const escort = b.spawn(1, cell, ['scout', 'droid']);
    b.send(
      escort.map((u) => u.id),
      'B4',
      true
    );
    b.say(cell, 'Another convoy hit the ditch. Escorts inbound.', 'tow');
  }
}

export const doubleOrNothing: OperationScript = {
  deploy(b) {
    b.set('smelted', 0);
    // A private starting pile would bypass the salvage race.
    for (const pile of b.sim.scrapFields) pile.amount = 0;
    for (const cell of lots) drop(b, cell, 310);
    for (const [n, key] of reclaimers.entries()) {
      const worker = b.pawn(key, n === 0 ? 'D2' : 'E3', 'Reclaimer', 1, 'salvager', 'target', false);
      saveLocation(b, key, worker);
    }
    const smelter = works(b, 'extractor')[0];
    if (smelter) bind(b, 'smelter', 'Field smelter', smelter, 'protect');
    b.scan('B2', 14);
    b.scan('D2', 12);
  },
  step(b) {
    if (!works(b, 'yard').length) return b.fail('The last yard fell. The field furnace has gone cold.');
    if (!works(b, 'extractor').length) return b.fail('The field smelter was destroyed. The loan is called in.');
    contest(b);
    towChain(b);
    const hauled = b.n('smelted');
    const killed = b.count(reclaimers);
    if (hauled + 1e-5 >= 300 && killed === 2) return b.win(b.flag('chained') ? 'B' : 'A');
    if (hauled >= 150) b.save(2);
    if (!friendly(b, 'towrig').length && !friendly(b, 'salvager').length) {
      if (b.action('loan', 'Call relief rig', 'B4', true)) {
        b.spawn(0, 'B4', ['salvager']);
        b.say('B4', 'Last spare off the bed.', 'tow');
      }
    }
    if (
      !b.flag('technical') &&
      b.action('plate', 'Armored Technical · 70 Alloy', 'B4', b.player.alloy >= 70, '70 Alloy needed')
    ) {
      b.player.alloy -= 70;
      const truck = b.spawn(0, 'B4', ['scout'])[0];
      if (truck) b.health(truck, 1100);
      b.set('technical', true);
    }
    const pending = b.n('load');
    const room = b.player.alloyStorageCap - b.player.alloy;
    const alarm =
      room < 1
        ? 'Alloy storage full. Spend Alloy to free space.'
        : b.player.lowPower
          ? 'Smelter needs power.'
          : 'Two Glassbone reclaimers are stripping the fields.';
    b.show(
      killed < 2 ? 'Wreck both reclaimers and smelt 300 Alloy.' : 'Smelt the remaining wreckage.',
      Math.min(300, Math.floor(hauled)) + '/300 Alloy · ' + killed + '/2 wrecked',
      pending
        ? Math.ceil(pending) + ' scrap on the cable. A wreck spills the entire load.'
        : killed === 2 && room >= 1
          ? 'Reclaimers destroyed.'
          : alarm,
      'Processed Alloy still counts after spending it. A second field on one tow pays a bonus.'
    );
  },
};
