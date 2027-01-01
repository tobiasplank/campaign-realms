/**
 * Level-up step "Replace" (plan 20261206_plan_level_up.md, section 12.4): the
 * class that gains a level may allow replacing one earlier pick per slot
 * (cantrips, prepared spells, class options, a fighting style); slots that
 * share one replacement stand in one list. A press on a pick chooses what
 * comes instead; whoever presses nothing keeps everything. The replacement
 * goes into `LevelUpPlan.swaps` and the engine applies it (`applyLevelUp`).
 */
import { useMemo, useState } from 'react';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/advancing';
import '../../../i18n/parts/base';
import '../../../i18n/parts/characterWizard';
import '../../../i18n/parts/swaps';
import type { LevelUpPlan, LevelUpSwapSlot } from '../../../lib/rules/srd521/advancement';
import type { RulesContent } from '../../../lib/rules/srd521/content';
import { blockingSource, takenOptions } from '../../../lib/rules/srd521/sources';
import { readyAnyway } from '../../../lib/rules/srd521/swapping';
import type { ChoiceSlot } from '../../../lib/rules/srd521/types';
import { formatMessage } from '../../../lib/ui/format';
import WizardStepHeader from '../../base/wizard/WizardStepHeader';
import type { RulesLabels } from '../labels';
import { inOrder, isSpellSlot, spellFrameOf, standsByLevel, SwapDetails, useSwapOptions, type SwapOption } from '../swap/options';
import { LevelRows, SlotNotes, SwapCount, SwapFrame, SwapList, SwapRow, type SwapLevels, type SwapQuestion } from '../swap/SwapParts';
import { ChoiceHead } from '../wizard/choice';
import { classOption } from '../wizard/ChoiceSlots';
import { sharedSwap, swapSlotsOf, withSwap, type LevelInfo } from './plan';
import '../../../styles/swap.css';

interface SwapStepProps {
  levels: readonly LevelInfo[];
  plan: LevelUpPlan;
  onChange: (plan: LevelUpPlan) => void;
  content: RulesContent;
  labels: RulesLabels;
  dictionary: TranslationDictionary;
}

/** The pick to replace, as it was before the level */
interface Asked {
  level: number;
  slot: string;
  remove: string;
}

