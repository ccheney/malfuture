/**
 * Holo-comms commander portraits drawn as a transmitted holo feed.
 *
 * - Loads `assets/portraits/<faction>.webp` lazily and bakes, once per faction and canvas size,
 *   a graded copy (circle crop, partial desaturation, faction duotone, vignette) plus one canvas
 *   per colour channel for the RGB split.
 * - Per frame the deck only issues `drawImage` calls: channel split, slice tears, static and
 *   block dropouts, flicker and a vertical-hold slip, flavoured per faction to match its vocoder
 *   (`FACTION_AUDIO_PROFILES` in `src/engine/audio.ts`).
 * - Every jitter value is a pure function of the controller phase and an onset counter, so a
 *   frozen phase (reduced motion) draws a still frame and tests can step it.
 */

import type { FactionId } from '../game/types.js';
import { resolveAssetUrl } from '../engine/assetUrl.js';

/** Per-faction transmission character, read off each faction's vocoder chain. */
export interface PortraitFlavor {
  /** Pseudo-syllables per second for the synthetic voice envelope (slower vocoders talk slower). */
  syllableHz: number;
  /** Shadow and highlight ends of the duotone grade. */
  shadow: [number, number, number];
  highlight: [number, number, number];
  /** 0..1 desaturation and duotone mix applied at bake time. */
  desat: number;
  duotone: number;
  /** Peak RGB split in canvas px at full level; `splitY` tilts it off the horizontal. */
  splitMax: number;
  splitY: number;
  /** Slice tears per onset, their height range in px and peak horizontal shift. */
  tearCount: number;
  tearMin: number;
  tearMax: number;
  tearShift: number;
  /** Seconds a tear stays up after an onset. */
  tearHold: number;
  /** Static grain alpha when calm and the extra amount during a burst. */
  grainIdle: number;
  grainBurst: number;
  /** Chance per onset of a static/block-dropout burst and of a vertical-hold slip. */
  burstChance: number;
  slipChance: number;
  /** Brightness flicker depth at full level. */
  flicker: number;
  /** Chitin: doubled ghost image alpha and wobble amplitude (px). */
  ghost: number;
  wobble: number;
  /** Aurelia: gold interlace strength. */
  interlace: number;
  /** Rustborn: rolling hum bar strength. */
  humBars: number;
  /** Ironbloom: ember interference strength. */
  embers: number;
  /** Tint of the overlay lines (interlace, hum bars, ghost bleed, embers). */
  accent: [number, number, number];
}

