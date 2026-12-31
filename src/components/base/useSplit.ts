/**
 * Whether a list and what is open of it stand side by side (`.realm-split` in
 * campaign.css, 1024px and more). Narrower, one takes the place of the other
 * (redesign, plan 20261230_plan_redesign_foundation.md).
 */
import { useWide } from '../../lib/ui/useWide';

export const useSplit = (): boolean => useWide('64rem');
