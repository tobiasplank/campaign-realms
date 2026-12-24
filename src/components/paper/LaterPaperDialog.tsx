/**
 * `PaperDialog` for pages (plan 20261221_plan_next_stage/07): fetched with its
 * styles right after the page has started, so hardly a click waits for it. A
 * paper opened before that shows as soon as both are there. When they can't be
 * loaded, a toast says so once a paper is opened and the paper counts as closed,
 * so the next click tries again.
 */
import { useEffect, useState } from 'react';
import { later } from '../base/Later';
import type { PaperDialogProps } from './PaperDialog';

const PaperDialog = later(() => import('./PaperDialog'), { failed: ({ onClose }: PaperDialogProps) => onClose() });

export default function LaterPaperDialog(props: PaperDialogProps) {
  const { open } = props;
  const [shown, setShown] = useState({ open, count: open ? 1 : 0 });
  // Counts the openings: only a new dialog asks again for files that failed to load
  if (shown.open !== open) setShown({ open, count: open ? shown.count + 1 : shown.count });
  useEffect(() => PaperDialog.preload(), []);
  return shown.count > 0 ? <PaperDialog key={shown.count} {...props} /> : null;
}
