/**
 * Which paper the content lies on (plan 20261221_plan_next_stage/02, phase
 * 6): buttons and menus inside an opened paper take its look, the same
 * components outside a paper look like the rest of the app (null).
 */
import { createContext, useContext } from 'react';
import type { OpenPaperLook } from '../../lib/paper/play';

export const PaperContext = createContext<OpenPaperLook | null>(null);
export const usePaper = (): OpenPaperLook | null => useContext(PaperContext);
