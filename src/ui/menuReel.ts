import { resolveAssetUrl } from '../engine/assetUrl.js';
import { t } from '../i18n/format.js';
import { isLocalDesktopOrigin } from '../net/tauriRuntime.js';
import { uiById, uiQueryAll } from './deferredDom.js';
import { PHONE_CARD_QUERY } from './phoneCard.js';

const PAUSE_KEY = 'malfuture.menuReelPaused';
const AV1_TYPE = 'video/mp4; codecs="av01.0.08M.08"';
type Connection = { saveData?: boolean; effectiveType?: string; downlink?: number };

export function reelSource(connection: Connection | undefined, width: number, efficientAv1: boolean): string | null {
  const { saveData, effectiveType, downlink } = connection ?? {};
  if (saveData || effectiveType === 'slow-2g' || effectiveType === '2g') return null;
  const small = width <= 1100 || effectiveType === '3g' || (downlink && downlink < 5);
  return `./assets/lobby-bg/frontline${small ? '-small' : ''}${efficientAv1 ? '-av1' : ''}.mp4`;
}

/** One player follows the visitor from the start prompt into Home. The original
 * artwork stays underneath until playback actually starts, even on a slow load. */
export function installMenuReel(signal: AbortSignal, deferAudioPreloads: (defer: boolean) => void): void {
  const splash = document.getElementById('boot-splash');
  const backdrop = splash?.querySelector('.boot-bg-wrap');
  const topbar = splash?.querySelector('.boot-topbar-right');
  const start = document.getElementById('boot-start-wrap');
  const lobby = document.querySelector<HTMLDialogElement>('#skirmish-dialog');
  const menu = document.getElementById('front-menu');
  const home = document.getElementById('front-home');
  const controls = document.getElementById('front-menu-top-chrome');
  const toggle = document.getElementById('menu-reel-toggle');
  if (!splash || !backdrop || !topbar || !start || !lobby || !menu || !home || !controls || !toggle) return;

  const video = document.createElement('video');
  const h264 = video.canPlayType('video/mp4; codecs="avc1.64001F"');
  const av1 = video.canPlayType(AV1_TYPE);
  if (!h264 && !av1) return;
  video.className = 'menu-reel';
  video.setAttribute('aria-hidden', 'true');
  video.muted = video.defaultMuted = video.loop = video.playsInline = true;
  video.disablePictureInPicture = true;
  video.disableRemotePlayback = true;
  video.preload = 'auto';

  // Probe during boot without holding up the menu or switching streams mid-shot.
  let efficientAv1 = !h264;
  if (h264 && av1 && navigator.mediaCapabilities?.decodingInfo) {
    void navigator.mediaCapabilities
      .decodingInfo({
        type: 'file',
        video: { contentType: AV1_TYPE, width: 1920, height: 1080, bitrate: 490000, framerate: 30 },
      })
      .then(({ supported, smooth, powerEfficient }) => {
        if (!video.src) efficientAv1 = supported && smooth && powerEfficient;
      })
      .catch(() => {
        /* H.264 remains the default. */
      });
  }

  const connection = (navigator as Navigator & { connection?: Connection & EventTarget }).connection;
  const phone = window.matchMedia(PHONE_CARD_QUERY);
  const resume = uiById('btn-resume-skirmish');
  const dialogs = uiQueryAll<HTMLDialogElement>('dialog').filter((el) => el !== lobby);
  let paused = false;
  let blocked = false;
  let failed = false;
  try {
    paused = localStorage.getItem(PAUSE_KEY) === '1';
  } catch {
    // Playback controls also work with storage disabled.
  }

  let currentSource: string | null = null;
  let localRequest: AbortController | undefined;
  let buffering = false;
  let streaming = false;
  const release = () => {
    if (!currentSource) return;
    currentSource = null;
    streaming = buffering = false;
    localRequest?.abort();
    localRequest = undefined;
    if (video.src.startsWith('blob:')) URL.revokeObjectURL(video.src);
    video.pause();
    video.classList.remove('has-frame');
    video.removeAttribute('src');
    video.load();
    video.remove();
  };
  const updateControl = () => {
    const stopped = paused || blocked;
    const label = stopped ? 'html.splash.playReel' : 'html.splash.pauseReel';
    toggle.dataset.i18nAria = label;
    toggle.title = t(label);
    toggle.setAttribute('aria-label', toggle.title);
    toggle.classList.toggle('is-paused', stopped);
  };

  const sync = () => {
    const landing = !splash.hidden && !start.hidden;
    const onHome =
      lobby.open &&
      lobby.dataset.frontView === 'menu' &&
      !home.hidden &&
      !menu.hidden &&
      menu.dataset.campaignOpen !== 'true' &&
      resume?.hidden !== false;
    const source = reelSource(connection, window.innerWidth, efficientAv1);
    if (
      !source ||
      failed ||
      document.documentElement.dataset.reducedMotion === 'true' ||
      (!landing && !document.body.classList.contains('in-lobby'))
    ) {
      toggle.hidden = true;
      release();
      deferAudioPreloads(false);
      return;
    }

    toggle.hidden = !landing && !onHome;
    if (toggle.hidden || document.hidden || phone.matches || dialogs.some((d) => d.open)) {
      video.pause();
      deferAudioPreloads(false);
      return;
    }

    const bar = landing ? topbar : controls;
    if (toggle.parentElement !== bar) bar.prepend(toggle);
    const host = landing ? backdrop : home;
    if (video.parentElement !== host && (currentSource || !paused)) host.append(video);
    if (paused || blocked) {
      video.pause();
      deferAudioPreloads(false);
      return;
    }
    if (!currentSource) {
      currentSource = source;
      const resolvedUrl = resolveAssetUrl(currentSource);
      if (isLocalDesktopOrigin(resolvedUrl)) {
        localRequest = new AbortController();
        void loadBundled(resolvedUrl, localRequest.signal);
        return;
      }
      streaming = buffering = true;
      video.src = resolvedUrl;
    }
    deferAudioPreloads(streaming);
    if (!buffering && video.src && video.paused) {
      void video.play().catch((error: DOMException) => {
        if (error.name !== 'NotAllowedError' || signal.aborted || failed) return;
        // Some browsers need a gesture even for a silent, inline video.
        blocked = true;
        deferAudioPreloads(false);
        updateControl();
      });
    }
  };

  function onError() {
    if (h264 && currentSource?.endsWith('-av1.mp4')) efficientAv1 = false;
    else failed = true;
    release();
    sync();
  }

  // Tauri serves a bundled asset in full. WebKit expects byte ranges for video,
  // so give it a seekable blob on desktop. HTTP playback stays progressive.
  async function loadBundled(resolvedUrl: string, request: AbortSignal) {
    try {
      const response = await fetch(resolvedUrl, { signal: request });
      if (!response.ok) throw new Error('Missing menu reel');
      const blob = await response.blob();
      if (request.aborted) return;
      video.src = URL.createObjectURL(blob.slice(0, blob.size, 'video/mp4'));
      sync();
    } catch {
      if (!request.aborted) onError();
    }
  }

  // Music and the opening shot share the connection. A browser may report
  // canplaythrough on the very first frame, before it knows the real bitrate.
  function checkBuffer(event: Event) {
    if (!streaming) return;
    const end = video.buffered.length ? video.buffered.end(video.buffered.length - 1) : 0;
    if (end >= video.duration - 0.05) {
      streaming = false;
      deferAudioPreloads(false);
    }
    // Browsers that cap preloading need play() to continue fetching.
    const slow = connection?.effectiveType === '3g' || (connection?.downlink && connection.downlink < 2);
    if (buffering && (end >= (slow ? 8 : 1.5) || event.type === 'suspend')) {
      buffering = false;
      sync();
    }
  }
  for (const event of ['progress', 'canplaythrough', 'suspend']) {
    video.addEventListener(event, checkBuffer, { signal });
  }
  video.addEventListener('playing', () => video.classList.add('has-frame'), { signal });
  video.addEventListener('error', onError, { signal });
  toggle.addEventListener(
    'click',
    () => {
      paused = !paused && !blocked;
      blocked = false;
      try {
        localStorage.setItem(PAUSE_KEY, paused ? '1' : '0');
      } catch {
        // Keep the choice for this session.
      }
      updateControl();
      sync();
    },
    { signal }
  );

  // Watch only the view switches. No polling or work on the game frame loop.
  const observer = new MutationObserver(sync);
  const watch = (node: Element, ...attributeFilter: string[]) => observer.observe(node, { attributeFilter });
  watch(document.documentElement, 'data-reduced-motion');
  watch(document.body, 'class');
  watch(menu, 'hidden', 'data-campaign-open');
  watch(lobby, 'open', 'data-front-view');
  for (const node of [splash, start, home, resume]) if (node) watch(node, 'hidden');
  for (const dialog of dialogs) watch(dialog, 'open');
  document.addEventListener('visibilitychange', sync, { signal });
  connection?.addEventListener?.('change', sync, { signal });
  phone.addEventListener('change', sync, { signal });
  signal.addEventListener(
    'abort',
    () => {
      observer.disconnect();
      toggle.hidden = true;
      release();
    },
    { once: true }
  );
  updateControl();
  sync();
}
