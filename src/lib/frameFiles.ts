/**
 * Stylesheets of the frame drawings (plan 20261223_audit_2a_fixplan.md, S6):
 * every small frame, large frame and frame set has its own file
 * (src/styles/frames/, written by `pnpm frames`), and a page loads only the
 * ones in force. `plain` and `schlicht` need none.
 */
const files = import.meta.glob<string>('../styles/frames/*.css', { query: '?url', import: 'default', eager: true });

/** Address of a drawing's stylesheet by its name (`small-vines`, `large-classic-gold`, `set-ranken`) */
export const FRAME_FILES: Readonly<Record<string, string>> = Object.fromEntries(Object.entries(files).map(([path, url]) => [path.slice(path.lastIndexOf('/') + 1, -'.css'.length), url]));

/** Names of the files the resolved attributes on <html> need (`appearanceToAttributes`); the head script in BaseDocument.astro follows the same rule */
export function frameFilesFor(attributes: Readonly<Record<string, string>>): string[] {
  const { 'data-frame': set, 'data-small-frame': small, 'data-large-frame': large } = attributes;
  return [`small-${small}`, large === 'classic' ? `large-classic-${set}` : `large-${large}`, `set-${set}`].filter((name) => name in FRAME_FILES);
}
