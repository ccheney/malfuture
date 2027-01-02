import { projectToScreen } from '../engine/math.js';
import { renderX, renderZ } from '../engine/render/motion.js';
import { LEGENDS } from '../game/legendRoster.js';
import { LEGEND_RADIUS, type LegendSystem } from '../game/sim/legends.js';

// Only draw the local command's signals. The audit mark is a saved point,
// never a pointer to a moving enemy in the fog.
export function drawLegendSignals(
  ctx: CanvasRenderingContext2D,
  system: LegendSystem,
  team: number,
  view: Float32Array | number[],
  w: number,
  h: number,
  alpha = 1,
  selected?: readonly number[]
) {
  const l = system.get(team);
  if (!l) return;
  const sim = system.sim,
    now = sim.time;
  const project = (x: number, z: number, height = 0) =>
    projectToScreen(x, sim.map.getHeightAtWorld(x, z) + height, z, view, w, h);
  ctx.save();
  ctx.strokeStyle = ctx.fillStyle = LEGENDS[l.faction].color;
  ctx.shadowColor = '#020d13';
  ctx.shadowBlur = 3;
  ctx.lineWidth = 2;
  const ring = (p: { x: number; z: number }, r: number) => {
    ctx.beginPath();
    const x = renderX(p, alpha);
    const z = renderZ(p, alpha);
    for (let i = 0; i <= 40; i++) {
      const a = (i * Math.PI) / 20;
      const screen = project(x + Math.sin(a) * r, z + Math.cos(a) * r, 0.18);
      if (!screen) continue;
      if (!i) ctx.moveTo(screen.x, screen.y);
      else ctx.lineTo(screen.x, screen.y);
    }
    ctx.stroke();
  };
  if (!l.id) {
    ring(l, 3.8);
    const p = project(l.x, l.z, 1);
    if (p) {
      ctx.font = 'bold 14px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('✚  ' + LEGENDS[l.faction].name, p.x, p.y);
    }
  } else {
    const actor = alpha === 1 ? l : (system.unit(l.id) ?? l);
    const hero = system.unit(l.id);
    if (selected?.includes(l.id) && hero && hero.hp > 0 && !hero.empTimer && l.disabledUntil <= now) {
      ctx.save();
      ctx.globalAlpha = 0.55;
      ctx.setLineDash([7, 5]);
      ring(hero, LEGEND_RADIUS);
      ctx.restore();
    }
    if (l.channel) ring(actor, 1.8 + 0.25 * Math.sin(now * 3));
    if (l.stanceUntil > now) ring(actor, l.faction === 'ironbloom' ? LEGEND_RADIUS : 12);
    if (l.gateUntil > now && l.barrier > 0) {
      const x = renderX(actor, alpha);
      const z = renderZ(actor, alpha);
      const dx = Math.sin(l.angle),
        dz = Math.cos(l.angle);
      const side = (d: number, y: number) => project(x + dx * 2 + d * dz, z + dz * 2 - d * dx, y);
      const a = side(-10, 0),
        b = side(10, 0),
        c = side(10, 2.8),
        d = side(-10, 2.8);
      if (a && b && c && d) {
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        for (const v of [b, c, d]) ctx.lineTo(v.x, v.y);
        ctx.closePath();
        ctx.stroke();
        ctx.globalAlpha = 0.27;
        ctx.fill();
        ctx.globalAlpha = 1;
      }
    }
    if (l.photo) ring(l.photo, 12);
    const heart = system.unit(l.heart);
    if (heart && heart.hp > 0) ring(heart, 12);
    for (const t of l.trails) {
      if (t.until <= now) continue;
      const p = project(t.x, t.z, 0.2);
      if (p) {
        ctx.globalAlpha = Math.min(1, (t.until - now) / 4);
        ctx.fillRect(p.x - 2, p.y - 2, 4, 4);
      }
    }
    ctx.globalAlpha = 1;
    for (const wreck of l.wrecks)
      if (wreck.until > now && sim.scrapFields.some((f) => f.id === wreck.pile && f.amount >= wreck.amount))
        ring(wreck, 1.65);
    if (l.mark && l.mark.until > now) {
      const { x, z, yaw } = l.mark;
      ring(l.mark, 2);
      const p = project(x, z),
        q = project(x + Math.sin(yaw) * 4, z + Math.cos(yaw) * 4);
      if (p && q) {
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(q.x, q.y);
        ctx.stroke();
      }
    }
  }
  ctx.restore();
}
