/**
 * A form inside a page that something was typed or chosen in asks before "Cancel",
 * the browser's back button or a link of the page gives it up (redesign, plan
 * 20261230_plan_redesign_foundation.md); before the tab closes the browser asks.
 * `watch` goes on an element around the form, `leave` closes at once or asks,
 * `question` stands beside the form. All three belong on the page.
 */
import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { later } from './Later';
import { leadsAway } from '../../lib/ui/leadsAway';

const WizardDialogs = later(() => import('./wizard/WizardDialogs'));

interface Unsaved {
  watch: { onInput: () => void; onChange: () => void; onClick: (event: MouseEvent) => void; className: string };
  /** Closes the form, or asks; says whether it is still open */
  leave: () => boolean;
  question: ReactNode;
}

/** Buttons that only show something else: tabs, menus, what folds open */
const SHOWS = '[role="tab"], [aria-haspopup], [aria-expanded], a';

/** `form` is what is being written, null while nothing is; `close` gives it up, `closeLabel` names the cross of the question */
export function useUnsaved(form: object | null, close: () => void, closeLabel: string): Unsaved {
  const typed = useRef(false);
  /** What was asked for: to close the form, or the page a link leads to */
  const [asking, setAsking] = useState<'close' | URL | null>(null);
  useEffect(() => {
    typed.current = false;
    setAsking(null);
    if (form === null) return;
    // After the page's own handlers: links that open something here have stopped the click
    const onClick = (event: globalThis.MouseEvent) => {
      if (!typed.current || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = event.target instanceof Element ? event.target.closest('a') : null;
      if (!link || !leadsAway(link, window.location.href)) return;
      event.preventDefault();
      setAsking(new URL(link.href));
    };
    const onLeave = (event: BeforeUnloadEvent) => {
      if (typed.current) event.preventDefault();
    };
    window.addEventListener('click', onClick);
    window.addEventListener('beforeunload', onLeave);
    return () => {
      window.removeEventListener('click', onClick);
      window.removeEventListener('beforeunload', onLeave);
    };
  }, [form]);
  const discard = () => {
    if (!(asking instanceof URL)) return close();
    typed.current = false;
    setAsking(null);
    window.location.assign(asking);
  };
  const mark = () => {
    typed.current = true;
  };
  return {
    watch: {
      onInput: mark,
      onChange: mark,
      // Another paper, a row moved or removed: buttons change the form as well
      onClick: (event) => {
        const button = event.target instanceof Element ? event.target.closest('button, [role="menuitem"]') : null;
        if (button && !button.matches(SHOWS)) mark();
      },
      className: 'contents',
    },
    leave: () => {
      if (typed.current) setAsking('close');
      else close();
      return typed.current;
    },
    question: asking && <WizardDialogs closeLabel={closeLabel} onDiscard={discard} onClose={() => setAsking(null)} />,
  };
}
