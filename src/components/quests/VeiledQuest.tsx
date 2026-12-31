/**
 * A quest meant for others: the reader knows its title and maybe a hint
 * (plan 20261212_plan_alpha_launch, section 18). Below the sealed papers.
 */
import '../../i18n/parts/quests';
import type { TranslationDictionary } from '../../i18n/en';
import type { VeiledQuest } from '../../lib/quests';

type Labels = TranslationDictionary['quests'];

/** The words below a sealed letter or a sealed charter */
export function SealedText({ entry, t }: { entry: VeiledQuest; t: Labels }) {
  return (
    <>
      {entry.payload.title ? <h2 className="realm-paper__sealtitle">{entry.payload.title}</h2> : <h2 className="sr-only">{t.veiledQuest}</h2>}
      <p>{entry.payload.paper === 'charter' ? t.sealed.charter : t.sealed.letter}</p>
      {entry.payload.hint && <p className="realm-paper__sealhint">{entry.payload.hint}</p>}
    </>
  );
}
