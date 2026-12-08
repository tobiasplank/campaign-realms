/**
 * "Spellbook" tab (only for spellcasters): one shape per spell slot level
 * (and for Pact Magic slots) when the character is playable; a click on a
 * shape corrects its slots by hand. Then save DC and spell attack per class
 * and the spell lists; a spell name opens its full text. Casting a spell
 * (from the list or the spell's drawer) spends a slot; a spell that summons
 * a creature then opens its picker in the Companions tab.
 */
import { useCallback, useMemo, useState, type CSSProperties } from 'react';
import Button from '../../base/Button';
import DetailDrawer from '../../base/DetailDrawer';
import type { TranslationDictionary } from '../../../i18n/en';
import type { RulesContent } from '../../../lib/rules/srd521/content';
import type { CharacterSheet } from '../../../lib/rules/srd521/types';
import { setSpentPact, setSpentSlots, type CharacterPlayState, type PlayLimits } from '../../../lib/play/state';
import { formatMessage } from '../../../lib/ui/format';
import { Uses, type PlayLabels } from '../../play/PlayPanel';
import { castWithSlot, slotOptions, slotShape, type SlotOption } from '../../../lib/play/spellSlots';
import { showToast } from '../../../lib/ui/toast';
import { summonSpellOf, type SummonSpell } from '../../../lib/play/summons';
import type { Roller } from '../../play/useRoller';
import { SpellcastingSection } from '../CharacterSheetView';
import { SpellDetails, spellLevelLabel } from '../wizard/SpellPicker';
import type { RulesLabels } from '../labels';
import SearchAlias from './SearchAlias';
import CopySpell, { type SpellbookEdit } from './CopySpell';
import { searchId, useSearchFilter, useSearchModule } from './searchContext';
import { sheetSpellRefs } from '../../../lib/rules/srd521/featureSpells';

interface SpellbookTabProps {
  sheet: CharacterSheet;
  content: RulesContent;
  labels: RulesLabels;
  dictionary: TranslationDictionary;
  roller?: Roller;
  play?: { state: CharacterPlayState; limits: PlayLimits; onChange: (next: CharacterPlayState) => void };
  /** A spell that summons a creature was cast (opens the picker in the Companions tab) */
  onSummon?: (spell: SummonSpell) => void;
  /** The owner may copy spells into a spellbook */
  spellbookEdit?: SpellbookEdit;
}

interface SlotRow {
  key: string;
  /** Label under the shape */
  label: string;
  /** Accessible name of the slot level */
  name: string;
  searchId: string;
  count: number;
  spent: number;
  onSpent: (spent: number) => void;
}

/** One slot level: a shape with a corner per slot and a frame showing the share left */
function SlotShape({ row, open, onToggle, t }: { row: SlotRow; open: boolean; onToggle: () => void; t: PlayLabels }) {
  const shape = slotShape(row.count);
  const left = row.count - row.spent;
  const style = {
    '--realm-slot-spent': `${Math.round((row.spent / row.count) * 1000) / 10}%`,
    '--realm-slot-count': String(Math.max(row.count, 1)),
    '--realm-slot-outer': shape.outer,
    '--realm-slot-inner': shape.inner,
    '--realm-slot-center': `${shape.center.x}% ${shape.center.y}%`,
    '--realm-slot-x': `${shape.center.x}%`,
    '--realm-slot-y': `${shape.center.y}%`,
    '--realm-slot-from': `${shape.from}deg`,
  } as CSSProperties;
  const classes = ['realm-slot', left === 0 ? 'realm-slot--empty' : '', row.count === 1 ? 'realm-slot--single' : ''].filter(Boolean).join(' ');
  return (
    <li className="flex flex-col items-center gap-1">
      <button
        type="button"
        className={classes}
        style={style}
        aria-expanded={open}
        aria-label={formatMessage(t.slotShape, { name: row.name, left, count: row.count })}
        onClick={onToggle}
      >
        <span className="realm-slot__frame" aria-hidden="true" />
        <span className="realm-slot__face" aria-hidden="true" />
        <span className="realm-slot__label font-mono leading-none whitespace-nowrap" aria-hidden="true">
          <span className="realm-slot__value text-xl font-bold">{left}</span>
          <span className="text-2xs text-fg-muted">/{row.count}</span>
        </span>
      </button>
      <span className="text-2xs font-semibold text-fg text-center">
        {row.label}
        <SearchAlias id={row.searchId} />
      </span>
    </li>
  );
}

