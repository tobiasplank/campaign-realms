/** The head of a form that takes the place of a list or an entry: the way out, what it is and whom it is about (FormPage.tsx) */
import type { Ref } from 'react';
import Button from './Button';
import '../../styles/campaign.css';

interface FormHeadProps {
  title: string;
  about?: string;
  cancel: string;
  busy: boolean;
  onCancel: () => void;
  ref?: Ref<HTMLHeadingElement>;
}

export default function FormHead({ title, about, cancel, busy, onCancel, ref }: FormHeadProps) {
  return (
    <header className="realm-on-picture space-y-1">
      <Button type="button" variant="ghost" size="sm" icon="arrow-left" className="-ml-2" onClick={onCancel} disabled={busy}>
        {cancel}
      </Button>
      <h1 ref={ref} tabIndex={-1} className="realm-module-header__title">
        {title}
      </h1>
      {about && <p>{about}</p>}
    </header>
  );
}
