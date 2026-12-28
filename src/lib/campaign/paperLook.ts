/**
 * How a paper looks from outside (plan 20261221_plan_next_stage/07, phase 3):
 * on the table of a trade (tradePapers.ts) and on the shelf of a shop
 * (src/lib/shops/shop.ts), the same for everybody who sees it there. Never
 * its title or text.
 */
import type { DocumentKind, SealColor } from '../documents/document';
import { hasOnly, isObject, isOneOf } from '../validate';

export interface PaperLook {
  kind: DocumentKind;
  /** What stands on its outside; may be empty */
  cover: string;
  /** Color of the wax on it */
  seal?: SealColor;
  /** The seal is whole: nobody can read it yet */
  sealed?: true;
}

/** As in the documents format, which would come along as a whole (a test holds them together) */
export const COVER_MAX = 120;
export const PAPER_KINDS: readonly DocumentKind[] = ['letter', 'note', 'notice', 'wanted', 'charter', 'deed', 'page', 'receipt', 'picture'];
export const PAPER_SEALS: readonly SealColor[] = ['red', 'blue', 'green', 'black'];

export function parseLook(value: unknown): PaperLook | null {
  if (!isObject(value) || !hasOnly(value, ['kind', 'cover', 'seal', 'sealed'])) return null;
  const { kind, cover, seal, sealed } = value;
  if (!isOneOf(PAPER_KINDS, kind) || typeof cover !== 'string' || cover.length > COVER_MAX) return null;
  if ((seal !== undefined && !isOneOf(PAPER_SEALS, seal)) || (sealed !== undefined && sealed !== true)) return null;
  return { kind, cover, ...(seal ? { seal } : {}), ...(sealed ? { sealed } : {}) };
}

export const sameLook = (one: PaperLook, other: PaperLook): boolean => one.kind === other.kind && one.cover === other.cover && one.seal === other.seal && one.sealed === other.sealed;
