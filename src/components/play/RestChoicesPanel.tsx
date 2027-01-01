/**
 * Choices the rules let a character change after a rest: after a Long Rest
 * prepared spells, a Wizard cantrip, Weapon Mastery, the Circle of the
 * Land's land, the High Elf cantrip; after a Short Rest one prepared Wizard
 * spell (Memorize Spell). A window that names each choice in a row and opens
 * one at a time (redesign, stage 6); the changes go into the
 * play state (`restChoices`) and apply at the table at once, without DM
 * approval. Slots with a limit per rest (one spell for Paladins and Rangers)
 * count the changes against the picks at the moment the panel opened.
 */
import { useMemo, useState } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import Dialog from '../base/Dialog';
import OptionCard from '../base/OptionCard';
import SpellPicker from '../character/wizard/SpellPicker';
import type { RulesLabels } from '../character/labels';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/base';
import '../../i18n/parts/restChoices';
import { resolveBuild } from '../../lib/rules/srd521/choices';
import type { RulesContent } from '../../lib/rules/srd521/content';
import { changedAtRest, draftPicks, filledPicks, picksAtRest, picksToKeep, restBaseOf, restChanges, restOverride, restSwapSlots, withRestChoices, type PickDraft, type RestSwap } from '../../lib/rules/srd521/restChoices';
import type { CharacterBuild } from '../../lib/rules/srd521/types';
import type { RestKind } from '../../lib/srd/schema';
import { resetRestChoices, setRestChoice, type CharacterPlayState, type RestWindow } from '../../lib/play/state';
import { formatMessage } from '../../lib/ui/format';
import { showToast } from '../../lib/ui/toast';

/** More picks than these are only counted in the row */
const NAMES_MAX = 3;

interface RestChoicesPanelProps {
  /** The rest that just ended */
  rest: RestKind;
  /** The rest as the play state keeps it: its limits count from the picks at that rest, also when the panel opens later */
  since?: RestWindow;
  /** The approved build */
  build: CharacterBuild;
  /** Revision of the stored sheet the build is from; absent for NPCs */
  sheetRevision?: number;
  state: CharacterPlayState;
  onChange: (next: CharacterPlayState) => void;
  /** The player is done with the choices of this rest */
  onClose: () => void;
  /** Only closes the window, the choices stay open */
  onHide: () => void;
  content: RulesContent;
  labels: RulesLabels;
  dictionary: TranslationDictionary;
}

