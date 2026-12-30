/**
 * The emblem of CampaignRealms: a wax seal with a castle above an open book.
 * One source for the pages (BrandSeal.astro), the assistant's sign-in page
 * (mcp/src/connectPage.ts) and the files of browser tabs and home screens
 * (scripts/generate-brand.ts). Own drawing on a field of 100 by 100; the
 * colors come from whoever draws it, on pages from the theme (`--brand-seal-*`).
 */
export const SEAL_VIEW_BOX = '0 0 100 100';

/** A closed soft line around the middle whose distance from it follows the angle */
function ring(points: number, distance: (angle: number) => number): string {
  const at = Array.from({ length: points }, (_, index) => {
    const angle = (index * 2 * Math.PI) / points;
    return [50 + distance(angle) * Math.sin(angle), 50 - distance(angle) * Math.cos(angle)] as const;
  });
  const text = (...[x, y]: readonly [number, number]) => `${x.toFixed(1)} ${y.toFixed(1)}`;
  const middles = at.map(([x, y], index) => {
    const [nextX, nextY] = at[(index + 1) % points];
    return [(x + nextX) / 2, (y + nextY) / 2] as const;
  });
  return `M${text(...middles[points - 1])}${at.map((point, index) => `Q${text(...point)} ${text(...middles[index])}`).join('')}Z`;
}

const WAX = ring(48, (angle) => 43.5 + 1.8 * Math.sin(3 * angle + 1) + 1.5 * Math.sin(5 * angle + 0.4) + 0.9 * Math.sin(8 * angle + 2));
const BOOK = 'M47.5 90C38 81 24 79 8 83V59C24 56 38 58 47.5 67ZM52.5 90C62 81 76 79 92 83V59C76 56 62 58 52.5 67Z';
/** The doors are part of the outlines, so the wax shows through them */
const CASTLE = `M24 54V30h6v6h5v-6h5v12h3V14h4.5v6h5v-6H57V42h3V30h5v6h5v-6h6V54C66 52 57 54 50 61C43 54 34 52 24 54ZM46 51V41a4 4 0 0 1 8 0V51Z${BOOK}`;
const TOWER = `M31 55V20h9v9h6v-9h8v9h6v-9h9V55C61 53 55 56 50 61C45 56 39 53 31 55ZM44 52V42a6 6 0 0 1 12 0V52Z${BOOK}`;

/** What a part is painted with: the wax, its shaded and its lit edge, and the raised picture */
export type SealTone = 'wax' | 'shade' | 'shine' | 'mark';
export interface SealPart {
  d: string;
  tone: SealTone;
  transform?: string;
}

const disc = (y: number, r: number): string => `M${50 - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`;

/** The seal from about 32px on; parts later in the list lie above */
export const SEAL: readonly SealPart[] = [
  { d: WAX, tone: 'shade', transform: 'translate(0 1.5)' },
  { d: WAX, tone: 'wax' },
  { d: disc(50, 35), tone: 'shade' },
  { d: disc(51.2, 34.5), tone: 'shine' },
  { d: disc(50.6, 34.2), tone: 'wax' },
  { d: CASTLE, tone: 'shade', transform: 'translate(22 20) scale(.56)' },
  { d: CASTLE, tone: 'mark', transform: 'translate(22 18.8) scale(.56)' },
];

/** The same for very small sizes, such as browser tabs: one tower, no raised edges */
export const SMALL_SEAL: readonly SealPart[] = [
  { d: WAX, tone: 'wax', transform: 'translate(-4 -4) scale(1.08)' },
  { d: TOWER, tone: 'mark', transform: 'translate(15 11) scale(.7)' },
];

/** The parts as SVG text for places without components; `colors` are values of our own, never input */
export const sealBody = (parts: readonly SealPart[], colors: Readonly<Record<SealTone, string>>): string =>
  parts.map(({ d, tone, transform }) => `<path fill="${colors[tone]}" fill-rule="evenodd"${transform ? ` transform="${transform}"` : ''} d="${d}"/>`).join('');

/** The small seal as a file of its own */
export const smallSeal = (colors: Readonly<Record<SealTone, string>>): string => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${SEAL_VIEW_BOX}">${sealBody(SMALL_SEAL, colors)}</svg>`;

/** Address of the symbol in the browser's tab; one file per theme, as no page style reaches it. Own colors: `ownTabIcon` (colors.ts) */
export const TAB_ICON_PREFIX = '/tab-icon-';
export const tabIconPath = (theme: string): string => `${TAB_ICON_PREFIX}${theme}.svg`;
