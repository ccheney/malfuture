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
  /** Something did not arrive. Resolves once the server answers again. */
  lineBack: () => Promise<void>;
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
  let outage: Promise<void> | undefined;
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
  const askVersion = async (): Promise<string> => {
    const answer = await fetch(versionUrl, { cache: 'no-store', signal: AbortSignal.timeout(10_000) });
    return ((await answer.json()) as { buildId: string }).buildId;
  };
  /** Get a whole new page, at most once for each release, and only while there is no game to lose. */
  const renew = (release: string) => {
    if (!loading() || history.state?.renewedFor === release) return;
    history.replaceState({ ...history.state, renewedFor: release }, '');
    location.reload();
  };
  async function waitForLine(): Promise<void> {
    clearTimeout(hide);
    for (;;) {
      // Each time, because the page may not have got to the message yet.
      tell(true);
      pause = Math.min(pause * 2, 8000);
      await new Promise((resolve) => {
        setTimeout(resolve, pause);
        addEventListener('online', resolve, { once: true });
      });
      try {
        const current = await askVersion();
        // The files of an old release are gone from the server.
        if (current !== buildId) renew(current);
        break;
      } catch {
        // Still out of reach.
      }
    }
    outage = undefined;
    // Stays a little longer, so that it does not flicker while the next try fails too.
    hide = setTimeout(() => bare || tell(false), 1000);
  }
  function lineBack(): Promise<void> {
    return (outage ??= waitForLine());
  }

  const styleLink = () => document.querySelector<HTMLLinkElement>(`link[href="${style}"]`);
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
    await lineBack();
    document.head.append(link.cloneNode());
  };
  let styleArrived = false;
  let wanted = false;
  const styled = new Promise<void>((resolve) => {
    const hear = ({ type, target }: Event) => {
      if (styleArrived || target !== styleLink()) return;
      if (type === 'error') return void retryStyle();
      styleArrived = true;
      pause = 250;
      bare?.remove();
      bare = undefined;
      if (!outage) tell(false);
      resolve();
    };
    document.addEventListener('load', hear, true);
    document.addEventListener('error', hear, true);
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
  const parsed = new Promise((resolve) => document.addEventListener('DOMContentLoaded', resolve));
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
        while (!document.querySelector('body > noscript')) await lineBack().then(() => renew(buildId));
      }
      while (!(await run(address))) await lineBack();
      loader.started = isMain;
      pause = 250;
    }
  };
  // A phone gets the card alone, and none of the game (see `phoneCard.ts`).
  void (globalThis as LoadingPage).phoneCard!.wanted.then(loadGame);

  // A connection can also go silent without closing. Asking for something makes the browser notice and give it up.
  let elements = 0;
  const watch = async () => {
    if (outage || (styleArrived && !wanted)) return;
    try {
      await askVersion();
      // The page itself was cut off, and the browser waits for the rest without a word.
      const before = elements;
      elements = document.getElementsByTagName('*').length;
      if (styleArrived && document.readyState === 'loading' && elements === before) renew(buildId);
      if (!styleArrived) elements = 0;
    } catch {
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
 * Load something the page needs later, again and again while the connection is down. Gives up when the server
 * answers but the load still fails `tries` times. The dev server's page has no loader and tries once.
 */
export async function keepTrying<T>(load: () => Promise<T>, tries = 8): Promise<T> {
  const { pageLoader } = globalThis as LoadingPage;
  for (let left = tries; ; left--) {
    try {
      return await load();
    } catch (error) {
      if (!pageLoader || left <= 1) throw error;
      await pageLoader.lineBack();
    }
  }
}