export default function RestChoicesPanel({ rest, since, build, sheetRevision, state, onChange, onClose, onHide, content, labels, dictionary }: RestChoicesPanelProps) {
  const t = dictionary.restChoices;
  const text = rest === 'short' ? { title: t.titleShort, text: t.textShort } : { title: t.title, text: t.text };
  const base = useMemo(() => resolveBuild(build, content), [build, content]);
  const resolved = useMemo(() => resolveBuild(withRestChoices(build, state.restChoices, content, state.restBase, sheetRevision), content), [build, state.restChoices, state.restBase, sheetRevision, content]);
  const swaps = useMemo(() => restSwapSlots(resolved, content, rest), [resolved, content, rest]);
  // Picks at the rest, or when the panel opened: the changes of this rest count against them
  const [start] = useState(() => picksAtRest(since ? restSwapSlots(resolveBuild(withRestChoices(build, since.before, content, since.base, sheetRevision), content), content, rest) : swaps));
  const onSheet = useMemo(() => new Map(restSwapSlots(base, content, rest).map((swap) => [swap.slot.id, swap])), [base, content, rest]);

  // A slot with a pick removed and no replacement yet stays a draft here; stored with it is an earlier pick
  // in every free place, so what is chosen already counts even when the player stops here
  const [drafts, setDrafts] = useState<ReadonlyMap<string, PickDraft>>(new Map());
  const draftOf = (swap: RestSwap) => draftPicks(drafts.get(swap.slot.id), swap.picks);

  const setPicks = (swap: RestSwap, picks: string[]) => {
    const id = swap.slot.id;
    const before = start.get(id) ?? [];
    if (swap.limit !== null && restChanges(before, picks, swap.slot.count) > swap.limit) return;
    const { picks: own, stored: written } = onSheet.get(id) ?? { picks: [], stored: [] };
    const count = Math.min(swap.slot.count, Math.max(own.length, swap.picks.length));
    const complete = picks.length >= count;
    const stored = filledPicks(picks, picksToKeep(swap.picks, before, swap.limit), count);
    setDrafts((current) => {
      const next = new Map(current);
      if (complete) next.delete(id);
      else next.set(id, { picks, stored });
      return next;
    });
    onChange(setRestChoice(state, id, restOverride(own, stored), restBaseOf(written, sheetRevision)));
  };

  // Only what this rest changed can be taken back here: choices of earlier rests, and those of the other kind of rest, stay
  const changed = swaps.some((swap) => draftOf(swap) !== null) || changedAtRest(start, swaps);
  const [open, setOpen] = useState<string | null>(swaps.length === 1 ? swaps[0].slot.id : null);
  const reset = () => {
    setDrafts(new Map());
    onChange(
      resetRestChoices(
        state,
        swaps.map(({ slot }) => {
          const { picks: own, stored: written } = onSheet.get(slot.id) ?? { picks: [], stored: [] };
          return [slot.id, restOverride(own, start.get(slot.id) ?? []), restBaseOf(written, sheetRevision)] as const;
        }),
      ),
    );
    showToast(t.resetDone);
  };
  const close = () => {
    if (swaps.some((swap) => draftOf(swap) !== null)) showToast(t.kept, 'info');
    onClose();
  };

  return (
    <Dialog keepsInput open title={text.title} description={text.text} onClose={onHide} closeLabel={dictionary.ui.close}>
      <div className="space-y-4">
      <ul className="realm-surface realm-list-rule px-4">
      {swaps.map((swap) => {
        const { slot, limit } = swap;
        const picks = draftOf(swap) ?? swap.picks;
        const title = labels.slotTitle(slot);
        const names = picks.map((value) => labels.pick(slot, value, resolved));
        const before = start.get(slot.id) ?? [];
        const used = restChanges(before, picks, slot.count);
        const atLimit = limit !== null && used >= limit;
        // At the limit only the picks from before the rest can come back
        const locked = new Map((slot.options ?? []).filter((value) => atLimit && !picks.includes(value) && !before.includes(value)).map((value) => [value, t.limitReached] as const));
        const spells = slot.kind === 'cantrip' || slot.kind === 'spell';
        return (
          <li key={slot.id} className="py-2">
            <div className="flex min-h-11 items-center justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-sm font-semibold text-fg">{title}</h3>
                <p className="text-xs text-fg-secondary [overflow-wrap:anywhere]">{names.length > NAMES_MAX ? formatMessage(t.picked, { count: names.length }) : names.join(', ')}</p>
              </div>
              {swaps.length > 1 && (
                <Button variant="ghost" size="sm" aria-expanded={open === slot.id} aria-label={`${title}: ${open === slot.id ? t.fold : t.ask.change}`} onClick={() => setOpen(open === slot.id ? null : slot.id)}>
                  {open === slot.id ? t.fold : t.ask.change}
                </Button>
              )}
            </div>
            {draftOf(swap) !== null && <Alert tone="warning">{formatMessage(t.draft, { picked: picks.length, count: slot.count })}</Alert>}
            {open === slot.id && (
            <div className="space-y-3 pt-2 pb-1">
            <p className="text-xs text-fg-secondary">{limit === null ? t.changesAny : formatMessage(t.changesLimited, { used, limit })}</p>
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
            </div>
            )}
          </li>
        );
      })}
      </ul>
      <p className="text-xs text-fg-secondary">{t.hint}</p>
      <div className="flex flex-col items-center gap-2 pb-1">
        <Button variant="primary" className="w-full max-w-80" onClick={close}>
          {changed ? t.done : t.goOn}
        </Button>
        {changed && (
          <Button icon="rotate-ccw" onClick={reset}>
            {t.reset}
          </Button>
        )}
      </div>
      </div>
    </Dialog>
  );
}
