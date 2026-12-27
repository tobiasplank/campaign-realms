/**
 * What a log entry about a pursuit, a grab or tearing loose says (plan
 * documentation/20261221_plan_next_stage/05_pursuits_and_factions.md, phase
 * 4); loads with the first such entry. The words come from chaseLog.ts.
 */
import type { Locale } from '../../i18n';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/characters';
import '../../i18n/parts/chase';
import '../../i18n/parts/complications';
import { chaseLogLines } from '../../lib/encounters/chaseLog';
import { entryText } from '../../lib/encounters/complications';
import type { LogAction } from '../../lib/encounters/fightLog';
import type { Say } from '../../lib/ui/address';

interface ChaseLogLineProps {
  action: LogAction;
  dictionary: TranslationDictionary;
  lang: Locale;
  say: Say;
}

export default function ChaseLogLine({ action, dictionary, lang, say }: ChaseLogLineProps) {
  const [first, ...more] = chaseLogLines(action, { t: dictionary.chase.log, abilities: dictionary.rules.abilities, skills: dictionary.rules.skills, lang, say, entryText: (entry) => entryText(entry, dictionary.complications.entries) });
  return (
    <>
      <span className="text-fg">{first}</span>
      {more.map((line) => (
        <span key={line} className="block text-fg-secondary">
          {line}
        </span>
      ))}
    </>
  );
}
