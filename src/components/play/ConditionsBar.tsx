/**
 * Conditions in the header of the character page: a chip per active
 * condition (a click shows its rules, the cross removes a condition the
 * player set) and a drawer to set conditions and the Exhaustion level, with
 * a search over the condition names in every language. Conditions that
 * come with another one or with 0 hit points show without a cross.
 * Companions use it without Exhaustion; the sheet's head shows one line in
 * place of the chips (`row`).
 */
import { useCallback, useMemo, useState } from 'react';
import Button from '../base/Button';
import DetailDrawer from '../base/DetailDrawer';
import Icon from '../base/Icon';
import SearchField from '../base/SearchField';
import Toggle from '../base/Toggle';
import { useAllTranslations } from '../../i18n/useAllTranslations';
import '../../i18n/parts/base';
import '../../i18n/parts/characters';
import '../../i18n/parts/vocabulary';
import type { TranslationDictionary } from '../../i18n/en';
import { EXHAUSTION_MAX, TOGGLE_CONDITIONS, type ActiveCondition, type ToggleCondition } from '../../lib/play/conditions';
import { searchWords, wordMatches } from '../../lib/sheetSearch/search';
import type { Condition } from '../../lib/srd/schema';
import { formatMessage } from '../../lib/ui/format';
import { formatMeasure } from '../../lib/ui/units';
import '../../styles/play.css';
import '../../styles/sheet.css';

/** Come up most often at the table */
const COMMON: readonly ToggleCondition[] = ['poisoned', 'charmed', 'blinded', 'prone', 'frightened'];

const isToggle = (condition: Condition): condition is ToggleCondition => condition !== 'exhaustion';

interface ConditionsBarProps {
  /** Conditions the player set */
  set: readonly ToggleCondition[];
  onSet: (condition: ToggleCondition, on: boolean) => void;
  /** Exhaustion level and its setter; without it the drawer has no Exhaustion */
  exhaustion?: { level: number; onChange: (level: number) => void };
  active: readonly ActiveCondition[];
  dictionary: TranslationDictionary;
  /** Language of the page, for `row` */
  lang?: string;
  disabled?: boolean;
  /** Drawer title and hint, when they are not about the character */
  title?: string;
  hint?: string;
  /** One line of the sheet's head that names the active ones and opens the window, instead of chips */
  row?: boolean;
}

