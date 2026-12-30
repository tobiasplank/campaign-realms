/**
 * Choices the rules let a character change after a rest: after a Long Rest
 * prepared spells, a Wizard cantrip, Weapon Mastery, the Circle of the
 * Land's land, the High Elf cantrip; after a Short Rest one prepared Wizard
 * spell (Memorize Spell). Opens after the rest; the changes go into the
 * play state (`restChoices`) and apply at the table at once, without DM
 * approval. Slots with a limit per rest (one spell for Paladins and Rangers)
 * count the changes against the picks at the moment the panel opened.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import Button from '../base/Button';
import OptionCard from '../base/OptionCard';
import SpellPicker from '../character/wizard/SpellPicker';
import type { RulesLabels } from '../character/labels';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/restChoices';
import { resolveBuild } from '../../lib/rules/srd521/choices';
import type { RulesContent } from '../../lib/rules/srd521/content';
import { draftPicks, filledPicks, picksToKeep, restChanges, restOverride, restSwapSlots, withRestChoices, type PickDraft, type RestSwap } from '../../lib/rules/srd521/restChoices';
import type { CharacterBuild } from '../../lib/rules/srd521/types';
import type { RestKind } from '../../lib/srd/schema';
import { resetRestChoices, setRestChoice, type CharacterPlayState, type RestWindow } from '../../lib/play/state';
import { formatMessage } from '../../lib/ui/format';
import { showToast } from '../../lib/ui/toast';
import { scrollBehavior } from '../../lib/ui/motion';

interface RestChoicesPanelProps {
  /** The rest that just ended */
  rest: RestKind;
  /** The rest as the play state keeps it: its limits count from the picks at that rest, also when the panel opens later */
  since?: RestWindow;
  /** The approved build */
  build: CharacterBuild;
  state: CharacterPlayState;
  onChange: (next: CharacterPlayState) => void;
  onClose: () => void;
  content: RulesContent;
  labels: RulesLabels;
  dictionary: TranslationDictionary;
}

export default function RestChoicesPanel({ rest, since, build, state, onChange, onClose, content, labels, dictionary }: RestChoicesPanelProps) {
  const t = dictionary.restChoices;
  const text = rest === 'short' ? { title: t.titleShort, text: t.textShort } : { title: t.title, text: t.text };
  const base = useMemo(() => resolveBuild(build, content), [build, content]);
  const resolved = useMemo(() => resolveBuild(withRestChoices(build, state.restChoices, content), content), [build, state.restChoices, content]);
  const swaps = useMemo(() => restSwapSlots(resolved, content, rest), [resolved, content, rest]);
  // Picks at the rest, or when the panel opened: the changes of this rest count against them
  const [start] = useState(() => new Map((since ? restSwapSlots(resolveBuild(withRestChoices(build, since.before, content), content), content, rest) : swaps).map((swap) => [swap.slot.id, swap.picks])));
  const basePicks = useMemo(() => new Map(restSwapSlots(base, content, rest).map((swap) => [swap.slot.id, swap.picks])), [base, content, rest]);

  // A slot with a pick removed and no replacement yet stays a draft here; stored with it is an earlier pick
  // in every free place, so what is chosen already counts even when the player stops here
  const [drafts, setDrafts] = useState<ReadonlyMap<string, PickDraft>>(new Map());
  const draftOf = (swap: RestSwap) => draftPicks(drafts.get(swap.slot.id), swap.picks);

  const setPicks = (swap: RestSwap, picks: string[]) => {
    const id = swap.slot.id;
    const before = start.get(id) ?? [];
    if (swap.limit !== null && restChanges(before, picks) > swap.limit) return;
    const own = basePicks.get(id) ?? [];
    const count = Math.min(swap.slot.count, Math.max(own.length, swap.picks.length));
    const complete = picks.length >= count;
    const stored = filledPicks(picks, picksToKeep(swap.picks, before, swap.limit), count);
    setDrafts((current) => {
      const next = new Map(current);
      if (complete) next.delete(id);
      else next.set(id, { picks, stored });
      return next;
    });
    onChange(setRestChoice(state, id, restOverride(own, stored)));
  };

  const changed = state.restChoices !== undefined;
  // Opens after the long rest, below the play panel: bring it into view
  const section = useRef<HTMLElement>(null);
  useEffect(() => {
    section.current?.scrollIntoView({ behavior: scrollBehavior(), block: 'start' });
  }, []);
  const reset = () => {
    setDrafts(new Map());
    onChange(resetRestChoices(state));
    showToast(t.resetDone);
  };
  const close = () => {
    if (swaps.some((swap) => draftOf(swap) !== null)) showToast(t.kept, 'info');
    onClose();
  };

  return (
    <section ref={section} className="p-4 rounded-xl border border-line-accent realm-surface space-y-5" aria-labelledby="rest-choices-heading">
      <header className="space-y-1">
        <h2 id="rest-choices-heading" className="font-serif text-lg font-bold text-heading">
          {text.title}
        </h2>
        <p className="text-xs text-fg-muted">{text.text}</p>
        <p className="text-2xs text-fg-faint">{t.hint}</p>
      </header>
      {swaps.map((swap) => {
        const { slot, limit } = swap;
        const picks = draftOf(swap) ?? swap.picks;
        const title = labels.slotTitle(slot);
        const before = start.get(slot.id) ?? [];
        const used = restChanges(before, picks);
        const atLimit = limit !== null && used >= limit;
        // At the limit only the picks from before the rest can come back
        const locked = new Map((slot.options ?? []).filter((value) => atLimit && !picks.includes(value) && !before.includes(value)).map((value) => [value, t.limitReached] as const));
        const spells = slot.kind === 'cantrip' || slot.kind === 'spell';
        return (
          <section key={slot.id} className="space-y-3" aria-label={title}>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="text-sm font-semibold text-fg">{title}</h3>
              <span className="text-2xs text-fg-muted">{limit === null ? t.changesAny : formatMessage(t.changesLimited, { used, limit })}</span>
            </div>
            {draftOf(swap) !== null && <p className="text-xs text-warning">{formatMessage(t.draft, { picked: picks.length, count: slot.count })}</p>}
            {spells ? (
              <SpellPicker slot={slot} picks={picks} onChange={(next) => setPicks(swap, next)} content={content} labels={labels} dictionary={dictionary} takenBy={locked} />
            ) : (
              <div role={slot.count === 1 ? 'radiogroup' : 'group'} aria-label={title} className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {(slot.options ?? []).map((value) => {
                  const checked = picks.includes(value);
                  const full = picks.length >= slot.count;
                  return (
                    <OptionCard
                      key={value}
                      role={slot.count === 1 ? 'radio' : 'checkbox'}
                      title={labels.pick(slot, value, resolved)}
                      origin={labels.origin(value)}
                      checked={checked}
                      disabled={!checked && (locked.has(value) || (full && slot.count !== 1))}
                      hint={!checked ? locked.get(value) : undefined}
                      onSelect={() => setPicks(swap, checked ? picks.filter((pick) => pick !== value) : slot.count === 1 ? [value] : [...picks, value])}
                    />
                  );
                })}
              </div>
            )}
          </section>
        );
      })}
      <footer className="flex flex-wrap items-center justify-end gap-3">
        {changed && (
          <Button
            variant="ghost"
            size="sm"
            icon="rotate-ccw"
            onClick={reset}
          >
            {t.reset}
          </Button>
        )}
        <Button variant="primary" size="sm" icon="check" onClick={close}>
          {t.done}
        </Button>
      </footer>
    </section>
  );
}
