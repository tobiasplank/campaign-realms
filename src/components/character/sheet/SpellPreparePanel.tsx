/**
 * "Prepare spells" of the spellbook tab: a window with every spell the
 * character may prepare (class list or spellbook). A press on a row prepares
 * it or puts it back; always prepared spells stand first with a lock and
 * never count. Changes are rest choices of the play state
 * (src/lib/rules/srd521/restChoices.ts) and count at once.
 */
import { useMemo, useState } from 'react';
import Button from '../../base/Button';
import Dialog from '../../base/Dialog';
import Icon from '../../base/Icon';
import SegmentedControl from '../../base/SegmentedControl';
import SrdAvatar from '../../base/SrdAvatar';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/base';
import '../../../i18n/parts/characters';
import '../../../i18n/parts/spellbook';
import '../../../i18n/parts/sheetInfo';
import type { RulesContent } from '../../../lib/rules/srd521/content';
import type { ChoiceSlot } from '../../../lib/rules/srd521/types';
import { entryImage } from '../../../lib/srd/entryImage';
import { formatMessage } from '../../../lib/ui/format';
import type { RulesLabels } from '../labels';
import { SCHOOL_ICONS } from '../schoolIcons';
import { spellSubtitle } from '../SpellPicture';
import InfoDot from './InfoDot';
import SpellFilterBar from './SpellFilterBar';
import { compareSpells, emptySpellFilter, matchesSpell, type SpellFilter } from './spellFilters';
import '../../../styles/play.css';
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
  onUnprepare: (slotId: string, ref: string) => void;
  onDetails: (ref: string) => void;
  /** Always prepared spells of the character: shown, never counted */
  always: readonly string[];
  /** The player's favorite spells (filter) */
  favorites: ReadonlySet<string>;
  onClose: () => void;
  content: RulesContent;
  labels: RulesLabels;
  dictionary: TranslationDictionary;
  locale: string;
  draft: boolean;
}

/** Up to this many the prepared spells also show as dots */
const DOTS_MAX = 12;

export default function SpellPreparePanel({ slots, active, onActive, onPrepare, onUnprepare, onDetails, always, favorites, onClose, content, labels, dictionary, locale, draft }: SpellPreparePanelProps) {
  const t = dictionary.spellbook;
  const [filter, setFilter] = useState<SpellFilter>(emptySpellFilter());
  const current = slots.find((entry) => entry.slot.id === active) ?? slots[0];
  const name = (ref: string) => labels.entry('spell', ref);
  const levelOf = (ref: string) => content.get('spell', ref)?.data.level ?? 0;
  const options = useMemo(() => [...new Set([...(current?.slot.options ?? []).filter((ref) => !always.includes(ref)), ...(current?.picks ?? [])])], [current, always]);
  const levels = useMemo(() => [...new Set(options.map((ref) => content.get('spell', ref)?.data.level ?? 0))].sort((a, b) => a - b), [options, content]);
  if (!current) return null;
  const find = (refs: readonly string[]) =>
    refs
      .filter((ref) => matchesSpell({ ref, favorite: favorites.has(ref), always: always.includes(ref) }, filter, content, name(ref)))
      .sort((a, b) => levelOf(a) - levelOf(b) || compareSpells(a, b, filter.sort, content, name, locale));
  // One that another class always prepares may still take a place here, and can be put back
  const fixed = find(always.filter((ref) => levelOf(ref) > 0 && !current.picks.includes(ref)));
  const shown = find(options);
  const count = current.picks.length;
  const full = count >= current.max;
  const row = (ref: string, locked: boolean) => {
    const spell = content.get('spell', ref);
    const picked = current.picks.includes(ref);
    const inner = (
      <>
        <span className="realm-sheet-hand__picture" aria-hidden="true">
          <SrdAvatar kind="spell" image={spell && entryImage(spell)} size="md" shape="square" fallback={spell ? SCHOOL_ICONS[spell.data.school] : 'wand'} />
        </span>
        <span className="min-w-0">
          <span className="block font-serif text-lg leading-tight font-semibold text-heading">{name(ref)}</span>
          <span className="block text-2xs text-fg-secondary">{locked ? t.alwaysFree : spell ? spellSubtitle(spell, dictionary) : ''}</span>
        </span>
        <Icon name={locked ? 'lock' : picked ? 'check-circle' : 'plus'} size={24} className={picked && !locked ? 'text-gold' : 'text-fg-secondary'} />
      </>
    );
    return (
      <li key={ref} className="flex items-center gap-1">
        {locked ? (
          <div className="realm-sheet-hand realm-spell-row">{inner}</div>
        ) : (
          <button
            type="button"
            className="realm-sheet-hand realm-spell-row"
            aria-pressed={picked}
            aria-label={formatMessage(picked ? t.unprepareSpell : t.prepareSpell, { spell: name(ref) })}
            disabled={full && !picked}
            onClick={() => (picked ? onUnprepare : onPrepare)(current.slot.id, ref)}
          >
            {inner}
          </button>
        )}
        <InfoDot label={formatMessage(dictionary.sheetInfo.details, { name: name(ref) })} onClick={() => onDetails(ref)} />
      </li>
    );
  };
  return (
    <Dialog
      open
      title={t.panelTitle}
      keepsInput
      onClose={onClose}
      closeLabel={dictionary.ui.close}
      footer={
        <Button variant="primary" className="w-full" onClick={onClose}>
          {t.panelDone}
        </Button>
      }
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          {current.max <= DOTS_MAX && (
            <span className="flex flex-wrap" aria-hidden="true">
              {Array.from({ length: current.max }, (_, index) => (
                <span key={index} className="realm-pip" data-filled={index < count || undefined} />
              ))}
            </span>
          )}
          <p className="text-sm font-semibold" role="status">
            {formatMessage(t.panelCount, { count, max: current.max })}
          </p>
        </div>
        {slots.length > 1 && <SegmentedControl<string> label={t.classLabel} value={current.slot.id} onChange={onActive} options={slots.map((entry) => ({ value: entry.slot.id, label: entry.title }))} />}
        {draft && <p className="text-xs text-warning">{formatMessage(t.draft, { count, max: current.max })}</p>}
        {full && !draft && <p className="text-xs text-fg-secondary">{formatMessage(t.full, { max: current.max })}</p>}
        <SpellFilterBar filter={filter} onChange={setFilter} dictionary={dictionary} levels={levels} />
        {fixed.length + shown.length === 0 ? (
          <p className="text-xs text-fg-secondary">{options.length === 0 ? t.noneAvailable : t.filters.none}</p>
        ) : (
          <ul className="realm-surface realm-list-rule px-3 py-1">
            {fixed.map((ref) => row(ref, true))}
            {shown.map((ref) => row(ref, false))}
          </ul>
        )}
        <p className="text-2xs text-fg-secondary">{t.panelHint}</p>
      </div>
    </Dialog>
  );
}