function SpellSlots({ play, dictionary }: { play: NonNullable<SpellbookTabProps['play']>; dictionary: TranslationDictionary }) {
  const t = dictionary.characters.play;
  const { state, limits, onChange } = play;
  const visible = useSearchFilter();
  const [open, setOpen] = useState<string | null>(null);
  const rows: SlotRow[] = limits.slots.flatMap((count, index): SlotRow[] => {
    const level = index + 1;
    if (count <= 0 || !visible(searchId.slot(level))) return [];
    const name = formatMessage(t.slotLevel, { level });
    return [{
      key: `slot-${level}`,
      label: name,
      name,
      searchId: searchId.slot(level),
      count,
      spent: state.spentSlots[index] ?? 0,
      onSpent: (spent) => onChange(setSpentSlots(state, limits, level, spent)),
    }];
  });
  if (limits.pact && limits.pact.count > 0 && visible(searchId.pact)) {
    rows.push({
      key: 'pact',
      label: formatMessage(t.slotShapePact, { level: limits.pact.level }),
      name: formatMessage(t.pactSlots, { level: limits.pact.level }),
      searchId: searchId.pact,
      count: limits.pact.count,
      spent: state.spentPact,
      onSpent: (spent) => onChange(setSpentPact(state, limits, spent)),
    });
  }
  if (rows.length === 0) return null;
  const selected = rows.find((row) => row.key === open) ?? null;
  return (
    <section>
      <h3 className="font-serif font-bold text-heading mb-2">{dictionary.characters.sheet.spellSlots}</h3>
      <ul className="flex flex-wrap gap-4">
        {rows.map((row) => (
          <SlotShape key={row.key} row={row} open={row.key === open} onToggle={() => setOpen(row.key === open ? null : row.key)} t={t} />
        ))}
      </ul>
      {selected && (
        <div className="mt-3 rounded-md border border-line-subtle bg-surface-sunken/60 p-3 space-y-2 text-xs">
          <p className="font-semibold text-fg">{formatMessage(t.slotCorrect, { name: selected.name })}</p>
          <p className="text-fg-muted">{t.slotCorrectHint}</p>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Uses name={selected.name} count={selected.count} spent={selected.spent} onSpent={selected.onSpent} t={t} />
            <Button variant="ghost" size="sm" onClick={() => setOpen(null)}>
              {t.slotCorrectDone}
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}

/** Cast buttons in the spell drawer: the cast without a spell slot, then one per slot that can cast the spell */
function CastOptions({ options, onCast, label, t }: { options: SlotOption[]; onCast: (option: SlotOption) => void; label: (option: SlotOption) => string; t: PlayLabels }) {
  return (
    <div className="space-y-2">
      <p className="text-2xs font-semibold text-fg-muted">{t.castHeading}</p>
      <div className="flex flex-wrap gap-2">
        {options.map((option) => (
          <Button key={`${option.kind}-${option.level}`} variant="secondary" size="sm" icon="wand" onClick={() => onCast(option)}>
            {label(option)}
          </Button>
        ))}
      </div>
    </div>
  );
}

export default function SpellbookTab({ sheet, content, labels, dictionary, roller, play, onSummon, spellbookEdit }: SpellbookTabProps) {
  const t = dictionary.characters.play;
  const [detailRef, setDetailRef] = useState<string | null>(null);
  const close = useCallback(() => setDetailRef(null), []);
  const spell = detailRef ? content.get('spell', detailRef) : null;
  const shows = useSearchModule();
  const spellLevel = (ref: string) => content.get('spell', ref)?.data.level ?? 0;

  /** Name of the class counter a free cast spends (Favored Enemy, Wild Shape); null for an own free cast */
  const counterName = (key: string): string | null => {
    const cast = play?.limits.freeCasts.find((entry) => entry.key === key);
    const use = play?.limits.uses.find((entry) => entry.key === key);
    return cast?.counter && use ? labels.text(use.name) : null;
  };
  const optionLabel = (option: SlotOption): string => {
    if (option.kind === 'free') {
      const resource = counterName(option.key);
      return resource ? formatMessage(t.castCounter, { resource, left: option.left }) : formatMessage(t.castFree, { left: option.left });
    }
    return formatMessage(option.kind === 'pact' ? t.castPact : t.castLevel, { level: option.level, left: option.left });
  };

  const cast = (ref: string, option: SlotOption | undefined) => {
    if (!play) return;
    const name = labels.entry('spell', ref);
    if (!option) {
      showToast(formatMessage(t.castNoSlot, { spell: name }), 'warning');
      return;
    }
    play.onChange(castWithSlot(play.state, play.limits, option));
    const resource = option.kind === 'free' ? counterName(option.key) : null;
    showToast(
      option.kind === 'free'
        ? resource
          ? formatMessage(t.castCounterDone, { spell: name, resource })
          : formatMessage(t.castFreeDone, { spell: name })
        : formatMessage(option.kind === 'pact' ? t.castPactDone : t.castDone, { spell: name, level: option.level }),
    );
    const summon = summonSpellOf(ref);
    if (summon && onSummon) onSummon(summon);
  };
  // Quick cast: the cast without a spell slot when one is left, else the lowest slot
  const quickCast = play ? (ref: string) => cast(ref, slotOptions(play.state, play.limits, spellLevel(ref), ref)[0]) : undefined;
  // Spells only in the spellbook aren't prepared: no cast (rituals need no slot)
  const bookOnly = useMemo(() => {
    const castableRefs = new Set(sheetSpellRefs({ ...sheet, spellcastingClasses: sheet.spellcastingClasses.map((casting) => ({ ...casting, spellbook: undefined })) }));
    return new Set(sheet.spellcastingClasses.flatMap((casting) => casting.spellbook ?? []).filter((ref) => !castableRefs.has(ref)));
  }, [sheet]);
  const castable = play ? (ref: string) => spellLevel(ref) > 0 && !bookOnly.has(ref) : undefined;
  const drawerOptions = play && detailRef && spellLevel(detailRef) > 0 && !bookOnly.has(detailRef) ? slotOptions(play.state, play.limits, spellLevel(detailRef), detailRef) : null;

  return (
    <div className="space-y-6">
      {play && shows('slots') && <SpellSlots play={play} dictionary={dictionary} />}
      {shows('spellcasting') && <SpellcastingSection
        sheet={sheet}
        content={content}
        labels={labels}
        dictionary={dictionary}
        heading="font-serif font-bold text-heading mb-2"
        roller={roller}
        onSpellDetails={setDetailRef}
        onCast={quickCast}
        castable={castable}
        hideSlots={play !== undefined}
      />}
      {spellbookEdit && shows('spellcasting') && <CopySpell edit={spellbookEdit} content={content} labels={labels} dictionary={dictionary} />}
      <DetailDrawer
        open={spell !== null}
        title={spell ? labels.text(spell.name) : ''}
        subtitle={spell ? spellLevelLabel(spell.data.level, dictionary) : undefined}
        onClose={close}
        closeLabel={dictionary.ui.close}
        footer={
          drawerOptions && detailRef ? (
            drawerOptions.length > 0 ? (
              <CastOptions options={drawerOptions} label={optionLabel} onCast={(option) => {
                cast(detailRef, option);
                close();
              }} t={t} />
            ) : (
              <p className="text-xs text-fg-muted">{formatMessage(t.castNoSlot, { spell: labels.entry('spell', detailRef) })}</p>
            )
          ) : undefined
        }
      >
        {spell && <SpellDetails spell={spell} labels={labels} dictionary={dictionary} />}
      </DetailDrawer>
    </div>
  );
}
