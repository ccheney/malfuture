/**
 * SignagePass — Batched 3D World Signage Overlay Pass for Tier 1 & Tier 2 cyberpunk city props.
 *
 * Maps UV-aligned signage quads onto billboard/marquee faces of visible city props
 * in 1 batched WebGL2 draw call into the MRT G-Buffer (RT0 albedo + RT2 emissive),
 * feeding Bloom, Screen-Space Neon GI, wet puddle reflections, and HDR headroom.
 */

import { TILE_SIZE, clamp } from '../math.js';
import { PALETTE, getTeamColor } from '../../assets/palette.js';
import { VERTEX_STRIDE_FLOATS, createDynamicBuffer } from '../gl.js';
import { getAtlasSlotUv, SIGNAGE_SLOTS_BY_KIND } from '../htmlSignageAtlas.js';
import {
  isCityBuildingProp,
  type CameraLike,
  type CullBounds,
  type DynamicBufferLike,
  type GLContextLike,
  type ProgramLike,
  type PropInstanceLike,
  type RenderSimulationLike,
  type RenderStats,
  type RgbTuple,
} from './programsAndBuffers.js';

const MAX_SIGNAGE_QUADS = 1024;
const MAX_SIGNAGE_VERTS = MAX_SIGNAGE_QUADS * 4;
const MAX_SIGNAGE_INDICES = MAX_SIGNAGE_QUADS * 6;
const MAX_SIGNAGE_DIST = 70.0;

export interface SignageMount {
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  yaw?: number;
  slotType: string;
}

export interface SignageQuad {
  cx: number;
  cy: number;
  cz: number;
  rx: number;
  rz: number;
  nx: number;
  nz: number;
  hw: number;
  hh: number;
  uv: [number, number, number, number];
  tint: RgbTuple;
  glitchAmt: number;
  emissive: number;
  seed: number;
}

export interface SignageCollectOptions {
  staticProps?: PropInstanceLike[];
  waystations?: PropInstanceLike[];
  sim?: RenderSimulationLike | null;
  camBounds?: CullBounds | null;
  camTargetX?: number;
  camTargetZ?: number;
  maxDist?: number;
  ignoreFog?: boolean;
  isBuildingExplored?:
    | ((sim: RenderSimulationLike | null | undefined, tx: number, tz: number, w: number, h: number) => boolean)
    | null;
}

export interface SignageAtlasLike {
  enabled?: boolean;
  texture?: WebGLTexture | null;
}

export interface SignageDrawOptions {
  program?: ProgramLike | null;
  atlas?: SignageAtlasLike | null;
  sim?: RenderSimulationLike | null;
  camera?: CameraLike | null;
  time?: number;
  staticProps?: PropInstanceLike[];
  camBounds?: CullBounds | null;
  ignoreFog?: boolean;
  isBuildingExplored?:
    | ((sim: RenderSimulationLike | null | undefined, tx: number, tz: number, w: number, h: number) => boolean)
    | null;
  bindCommonLightingUniforms?: ((program: ProgramLike, camera: CameraLike, time: number) => void) | null;
  hdrEnabled?: boolean;
  stats?: RenderStats | null;
}

/**
 * Exact local-space billboard/marquee mount descriptors matching mesh coordinates in
 * `src/assets/models.js`, `cityPropsWave4.js`, `cityPropsWave5.js`, and `expansionModels.js`.
 */
