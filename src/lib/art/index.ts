/**
 * Default artwork (phase 6): URLs for the images built by "pnpm art".
 */
import { ART, type ArtId } from './manifest.generated';

export { ART, type ArtId };

export const AUTH_SCENES = ['auth-turm', 'auth-taverne', 'auth-lager', 'auth-tor'] as const satisfies readonly ArtId[];
export const BANNER_PRESETS = ['banner-wald', 'banner-kueste', 'banner-gebirge', 'banner-stadt', 'banner-unterreich', 'banner-wueste', 'banner-eis'] as const satisfies readonly ArtId[];
export type BannerPreset = (typeof BANNER_PRESETS)[number];

/** True for the id of a default artwork */
export const isArtId = (id: unknown): id is ArtId => typeof id === 'string' && Object.hasOwn(ART, id);

/** The stable URL of an image (default width, WebP): the one a campaign stores for a preset banner */
export const artUrl = (id: ArtId): string => `/art/${id}.webp`;

/** srcset for one format, versioned so a painted image replaces a cached placeholder */
export function artSrcSet(id: ArtId, format: 'avif' | 'webp'): string {
  const { widths, v } = ART[id];
  return widths.map((w) => `/art/${id}-${w}.${format}?v=${v} ${w}w`).join(', ');
}

/** The preset a stored campaign image URL points to, if it is one */
export function bannerPresetOf(url: string | null | undefined): BannerPreset | null {
  const m = url?.match(/^\/art\/(banner-[a-z]+)\.webp$/);
  return m && isArtId(m[1]) && (BANNER_PRESETS as readonly string[]).includes(m[1]) ? (m[1] as BannerPreset) : null;
}
