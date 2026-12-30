/**
 * "Read up" in the fight's action panel (plan 20261229_plan_fight_field.md):
 * the words, weapons, features and slow spells of a category, folded until
 * somebody wants them, and what they mean for the character. Also opens the
 * details of a weapon from its card. Loads once the page has nothing else to
 * do.
 */
import { useMemo, useState } from 'react';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/base';
import '../../i18n/parts/characters';
import '../../i18n/parts/fightField';
import '../../i18n/parts/terms';
import '../../i18n/parts/vocabulary';
import type { DerivedSheet } from '../../lib/encounters/initiative';
import type { FeatureAction } from '../../lib/encounters/features';
import type { SpellAction } from '../../lib/encounters/spellActions';
import type { WeaponFacts } from '../../lib/encounters/weaponFacts';
import { localDice } from '../../lib/play/dice';
import { sneakOf } from '../../lib/play/sneakAttack';
import { STANDARD_ACTIONS } from '../../lib/play/standardActions';
import { textsMatch } from '../../lib/sheetSearch/search';
import { plainTerm, termName, termText, type TermId } from '../../lib/terms/terms';
import { formatMessage } from '../../lib/ui/format';
import DetailDrawer from '../base/DetailDrawer';
import Icon from '../base/Icon';
import RulesText from '../base/RulesText';
import { createRulesLabels, featureDescription, featureName } from '../character/labels';
import { EntryNotice } from '../content/SrdNotice';
import TermExplain from '../terms/TermExplain';
import WeaponTerms from '../terms/WeaponTerms';
import { signed } from './actionTexts';
import { Fold } from './ActionCards';
import type { FieldCategory } from './actionPanel';
import type { OwnPlay } from './CharacterLink';
import '../../styles/fight.css';
import styles from '../../styles/terms.late.css?url';

export { styles };

interface FightReadingProps {
  dictionary: TranslationDictionary;
  lang: string;
  category: FieldCategory;
  /** What the search asks for; then every category is searched and nothing is folded */
  query: string;
  /** The search found nothing else in the panel */
  alone: boolean;
  derived: DerivedSheet;
  weapons: readonly WeaponFacts[];
  spells: readonly SpellAction[];
  features: readonly FeatureAction[];
  play: OwnPlay | undefined;
  concentration: string | null;
  onSpell: (spell: SpellAction) => void;
  /** Weapon whose card asked for its details */
  weapon: string | null;
  onWeaponClosed: () => void;
}

interface Item {
  key: string;
  category: FieldCategory;
  name: string;
  detail: string;
  words: string[];
  open: () => void;
}

type Open = { kind: 'term'; id: TermId } | { kind: 'text'; name: string; text: string; ref?: string };

const SPELL_TERMS: readonly TermId[] = ['cantrip', 'slots', 'free', 'concentration', 'ritual', 'save', 'dc'];
const ACTION_TERMS: readonly TermId[] = ['action', 'bonus', 'reaction'];
const CHECK_TERMS: readonly TermId[] = ['advantage', 'disadvantage', 'save', 'dc', 'proficiency', 'ac'];

