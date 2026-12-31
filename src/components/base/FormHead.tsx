/** The head of a form that takes the place of a list or an entry: the way out, what it is and whom it is about (FormPage.tsx) */
import type { Ref } from 'react';
import FormTop from './FormTop';
import '../../styles/campaign.css';

interface FormHeadProps {
  title: string;
  about?: string;
  cancel: string;
  /** "Save" beside the way out; missing where the form can't be saved yet */
  save?: string;
  /** Without it the button submits the form around it */
  onSave?: () => void;
  busy: boolean;
  onCancel: () => void;
  ref?: Ref<HTMLHeadingElement>;
}

export default function FormHead({ title, about, cancel, save, onSave, busy, onCancel, ref }: FormHeadProps) {
  return (
    <>
      <FormTop cancel={cancel} onCancel={onCancel} save={save} onSave={onSave} busy={busy} />
      <header className="realm-on-picture space-y-1">
        <h1 ref={ref} tabIndex={-1} className="realm-module-header__title">
          {title}
        </h1>
        {about && <p>{about}</p>}
      </header>
    </>
  );
}
