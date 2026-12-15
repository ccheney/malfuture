import { dropship, interceptor } from './aircraft.js';
import type { CpuMesh, ModelFactoryHelpers, ModelMap } from '../../models.js';
import { createGlassbonePalette } from '../../buildings/glassbone/palette.js';
import { shard, tripod, gyro, cauterizer } from './frames.js';
import { siphon, reclaimer, tractor } from './recovery.js';
import { bike, dart, mirage } from './airfoils.js';
import { wraith, helio, spectre } from './armor.js';
import { stalker, parabola } from './walkers.js';
import { arcology, flatDeck, apex, shardspine } from './command.js';

export function buildUnits(ctx: ModelFactoryHelpers): ModelMap<CpuMesh> {
  const kit = { ctx, p: createGlassbonePalette(ctx.M) };
  return {
    droid: shard(kit),
    rocket: tripod(kit),
    engineer: gyro(kit),
    purge: cauterizer(kit),
    harvester: siphon(kit),
    salvager: reclaimer(kit),
    mcv: arcology(kit),
    scout: bike(kit),
    flamer: helio(kit),
    tank: wraith(kit),
    siege: parabola(kit),
    gunship: mirage(kit),
    interceptor: interceptor(kit),
    dropship: dropship(kit),
    swarmer: flatDeck(kit),
    logistics: shardspine(kit),
    empwalker: stalker(kit),
    railgun: spectre(kit),
    towrig: tractor(kit),
    skimmer: dart(kit),
    leviathan: apex(kit),
  };
}
