/**
 * The prepare panel of the spellbook tab: a side bar at the right edge of the
 * window (outside the page, which makes room for it) with the spells
 * the character may prepare (class list or spellbook) and not yet prepared;
 * "+" prepares one. Changes are rest choices of the play state
 * (src/lib/rules/srd521/restChoices.ts); always prepared spells never
 * appear here. It stays open until closed with its button; a
 * click elsewhere on the page doesn't close it.
 */
import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import Button from '../../base/Button';
import SegmentedControl from '../../base/SegmentedControl';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/characters';
import type { RulesContent } from '../../../lib/rules/srd521/content';
import type { ChoiceSlot } from '../../../lib/rules/srd521/types';
import { formatMessage } from '../../../lib/ui/format';
import type { RulesLabels } from '../labels';
import { spellLevelLabel } from '../wizard/SpellPicker';
import SpellFilterBar from './SpellFilterBar';
import { compareSpells, emptySpellFilter, matchesSpell, type SpellFilter } from './spellFilters';
import '../../../styles/sheet.css';


export interface PrepareSlot {
  slot: ChoiceSlot;
  /** Name of the class */
  title: string;
  /** Prepared now (drafts applied) */
  picks: string[];
  max: number;
}

interface SpellPreparePanelProps {
  slots: PrepareSlot[];
  active: string;
  onActive: (id: string) => void;
  onPrepare: (slotId: string, ref: string) => void;
  onDetails: (ref: string) => void;
  /** The player's favorite spells (filter chip) */
  favorites: ReadonlySet<string>;
  onClose: () => void;
  content: RulesContent;
  labels: RulesLabels;
  dictionary: TranslationDictionary;
  locale: string;
  draft: boolean;
}


export default function SpellPreparePanel({ slots, active, onActive, onPrepare, onDetails, favorites, onClose, content, labels, dictionary, locale, draft }: SpellPreparePanelProps) {
  const t = dictionary.characters.spellbook;
  const [filter, setFilter] = useState<SpellFilter>(emptySpellFilter());
  const current = slots.find((entry) => entry.slot.id === active) ?? slots[0];
  const name = (ref: string) => labels.entry('spell', ref);
  const available = useMemo(() => (current?.slot.options ?? []).filter((ref) => !current.picks.includes(ref)), [current]);
  const levels = useMemo(() => [...new Set(available.map((ref) => content.get('spell', ref)?.data.level ?? 0))].sort((a, b) => a - b), [available, content]);
  const shown = available
    .filter((ref) => matchesSpell({ ref, favorite: favorites.has(ref) }, filter, content, name(ref)))
    .sort((a, b) => (content.get('spell', a)?.data.level ?? 0) - (content.get('spell', b)?.data.level ?? 0) || compareSpells(a, b, filter.sort, content, name, locale));
  // The page makes room for the bar while it is open (see .realm-spell-panel in global.css)
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.sidePanel = 'spells';
    return () => {
      delete root.dataset.sidePanel;
    };
  }, []);
  if (!current) return null;
  const full = current.picks.length >= current.max;


  return createPortal(
    <aside
      className="realm-spell-panel"
      aria-labelledby="spell-panel-title"
    >
      <header className="flex items-start justify-between gap-2">
        <div className="space-y-1">
          <h3 id="spell-panel-title" className="font-serif text-lg font-bold text-heading">
            {t.panelTitle}
          </h3>
          <p className={`text-xs font-semibold ${full ? 'text-fg' : 'text-accent'}`}>{formatMessage(t.preparedFor, { class: current.title, count: current.picks.length, max: current.max })}</p>
        </div>
        <Button variant="ghost" size="sm" icon="close" aria-label={t.closePanel} onClick={onClose} />
      </header>
      <p className="text-2xs text-fg-muted">{t.panelHint}</p>
      {draft && <p className="text-xs text-warning">{formatMessage(t.draft, { count: current.picks.length, max: current.max })}</p>}
      {full && !draft && <p className="text-2xs text-fg-muted">{formatMessage(t.full, { max: current.max })}</p>}
      {slots.length > 1 && (
        <SegmentedControl<string> label={t.classLabel} value={current.slot.id} onChange={onActive} options={slots.map((entry) => ({ value: entry.slot.id, label: entry.title }))} />
      )}
      <SpellFilterBar filter={filter} onChange={setFilter} dictionary={dictionary} levels={levels} compact />
      {shown.length === 0 ? (
        <p className="text-xs text-fg-muted">{available.length === 0 ? t.noneAvailable : t.filters.none}</p>
      ) : (
        <ul className="space-y-1.5">
          {shown.map((ref) => {
            const spell = content.get('spell', ref);
            return (
              <li
                key={ref}
                className="realm-spell-panel__row"
              >
                <div className="min-w-0 flex-1">
                  <button type="button" className="realm-details-link text-left text-sm font-semibold" onClick={() => onDetails(ref)}>
                    {name(ref)}
                  </button>
                  <p className="text-2xs text-fg-muted">
                    {spell ? `${spellLevelLabel(spell.data.level, dictionary)} · ${dictionary.rules.spellSchools[spell.data.school]}` : ''}
                  </p>
                </div>
                <Button variant="ghost" size="sm" icon="plus" disabled={full} aria-label={formatMessage(t.prepareSpell, { spell: name(ref) })} onClick={() => onPrepare(current.slot.id, ref)} />
              </li>
            );
          })}
        </ul>
      )}
    </aside>,
    document.body,
  );
}
