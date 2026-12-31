/**
 * The files of a campaign's own cover (plan
 * documentation/20261230_plan_redesign_foundation.md, stage 10): the large one
 * for the head on computers, and beside it a small one for phones and cards.
 * The name of the large file says that the small one is there; covers without
 * the mark (uploaded before, or small themselves) have one file.
 * `mediaWithPreview` and the database find the small one by its name.
 */
export const LARGE_COVER_MARK = '-large';

const LARGE = new RegExp(`^(/api/assets/campaign-thumbnails/.+${LARGE_COVER_MARK})(\\.(?:webp|jpg))$`);

/** The name of the small file beside a large one; both have the same format */
export const smallCoverPath = (largePath: string): string => largePath.replace(/(\.[a-z0-9]+)$/, '-thumb$1');

/** The address of the small file, or the cover itself where it has only one */
export function smallCover(url: string): string;
export function smallCover(url: string | null): string | null;
export function smallCover(url: string | null): string | null {
  return url && LARGE.test(url) ? smallCoverPath(url) : url;
}
