/**
 * Pooled 900-particle battlefield physics system and 3D volumetric weather streaks
 * (rain, downpour, snow, blizzard, windstorm).
 */

import { driftCore, feedHole, holeOf, pullMote } from './blackHole.js';
import { drawStoryWeather, getStoryEffects, sampleStoryParticles } from './story/effects.js';
import { BLAST_MODE, drawDestruction } from './destruction.js';
import { rememberHit, setBlastScene } from './fxBlastStyle.js';
import { drawImpact, IMPACT_CORE } from './fxImpacts.js';
import { clamp, lerp } from '../math.js';
import { isAmbientLifeEnabled, fillOpenFlatDustDevils, fillHighMastLampMoths } from './fxDronesAndTraffic.js';
import { triggerRenderImpactFrame, isRenderReducedMotion } from './postProcess.js';
import { impactScreenFalloff } from '../camera.js';
import {
  MAX_PARTICLES,
  isDeadPropColorStyle,
  type CameraLike,
  type CullBounds,
  type EmitPooledParticleFn,
  type PooledParticle,
  type RenderSimulationLike,
  type RendererContext,
  type RgbTuple,
} from './programsAndBuffers.js';

interface SmokeEmitterItem {
  id?: number;
  x?: number;
  y?: number;
  z?: number;
  smokeUntil?: number;
}

interface GeoVentEmitterItem {
  x?: number;
  wx?: number;
  y?: number;
  z?: number;
  wz?: number;
  tx?: number;
  tz?: number;
  tapped?: boolean;
}

const _colScratch: [number, number, number] = [0, 0, 0];
const _q0: [number, number, number] = [0, 0, 0];
const _q1: [number, number, number] = [0, 0, 0];
const _q2: [number, number, number] = [0, 0, 0];
const _q3: [number, number, number] = [0, 0, 0];
const _freeParticleSlots: PooledParticle[] = [];
const _ambientAccumByCtx = new WeakMap<object, number>();

interface ParticlePoolCallbacks {
  sim: RenderSimulationLike | null | undefined;
  isWorldVis: (wx: number, wz: number) => boolean;
  sampleH: (wx: number, wz: number) => number;
  dustOut: Array<{ x: number; y: number; z: number; radius: number; seed: number }>;
  dustPool: Array<{ x: number; y: number; z: number; radius: number; seed: number }>;
  mothsOut: Array<{ x: number; y: number; z: number; seed: number }>;
  mothsPool: Array<{ x: number; y: number; z: number; seed: number }>;
}

const _particleCallbacksByCtx = new WeakMap<RendererContext, ParticlePoolCallbacks>();

function getParticleCallbacks(
  ctx: RendererContext,
  sim: RenderSimulationLike | null | undefined
): ParticlePoolCallbacks {
  let cb = _particleCallbacksByCtx.get(ctx);
  if (!cb) {
    const entry: ParticlePoolCallbacks = {
      sim,
      isWorldVis: (wx: number, wz: number): boolean => ctx._isWorldVisible(entry.sim, wx, wz),
      sampleH: (wx: number, wz: number): number => ctx.sampleTerrainHeight(wx, wz),
      dustOut: [],
      dustPool: [],
      mothsOut: [],
      mothsPool: [],
    };
    cb = entry;
    _particleCallbacksByCtx.set(ctx, cb);
  }
  cb.sim = sim;
  return cb;
}

