/**
 * Tables in rich text (plan 20261221_plan_next_stage/04, FB-22): the shape
 * wiki articles (`doc.ts`) and planning entries (`lib/planning/doc.ts`)
 * share. A `table` holds `tableRow`s, a row `tableHeader`s and `tableCell`s,
 * a cell blocks. Column widths are never stored.
 */

export const CELL_ALIGNS = ['left', 'center', 'right'] as const;
export type CellAlign = (typeof CELL_ALIGNS)[number];

export interface CellAttrs {
  colspan?: number;
  rowspan?: number;
  align?: CellAlign;
}

const SPAN_MAX = 100;

const parseSpan = (value: unknown): number | null => (value === undefined || value === null ? 1 : typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= SPAN_MAX ? value : null);

/** Attributes of a cell without defaults; null when a span is out of range */
export function parseCellAttrs(attrs: Record<string, unknown>): CellAttrs | null {
  const colspan = parseSpan(attrs.colspan);
  const rowspan = parseSpan(attrs.rowspan);
  if (colspan === null || rowspan === null) return null;
  const align = CELL_ALIGNS.find((value) => value === attrs.align);
  return { ...(colspan > 1 ? { colspan } : {}), ...(rowspan > 1 ? { rowspan } : {}), ...(align ? { align } : {}) };
}

export const isCell = (type: string): boolean => type === 'tableHeader' || type === 'tableCell';

/** Tables and their rows: their children are never cut out or added one by one, or the columns would shift */
export const isTableFrame = (type: string | undefined): boolean => type === 'table' || type === 'tableRow';