export const PROP_SIGNAGE_MOUNTS: Record<string, SignageMount[]> = {
  // Tier 1 — Dedicated Signage & Commercial Landmarks
  holoBillboard: [{ x: 0, y: 2.15, z: 0.24, w: 1.44, h: 0.82, yaw: 0, slotType: 'wide' }],
  neonSign: [{ x: 0, y: 1.65, z: 0.215, w: 0.56, h: 1.08, yaw: 0, slotType: 'tall' }],
  neonBillboardStack: [
    { x: -0.08, y: 1.92, z: 0.505, w: 1.7, h: 0.6, yaw: 0, slotType: 'market' },
    { x: 0.14, y: 2.98, z: 0.405, w: 1.56, h: 0.56, yaw: 0, slotType: 'bounty' },
    { x: -0.04, y: 3.98, z: -0.055, w: 1.4, h: 0.52, yaw: 0, slotType: 'wide' },
  ],
  vertSignTower: [
    { x: 1.02, y: 3.2, z: 0.275, w: 0.42, h: 2.55, yaw: 0, slotType: 'tall' },
    { x: 1.02, y: 3.2, z: -0.055, w: 0.42, h: 2.55, yaw: Math.PI, slotType: 'tall' },
    { x: -0.98, y: 2.45, z: 0.325, w: 0.34, h: 1.82, yaw: 0, slotType: 'tall' },
    { x: 0.275, y: 3.85, z: 1.0, w: 0.36, h: 1.92, yaw: Math.PI * 0.5, slotType: 'tall' },
    { x: 0.025, y: 6.46, z: 0.225, w: 0.84, h: 0.36, yaw: 0.22, slotType: 'wide' },
  ],
  holoMall: [
    { x: 0, y: 1.92, z: 1.965, w: 3.84, h: 0.42, yaw: 0, slotType: 'market' },
    { x: -0.58, y: 4.59, z: 0.565, w: 1.68, h: 0.62, yaw: 0, slotType: 'wide' },
    { x: 2.4, y: 2.15, z: 0.28, w: 0.24, h: 1.64, yaw: 0, slotType: 'tall' },
  ],
  holoArcadePlaza: [
    { x: 0, y: 1.1, z: 0.77, w: 1.88, h: 0.34, yaw: 0, slotType: 'marquee' },
    { x: -0.62, y: 0.5, z: 0.825, w: 0.64, h: 0.4, yaw: 0, slotType: 'wide' },
    { x: 0.62, y: 0.5, z: 0.825, w: 0.64, h: 0.4, yaw: 0, slotType: 'bounty' },
  ],
  neonCapsuleHotel: [
    { x: -1.045, y: 2.0, z: 0.24, w: 0.38, h: 1.84, yaw: -Math.PI * 0.5, slotType: 'hotel' },
    { x: 0.32, y: 2.88, z: 0.94, w: 0.7, h: 0.15, yaw: 0, slotType: 'marquee' },
  ],
  holoMonument: [{ x: 0, y: 1.72, z: 0.43, w: 0.56, h: 0.56, yaw: 0, slotType: 'monument' }],
  dataMonolith: [
    { x: 1.06, y: 3.45, z: 0.275, w: 0.22, h: 1.9, yaw: 0, slotType: 'tall' },
    { x: 0, y: 4.65, z: 0.585, w: 1.1, h: 0.56, yaw: 0, slotType: 'monument' },
  ],
  rail_waystation: [{ x: 0, y: 2.25, z: 1.075, w: 2.34, h: 0.3, yaw: 0, slotType: 'maglev' }],
  monorailStation: [{ x: 0, y: 1.62, z: 0.795, w: 2.8, h: 0.16, yaw: 0, slotType: 'maglev' }],

  // Tier 2 — Megacity Skyline & District Props
  megaTower: [
    { x: 0.18, y: 3.3, z: 0.845, w: 0.8, h: 0.52, yaw: 0, slotType: 'wide' },
    { x: 0.14, y: 4.14, z: 0.385, w: 0.78, h: 0.36, yaw: 0.18, slotType: 'wide' },
    { x: -1.04, y: 1.38, z: 0.515, w: 0.2, h: 1.08, yaw: 0, slotType: 'tall' },
  ],
  cyberSpire: [
    { x: 1.04, y: 3.85, z: 0.445, w: 0.22, h: 1.82, yaw: 0, slotType: 'tall' },
    { x: -1.04, y: 4.45, z: -0.255, w: 0.22, h: 1.66, yaw: 0, slotType: 'tall' },
  ],
  habBlock: [
    { x: 0.24, y: 5.15, z: 0.215, w: 0.92, h: 0.4, yaw: 0, slotType: 'wide' },
    { x: 1.24, y: 2.18, z: 0.545, w: 0.22, h: 1.25, yaw: 0, slotType: 'tall' },
  ],
  arcologyBlock: [
    { x: 0.46, y: 4.51, z: 0.29, w: 0.98, h: 0.42, yaw: -0.24, slotType: 'wide' },
    { x: 1.4, y: 2.35, z: 0.475, w: 0.22, h: 1.4, yaw: 0, slotType: 'tall' },
  ],
  megaplexBlock: [
    { x: 0.15, y: 5.2, z: 1.225, w: 1.2, h: 0.72, yaw: 0, slotType: 'wide' },
    { x: -1.53, y: 5.83, z: 0.06, w: 1.02, h: 0.44, yaw: 0.12, slotType: 'wide' },
  ],
  skylineCitadel: [
    { x: 1.35, y: 3.56, z: 1.235, w: 0.86, h: 0.4, yaw: 0, slotType: 'wide' },
    { x: -2.06, y: 5.1, z: 0.355, w: 0.25, h: 2.4, yaw: 0, slotType: 'tall' },
  ],
  urbanCanopyBlock: [
    { x: 1.38, y: 5.53, z: -0.04, w: 0.9, h: 0.42, yaw: 0.25, slotType: 'wide' },
    { x: -2.35, y: 1.85, z: 0.655, w: 0.25, h: 1.32, yaw: 0, slotType: 'tall' },
  ],
  neonShantyStack: [
    { x: 0.3, y: 3.84, z: 0.23, w: 0.72, h: 0.32, yaw: -0.18, slotType: 'wide' },
    { x: 1.12, y: 2.15, z: 0.925, w: 0.22, h: 1.12, yaw: 0, slotType: 'tall' },
  ],
  ramenArcade: [
    { x: 0, y: 0.78, z: 0.905, w: 1.76, h: 0.52, yaw: 0, slotType: 'wide' },
    { x: 0, y: 1.24, z: 1.325, w: 1.86, h: 0.11, yaw: 0, slotType: 'marquee' },
    { x: 1.24, y: 2.05, z: 0.345, w: 0.22, h: 1.32, yaw: 0, slotType: 'ramen' },
  ],
  transitArcade: [
    { x: 0, y: 2.9, z: 0.235, w: 1.22, h: 0.46, yaw: 0, slotType: 'wide' },
    { x: 2.08, y: 1.32, z: 0.815, w: 0.22, h: 0.98, yaw: 0, slotType: 'tall' },
  ],
  nightMarketBazaar: [
    { x: -0.72, y: 0.48, z: 0.915, w: 0.68, h: 0.2, yaw: 0, slotType: 'marquee' },
    { x: 0.72, y: 0.48, z: 0.915, w: 0.68, h: 0.2, yaw: 0, slotType: 'marquee' },
  ],
  neonFuelDepot: [{ x: 0, y: 1.58, z: 1.225, w: 2.18, h: 0.13, yaw: 0, slotType: 'marquee' }],
  civicArenaDome: [{ x: 0, y: 0.92, z: 1.485, w: 1.28, h: 0.28, yaw: 0, slotType: 'marquee' }],
};

