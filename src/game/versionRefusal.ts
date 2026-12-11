/**
 * Plain, player-facing wording for refusing a save, replay or lobby peer that comes from another
 * map generator version (#31). The version numbers stay out of the player message and go to the
 * console instead, so the wording is the same everywhere and still debuggable.
 */

import { t } from '../i18n/format.js';
import { MAPGEN_VERSION } from './types.js';

export type VersionRefusalKind = 'save' | 'autosave' | 'replay' | 'lobbyHost' | 'lobbyPeer' | 'snapshot';

function ageKey(got: unknown, expected: number): 'older' | 'newer' | 'different' {
  if (got === undefined || got === null) return 'older';
  if (typeof got === 'number' && Number.isFinite(got)) return got < expected ? 'older' : 'newer';
  return 'different';
}

const AGE_ENGLISH: Record<'older' | 'newer' | 'different', string> = {
  older: 'an older',
  newer: 'a newer',
  different: 'a different',
};

/** One plain sentence for the player. */
export function versionRefusalMessage(kind: VersionRefusalKind, got?: unknown, expected = MAPGEN_VERSION): string {
  const age = ageKey(got, expected);
  const agePhrase = AGE_ENGLISH[age];
  switch (kind) {
    case 'save':
      return t(
        `uiFront.version.save.${age}`,
        undefined,
        `This save was made on ${agePhrase} version of the game and can no longer be loaded.`
      );
    case 'autosave':
      return t(
        `uiFront.version.autosave.${age}`,
        undefined,
        `Your saved match was made on ${agePhrase} version of the game and could not be resumed.`
      );
    case 'replay':
      return t(
        `uiFront.version.replay.${age}`,
        undefined,
        `This replay was recorded on ${agePhrase} version of the game and can no longer be played.`
      );
    case 'lobbyHost':
      return t(
        'uiFront.version.lobbyHost',
        undefined,
        'The host is running a different version of the game. Reload to update.'
      );
    case 'lobbyPeer':
      return t(
        'uiFront.version.lobbyPeer',
        undefined,
        'A player tried to join with a different version of the game and was turned away.'
      );
    case 'snapshot':
      return t(
        'uiFront.version.snapshot',
        undefined,
        'The host is running a different version of the game. Reload to update.'
      );
  }
}

/** Developer detail with the version numbers, for the console. */
export function versionRefusalDetail(
  kind: VersionRefusalKind,
  got: unknown,
  expected = MAPGEN_VERSION,
  what = 'map generator version'
): string {
  const gotLabel = got === undefined || got === null ? 'unversioned' : String(got);
  return `[version] ${kind} refused: ${what} ${gotLabel}, expected ${expected}`;
}

export class VersionMismatchError extends Error {
  readonly kind: VersionRefusalKind;
  readonly got: unknown;
  readonly expected: number;
  readonly detail: string;

  constructor(kind: VersionRefusalKind, got: unknown, expected = MAPGEN_VERSION, what = 'map generator version') {
    super(versionRefusalMessage(kind, got, expected));
    this.name = 'VersionMismatchError';
    this.kind = kind;
    this.got = got;
    this.expected = expected;
    this.detail = versionRefusalDetail(kind, got, expected, what);
  }
}

/** Build the refusal error and log its version numbers once to the console. */
export function versionMismatchError(
  kind: VersionRefusalKind,
  got: unknown,
  expected = MAPGEN_VERSION,
  what = 'map generator version'
): VersionMismatchError {
  const err = new VersionMismatchError(kind, got, expected, what);
  if (typeof console !== 'undefined') console.warn(err.detail);
  return err;
}
