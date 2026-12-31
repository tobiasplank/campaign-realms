/**
 * A quest meant for others: the reader only knows that it exists (plan
 * 20261212_plan_alpha_launch, section 18). Below the sealed papers.
 */
import '../../i18n/parts/quests';
import type { TranslationDictionary } from '../../i18n/en';
import type { VeiledQuest } from '../../lib/quests';

type Labels = TranslationDictionary['quests'];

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
