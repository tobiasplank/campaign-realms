/**
 * After a rest: one quiet line that asks whether the player wants to change
 * what the rules let change now (prepared spells, Weapon Mastery, ...). The
 * choices themselves (`RestChoicesPanel`) open only on request; who goes on
 * playing just leaves the line.
 */
import Button from '../base/Button';
import Icon from '../base/Icon';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/restChoices';

interface RestQuestionProps {
  /** What the rest lets change: only prepared spells, or other choices too */
  about: 'spells' | 'choices';
  /** Someone else's character, as DM roles see it */
  others?: boolean;
  onChange: () => void;
  onKeep: () => void;
  dictionary: TranslationDictionary;
}

export default function RestQuestion({ about, others, onChange, onKeep, dictionary }: RestQuestionProps) {
  const t = dictionary.restChoices.ask;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border border-line-subtle bg-surface-sunken px-3 py-1.5" role="status">
      <p className="flex min-w-0 flex-1 basis-60 items-center gap-2 text-xs text-fg-secondary">
        <Icon name="bed" className="shrink-0 text-fg-muted" />
        {(others ? t.others : t)[about]}
      </p>
      <span className="flex items-center gap-1">
        <Button variant="ghost" size="sm" onClick={onChange}>
          {t.change}
        </Button>
        <Button variant="ghost" size="sm" onClick={onKeep}>
          {t.keep}
        </Button>
      </span>
    </div>
  );
}
