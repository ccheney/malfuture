import { LOBBY_SCENE_STORAGE_KEY } from './lobbyStage.js';

export const TUTORIAL_SPOTLIGHT_KEY = 'malfuture.tutorialSpotlight.v1';
export const DESKTOP_OFFER_KEY = 'malfuture.desktopOffer.v1';

// Only called when a supported browser reaches the actual choice on an ordinary visit.
// A lobby visit or a played match predating the offer counts as a returning player.
export function claimDesktopOffer(): boolean {
  for (const name of ['localStorage', 'sessionStorage'] as const) {
    try {
      const storage = window[name];
      if (
        storage.getItem(DESKTOP_OFFER_KEY) ||
        storage.getItem(TUTORIAL_SPOTLIGHT_KEY) === 'played' ||
        storage.getItem(LOBBY_SCENE_STORAGE_KEY) != null
      )
        return false;
      storage.setItem(DESKTOP_OFFER_KEY, 'seen');
      return true;
    } catch {
      // If persistent storage is blocked or full, remember this visit in the current tab.
    }
  }
  // No way to remember the choice. The home screen still has the installer.
  return false;
}