export const PORTRAIT_FLAVORS: Readonly<Record<FactionId, PortraitFlavor>> = Object.freeze({
  // Heavy industrial ring-mod (62 Hz saw, grit 2.35): chunky block tears and ember interference.
  ironbloom: {
    syllableHz: 4.2,
    shadow: [22, 8, 6],
    highlight: [255, 176, 108],
    desat: 0.6,
    duotone: 0.55,
    splitMax: 2.2,
    splitY: 0,
    tearCount: 2,
    tearMin: 8,
    tearMax: 20,
    tearShift: 14,
    tearHold: 0.15,
    grainIdle: 0.07,
    grainBurst: 0.3,
    burstChance: 0.32,
    slipChance: 0.08,
    flicker: 0.2,
    ghost: 0,
    wobble: 0,
    interlace: 0,
    humBars: 0,
    embers: 0.7,
    accent: [255, 120, 40],
  },
  // Crisp dual sine carriers and a bright shelf: clean prismatic split, thin sharp slices.
  glassbone: {
    syllableHz: 5.4,
    shadow: [4, 16, 32],
    highlight: [168, 236, 255],
    desat: 0.55,
    duotone: 0.5,
    splitMax: 3.6,
    splitY: 0.35,
    tearCount: 3,
    tearMin: 1,
    tearMax: 3,
    tearShift: 10,
    tearHold: 0.08,
    grainIdle: 0.04,
    grainBurst: 0.14,
    burstChance: 0.1,
    slipChance: 0.06,
    flicker: 0.12,
    ghost: 0,
    wobble: 0,
    interlace: 0,
    humBars: 0,
    embers: 0,
    accent: [120, 230, 255],
  },
  // Deep alien chorus (two delay taps, slow playback): doubled ghost with wobble and purple bleed.
  chitin: {
    syllableHz: 3.6,
    shadow: [18, 6, 30],
    highlight: [222, 160, 255],
    desat: 0.6,
    duotone: 0.55,
    splitMax: 1.6,
    splitY: 0,
    tearCount: 1,
    tearMin: 4,
    tearMax: 9,
    tearShift: 5,
    tearHold: 0.14,
    grainIdle: 0.05,
    grainBurst: 0.16,
    burstChance: 0.12,
    slipChance: 0.07,
    flicker: 0.14,
    ghost: 0.42,
    wobble: 3.2,
    interlace: 0,
    humBars: 0,
    embers: 0,
    accent: [200, 66, 255],
  },
  // Polished, low-wet crystalline chain: restrained gold interlace, little else.
  aurelia: {
    syllableHz: 5.0,
    shadow: [6, 22, 40],
    highlight: [255, 232, 176],
    desat: 0.5,
    duotone: 0.45,
    splitMax: 1.2,
    splitY: 0,
    tearCount: 1,
    tearMin: 2,
    tearMax: 4,
    tearShift: 3,
    tearHold: 0.06,
    grainIdle: 0.03,
    grainBurst: 0.08,
    burstChance: 0.05,
    slipChance: 0.03,
    flicker: 0.08,
    ghost: 0,
    wobble: 0,
    interlace: 0.6,
    humBars: 0,
    embers: 0,
    accent: [246, 212, 101],
  },
  // Gritty diesel CB radio (48 Hz saw + 24 Hz sub, grit 2.75): heavy static and rolling hum bars.
  rustborn: {
    syllableHz: 4.0,
    shadow: [26, 14, 6],
    highlight: [255, 190, 120],
    desat: 0.6,
    duotone: 0.52,
    splitMax: 1.8,
    splitY: 0,
    tearCount: 2,
    tearMin: 3,
    tearMax: 8,
    tearShift: 6,
    tearHold: 0.12,
    grainIdle: 0.12,
    grainBurst: 0.3,
    burstChance: 0.3,
    slipChance: 0.1,
    flicker: 0.22,
    ghost: 0,
    wobble: 0,
    interlace: 0,
    humBars: 0.55,
    embers: 0,
    accent: [245, 155, 46],
  },
});

/** WebP derivative of the faction portrait, resolved against the boot root. */
export function portraitUrl(faction: FactionId): string {
  return resolveAssetUrl(`./assets/portraits/${faction}.webp`);
}

/**
 * Source crop. Two of the painted portraits carry a baked circular mask of radius ~510 px in a
 * 1024 px frame; the other three bleed to the edge. All five are zoomed and clipped to one circle
 * that stays inside that baked edge: the clip spans `CLIP_RADIUS` of the canvas, which maps to
 * `CLIP_RADIUS / ZOOM` of the source side (about 425 of 1024 px) around a centre lifted to the face.
 */
export const PORTRAIT_CROP = Object.freeze({ zoom: 1.18, centerY: 0.46, clipRadius: 0.49 });

