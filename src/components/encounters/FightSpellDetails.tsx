/**
 * A spell looked up in the spellbook of a running fight: the details the
 * character sheet shows, without casting it. Loaded when the first "i" is
 * pressed.
 */
import { useMemo } from 'react';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/base';
import '../../i18n/parts/characters';
import type { SpellAction } from '../../lib/encounters/spellActions';
import type { DerivedSheet } from '../../lib/encounters/initiative';
import DetailDrawer from '../base/DetailDrawer';
import { createRulesLabels } from '../character/labels';
import SpellDetailBody from '../character/sheet/SpellDetailBody';
import SpellPicture, { spellSubtitle } from '../character/SpellPicture';

interface FightSpellDetailsProps {
  spell: SpellAction;
  derived: DerivedSheet;
  dictionary: TranslationDictionary;
  lang: string;
  onClose: () => void;
}

export default function FightSpellDetails({ spell, derived, dictionary, lang, onClose }: FightSpellDetailsProps) {
  const { sheet, content } = derived;
  const labels = useMemo(() => createRulesLabels(dictionary, lang, content), [dictionary, lang, content]);
  const entry = content.get('spell', spell.entry.ref);
  return (
    <DetailDrawer open={entry !== null} title={spell.name} subtitle={entry ? spellSubtitle(entry, dictionary) : undefined} picture={entry && <SpellPicture spell={entry} />} onClose={onClose} closeLabel={dictionary.ui.close}>
      {entry && <SpellDetailBody spell={entry} entry={spell.entry} sheet={sheet} stats={spell.stats} content={content} labels={labels} dictionary={dictionary} locale={lang} />}
    </DetailDrawer>
  );
}
