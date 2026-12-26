import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { canPresentHdr, createHdrPresenter, type HdrPresenter } from '../src/engine/hdrPresenter.js';
import { overrideGlobals } from './uiBatchHelpers.js';

/** Just enough of a DOM node to be placed behind its sibling and taken away again. */
class FakeCanvas extends EventTarget {
  parentNode: FakeParent | null = null;
  readonly attributes: Record<string, string> = {};
  readonly style = { cssText: '' };
  sizeWrites = 0;
  private readonly _contexts: Record<string, unknown>;
  private _width = 300;
  private _height = 150;

  constructor(contexts: Record<string, unknown>) {
    super();
    this._contexts = contexts;
  }
  get width(): number {
    return this._width;
  }
  set width(value: number) {
    this._width = value;
    this.sizeWrites++;
  }
  get height(): number {
    return this._height;
  }
  set height(value: number) {
    this._height = value;
    this.sizeWrites++;
  }
  get nextSibling(): FakeCanvas | null {
    const siblings = this.parentNode?.nodes ?? [];
    return siblings[siblings.indexOf(this) + 1] ?? null;
  }
  after(node: FakeCanvas): void {
    if (!this.parentNode) return;
    node.remove();
    this.parentNode.nodes.splice(this.parentNode.nodes.indexOf(this) + 1, 0, node);
    node.parentNode = this.parentNode;
  }
  remove(): void {
    if (this.parentNode) this.parentNode.nodes = this.parentNode.nodes.filter((node) => node !== this);
    this.parentNode = null;
  }
  setAttribute(name: string, value: string): void {
    this.attributes[name] = value;
  }
  getContext(kind: string): unknown {
    return this._contexts[kind] ?? null;
  }
}

class FakeParent {
  nodes: FakeCanvas[] = [];
  adopt(node: FakeCanvas): void {
    node.remove();
    this.nodes.push(node);
    node.parentNode = this;
  }
}

class FakeDevice extends EventTarget {
  destroyed = 0;
  copies: Array<{ source: unknown; to: Record<string, unknown>; size: { width: number; height: number } }> = [];
  copyError: Error | null = null;
  /** What the GPU says about the first copy. */
  verdict: object | null = null;
  lose: (info: { reason: string }) => void = () => {};
  readonly lost = new Promise<{ reason: string }>((resolve) => {
    this.lose = resolve;
  });
  readonly queue = {
    copyExternalImageToTexture: (
      from: { source: unknown },
      to: Record<string, unknown>,
      size: { width: number; height: number }
    ): void => {
      if (this.copyError) throw this.copyError;
      this.copies.push({ source: from.source, to: { ...to }, size: { ...size } });
    },
  };
  pushErrorScope(): void {}
  popErrorScope(): Promise<object | null> {
    return Promise.resolve(this.verdict);
  }
  destroy(): void {
    this.destroyed++;
    this.lose({ reason: 'destroyed' });
  }
}

interface HarnessOptions {
  reportedMode?: string;
  adapter?: 'gpu' | 'software' | 'none';
  powerPreference?: string;
}

function installHarness({ reportedMode = 'extended', adapter = 'gpu', powerPreference }: HarnessOptions = {}) {
  const devices: FakeDevice[] = [];
  const made: FakeCanvas[] = [];
  const adapterRequests: unknown[] = [];
  const log = {
    config: null as Record<string, unknown> | null,
    unconfigured: 0,
    contextLost: false,
    ready: 0,
    losses: 0,
  };
  const context = {
    configure: (config: Record<string, unknown>) => {
      log.config = config;
    },
    getConfiguration: () => ({ ...log.config, toneMapping: { mode: reportedMode } }),
    getCurrentTexture: () => ({}),
    unconfigure: () => {
      log.unconfigured++;
    },
  };
  const gpu = {
    requestAdapter: async (options: unknown) => {
      adapterRequests.push(options);
      if (adapter === 'none') return null;
      return {
        info: { isFallbackAdapter: adapter === 'software' },
        requestDevice: async () => {
          const device = new FakeDevice();
          devices.push(device);
          return device;
        },
      };
    },
  };
  class FakeGPUCanvasContext {
    getConfiguration(): void {}
  }
  const source = new FakeCanvas({
    webgl2: {
      getContextAttributes: () => ({ powerPreference: powerPreference ?? 'high-performance' }),
      isContextLost: () => log.contextLost,
    },
  });
  source.width = 640;
  source.height = 360;
  const app = new FakeParent();
  app.adopt(source);
  const hud = new FakeCanvas({});
  app.adopt(hud);
  const restore = overrideGlobals({
    navigator: { gpu },
    GPUCanvasContext: FakeGPUCanvasContext,
    document: {
      createElement: () => {
        const canvas = new FakeCanvas({ webgpu: context });
        made.push(canvas);
        return canvas;
      },
    },
  });
  const create = (): Promise<HdrPresenter | null> =>
    createHdrPresenter(source as unknown as HTMLCanvasElement, {
      onReady: () => log.ready++,
      onLost: () => log.losses++,
    });
  return { app, hud, source, devices, made, adapterRequests, log, create, restore };
}

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

