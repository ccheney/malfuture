import { uiSources } from './uiSource.js';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'vitest';
import { positionAnchoredFallback } from '../src/ui/popoverHelpers.js';
import {
  applyUiScaleToDocument,
  computeUiScale,
  housingRoom,
  getActiveUiScale,
  UI_AUTO_SCALE_MAX,
  UI_AUTO_SCALE_MIN,
  UI_EFFECTIVE_SCALE_MAX,
  UI_EFFECTIVE_SCALE_MIN,
} from '../src/ui/uiScale.js';

const ROOT = path.resolve(import.meta.dirname, '..');

test('computeUiScale scales smoothly from 960x600 min desktop to 1440x900 baseline and caps at 1.25x on 1440p/4K', () => {
  const minDesk = computeUiScale(960, 600, 1);
  assert.equal(minDesk.autoScale, UI_AUTO_SCALE_MIN);
  assert.equal(minDesk.effectiveScale, UI_AUTO_SCALE_MIN);
  assert.equal(minDesk.compactWidth, false);
  assert.equal(minDesk.compactHeight, false);

  const laptop720 = computeUiScale(1280, 720, 1);
  assert.equal(laptop720.autoScale, 0.8);
  assert.equal(laptop720.effectiveScale, 0.8);
  assert.equal(laptop720.virtualWidth, 1600);
  assert.equal(laptop720.virtualHeight, 900);
  assert.equal(laptop720.compactWidth, false);
  assert.equal(laptop720.compactHeight, false);

  const baseline = computeUiScale(1440, 900, 1);
  assert.equal(baseline.autoScale, 1);
  assert.equal(baseline.effectiveScale, 1);
  assert.equal(baseline.virtualWidth, 1440);
  assert.equal(baseline.virtualHeight, 900);

  const fhd = computeUiScale(1920, 1080, 1);
  assert.equal(fhd.autoScale, 1.2);
  assert.equal(fhd.effectiveScale, 1.2);
  assert.equal(fhd.virtualWidth, 1600);
  assert.equal(fhd.virtualHeight, 900);

  const qhd = computeUiScale(2560, 1440, 1);
  const uhd = computeUiScale(3840, 2160, 1);
  assert.equal(qhd.autoScale, UI_AUTO_SCALE_MAX);
  assert.equal(uhd.autoScale, UI_AUTO_SCALE_MAX);
  assert.equal(uhd.effectiveScale, UI_AUTO_SCALE_MAX);
});

test('computeUiScale combines Settings HUD Scale multiplier (0.75-1.15) with auto-scale and flags compact virtual space', () => {
  const zoomedBaseline = computeUiScale(1440, 900, 1.15);
  assert.equal(zoomedBaseline.autoScale, 1);
  assert.equal(zoomedBaseline.userScale, 1.15);
  assert.equal(zoomedBaseline.effectiveScale, 1.15);
  assert.equal(zoomedBaseline.compactWidth, true);
  assert.equal(zoomedBaseline.compactHeight, true);

  const zoomedMin = computeUiScale(960, 600, 0.9);
  assert.equal(zoomedMin.effectiveScale, 0.603);
  assert.equal(computeUiScale(960, 600, 0.75).effectiveScale, 0.503);
  assert.equal(computeUiScale(960, 600, 0.25).userScale, 0.75);
  assert.ok(computeUiScale(960, 600, 0.75).effectiveScale >= UI_EFFECTIVE_SCALE_MIN);
  assert.equal(computeUiScale(1440, 900, 0.75).effectiveScale, 0.75);

  const zoomedMax = computeUiScale(3840, 2160, 1.15);
  assert.equal(zoomedMax.effectiveScale, UI_EFFECTIVE_SCALE_MAX);

  // Mobile spectate-bypass keeps 1.0 auto scale on narrow viewports so touch targets stay usable.
  const mobileSpectate = computeUiScale(390, 844, 1, { spectateBypass: true });
  assert.equal(mobileSpectate.autoScale, 1);
  assert.equal(mobileSpectate.effectiveScale, 1);
});

