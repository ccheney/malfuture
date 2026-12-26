import type { PhoneCard } from '../ui/phoneCard.js';

/** Gets the game onto the page over a connection that drops or goes silent, and through a release while it loads. */

export interface PageFiles {
  /** The main script and all it imports, each after the ones it imports itself. */
  scripts: string[];
  style: string;
  buildId: string;
}

interface PageLoader {
  /** The main script has arrived and runs. */
  started: boolean;
  /**
   * Something did not arrive. Resolves when it is time to ask for it again: with true once the server answers, or
   * with false after a while without an answer, for a visitor whose browser or network blocks the question itself.
   */
  lineBack: () => Promise<boolean>;
}

type LoadingPage = { pageLoader?: PageLoader; phoneCard?: PhoneCard };

/**
 * Runs in the page's head, before any file of the game has arrived, so it must not use anything outside itself.
 *
 * A file that fails is asked for again at the same address. Another address would be another file to the browser:
 * the main script would download twice and the game could start twice. The scripts are added one by one, because
 * Safari never forgives a script whose import failed. They still download together: each gets a preload link. Nothing here waits for those links, because in Firefox one that failed keeps failing.
 */
export function loadPage({ scripts, style, buildId }: PageFiles): void {
  const versionUrl = new URL('version.json', location.href);
  const loader: PageLoader = ((globalThis as LoadingPage).pageLoader = { started: false, lineBack });
  let outage: Promise<boolean> | undefined;
  let pause = 250;
  let hide: ReturnType<typeof setTimeout> | undefined;
  /** Stands in for the styles. Without them the page is a heap of every text in the game. */
  let bare: HTMLStyleElement | undefined;

  /** Until the start button is there, or the lobby of a visitor who does not get one. */
  const loading = () =>
    !loader.started ||
    (document.body.classList.contains('is-booting') && Boolean(document.getElementById('boot-start-wrap')?.hidden));
  const tell = (lost: boolean) => {
    const [message, stage] = ['boot-reconnect', 'boot-stage-text'].map((id) => document.getElementById(id));
    if (message) message.hidden = !lost;
    if (stage) stage.hidden = lost;
  };
  const askVersion = async (limitMs: number): Promise<string> => {
    const answer = await fetch(versionUrl, { cache: 'no-store', signal: AbortSignal.timeout(limitMs) });
    return ((await answer.json()) as { buildId: string }).buildId;
  };
  /**
   * Get a whole new page, at most once for each release, and only while there is no game to lose. At most three
   * times in all: during a release, two servers can disagree about which one is the newest.
   */
  const renew = (release: string): boolean => {
    const renewals: string[] = history.state?.renewals ?? [];
    if (!loading() || renewals.includes(release) || renewals.length >= 3) return false;
    history.replaceState({ ...history.state, renewals: [...renewals, release] }, '');
    location.reload();
    return true;
  };
  async function waitForLine(): Promise<boolean> {
    clearTimeout(hide);
    // One failed try is over before anybody could read about it, unless the page is empty meanwhile.
    if (pause > 250 || bare) tell(true);
    // More than once, because the page may not have got to the message yet.
    const saying = setInterval(() => tell(true), 1000);
    let answered = false;
    for (let left = 3; left && !answered; left--) {
      pause = Math.min(pause * 2, 8000);
      await new Promise((resolve) => {
        const once = new AbortController();
        let timer: ReturnType<typeof setTimeout>;
        const resume = () => {
          clearTimeout(timer);
          once.abort();
          resolve(undefined);
        };
        timer = setTimeout(resume, pause);
        addEventListener('online', resume, { once: true, signal: once.signal });
      });
      try {
        const current = await askVersion(10_000);
        answered = true;
        // The files of an old release are gone from the server.
        if (current !== buildId) renew(current);
      } catch {
        // Still out of reach.
      }
    }
    clearInterval(saying);
    outage = undefined;
    // Stays a little longer, so that it does not flicker while the next try fails too.
    hide = setTimeout(() => bare || tell(false), 1000);
    return answered;
  }
  function lineBack(): Promise<boolean> {
    return (outage ??= waitForLine());
  }

  const styleLink = () => document.querySelector<HTMLLinkElement>(`link[href="${style}"]`);
  let styleArrived = false;
  let styleTries = 5;
  let endStyle = () => {};
  const retryStyle = async () => {
    const link = styleLink();
    if (!link) return;
    link.remove();
    if (!bare) {
      bare = document.createElement('style');
      bare.textContent =
        'html{background:#0d141f}body{visibility:hidden;overflow:hidden}#mobile-gate{display:none}' +
        '#boot-reconnect{visibility:visible;position:fixed;inset:45% 0 auto;text-align:center;color:#dce8f5;font:16px system-ui}';
      document.head.append(bare);
    }
    const answered = await lineBack();
    document.head.append(link.cloneNode());
    // Something keeps this visitor's browser from the styles alone. The game starts without, as any page would.
    if (answered && !--styleTries) endStyle();
  };
  const styled = new Promise<void>((resolve) => {
    const listeners = new AbortController();
    endStyle = () => {
      listeners.abort();
      styleArrived = true;
      pause = 250;
      bare?.remove();
      bare = undefined;
      if (!outage) tell(false);
      resolve();
    };
    const hear = ({ type, target }: Event) => {
      if (styleArrived || target !== styleLink()) return;
      if (type === 'error') void retryStyle();
      else endStyle();
    };
    document.addEventListener('load', hear, { capture: true, signal: listeners.signal });
    document.addEventListener('error', hear, { capture: true, signal: listeners.signal });
  });

  const run = (address: string) =>
    new Promise<boolean>((resolve) => {
      const script = Object.assign(document.createElement('script'), { type: 'module', crossOrigin: '', src: address });
      script.onload = () => resolve(true);
      script.onerror = () => {
        script.remove();
        resolve(false);
      };
      document.head.append(script);
    });
  const parsed = new Promise((resolve) => document.addEventListener('DOMContentLoaded', resolve, { once: true }));
  let wanted = false;
  const loadGame = async () => {
    wanted = true;
    for (const href of scripts) {
      document.head.append(
        Object.assign(document.createElement('link'), { rel: 'modulepreload', crossOrigin: '', href })
      );
    }
    for (const address of scripts) {
      const isMain = address === scripts.at(-1);
      if (isMain) {
        await Promise.all([parsed, styled]);
        // The page itself was cut off: its last element is not there.
        if (!document.querySelector('body > noscript')) {
          await lineBack();
          if (renew(buildId)) return;
          // This is the page the visitor gets. Some browser extensions remove that element.
        }
      }
      while (!(await run(address))) await lineBack();
      loader.started = isMain;
      pause = 250;
    }
  };
  // A phone gets the card alone, and none of the game (see `phoneCard.ts`).
  void (globalThis as LoadingPage).phoneCard!.wanted.then(loadGame).catch(() => run(scripts.at(-1)!));

  // A connection can also go silent without closing. Asking for something makes the browser notice and give it up.
  let elements = 0;
  const watch = async () => {
    if (outage || (styleArrived && !wanted)) return;
    try {
      // On a slow line full of the game's files an answer can take many seconds. The next question does not wait
      // for it, because browsers give a dead connection up only when they have something new to send.
      await askVersion(30_000);
      // The page itself was cut off, and the browser waits for the rest without a word.
      const before = elements;
      elements = document.getElementsByTagName('*').length;
      if (styleArrived && document.readyState === 'loading' && elements === before) renew(buildId);
      if (!styleArrived) elements = 0;
    } catch {
      if (outage) return;
      // The browser shows nothing while it waits for the styles, not even the message.
      if (styleArrived) void lineBack();
      else void retryStyle();
    }
  };
  const watching = setInterval(() => (loading() ? void watch() : clearInterval(watching)), 10_000);
}

/** The script for the page's head. */
export const pageLoaderScript = (files: PageFiles): string => `(${loadPage})(${JSON.stringify(files)})`;

/**
 * Load something the page needs later, again and again. Gives up when the server answers but the load still fails
 * `tries` times, or after four times as many without an answer. The dev server's page has no loader and tries once.
 */
export async function keepTrying<T>(load: () => Promise<T>, tries = 8): Promise<T> {
  const { pageLoader } = globalThis as LoadingPage;
  for (let left = tries; ;) {
    try {
      return await load();
    } catch (error) {
      if (!pageLoader || left <= 1) throw error;
      // Without an answer it may be the line, so there are more of those tries.
      left -= (await pageLoader.lineBack()) ? 1 : 0.25;
    }
  }
}
