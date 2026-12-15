import { dropship, interceptor } from './aircraft.js';
import type { CpuMesh, ModelFactoryHelpers, ModelMap } from '../../models.js';
import { anvil, crucible, furnace, juggernaut } from './armour.js';
import { crawler, hauler } from './collectors.js';
import { hind, skiff } from './flight.js';
import { flagRig, hive, slagjaw, tow } from './trucks.js';
import { burner, salvo, striker, welder } from './ugvs.js';
import { goliath, howitzer } from './walkers.js';

export function buildUnits(ctx: ModelFactoryHelpers): ModelMap<CpuMesh> {
  return {
    droid: striker(ctx),
    rocket: salvo(ctx),
    engineer: welder(ctx),
    purge: burner(ctx),
    harvester: hauler(ctx),
    salvager: crawler(ctx),
    mcv: flagRig(ctx),
    flamer: furnace(ctx),
    tank: anvil(ctx),
    siege: howitzer(ctx),
    gunship: hind(ctx),
    interceptor: interceptor(ctx),
    dropship: dropship(ctx),
    swarmer: hive(ctx),
    logistics: slagjaw(ctx),
    empwalker: goliath(ctx),
    railgun: crucible(ctx),
    towrig: tow(ctx),
    skimmer: skiff(ctx),
    leviathan: juggernaut(ctx),
  };
}
