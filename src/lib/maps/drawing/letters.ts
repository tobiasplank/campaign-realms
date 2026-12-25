/**
 * The letters written on a drawn map (plan 20261224_plan_map_drawing.md, step
 * 7). A map looks the same for everyone, so its text never follows the font
 * someone chose for the app: always Alegreya, loaded under a name of its own
 * in the page as in the worker that paints the finished picture.
 */
import latin from '@fontsource-variable/alegreya/files/alegreya-latin-wght-normal.woff2?url';
import latinExt from '@fontsource-variable/alegreya/files/alegreya-latin-ext-wght-normal.woff2?url';

/** What a painter asks for like for a picture, so it knows when the letters are there */
export const LETTERS = { name: 'letters', edge: 1, address: latin } as const;
const FAMILY = 'Realm Map';
/** One size for measuring; text is painted with the canvas scaled */
export const LETTER_PX = 100;
export const LETTER_FONT = `700 ${LETTER_PX}px '${FAMILY}', serif`;

const RANGES = [
  [latin, 'U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+2000-206F, U+20AC, U+2122, U+2212'],
  [latinExt, 'U+0100-0130, U+0132-0151, U+0154-02BA, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+20A0-20AB, U+A720-A7FF'],
] as const;

const widths = new Map<string, number>();
let measure: OffscreenCanvasRenderingContext2D | null = null;
let loading: Promise<void> | null = null;

export function loadLetters(): Promise<void> {
  loading ??= (async () => {
    // A worker has its own set of fonts, which stands on the worker itself
    const fonts: FontFaceSet = typeof document === 'undefined' ? Reflect.get(self, 'fonts') : document.fonts;
    const faces = RANGES.map(([address, unicodeRange]) => new FontFace(FAMILY, `url(${address}) format('woff2')`, { weight: '400 900', unicodeRange }));
    await Promise.all(faces.map((face) => face.load()));
    for (const face of faces) fonts.add(face);
    widths.clear();
    measure = new OffscreenCanvas(1, 1).getContext('2d');
    if (measure) measure.font = LETTER_FONT;
  })().catch((err: unknown) => {
    loading = null;
    throw err;
  });
  return loading;
}

/** How wide a text is for letters of the size 1; a guess while they are not loaded */
export function textWidth(text: string): number {
  if (!measure) return text.length * 0.5;
  const known = widths.get(text) ?? measure.measureText(text).width / LETTER_PX;
  widths.set(text, known);
  return known;
}
