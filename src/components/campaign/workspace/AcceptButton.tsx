/**
 * Accepting something of a character whose name can't be read: with a second
 * click when at least its player is known, not at all otherwise. `NameHint`
 * stands beside it and says what is known.
 */
import Button from '../../base/Button';
import ConfirmButton from '../../base/ConfirmButton';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/base';
import '../../../i18n/parts/unnamed';
import { mayAccept, type NameState } from '../../../lib/campaign/nameState';
import { formatMessage } from '../../../lib/ui/format';

interface AcceptButtonProps {
  state: NameState;
  label: string;
  busy: boolean;
  disabled: boolean;
  onAccept: () => void;
  /** `ghost`: bold words, where a painted button would be one too many */
  variant?: 'primary' | 'ghost';
  dictionary: TranslationDictionary;
}

export function AcceptButton({ state, label, busy, disabled, onAccept, variant = 'primary', dictionary }: AcceptButtonProps) {
  const shared = { size: 'sm', variant, icon: variant === 'primary' ? 'check' : undefined, busy, disabled: disabled || !mayAccept(state) } as const;
  if (typeof state === 'object') {
    return (
      <ConfirmButton {...shared} confirmLabel={dictionary.unnamed.acceptAnyway} onConfirm={onAccept}>
        {label}
      </ConfirmButton>
    );
  }
  return (
    <Button {...shared} onClick={onAccept}>
      {label}
    </Button>
  );
}

export function NameHint({ state, dictionary }: { state: NameState; dictionary: TranslationDictionary }) {
  if (state === 'named') return null;
  const t = dictionary.unnamed;
  return <p className="text-2xs text-warning">{state === 'unread' ? dictionary.ui.nameUnread : state === 'nobody' ? t.unknown : formatMessage(t.ofPlayer, state)}</p>;
}
