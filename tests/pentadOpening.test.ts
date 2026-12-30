import { expect, it, vi } from 'vitest';
import { Camera, CAMERA_DEFAULTS } from '../src/engine/camera.js';
import { pentadLiftPose } from '../src/engine/render/pentadLift.js';
import { pentadCity, framePentad, pentadShot, platformShot } from '../src/engine/render/pentadCamera.js';
import { stagePentadTraffic } from '../src/engine/render/pentadTraffic.js';
import type { RenderMapLike } from '../src/engine/render/programsAndBuffers.js';
import { generateMap } from '../src/game/mapGen.js';
import { openPentad } from '../tools/campaign/pentadStage.js';
import { installFrontHarness } from './uiBatchHelpers.js';

const home = { x: 270, z: 300, yaw: Math.PI / 4, height: 48 };

it('stages the rail arrival independently and frames all five delegates clear of the Core beacon', () => {
  const map = generateMap('pentad_concourse') as unknown as RenderMapLike;
  const city = pentadCity(map);
  const track = JSON.stringify(map.maglevRoute);
  const departure = { ...stagePentadTraffic(city, 0) };
  const train = stagePentadTraffic(city, 9)!;
  expect(train.state).toBe('docked');
  expect(train.cars).toHaveLength(2);
  expect(train.z).toBeLessThan(departure.z!);
  expect(city.units).toHaveLength(5);
  const core = city.relics!.relics![0];
  for (const aspect of [16 / 9, 4 / 3, 2]) {
    const camera = new Camera({ aspect });
    for (let s = 10; s <= 35; s += 2) {
      framePentad(camera, platformShot(pentadShot(s - 47.26, aspect, home, false), train, s, false, aspect));
      const project = (x: number, z: number) => camera.worldToScreen(x, 1, z, aspect * 900, 900)!.x;
      for (const actor of city.units!) {
        const x = project(actor.x!, actor.z!);
        expect(x).toBeGreaterThan(30);
        expect(x).toBeLessThan(aspect * 900 - 30);
        expect(Math.abs(x - project(core.x!, core.z!))).toBeGreaterThan(45);
      }
    }
  }
  expect(stagePentadTraffic(city, 0)?.z).toBeCloseTo(departure.z!);
  expect(JSON.stringify(map.maglevRoute)).toBe(track);
  const live = { map, tick: 0, units: [] };
  expect(stagePentadTraffic(live, 0)).toBeUndefined();
  expect(live.units).toHaveLength(0);
});

it('can pause, replay or skip the launch without a sound device, then restores the RTS camera', () => {
  const harness = installFrontHarness({ bodyQuery: true });
  vi.stubGlobal('Audio', undefined);
  const renderer = { clearIntroPowerWave: vi.fn(), setIntroPowerWave: vi.fn(), setIntroDayGrade: vi.fn() };
  const camera = new Camera();
  const complete = vi.fn();
  try {
    const film = openPentad({
      camera,
      renderer,
      home,
      reducedMotion: false,
      map: { id: 'pentad_concourse' },
      volumes: {},
      clips: ['platform', 'lift'].map((id) => ({
        id,
        path: '',
        durationMs: id === 'lift' ? 30800 : 9000,
        chimeAtMs: 0,
        knockAtMs: 0,
        cues: [],
      })),
      complete,
    });
    const press = (label: string) => document.querySelector<HTMLButtonElement>('.cb-btn-' + label)!.click();
    press('skip');
    for (let i = 0; i < 95; i++) film.tick(0.25, false);
    expect(pentadLiftPose(renderer, camera.eye[1])?.progress).toBe(1);
    expect(camera.height).toBeCloseTo(577);
    const elapsed = film.elapsed;
    press('pause');
    film.tick(0.2, false);
    expect(film.elapsed).toBe(elapsed);
    press('replay');
    expect(film.elapsed).toBe(0);
    film.tick(0.2, true);
    expect(film.elapsed).toBe(0);
    press('skip');
    press('skip');
    expect(complete).toHaveBeenCalledWith(true);
    film.dispose();
    expect(camera.far).toBe(CAMERA_DEFAULTS.far);
    expect(camera.minHeight).toBe(CAMERA_DEFAULTS.minHeight);
    expect(camera.maxHeight).toBe(CAMERA_DEFAULTS.maxHeight);
    expect(camera.height).toBe(home.height);
    expect(camera.targetX).toBe(home.x);
    expect(pentadLiftPose(renderer, 577)).toBeNull();
    expect(document.querySelector('.cb-engine')).toBeNull();
  } finally {
    harness.restore();
    vi.unstubAllGlobals();
  }
});
