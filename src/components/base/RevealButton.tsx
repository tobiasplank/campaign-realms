/**
 * The eye at the end of a password in islands (TextField): shows what was
 * typed and hides it again, at the latest when the form is sent. Same look and
 * behavior as in Input.astro (src/lib/ui/reveal.ts).
 */
import '../../i18n/parts/base';
import { useEffect, useRef } from 'react';
import Icon from './Icon';
import { getTranslations } from '../../i18n';
import { pageLocale } from '../../i18n/load';

export default function RevealButton({ shown, disabled, onChange }: { shown: boolean; disabled: boolean; onChange: (shown: boolean) => void }) {
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const form = button.current?.form;
    if (!shown || !form) return;
    const hide = () => onChange(false);
    form.addEventListener('submit', hide, true);
    return () => form.removeEventListener('submit', hide, true);
  }, [shown, onChange]);

  return (
    <button ref={button} type="button" className="realm-reveal" disabled={disabled} aria-label={getTranslations(pageLocale()).ui.showPassword} aria-pressed={shown} onClick={() => onChange(!shown)}>
      <Icon name={shown ? 'eye-off' : 'eye'} />
    </button>
  );
}
