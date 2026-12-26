import { test, vi } from 'vite-plus/test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  CORP_ATLAS_COLS,
  CORP_ATLAS_HEIGHT,
  CORP_ATLAS_ROWS,
  CORP_ATLAS_WIDTH,
  CORP_BILLBOARD_CYCLE_SEC,
  CORP_BILLBOARD_LOGOS,
  CORP_SLOTS,
  CORP_TILE_HEIGHT,
  CORP_TILE_WIDTH,
  CorpBillboardAtlas,
  getCorpSlotUv,
  resolveCyclingCorpBillboard,
} from '../src/engine/corpBillboardAtlas.js';
import {
  PROP_SIGNAGE_MOUNTS,
  SIGNAGE_ANIM_MODE,
  SignagePass,
  collectVisibleSignageQuads,
} from '../src/engine/render/signagePass.js';
import { HtmlSignageAtlas, SIGNAGE_SLOTS } from '../src/engine/htmlSignageAtlas.js';
import { ComicRenderer } from '../src/engine/renderer.js';
import { createProxySignageGl, createSignageDomHost, createSignageMockGl } from './mapRenderBatchHelpers.js';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');

test('all 72 SVG billboards exist on disk, are valid 512x256 SVGs with unique IDs, 12 textless posters, and zero real-world brand names', () => {
  assert.equal(CORP_BILLBOARD_LOGOS.length, 72);
  assert.equal(CORP_SLOTS.length, 72);
  assert.equal(CORP_ATLAS_COLS * CORP_ATLAS_ROWS, 72);
  assert.equal(CORP_TILE_WIDTH / CORP_TILE_HEIGHT, 2);

  const categories = new Set(CORP_BILLBOARD_LOGOS.map((l) => l.category));
  for (const required of [
    'corp',
    'nightlife',
    'casino',
    'commerce',
    'psa',
    'legal',
    'scam',
    'cult',
    'puzzle',
  ] as const) {
    assert.ok(categories.has(required), `Missing billboard category: ${required}`);
  }

  const textlessCount = CORP_BILLBOARD_LOGOS.filter((l) => l.textless).length;
  assert.ok(textlessCount >= 12, `Expected at least 12 textless visual posters, got ${textlessCount}`);

  const forbiddenBrands =
    /\b(lacoste|facebook|national geographic|intel|paypal|red bull|adidas|mcdonald|ikea|amazon|apple)\b/i;
  const globalIds = new Set<string>();

  for (let i = 0; i < CORP_BILLBOARD_LOGOS.length; i++) {
    const logo = CORP_BILLBOARD_LOGOS[i];
    assert.equal(logo.slotIndex, i);
    const abs = path.join(ROOT, logo.url.replace(/^\.\//, ''));
    assert.ok(fs.existsSync(abs), `Missing SVG billboard on disk: ${logo.url}`);
    const raw = fs.readFileSync(abs, 'utf8');
    assert.ok(raw.includes('<svg ') && raw.includes('</svg>'), `Invalid SVG wrapper: ${logo.id}`);
    assert.ok(raw.includes('viewBox="0 0 512 256"'), `Expected 512x256 viewBox in ${logo.id}`);
    assert.ok(
      raw.includes('width="512"') && raw.includes('height="256"'),
      `Expected explicit 512x256 size in ${logo.id}`
    );
    assert.equal(forbiddenBrands.test(raw), false, `SVG ${logo.id} must not contain real-world reference brand names`);

    if (logo.textless) {
      assert.equal(/<text\b/i.test(raw), false, `Textless poster ${logo.id} must not contain <text> elements`);
    }

    for (const m of raw.matchAll(/\bid="([^"]+)"/g)) {
      const defId = m[1];
      assert.equal(globalIds.has(defId), false, `Duplicate SVG id="${defId}" across billboard set in ${logo.id}`);
      globalIds.add(defId);
    }
  }
});

test('CORP_SLOTS pack 72 non-overlapping 340x170 tiles inside 2048x2048 with valid padded UVs', () => {
  assert.equal(CORP_ATLAS_WIDTH, 2048);
  assert.equal(CORP_ATLAS_HEIGHT, 2048);
  for (let i = 0; i < CORP_SLOTS.length; i++) {
    const a = CORP_SLOTS[i];
    assert.ok(a.x >= 0 && a.y >= 0 && a.x + a.w <= CORP_ATLAS_WIDTH && a.y + a.h <= CORP_ATLAS_HEIGHT);
    const [u0, v0, u1, v1] = getCorpSlotUv(i);
    assert.ok(u0 > 0 && v0 > 0 && u1 < 1 && v1 < 1 && u0 < u1 && v0 < v1);
    for (let j = i + 1; j < CORP_SLOTS.length; j++) {
      const b = CORP_SLOTS[j];
      const overlaps = a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
      assert.equal(overlaps, false, `Slots ${i} and ${j} must not overlap`);
    }
  }
});

test('CorpBillboardAtlas uses HTML-in-Canvas Origin Trial path (texElementSubImage2D + HiDPI), downgrades on error, and falls back to Canvas2D', () => {
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const { document, makeEl } = createSignageDomHost();
  globalThis.document = document as unknown as Document;
  globalThis.window = { devicePixelRatio: 2 } as unknown as Window & typeof globalThis;

  try {
    // 1. HTML-in-Canvas path with DPR=2 scaling
    const uploads: Array<[number, number]> = [];
    const htmlGl = createSignageMockGl({
      withElementUpload: true,
      onTexElementSubImage: (...args) => uploads.push([Number(args[2]), Number(args[3])]),
    });
    const canvas = makeEl('canvas');
    let paintRequests = 0;
    canvas.requestPaint = () => {
      paintRequests++;
    };

    const atlas = new CorpBillboardAtlas(htmlGl, canvas as unknown as HTMLCanvasElement);
    assert.equal(atlas.useHtmlInCanvas, true);
    assert.equal(canvas.getAttribute('content'), 'drawable');
    assert.ok(paintRequests >= 1);

    const domRoot = canvas.children.find((c) => c.id === 'world-corp-billboard-atlas');
    assert.ok(domRoot);
    assert.equal(domRoot.children.length, 72);

    canvas.dispatchPaint();
    assert.equal(atlas.lastUploadedSlots.length, 72, 'Initial paint uploads all 72 billboard tiles');
    assert.equal(uploads.length, 72);
    assert.deepEqual(uploads[5], [CORP_SLOTS[5].x * 2, CORP_SLOTS[5].y * 2], 'HiDPI DPR=2 scales slot upload offsets');

    // 2. Runtime downgrade to Canvas2D fallback if texElementSubImage2D throws
    const errCanvas = makeEl('canvas');
    errCanvas.requestPaint = () => {};
    const errGl = createSignageMockGl({ withElementUpload: true, throwOnElementUpload: true });
    const errAtlas = new CorpBillboardAtlas(errGl, errCanvas as unknown as HTMLCanvasElement);
    assert.equal(errAtlas.useHtmlInCanvas, true);
    errCanvas.dispatchPaint();
    assert.equal(
      errAtlas.useHtmlInCanvas,
      false,
      'Must downgrade cleanly to Canvas2D when texElementSubImage2D throws'
    );

    // 3. Headless Canvas2D fallback when HTML-in-Canvas is unsupported supersamples to 4096x4096 (680x340/tile)
    const c2dGl = createSignageMockGl();
    const c2dAtlas = new CorpBillboardAtlas(c2dGl, null);
    assert.equal(c2dAtlas.useHtmlInCanvas, false);
    assert.equal(c2dAtlas.texWidth, CORP_ATLAS_WIDTH * 2);
    assert.equal(c2dAtlas.texHeight, CORP_ATLAS_HEIGHT * 2);

    atlas.dispose();
    errAtlas.dispose();
    c2dAtlas.dispose();
  } finally {
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
  }
});

/** An atlas on a 1000x500 CSS pixel canvas, with helpers for the browser's side of the work. */
function createDomAtlas(scale: number) {
  const { document, makeEl } = createSignageDomHost();
  const win = { devicePixelRatio: scale };
  vi.stubGlobal('document', document);
  vi.stubGlobal('window', win);
  const canvas = makeEl('canvas');
  let shown = true;
  Object.assign(canvas, { getBoundingClientRect: () => ({ width: shown ? 1000 : 0, height: shown ? 500 : 0 }) });
  let paintRequested = false;
  canvas.requestPaint = () => {
    paintRequested = true;
  };
  const resize = (next: number) => {
    canvas.width = Math.round(1000 * next);
    canvas.height = Math.round(500 * next);
  };
  resize(scale);
  const gl = createSignageMockGl({ withElementUpload: true });
  gl._caps!.maxTextureSize = 8192;
  Object.assign(gl, { canvas });
  const atlas = new CorpBillboardAtlas(gl, canvas as unknown as HTMLCanvasElement);
  const root = canvas.children[0];
  return {
    atlas,
    canvas,
    win,
    resize,
    show(next: boolean) {
      shown = next;
    },
    tiles: root.children,
    images: root.children.map((tile) => tile.children.find((el) => el.tagName === 'IMG')!),
    attached: () => canvas.children.includes(root),
    uploads: () => gl.texElementCalls.length,
    paint(ev?: { changedElements: unknown[] }) {
      if (!paintRequested) return;
      paintRequested = false;
      canvas.dispatchPaint(ev);
    },
  };
}

test('billboard tiles leave the canvas once every logo is in the texture, or has failed to load', () => {
  try {
    const { atlas, images, attached, uploads, paint, canvas, resize } = createDomAtlas(1);
    paint();
    images.slice(2).forEach((img) => img.dispatch('load'));
    paint();
    assert.equal(attached(), true, 'Two logos are still on their way');
    images[0].dispatch('error');
    paint();
    images[1].dispatch('load');
    assert.equal(attached(), true, 'The last logo is not in the texture yet');
    paint();
    assert.equal(attached(), false);
    assert.deepEqual(atlas.lastUploadedSlots, [1]);

    // The live signs keep painting on the same canvas.
    const before = uploads();
    resize(0.5);
    canvas.dispatchPaint({ changedElements: [{}] });
    assert.equal(uploads(), before);
    assert.equal(atlas.texWidth, CORP_ATLAS_WIDTH);
    assert.equal(atlas.useHtmlInCanvas, true);
  } finally {
    vi.unstubAllGlobals();
  }
});

test('the billboard texture ignores quality steps and window sizes, and follows the display and the settings', () => {
  try {
    const { atlas, images, attached, uploads, paint, resize, win } = createDomAtlas(2);
    images.forEach((img) => img.dispatch('load'));
    paint();
    const baked = uploads();
    const frame = (scale: number, level: number) => {
      resize(scale);
      atlas.update(level);
      paint();
    };
    for (const [scale, level] of [
      [2, 0],
      [1.25, 1],
      [1, 2],
      [0.75, 4],
      [0.9, 3],
      [2, 0],
    ])
      frame(scale, level);
    frame(1.997, 0); // a pixel or so of rounding, as while a window is dragged
    assert.equal(uploads(), baked);
    assert.equal(atlas.texWidth, CORP_ATLAS_WIDTH * 2);

    // The window moves to a 1x display, then the player picks a lower quality, then full quality again.
    win.devicePixelRatio = 1;
    for (const scale of [1, 0.75, 1]) {
      frame(scale, 0);
      assert.equal(atlas.texWidth, CORP_ATLAS_WIDTH * scale);
      assert.equal(atlas.lastUploadedSlots.length, 72);
      assert.equal(attached(), false);
    }
    assert.equal(uploads(), baked + 3 * 72);
    atlas.dispose();
  } finally {
    vi.unstubAllGlobals();
  }
});

test('a billboard texture baked during a quality step sharpens with the canvas', () => {
  try {
    const { atlas, images, paint, resize } = createDomAtlas(1);
    resize(0.5);
    images.forEach((img) => img.dispatch('load'));
    paint();
    assert.equal(atlas.texWidth, CORP_ATLAS_WIDTH / 2);
    for (const [scale, level, width] of [
      [0.6, 3, 0.6],
      [0.5, 4, 0.6],
      [1, 0, 1],
    ]) {
      resize(scale);
      atlas.update(level);
      paint();
      assert.equal(atlas.texWidth, Math.ceil(CORP_ATLAS_WIDTH * width));
    }
  } finally {
    vi.unstubAllGlobals();
  }
});

test('a hidden canvas leaves the billboard texture alone until it is shown again', () => {
  try {
    const { atlas, images, attached, uploads, paint, resize, show, canvas } = createDomAtlas(1);
    // The small screen card covers the game while the logos load.
    show(false);
    images.forEach((img) => img.dispatch('load'));
    paint();
    assert.equal(uploads(), 0);
    assert.equal(attached(), true);
    show(true);
    canvas.dispatchPaint();
    assert.equal(uploads(), 72);
    assert.equal(attached(), false);

    // Page zoom brings the card back over a finished texture.
    show(false);
    resize(2);
    atlas.update(0);
    paint();
    assert.equal(uploads(), 72);
    assert.equal(atlas.texWidth, CORP_ATLAS_WIDTH);
    show(true);
    atlas.update(0);
    assert.equal(attached(), true, 'The same canvas size is checked again once it can be seen');

    // It is hidden again before the browser paints.
    show(false);
    paint();
    assert.equal(uploads(), 72);
    show(true);
    canvas.dispatchPaint();
    assert.equal(uploads(), 144);
    assert.equal(atlas.texWidth, CORP_ATLAS_WIDTH * 2);
    assert.equal(attached(), false);
    assert.equal(atlas.useHtmlInCanvas, true);
  } finally {
    vi.unstubAllGlobals();
  }
});

test('a billboard the browser leaves out of a paint is uploaded before the tiles leave the canvas', () => {
  try {
    const { atlas, images, tiles, attached, paint } = createDomAtlas(1);
    paint();
    images.forEach((img) => img.dispatch('load'));
    // Fewer than all tiles wait, so only the ones named here are uploaded.
    atlas['_pendingDirtySlots'].delete(3);
    paint({ changedElements: tiles.filter((_, idx) => idx !== 7) });
    assert.equal(attached(), true, 'Billboard 7 is still its loading card in the texture');
    paint();
    assert.deepEqual(atlas.lastUploadedSlots, [7]);
    assert.equal(attached(), false);
  } finally {
    vi.unstubAllGlobals();
  }
});

test('a logo that never answers keeps the tiles on the canvas, where they follow every size as before', () => {
  try {
    const { atlas, images, attached, paint, resize, canvas } = createDomAtlas(1);
    images.slice(1).forEach((img) => img.dispatch('load'));
    paint();
    for (const scale of [2, 0.75, 1]) {
      resize(scale);
      atlas.update(0);
      canvas.dispatchPaint();
      assert.equal(atlas.texWidth, CORP_ATLAS_WIDTH * scale);
      assert.equal(atlas.lastUploadedSlots.length, 72);
      assert.equal(attached(), true);
    }
    images[0].dispatch('load');
    paint();
    assert.deepEqual(atlas.lastUploadedSlots, [0]);
    assert.equal(attached(), false);
  } finally {
    vi.unstubAllGlobals();
  }
});

test('the renderer checks the billboard texture each frame, even with live signs off', () => {
  const levels: number[] = [];
  const renderer = {
    signagePass: { corpAtlas: { update: (level: number) => levels.push(level) } },
    perfRelief: { level: 3 },
    liveSignageEnabled: false,
    _stats: { signageQuads: 5 },
  };
  ComicRenderer.prototype._drawSignagePass.call(renderer as never, null, {} as never, 0, {} as never);
  assert.deepEqual(levels, [3]);
});

test('resolveCyclingCorpBillboard cycles randomized billboards every 10s with staggered per-sign phases and full 72-card deck coverage', () => {
  assert.equal(CORP_BILLBOARD_CYCLE_SEC, 10);

  // One sign visits all 72 unique billboards across 72 consecutive 10s epochs without back-to-back repeats
  const visited = new Set<number>();
  let prev = -1;
  for (let epoch = 0; epoch < 72; epoch++) {
    const pick = resolveCyclingCorpBillboard(0x1337cafe, epoch * CORP_BILLBOARD_CYCLE_SEC + 0.05);
    assert.ok(pick.slotIndex >= 0 && pick.slotIndex < 72);
    assert.notEqual(pick.slotIndex, prev, 'Consecutive 10s cycles must switch to a new billboard');
    prev = pick.slotIndex;
    visited.add(pick.slotIndex);
  }
  assert.equal(visited.size, 72, 'A sign must cycle through all 72 unique billboards in one deck');

  // Different signs at the same timestamp show broad randomized variety (never all showing the same sign)
  const simultaneous = new Set<number>();
  for (let i = 0; i < 40; i++) {
    simultaneous.add(resolveCyclingCorpBillboard(i * 97 + 11, 25.3).slotIndex);
  }
  assert.ok(simultaneous.size >= 20, `Expected high randomized variety across signs, got ${simultaneous.size}`);
});

test('SignagePass routes building and highway billboards across ALL maps (including Solarpunk), cycling every 10s while preserving legacy defaults', () => {
  // Verify expanded 3D signage mounts on buildings & highways
  assert.ok((PROP_SIGNAGE_MOUNTS.highwayGantrySpan?.length ?? 0) >= 4, 'Gantries include wayfinding + billboard crown');
  assert.ok(
    (PROP_SIGNAGE_MOUNTS.highwaySoundWall?.length ?? 0) >= 2,
    'Highway sound walls carry double-sided billboards'
  );
  assert.ok((PROP_SIGNAGE_MOUNTS.cantileverSignMast?.length ?? 0) >= 3, 'Cantilever masts carry billboard panels');
  assert.ok(
    (PROP_SIGNAGE_MOUNTS.bridgeSuspensionPylon?.length ?? 0) >= 3,
    'Bridge pylons carry double-sided billboards'
  );
  assert.ok((PROP_SIGNAGE_MOUNTS.megaTower?.length ?? 0) >= 4, 'Skyline towers carry multi-facade + crown billboards');
  assert.ok((PROP_SIGNAGE_MOUNTS.lanternCourt?.length ?? 0) >= 2, 'Apartments carry facade/rooftop billboards');
  assert.ok((PROP_SIGNAGE_MOUNTS.radioKitchen?.length ?? 0) >= 2, 'Shops carry marquee + rooftop billboards');

  const propTypes = [
    'cinemaPanel',
    'holoBillboard',
    'megaTower',
    'highwayGantrySpan',
    'highwaySoundWall',
    'cantileverSignMast',
    'bridgeSuspensionPylon',
    'lanternCourt',
  ];
  const props = [];
  for (let i = 0; i < 40; i++) {
    props.push({
      type: propTypes[i % propTypes.length],
      x: 40 + (i % 8) * 3,
      y: 0,
      z: 40 + Math.floor(i / 8) * 3,
      yaw: 0,
      seed: i * 19 + 7,
      colorStyle: 0,
    });
  }

  // Enabled on cyberpunk map -> emits varied cycling 'corp' billboard quads with STATIC animMode (no wipe glare)
  const cyberQuadsT0 = collectVisibleSignageQuads({
    staticProps: props,
    corpAtlasEnabled: true,
    camTargetX: 50,
    camTargetZ: 50,
    time: 0,
    ignoreFog: true,
  });
  const corpQuadsT0 = cyberQuadsT0.filter((q) => q.atlas === 'corp');
  assert.ok(
    corpQuadsT0.length >= 60,
    `Expected abundant building & highway corp billboards, got ${corpQuadsT0.length}`
  );
  const uniqueSlots = new Set(corpQuadsT0.map((q) => q.slotIndex));
  assert.ok(
    uniqueSlots.size >= 24,
    `Expected broad variety of SVG billboard slots across city, got ${uniqueSlots.size}`
  );
  for (const q of corpQuadsT0) {
    assert.ok(q.slotIndex !== undefined && q.slotIndex >= 0 && q.slotIndex < 72);
    assert.equal(q.animMode, SIGNAGE_ANIM_MODE.STATIC);
  }

  // 10 seconds later -> every cycling billboard switched to a different billboard slot
  const cyberQuadsT10 = collectVisibleSignageQuads({
    staticProps: props,
    corpAtlasEnabled: true,
    camTargetX: 50,
    camTargetZ: 50,
    time: 10.0,
    ignoreFog: true,
  });
  const corpQuadsT10 = cyberQuadsT10.filter((q) => q.atlas === 'corp');
  assert.equal(corpQuadsT10.length, corpQuadsT0.length);
  let switchedCount = 0;
  for (let i = 0; i < corpQuadsT0.length; i++) {
    if (corpQuadsT0[i].slotIndex !== corpQuadsT10[i].slotIndex) switchedCount++;
  }
  assert.equal(switchedCount, corpQuadsT0.length, 'Every corp billboard must switch after 10 seconds');

  // Disabled by default -> zero 'corp' quads (preserves legacy callers)
  const defaultQuads = collectVisibleSignageQuads({
    staticProps: props,
    camTargetX: 50,
    camTargetZ: 50,
    ignoreFog: true,
  });
  assert.equal(defaultQuads.filter((q) => q.atlas === 'corp').length, 0);

  // Solarpunk map -> ALSO displays cycling corp billboards with STATIC animMode and glitchAmt = 0
  const solarQuads = collectVisibleSignageQuads({
    staticProps: [
      ...props.slice(0, 8),
      { type: 'spVerticalForestTower', x: 50, y: 0, z: 50, yaw: 0, seed: 3, colorStyle: 0 },
      { type: 'spArtNouveauHall', x: 54, y: 0, z: 50, yaw: 0, seed: 9, colorStyle: 0 },
      { type: 'spNoticeBoard', x: 52, y: 0, z: 54, yaw: 0, seed: 15, colorStyle: 0 },
    ],
    sim: { map: { id: 'helios_commons', theme: 'solarpunk' } } as unknown as Parameters<
      typeof collectVisibleSignageQuads
    >[0]['sim'],
    corpAtlasEnabled: true,
    camTargetX: 50,
    camTargetZ: 50,
    time: 15,
    ignoreFog: true,
  });
  const solarCorpQuads = solarQuads.filter((q) => q.atlas === 'corp');
  assert.ok(
    solarCorpQuads.length >= 10,
    `Expected cycling corp billboards on Solarpunk maps, got ${solarCorpQuads.length}`
  );
  for (const q of solarCorpQuads) {
    assert.equal(q.animMode, SIGNAGE_ANIM_MODE.STATIC);
    assert.equal(q.glitchAmt, 0);
  }

  // SignagePass lazily owns and disposes corpAtlas cleanly on ALL maps (including Solarpunk)
  const mockGl = createProxySignageGl() as unknown as ConstructorParameters<typeof SignagePass>[0];
  const pass = new SignagePass(mockGl);
  pass.warmUpWayfindingAtlas({ id: 'helios_commons', theme: 'solarpunk', size: 64 } as never, null, 0);
  assert.ok(pass.corpAtlas instanceof CorpBillboardAtlas);
  pass.dispose(true);
  assert.equal(pass.corpAtlas, null);
});

interface FakeCanvas {
  width: number;
  height: number;
  /** The sources of `drawImage`, with their arguments. */
  draws: unknown[][];
}

/** A browser without HTML-in-canvas, with helpers for its frames, images and canvases. */
function createFallbackHost() {
  const frames: Array<() => void> = [];
  const images: Array<{ onload: () => void; onerror: () => void; complete: boolean; naturalWidth: number }> = [];
  const canvases: FakeCanvas[] = [];
  const createElement = () => {
    const canvas: FakeCanvas = { width: 0, height: 0, draws: [] };
    const ctx = new Proxy({} as Record<string, unknown>, {
      get: (_t, prop) => {
        if (prop === 'canvas') return canvas;
        return (...args: unknown[]) => prop === 'drawImage' && canvas.draws.push(args);
      },
      set: () => true,
    });
    canvases.push(canvas);
    return Object.assign(canvas, { getContext: () => ctx });
  };
  vi.stubGlobal('document', { createElement });
  vi.stubGlobal('window', { devicePixelRatio: 1 });
  vi.stubGlobal('requestAnimationFrame', (cb: () => void) => frames.push(cb));
  vi.stubGlobal(
    'Image',
    class {
      complete = false;
      naturalWidth = 0;
      constructor() {
        images.push(this as unknown as (typeof images)[number]);
      }
    }
  );
  return {
    gl: createSignageMockGl(),
    images,
    canvases,
    load(idx: number) {
      Object.assign(images[idx], { complete: true, naturalWidth: 512 });
      images[idx].onload();
    },
    frame: () => frames.splice(0).forEach((cb) => cb()),
    waiting: () => frames.length,
  };
}

/** `[x, y, width, height]` of an upload of a whole canvas. */
const uploadedRect = (call: unknown[]) => {
  assert.equal(call.length, 7, 'The canvas must be as small as the upload');
  const source = call[6] as FakeCanvas;
  return [call[2], call[3], source.width, source.height];
};

test('without HTML-in-canvas, logos that arrive together are drawn one a frame, each through a canvas of its own size', () => {
  try {
    const host = createFallbackHost();
    const { gl, images, canvases, frame, load } = host;
    const events = new EventTarget();
    let announced = 0;
    events.addEventListener('atlaschanged', () => announced++);
    const atlas = new CorpBillboardAtlas(gl, events as unknown as HTMLCanvasElement);
    const [big] = canvases;
    assert.deepEqual(gl.texSubImageCalls.map(uploadedRect), [[0, 0, 4096, 4096]], 'All text cards come first');
    const mipmaps = gl.mipmapCount;

    images[3].onerror();
    images.forEach((_, idx) => idx !== 3 && idx !== 71 && load(idx));
    for (let n = 1; n <= 70; n++) {
      frame();
      const idx = n <= 3 ? n - 1 : n;
      const slot = CORP_SLOTS[idx];
      assert.equal(gl.texSubImageCalls.length, 1 + n);
      assert.deepEqual(uploadedRect(gl.texSubImageCalls[n]), [slot.x * 2, slot.y * 2, 680, 340]);
      assert.equal(big.draws[n - 1][0], images[idx]);
      assert.deepEqual(atlas.lastUploadedSlots, [idx]);
    }
    assert.equal(announced, 70, 'A held picture is drawn again after each logo');
    assert.equal(host.waiting(), 0);
    assert.equal(big.width, 4096, 'One logo is still on its way');

    load(71);
    frame();
    assert.equal(gl.texSubImageCalls.length, 72);
    assert.equal(big.width, 0, 'The canvas gives its memory back after the last logo');
    assert.equal(canvases.length, 2);
    assert.equal(gl.mipmapCount - mipmaps, 1, 'Distant signs refresh together when every logo has settled');
  } finally {
    vi.unstubAllGlobals();
  }
});

test('logos still waiting are left alone when the graphics context is lost or the atlas is closed', () => {
  try {
    for (const stop of ['lost', 'closed']) {
      const { gl, images, frame, load, waiting } = createFallbackHost();
      const atlas = new CorpBillboardAtlas(gl, null);
      images.forEach((_, idx) => load(idx));
      frame();
      const before = gl.texSubImageCalls.length;
      if (stop === 'lost') gl.isContextLost = () => true;
      atlas.dispose(stop === 'closed');
      for (let i = 0; i < 3; i++) frame();
      assert.equal(gl.texSubImageCalls.length, before);
      assert.equal(waiting(), 0);
    }
  } finally {
    vi.unstubAllGlobals();
  }
});

test('without HTML-in-canvas, a few changed signs go up through small canvases, and many in one piece', () => {
  try {
    const { gl, canvases } = createFallbackHost();
    const atlas = new HtmlSignageAtlas(gl, null);
    let now = 0;
    const update = () => {
      gl.texSubImageCalls.length = 0;
      (atlas as unknown as { _dirty: boolean })._dirty = true;
      atlas.update(null, null, 1, (now += 1000));
      return gl.texSubImageCalls;
    };
    assert.deepEqual(update().map(uploadedRect), [[0, 0, 2048, 2048]]);
    assert.equal(update().length, 0);

    const changed = [0, 4, 8, 12, 22, 31];
    for (let round = 0; round < 2; round++) {
      changed.forEach((idx) => (atlas.slotSignatures[idx] = ''));
      const rects = changed.map((idx) => [
        SIGNAGE_SLOTS[idx].x,
        SIGNAGE_SLOTS[idx].y,
        SIGNAGE_SLOTS[idx].w,
        SIGNAGE_SLOTS[idx].h,
      ]);
      assert.deepEqual(update().map(uploadedRect), rects);
      const copies = canvases.slice(1).flatMap((canvas) => canvas.draws.splice(0));
      assert.deepEqual(
        copies.map((args) => args.slice(1, 5)).sort(),
        [...rects].sort(),
        'Each sign is copied from its own place'
      );
      assert.equal(canvases.length, 1 + 5, 'One canvas for each size of sign, used again');
    }

    // Another language or theme changes every sign.
    atlas.setTheme('solarpunk');
    assert.deepEqual(update().map(uploadedRect), [[0, 0, 2048, 2048]]);
    atlas.slotSignatures.fill('', 0, 9);
    assert.deepEqual(
      update().map((call) => call.slice(2, 6)),
      [[0, 0, 2048, 768]]
    );
  } finally {
    vi.unstubAllGlobals();
  }
});

test('with HTML-in-canvas the signs and billboards make no canvas of their own', () => {
  const { document, makeEl } = createSignageDomHost();
  const tags: string[] = [];
  vi.stubGlobal('document', {
    ...document,
    createElement: (tag: string) => (tags.push(tag), document.createElement(tag)),
  });
  vi.stubGlobal('window', { devicePixelRatio: 1 });
  try {
    for (const Atlas of [CorpBillboardAtlas, HtmlSignageAtlas]) {
      const canvas = makeEl('canvas');
      canvas.requestPaint = () => {};
      const gl = createSignageMockGl({ withElementUpload: true });
      const atlas = new Atlas(gl, canvas as unknown as HTMLCanvasElement);
      atlas.update(null as never);
      canvas.dispatchPaint();
      assert.equal(atlas.useHtmlInCanvas, true);
      assert.ok(gl.texElementCalls.length > 0);
      assert.equal(gl.texSubImageCalls.length, 0);
    }
    assert.ok(tags.includes('div'));
    assert.equal(tags.includes('canvas'), false);
  } finally {
    vi.unstubAllGlobals();
  }
});
