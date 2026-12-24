/** Hidden passages and veils for the writing inside a document, on the open paper and in the preview (plan 20261221_plan_next_stage/07, phase 2) */
import { useMemo, type ReactNode } from 'react';
import { VeilProvider } from '../mentions/mentions';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/campaign';
import '../../i18n/parts/codex';
import type { VeilHints } from '../../lib/textFragments/fragment';
import { formatMessage } from '../../lib/ui/format';
import { audienceLabel } from '../../lib/wiki/audience';

export interface DocumentNames {
  parties: ReadonlyMap<string, string>;
  characters: ReadonlyMap<string, string>;
}

interface PassagesProps {
  passages: readonly { id: string; audience: string; text: string }[];
  hints: VeilHints | undefined;
  names: DocumentNames;
  dictionary: TranslationDictionary;
  children: ReactNode;
}

export function DocumentPassages({ passages, hints, names, dictionary, children }: PassagesProps) {
  const scope = useMemo(
    () => ({
      passages: new Map(passages.map((passage) => [passage.id, passage.text])),
      hints,
      veilLabel: dictionary.secretPassages.veilLabel,
      secretTitle: (id: string) => {
        const passage = passages.find((entry) => entry.id === id);
        const { dmOnly, unknown } = dictionary.codex.audience;
        return passage && formatMessage(dictionary.secretPassages.onlyFor, { audience: audienceLabel(passage.audience, names, { dmOnly, unknown }) });
      },
    }),
    [passages, hints, names, dictionary],
  );
  return <VeilProvider value={scope}>{children}</VeilProvider>;
}
