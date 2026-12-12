import type { CpuMesh, ModelFactoryHelpers, ModelMap } from '../../models.js';
import { airWing } from './airwing.js';
import { economy } from './economy.js';
import { workshop } from './fabrication.js';
import { fleet } from './fleet.js';
import { heavy } from './heavy.js';
import { security } from './security.js';

export function buildUnits(ctx: ModelFactoryHelpers): ModelMap<CpuMesh> {
  const make = workshop(ctx);
  return {
    ...security(make),
    ...economy(make),
    ...airWing(make),
    ...fleet(make),
    ...heavy(make),
  };
}
