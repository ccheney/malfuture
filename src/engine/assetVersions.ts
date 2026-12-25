/**
 * A short content hash for each file, or whole folder, that the game loads from `assets/` by name.
 * `stampAssetVersions` in `vite.config.ts` fills this in for web builds. Elsewhere it stays empty.
 */
export const ASSET_VERSIONS: Readonly<Record<string, string>> = {};
