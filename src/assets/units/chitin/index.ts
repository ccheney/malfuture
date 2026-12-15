import { dropship, interceptor } from './aircraft.js';
import type { CpuMesh, ModelFactoryHelpers, ModelMap } from '../../models.js';
import { arachnid, belcher, karkinos } from './assault.js';
import { mantis, ravager, scorpid, weaver } from './broodlings.js';
import { grazer, scarab } from './gatherers.js';
import { graft, matriarch, mother } from './hive.js';
import { goreweaver, maw, sovereign, synapse } from './titans.js';
import { locust, strider, wasp } from './wings.js';

/** Chitin Covenant units share their shells, bones and organs with the growing hive. */
export function buildUnits(ctx: ModelFactoryHelpers): ModelMap<CpuMesh> {
  return {
    droid: mantis(ctx),
    rocket: scorpid(ctx),
    engineer: weaver(ctx),
    purge: ravager(ctx),
    harvester: grazer(ctx),
    salvager: scarab(ctx),
    mcv: matriarch(ctx),
    scout: locust(ctx),
    flamer: belcher(ctx),
    tank: karkinos(ctx),
    siege: arachnid(ctx),
    gunship: wasp(ctx),
    interceptor: interceptor(ctx),
    dropship: dropship(ctx),
    swarmer: mother(ctx),
    logistics: goreweaver(ctx),
    empwalker: synapse(ctx),
    railgun: maw(ctx),
    towrig: graft(ctx),
    skimmer: strider(ctx),
    leviathan: sovereign(ctx),
  };
}
