import type { Camera } from '../engine/camera.js';
import { resolveAssetUrl } from '../engine/assetUrl.js';
import { createCampaignLiveAudioPlayer, type CampaignAudioVolumes } from '../engine/campaign/liveAudioBridge.js';
import { framePentad, pentadCity, pentadShot, platformShot, type LandingPose } from '../engine/render/pentadCamera.js';
import { stagePentadTraffic } from '../engine/render/pentadTraffic.js';
import { clamp, WORLD_SIZE } from '../engine/math.js';
import type { ComicRenderer } from '../engine/renderer.js';
import { setPentadLift } from '../engine/render/pentadLift.js';
import type { RenderMapLike } from '../engine/render/programsAndBuffers.js';
import { LEGENDS } from '../game/legendRoster.js';
import type { BroadcastRecording } from '../game/campaign/broadcasts/recordings.js';
import type { CampaignCommandId } from '../game/campaign/types.js';
import { createCampaignStoryStage } from './campaignStoryStage.js';
import { CampaignSpeechClock } from './campaignSpeechClock.js';
import { portrait } from './legendHud.js';

const socket = 10800;
const end = socket + 20000;
const clips: (BroadcastRecording & { command?: CampaignCommandId })[] = [];
function clip(id: CampaignCommandId | 'arrival' | 'ascent', duration: number, ...lines: [number, string][]) {
  const command = id === 'arrival' || id === 'ascent' ? undefined : id;
  clips.push({
    id: 'pentad-' + id,
    path: './assets/sfx/voices/en/campaign/pentad/' + id + '.mp3',
    durationMs: id === 'ascent' ? end : duration + 230,
    command,
    chimeAtMs: 0,
    knockAtMs: 0,
    cues: lines.map(([startMs, text], i) => ({
      startMs,
      endMs: lines[i + 1]?.[0] ?? duration,
      text,
      speaker: command ? LEGENDS[command].name : '',
    })),
  });
}
clip(
  'arrival',
  9492,
  [0, 'The first freight train out of Blackout carried the hospital Core to Pentad.'],
  [4849, 'By the time it pulled in, five armies were waiting on the platform.']
);
clip('ironbloom', 4438, [0, 'Pell, call your runners off. We need that Core to keep the foundry hot.']);
clip('glassbone', 4028, [0, 'You lent us the case, Forty-Seven. That doesn’t make the Core yours.']);
clip('chitin', 4715, [0, 'Wait. I can hear three more under the street. I need one for the nursery.']);
clip('rustborn', 5472, [0, 'Four Cores. Five districts. Which one of us is supposed to sit in the dark?']);
clip(
  'aurelia',
  6935,
  [0, 'I had all five signatures on a sharing agreement.'],
  [3100, 'Someone just cut the power to my office. Send in the guard.']
);
clip(
  'ascent',
  17176,
  [0, 'When the fighting reached the station, the night engineer had orders to lift the hospital.'],
  [5835, 'Her son lived across the street.'],
  [8153, 'She moved the boundary out to the ring road,'],
  [10800, 'put the Core in its socket, and took the whole city up with her.'],
  [15106, 'All five armies went too.']
);
const total = clips.reduce((sum, c) => sum + c.durationMs, 0);
const beforeLift = total - end;

export interface PentadOpeningOptions {
  renderer: Pick<ComicRenderer, 'setIntroDayGrade' | 'setIntroPowerWave' | 'clearIntroPowerWave'>;
  map: RenderMapLike;
  camera: Camera;
  home: LandingPose;
  reducedMotion: boolean;
  volumes: CampaignAudioVolumes;
  complete(skipped: boolean): void;
}

export function openPentad(options: PentadOpeningOptions) {
  const { camera, home, renderer, reducedMotion, volumes } = options;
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
    stage.setTitle(index === clips.length - 1 ? 'Pentad Concourse' : 'The Fifth Claim');
    circuit.hidden = !track.command;
    for (const station of stations) station.badge.classList.toggle('active', station.command === track.command);
    stage.root.style.setProperty('--cb-accent', track.command ? LEGENDS[track.command].color : 'var(--voltaic)');
    audio.playBroadcastBeat({ id: track.id, speechPath: track.path, audioCueIds: [] });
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
    stage.pause.textContent = paused ? 'RESUME' : 'PAUSE';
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
      if (launched && ascent && !ascent.paused && !ascent.ended && position >= 17176) {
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
