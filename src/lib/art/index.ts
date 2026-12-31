/**
 * Default artwork (phase 6; painted pictures only since plan 20261220,
 * phase 8): URLs for the images built by "pnpm art". A slot of the catalog
 * without a painted picture has none: `artFor` returns null and views show
 * no picture there.
 */
import { parseContentRef } from '../srd/content';
import { ART, ART_CATALOG, WEBP_MAX, type ArtId, type ArtImage, type ArtKind } from './manifest.generated';

export { ART_CATALOG, type ArtId, type ArtImage, type ArtKind };

const BANNER_SLOTS = ['banner-forest', 'banner-coast', 'banner-mountains', 'banner-city', 'banner-underdark', 'banner-desert', 'banner-ice'] as const satisfies readonly ArtId[];
export type BannerPreset = (typeof BANNER_SLOTS)[number];

/** True for an id of the catalog (painted or not) */
export const isArtId = (id: unknown): id is ArtId => typeof id === 'string' && Object.hasOwn(ART_CATALOG, id);

/** The painted picture of a slot, or null while the slot has none */
export const artFor = (id: ArtId): ArtImage | null => ART[id] ?? null;

/** The painting of a sign-in page for each mode, and where its picture is cut (`object-position`) */
export const AUTH_SCENES = {
  login: { dark: ['auth-tavern', '34% 45%'], light: ['banner-village', '12% 45%'] },
  register: { dark: ['auth-tower', '66% 45%'], light: ['auth-gate', '30% 45%'] },
  invite: { dark: ['auth-camp', '50% 45%'], light: ['banner-road', '50% 45%'] },
  mail: { dark: ['auth-camp', '50% 45%'], light: ['banner-forest', '62% 45%'] },
  password: { dark: ['banner-coast', '92% 45%'], light: ['banner-road', '50% 45%'] },
  code: { dark: ['banner-outpost', '50% 45%'], light: ['banner-outpost', '50% 45%'] },
  vault: { dark: ['banner-mountains', '40% 45%'], light: ['banner-mountains', '45% 45%'] },
  admin: { dark: ['auth-tower', '66% 45%'], light: ['auth-tower', '66% 45%'] },
} as const satisfies Record<string, Record<'dark' | 'light', readonly [ArtId, string]>>;

export type AuthScene = keyof typeof AUTH_SCENES;
/** The paintings of these pages; each has a sentence of our own beside it (`auth.scenes`) */
export type AuthPainting = (typeof AUTH_SCENES)[AuthScene]['dark' | 'light'][0];

/** Banner presets of the campaign wizard: only painted ones */
export const BANNER_PRESETS: readonly BannerPreset[] = BANNER_SLOTS.filter((id) => artFor(id) !== null);

/** What a campaign's own painting becomes in the dark mode: the same place by night */
export const NIGHT_ART: Partial<Record<BannerPreset, ArtId>> = { 'banner-forest': 'auth-camp' };

/** The stable URL of an image (default width, WebP): the one a campaign stores for a preset banner */
export const artUrl = (id: ArtId): string => `/art/${id}.webp`;

/** srcset for one format, versioned so a new painting replaces a cached one; empty without a picture */
export function artSrcSet(id: ArtId, format: 'avif' | 'webp'): string {
  const image = artFor(id);
  if (!image) return '';
  // The widest sizes are AVIF only; the few browsers without it take the next smaller one
  const widths = format === 'avif' ? image.widths : image.widths.filter((width, at) => width <= WEBP_MAX || at === 0);
  return widths.map((w) => `/art/${id}-${w}.${format}?v=${image.v} ${w}w`).join(', ');
}

/** srcset of the square cut a phone shows in a page's head (`ART_FRAMING`), empty for pictures without one */
export function artPhoneSrcSet(id: ArtId): string {
  const image = artFor(id);
  // How it was cut belongs to the version: a new cut of the same painting must not be answered from the cache
  return image?.phone ? image.phone.widths.map((w) => `/art/${id}-phone-${w}.avif?v=${image.v}-${image.phone?.cut} ${w}w`).join(', ') : '';
}

/** The preset a stored campaign image URL points to, if it is one with a painted picture */
export function bannerPresetOf(url: string | null | undefined): BannerPreset | null {
  const id = url?.match(/^\/art\/(banner-[a-z]+)\.webp$/)?.[1];
  return BANNER_PRESETS.find((preset) => preset === id) ?? null;
}

/**
 * The painted landscape of a campaign without a cover (`campaigns.fallback_banner`,
 * picked by the database when the campaign is created), the same one in every
 * view. A painting this release doesn't have becomes one it has, always the same.
 */
export const campaignBanner = (id: string): BannerPreset =>
  BANNER_PRESETS.find((preset) => preset === id) ?? BANNER_PRESETS[[...id].reduce((sum, char) => (sum * 31 + (char.codePointAt(0) ?? 0)) % 9973, 7) % BANNER_PRESETS.length];

/** The painted picture of an SRD class or species (`class-<slug>`, `species-<slug>`); campaign content has none */
export function entryArt(kind: 'class' | 'species', ref: string): ArtId | null {
  const parsed = parseContentRef(ref);
  if (!parsed || parsed.source !== 'srd' || parsed.kind !== kind) return null;
  // SRD 5.1 entries share the slot of their name (srd51-half-elf: species-half-elf)
  const id = `${kind}-${parsed.slug.replace(/^srd51-/, '')}`;
  return isArtId(id) && artFor(id) ? id : null;
}

/**
 * The painted portraits of an SRD species a character may take as its picture
 * (`species-<slug>` and its variants `-2`, `-3`), painted ones only
 */
export function speciesPortraits(ref: string): ArtId[] {
  const first = entryArt('species', ref);
  if (!first) return [];
  return [first, `${first}-2`, `${first}-3`].filter((id): id is ArtId => isArtId(id) && artFor(id) !== null);
}

/** A stored portrait art id (character card `art`) when it names a painted species portrait */
export function portraitArt(id: string | undefined | null): ArtId | null {
  return id && id.startsWith('species-') && isArtId(id) && artFor(id) ? id : null;
}

/** The painted fog picture of a creature type (`monster-<type>`), when there is one */
export function monsterArt(creatureType: string | null | undefined): ArtId | null {
  const id = `monster-${creatureType ?? ''}`;
  return creatureType && isArtId(id) && artFor(id) ? id : null;
}
