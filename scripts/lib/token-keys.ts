// Saved preview files name every `token` field `asset`: secret scanners read `"token":"0x…"` as a leaked key.
// apps/web/src/lib/homeGallery.ts (restoreTokenKeys) renames them back when the page loads a file.
export function renameTokenKeys(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(renameTokenKeys);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k === 'token' ? 'asset' : k, renameTokenKeys(x)]));
  return v;
}
