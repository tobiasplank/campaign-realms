/**
 * The parts of a campaign's cover (`campaigns.thumbnail_crops`): `head` at the
 * top of the overview, `phone` the same on phones, `card` in lists and
 * invitations. The head is as wide as the window and has a height of its own
 * (styles/head-picture.css), so it has no fixed format: whoever chooses the
 * part does it in the format of their own window and sees exactly that part
 * there. In other windows the whole part stays visible with more of the
 * picture around it, as far as the picture reaches (`shownPart`).
 *
 * `ratio` (width / height of the picture) goes with the parts, so the page
 * places the picture with CSS alone before it has loaded.
 */
import { isObject } from '../validate';
import { cropsToJson, defaultCrop, parseImageCrop, parseImageCrops, type ImageCrop, type ImageCrops, type ImageUse } from './crop';

export const CAMPAIGN_IMAGE_USES = ['head', 'phone', 'card'] as const satisfies readonly ImageUse[];
export type CampaignImageUse = (typeof CAMPAIGN_IMAGE_USES)[number];
export type CampaignCrops = ImageCrops<CampaignImageUse> & { ratio?: number };

/** The bounds of the database (`private.valid_image_crops`) */
const RATIO = { min: 0.05, max: 20 };
/** The format of the parts chosen until the head grew, stored as `banner` */
const STRIP = 8;

const round = (value: number) => Math.round(value * 10_000) / 10_000;
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const isRatio = (value: unknown): value is number => typeof value === 'number' && value >= RATIO.min && value <= RATIO.max;

/** The parts from untrusted data. A stored strip counts as the head's part: what lies in it stays visible */
export function parseCampaignCrops(value: unknown): CampaignCrops {
  if (!isObject(value)) return {};
  const { head, phone, card } = parseImageCrops(value, CAMPAIGN_IMAGE_USES);
  const own = isRatio(value.ratio) ? round(value.ratio) : null;
  const strip = head ? null : parseImageCrop(value.banner);
  // The format of the strip is known, so its sides tell the format of the picture
  const told = strip && round((STRIP * strip.height) / strip.width);
  const ratio = own ?? (isRatio(told) ? told : null);
  const top = head ?? strip;
  return { ...(card && { card }), ...(ratio !== null && (top || phone) ? { ratio, ...(top && { head: top }), ...(phone && { phone }) } : {}) };
}

/** The parts as a plain JSON object for database writes */
export const campaignCropsToJson = ({ ratio, ...parts }: CampaignCrops): Record<string, number | Record<string, number>> => ({ ...cropsToJson(parts), ...(ratio !== undefined && { ratio }) });

/** What a box of `aspect` shows of the picture when `part` was chosen; the same calculation as `[data-cut]` in head-picture.css */
export function shownPart(part: ImageCrop, ratio: number, aspect: number): ImageCrop {
  // Chosen in this very format: nothing to add, and no rounding that adds up while it is moved
  if (Math.abs((part.width * ratio) / part.height / aspect - 1) < 0.005) return part;
  const width = Math.min(Math.max(part.width, (aspect * part.height) / ratio), 1, aspect / ratio);
  const height = Math.min(1, (width * ratio) / aspect);
  return {
    x: round(clamp(part.x + (part.width - width) / 2, 0, 1 - width)),
    y: round(clamp(part.y + (part.height - height) / 2, 0, 1 - height)),
    width: round(width),
    height: round(height),
  };
}

/** What a box of `aspect` shows while no part was chosen, with the picture held at `at` (its `object-position`, 0 to 1) */
export function unchosenPart(ratio: number, aspect: number, at: { x: number; y: number }): ImageCrop {
  const part = defaultCrop(ratio, aspect);
  return { ...part, x: round((1 - part.width) * at.x), y: round((1 - part.height) * at.y) };
}

/** The middle of the head's part in percent, for pages that show a lower strip of the cover */
export const cropCentre = ({ head }: CampaignCrops): { x: number; y: number } | undefined => head && { x: Math.round((head.x + head.width / 2) * 100), y: Math.round((head.y + head.height / 2) * 100) };

export interface HeadBox {
  width: number;
  height: number;
}

/** A phone, in CSS pixels */
export const PHONE_BOX: HeadBox = { width: 390, height: 430 };
/** The head in a common window, for whoever chooses the part on a phone */
const COMMON_WINDOW = 1440;
/** From here on the head is the one of computers (head-picture.css) */
const WIDE_FROM = 800;

/** The size of the overview's head in a window (`[data-tall]` in head-picture.css: clamp(32.5rem, 22vw, 46rem)) */
export function headBox(windowWidth: number, rem = 16): HeadBox {
  const width = windowWidth >= WIDE_FROM ? windowWidth : COMMON_WINDOW;
  return { width, height: clamp(width * 0.22, 32.5 * rem, 46 * rem) };
}

export const aspectOf = ({ width, height }: HeadBox): number => width / height;

/** Custom properties and marks of a head that shows its chosen part (`[data-cut]` in head-picture.css) */
export function headCut({ ratio, head, phone }: CampaignCrops): { cut: string; style: Record<string, string> } | null {
  const small = phone ?? head;
  if (ratio === undefined || !small) return null;
  const place = (prefix: string, part: ImageCrop) => ({
    [`--${prefix}-x`]: String(round(part.x + part.width / 2)),
    [`--${prefix}-y`]: String(round(part.y + part.height / 2)),
    [`--${prefix}-w`]: String(part.width),
    // Like all heights here in widths of the picture
    [`--${prefix}-h`]: String(round(part.height / ratio)),
  });
  return { cut: head ? 'head phone' : 'phone', style: { '--cut-tall': String(round(1 / ratio)), ...place('phone', small), ...(head && place('head', head)) } };
}

