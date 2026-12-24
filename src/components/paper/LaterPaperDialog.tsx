/**
 * `PaperDialog` for pages (plan 20261221_plan_next_stage/07): fetched with its
 * styles right after the page has started, so hardly a click waits for it. A
 * paper opened before that shows as soon as both are there, with a note after
 * a moment that Escape takes back. When they can't be loaded, a toast says so
 * once a paper is opened and the paper counts as closed, so the next click
 * tries again.
 */
import { useEffect, useRef } from 'react';
import Icon from '../base/Icon';
import { later } from '../base/Later';
import { getTranslations } from '../../i18n';
import '../../i18n/parts/base';
import { pageLocale } from '../../i18n/load';
import { useDelayedFlag } from '../../lib/ui/useDelayedFlag';
import type { PaperDialogProps } from './PaperDialog';

function PaperOnItsWay({ open, onClose }: PaperDialogProps) {
  const waiting = useDelayedFlag(open);
  const latestClose = useRef(onClose);
  useEffect(() => {
    latestClose.current = onClose;
  });
  useEffect(() => {
    const cancel = (event: KeyboardEvent) => {
      if (event.key === 'Escape') latestClose.current();
    };
    window.addEventListener('keydown', cancel);
    return () => window.removeEventListener('keydown', cancel);
  }, []);
  return (
    <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center p-4" role="status">
      {waiting && (
        <p className="flex items-center gap-3 rounded-lg border border-line bg-canvas px-4 py-3 text-sm text-fg-secondary shadow-lg">
          <Icon name="loader" className="animate-spin text-accent" />
          {getTranslations(pageLocale()).ui.paperOpening}
        </p>
      )}
    </div>
  );
}

const PaperDialog = later(() => import('./PaperDialog'), { placeholder: PaperOnItsWay, failed: ({ onClose }: PaperDialogProps) => onClose() });

export default function LaterPaperDialog(props: PaperDialogProps) {
  useEffect(() => PaperDialog.preload(), []);
  // Closed before it is there, nothing waits for it any more; opened again, it is asked for again
  return props.open || PaperDialog.ready() ? <PaperDialog {...props} /> : null;
}