export default function FightReading({ dictionary, lang, category, query, alone, derived, weapons, spells, features, play, concentration, onSpell, weapon, onWeaponClosed }: FightReadingProps) {
  const { sheet, content } = derived;
  const t = dictionary.fightField;
  const texts = t.reading;
  const [open, setOpen] = useState<Open | null>(null);
  const labels = useMemo(() => createRulesLabels(dictionary, lang, content), [dictionary, lang, content]);
  const items = useMemo((): Item[] => {
    const term = (group: FieldCategory, id: TermId): Item => {
      const name = termName(id, dictionary);
      const detail = plainTerm(termText(id, dictionary, undefined, lang));
      return { key: `${group}:${id}`, category: group, name, detail, words: [name], open: () => setOpen({ kind: 'term', id }) };
    };
    const main = weapons.filter((entry) => !entry.second);
    const ofWeapons = [...new Set<TermId>(main.flatMap((entry): TermId[] => [...(entry.mastery ? [entry.mastery] : []), ...(entry.ranged ? (['ranged'] as const) : []), ...(entry.attack.distance ? (['range'] as const) : []), ...entry.properties]))];
    const acting = new Set(features.map((feature) => feature.key));
    return [
      ...[...(sneakOf(sheet, content) ? (['sneak'] as const) : []), 'opportunity' as const, ...ofWeapons].map((id) => term('attacks', id)),
      ...spells.flatMap((spell): Item[] => (spell.longCast ? [{ key: `spell:${spell.entry.ref}`, category: 'spells', name: spell.name, detail: formatMessage(texts.longCast, { time: spell.longCast }), words: [spell.name], open: () => onSpell(spell) }] : [])),
      ...(spells.length > 0 ? SPELL_TERMS.map((id) => term('spells', id)) : []),
      ...ACTION_TERMS.map((id) => term('actions', id)),
      ...STANDARD_ACTIONS.map((action): Item => {
        const { name, summary } = dictionary.characters.sheet.actions[action];
        return { key: `act:${action}`, category: 'actions', name, detail: summary, words: [name], open: () => setOpen({ kind: 'text', name, text: summary }) };
      }),
      ...sheet.features.flatMap((feature): Item[] => {
        const text = featureDescription(feature, content, labels);
        if (acting.has(feature.key) || !text) return [];
        const name = featureName(feature, content, labels);
        return [{ key: `feature:${feature.ref}:${feature.key}`, category: 'actions', name, detail: texts.feature, words: [name], open: () => setOpen({ kind: 'text', name, text, ref: feature.ref }) }];
      }),
      ...CHECK_TERMS.map((id) => term('checks', id)),
    ];
  }, [dictionary, lang, weapons, spells, features, sheet, content, labels, texts, onSpell]);

  const searching = query.trim() !== '';
  const seen = new Set<string>();
  const shown = searching
    ? // A word of two categories shows once
      items.filter((item) => textsMatch(query, item.words) && !seen.has(item.name) && seen.add(item.name))
    : items.filter((item) => item.category === category);
  const list = (
    <ul className="realm-reading">
      {shown.map((item) => (
        <li key={item.key}>
          <button type="button" className="realm-reading__item" aria-haspopup="dialog" onClick={item.open}>
            <span className="min-w-0 flex-1">
              <span className="block font-semibold text-heading">{item.name}</span>
              <span className="line-clamp-2 text-xs text-fg-secondary">{item.detail}</span>
            </span>
            <Icon name="info" className="shrink-0 text-fg-muted" />
          </button>
        </li>
      ))}
    </ul>
  );
  const own = { sheet, content, weapons, spells, features, concentration, ...(play ? { play: { state: play.state, limits: play.limits } } : {}) };
  const looked = weapon === null ? undefined : weapons.find((entry) => entry.weapon === weapon);
  const { damageTypes } = dictionary.vocabulary;

  return (
    <>
      {searching && shown.length === 0 && alone && (
        <p className="text-sm text-fg-secondary" role="status">
          {formatMessage(t.none, { query: query.trim() })}
        </p>
      )}
      {shown.length > 0 &&
        (searching ? (
          <section className="space-y-2" aria-label={texts.title}>
            <h4 className="realm-field-heading">
              <Icon name="book-open" />
              {texts.title}
            </h4>
            {list}
          </section>
        ) : (
          <Fold icon="book-open" label={texts.title} detail={texts[category]}>
            {list}
          </Fold>
        ))}
      <DetailDrawer open={open !== null} title={open ? (open.kind === 'term' ? termName(open.id, dictionary) : open.name) : ''} onClose={() => setOpen(null)} closeLabel={dictionary.ui.close}>
        {open?.kind === 'term' && <TermExplain key={open.id} id={open.id} dictionary={dictionary} locale={lang} own={own} />}
        {open?.kind === 'text' && <RulesText text={open.text} />}
        {open?.kind === 'text' && open.ref && <EntryNotice dictionary={dictionary} entry={{ ref: open.ref }} className="mt-4" />}
      </DetailDrawer>
      <DetailDrawer
        open={looked !== undefined}
        title={looked?.weapon ?? ''}
        subtitle={looked && `${signed(looked.attack.attackBonus)} · ${localDice(looked.attack.damage, dictionary.characters.rolls)} ${damageTypes[looked.attack.damageType]}`}
        onClose={onWeaponClosed}
        closeLabel={dictionary.ui.close}
      >
        {looked && <WeaponTerms key={looked.weapon} weapon={looked.attack.ref} sheet={sheet} content={content} dictionary={dictionary} locale={lang} />}
      </DetailDrawer>
    </>
  );
}