export default function SwapStep({ levels, plan, onChange, content, labels, dictionary }: SwapStepProps) {
  const t = dictionary.levelUp.swapStep;
  const s = dictionary.swaps;
  const { choices } = dictionary.characterWizard;
  const [asked, setAsked] = useState<Asked | null>(null);
  const [detail, setDetail] = useState<{ slot: ChoiceSlot; value: string } | null>(null);
  const context = { resolved: levels[levels.length - 1].resolvedAfter, content, labels, dictionary };
  const optionsOf = useSwapOptions(context);
  const steps = levels.map((info) => ({ info, slots: swapSlotsOf(info, plan) })).filter(({ slots }) => slots.length > 0);
  const onlySpells = steps.every(({ slots }) => slots.every(({ slot }) => isSpellSlot(slot)));

  /** Spells stand by level with the slots of the new level; its new picks count too */
  const frames = useMemo(() => new Map(levels.map(({ index, resolvedAfter }) => [index, spellFrameOf(resolvedAfter, content)])), [levels, content]);
  const levelsOf = ({ index, resolvedAfter }: LevelInfo, slot: ChoiceSlot): SwapLevels | undefined => {
    const slots = standsByLevel(slot) && frames.get(index)?.slots;
    return slots ? { slots, highest: slots.highest[slot.id], chosen: optionsOf(slot, resolvedAfter.picks.get(slot.id) ?? []).map(({ level }) => level) } : undefined;
  };

  const swapAt = (level: number, slot: string) => plan.swaps?.find((swap) => swap.level === level && swap.slot === slot);
  const open = asked && steps.find(({ info }) => info.index === asked.level);
  const openSlot = open?.slots.find(({ slot, picks }) => slot.id === asked?.slot && picks.includes(asked.remove));
  const taken = useMemo(() => open && takenOptions(open.info.resolvedAfter, content), [open, content]);

  const questionOf = (): SwapQuestion | null => {
    if (!asked || !open || !openSlot || !taken) return null;
    const { slot } = openSlot;
    const { resolvedAfter } = open.info;
    const add = swapAt(asked.level, slot.id)?.add;
    const always = isSpellSlot(slot) ? frames.get(open.info.index)?.always : undefined;
    // What is always prepared has no place to take
    const options = (slot.options ?? []).filter((value) => value !== asked.remove && (value === add || !always?.has(value)));
    const current = resolvedAfter.picks.get(slot.id) ?? [];
    const reasonOf = (value: string): string | null => {
      if (value === add) return null;
      if (current.includes(value)) return s.have;
      // What it needs has to stay: neither the pick that goes nor the one chosen before counts
      const needs = slot.kind === 'class-option' ? classOption(resolvedAfter, slot, value)?.prerequisite : undefined;
      if (needs?.option && !current.some((held) => held === needs.option && held !== asked.remove && held !== add)) return formatMessage(choices.prerequisite, { text: labels.text(needs.text) });
      const source = blockingSource(taken, slot, value);
      return source && labels.takenSource(source, resolvedAfter);
    };
    return {
      slot,
      levels: levelsOf(open.info, slot),
      known: optionsOf(slot, [asked.remove])[0],
      options: inOrder(slot, optionsOf(slot, options)),
      locked: new Map(options.flatMap((value) => { const reason = reasonOf(value); return reason ? [[value, reason] as const] : []; })),
      chosen: add,
      onChoose: (value) => {
        onChange(withSwap(plan, open.slots, asked.level, slot.id, { remove: asked.remove, add: value }));
        setAsked(null);
      },
    };
  };

  const infoOf = (slot: ChoiceSlot, option: SwapOption) => (option.info ? { label: formatMessage(choices.detailsOf, { name: option.name }), onOpen: () => setDetail({ slot, value: option.value }) } : undefined);

  /** Slots that share one replacement, with their picks in one list */
  const group = (info: LevelInfo, slots: readonly LevelUpSwapSlot[], all: readonly LevelUpSwapSlot[]) => {
    const [{ slot: first, group: key }] = slots;
    const parts = labels.slotParts(first);
    const level = steps.length > 1 ? formatMessage(t.level, { level: info.level }) : undefined;
    const title = slots.length > 1 ? (parts.source ?? slots.map(({ slot }) => labels.slotParts(slot).title).join(', ')) : parts.title;
    const hint = [level, slots.length > 1 ? null : parts.source].filter(Boolean).join(', ');
    const used = slots.some(({ slot }) => swapAt(info.index, slot.id));
    return (
      <section key={`${info.index}|${key}`} aria-label={hint ? `${hint}: ${title}` : title} className="space-y-2">
        <ChoiceHead title={title} hint={hint || undefined}>
          <SwapCount used={used ? 1 : 0} limit={1} dictionary={dictionary} />
        </ChoiceHead>
        {levelsOf(info, first) && <SlotNotes slots={levelsOf(info, first)!.slots} dictionary={dictionary} />}
        <SwapList label={title}>
          {slots.flatMap(({ slot, picks }) => {
            const swap = swapAt(info.index, slot.id);
            const free = !swap && !sharedSwap(plan, all, info.index, slot.id);
            const rows = inOrder(slot, optionsOf(slot, picks)).map((before) => ({ ...(swap?.remove === before.value ? optionsOf(slot, [swap.add])[0] : before), before }));
            const row = ({ before, ...option }: (typeof rows)[number]) => {
              const swapped = option.value !== before.value;
              const names = { add: option.name, remove: before.name };
              const ask = () => setAsked({ level: info.index, slot: slot.id, remove: before.value });
              return (
                <SwapRow
                  key={`${slot.id}|${before.value}`}
                  option={option}
                  line={swapped ? <span className="realm-swap-lead">{formatMessage(s.insteadShort, { name: before.name })}</span> : undefined}
                  marked={swapped || (openSlot && asked?.level === info.index && asked.slot === slot.id && asked.remove === before.value)}
                  action={swapped ? { label: formatMessage(s.changeOf, names), onSelect: ask } : free ? { label: formatMessage(s.swapOf, { name: option.name }), icon: 'swap', onSelect: ask } : undefined}
                  undo={swapped ? { text: s.undo, label: formatMessage(s.undoOf, names), onUndo: () => onChange(withSwap(plan, all, info.index, slot.id, null)) } : undefined}
                  note={readyAnyway(slot, option.value, frames.get(info.index)?.always ?? new Set()) && choices.alwaysAnyway}
                  info={infoOf(slot, option)}
                />
              );
            };
            const byLevels = levelsOf(info, slot);
            if (!byLevels) return rows.map(row);
            // What the level brings stands there too, or the numbers would not add up
            const fresh = (info.resolvedAfter.picks.get(slot.id) ?? []).filter((value) => !picks.includes(value) && value !== swap?.add);
            const news = optionsOf(slot, fresh).map((option) => ({ ...option, before: null }));
            return [
              <LevelRows
                key={slot.id}
                options={[...rows, ...news]}
                levels={byLevels}
                gaps
                row={({ before, ...option }) => (before ? row({ before, ...option }) : <SwapRow key={`${slot.id}|${option.value}`} option={option} line={s.newHere} info={infoOf(slot, option)} />)}
                dictionary={dictionary}
              />,
            ];
          })}
        </SwapList>
      </section>
    );
  };

  return (
    <>
      <SwapFrame question={questionOf()} onClose={() => (detail ? setDetail(null) : setAsked(null))} onInfo={(slot, value) => setDetail({ slot, value })} dictionary={dictionary}>
        {(beside) => (
          <>
            <WizardStepHeader title={t.title} description={t.text[onlySpells ? 'spells' : 'choices'][beside ? 'click' : 'press']} />
            <div className="space-y-8">
              {steps.flatMap(({ info, slots }) => [...new Set(slots.map((entry) => entry.group))].map((key) => group(info, slots.filter((entry) => entry.group === key), slots)))}
            </div>
          </>
        )}
      </SwapFrame>
      {[...frames.values()].some(({ always }) => always.size > 0) && steps.some(({ slots }) => slots.some(({ slot }) => standsByLevel(slot))) && <p className="mt-6 text-xs text-fg-secondary">{s.always}</p>}
      {detail && <SwapDetails {...detail} context={context} onClose={() => setDetail(null)} />}
    </>
  );
}
