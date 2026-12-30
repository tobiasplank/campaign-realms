/**
 * A form inside a page that something was typed or chosen in asks before "Cancel" or
 * the browser's back button gives it up (redesign, plan
 * 20261230_plan_redesign_foundation.md). `watch` goes on an element around the
 * form, `leave` closes at once or asks, `question` stands beside the form.
 */
import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { later } from './Later';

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
  const [asking, setAsking] = useState(false);
  useEffect(() => {
    typed.current = false;
    setAsking(false);
  }, [form]);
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
      if (typed.current) setAsking(true);
      else close();
      return typed.current;
    },
    question: asking && <WizardDialogs closeLabel={closeLabel} onDiscard={close} onClose={() => setAsking(false)} />,
  };
}
