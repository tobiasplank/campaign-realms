/**
 * Which addresses are files and not pages (audit 2a, A2-A2-3). The middleware
 * skips the second factor, the vault step and the sign-in redirects for them,
 * so a dot in a page's address must never be enough: only our own folders
 * under `public/`, files at the root and Astro's build output count, each
 * with a known ending.
 */

/** Folders served from `public/` and the packed assistant */
const FOLDERS = ['/art/', '/maps/', '/releases/', '/assistant/'];
const FILE = /\.(?:avif|css|gif|ico|jpe?g|js|json|map|mjs|mcpb|png|svg|txt|webmanifest|webp|woff2?|xml|zip)$/i;

export function isStaticPath(pathname: string): boolean {
  if (pathname.startsWith('/_')) return true;
  if (!FILE.test(pathname)) return false;
  return pathname.lastIndexOf('/') === 0 || FOLDERS.some((folder) => pathname.startsWith(folder));
}
