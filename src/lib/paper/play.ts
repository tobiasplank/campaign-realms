/**
 * How a paper opens and how its ending mark shows (plan
 * 20261221_plan_next_stage/02, phase 6): which version of the opening plays
 * and how long it takes. In full the first time a device opens a kind of
 * paper, then short; with reduced motion the paper is simply open (null).
 * Times match the keyframes in `src/styles/paper.late.css`.
 */
export const PAPER_LOOKS = ['charter', 'notice', 'wanted', 'letter', 'note', 'deed', 'page', 'receipt', 'picture', 'sealed', 'sealed-charter'] as const;
export type PaperLook = (typeof PAPER_LOOKS)[number];
/** Papers one can read and act on; the sealed ones stay closed */
export type OpenPaperLook = Exclude<PaperLook, 'sealed' | 'sealed-charter'>;

/** The buttons of the document papers look like those of a related paper */
const BUTTONS: Partial<Record<OpenPaperLook, OpenPaperLook>> = { deed: 'charter', page: 'notice', receipt: 'notice', picture: 'notice' };
export const buttonLook = (look: OpenPaperLook): OpenPaperLook => BUTTONS[look] ?? look;

export type PaperPlay = 'full' | 'short';

const FULL_MS: Record<PaperLook, number> = { charter: 1100, notice: 800, wanted: 850, letter: 1600, note: 800, deed: 300, page: 300, receipt: 300, picture: 300, sealed: 600, 'sealed-charter': 800 };
const SHORT_MS = 300;
export const PAPER_CLOSE_MS = 240;
export const PAPER_MARK_MS = 600;

/** Device memory: kinds of paper already opened in full */
export const OPENED_KEY = 'realm-papers-opened';

export const openingMs = (look: PaperLook, play: PaperPlay): number => (play === 'full' ? FULL_MS[look] : SHORT_MS);

export const choosePlay = (look: PaperLook, opened: readonly PaperLook[], reduced: boolean): PaperPlay | null => (reduced ? null : opened.includes(look) ? 'short' : 'full');

/** The stored kinds of paper; anything unexpected counts as never opened */
export function parseOpened(raw: string | null): PaperLook[] {
  try {
    const value: unknown = JSON.parse(raw ?? '[]');
    return Array.isArray(value) ? PAPER_LOOKS.filter((look) => value.includes(look)) : [];
  } catch {
    return [];
  }
}
