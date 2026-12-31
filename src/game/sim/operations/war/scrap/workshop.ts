import type { SimBuildingState } from '../../../../simulation.js';
import type { Battle } from '../battle.js';
import { bind, friendly, works } from './equipment.js';

/** These shortcuts execute the same timed pack and legal-footprint checks as
 * player-issued facility orders. The trailer can be shot during the move. */
export function trailer(b: Battle) {
  return friendly(b, 'mcv').find((u) => u.packedBuildingType === 'factory');
}

export function relocate(b: Battle, shop: SimBuildingState | undefined, allowPack = true) {
  const truck = trailer(b);
  if (truck) {
    b.set('folded', true);
    const cell = b.cell(truck);
    b.pin(cell, 'Garage trailer', 'secondary', false, truck);
    if (b.action('unfold', 'Unfold Garage', cell)) {
      const garage = b.sim.deployRustbornTrailer(0, truck.id);
      if (!garage) {
        b.say(truck, 'The trailer can’t deploy until the pad is clear.', 'static');
        return;
      }
      const facility = works(b, 'factory').find((x) => x.id === garage.id);
      if (facility) bind(b, 'garage', 'Rolling Garage', facility, 'support');
      b.add('unfolded', 1);
      b.set('unfold:' + garage.id, true);
      b.say(truck, 'Restore power to the open Garage.', 'forge');
      b.save(2, works(b, 'yard').length > 0 || friendly(b, 'mcv').length > 0);
    }
  } else if (shop && shop.team === 0 && allowPack) {
    const cell = b.cell(shop);
    if (shop.packing) {
      b.pin(cell, 'Folding Garage', 'extract', false, shop);
      return;
    }
    if (b.action('fold', 'Fold Garage', cell) && b.sim.packRustbornFacility(0, shop.id)) {
      b.set('packing', true);
      b.say(shop, 'Unbolting the last line.', 'tow');
    }
  }
}
