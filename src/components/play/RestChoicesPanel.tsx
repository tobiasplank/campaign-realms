/**
 * Choices the rules let a character change after a rest: after a Long Rest
 * prepared spells, a Wizard cantrip, Weapon Mastery, the Circle of the
 * Land's land, the High Elf cantrip; after a Short Rest one prepared Wizard
 * spell (Memorize Spell). They are swapped one for one (SwapDialog.tsx); the
 * changes go into the play state (`restChoices`) and apply at the table at
 * once, without DM approval. Slots with a limit per rest (one spell for
 * Paladins and Rangers) count the changes against the picks at the rest.
 */
import { useMemo, useState } from 'react';
import SwapDialog, { type SwapSection } from '../character/swap/SwapDialog';
import type { RulesLabels } from '../character/labels';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/restChoices';
import { resolveBuild } from '../../lib/rules/srd521/choices';
import type { RulesContent } from '../../lib/rules/srd521/content';
import { picksAtRest, restBaseOf, restOverride, restSwapSlots, withRestChoices } from '../../lib/rules/srd521/restChoices';
import type { CharacterBuild } from '../../lib/rules/srd521/types';
import type { RestKind } from '../../lib/srd/schema';
import { resetRestChoices, type CharacterPlayState, type RestWindow } from '../../lib/play/state';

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
  const base = useMemo(() => resolveBuild(build, content), [build, content]);
  const resolved = useMemo(() => resolveBuild(withRestChoices(build, state.restChoices, content, state.restBase, sheetRevision), content), [build, state.restChoices, state.restBase, sheetRevision, content]);
  const swaps = useMemo(() => restSwapSlots(resolved, content, rest), [resolved, content, rest]);
  // Picks at the rest, or when the panel opened: the changes of this rest count against them
  const [start] = useState(() => picksAtRest(since ? restSwapSlots(resolveBuild(withRestChoices(build, since.before, content, since.base, sheetRevision), content), content, rest) : swaps));
  const onSheet = useMemo(() => new Map(restSwapSlots(base, content, rest).map((swap) => [swap.slot.id, swap])), [base, content, rest]);
  const sheetOf = (id: string) => onSheet.get(id) ?? { picks: [], stored: [] };

  const titles = swaps.map(({ slot }) => labels.slotParts(slot).title);
  const sections = swaps.map(({ slot, limit, picks }, index): SwapSection => {
    const { id } = slot;
    const { picks: own } = sheetOf(id);
    return {
      slot,
      title: titles.filter((title) => title === titles[index]).length > 1 ? labels.slotTitle(slot) : titles[index],
      picks,
      start: start.get(id) ?? [],
      limit,
      onSheet: restOverride(own, picks) && restOverride(own, start.get(id) ?? []) ? own : undefined,
    };
  });
  const setPicks = (picks: readonly (readonly [string, readonly string[]])[]) =>
    onChange(
      resetRestChoices(
        state,
        picks.map(([id, values]) => {
          const { picks: own, stored } = sheetOf(id);
          return [id, restOverride(own, values), restBaseOf(stored, sheetRevision)] as const;
        }),
      ),
    );

  return (
    <SwapDialog
      title={rest === 'short' ? t.titleShort : t.title}
      sections={sections}
      buttons={{ goOn: t.goOn, done: t.done }}
      hint={t.hint}
      onDone={onClose}
      onHide={onHide}
      onPicks={setPicks}
      resetDone={t.resetDone}
      context={{ resolved, content, labels, dictionary }}
    />
  );
}