function hash01(n: number): number {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

const WEATHER_SPAN = 64;

// The offsets are a function of the particle index alone. Keep the original
// double precision so a cache hit cannot change a wrap or splash threshold.
function weatherSamples(
  count: number,
  x: [number, number],
  z: [number, number],
  phase: [number, number]
): Float64Array {
  const samples = new Float64Array(count * 3);
  for (let i = 0; i < count; i++) {
    samples[i * 3] = hash01(i * x[0] + x[1]) * WEATHER_SPAN;
    samples[i * 3 + 1] = hash01(i * z[0] + z[1]) * WEATHER_SPAN;
    samples[i * 3 + 2] = hash01(i * phase[0] + phase[1]);
  }
  return samples;
}
let rainSamples: Float64Array | undefined;
let snowSamples: Float64Array | undefined;
let windSamples: Float64Array | undefined;
function precipitationSamples(snow: boolean): Float64Array {
  if (snow) return (snowSamples ??= weatherSamples(260, [2.9, 7], [4.3, 11], [7.1, 19]));
  return (rainSamples ??= weatherSamples(240, [3.1, 1], [5.7, 2], [9.3, 4]));
}

function emitRuinSmokeWisps(
  ctx: RendererContext,
  sim: RenderSimulationLike | null | undefined,
  bounds: CullBounds | null | undefined,
  simTime: number,
  list: SmokeEmitterItem[] | undefined,
  yOff: number,
  szBase: number,
  maxPerPass: number,
  emitted: number
): number {
  if (!Array.isArray(list) || list.length === 0) return emitted;
  for (let i = 0; i < list.length && emitted < maxPerPass; i++) {
    const item = list[i];
    if (!item || simTime >= (item.smokeUntil ?? 0)) continue;
    const load = list === sim?.wreckage && item.id != null ? ctx._towLoads?.get(item.id) : undefined;
    if (load && !ctx._isWorldVisible(sim, item.x ?? 0, item.z ?? 0)) continue;
    const wx = load?.x ?? item.x ?? 0;
    const wz = load?.z ?? item.z ?? 0;
    if (bounds && (wx < bounds.minX || wx > bounds.maxX || wz < bounds.minZ || wz > bounds.maxZ)) continue;
    if (!ctx._isWorldVisible(sim, wx, wz)) continue;
    if (ctx._randP() > 0.38) continue;
    const wy = (load?.y ?? item.y ?? ctx.sampleTerrainHeight(wx, wz)) + yOff;
    const maxLife = ctx._randRange(1.5, 2.3);
    ctx._emitPooledParticle(
      'smoke',
      wx + ctx._randRange(-0.35, 0.35),
      wy,
      wz + ctx._randRange(-0.35, 0.35),
      ctx._randRange(-0.35, 0.35),
      ctx._randRange(0.95, 1.75),
      ctx._randRange(-0.35, 0.35),
      szBase * ctx._randRange(0.8, 1.2),
      szBase * ctx._randRange(2.4, 3.6),
      maxLife,
      -0.25,
      0.75,
      0.0,
      0,
      0,
      0.2,
      0.22,
      0.26,
      0.0,
      0.56,
      2.0
    );
    emitted++;
  }
  return emitted;
}

interface HitstopPooledParticle extends PooledParticle {
  /** Seconds this particle stays frozen after a heavy impact (render time, not frames). */
  hitstopTime?: number;
}

/** Hitstop length for a heavy structure death, and for orbital and catalyst strikes. */
export const HITSTOP_SECONDS = 0.034;
export const HITSTOP_STRIKE_SECONDS = 0.05;
/** At most one impact frame in this window, however many heavy blasts land in it. */
export const IMPACT_FRAME_COOLDOWN_SECONDS = 0.35;
/** Impact frames need the blast this far into the view (impactScreenFalloff), so edge blasts only shake. */
export const IMPACT_FRAME_MIN_FALLOFF = 0.5;
/** Hitstop stamped on every particle assigned while a heavy blast spawns, including reused slots. */
let _armedHitstopSeconds = 0;

/** Render-only impact feel state per renderer (never read by the simulation). */
interface ImpactFeelState {
  /** Render seconds advanced by the particle step; the cooldown clock. */
  clock: number;
  lastImpactAt: number;
  /** While a replay seek fast-forwards, new effects are marked seen and spawn nothing. */
  seeking: boolean;
  accepted: number;
  rejected: number;
}

const _impactFeelByCtx = new WeakMap<object, ImpactFeelState>();

function getImpactFeelState(ctx: object): ImpactFeelState {
  let st = _impactFeelByCtx.get(ctx);
  if (!st) {
    st = {
      clock: 0,
      lastImpactAt: -Infinity,
      seeking: false,
      accepted: 0,
      rejected: 0,
    };
    _impactFeelByCtx.set(ctx, st);
  }
  return st;
}

/** Accepted and rejected impact-frame counts for one renderer (for tests and debugging). */
export function getImpactFrameStats(ctx: object): { accepted: number; rejected: number } {
  const st = getImpactFeelState(ctx);
  return { accepted: st.accepted, rejected: st.rejected };
}

/**
 * Hold render effects while a replay seek fast-forwards. New effects are marked seen without particles,
 * shake, hitstop or impact frames. Turning it off with the simulation marks every effect created during
 * the last chunk as seen too, so nothing from skipped time bursts out on the next frame.
 */
export function setRenderFxSeeking(
  ctx: RendererContext | object | null | undefined,
  seeking: boolean,
  sim?: RenderSimulationLike | null
): void {
  if (!ctx) return;
  const st = getImpactFeelState(ctx);
  st.seeking = Boolean(seeking);
  const seen = (ctx as { _seenFxIds?: Set<string | number> })._seenFxIds;
  const effects = sim?.effects || sim?.fx;
  if (seen && Array.isArray(effects)) {
    for (let i = 0; i < effects.length; i++) {
      const id = effects[i]?.id;
      if (id !== undefined && id !== null) seen.add(id);
    }
  }
}

function recycleParticleSlot(p: PooledParticle | undefined): void {
  if (p && _freeParticleSlots.length < MAX_PARTICLES) {
    _freeParticleSlots.push(p);
  }
}

// When a swarm dies together, recycle a spark before losing an entire fireball.
// Bound the probe even if every slot contains a core.
function replacementSlot(ctx: RendererContext, cap: number, core: boolean): number {
  const start = ctx._particleCursor % cap;
  for (let i = 0; i < Math.min(6, cap); i++) {
    const slot = (start + i) % cap;
    ctx._particleCursor = (slot + 1) % cap;
    const held = ctx._particles[slot];
    if (!held.destruction && held.kind !== IMPACT_CORE) return slot;
  }
  return core ? start : -1;
}

function resolveParticleCap(ctx: RendererContext): number {
  const rawCap = ctx.perfRelief?.maxParticles;
  return rawCap !== null && rawCap !== undefined && Number.isFinite(rawCap)
    ? clamp(Math.floor(rawCap), 1, MAX_PARTICLES)
    : MAX_PARTICLES;
}

function resolveAmbientBoundsLimits(bounds: CullBounds | null | undefined): [number, number, number, number] {
  return bounds ? [bounds.minX, bounds.maxX, bounds.minZ, bounds.maxZ] : [-1e9, 1e9, -1e9, 1e9];
}

function wrapWeatherAxis(drift: number, center: number): number {
  const span = WEATHER_SPAN,
    halfSpan = span * 0.5;
  return center + ((((drift - center + halfSpan) % span) + span) % span) - halfSpan;
}

function emitVelocityStreakQuad(
  ctx: RendererContext,
  p: PooledParticle,
  dirX: number,
  dirY: number,
  dirZ: number,
  streakLen: number,
  sz: number,
  fxCam: number,
  fyCam: number,
  fzCam: number,
  rx: number,
  ry: number,
  rz: number,
  emissive: number,
  alpha: number,
  mode: number
): void {
  // Side vector perpendicular to velocity and camera view direction
  let sx = dirY * fzCam - dirZ * fyCam;
  let sy = dirZ * fxCam - dirX * fzCam;
  let szVec = dirX * fyCam - dirY * fxCam;
  const sLen = Math.hypot(sx, sy, szVec);
  if (sLen > 0.001) {
    sx = (sx / sLen) * sz;
    sy = (sy / sLen) * sz;
    szVec = (szVec / sLen) * sz;
  } else {
    sx = rx * sz;
    sy = ry * sz;
    szVec = rz * sz;
  }

  const tx = p.x - dirX * streakLen;
  const ty = p.y - dirY * streakLen;
  const tz = p.z - dirZ * streakLen;

  _q0[0] = tx - sx;
  _q0[1] = ty - sy;
  _q0[2] = tz - szVec;
  _q1[0] = tx + sx;
  _q1[1] = ty + sy;
  _q1[2] = tz + szVec;
  _q2[0] = p.x + sx;
  _q2[1] = p.y + sy;
  _q2[2] = p.z + szVec;
  _q3[0] = p.x - sx;
  _q3[1] = p.y - sy;
  _q3[2] = p.z - szVec;

  ctx._pushFxQuad(
    _q0,
    _q1,
    _q2,
    _q3,
    _colScratch,
    emissive,
    alpha,
    mode,
    0,
    1 - p.life / p.maxLife,
    p.rot - p.vrot * (p.maxLife - p.life)
  );
}

export const particlePoolMethods = {
  _randP(this: RendererContext): number {
    let x = this._particleRng | 0;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this._particleRng = x;
    return ((x >>> 0) & 0x7fffffff) / 0x80000000;
  },

  _randRange(this: RendererContext, min: number, max: number): number {
    return min + (max - min) * this._randP();
  },

  _pushParticle(this: RendererContext, p: PooledParticle): void {
    (p as HitstopPooledParticle).hitstopTime = _armedHitstopSeconds;
    const cap = resolveParticleCap(this);
    if (this._particles.length < cap) {
      this._particles.push(p);
    } else {
      const idx = replacementSlot(this, cap, Boolean(p.destruction));
      if (idx < 0) return;
      recycleParticleSlot(this._particles[idx]);
      this._particles[idx] = p;
    }
  },

  _emitPooledParticle: function (
    this: RendererContext,
    kind,
    x,
    y,
    z,
    vx,
    vy,
    vz,
    size,
    endSize,
    maxLife,
    gravity,
    drag,
    bounce,
    rot,
    vrot,
    r,
    g,
    b,
    emissive,
    alpha,
    fxMode,
    destruction = undefined,
    finish = undefined
  ): void {
    const length = this._particles.length;
    const cap = resolveParticleCap(this);
    const index = length < cap ? length : replacementSlot(this, cap, kind === 'detonation' || kind === IMPACT_CORE);
    if (index < 0) return;
    const current = index < length ? this._particles[index] : undefined;
    const target = current || _freeParticleSlots.pop() || ({} as PooledParticle);
    target.kind = kind;
    target.x = x;
    target.y = y;
    target.z = z;
    target.vx = vx;
    target.vy = vy;
    target.vz = vz;
    target.size = size;
    target.endSize = endSize;
    target.life = maxLife;
    target.maxLife = maxLife;
    target.gravity = gravity;
    target.drag = drag;
    target.bounce = bounce;
    target.rot = rot;
    target.vrot = vrot;
    target.r = r;
    target.g = g;
    target.b = b;
    target.emissive = emissive;
    target.alpha = alpha;
    target.fxMode = fxMode;
    target.destruction = destruction;
    target.finish = finish;
    (target as HitstopPooledParticle).hitstopTime = _armedHitstopSeconds;
    if (!current) this._particles[index] = target;
  } satisfies EmitPooledParticleFn,

  _ingestAndStepParticles(
    this: RendererContext,
    sim: RenderSimulationLike | null | undefined,
    camera: CameraLike | null | undefined,
    dt: number
  ): void {
    if (getStoryEffects(sim)) return;
    const effects = sim?.effects || sim?.fx || [];

    if (this._seenFxIds.size > 4096) {
      const liveIds = new Set<string | number>();
      for (let i = 0; i < effects.length; i++) {
        const fxId = effects[i]?.id;
        if (fxId !== undefined && fxId !== null) liveIds.add(fxId);
      }
      this._seenFxIds = liveIds;
    }

    const feel = getImpactFeelState(this);
    if (dt > 0) feel.clock += dt;
    const reducedMotion =
      isRenderReducedMotion(this) || Boolean((camera as { reducedMotion?: boolean } | null | undefined)?.reducedMotion);

    for (let i = 0; i < effects.length; i++) {
      const fx = effects[i];
      if (!fx || fx.id === undefined || fx.id === null) continue;
      if (this._seenFxIds.has(fx.id)) continue;
      this._seenFxIds.add(fx.id);
      if (feel.seeking) continue;

      const vis = this._isWorldVisible(sim, fx.x ?? 0, fx.z ?? 0);
      if (!vis) continue;

      const viewProj = camera?.viewProj;
      const falloff = viewProj ? impactScreenFalloff(viewProj, fx.x ?? 0, fx.y ?? 0, fx.z ?? 0) : 0;
      if ((fx.shake ?? 0) > 0 && falloff > 0 && camera && typeof camera.addShake === 'function') {
        camera.addShake((fx.shake ?? 0) * falloff);
      }

      const fxKind = fx.kind || fx.type;
      if (fxKind === 'impact' || fxKind === 'flame_burst') rememberHit(this, fx);
      const profile =
        fx.blastProfile ||
        (fxKind === 'building_collapse' ? 'building_collapse' : fxKind === 'catalyst_beam' ? 'crystal_vitrix' : null);
      if (profile) {
        const isStrike = fxKind === 'catalyst_beam' || profile === 'orbital_impact';
        const isHeavyImpact = isStrike || fx.destruction === 'building';
        if (isHeavyImpact && !reducedMotion && falloff >= IMPACT_FRAME_MIN_FALLOFF) {
          if (feel.clock - feel.lastImpactAt >= IMPACT_FRAME_COOLDOWN_SECONDS) {
            feel.lastImpactAt = feel.clock;
            feel.accepted++;
            _armedHitstopSeconds = isStrike ? HITSTOP_STRIKE_SECONDS : HITSTOP_SECONDS;
            triggerRenderImpactFrame(this, profile === 'orbital_impact' ? 1.05 : isStrike ? 0.9 : 0.65, 2);
          } else {
            feel.rejected++;
          }
        }
        try {
          setBlastScene(sim);
          this._spawnBlastParticles(fx, profile);
        } finally {
          setBlastScene(null);
          _armedHitstopSeconds = 0;
        }
      }
    }

    if (dt <= 0) return;

    // Gentle rising dark smoke wisps on fresh building ruins & unit wreckage (sim.time < smokeUntil)
    this._ruinSmokeAccum += dt;
    if (this._ruinSmokeAccum >= 0.3) {
      this._ruinSmokeAccum = 0;
      const simTime = sim?.time ?? 0;
      const bounds = this._ambientCullBounds;
      let emitted = emitRuinSmokeWisps(this, sim, bounds, simTime, sim?.rubblePiles, 0.42, 0.34, 4, 0);
      emitRuinSmokeWisps(this, sim, bounds, simTime, sim?.wreckage, 0.26, 0.24, 6, emitted);
    }

    // Ambient Wave 6 prop & geothermal steam wisps, flare ember sparks, and cyan holo motes (zero-GC pooled)
    const rawCap = this.perfRelief?.maxParticles;
    const poolCap =
      rawCap !== null && rawCap !== undefined && Number.isFinite(rawCap)
        ? clamp(Math.floor(rawCap), 1, MAX_PARTICLES)
        : MAX_PARTICLES;
    const nextAmbientAccum = (_ambientAccumByCtx.get(this) ?? 0) + dt;
    if (nextAmbientAccum >= 0.18) {
      _ambientAccumByCtx.set(this, 0);
      if (
        isAmbientLifeEnabled(this.perfRelief) &&
        !this.perfRelief?.trimAmbientFx &&
        this._particles.length < Math.min(poolCap, 720)
      ) {
        const bounds = this._ambientCullBounds;
        const [cMinX, cMaxX, cMinZ, cMaxZ] = resolveAmbientBoundsLimits(bounds);
        const sProps = this.staticProps || [];
        const pStride = Math.max(1, Math.floor(sProps.length / 360));
        let ambientEmitted = 0;

        for (let i = 0; i < sProps.length && ambientEmitted < 5; i += pStride) {
          const p = sProps[i];
          if (!p || p.state === 'destroyed' || isDeadPropColorStyle(p.colorStyle)) continue;
          const pt = p.type;
          const isFlare = pt === 'industrialFlareStack';
          const isSteam = pt === 'steamVentGrate';
          const isHolo =
            pt === 'hologramProjectorPad' ||
            pt === 'holoBillboard' ||
            pt === 'holoMonument' ||
            pt === 'neonLanternArch';
          if (!isFlare && !isSteam && !isHolo) continue;

          const wx = p.x ?? 0;
          const wz = p.z ?? 0;
          if (wx < cMinX || wx > cMaxX || wz < cMinZ || wz > cMaxZ) continue;
          if (!this._isWorldVisible(sim, wx, wz)) continue;
          if (this._randP() > (isFlare ? 0.55 : isSteam ? 0.42 : 0.34)) continue;

          const sc = p.scale ?? 1.0;
          const gy = p.y !== undefined ? p.y : this.sampleTerrainHeight(wx, wz);

          if (isFlare) {
            const maxLife = this._randRange(0.75, 1.35);
            const hot = this._randP() > 0.35;
            this._emitPooledParticle(
              'flare_ember',
              wx + this._randRange(-0.22, 0.22),
              gy + 4.8 * sc,
              wz + this._randRange(-0.22, 0.22),
              this._randRange(-0.85, 0.85),
              this._randRange(2.4, 4.4),
              this._randRange(-0.85, 0.85),
              this._randRange(0.09, 0.16),
              0.03,
              maxLife,
              -0.4,
              0.9,
              0.0,
              this._randRange(0, 6.28),
              this._randRange(-4, 4),
              1.0,
              hot ? 0.72 : 0.46,
              hot ? 0.24 : 0.12,
              2.4,
              0.96,
              1.0
            );
            ambientEmitted++;
          } else if (isSteam) {
            const maxLife = this._randRange(1.4, 2.2);
            this._emitPooledParticle(
              'steam_wisp',
              wx + this._randRange(-0.32, 0.32),
              gy + 0.28 * sc,
              wz + this._randRange(-0.32, 0.32),
              this._randRange(-0.28, 0.28),
              this._randRange(0.85, 1.55),
              this._randRange(-0.28, 0.28),
              0.26 * sc,
              1.12 * sc,
              maxLife,
              -0.32,
              1.05,
              0.0,
              this._randRange(0, 6.28),
              this._randRange(-0.8, 0.8),
              0.84,
              0.9,
              0.96,
              0.12,
              0.34,
              1.0
            );
            ambientEmitted++;
          } else if (isHolo) {
            const maxLife = this._randRange(1.1, 1.8);
            const warmLantern = pt === 'neonLanternArch';
            this._emitPooledParticle(
              'holo_mote',
              wx + this._randRange(-0.55, 0.55) * sc,
              gy + this._randRange(0.5, 1.9) * sc,
              wz + this._randRange(-0.55, 0.55) * sc,
              this._randRange(-0.25, 0.25),
              this._randRange(0.55, 1.15),
              this._randRange(-0.25, 0.25),
              this._randRange(0.08, 0.13),
              0.04,
              maxLife,
              -0.18,
              1.1,
              0.0,
              this._randRange(0, 6.28),
              this._randRange(-2.5, 2.5),
              warmLantern ? 1.0 : 0.24,
              warmLantern ? 0.38 : 0.94,
              warmLantern ? 0.56 : 1.0,
              1.85,
              0.76,
              1.0
            );
            ambientEmitted++;
          }
        }

        // Geothermal cracks / vents soft steam wisps
        const geoVents = (sim?.hazards?.geoVents || sim?.map?.geoVents || []) as GeoVentEmitterItem[];
        for (let i = 0; i < geoVents.length && ambientEmitted < 7; i++) {
          const gv = geoVents[i];
          if (!gv || gv.tapped) continue;
          const wx = gv.x ?? gv.wx ?? (gv.tx !== undefined ? (gv.tx + 0.5) * 2 : undefined);
          const wz = gv.z ?? gv.wz ?? (gv.tz !== undefined ? (gv.tz + 0.5) * 2 : undefined);
          if (wx === undefined || wz === undefined) continue;
          if (wx < cMinX || wx > cMaxX || wz < cMinZ || wz > cMaxZ) continue;
          if (!this._isWorldVisible(sim, wx, wz)) continue;
          if (this._randP() > 0.45) continue;
          const wy = gv.y !== undefined ? gv.y : this.sampleTerrainHeight(wx, wz);
          const maxLife = this._randRange(1.5, 2.3);
          this._emitPooledParticle(
            'steam_wisp',
            wx + this._randRange(-0.35, 0.35),
            wy + 0.35,
            wz + this._randRange(-0.35, 0.35),
            this._randRange(-0.3, 0.3),
            this._randRange(1.0, 1.75),
            this._randRange(-0.3, 0.3),
            0.34,
            1.35,
            maxLife,
            -0.35,
            1.0,
            0.0,
            this._randRange(0, 6.28),
            this._randRange(-0.9, 0.9),
            0.86,
            0.91,
            0.94,
            0.15,
            0.36,
            1.0
          );
          ambientEmitted++;
        }

        const cryoLeaks = (sim?.hazards?.cryoLeaks ||
          (
            sim?.map as {
              cryoLeaks?: Array<GeoVentEmitterItem & { radius?: number; steamTimer?: number; sealed?: boolean }>;
            } | null
          )?.cryoLeaks ||
          []) as Array<GeoVentEmitterItem & { radius?: number; steamTimer?: number; sealed?: boolean }>;
        for (let i = 0; i < cryoLeaks.length && ambientEmitted < 9; i++) {
          const cl = cryoLeaks[i];
          if (!cl || cl.sealed) continue;
          const wx = cl.x ?? cl.wx ?? (cl.tx !== undefined ? (cl.tx + 0.5) * 2 : undefined);
          const wz = cl.z ?? cl.wz ?? (cl.tz !== undefined ? (cl.tz + 0.5) * 2 : undefined);
          if (wx === undefined || wz === undefined) continue;
          if (wx < cMinX || wx > cMaxX || wz < cMinZ || wz > cMaxZ) continue;
          if (!this._isWorldVisible(sim, wx, wz)) continue;
          if (this._randP() > 0.55) continue;
          const rSpread = Math.min(4.8, (cl.radius ?? 5.5) * 0.65);
          const ox = wx + this._randRange(-rSpread, rSpread);
          const oz = wz + this._randRange(-rSpread, rSpread);
          const wy = cl.y !== undefined ? cl.y : this.sampleTerrainHeight(ox, oz);
          const boiling = (cl.steamTimer ?? 0) > 0;
          this._emitPooledParticle(
            boiling ? 'steam_wisp' : 'holo_mote',
            ox,
            wy + (boiling ? 0.4 : 0.25),
            oz,
            this._randRange(-0.35, 0.35),
            this._randRange(0.45, boiling ? 1.55 : 0.9),
            this._randRange(-0.35, 0.35),
            boiling ? 0.38 : 0.14,
            boiling ? 1.45 : 0.05,
            this._randRange(1.0, 1.8),
            boiling ? -0.35 : -0.1,
            1.1,
            0.0,
            this._randRange(0, 6.28),
            this._randRange(-1.5, 1.5),
            boiling ? 0.85 : 0.58,
            boiling ? 0.96 : 0.94,
            1.0,
            boiling ? 0.3 : 1.25,
            boiling ? 0.42 : 0.68,
            1.0
          );
          ambientEmitted++;
        }

        // Map ambientEmitters (flare stacks, steam/tunnel vents, harbor/waterfall mist, hologram motes)
        const ambientEmitters = (
          sim?.map as
            | {
                ambientEmitters?: Array<{
                  x?: number;
                  z?: number;
                  kind?: string;
                  intensity?: number;
                }>;
              }
            | null
            | undefined
        )?.ambientEmitters;
        if (Array.isArray(ambientEmitters) && ambientEmitters.length > 0 && ambientEmitted < 10) {
          const aeStride = Math.max(1, Math.floor(ambientEmitters.length / 28));
          const aePhase = Math.floor((sim?.time ?? 0) * 5) % aeStride;
          for (let i = aePhase; i < ambientEmitters.length && ambientEmitted < 10; i += aeStride) {
            const ae = ambientEmitters[i];
            if (!ae || typeof ae.x !== 'number' || typeof ae.z !== 'number') continue;
            if (ae.x < cMinX || ae.x > cMaxX || ae.z < cMinZ || ae.z > cMaxZ) continue;
            if (!this._isWorldVisible(sim, ae.x, ae.z)) continue;
            const inten = clamp(ae.intensity ?? 1.0, 0.3, 1.8);
            if (this._randP() > clamp(0.32 * inten, 0.12, 0.65)) continue;
            const gy = this.sampleTerrainHeight(ae.x, ae.z);
            const kLower = String(ae.kind || 'steam').toLowerCase();
            if (kLower.includes('flare')) {
              const hot = this._randP() > 0.35;
              this._emitPooledParticle(
                'flare_ember',
                ae.x + this._randRange(-0.22, 0.22),
                gy + 4.6,
                ae.z + this._randRange(-0.22, 0.22),
                this._randRange(-0.75, 0.75),
                this._randRange(2.2, 4.0),
                this._randRange(-0.75, 0.75),
                this._randRange(0.08, 0.15),
                0.03,
                this._randRange(0.7, 1.3),
                -0.35,
                0.9,
                0.0,
                this._randRange(0, 6.28),
                this._randRange(-3.5, 3.5),
                1.0,
                hot ? 0.72 : 0.45,
                hot ? 0.22 : 0.12,
                2.2,
                0.92,
                1.0
              );
              ambientEmitted++;
            } else if (kLower.includes('hologram')) {
              this._emitPooledParticle(
                'holo_mote',
                ae.x + this._randRange(-0.5, 0.5),
                gy + this._randRange(0.6, 1.8),
                ae.z + this._randRange(-0.5, 0.5),
                this._randRange(-0.22, 0.22),
                this._randRange(0.5, 1.0),
                this._randRange(-0.22, 0.22),
                0.1,
                0.04,
                this._randRange(1.0, 1.6),
                -0.15,
                1.0,
                0.0,
                this._randRange(0, 6.28),
                this._randRange(-2.0, 2.0),
                0.24,
                0.94,
                1.0,
                1.8,
                0.72,
                1.0
              );
              ambientEmitted++;
            } else {
              const isMist = kLower.includes('mist') || kLower.includes('waterfall');
              this._emitPooledParticle(
                'steam_wisp',
                ae.x + this._randRange(-0.38, 0.38),
                gy + 0.35,
                ae.z + this._randRange(-0.38, 0.38),
                this._randRange(-0.26, 0.26),
                this._randRange(0.75, 1.45),
                this._randRange(-0.26, 0.26),
                isMist ? 0.36 : 0.28,
                isMist ? 1.4 : 1.15,
                this._randRange(1.3, 2.1),
                -0.3,
                1.0,
                0.0,
                this._randRange(0, 6.28),
                this._randRange(-0.8, 0.8),
                isMist ? 0.62 : 0.84,
                isMist ? 0.94 : 0.9,
                isMist ? 0.88 : 0.96,
                isMist ? 0.25 : 0.14,
                0.32,
                1.0
              );
              ambientEmitted++;
            }
          }
        }

        // Open-flats dust-devil puffs & high-mast lamp moth motes (disabled at PerfGovernor level >= 2)
        if (ambientEmitted < 10) {
          const cb = getParticleCallbacks(this, sim);
          const dustDevils = fillOpenFlatDustDevils(
            sim,
            bounds,
            this._envUniforms?.wetness ?? 0,
            this._envUniforms?.snow ?? 0,
            cb.dustOut,
            cb.dustPool,
            this,
            cb.isWorldVis,
            cb.sampleH
          );
          for (let i = 0; i < dustDevils.length && ambientEmitted < 10; i++) {
            const dd = dustDevils[i];
            if (this._randP() > 0.45) continue;
            const ang = this._randRange(0, 6.28);
            const r = dd.radius * 0.45;
            this._emitPooledParticle(
              'steam_wisp',
              dd.x + Math.cos(ang) * r,
              dd.y + 0.22,
              dd.z + Math.sin(ang) * r,
              -Math.sin(ang) * 1.15,
              this._randRange(1.2, 2.1),
              Math.cos(ang) * 1.15,
              0.24,
              0.92,
              this._randRange(0.9, 1.5),
              -0.25,
              1.0,
              0.0,
              ang,
              this._randRange(-2.5, 2.5),
              0.76,
              0.66,
              0.52,
              0.0,
              0.34,
              2.0
            );
            ambientEmitted++;
          }
          const moths = fillHighMastLampMoths(
            sim,
            sProps,
            bounds,
            cb.mothsOut,
            cb.mothsPool,
            this,
            cb.isWorldVis,
            cb.sampleH
          );
          for (let i = 0; i < moths.length && ambientEmitted < 10; i++) {
            const mc = moths[i];
            if (this._randP() > 0.35) continue;
            this._emitPooledParticle(
              'holo_mote',
              mc.x + this._randRange(-0.42, 0.42),
              mc.y + this._randRange(-0.22, 0.14),
              mc.z + this._randRange(-0.42, 0.42),
              this._randRange(-0.55, 0.55),
              this._randRange(-0.18, 0.25),
              this._randRange(-0.55, 0.55),
              0.06,
              0.04,
              this._randRange(0.55, 1.05),
              0.0,
              1.0,
              0.0,
              this._randRange(0, 6.28),
              this._randRange(-3.0, 3.0),
              1.0,
              0.92,
              0.68,
              1.3,
              0.72,
              1.0
            );
            ambientEmitted++;
          }
        }
      }
    } else {
      _ambientAccumByCtx.set(this, nextAmbientAccum);
    }

    const hole = dt > 0 ? holeOf(this) : null;
    if (hole) feedHole(this, hole, dt);
    if (this._particles.length === 0) return;

    const list = this._particles;
    for (let i = list.length - 1; i >= 0; i--) {
      const p = list[i] as HitstopPooledParticle;
      if ((p.hitstopTime ?? 0) > 0) {
        p.hitstopTime = Math.max(0, p.hitstopTime! - dt);
        continue;
      }
      p.life -= dt;
      if (p.life <= 0) {
        recycleParticleSlot(p);
        list[i] = list[list.length - 1];
        list.pop();
        continue;
      }

      if (hole && pullMote(hole, p, dt)) {
        // Past the horizon. The slot is freed on the next step.
        p.life = 0;
        continue;
      }
      if (p.destruction || p.kind === IMPACT_CORE) {
        // Fireballs and dust clouds hang where they were lit, unless the hole has hold of them.
        if (hole) driftCore(hole, p, dt);
        continue;
      }
      if (p.kind === 'ember' || p.kind === 'flare_ember' || p.kind === 'holo_mote' || p.kind === 'shimmer_mote') {
        p.vx += Math.sin(p.life * 8.5 + p.rot) * 1.35 * dt;
        p.vz += Math.cos(p.life * 7.2 - p.rot) * 1.35 * dt;
      }

      p.vy -= p.gravity * dt;
      const damp = Math.exp(-p.drag * dt);
      p.vx *= damp;
      p.vy *= damp;
      p.vz *= damp;

      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.rot += p.vrot * dt;

      if (p.bounce > 0) {
        const gy = this.sampleTerrainHeight(p.x, p.z) + 0.06;
        if (p.y < gy) {
          p.y = gy;
          if (p.vy < -0.5) {
            p.vy = -p.vy * p.bounce;
            p.vx *= 0.72;
            p.vz *= 0.72;
            p.vrot *= 0.65;
          } else {
            p.vy = 0;
            p.vx *= 0.55;
            p.vz *= 0.55;
            p.vrot *= 0.3;
          }
        }
      }
    }
    if (this._particleCursor >= list.length) {
      this._particleCursor = 0;
    }
  },

  _renderPooledParticles(
    this: RendererContext,
    sim: RenderSimulationLike | null | undefined,
    camera: CameraLike
  ): void {
    const story = getStoryEffects(sim);
    const list =
      story && sim ? sampleStoryParticles(story, this, sim, camera, resolveParticleCap(this)) : this._particles;
    if (list.length === 0) return;

    const v = camera.view;
    const rx = v[0],
      ry = v[4],
      rz = v[8];
    const ux = v[1],
      uy = v[5],
      uz = v[9];
    const fxCam = -v[2],
      fyCam = -v[6],
      fzCam = -v[10];
    const [cMinX, cMaxX, cMinZ, cMaxZ] = resolveAmbientBoundsLimits(this._ambientCullBounds);

    // Old smoke first, then the fireballs, then sparks and fragments in front of their parent clouds.
    const reduced = isRenderReducedMotion(this) || Boolean((camera as { reducedMotion?: boolean }).reducedMotion);
    for (let layer = 0; layer < 3; layer++) {
      for (let i = 0; i < list.length; i++) {
        const p = list[i];
        const core = p.destruction || p.kind === IMPACT_CORE;
        if ((core ? 1 : p.kind === 'smoke' || p.kind === 'puff' ? 0 : 2) !== layer) continue;
        if (p.x < cMinX || p.x > cMaxX || p.z < cMinZ || p.z > cMaxZ) continue;
        if (!this._isWorldVisible(sim, p.x, p.z)) continue;
        if (core) {
          if (p.destruction) drawDestruction(this, camera, sim, p, p.destruction, reduced);
          else drawImpact(this, camera, sim, p, reduced);
          continue;
        }

        const prog = clamp(1.0 - p.life / Math.max(0.001, p.maxLife), 0, 1);
        const isSteam = p.kind === 'steam' || p.kind === 'steam_wisp';
        const isSplash = p.kind === 'water_splash';
        const isEmber = p.kind === 'ember' || p.kind === 'flare_ember';
        const isHoloMote = p.kind === 'holo_mote' || p.kind === 'shimmer_mote';
        const fade = isSteam
          ? clamp(Math.sin(prog * Math.PI) * (1.0 - prog * 0.25), 0, 1)
          : isSplash
            ? clamp(Math.min(1.0, prog * 7.0) * Math.pow(1.0 - prog, 1.25), 0, 1)
            : p.kind === 'smoke' || p.kind === 'fire'
              ? clamp((1.0 - prog) * Math.min(1.0, prog * 5.0 + 0.35), 0, 1)
              : clamp(1.0 - prog * prog, 0, 1);
        let alpha = clamp(p.alpha * fade, 0, 1);
        if (isHoloMote) {
          alpha *= 0.55 + 0.45 * Math.sin(p.life * 14.0 + p.rot);
        }
        if (alpha < 0.02) continue;

        const sz = lerp(p.size, p.endSize, prog);
        _colScratch[0] = p.r;
        _colScratch[1] = p.g;
        _colScratch[2] = p.b;

        if (p.kind === 'puff') {
          // The lobes shrink away on their own, so the card never turns transparent.
          this._pushBillboardQuad(
            p.x,
            p.y,
            p.z,
            sz,
            sz,
            camera,
            _colScratch,
            sz * 0.8,
            1,
            BLAST_MODE.puff,
            0,
            prog,
            p.rot
          );
        } else if (p.kind === 'smoke' || p.kind === 'fire') {
          const fire = p.kind === 'fire';
          const extent = sz * (fire ? 1.06 : 1.37);
          this._pushBillboardQuad(
            p.x,
            p.y,
            p.z,
            extent,
            extent,
            camera,
            _colScratch,
            extent * 0.8,
            fire ? alpha : Math.min(1, p.alpha * 2),
            fire ? BLAST_MODE.billow : BLAST_MODE.puff,
            0,
            fire ? 0.06 + prog * 0.61 : 0.04 + prog * 0.96,
            p.rot - p.vrot * (p.maxLife - p.life) + p.x * 0.021
          );
        } else if (p.kind === 'spark' || p.kind === 'arc' || p.kind === 'streamer') {
          const ray = p.kind !== 'spark';
          const spd = Math.hypot(p.vx, p.vy, p.vz);
          const dirX = spd > 0.05 ? p.vx / spd : 0;
          const dirY = spd > 0.05 ? p.vy / spd : 1;
          const dirZ = spd > 0.05 ? p.vz / spd : 0;
          const streakLen = ray
            ? spd * Math.min(prog * p.maxLife * (p.kind === 'arc' ? 1.24 : 0.64), 0.32)
            : clamp(spd * 0.082, sz * 2.2, 2.2);
          emitVelocityStreakQuad(
            this,
            p,
            dirX,
            dirY,
            dirZ,
            streakLen,
            sz,
            fxCam,
            fyCam,
            fzCam,
            rx,
            ry,
            rz,
            p.emissive,
            alpha,
            p.kind === 'arc' ? BLAST_MODE.arc : ray ? BLAST_MODE.streamer : BLAST_MODE.spark
          );
        } else if (isEmber) {
          const flicker = 0.72 + 0.28 * Math.sin(p.life * 26.0 + p.rot);
          const spd = Math.hypot(p.vx, p.vy, p.vz);
          if (spd > 1.0) {
            emitVelocityStreakQuad(
              this,
              p,
              p.vx / spd,
              p.vy / spd,
              p.vz / spd,
              clamp(spd * 0.07, sz * 1.6, 0.85),
              sz,
              fxCam,
              fyCam,
              fzCam,
              rx,
              ry,
              rz,
              p.emissive * flicker,
              alpha,
              1.0
            );
          } else {
            this._pushBillboardQuad(p.x, p.y, p.z, sz, sz, camera, _colScratch, p.emissive * flicker, alpha, 1.0);
          }
        } else if (isHoloMote) {
          const shimmer = 0.72 + 0.28 * Math.sin(p.life * 18.0 + p.rot);
          this._pushBillboardQuad(p.x, p.y, p.z, sz, sz, camera, _colScratch, p.emissive * shimmer, alpha, 1.0);
        } else if (isSteam) {
          this._pushBillboardQuad(p.x, p.y, p.z, sz, sz, camera, _colScratch, p.emissive, alpha, 1.0);
        } else if (p.kind === 'debris' || p.kind === 'shard') {
          const speed = Math.hypot(p.vx, p.vy, p.vz);
          if (p.fxMode === BLAST_MODE.wake && prog < 0.62 && speed > 1.5) {
            // A burning fragment drags a short ribbon of fire that chars toward its tail.
            emitVelocityStreakQuad(
              this,
              p,
              p.vx / speed,
              p.vy / speed,
              p.vz / speed,
              Math.min(speed * 0.17, 2.6, speed * prog * p.maxLife),
              sz * 1.5 * (1 - prog * 0.8),
              fxCam,
              fyCam,
              fzCam,
              rx,
              ry,
              rz,
              0,
              1,
              BLAST_MODE.wake
            );
          }
          const c = Math.cos(p.rot);
          const s = Math.sin(p.rot);
          const hw = sz;
          const hh = sz * (p.kind === 'shard' ? 1.75 : 0.78);
          const ax = (rx * c + ux * s) * hw;
          const ay = (ry * c + uy * s) * hw;
          const az = (rz * c + uz * s) * hw;
          const bx = (-rx * s + ux * c) * hh;
          const by = (-ry * s + uy * c) * hh;
          const bz = (-rz * s + uz * c) * hh;

          _q0[0] = p.x - ax - bx;
          _q0[1] = p.y - ay - by;
          _q0[2] = p.z - az - bz;
          _q1[0] = p.x + ax - bx;
          _q1[1] = p.y + ay - by;
          _q1[2] = p.z + az - bz;
          _q2[0] = p.x + ax + bx;
          _q2[1] = p.y + ay + by;
          _q2[2] = p.z + az + bz;
          _q3[0] = p.x - ax + bx;
          _q3[1] = p.y - ay + by;
          _q3[2] = p.z - az + bz;

          this._pushFxQuad(
            _q0,
            _q1,
            _q2,
            _q3,
            _colScratch,
            p.emissive,
            alpha,
            p.kind === 'shard' ? BLAST_MODE.crystal : BLAST_MODE.metal,
            0,
            prog
          );
        } else {
          this._pushBillboardQuad(
            p.x,
            p.y,
            p.z,
            sz,
            sz,
            camera,
            _colScratch,
            p.emissive,
            alpha,
            p.fxMode,
            0,
            prog,
            p.rot
          );
        }
      }
    }
  },

  _drawWeatherParticles(
    this: RendererContext,
    sim: RenderSimulationLike | null | undefined,
    camera: CameraLike,
    time: number
  ): void {
    const story = getStoryEffects(sim);
    if (story && sim) {
      drawStoryWeather(story, this, sim, camera, precipitationSamples, WEATHER_SPAN);
      return;
    }
    const w = sim?.weather;
    if (!w || w.enabled === false) return;
    const type = w.type || 'clear';
    if (type === 'clear') return;

    const precip = clamp(w.precipIntensity ?? (type === 'windstorm' ? 0.35 : 0.7), 0, 1);
    const windSpeed = w.windSpeed ?? 2.0;
    if (precip < 0.02 && type !== 'windstorm') return;

    const cx = camera.targetX ?? 80;
    const cz = camera.targetZ ?? 80;
    const baseY = this.sampleTerrainHeight(cx, cz);

    const isRain = type === 'rain' || type === 'downpour';
    const isSnow = type === 'snow' || type === 'blizzard';
    const isWind = type === 'windstorm';

    const wx = w.windX || 0.25;
    const wz = w.windZ || 0.15;

    if (isRain) {
      const samples = precipitationSamples(false);
      const count = type === 'downpour' ? samples.length / 3 : 115;
      const fallSpd = type === 'downpour' ? 28.0 : 21.0;
      const skyH = 22.0;
      const streakH = type === 'downpour' ? 1.55 : 1.05;
      const col: RgbTuple = w.neonRain
        ? type === 'downpour'
          ? [0.44, 0.92, 1.0]
          : [0.38, 0.86, 0.98]
        : type === 'downpour'
          ? [0.72, 0.88, 1.0]
          : [0.68, 0.84, 0.98];
      const streakAlpha = type === 'downpour' ? 0.62 : 0.44;
      const slantX = wx * 0.085 || 0.14;
      const slantZ = wz * 0.085 || 0.08;

      for (let i = 0; i < count; i++) {
        const offset = i * 3;
        const px = wrapWeatherAxis(samples[offset] + wx * 0.55 * time, cx);
        const pz = wrapWeatherAxis(samples[offset + 1] + wz * 0.55 * time, cz);
        const phase = (time * (fallSpd / skyH) + samples[offset + 2]) % 1.0;
        const py = baseY + (1.0 - phase) * skyH;

        this._pushGroundLine(
          px,
          py + streakH,
          pz,
          px + slantX,
          py,
          pz + slantZ,
          0.026,
          col,
          0.35,
          streakAlpha * precip,
          0
        );

        // Downpour surface splash rings on a deterministic subset hitting terrain
        if (type === 'downpour' && i < 48 && phase > 0.92) {
          const gy = this.sampleTerrainHeight(px, pz) + 0.06;
          const r = 0.22 + ((phase - 0.92) / 0.08) * 0.35;
          this._pushFxQuadRaw(
            px - r,
            gy,
            pz - r,
            px + r,
            gy,
            pz - r,
            px + r,
            gy,
            pz + r,
            px - r,
            gy,
            pz + r,
            col[0],
            col[1],
            col[2],
            0.4,
            0.38 * precip,
            3.0,
            0
          );
        }
      }
    } else if (isSnow) {
      const samples = precipitationSamples(true);
      const count = type === 'blizzard' ? samples.length / 3 : 135;
      const fallSpd = type === 'blizzard' ? 6.8 : 2.9;
      const skyH = 19.0;
      const col: RgbTuple = [0.92, 0.96, 1.0];
      const windPush = type === 'blizzard' ? 0.95 : 0.42;

      for (let i = 0; i < count; i++) {
        const offset = i * 3;
        const swirl = Math.sin(time * 2.2 + i * 1.7) * (type === 'blizzard' ? 1.4 : 0.7);
        const px = wrapWeatherAxis(samples[offset] + wx * windPush * time + swirl, cx);
        const pz = wrapWeatherAxis(samples[offset + 1] + wz * windPush * time + Math.cos(time * 1.9 + i) * 0.6, cz);
        const phase = (time * (fallSpd / skyH) + samples[offset + 2]) % 1.0;
        const py = baseY + (1.0 - phase) * skyH;
        const sz = (0.09 + (i % 4) * 0.032) * (type === 'blizzard' ? 1.2 : 1.0);

        this._pushBillboardQuad(
          px,
          py,
          pz,
          sz,
          sz,
          camera,
          col,
          0.35,
          (type === 'blizzard' ? 0.85 : 0.72) * precip,
          1.0
        );
      }
    }

    // Wind shear ribbons for windstorms & blizzards
    if (isWind || type === 'blizzard') {
      const samples = (windSamples ??= weatherSamples(90, [6.1, 31], [8.3, 37], [3.7, 41]));
      const count = isWind ? samples.length / 3 : 48;
      const col: RgbTuple = isWind ? [0.78, 0.72, 0.62] : [0.88, 0.93, 0.98];
      const lenScale = clamp(windSpeed * 0.22, 1.4, 4.2);
      const wLen = Math.hypot(wx, wz) || 1;
      const dirX = (wx / wLen) * lenScale;
      const dirZ = (wz / wLen) * lenScale;

      for (let i = 0; i < count; i++) {
        const offset = i * 3;
        const driftX = samples[offset] + wx * 1.35 * time;
        const driftZ = samples[offset + 1] + wz * 1.35 * time;
        const px = wrapWeatherAxis(driftX, cx);
        const pz = wrapWeatherAxis(driftZ, cz);
        const py = this.sampleTerrainHeight(px, pz) + 0.6 + samples[offset + 2] * 7.5;
        this._pushGroundLine(
          px,
          py,
          pz,
          px + dirX,
          py - 0.15,
          pz + dirZ,
          isWind ? 0.045 : 0.038,
          col,
          0.25,
          isWind ? 0.34 : 0.42,
          0
        );
      }
    }
  },
};