function selectSlotIndex(slotType: string, seedInt: number): number {
  const slotsMap = SIGNAGE_SLOTS_BY_KIND as Record<string, number[]>;
  const choices = slotsMap[slotType] || SIGNAGE_SLOTS_BY_KIND.wide;
  return choices[Math.abs(seedInt) % choices.length];
}

function getInfluenceTint(sim: RenderSimulationLike | null | undefined, wx: number, wz: number): RgbTuple | null {
  const inf = sim?.influenceField;
  if (!inf) return null;
  const mapSize = sim?.map?.size || Math.round(Math.sqrt(inf.length)) || 128;
  const tx = clamp(Math.floor(wx / TILE_SIZE), 0, mapSize - 1);
  const tz = clamp(Math.floor(wz / TILE_SIZE), 0, mapSize - 1);
  const v = inf[tz * mapSize + tx];
  if (!v || v <= 0) return null;
  // influenceField encodes team index + 1 (or team bitmask); pick color cleanly
  const teamId = v > 10 ? 0 : Math.max(0, v - 1);
  const tc = getTeamColor(teamId);
  return tc?.secondary || tc?.primary || null;
}

/**
 * Collect world-space signage quad descriptors for visible, explored, non-destroyed props & waystations.
 * Pure helper usable by both `SignagePass` and unit tests.
 */
