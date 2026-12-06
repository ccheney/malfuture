/**
 * The lobby Launch gate, shared by the room footer (`src/ui/frontRoom.ts`) and the WebMCP
 * `get_lobby_status` tool so both report the same answer. Pure: no DOM.
 */

export interface LobbyReadyState {
  readyCount: number;
  totalHumans: number;
  /** The host may launch: every human is ready, or an AI-only room seats two commanders. */
  allReady: boolean;
}

/**
 * Counts ready humans and decides whether the room can launch.
 * A room with no human commander (an observer host watching AI) is ready once it seats two
 * commanders; open slots fill with AI at launch. Tactical Gauntlet drops AI co-op slots at
 * launch, so it always needs a human.
 */
export function computeLobbyReadyState(
  slots: readonly ({ type?: string; ready?: boolean } | null | undefined)[],
  gameMode?: string | null
): LobbyReadyState {
  const humans = slots.filter((s) => s && s.type === 'human');
  const readyCount = humans.filter((s) => Boolean(s?.ready)).length;
  const totalHumans = humans.length;
  if (totalHumans === 0) {
    const commanders = slots.filter((s) => s && s.type !== 'closed').length;
    return { readyCount, totalHumans, allReady: commanders >= 2 && gameMode !== 'tactical_gauntlet' };
  }
  return { readyCount, totalHumans, allReady: readyCount === totalHumans };
}
