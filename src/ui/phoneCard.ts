/** The card that asks a visitor with a phone or a narrow window to open the game on a desktop. */

/** Where the card shows instead of the game. `styles/loading.css` and `styles/hud/responsive.css` use the same query. */
export const PHONE_CARD_QUERY = '(max-width: 960px), (pointer: coarse) and (max-height: 540px)';

export interface PhoneCard {
  /** Resolves once the visitor gets the game: at once, or when the window outgrows the card, or for a replay link. */
  wanted: Promise<void>;
  /** The visitor chose to watch a replay on this screen. */
  spectating: boolean;
  /** The game takes over from here: it knows the visitor's language, and starts and ends the watching itself. */
  game?: { say: (key: string, english: string) => string; spectate: () => void };
}

type CardPage = { phoneCard?: PhoneCard };

/** Runs in the page's head, where the game has not been downloaded, so it must not use anything outside itself. */
export function openPhoneCard(query: string): PhoneCard {
  const narrow = matchMedia(query);
  let want = () => {};
  const card: PhoneCard = { wanted: new Promise((resolve) => (want = resolve)), spectating: false };
  (globalThis as CardPage).phoneCard = card;

  const sync = () => {
    if (card.game) return;
    const blocked = narrow.matches && !card.spectating;
    document.getElementById('mobile-gate')?.setAttribute('aria-hidden', String(!blocked));
    if (!blocked) want();
  };
  const copy = async (text: string): Promise<boolean> => {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // An insecure page or a refused permission: the old way may still work.
    }
    const field = Object.assign(document.createElement('textarea'), { value: text, readOnly: true });
    field.style.cssText = 'position:fixed;opacity:0';
    document.body.append(field);
    field.select();
    const copied = document.execCommand('copy');
    field.remove();
    return copied;
  };
  const say = (key: string, english: string) => card.game?.say(key, english) ?? english;

  const fill = () => {
    sync();
    const { host, pathname, search } = location;
    const address = document.getElementById('mobile-url-text');
    if (address) address.textContent = `${host}${pathname === '/' ? '' : pathname}${search}` || 'malfuture.com';

    const button = document.getElementById('mobile-copy-btn');
    let reset: ReturnType<typeof setTimeout> | undefined;
    button?.addEventListener('click', async () => {
      button.textContent = (await copy(location.href))
        ? say('uiFront.mobile.copied', 'COPIED — OPEN ON DESKTOP')
        : say('uiFront.mobile.copyFallback', 'COPY FROM URL BAR ABOVE');
      clearTimeout(reset);
      reset = setTimeout(() => {
        button.textContent = say('uiFront.mobile.copyLink', 'COPY DESKTOP LINK');
      }, 2500);
    });

    const watch = document.getElementById('mobile-spectate-btn');
    if (!watch || !new URLSearchParams(search).get('replay')) return;
    watch.hidden = false;
    // A visitor with such a link came to watch, so the game loads behind the card once that is complete.
    if (document.readyState === 'complete') want();
    else addEventListener('load', want);
    watch.addEventListener('click', () => {
      if (card.game) return card.game.spectate();
      card.spectating = true;
      document.documentElement.classList.add('spectate-bypass');
      sync();
    });
  };
  narrow.addEventListener('change', sync);
  if (!narrow.matches) want();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', fill);
  else fill();
  return card;
}

/** The script for the page's head. */
export const phoneCardScript = (): string => `(${openPhoneCard})(${JSON.stringify(PHONE_CARD_QUERY)})`;

/** The card this page opened in its head. The dev server's page has not opened one yet. */
export const takePhoneCard = (): PhoneCard => (globalThis as CardPage).phoneCard ?? openPhoneCard(PHONE_CARD_QUERY);
