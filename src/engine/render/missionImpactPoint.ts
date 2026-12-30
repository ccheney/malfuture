import { operationFor } from '../../game/campaign/deadWeight/book.js';
import { FIELD_REVISION } from '../../game/campaign/deadWeight/scenario.js';
import type { Simulation } from '../../game/simulation.js';
import { isEnemyUnitConcealedToViewer } from '../../game/visibilityHelpers.js';

type Point = { x: number; y: number; z: number };
type Subjects = { win?: string[]; loss?: string[]; defenderTypes?: string[] };

// Only sites whose destruction can end the operation. The same 'target'
// marker is also used for optional objectives, diversions and enemy escorts.
// Site bindings follow replacements, including a rebuilt mast or a towed ram.
const subjects: Partial<Record<string, Subjects>> = {
  I1: { win: ['lead', 'rear'], loss: ['bunker'] },
  I2: { win: ['garage', 'gun1', 'gun2'], loss: ['west', 'east'] },
  I3: { win: ['shears'], loss: ['hook0', 'hook1', 'hook2'] },
  I4: { win: ['cannon'] },
  I5: { win: ['landing'], loss: ['mill', 'roof'] },
  I6: { win: ['left', 'right', 'titan'], loss: ['scale'] },
  I7: { win: ['barge'], loss: ['kiln1', 'kiln2'] },
  I8: {
    win: ['gun0', 'gun1', 'gun2', 'wall', 'cab'],
    loss: ['breach', 'shop'],
    defenderTypes: ['siege', 'tank', 'railgun'],
  },
  I9: { loss: ['foundry'] },
  G1: { win: ['long', 'cross'] },
  G2: { win: ['low', 'high'], loss: ['vault'] },
  G3: { win: ['lot0', 'lot1', 'lot2'], loss: ['lot0', 'lot1', 'lot2'] },
  G4: { loss: ['car', 'engine', 'second', 'spare', 'archive'] },
  G5: { win: ['works'] },
  G6: { win: ['west', 'east'], loss: ['foundation'] },
  G7: { loss: ['turn', 'mast'] },
  G9: { loss: ['hospital'] },
  C1: { win: ['eastCrew', 'westCrew', 'cutter', 'lift'] },
  C3: { win: ['salt', 'upper', 'lower'] },
  C4: { win: ['command'] },
  C5: { win: ['walker'] },
  C6: { win: ['scale'], loss: ['nest'] },
  C7: { win: ['west', 'east'], defenderTypes: ['yard', 'mcv'] },
  C8: { win: ['bore', 'cutter'] },
  A1: { win: ['southGun', 'northGun'], loss: ['launch'] },
  A2: { win: ['raiders'], loss: ['west', 'east'] },
  A3: { loss: ['westTank', 'middleTank', 'eastTank'] },
  A4: { win: ['tug', 'breaker', 'cruiser'], loss: ['lathe'], defenderTypes: ['engineer'] },
  A5: { win: ['west', 'gate', 'east'] },
  A6: { win: ['ridge', 'valley'], defenderTypes: ['launchpad', 'mcv', 'yard'] },
  A7: { win: ['guns', 'clutch'], loss: ['hall'], defenderTypes: ['wonder'] },
  A8: { win: ['antenna'] },
  A9: { win: ['flagship'], loss: ['flight1', 'flight2'] },
  R1: { win: ['gun'], loss: ['winch'], defenderTypes: ['towrig'] },
  R2: { win: ['middle', 'outer'], defenderTypes: ['extractor', 'yard'] },
  R3: { win: ['die0', 'die1', 'die2'], loss: ['shears', 'spare'] },
  R4: { win: ['ship', 'cordon'], loss: ['garage'], defenderTypes: ['yard', 'factory', 'mcv'] },
  R5: { win: ['bank', 'barricade', 'clamp'] },
  R7: { win: ['east', 'north'] },
  R8: { win: ['door'], loss: ['ram', 'shop', 'chassis'], defenderTypes: ['towrig'] },
  R9: { win: ['cradle'], loss: ['cradle'], defenderTypes: ['towrig', 'factory'] },
};

/** Choose once, from the frozen result. Never expose a spawn cell or
 * substitute a nearby skirmish for a capture, escape or timed objective. */
export function missionImpactPoint(sim: Simulation): Point | null {
  const rt = sim.campaignRuntime;
  if (!sim.gameOver || rt?.getFlag?.('dw:revision') !== FIELD_REVISION || !sim._recentLosses?.length) return null;
  const op = operationFor(rt.scenarioId);
  const lost = rt.getFlag('dw:lost') === true;
  if (!op || (!lost && !rt.getFlag('dw:win'))) return null;
  const actors = subjects[op.code];
  const keys = lost ? actors?.loss : actors?.win;
  const ids = new Set(keys?.map((key) => rt.getFlag('dw:site:' + key)));
  const player = sim.localTeam;
  const routed = lost && !sim.units?.some((u) => u.team === player && u.hp > 0 && u.weapon && !u.isDecoy);
  const salvo = !lost && (op.index === 9 || op.code === 'A3');
  let best: Point | null = null;
  let priority = 0;
  for (const loss of sim._recentLosses) {
    // A scripted strike can follow the objective check by one fixed tick.
    if (loss.tick < sim.tick - 1 || loss.tick > sim.tick) continue;
    const named = ids.has(loss.id);
    const defender = lost && loss.team === player && (routed || actors?.defenderTypes?.includes(loss.type));
    if (!named && !defender && !salvo) continue;
    const pieces = sim.structuralBreakups?.find(
      (b) => !b.prop && b.id === loss.id && !!b.unit === (loss.kind === 'unit')
    );
    if (loss.team !== player && (pieces?.concealed || loss.type === 'sleeper')) continue;
    if (loss.team !== player && loss.kind === 'unit' && !pieces) {
      const unit = sim.unitById?.get(loss.id);
      // A grounded scripted casualty may leave only a flash. Without an
      // actor or debris, never follow anonymous troops or an optical cloak.
      if (!unit && (!named || sim.teams?.[loss.team]?.faction === 'glassbone')) continue;
      if (unit?.garrisonedIn || isEnemyUnitConcealedToViewer(unit ?? loss, sim, player)) continue;
    }
    // Ordinary ground kills can have no breakup. Loss positions alone are
    // rounded to tenths, so use the matching visual for the exact location.
    const fx = sim.effects?.findLast(
      (e) =>
        e.destruction &&
        (e.destruction === 'building') === (loss.kind === 'building') &&
        Math.round(e.x * 10) / 10 === loss.x &&
        Math.round(e.z * 10) / 10 === loss.z
    );
    // The sterilizers and final orders strike whole areas, including the
    // player's own flagship or cradle. Normal combat FX have already aged
    // before the operation script runs, even on the same tick.
    if (salvo && (loss.tick !== sim.tick || !fx || fx.life !== fx.maxLife || loss.killerTeam !== null)) continue;
    const point = fx ?? pieces;
    if (!point || !sim.fog?.isWorldVisible?.(point.x, point.z)) continue;
    // Loss records are chronological. Favor a terminal objective over
    // collateral, then the largest area hit or the last matching casualty.
    const rank = named ? 3 : salvo && fx?.big ? 2 : 1;
    if (rank < priority) continue;
    priority = rank;
    best = { x: point.x, y: point.y, z: point.z };
  }
  return best;
}
