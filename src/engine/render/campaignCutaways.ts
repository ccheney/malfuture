import { towerNames } from '../../assets/environment/skyline.js';
import { TILE_SIZE, clamp } from '../math.js';
import type { CameraLike, PropBatch, PropInstanceLike, RenderableItem, RendererContext } from './programsAndBuffers.js';

export type CoverItem = Pick<
  RenderableItem,
  'wx' | 'wz' | 'inCamera' | 'inShadow' | 'isBuilding' | 'entity' | 'liveTelemetryAllowed'
> &
  Partial<Pick<RenderableItem, 'wy' | 'sy'>>;

// Only static campaign architecture. In particular, no cars, kiosks, or
// street furniture. The reception halls share a prefix with some attractions.
const architecture = /^campaign_(?:tower_|monument_|hall_|home_(?:ironbloom|glassbone|chitin|aurelia|rustborn)$)/;
export const isCampaignArchitecture = (type: string, stage?: string) =>
  architecture.test(type) || ((stage === 'campaign_cell' || stage === 'campaign_horizon') && towerNames.has(type));

// The prop fragment shader keeps three of sixteen ink samples at this style.
// Shadows, scales, world-space fog and picking IDs are left alone.
export const CUTAWAY_STYLE = -1.875;
const binSize = TILE_SIZE * 8;

interface Structure {
  batch: PropBatch;
  data: Float32Array;
  styleIndex: number;
  prop: PropInstanceLike;
  x: number;
  z: number;
  low: number;
  high: number;
  halfWidth: number;
  halfDepth: number;
  cos: number;
  sin: number;
  seen: number;
}

interface District {
  bins: (Structure[] | undefined)[];
  stride: number;
  maxHeight: number;
  margin: number;
  frame: number;
  faded: Structure[];
  hiddenSigns: Set<PropInstanceLike>;
}

const districts = new WeakMap<RendererContext, District>();

// Mounted signs are drawn separately from the facade. Hide the corresponding
// quads only in the renderer whose camera has cut away that facade.
export function campaignHiddenSigns(ctx: RendererContext): ReadonlySet<PropInstanceLike> | undefined {
  return districts.get(ctx)?.hiddenSigns;
}

function setStyle(p: Structure, style: number) {
  if (p.data[p.styleIndex] === style) return;
  p.data[p.styleIndex] = style;
  p.batch._dirty = true;
}

// A replay can change the underlying palette during a cutaway. Restore the
// current source style, leaving the prop itself untouched.
function restore(p: Structure) {
  const style = p.prop.colorStyle;
  setStyle(p, style !== undefined && Number.isFinite(style) ? Math.fround(style) : -1);
}

export function releaseCampaignCutaways(ctx: RendererContext) {
  const district = districts.get(ctx);
  if (!district) return;
  for (const p of district.faded) restore(p);
  districts.delete(ctx);
}

// The normalized model already has a local bounding box. Keep one oriented
// box per prop in bins by center and bound the query by the tallest roof.
export function indexCampaignCutaways(ctx: RendererContext) {
  releaseCampaignCutaways(ctx);
  const stride = Math.ceil((ctx.mapSize * TILE_SIZE) / binSize);
  let district: District | undefined;
  for (const batch of ctx._propBatches) {
    if (!isCampaignArchitecture(batch.type, batch.chunks[0]?.props[0]?.stage)) continue;
    const bounds = ctx.modelLibrary?.props?.[batch.type]?.bounds ?? batch.parts[0]?.mesh.bounds;
    if (!bounds) continue;
    district ??= {
      bins: new Array(stride * stride),
      stride,
      maxHeight: -Infinity,
      margin: 0,
      frame: 0,
      faded: [],
      hiddenSigns: new Set(),
    };
    for (const { data, props } of batch.chunks)
      for (let o = 0; o < data.length; o += 8) {
        const scale = data[o + 3];
        if (!(scale > 0)) continue;
        const cos = Math.cos(data[o + 4]),
          sin = Math.sin(data[o + 4]);
        const cx = (bounds.minX + bounds.maxX) * 0.5 * scale,
          cz = (bounds.minZ + bounds.maxZ) * 0.5 * scale;
        const x = data[o] + cx * cos + cz * sin,
          z = data[o + 2] + cz * cos - cx * sin;
        const halfWidth = (bounds.maxX - bounds.minX) * 0.5 * scale;
        const halfDepth = (bounds.maxZ - bounds.minZ) * 0.5 * scale;
        const h = scale * batch.heightScale;
        const low = data[o + 1] + bounds.minY * h,
          high = data[o + 1] + bounds.maxY * h;
        district.maxHeight = Math.max(district.maxHeight, high);
        district.margin = Math.max(district.margin, Math.hypot(halfWidth, halfDepth));
        const cell =
          clamp(Math.floor(z / binSize), 0, stride - 1) * stride + clamp(Math.floor(x / binSize), 0, stride - 1);
        (district.bins[cell] ??= []).push({
          batch,
          data,
          styleIndex: o + 6,
          prop: props[o / 8],
          x,
          z,
          low,
          high,
          halfWidth,
          halfDepth,
          cos,
          sin,
          seen: 0,
        });
      }
  }
  if (district) districts.set(ctx, district);
}