/** A presenter whose first copy the GPU has accepted and whose canvas is on screen. */
async function startShown(harness: ReturnType<typeof installHarness>) {
  const presenter = await harness.create();
  assert.ok(presenter);
  presenter.present();
  await settle();
  presenter.present();
  assert.equal(presenter.active, true);
  return { presenter, device: harness.devices.at(-1)!, overlay: harness.made.at(-1)! };
}

test('canPresentHdr needs WebGPU and a way to read the configuration back', () => {
  class WithoutReadback {}
  class WithReadback {
    getConfiguration(): void {}
  }
  const probe = (globals: Record<string, unknown>): boolean => {
    const restore = overrideGlobals(globals);
    try {
      return canPresentHdr();
    } finally {
      restore();
    }
  };
  assert.equal(canPresentHdr(), false, 'Node has no WebGPU');
  assert.equal(probe({ navigator: undefined }), false);
  assert.equal(probe({ navigator: {}, GPUCanvasContext: WithReadback }), false);
  assert.equal(probe({ navigator: { gpu: {} }, GPUCanvasContext: WithoutReadback }), false);
  assert.equal(probe({ navigator: { gpu: {} }, GPUCanvasContext: WithReadback }), true);
});

test('asks for an extended float canvas on the GPU WebGL uses and lays it between the game and the HUD', async () => {
  const harness = installHarness();
  try {
    const { presenter, device, overlay } = await startShown(harness);
    assert.deepEqual(harness.adapterRequests, [{ powerPreference: 'high-performance' }]);
    assert.deepEqual(harness.log.config, {
      device,
      format: 'rgba16float',
      usage: 0x12,
      colorSpace: 'display-p3',
      toneMapping: { mode: 'extended' },
      alphaMode: 'opaque',
    });
    assert.deepEqual(harness.app.nodes, [harness.source, overlay, harness.hud]);
    assert.equal(overlay.attributes['aria-hidden'], 'true');
    assert.match(overlay.style.cssText, /pointer-events:none/);
    assert.equal(device.copies.length, 2);
    assert.equal(device.copies[1].source, harness.source);
    assert.deepEqual(device.copies[1].size, { width: 640, height: 360 });
    assert.equal(device.copies[1].to.colorSpace, 'display-p3');
    assert.equal(device.copies[1].to.premultipliedAlpha, true);
    assert.notEqual(device.copies[0].to.texture, device.copies[1].to.texture, 'every frame gets a texture of its own');
    presenter.dispose();
  } finally {
    harness.restore();
  }
});

test('stays off screen until the GPU has accepted the first copy', async () => {
  const harness = installHarness();
  try {
    const presenter = await harness.create();
    assert.ok(presenter);
    presenter.present();
    presenter.present();
    assert.equal(presenter.active, false);
    assert.deepEqual(harness.app.nodes, [harness.source, harness.hud]);
    assert.equal(harness.log.ready, 0);
    await settle();
    assert.equal(harness.log.ready, 1, 'a paused game is told to draw the frame that shows it');
    assert.equal(presenter.active, false, 'shown only together with a fresh copy');
    presenter.present();
    assert.equal(presenter.active, true);
    presenter.hide();
    assert.equal(presenter.active, false);
    assert.deepEqual(harness.app.nodes, [harness.source, harness.hud]);
    presenter.present();
    assert.equal(presenter.active, true, 'the next frame covers the game canvas again');
    presenter.dispose();
  } finally {
    harness.restore();
  }

  const refused = installHarness();
  try {
    const presenter = await refused.create();
    refused.devices[0].verdict = { message: 'texture too large' };
    presenter?.present();
    await settle();
    presenter?.present();
    assert.equal(presenter?.active, false);
    assert.equal(refused.log.losses, 1);
    assert.equal(refused.log.ready, 0);
    assert.deepEqual(refused.app.nodes, [refused.source, refused.hud]);
  } finally {
    refused.restore();
  }
});

