/** Text and team checks shared with the server functions. Imports nothing, so a function does not load the game. */

export function sanitizeReplayText(raw: unknown, maxLen: number, fallback = ''): string {
  const s = String(raw ?? '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
  return s || fallback;
}

export function validateReplayTeamEntries(
  teams: unknown,
  minTeams: number,
  maxTeams: number,
  onInvalid: (msg: string) => never
): void {
  if (!Array.isArray(teams) || teams.length < minTeams || teams.length > maxTeams) {
    onInvalid(`teams must list ${minTeams} to ${maxTeams} teams`);
  }
  for (let i = 0; i < teams.length; i++) {
    const t = teams[i] as unknown;
    if (!t || typeof t !== 'object' || Array.isArray(t)) {
      onInvalid(`team ${i} must be an object`);
    }
    const team = t as Record<string, unknown>;
    for (const key of ['name', 'faction'] as const) {
      if (team[key] !== undefined && team[key] !== null && typeof team[key] !== 'string') {
        onInvalid(`team ${i} ${key} must be a string`);
      }
    }
  }
}