// Clip the actor-to-eye segment to the roof and foundation, then test its
// span on both local wall axes and on the segment normal. The third axis
// rejects diagonal near misses at the corners of long, shallow halls.
function obscures(p: Structure, x: number, y: number, z: number, dx: number, dy: number, dz: number, pad: number) {
  const start = Math.max(0, (p.low - y) / dy),
    end = Math.min(1, (p.high - y) / dy);
  if (start >= end) return false;
  const mid = (end + start) * 0.5,
    span = (end - start) * 0.5;
  const ox = x + dx * mid - p.x,
    oz = z + dz * mid - p.z;
  const u = ox * p.cos - oz * p.sin,
    v = ox * p.sin + oz * p.cos;
  const du = dx * p.cos - dz * p.sin,
    dv = dx * p.sin + dz * p.cos;
  const w = p.halfWidth + pad,
    d = p.halfDepth + pad;
  return (
    Math.abs(u) <= w + span * Math.abs(du) &&
    Math.abs(v) <= d + span * Math.abs(dv) &&
    Math.abs(u * dv - v * du) <= w * Math.abs(dv) + d * Math.abs(du)
  );
}

function trace(district: District, item: CoverItem, camera: CameraLike) {
  const { wx: x, wz: z, entity: e } = item;
  const y = (item.wy ?? 0) + (item.isBuilding ? 1.6 * (item.sy ?? 1) : 0.66);
  const { viewProj: m, eye } = camera;
  // inCamera is broad (a padded ground rectangle), especially when zoomed
  // out. A unit outside the actual viewport must not ghost the skyline.
  const w = m[3] * x + m[7] * y + m[11] * z + m[15];
  if (
    !(w > 0) ||
    Math.abs(m[0] * x + m[4] * y + m[8] * z + m[12]) > w ||
    Math.abs(m[1] * x + m[5] * y + m[9] * z + m[13]) > w
  )
    return;
  const dx = eye[0] - x,
    dy = eye[1] - y,
    dz = eye[2] - z;
  if (!(dy > 0) || y >= district.maxHeight) return;
  const t = Math.min(1, (district.maxHeight - y) / dy);
  const pad = item.isBuilding
    ? Math.min(3, Math.min(e.w ?? 2, e.h ?? 2) * TILE_SIZE * 0.33)
    : clamp(e.radius ?? 0.53, 0.35, 1.2);
  const margin = district.margin + pad * Math.SQRT2;
  const { stride, bins, frame } = district;
  const x0 = Math.max(0, Math.floor((x + Math.min(0, dx * t) - margin) / binSize));
  const x1 = Math.min(stride - 1, Math.floor((x + Math.max(0, dx * t) + margin) / binSize));
  const z0 = Math.max(0, Math.floor((z + Math.min(0, dz * t) - margin) / binSize));
  const z1 = Math.min(stride - 1, Math.floor((z + Math.max(0, dz * t) + margin) / binSize));
  for (let row = z0; row <= z1; row++)
    for (let col = x0; col <= x1; col++) {
      const bin = bins[row * stride + col];
      if (!bin) continue;
      for (const p of bin) {
        if (p.seen === frame || !obscures(p, x, y, z, dx, dy, dz, pad)) continue;
        if (!p.seen) district.faded.push(p);
        p.seen = frame;
        setStyle(p, CUTAWAY_STYLE);
        district.hiddenSigns.add(p.prop);
      }
    }
}

export function updateCampaignCutaways(ctx: RendererContext, items: readonly CoverItem[], camera?: CameraLike) {
  const district = districts.get(ctx);
  if (!district) return;
  const frame = ++district.frame;
  district.hiddenSigns.clear();
  // The final render list already excludes hidden/cloaked units. Reject
  // shadow-only actors, fog memories, and non-actor passes (salvage, debris).
  if (camera)
    for (const item of items) {
      if (
        !item.inCamera ||
        item.liveTelemetryAllowed === false ||
        item.entity.dead ||
        item.entity.kind !== (item.isBuilding ? 'building' : 'unit')
      )
        continue;
      trace(district, item, camera);
    }
  let kept = 0;
  for (const p of district.faded) {
    if (p.seen === frame) district.faded[kept++] = p;
    else {
      restore(p);
      p.seen = 0;
    }
  }
  district.faded.length = kept;
}
