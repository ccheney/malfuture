/**
 * Dev-only phase-review screenshot helpers (Issue #37).
 * Only invoked behind `if (import.meta.env.DEV)` in `src/main.ts` so Vite strips
 * all review URL hooks and fog-of-war bypasses from production builds.
 */

import { clamp } from '../engine/math.js';
import type { RTSCamera } from '../engine/camera.js';
import { REVIEW_NIGHT_TIME_OF_DAY, normalizeTimeOfDay, type ReviewPose } from './reviewPoses.js';

export interface ReviewUrlOptions {
  enabled: boolean;
  mapId: string;
  seed?: number;
  timeOfDay: number;
  pose?: string;
  hideHud: boolean;
}

export interface ReviewLoadMapOptions {
  mapId: string;
  seed?: number;
  timeOfDay?: number;
  hideHud?: boolean;
}

export interface ReviewDebugApi {
  getPresetMapIds: () => string[];
  getPoses: () => ReviewPose[];
  loadMap: (opts: ReviewLoadMapOptions) => ReviewPose[];
  applyPose: (poseOrId: string | number | ReviewPose) => ReviewPose | null;
  exit: () => void;
}

const REVIEW_HUD_STYLE_ID = 'dev-review-hud-style';
const DEG2RAD = Math.PI / 180;

export function parseReviewUrlParams(search: string): ReviewUrlOptions | null {
  try {
    const sp = new URLSearchParams(search);
    const flag = sp.get('review');
    if (flag !== '1' && flag !== 'true') return null;

    const mapId = sp.get('map') || 'rustbasin';
    const rawSeed = sp.get('seed');
    const parsedSeed = rawSeed !== null && rawSeed !== '' ? Number(rawSeed) : undefined;
    const seed = parsedSeed !== undefined && Number.isFinite(parsedSeed) ? parsedSeed >>> 0 : undefined;

    const rawTod = sp.get('tod') ?? sp.get('timeOfDay');
    const parsedTod = rawTod !== null && rawTod !== '' ? Number(rawTod) : REVIEW_NIGHT_TIME_OF_DAY;
    const timeOfDay = normalizeTimeOfDay(parsedTod);

    const pose = sp.get('pose') || undefined;
    const hideHud = sp.get('hud') !== '1';
    return {
      enabled: true,
      mapId,
      seed,
      timeOfDay,
      pose,
      hideHud,
    };
  } catch {
    return null;
  }
}

export function applyReviewPoseToCamera(
  camera: RTSCamera,
  pose: ReviewPose,
  renderer?: { _shadowDirty?: boolean } | null
): void {
  const x = clamp(pose.x, camera.worldMin, camera.worldMax);
  const z = clamp(pose.z, camera.worldMin, camera.worldMax);
  const h = clamp(pose.height, camera.minHeight, camera.maxHeight);
  const yawRad = pose.yawDeg * DEG2RAD;

  camera.targetX = x;
  camera.goalTargetX = x;
  camera.targetZ = z;
  camera.goalTargetZ = z;
  camera.height = h;
  camera.goalHeight = h;
  camera.yaw = yawRad;
  camera.goalYaw = yawRad;
  camera.updateMatrices();
  if (renderer) {
    renderer._shadowDirty = true;
  }
}

export function setReviewHudHidden(hidden: boolean): void {
  if (typeof document === 'undefined') return;
  const existing = document.getElementById(REVIEW_HUD_STYLE_ID);
  if (!hidden) {
    existing?.remove();
    return;
  }
  if (existing) return;
  const style = document.createElement('style');
  style.id = REVIEW_HUD_STYLE_ID;
  style.textContent = `
    #app > :not(#game-canvas, .hdr-canvas),
    #boot-splash,
    dialog {
      display: none !important;
      visibility: hidden !important;
      opacity: 0 !important;
    }
  `;
  document.head?.appendChild(style);
}
