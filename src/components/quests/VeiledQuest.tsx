/**
 * A quest meant for others: the reader only knows that it exists (plan
 * 20261212_plan_alpha_launch, section 18). Beside the plain list and below
 * the sealed papers.
 */
import Icon from '../base/Icon';
import { Veil } from '../codex/WikiDocView';
import '../../i18n/parts/campaign';
import '../../i18n/parts/codex';
import '../../i18n/parts/quests';
import type { TranslationDictionary } from '../../i18n/en';
import type { VeiledQuest } from '../../lib/quests';

type Dictionary = TranslationDictionary;
type Labels = Dictionary['quests'];

/** A quest meant for others, in the plain list: the reader only knows that it exists */
export function VeiledDetails({ entry, t, dictionary, categoryName }: { entry: VeiledQuest; t: Labels; dictionary: Dictionary; categoryName: (id: string) => string }) {
  return (
    <article className="space-y-4 rounded-lg border border-dashed border-line-subtle bg-surface p-5">
      <h2 className="flex items-center gap-2 font-serif text-xl font-bold text-fg-secondary">
        <Icon name="eye-off" />
        {t.veiledQuest}
      </h2>
      <p className="text-2xs text-fg-muted">
        {t.kinds[entry.payload.kind]} · {categoryName(entry.payload.category)}
      </p>
      <Veil size={4} block seed={entry.questId} hint={entry.payload.hint || undefined} label={dictionary.secretPassages.veilLabel} />
      <p className="text-xs text-fg-muted">{t.veiledHint}</p>
    </article>
  );
}

/** The words below a sealed letter or a sealed charter */
export function SealedText({ entry, t }: { entry: VeiledQuest; t: Labels }) {
  return (
    <>
      <h2 className="sr-only">{t.veiledQuest}</h2>
      <p>{entry.payload.paper === 'charter' ? t.sealed.charter : t.sealed.letter}</p>
      {entry.payload.hint && <p className="realm-paper__sealhint">{entry.payload.hint}</p>}
    </>
  );
}
