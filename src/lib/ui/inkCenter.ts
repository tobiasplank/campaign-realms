/**
 * Puts a short text exactly into the middle of its field: fonts center the
 * line, not what is drawn, and old style figures stand at different heights
 * (a 4 hangs below the line, a 6 rises above it). Works with every heading
 * font a member may choose.
 */
type InkMetrics = Pick<TextMetrics, 'width' | 'actualBoundingBoxLeft' | 'actualBoundingBoxRight' | 'actualBoundingBoxAscent' | 'actualBoundingBoxDescent' | 'fontBoundingBoxAscent' | 'fontBoundingBoxDescent'>;

/** How far the drawn text has to move from the middle of its line box to stand in it, in pixels */
export function inkShift(metrics: InkMetrics): { x: number; y: number } {
  // The baseline lies where ascent and descent share the line's height evenly
  const baseline = (metrics.fontBoundingBoxAscent - metrics.fontBoundingBoxDescent) / 2;
  return {
    x: metrics.width / 2 - (metrics.actualBoundingBoxRight - metrics.actualBoundingBoxLeft) / 2,
    y: (metrics.actualBoundingBoxAscent - metrics.actualBoundingBoxDescent) / 2 - baseline,
  };
}

/** Moves the element's text so its ink is centered, once its font is there */
export async function centerInk(element: HTMLElement): Promise<void> {
  const text = element.textContent ?? '';
  const { fontStyle, fontWeight, fontSize, fontFamily } = getComputedStyle(element);
  const font = `${fontStyle} ${fontWeight} ${fontSize} ${fontFamily}`;
  // Without the font the fallback is measured, which is what the page shows then
  await document.fonts.load(font, text).catch(() => undefined);
  const context = document.createElement('canvas').getContext('2d');
  if (!context) return;
  context.font = font;
  const { x, y } = inkShift(context.measureText(text));
  element.style.translate = `${x.toFixed(2)}px ${y.toFixed(2)}px`;
}