test('refuses when extended range is not honoured or there is no real GPU, and leaves nothing behind', async () => {
  const cases: Array<[HarnessOptions, number]> = [
    [{ reportedMode: 'standard' }, 1],
    [{ adapter: 'none' }, 0],
    [{ adapter: 'software' }, 0],
  ];
  for (const [options, devices] of cases) {
    const harness = installHarness(options);
    try {
      assert.equal(await harness.create(), null);
      assert.equal(harness.devices.length, devices);
      for (const device of harness.devices) assert.equal(device.destroyed, 1);
      await settle();
      assert.equal(harness.log.losses, 0, 'a refusal is not a loss');
      assert.deepEqual(harness.app.nodes, [harness.source, harness.hud]);
    } finally {
      harness.restore();
    }
  }
});

test('passes on only a GPU choice that WebGL made', async () => {
  const harness = installHarness({ powerPreference: 'default' });
  try {
    (await harness.create())?.dispose();
    assert.deepEqual(harness.adapterRequests, [{}]);
  } finally {
    harness.restore();
  }
});

test('follows the size and the parent of the game canvas', async () => {
  const harness = installHarness();
  try {
    const { presenter, device, overlay } = await startShown(harness);
    const writes = overlay.sizeWrites;
    presenter.present();
    assert.equal(overlay.sizeWrites, writes, 'an unchanged size is not written, because that clears the canvas');

    harness.source.width = 1280;
    harness.source.height = 720;
    presenter.present();
    assert.deepEqual([overlay.width, overlay.height], [1280, 720]);
    assert.deepEqual(device.copies.at(-1)?.size, { width: 1280, height: 720 });

    const film = new FakeParent();
    film.adopt(harness.source);
    presenter.present();
    assert.deepEqual(film.nodes, [harness.source, overlay]);
    assert.deepEqual(harness.app.nodes, [harness.hud]);

    const copies = device.copies.length;
    harness.source.width = 0;
    presenter.present();
    assert.equal(device.copies.length, copies, 'an empty canvas cannot be copied');
    assert.equal(presenter.active, false);
    harness.source.width = 1280;
    presenter.present();
    assert.equal(presenter.active, true);
    presenter.dispose();
  } finally {
    harness.restore();
  }
});

test('a lost WebGL context uncovers the game canvas until the next frame after it is restored', async () => {
  const harness = installHarness();
  try {
    const { presenter, device, overlay } = await startShown(harness);
    const copies = device.copies.length;
    harness.log.contextLost = true;
    harness.source.dispatchEvent(new Event('webglcontextlost'));
    assert.equal(presenter.active, false);
    assert.equal(overlay.parentNode, null);
    presenter.present();
    assert.equal(device.copies.length, copies);

    harness.log.contextLost = false;
    presenter.present();
    assert.equal(presenter.active, true);
    assert.equal(harness.source.nextSibling, overlay);
    assert.equal(harness.log.losses, 0);
    presenter.dispose();
  } finally {
    harness.restore();
  }
});

test('any GPU failure falls back to the WebGL canvas and reports it exactly once', async () => {
  const failures: Array<[string, (device: FakeDevice, presenter: HdrPresenter) => void]> = [
    ['lost device', (device) => device.lose({ reason: 'unknown' })],
    ['uncaptured error', (device) => device.dispatchEvent(new Event('uncapturederror'))],
    [
      'copy that throws',
      (device, presenter) => {
        device.copyError = new Error('OperationError');
        presenter.present();
      },
    ],
  ];
  for (const [name, breakIt] of failures) {
    const harness = installHarness();
    try {
      const { presenter, device } = await startShown(harness);
      breakIt(device, presenter);
      await settle();
      const copies = device.copies.length;
      device.dispatchEvent(new Event('uncapturederror'));
      presenter.present();
      presenter.dispose();
      await settle();
      assert.equal(harness.log.losses, 1, name);
      assert.equal(presenter.active, false, name);
      assert.equal(device.copies.length, copies, name);
      assert.equal(device.destroyed, 1, name);
      assert.deepEqual(harness.app.nodes, [harness.source, harness.hud], name);
    } finally {
      harness.restore();
    }
  }
});

test('dispose frees the device once, reports no loss and lets a new presenter start', async () => {
  const harness = installHarness();
  try {
    for (let round = 1; round <= 3; round++) {
      const { presenter, device } = await startShown(harness);
      presenter.dispose();
      presenter.dispose();
      presenter.present();
      await settle();
      assert.equal(device.destroyed, 1);
      assert.equal(device.copies.length, 2);
      assert.equal(harness.log.unconfigured, round);
      assert.equal(presenter.active, false);
      assert.deepEqual(harness.app.nodes, [harness.source, harness.hud]);
    }
    assert.equal(harness.log.losses, 0);
  } finally {
    harness.restore();
  }
});
