/**
 * Which part of a long page one reads (the contents of the legal pages,
 * LegalLayout.astro): the last one whose heading passed the upper third of
 * the window. A part chosen from the contents counts until the reader moves:
 * behind a short one the next heading has passed that line too, and the last
 * ones never reach it.
 */
export function partInView(parts: readonly { id: string; top: number }[], view: { height: number; ended: boolean; chosen: string | null }): string | null {
  if (view.chosen !== null && parts.some((part) => part.id === view.chosen)) return view.chosen;
  const passed = parts.filter((part) => part.top < view.height / 3);
  return ((view.ended ? parts : passed).at(-1) ?? parts[0])?.id ?? null;
}