export default function ConditionsBar({ set: setList, onSet, exhaustion: exhaustionControl, active, dictionary, lang, disabled = false, title, hint, row = false }: ConditionsBarProps) {
  const t = dictionary.characters.conditions;
  const names = dictionary.vocabulary.conditions;
  const [open, setOpen] = useState(false);
  const [detail, setDetail] = useState<Condition | null>(null);
  const [query, setQuery] = useState('');
  const closeManage = useCallback(() => setOpen(false), []);
  const closeDetail = useCallback(() => setDetail(null), []);
  const exhaustion = exhaustionControl?.level ?? 0;
  const set = new Set(setList);

  // Condition names in every language, for the search in the drawer (the other languages load when it opens)
  const languages = useAllTranslations(open);
  const searchable = useMemo(
    () =>
      new Map(
        TOGGLE_CONDITIONS.map((condition) => [condition, languages.flatMap(({ dictionary: each }) => searchWords(each.vocabulary.conditions[condition]))]),
      ),
    [languages],
  );
  const tokens = searchWords(query);
  const matching = TOGGLE_CONDITIONS.filter((condition) => tokens.every((token) => (searchable.get(condition) ?? []).some((word) => wordMatches(token, word))));
  // Without a search the set and the common ones come first, the others on request; the order holds while the window is open
  const [first, setFirst] = useState<readonly ToggleCondition[]>([]);
  const [all, setAll] = useState(false);
  const listed = tokens.length > 0 ? matching : all ? [...first, ...matching.filter((condition) => !first.includes(condition))] : first;
  const openManage = () => {
    setFirst([...TOGGLE_CONDITIONS.filter((condition) => set.has(condition)), ...COMMON.filter((condition) => !set.has(condition))]);
    setAll(false);
    setOpen(true);
  };

  const label = (condition: Condition) => (condition === 'exhaustion' ? formatMessage(t.exhaustionLevel, { level: exhaustion }) : names[condition]);
  const origin = (entry: ActiveCondition | undefined) =>
    !entry?.from ? undefined : entry.from === 'zero-hp' ? t.fromZeroHp : formatMessage(t.fromCondition, { name: names[entry.from] });
  const exhaustionStepper = exhaustionControl && (
    <div className="realm-surface flex items-center justify-between gap-2 px-3 py-2" role="group" aria-label={t.exhaustion}>
      <Button icon="minus" aria-label={t.exhaustionDown} disabled={exhaustion <= 0} onClick={() => exhaustionControl.onChange(exhaustion - 1)} />
      <p className="min-w-0 text-center" aria-live="polite">
        <span className="block font-serif text-lg font-medium">{exhaustion === 0 ? t.none : formatMessage(t.exhaustionStep, { level: exhaustion })}</span>
        {exhaustion > 0 && <span className="block text-xs text-fg-secondary">{exhaustion >= EXHAUSTION_MAX ? t.exhaustionDead : formatMessage(t.exhaustionEffect, { rolls: exhaustion * 2, speed: formatMeasure(exhaustion * 5, 'foot') })}</span>}
      </p>
      <Button icon="plus" aria-label={t.exhaustionUp} disabled={exhaustion >= EXHAUSTION_MAX} onClick={() => exhaustionControl.onChange(exhaustion + 1)} />
    </div>
  );
  const detailEntry = active.find((entry) => entry.condition === detail);

  // The line has room for two; the window names them all
  const shownNames = active.map((entry) => label(entry.condition));
  const shortList =
    shownNames.length === 0
      ? t.none
      : shownNames.length > 2
        ? new Intl.ListFormat(lang, { type: 'conjunction' }).format([shownNames[0], formatMessage(dictionary.ui.andMore, { count: shownNames.length - 1 })])
        : new Intl.ListFormat(lang, { type: 'unit', style: 'short' }).format(shownNames);

  const chips = active.map((entry) => {
        const condition = entry.condition;
        return (
          <span key={entry.condition} className={`realm-condition${entry.from ? ' realm-condition--derived' : ''}`} title={origin(entry)}>
            <button type="button" className="realm-condition__name" aria-label={formatMessage(t.details, { name: label(entry.condition) })} onClick={() => setDetail(entry.condition)}>
              {label(entry.condition)}
            </button>
            {entry.from === null && isToggle(condition) && (
              <button
                type="button"
                className="realm-chip__remove"
                aria-label={formatMessage(t.remove, { name: names[entry.condition] })}
                disabled={disabled}
                onClick={() => onSet(condition, false)}
              >
                <Icon name="close" />
              </button>
            )}
          </span>
        );
      });
  const manage = (
    <Button variant="ghost" size="sm" icon="plus" aria-label={exhaustionControl ? t.manageLabel : (title ?? t.manageLabel)} disabled={disabled} onClick={openManage}>
        {t.manage}
      </Button>
  );

  return (
    <div className={row ? undefined : 'flex flex-wrap items-center gap-2'}>
      {row ? (
        <button type="button" className="realm-sheet-line" aria-haspopup="dialog" disabled={disabled} onClick={openManage}>
          <Icon name="heart-pulse" className="text-fg-muted" />
          <span className="flex-1">{t.heading}</span>
          <span className="min-w-0 text-right font-bold">{shortList}</span>
          <Icon name="chevron-right" className="text-fg-muted" />
        </button>
      ) : (
        <>
          {/* The button already says "Conditions"; the heading only introduces chips */}
          {active.length > 0 && <span className="text-2xs text-fg-muted">{t.heading}</span>}
          {chips}
          {manage}
        </>
      )}

      <DetailDrawer open={open} title={title ?? t.drawerTitle} onClose={closeManage} closeLabel={dictionary.ui.close}>
        <div className="space-y-5">
          {/* What comes with another one or with 0 hit points can't be switched off, so it is only named */}
          {row && active.some((entry) => entry.from) && (
            <ul className="realm-surface realm-list-rule px-4">
              {active
                .filter((entry) => entry.from)
                .map((entry) => (
                  <li key={entry.condition} className="py-2.5">
                    <p className="text-sm font-semibold text-fg">{label(entry.condition)}</p>
                    <p className="text-2xs text-fg-muted">{origin(entry)}</p>
                    <p className="text-xs text-fg-secondary">{t.rules[entry.condition]}</p>
                  </li>
                ))}
            </ul>
          )}
          <SearchField label={t.search} hideLabel value={query} onChange={setQuery} placeholder={t.searchPlaceholder} clearLabel={t.clearSearch} />
          {listed.length === 0 ? (
            <p className="text-xs text-fg-muted">{t.noMatch}</p>
          ) : (
            <ul className="realm-surface realm-list-rule px-4">
              {listed.map((condition) => (
                <li key={condition} className="py-2.5">
                  <Toggle checked={set.has(condition)} onChange={(on) => onSet(condition, on)} label={names[condition]} description={t.rules[condition]} size="sm" />
                </li>
              ))}
            </ul>
          )}
          {tokens.length === 0 && !all && (
            <div className="flex justify-center">
              <Button onClick={() => setAll(true)}>{formatMessage(t.showAll, { count: TOGGLE_CONDITIONS.length })}</Button>
            </div>
          )}
          {exhaustionStepper && (
            <section className="space-y-2">
              <h3 className="realm-sheet-title">{t.exhaustion}</h3>
              {exhaustionStepper}
              <p className="text-xs text-fg-secondary">{t.exhaustionHint}</p>
            </section>
          )}
          <p className="text-xs text-fg-secondary">{hint ?? t.drawerHint}</p>
        </div>
      </DetailDrawer>

      <DetailDrawer open={detail !== null} title={detail ? label(detail) : ''} subtitle={origin(detailEntry)} onClose={closeDetail} closeLabel={dictionary.ui.close}>
        {detail && (
          <div className="space-y-4">
            <p className="text-sm text-fg-secondary">{t.rules[detail]}</p>
            {detail === 'exhaustion' && exhaustionStepper}
          </div>
        )}
      </DetailDrawer>
    </div>
  );
}
