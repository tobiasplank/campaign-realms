/**
 * Maps this page has put on the table (plan 07b), to tell later whether
 * something of them was hidden again. Only while the page is open: nothing of
 * it is stored.
 */
import type { MapSheet } from './mapSheet';

const shown = new Map<string, MapSheet>();

export const keepShown = (state: string, sheet: MapSheet): void => void shown.set(state, sheet);
export const shownSheet = (state: string): MapSheet | null => shown.get(state) ?? null;