test('applyUiScaleToDocument writes CSS custom properties and data-ui-* attributes cleanly', () => {
  const props = new Map<string, string>();
  const dataset: Record<string, string> = {};
  const fakeDoc = {
    documentElement: {
      classList: { contains: () => false },
      style: {
        setProperty: (k: string, v: string) => props.set(k, v),
        getPropertyValue: (k: string) => props.get(k) || '',
      },
      dataset,
    },
  } as unknown as Document;

  const m = applyUiScaleToDocument(fakeDoc, 1280, 720, 1);
  assert.equal(m.effectiveScale, 0.8);
  assert.equal(props.get('--ui-viewport-scale'), '0.8');
  assert.equal(props.get('--user-hud-scale'), '1');
  assert.equal(props.get('--hud-scale'), '0.8');
  assert.equal(props.get('--ui-vw'), '1600px');
  assert.equal(props.get('--ui-vh'), '900px');
  assert.equal(dataset.uiAutoScale, 'true');
  assert.equal(dataset.uiCompactW, 'false');
  assert.equal(dataset.uiCompactH, 'false');
  assert.equal(getActiveUiScale(fakeDoc), 0.8);
});

test('positionAnchoredFallback converts viewport coordinates back through popover CSS zoom', () => {
  const origWindow = globalThis.window;
  const origElement = globalThis.Element;
  const origGetComputedStyle = globalThis.getComputedStyle;
  class FakeEl {}
  try {
    (globalThis as Record<string, unknown>).window = { innerWidth: 1280, innerHeight: 720 };
    (globalThis as Record<string, unknown>).Element = FakeEl;
    (globalThis as Record<string, unknown>).getComputedStyle = () => ({ zoom: '0.8', width: '200px', height: '100px' });

    const trigger = {
      getBoundingClientRect: () => ({ left: 400, right: 480, top: 20, bottom: 52, width: 80, height: 32 }),
    } as unknown as HTMLElement;
    const pop = Object.assign(new FakeEl(), {
      offsetWidth: 200,
      offsetHeight: 100,
      dataset: {} as Record<string, string>,
      style: {} as Record<string, string>,
      getBoundingClientRect: () => ({ left: 0, right: 160, top: 0, bottom: 80, width: 160, height: 80 }),
    }) as unknown as HTMLElement;

    const pos = positionAnchoredFallback(trigger, pop, { placement: 'bottom-start', gap: 8 });
    assert.ok(pos);
    // Viewport position: left = 400, top = 52 + 8 = 60 -> divided by 0.8 zoom -> 500px, 75px in local CSS px.
    assert.equal(pos.left, 400);
    assert.equal(pos.top, 60);
    assert.equal(pop.style.left, '500px');
    assert.equal(pop.style.top, '75px');
  } finally {
    (globalThis as Record<string, unknown>).window = origWindow;
    (globalThis as Record<string, unknown>).Element = origElement;
    (globalThis as Record<string, unknown>).getComputedStyle = origGetComputedStyle;
  }
});

test('Mobile desktop-redirect gate hides #lobby-stage, stacks above it, and suspends/restores open modals cleanly', () => {
  const responsive = fs.readFileSync(path.join(ROOT, 'styles/hud/responsive.css'), 'utf8');
  assert.match(responsive, /html:not\(\.spectate-bypass\) #lobby-stage,/);
  assert.match(
    responsive,
    /html:not\(\.spectate-bypass\) \.mobile-gate \{\s*position: fixed;\s*inset: 0;\s*z-index: var\(--z-modal\);/
  );

  const mainSrc = fs.readFileSync(path.join(ROOT, 'src/app/mount.ts'), 'utf8');
  assert.match(mainSrc, /suspendOpenModalsForGate/);
  assert.match(mainSrc, /restoreSuspendedModal/);
  assert.match(mainSrc, /d\.dataset\.gateSuspended = 'true'/);

  const dialogsSrc = uiSources('dialogs');
  assert.match(dialogsSrc, /dialog\.dataset\?\.gateSuspended === 'true'/);
});

test('the bar beside a camera housing drops the track title, then the icons, as the HUD grows', () => {
  const room = (width: number, height: number, userScale: number) =>
    housingRoom(width, 185, computeUiScale(width, height, userScale).effectiveScale);
  // The default size on every MacBook with a housing keeps the icons
  for (const [w, h] of [
    [1470, 956],
    [1512, 982],
    [1710, 1112],
    [1728, 1117],
  ]) {
    assert.equal(room(w, h, 1), 'snug', `${w}x${h}`);
  }
  assert.equal(room(1728, 1117, 0.75), 'wide');
  assert.equal(room(1728, 1117, 1.15), 'tight');
});
