import type { Camera } from '../../src/engine/camera.js';
import { resolveAssetUrl } from '../../src/engine/assetUrl.js';
import { createCampaignLiveAudioPlayer, type CampaignAudioVolumes } from '../../src/engine/campaign/liveAudioBridge.js';
import {
  framePentad,
  pentadCity,
  pentadShot,
  platformShot,
  type LandingPose,
} from '../../src/engine/render/pentadCamera.js';
import { stagePentadTraffic } from '../../src/engine/render/pentadTraffic.js';
import { clamp, WORLD_SIZE } from '../../src/engine/math.js';
import type { ComicRenderer } from '../../src/engine/renderer.js';
import { setPentadLift } from '../../src/engine/render/pentadLift.js';
import type { RenderMapLike } from '../../src/engine/render/programsAndBuffers.js';
import { LEGENDS } from '../../src/game/legendRoster.js';
import type { BroadcastRecording } from '../../src/game/campaign/broadcasts/recordings.js';
import type { CampaignCommandId } from '../../src/game/campaign/types.js';
import { createCampaignStoryStage } from '../../src/ui/campaignStoryStage.js';
import { CampaignSpeechClock } from '../../src/ui/campaignSpeechClock.js';
import { portrait } from '../../src/ui/legendHud.js';

const socket = 10800;
// The last track owns the lift. The author supplies the slate, timing and
// recordings, so the stage can run silently in a camera rehearsal.
export type StageClip = BroadcastRecording & { command?: CampaignCommandId; title?: string };

export interface PentadOpeningOptions {
  renderer: Pick<ComicRenderer, 'setIntroDayGrade' | 'setIntroPowerWave' | 'clearIntroPowerWave'>;
  map: RenderMapLike;
  camera: Camera;
  home: LandingPose;
  reducedMotion: boolean;
  volumes: CampaignAudioVolumes;
  clips: readonly StageClip[];
  complete(skipped: boolean): void;
}

