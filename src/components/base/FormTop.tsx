/**
 * The way out and "Save" at the top of a long form. Both stay in view while
 * the page scrolls, so nobody has to look for the button at the end of the
 * form; that one stays and does the same. Stands directly in the form, before
 * its title.
 */
import { useRef } from 'react';
import Button from './Button';
import { useStuck } from '../../lib/ui/useStuck';
import '../../styles/campaign.css';

interface FormTopProps {
  cancel: string;
  onCancel: () => void;
  /** Missing where a form can't be saved yet */
  save?: string;
  /** Without it the button submits the form, like the one at its end */
  onSave?: () => void;
  busy: boolean;
}

export default function FormTop({ cancel, onCancel, save, onSave, busy }: FormTopProps) {
  const bar = useRef<HTMLDivElement>(null);
  const { sentinel, stuck } = useStuck(bar);
  return (
    <>
      <div ref={sentinel} aria-hidden="true" />
      <div ref={bar} className="realm-on-picture realm-form-top" data-stuck={stuck || undefined}>
        <Button type="button" variant="ghost" size="sm" icon="arrow-left" className="-ml-2" onClick={onCancel} disabled={busy}>
          {cancel}
        </Button>
        {save && (
          <Button type={onSave ? 'button' : 'submit'} variant="ghost" size="sm" className="-mr-2 shrink-0" onClick={onSave} busy={busy}>
            {save}
          </Button>
        )}
      </div>
    </>
  );
}
