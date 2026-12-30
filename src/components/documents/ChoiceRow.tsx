/** One row of a list to choose from: a circle at its end where one of them counts, a box where several may (redesign, stage 8) */
import type { ReactNode } from 'react';
import Icon from '../base/Icon';
import { chooseByArrow } from '../../lib/ui/choice-group';

interface ChoiceRowProps {
  /** Before the name: a symbol or a brush stroke */
  lead?: ReactNode;
  name: string;
  hint?: ReactNode;
  chosen: boolean;
  several?: boolean;
  disabled?: boolean;
  onChoose: () => void;
}

export default function ChoiceRow({ lead, name, hint, chosen, several = false, disabled = false, onChoose }: ChoiceRowProps) {
  return (
    <button type="button" role={several ? 'checkbox' : 'radio'} aria-checked={chosen} disabled={disabled} className="realm-docs-choice" onClick={onChoose} onKeyDown={several ? undefined : chooseByArrow}>
      {lead}
      <span className="min-w-0 flex-1">
        <span className="block font-semibold wrap-anywhere">{name}</span>
        {hint && <span className="block text-2xs text-fg-secondary">{hint}</span>}
      </span>
      <span className="realm-docs-choice__mark" aria-hidden="true">
        <Icon name="check" />
      </span>
    </button>
  );
}