/** Cheap deterministic hash to 0..1. */
export function hash01(n: number): number {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

/**
 * Deterministic pseudo-syllable envelope (0..1) at time `t` seconds into a transmission:
 * fast attack, slower decay, varied syllable loudness and the odd word gap.
 */
export function syntheticVoiceEnvelope(t: number, syllableHz: number, seed = 0): number {
  if (!(t >= 0)) return 0;
  const x = t * syllableHz;
  const i = Math.floor(x);
  const f = x - i;
  if (hash01(i * 7.13 + seed) < 0.18) return 0.04;
  const amp = 0.45 + 0.55 * hash01(i * 3.71 + seed + 1.3);
  const shape = f < 0.16 ? f / 0.16 : Math.pow(1 - (f - 0.16) / 0.84, 1.6);
  return amp * shape;
}

/** Per-frame glitch inputs computed by the controller. All zero means a still, clean frame. */
export interface PortraitFx {
  /** Smoothed transmission level 0..1. */
  level: number;
  /** Controller phase (seconds, frozen under reduced motion). */
  phase: number;
  /** 0..1 strength of the current slice tear and the onset index that seeds it. */
  tear: number;
  tearSeed: number;
  /** 0..1 strength of the current static/dropout burst. */
  burst: number;
  /** Vertical-hold slip in px (0 when none). */
  slip: number;
  /** Calm-state hiccup 0..1 (rare, small). */
  hiccup: number;
  /** True under reduced motion: grade, scanlines and fixed grain only. */
  still: boolean;
}

interface PortraitBake {
  graded: HTMLCanvasElement;
  red: HTMLCanvasElement;
  green: HTMLCanvasElement;
  blue: HTMLCanvasElement;
}

interface PortraitSlot {
  img: HTMLImageElement | null;
  state: 'loading' | 'ready' | 'failed';
}

const NOISE_PAD = 64;

/** Seeded PRNG for bake-time noise (mulberry32). */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Loads, bakes and draws the five portraits. Holds no timing state of its own: the controller
 * passes the phase and glitch inputs in.
 */
export class HoloPortraitDeck {
  private doc: Document | null;
  private slots: Map<FactionId, PortraitSlot>;
  private bakes: Map<string, PortraitBake | null>;
  private noise: HTMLCanvasElement | null;
  private noiseKey: string;
  private overlays: Map<string, HTMLCanvasElement>;

  constructor(doc: Document | null) {
    this.doc = doc;
    this.slots = new Map();
    this.bakes = new Map();
    this.noise = null;
    this.noiseKey = '';
    this.overlays = new Map();
  }

  /** Start loading a faction portrait once. No-op without a DOM that can make images. */
  request(faction: FactionId): void {
    if (this.slots.has(faction)) return;
    const doc = this.doc;
    if (!doc || typeof doc.createElement !== 'function') return;
    let img: HTMLImageElement | null = null;
    try {
      img = doc.createElement('img') as HTMLImageElement;
    } catch {
      img = null;
    }
    if (!img || typeof img !== 'object' || !('src' in img)) {
      this.slots.set(faction, { img: null, state: 'failed' });
      return;
    }
    const slot: PortraitSlot = { img, state: 'loading' };
    this.slots.set(faction, slot);
    img.decoding = 'async';
    img.onload = () => {
      slot.state = img.naturalWidth > 0 ? 'ready' : 'failed';
    };
    img.onerror = () => {
      slot.state = 'failed';
    };
    img.src = portraitUrl(faction);
  }

  /** True once the image has decoded and a bake can be made from it. */
  isReady(faction: FactionId): boolean {
    const slot = this.slots.get(faction);
    if (!slot || slot.state !== 'ready' || !slot.img) return false;
    return slot.img.complete !== false && slot.img.naturalWidth > 0;
  }

  /**
   * Draw the portrait centred on the current origin (the caller has translated to the canvas
   * centre). Returns false when no portrait can be drawn, so the caller falls back.
   */
  draw(ctx: CanvasRenderingContext2D, faction: FactionId, w: number, h: number, fx: PortraitFx): boolean {
    if (!this.isReady(faction)) return false;
    const bake = this.bake(faction, w, h);
    if (!bake) return false;
    const flavor = PORTRAIT_FLAVORS[faction] || PORTRAIT_FLAVORS.ironbloom;
    const x0 = -w * 0.5;
    const y0 = -h * 0.5;
    const t = fx.phase;
    const lv = fx.still ? 0 : fx.level;

    ctx.save();
    // Brightness flicker follows the level with a fast, deterministic shimmer.
    if (!fx.still) {
      const shimmer = 0.5 + 0.5 * Math.sin(t * 61.3) * Math.sin(t * 17.9);
      ctx.globalAlpha = 1 - flavor.flicker * (lv * shimmer + fx.burst * 0.5) - fx.hiccup * 0.12;
    }

    const slip = fx.still ? 0 : fx.slip;
    const split = fx.still ? 0 : flavor.splitMax * (lv * 0.85 + fx.tear * 0.4 + fx.hiccup * 0.5);
    this.drawBase(ctx, bake, x0, y0 + slip, split, flavor.splitY);
    if (slip !== 0) {
      // Vertical hold: the frame wraps, with a dark sync bar on the seam.
      const wrapY = slip > 0 ? y0 + slip - h : y0 + slip + h;
      this.drawBase(ctx, bake, x0, wrapY, split, flavor.splitY);
      ctx.globalAlpha = 0.85;
      ctx.fillStyle = 'rgb(4, 8, 14)';
      ctx.fillRect(x0, (slip > 0 ? y0 + slip : y0 + h + slip) - 2, w, 4);
    }
    ctx.globalAlpha = 1;

    if (!fx.still) {
      if (flavor.ghost > 0) this.drawGhost(ctx, bake, flavor, x0, y0, t, lv);
      const tear = Math.max(fx.tear, fx.hiccup * 0.6);
      if (tear > 0.01) this.drawTears(ctx, bake, flavor, x0, y0, w, h, tear, fx.tearSeed, fx.hiccup > fx.tear);
      if (flavor.interlace > 0) this.drawInterlace(ctx, flavor, x0, y0, w, h, lv);
      if (flavor.humBars > 0) this.drawHumBar(ctx, flavor, x0, y0, w, h, t, lv);
      if (flavor.embers > 0 && lv > 0.05) this.drawEmbers(ctx, flavor, x0, y0, w, h, t, lv);
    }
    this.drawGrain(ctx, flavor, x0, y0, w, h, fx);
    ctx.restore();
    return true;
  }

  private drawBase(
    ctx: CanvasRenderingContext2D,
    bake: PortraitBake,
    x: number,
    y: number,
    split: number,
    splitY: number
  ): void {
    if (split < 0.35) {
      ctx.drawImage(bake.graded, x, y);
      return;
    }
    const prev = ctx.globalCompositeOperation;
    const alpha = ctx.globalAlpha;
    ctx.drawImage(bake.red, x - split, y - split * splitY);
    ctx.globalCompositeOperation = 'lighter';
    ctx.drawImage(bake.green, x, y);
    ctx.drawImage(bake.blue, x + split, y + split * splitY);
    ctx.globalCompositeOperation = prev;
    ctx.globalAlpha = alpha;
  }

  private drawGhost(
    ctx: CanvasRenderingContext2D,
    bake: PortraitBake,
    flavor: PortraitFlavor,
    x0: number,
    y0: number,
    t: number,
    lv: number
  ): void {
    // The chorus doubles the voice; the feed doubles the face, drifting on a slow wobble.
    const a = flavor.ghost * (0.25 + lv * 0.75);
    if (a < 0.02) return;
    const dx = Math.sin(t * 3.1) * flavor.wobble + flavor.wobble * 0.8;
    const dy = Math.cos(t * 2.3) * flavor.wobble * 0.5;
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    ctx.globalAlpha = a;
    ctx.drawImage(bake.red, x0 + dx, y0 + dy);
    ctx.drawImage(bake.blue, x0 + dx * 1.4, y0 + dy);
    ctx.restore();
  }

  private drawTears(
    ctx: CanvasRenderingContext2D,
    bake: PortraitBake,
    flavor: PortraitFlavor,
    x0: number,
    y0: number,
    w: number,
    h: number,
    strength: number,
    seed: number,
    small: boolean
  ): void {
    const count = small ? 1 : flavor.tearCount + (strength > 0.7 ? 1 : 0);
    for (let i = 0; i < count; i++) {
      const hs = hash01(seed * 13.7 + i * 5.31);
      const sh = Math.max(
        1,
        Math.round(flavor.tearMin + (flavor.tearMax - flavor.tearMin) * hash01(seed * 3.1 + i * 9.7))
      );
      const sy = Math.floor(h * (0.12 + 0.76 * hs));
      const dir = hash01(seed * 1.9 + i * 2.2) < 0.5 ? -1 : 1;
      const shift = Math.round(dir * flavor.tearShift * strength * (small ? 0.4 : 0.6 + 0.4 * hs));
      if (shift === 0) continue;
      ctx.fillStyle = 'rgb(5, 10, 18)';
      ctx.fillRect(x0, y0 + sy, w, sh);
      ctx.drawImage(bake.graded, 0, sy, w, sh, x0 + shift, y0 + sy, w, sh);
    }
  }

  private drawInterlace(
    ctx: CanvasRenderingContext2D,
    flavor: PortraitFlavor,
    x0: number,
    y0: number,
    w: number,
    h: number,
    lv: number
  ): void {
    const lines = this.overlay(`interlace:${w}x${h}`, w, h, (g) => {
      const [r, gg, b] = flavor.accent;
      g.fillStyle = `rgba(${r}, ${gg}, ${b}, 1)`;
      for (let y = 0; y < h; y += 2) g.fillRect(0, y, w, 1);
    });
    if (!lines) return;
    const a = flavor.interlace * (0.05 + lv * 0.22);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = a;
    // The odd field trails the even one by a pixel while the line is loud.
    ctx.drawImage(lines, x0 + (lv > 0.45 ? 1 : 0), y0);
    ctx.restore();
  }

  private drawHumBar(
    ctx: CanvasRenderingContext2D,
    flavor: PortraitFlavor,
    x0: number,
    y0: number,
    w: number,
    h: number,
    t: number,
    lv: number
  ): void {
    const barH = Math.round(h * 0.32);
    const bar = this.overlay(`hum:${w}x${barH}`, w, barH, (g) => {
      const grad = g.createLinearGradient(0, 0, 0, barH);
      grad.addColorStop(0, 'rgba(0, 0, 0, 0)');
      grad.addColorStop(0.5, 'rgba(0, 0, 0, 1)');
      grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      g.fillStyle = grad;
      g.fillRect(0, 0, w, barH);
    });
    if (!bar) return;
    // Mains hum rolls slowly down the frame; louder lines darken it.
    const span = h + barH;
    const y = ((t * 26) % span) - barH;
    ctx.save();
    ctx.globalAlpha = flavor.humBars * (0.35 + lv * 0.65);
    ctx.drawImage(bar, x0, y0 + y);
    ctx.drawImage(bar, x0, y0 + y - span * 0.55);
    ctx.restore();
  }

  private drawEmbers(
    ctx: CanvasRenderingContext2D,
    flavor: PortraitFlavor,
    x0: number,
    y0: number,
    w: number,
    h: number,
    t: number,
    lv: number
  ): void {
    const pw = w + NOISE_PAD;
    const ph = h + NOISE_PAD;
    const embers = this.overlay(`embers:${pw}x${ph}`, pw, ph, (g) => {
      const rand = mulberry32(0x1e0b);
      const [r, gg, b] = flavor.accent;
      for (let i = 0; i < Math.round((pw * ph) / 140); i++) {
        const a = 0.35 + rand() * 0.65;
        g.fillStyle = `rgba(${r}, ${Math.round(gg + rand() * 80)}, ${b}, ${a.toFixed(2)})`;
        g.fillRect(Math.floor(rand() * pw), Math.floor(rand() * ph), rand() < 0.3 ? 2 : 1, 1);
      }
    });
    if (!embers) return;
    // Embers drift upward through the feed.
    const ox = Math.floor(hash01(Math.floor(t * 12)) * NOISE_PAD);
    const oy = Math.floor((t * 40) % NOISE_PAD);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = flavor.embers * lv;
    ctx.drawImage(embers, x0 - ox, y0 - oy);
    ctx.restore();
  }

  private drawGrain(
    ctx: CanvasRenderingContext2D,
    flavor: PortraitFlavor,
    x0: number,
    y0: number,
    w: number,
    h: number,
    fx: PortraitFx
  ): void {
    const noise = this.noiseTile(w, h);
    if (!noise) return;
    const frame = fx.still ? 0 : Math.floor(fx.phase * 30);
    const ox = Math.floor(hash01(frame * 1.7) * NOISE_PAD);
    const oy = Math.floor(hash01(frame * 2.9 + 4) * NOISE_PAD);
    const a =
      flavor.grainIdle + (fx.still ? 0 : flavor.grainBurst * Math.max(fx.burst, fx.hiccup * 0.5) + fx.level * 0.04);
    ctx.save();
    ctx.globalAlpha = Math.min(0.75, a);
    ctx.drawImage(noise, ox, oy, w, h, x0, y0, w, h);
    // Block dropouts: a few rectangles of raw static during a burst.
    if (!fx.still && fx.burst > 0.2) {
      ctx.globalAlpha = Math.min(1, 0.5 + fx.burst * 0.5);
      const blocks = 1 + Math.round(fx.burst * 2);
      for (let i = 0; i < blocks; i++) {
        const bw = Math.round(w * (0.12 + 0.3 * hash01(fx.tearSeed * 4.1 + i * 7.7)));
        const bh = Math.round(h * (0.04 + 0.1 * hash01(fx.tearSeed * 6.3 + i * 3.3)));
        const bx = Math.round((w - bw) * hash01(fx.tearSeed * 2.7 + i * 1.1 + frame * 0.01));
        const by = Math.round((h - bh) * hash01(fx.tearSeed * 8.9 + i * 5.5));
        ctx.drawImage(noise, (ox + i * 17) % NOISE_PAD, oy, bw, bh, x0 + bx, y0 + by, bw, bh);
      }
    }
    ctx.restore();
  }

  /** Cached w x h overlay canvas, painted once by `paint`. */
  private overlay(
    key: string,
    w: number,
    h: number,
    paint: (g: CanvasRenderingContext2D) => void
  ): HTMLCanvasElement | null {
    const hit = this.overlays.get(key);
    if (hit) return hit;
    const c = this.canvas(w, h);
    const g = c?.getContext('2d') || null;
    if (!c || !g) return null;
    paint(g);
    this.overlays.set(key, c);
    return c;
  }

  private noiseTile(w: number, h: number): HTMLCanvasElement | null {
    const key = `${w}x${h}`;
    if (this.noise && this.noiseKey === key) return this.noise;
    const pw = w + NOISE_PAD;
    const ph = h + NOISE_PAD;
    const c = this.canvas(pw, ph);
    const g = c?.getContext('2d') || null;
    if (!c || !g) return null;
    try {
      const img = g.createImageData(pw, ph);
      const d = img.data;
      const rand = mulberry32(0x5eed);
      for (let i = 0; i < pw * ph; i++) {
        const p = i * 4;
        const v = rand();
        const lum = (40 + v * 215) | 0;
        d[p] = lum;
        d[p + 1] = lum;
        d[p + 2] = Math.min(255, lum + 18);
        d[p + 3] = v > 0.45 ? (90 + rand() * 165) | 0 : 0;
      }
      g.putImageData(img, 0, 0);
    } catch {
      return null;
    }
    this.noise = c;
    this.noiseKey = key;
    return c;
  }

  private canvas(w: number, h: number): HTMLCanvasElement | null {
    if (!this.doc || typeof this.doc.createElement !== 'function') return null;
    try {
      const c = this.doc.createElement('canvas');
      c.width = w;
      c.height = h;
      return c;
    } catch {
      return null;
    }
  }

  /** Graded and per-channel copies of the portrait, once per faction and size. */
  private bake(faction: FactionId, w: number, h: number): PortraitBake | null {
    const key = `${faction}:${w}x${h}`;
    if (this.bakes.has(key)) return this.bakes.get(key) || null;
    const made = this.makeBake(faction, w, h);
    this.bakes.set(key, made);
    if (!made) {
      // A tainted or failed bake falls back to the procedural face for good.
      const slot = this.slots.get(faction);
      if (slot) slot.state = 'failed';
    }
    return made;
  }

  private makeBake(faction: FactionId, w: number, h: number): PortraitBake | null {
    const img = this.slots.get(faction)?.img;
    if (!img) return null;
    const graded = this.canvas(w, h);
    const g = graded?.getContext('2d') || null;
    if (!graded || !g) return null;
    const flavor = PORTRAIT_FLAVORS[faction] || PORTRAIT_FLAVORS.ironbloom;
    try {
      const side = Math.min(w, h);
      const cx = w * 0.5;
      const cy = h * 0.5;
      const radius = side * PORTRAIT_CROP.clipRadius;
      // Source square that maps onto the canvas after zoom, centred a little above the middle.
      const sw = img.naturalWidth;
      const sh = img.naturalHeight;
      const srcSide = Math.min(sw, sh) / PORTRAIT_CROP.zoom;
      const sx = (sw - srcSide) * 0.5;
      const sy = Math.max(0, Math.min(sh - srcSide, sh * PORTRAIT_CROP.centerY - srcSide * 0.5));
      g.save();
      g.beginPath();
      g.arc(cx, cy, radius, 0, Math.PI * 2);
      g.clip();
      g.imageSmoothingEnabled = true;
      g.imageSmoothingQuality = 'high';
      g.drawImage(img, sx, sy, srcSide, srcSide, cx - side * 0.5, cy - side * 0.5, side, side);
      g.restore();

      const data = g.getImageData(0, 0, w, h);
      const d = data.data;
      const [sr, sg, sb] = flavor.shadow;
      const [hr, hg, hb] = flavor.highlight;
      const ar = flavor.accent[0] / 255;
      const ag = flavor.accent[1] / 255;
      const ab = flavor.accent[2] / 255;
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const p = (y * w + x) * 4;
          if (d[p + 3] === 0) continue;
          const r = d[p] / 255;
          const gg = d[p + 1] / 255;
          const b = d[p + 2] / 255;
          const lum = 0.2126 * r + 0.7152 * gg + 0.0722 * b;
          // Partial desaturation, then a pull toward the faction duotone.
          const dr = r + (lum - r) * flavor.desat;
          const dg = gg + (lum - gg) * flavor.desat;
          const db = b + (lum - b) * flavor.desat;
          const l2 = Math.pow(lum, 0.85);
          const tr = (sr + (hr - sr) * l2) / 255;
          const tg = (sg + (hg - sg) * l2) / 255;
          const tb = (sb + (hb - sb) * l2) / 255;
          // Vignette toward the rim of the circle.
          const dist = Math.hypot(x + 0.5 - cx, y + 0.5 - cy) / radius;
          const edge = Math.max(0, Math.min(1, (dist - 0.55) / 0.45));
          const vig = 1 - 0.42 * edge * edge * (3 - 2 * edge);
          // Holo lift: a faint emissive wash of the accent, strongest in the shadows.
          const lift = 0.06 * (1 - lum);
          d[p] = Math.round(Math.min(1, (dr + (tr - dr) * flavor.duotone) * vig + ar * lift) * 255);
          d[p + 1] = Math.round(Math.min(1, (dg + (tg - dg) * flavor.duotone) * vig + ag * lift) * 255);
          d[p + 2] = Math.round(Math.min(1, (db + (tb - db) * flavor.duotone) * vig + ab * lift) * 255);
        }
      }
      g.putImageData(data, 0, 0);

      const channel = (keep: 0 | 1 | 2): HTMLCanvasElement | null => {
        const c = this.canvas(w, h);
        const cg = c?.getContext('2d') || null;
        if (!c || !cg) return null;
        const out = cg.createImageData(w, h);
        const o = out.data;
        for (let i = 0; i < o.length; i += 4) {
          o[i + keep] = d[i + keep];
          o[i + 3] = d[i + 3];
        }
        cg.putImageData(out, 0, 0);
        return c;
      };
      const red = channel(0);
      const green = channel(1);
      const blue = channel(2);
      if (!red || !green || !blue) return null;
      return { graded, red, green, blue };
    } catch {
      return null;
    }
  }
}