export function openPentad(options: PentadOpeningOptions) {
  const { camera, home, renderer, reducedMotion, volumes, clips } = options;
  const lift = clips.at(-1);
  if (!lift || lift.durationMs < socket + 20000) throw new Error('The final shot needs 30.8 seconds for the lift.');
  const total = clips.reduce((sum, c) => sum + c.durationMs, 0);
  const beforeLift = total - lift.durationMs;
  const speechEnd = lift.cues.at(-1)?.endMs ?? 0;
  const saved = {
    minHeight: camera.minHeight,
    maxHeight: camera.maxHeight,
    far: camera.far,
    pitch: camera.pitch,
    fovRad: camera.fovRad,
    focusElevation: camera.focusElevation,
  };
  const city = pentadCity(options.map);
  const audio = createCampaignLiveAudioPlayer(volumes);
  const effect = (name: string) => {
    if (typeof Audio === 'undefined') return null;
    const el = new Audio(resolveAssetUrl('./assets/sfx/campaign/' + name + '.mp3'));
    el.preload = 'auto';
    return el;
  };
  const ascent = effect('orbital_ascent');
  const trainBed = effect('pentad_arrival');
  const gain = volumes.muted ? 0 : clamp((volumes.master ?? 1) * (volumes.sfx ?? 1), 0, 1);
  if (trainBed) trainBed.volume = gain * 0.26;
  const stage = createCampaignStoryStage(document, null, reducedMotion);
  const circuit = document.createElement('div');
  circuit.className = 'cb-pentad-circuit';
  const stations = clips.flatMap(({ command }) => {
    if (!command) return [];
    const badge = document.createElement('span');
    badge.innerHTML = portrait(command);
    badge.title = LEGENDS[command].name;
    badge.style.color = LEGENDS[command].color;
    circuit.appendChild(badge);
    return [{ badge, command }];
  });
  stage.header.appendChild(circuit);
  let clock = new CampaignSpeechClock();
  let index = 0,
    position = 0,
    offset = 0;
  let paused = false,
    suspended = false,
    disposed = false,
    launched = false;

  function draw() {
    const track = clips[index];
    const now = offset + position;
    const t = (now - beforeLift - socket) / 1000;
    const shot = pentadShot(t, camera.aspect, home, reducedMotion);
    const train = stagePentadTraffic(city, now / 1000);
    framePentad(camera, train && t < 0 ? platformShot(shot, train, now / 1000, reducedMotion, camera.aspect) : shot);
    // The lights go out with June's call. Seating the Core sends power from
    // the center of the district to the rim just before the ground breaks.
    const blackout = clamp((t + 14.5) * 2, 0, 1);
    renderer.setIntroDayGrade((0.4 + blackout * 0.42) * clamp(1 - (t - 7) / 10, 0, 1));
    renderer.setIntroPowerWave(
      WORLD_SIZE / 2,
      WORLD_SIZE / 2,
      clamp(t, 0, 3.3) * 92 - 20,
      blackout * clamp(4 - t, 0, 1)
    );
    setPentadLift(renderer, shot.lift);
    city.time = now / 1000;
    stage.draw(track, position, clock, offset, total);
    // A brief pass through the cloud deck conceals the change from the
    // public city model to the player's limited sight as the Yard appears.
    const cloud = reducedMotion ? 0 : Math.max(0, 1 - Math.abs(t - 19.4) / 0.58);
    stage.root.style.setProperty('--cloud', String(cloud * cloud));
    if (t >= 0 && ascent) {
      ascent.volume = gain * (0.45 + 0.31 * Math.min(1, Math.max(0, (t - 7.7) / 0.4)));
      if (!launched && !paused && !suspended) {
        launched = true;
        if (t < 18) void ascent.play().catch(() => {});
      }
    }
  }
  function play(part: number) {
    audio.stopBroadcast();
    trainBed?.pause();
    index = part;
    position = 0;
    offset = clips.slice(0, index).reduce((sum, c) => sum + c.durationMs, 0);
    clock = new CampaignSpeechClock();
    const track = clips[index];
    stage.setTitle(track.title ?? 'Pentad Concourse');
    circuit.hidden = !track.command;
    for (const station of stations) station.badge.classList.toggle('active', station.command === track.command);
    stage.root.style.setProperty('--cb-accent', track.command ? LEGENDS[track.command].color : 'var(--voltaic)');
    if (track.path) audio.playBroadcastBeat({ id: track.id, speechPath: track.path, audioCueIds: [] });
    else audio.stopBroadcast();
    if (index === 0 && trainBed) {
      trainBed.currentTime = 0;
      if (!suspended) void trainBed.play().catch(() => {});
    }
    draw();
  }
  function syncPause() {
    audio.setPaused(paused || suspended);
    const bed = launched ? ascent : index === 0 ? trainBed : null;
    if (paused || suspended) bed?.pause();
    else if (bed?.paused && !bed.ended) void bed.play().catch(() => {});
    stage.setPaused(paused);
  }
  function dispose() {
    if (disposed) return;
    disposed = true;
    audio.stopAll();
    trainBed?.pause();
    ascent?.pause();
    stage.unmount();
    setPentadLift(renderer, null);
    renderer.clearIntroPowerWave();
    renderer.setIntroDayGrade(0);
    Object.assign(camera, saved);
    camera.targetX = camera.goalTargetX = home.x;
    camera.targetZ = camera.goalTargetZ = home.z;
    camera.height = camera.goalHeight = home.height;
    camera.yaw = camera.goalYaw = home.yaw;
    camera.updateMatrices();
  }
  stage.pause.addEventListener('click', () => {
    paused = !paused;
    syncPause();
  });
  stage.replay.addEventListener('click', () => {
    ascent?.pause();
    if (ascent) ascent.currentTime = 0;
    paused = launched = false;
    play(0);
    syncPause();
  });
  stage.skip.addEventListener('click', () => {
    if (index === clips.length - 1) options.complete(true);
    else {
      paused = false;
      play(clips.length - 1);
      syncPause();
    }
  });
  stage.mount(document.getElementById('app') ?? document.body);
  play(0);
  return {
    dispose,
    get elapsed() {
      return (offset + position) / 1000;
    },
    duration: total / 1000,
    // Only the staged district is visible until the return to the
    // player's Yard. No team, sight or resource discoveries are borrowed.
    get scenery() {
      return offset + position < total - 600 ? city : null;
    },
    tick(dt: number, blocked: boolean) {
      if (disposed) return;
      if (blocked !== suspended) {
        suspended = blocked;
        syncPause();
      }
      if (paused || suspended) return;
      const track = clips[index];
      // The narrator falls silent before the orbital reveal. Follow the
      // ascent recording through its three strikes even on a slow GPU.
      const delta = Math.min(250, dt * 1000);
      if (launched && ascent && !ascent.paused && !ascent.ended && position >= speechEnd) {
        const sonicTime = socket + ascent.currentTime * 1000;
        position = Math.max(position + delta, sonicTime);
      } else {
        position += clock.advance(audio, position, track.durationMs, delta);
      }
      draw();
      if (position >= track.durationMs) {
        if (index + 1 < clips.length) play(index + 1);
        else options.complete(false);
      }
    },
  };
}
