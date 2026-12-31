/**
 * The page of a form that opens in place of a list or an entry: the way out,
 * what it is, its fields and the one painted button (redesign, plan
 * 20261230_plan_redesign_foundation.md).
 */
import { useEffect, useRef, type ReactNode } from 'react';
import Alert from './Alert';
import Button from './Button';
import FormHead from './FormHead';
import '../../styles/campaign.css';

interface FormPageProps {
  title: string;
  about?: string;
  cancel: string;
  save: string;
  busy: boolean;
  error: string | null;
  onCancel: () => void;
  onSubmit: () => void;
  children: ReactNode;
}

export default function FormPage({ title, about, cancel, save, busy, error, onCancel, onSubmit, children }: FormPageProps) {
  const top = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    top.current?.closest('form')?.scrollIntoView({ block: 'start' });
    top.current?.focus({ preventScroll: true });
  }, []);
  return (
    <form
      className="scroll-mt-24 space-y-8"
      data-own-head
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
    >
      <FormHead ref={top} title={title} about={about} cancel={cancel} save={save} busy={busy} onCancel={onCancel} />
      <div className="max-w-3xl space-y-6">
        {children}
        {error && <Alert tone="danger">{error}</Alert>}
        <Button type="submit" variant="primary" busy={busy} className="max-sm:w-full">
          {save}
        </Button>
      </div>
    </form>
  );
}
