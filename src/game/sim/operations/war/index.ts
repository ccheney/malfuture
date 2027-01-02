import { mobilizing, prepareField } from './mobilization.js';
import { advanceRounds } from './ordnance.js';
import { applyWarRoster } from '../../../campaign/deadWeight/roster.js';
import { operationFor, OPERATIONS } from '../../../campaign/deadWeight/book.js';
import { FIELD_REVISION } from '../../../campaign/deadWeight/scenario.js';
import type { Field } from '../types.js';
import { applyWarPreparation, stepWarPreparation } from '../warPreparation.js';
import { deployWarEnemies, stepWarEnemies } from '../warEnemy/index.js';
import { Battle, armed, live, type OperationScript } from './battle.js';
import { recordCompany } from './company.js';
import { muster, fund, openingUnits } from './deployment.js';

import { signal } from './signal.js';
import { collective } from './collective.js';
import { landTheFleet, grandTheftOrbit } from './pentad/landing.js';
import { returnFire, deadAir } from './pentad/guns.js';
import { underPentad } from './pentad/under.js';
import { scrap } from './scrap/index.js';
import { fleet } from './fleet/index.js';
import { brood } from './brood/index.js';
import { foundry } from './ironbloom.js';
const scripts: Record<string, OperationScript> = {
  A9: landTheFleet,
  R9: grandTheftOrbit,
  I9: returnFire,
  G9: deadAir,
  C9: underPentad,
  ...scrap,
  ...fleet,
  ...brood,
  ...foundry,
  ...collective,
  ...signal,
};
function current(sim: Field) {
  const rt = sim.campaignRuntime;
  if (rt?.getFlag('dw:revision') !== FIELD_REVISION || rt.getFlag('dw:homeVisit')) return;
  return operationFor(rt.scenarioId);
}

export function initWar(sim: Field) {
  const op = current(sim);
  if (!op) return false;
  const b = new Battle(sim, op, 0);
  muster(b);
  if (!scripts[op.code]) throw new Error('Missing operation ' + op.code);
  scripts[op.code].deploy(b);
  deployWarEnemies(sim, op);
  sim._rebuildEntityIndexMaps();
  applyWarPreparation(sim, op, b.flag('home'));
  fund(b);
  applyWarRoster(sim, op);
  prepareField(b);
  return true;
}

function checkForRout(b: Battle) {
  // Hot Metal can recover from losing its yard and every gun by
  // sacrificing a bed. Its own economic test decides when it is over.
  if (b.ended || b.sim.tick <= 2 || b.op.code === 'I2') return;
  if (b.flag('released') || b.flag('rounds')) return;
  const friendly = b.units.filter((u) => u.team === 0 && live(u) && !b.sim.legends.special(u.id));
  const armedForce = friendly.some((u) => armed(u) || u.type === 'leviathan' || u.passengers?.length);
  if (armedForce) return;
  const works = b.buildings.some(
    (x) => x.team === 0 && x.hp > 0 && ['factory', 'yard', 'droidbay', 'helipad'].includes(x.type)
  );
  const canBuild = works || friendly.some((u) => u.type === 'mcv' || u.type === 'engineer' || u.type === 'towrig');
  if (!canBuild || (b.op.mode === 'Detachment' && !friendly.some((u) => u.type === 'engineer'))) {
    b.fail('We lost the last of our troops and can’t produce reinforcements.');
  }
}

export function stepWar(sim: Field, dt: number) {
  const op = current(sim);
  if (!op) return false;
  if (sim.isNetClient || sim.isCinematicLocked()) return true;
  const b = new Battle(sim, op, dt);
  stepWarPreparation(sim, op);
  if (mobilizing(b, scripts[op.code])) {
    if (sim.tick === 2) b.save(0);
    b.finish();
    return true;
  }
  advanceRounds(b);
  scripts[op.code].step(b);
  if (!b.ended) stepWarEnemies(sim, op, dt);
  checkForRout(b);
  if (b.flag('win') && op.index < 9 && b.once('company')) {
    const next = OPERATIONS.find((v) => v.commandId === op.commandId && v.index === op.index + 1)!;
    recordCompany(b, next, openingUnits(next));
  }
  if (sim.tick === 2) b.save(0);
  b.finish();
  return true;
}
