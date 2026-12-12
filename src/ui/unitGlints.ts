/** A compact specular glint with tapered rays, readable against both snow and asphalt. */
function drawGlint(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, tint: string): void {
  ctx.beginPath();
  const shoulder = size * 0.22;
  ctx.moveTo(x, y - size);
  ctx.lineTo(x + shoulder, y - shoulder);
  ctx.lineTo(x + size * 0.86, y);
  ctx.lineTo(x + shoulder, y + shoulder);
  ctx.lineTo(x, y + size);
  ctx.lineTo(x - shoulder, y + shoulder);
  ctx.lineTo(x - size * 0.86, y);
  ctx.lineTo(x - shoulder, y - shoulder);
  ctx.closePath();
  ctx.lineJoin = 'round';
  ctx.lineWidth = 1.35;
  ctx.strokeStyle = 'rgba(5,14,26,0.74)';
  ctx.stroke();
  ctx.fillStyle = tint;
  ctx.fill();
  ctx.fillStyle = '#fffdeb';
  ctx.fillRect(x - 0.65, y - 0.65, 1.3, 1.3);
}

export function drawRankGlints(ctx: CanvasRenderingContext2D, x: number, y: number, rank: number): void {
  ctx.save();
  if (rank >= 2) {
    drawGlint(ctx, x - 3.6, y, 4.15, '#ffda71');
    drawGlint(ctx, x + 3.6, y, 4.15, '#ffed9c');
  } else drawGlint(ctx, x, y, 4.15, '#ffc55c');
  ctx.restore();
}

export function drawConditionGlints(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radiation: boolean,
  emp: boolean
): void {
  ctx.save();
  if (radiation) {
    drawGlint(ctx, x, y, 3.3, '#bdff79');
    drawGlint(ctx, x + 3.4, y - 3.2, 1.65, '#a0ef85');
  }
  if (emp) {
    const cx = x + (radiation ? 9 : 0);
    ctx.beginPath();
    ctx.moveTo(cx + 1.7, y - 4);
    ctx.lineTo(cx - 1.8, y);
    ctx.lineTo(cx + 1.8, y);
    ctx.lineTo(cx - 1.7, y + 4);
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(5,14,26,0.8)';
    ctx.lineWidth = 2.8;
    ctx.stroke();
    ctx.strokeStyle = '#9cf8ff';
    ctx.lineWidth = 1.3;
    ctx.stroke();
  }
  ctx.restore();
}

/** Immediate pointer feedback while waiting for the host to confirm a Sat-Scan. */
export function drawScanGlint(ctx: CanvasRenderingContext2D, x: number, y: number, age: number): void {
  if (age >= 0.46) return;
  ctx.save();
  ctx.globalAlpha = 1 - Math.max(0, age) / 0.46;
  drawGlint(ctx, x, y, 7.6, '#71fff1');
  ctx.restore();
}

/** Small, open directional marks for orders. Leave the destination visible. */
export function traceOrderTicks(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, attack: boolean): void {
  const d = attack ? Math.SQRT1_2 : 1;
  let a = d,
    b = attack ? d : 0;
  for (let side = 0; side < 4; side++) {
    const tipX = x + a * r,
      tipY = y + b * r;
    ctx.moveTo(tipX + a * 3.4 - b * 2.5, tipY + b * 3.4 + a * 2.5);
    ctx.lineTo(tipX, tipY);
    ctx.lineTo(tipX + a * 3.4 + b * 2.5, tipY + b * 3.4 - a * 2.5);
    const prev = a;
    a = -b;
    b = prev;
  }
}