export function collectVisibleSignageQuads({
  staticProps = [],
  waystations = [],
  sim = null,
  camBounds = null,
  camTargetX = 0,
  camTargetZ = 0,
  maxDist = MAX_SIGNAGE_DIST,
  ignoreFog = false,
  isBuildingExplored = null,
}: SignageCollectOptions): SignageQuad[] {
  const quads: SignageQuad[] = [];
  const maxD2 = maxDist * maxDist;

  const isExplored = (wx: number, wz: number): boolean => {
    const fog =
      sim?.fog && !Array.isArray(sim.fog) && !ArrayBuffer.isView(sim.fog)
        ? (sim.fog as { isWorldVisible?: (x: number, z: number) => boolean })
        : null;
    if (ignoreFog || !fog) return true;
    if (typeof isBuildingExplored === 'function') {
      const tx = Math.floor(wx / TILE_SIZE);
      const tz = Math.floor(wz / TILE_SIZE);
      return isBuildingExplored(sim, tx, tz, 1, 1);
    }
    if (typeof fog.isWorldVisible === 'function') {
      return fog.isWorldVisible(wx, wz);
    }
    return true;
  };

  const emitFromList = (list: PropInstanceLike[], isExpansionEntity: boolean): void => {
    for (let i = 0; i < list.length && quads.length < MAX_SIGNAGE_QUADS; i++) {
      const p = list[i];
      if (!p || p.state === 'destroyed') continue;
      if (p.hp !== undefined && p.hp <= 0) continue;

      const type = isExpansionEntity ? 'rail_waystation' : p.type;
      const mounts = PROP_SIGNAGE_MOUNTS[type];
      if (!mounts || mounts.length === 0) continue;

      const wx = p.x ?? p.wx ?? ((p.tx ?? 0) + 0.5) * TILE_SIZE;
      const wz = p.z ?? p.wz ?? ((p.tz ?? 0) + 0.5) * TILE_SIZE;

      if (camBounds) {
        if (wx + 6 < camBounds.minX || wx - 6 > camBounds.maxX || wz + 6 < camBounds.minZ || wz - 6 > camBounds.maxZ) {
          continue;
        }
      }
      const dx = wx - camTargetX;
      const dz = wz - camTargetZ;
      if (dx * dx + dz * dz > maxD2) continue;
      if (!isExplored(wx, wz)) continue;

      const wy = p.y ?? 0;
      const baseScale = p.scale ?? 1.0;
      const propScaleMult = !isExpansionEntity && isCityBuildingProp(type) ? 1.2 : 1.0;
      const heightScale = !isExpansionEntity && isCityBuildingProp(type) ? 1.18 : 1.0;
      const sc = baseScale * propScaleMult;
      const yaw = p.yaw ?? 0;
      const cosP = Math.cos(yaw);
      const sinP = Math.sin(yaw);

      const maxHp = p.maxHp ?? p.hpMax ?? 0;
      const hpRatio = maxHp > 0 && p.hp !== undefined ? clamp(p.hp / maxHp, 0, 1) : 1.0;
      const glitchAmt = hpRatio < 0.6 ? clamp((0.6 - hpRatio) / 0.6, 0.18, 1.0) : 0.0;

      const infTint = getInfluenceTint(sim, wx, wz);
      const tint = infTint || PALETTE.vitrix.voltaicMid;
      const seedBase = Math.round((p.seed ?? i * 7 + wx * 0.3 + wz * 0.5) * 10);

      for (let m = 0; m < mounts.length && quads.length < MAX_SIGNAGE_QUADS; m++) {
        const mt = mounts[m];
        const slotIndex = selectSlotIndex(mt.slotType, seedBase + m);
        const uv = getAtlasSlotUv(slotIndex) as [number, number, number, number];

        // Apply exact propInstanced.vert transform:
        // scaled = (x, y * heightScale, z) * sc; rotY(yaw): x' = x*c + z*s, z' = -x*s + z*c
        const lx = mt.x * sc;
        const ly = mt.y * heightScale * sc;
        const lz = mt.z * sc;
        const cx = wx + lx * cosP + lz * sinP;
        const cy = wy + ly;
        const cz = wz - lx * sinP + lz * cosP;

        const mYaw = mt.yaw || 0;
        const cosM = Math.cos(mYaw);
        const sinM = Math.sin(mYaw);
        // Local quad right (+X) and normal (+Z) rotated by mt.yaw, then by prop yaw
        const rLx = cosM;
        const rLz = -sinM;
        const nLx = sinM;
        const nLz = cosM;

        const rx = rLx * cosP + rLz * sinP;
        const rz = -rLx * sinP + rLz * cosP;
        const nx = nLx * cosP + nLz * sinP;
        const nz = -nLx * sinP + nLz * cosP;

        const hw = mt.w * 0.5 * sc;
        const hh = mt.h * 0.5 * heightScale * sc;

        quads.push({
          cx,
          cy,
          cz,
          rx,
          rz,
          nx,
          nz,
          hw,
          hh,
          uv,
          tint,
          glitchAmt,
          emissive: isExpansionEntity ? 1.35 : 1.25,
          seed: (seedBase + m) * 0.13,
        });
      }
    }
  };

  emitFromList(staticProps, false);
  emitFromList(waystations, true);
  return quads;
}

/**
 * Batched WebGL2 renderer pass for live world signage quads.
 */
export class SignagePass {
  gl: GLContextLike;
  batch: DynamicBufferLike | null;
  _verts: Float32Array;
  _indices: Uint32Array;
  lastQuadCount: number;

  constructor(gl: GLContextLike) {
    this.gl = gl;
    this.batch = createDynamicBuffer(gl, MAX_SIGNAGE_VERTS, MAX_SIGNAGE_INDICES) as DynamicBufferLike;
    this._verts = new Float32Array(MAX_SIGNAGE_VERTS * VERTEX_STRIDE_FLOATS);
    this._indices = new Uint32Array(MAX_SIGNAGE_INDICES);
    this.lastQuadCount = 0;
  }

  /**
   * Build and submit 1 batched draw call into the active MRT G-Buffer.
   */
  draw({
    program,
    atlas,
    sim,
    camera,
    time = 0,
    staticProps,
    camBounds,
    ignoreFog = false,
    isBuildingExplored = null,
    bindCommonLightingUniforms,
    hdrEnabled = false,
    stats = null,
  }: SignageDrawOptions): void {
    const gl = this.gl;
    if (!program || !atlas || !atlas.enabled || !atlas.texture || !this.batch) {
      this.lastQuadCount = 0;
      return;
    }

    const waystations = sim?.worldMechanics?.waystations || sim?.waystations || sim?.map?.waystations || [];
    const quads = collectVisibleSignageQuads({
      staticProps,
      waystations,
      sim,
      camBounds,
      camTargetX: camera?.targetX ?? 0,
      camTargetZ: camera?.targetZ ?? 0,
      ignoreFog,
      isBuildingExplored,
    });

    this.lastQuadCount = quads.length;
    if (quads.length === 0) return;

    const verts = this._verts;
    const indices = this._indices;
    let vBase = 0;
    let vFloat = 0;
    let iIdx = 0;

    for (let i = 0; i < quads.length; i++) {
      const q = quads[i];
      const dx = q.rx * q.hw;
      const dz = q.rz * q.hw;
      const [u0, v0, u1, v1] = q.uv;
      const tr = q.tint[0];
      const tg = q.tint[1];
      const tb = q.tint[2];

      // 4 corners: TL (u0,v0), TR (u1,v0), BR (u1,v1), BL (u0,v1)
      const corners: Array<[number, number, number, number, number]> = [
        [q.cx - dx, q.cy + q.hh, q.cz - dz, u0, v0],
        [q.cx + dx, q.cy + q.hh, q.cz + dz, u1, v0],
        [q.cx + dx, q.cy - q.hh, q.cz + dz, u1, v1],
        [q.cx - dx, q.cy - q.hh, q.cz - dz, u0, v1],
      ];

      for (let c = 0; c < 4; c++) {
        const [px, py, pz, cu, cv] = corners[c];
        verts[vFloat++] = px;
        verts[vFloat++] = py;
        verts[vFloat++] = pz;
        verts[vFloat++] = q.nx;
        verts[vFloat++] = 0;
        verts[vFloat++] = q.nz;
        verts[vFloat++] = cu;
        verts[vFloat++] = cv;
        verts[vFloat++] = tr;
        verts[vFloat++] = tg;
        verts[vFloat++] = tb;
        verts[vFloat++] = q.glitchAmt;
        verts[vFloat++] = q.emissive;
        verts[vFloat++] = q.seed;
      }

      // Double-triangle CCW winding facing outward (+normal)
      indices[iIdx++] = vBase;
      indices[iIdx++] = vBase + 3;
      indices[iIdx++] = vBase + 2;
      indices[iIdx++] = vBase;
      indices[iIdx++] = vBase + 2;
      indices[iIdx++] = vBase + 1;
      vBase += 4;
    }

    this.batch.update(verts, vBase, indices, iIdx);

    gl.useProgram(program);
    if (typeof bindCommonLightingUniforms === 'function' && camera) {
      bindCommonLightingUniforms(program, camera, time);
    }

    const u = program._uniforms;
    gl.activeTexture(gl.TEXTURE11);
    gl.bindTexture(gl.TEXTURE_2D, atlas.texture);
    if (u.uSignageTex) gl.uniform1i(u.uSignageTex, 11);
    if (u.uHdrEnabled) gl.uniform1f(u.uHdrEnabled, hdrEnabled ? 1.0 : 0.0);

    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(false);
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(-1.0, -1.0);

    gl.bindVertexArray(this.batch.vao);
    gl.drawElements(gl.TRIANGLES, iIdx, gl.UNSIGNED_INT, 0);

    gl.disable(gl.POLYGON_OFFSET_FILL);
    gl.enable(gl.CULL_FACE);
    gl.depthMask(true);
    gl.depthFunc(gl.LESS);
    gl.bindVertexArray(null);

    if (stats) {
      stats.drawCalls++;
      stats.triangles += iIdx / 3;
    }
  }

  dispose(): void {
    if (this.batch) {
      this.batch.dispose();
      this.batch = null;
    }
  }
}
