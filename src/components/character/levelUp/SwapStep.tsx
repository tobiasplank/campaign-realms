/**
 * Level-up sub-step "Replace" (plan 20261206_plan_level_up.md, section
 * 12.4): the class that gains the level may allow replacing one earlier pick
 * per slot (cantrips, prepared spells, class options, a fighting style).
 * Keeping everything is the default; the replacement goes into
 * `LevelUpPlan.swaps` and the engine applies it (`applyLevelUp`).
 */
import SrdNotice from '../../content/SrdNotice';
import { useMemo, useState } from 'react';
import DetailDrawer from '../../base/DetailDrawer';
import Icon from '../../base/Icon';
import OptionCard from '../../base/OptionCard';
import RulesText from '../../base/RulesText';
import WizardStepHeader from '../../base/wizard/WizardStepHeader';
import SpellPicker from '../wizard/SpellPicker';
import { classOption } from '../wizard/ChoiceSlots';
import { optionPictures, pictureKindOf, useOptionPictures } from '../wizard/optionPictures';
import type { RulesLabels } from '../labels';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/advancing';
import '../../../i18n/parts/base';
import type { LevelUpPlan, LevelUpSwap, LevelUpSwapSlot } from '../../../lib/rules/srd521/advancement';
import type { ResolvedBuild } from '../../../lib/rules/srd521/choices';
import type { RulesContent } from '../../../lib/rules/srd521/content';
import { blockingSource, takenOptions } from '../../../lib/rules/srd521/sources';
import type { LocalizedText } from '../../../lib/srd/content';
import type { ChoiceSlot } from '../../../lib/rules/srd521/types';
import { formatMessage } from '../../../lib/ui/format';

/** The swap the plan holds for a level and slot */
export const swapOf = (plan: LevelUpPlan, level: number, slot: string): LevelUpSwap | undefined =>
  plan.swaps?.find((swap) => swap.level === level && swap.slot === slot);

/** True when a level has a pick to replace without its replacement */
export const swapIncomplete = (plan: LevelUpPlan, level: number): boolean => (plan.swaps ?? []).some((swap) => swap.level === level && !swap.add);

interface SwapStepProps {
  /** Index and number of the new level */
  index: number;
  level: number;
  slots: LevelUpSwapSlot[];
  /** The build after the new level, with the plan so far */
  resolved: ResolvedBuild;
  plan: LevelUpPlan;
  onChange: (plan: LevelUpPlan) => void;
  content: RulesContent;
  labels: RulesLabels;
  dictionary: TranslationDictionary;
}

export default function SwapStep({ index, level, slots, resolved, plan, onChange, content, labels, dictionary }: SwapStepProps) {
  const t = dictionary.levelUp.swapStep;
  const [detail, setDetail] = useState<{ slot: ChoiceSlot; value: string; text: LocalizedText } | null>(null);
  const pictured = useOptionPictures();
  const taken = useMemo(() => takenOptions(resolved, content), [resolved, content]);

  const groups = new Map(slots.map((entry) => [entry.slot.id, entry.group]));
  /** Sets the replacement of a slot; slots of the same group share one, so theirs go */
  const setSwap = (slot: string, next: Omit<LevelUpSwap, 'level' | 'slot'> | null) => {
    const group = groups.get(slot);
    const others = (plan.swaps ?? []).filter((swap) => !(swap.level === index && (swap.slot === slot || groups.get(swap.slot) === group)));
    const swaps = next ? [...others, { level: index, slot, ...next }] : others;
    onChange({ ...plan, swaps });
  };

  /** Titles of the other slots that share the slot's replacement */
  const shared = (slot: string): string[] =>
    slots.filter((entry) => entry.slot.id !== slot && entry.group === groups.get(slot)).map((entry) => labels.slotTitle(entry.slot));

  const description = (slot: ChoiceSlot, value: string): LocalizedText | undefined => {
    if (slot.kind === 'feat') return content.get('feat', value)?.description;
    if (slot.kind === 'class-option') return classOption(resolved, slot, value)?.description;
    return undefined;
  };

  return (
    <div className="space-y-6">
      <WizardStepHeader title={t.title} description={formatMessage(t.text, { level })} />
      {slots.map(({ slot, picks }) => {
        const swap = swapOf(plan, index, slot.id);
        const title = labels.slotTitle(slot);
        const current = resolved.picks.get(slot.id) ?? [];
        // Replacements: options not picked yet (the chosen replacement stays selectable)
        const candidates = (slot.options ?? []).filter((value) => value !== swap?.remove && (!current.includes(value) || value === swap?.add));
        const picture = optionPictures(pictured, content, pictureKindOf(slot), slot.options ?? []);
        const spells = slot.kind === 'cantrip' || slot.kind === 'spell';
        return (
          <section key={slot.id} className="space-y-4" aria-label={title}>
            <div className="space-y-1">
              <h3 className="text-sm font-semibold text-fg">{title}</h3>
              {shared(slot.id).length > 0 && <p className="text-xs text-fg-muted">{formatMessage(t.shared, { slots: shared(slot.id).join(', ') })}</p>}
            </div>
            <div className="space-y-2">
              <h4 className="text-xs font-semibold text-fg-secondary">{t.removeTitle}</h4>
              <div role="radiogroup" aria-label={`${title}: ${t.removeTitle}`} className={picture ? 'realm-option-grid' : 'grid gap-2 sm:grid-cols-2 lg:grid-cols-3'}>
                <OptionCard role="radio" title={t.keep} description={t.keepText} checked={!swap} onSelect={() => setSwap(slot.id, null)} />
                {picks.map((value) => (
                  <OptionCard
                    key={value}
                    role="radio"
                    title={labels.pick(slot, value, resolved)}
                    origin={labels.origin(value)}
                    media={picture?.(value)}
                    checked={swap?.remove === value}
                    onSelect={() => setSwap(slot.id, swap?.remove === value ? null : { remove: value, add: '' })}
                  />
                ))}
              </div>
            </div>
            {swap && (
              <div className="space-y-2">
                <h4 className="text-xs font-semibold text-fg-secondary">{t.addTitle}</h4>
                {!swap.add && <p className="text-xs text-fg-muted">{t.chooseAdd}</p>}
                {spells ? (
                  <SpellPicker
                    slot={{ ...slot, count: 1, options: candidates }}
                    picks={swap.add ? [swap.add] : []}
                    onChange={(next) => setSwap(slot.id, { remove: swap.remove, add: next[0] ?? '' })}
                    content={content}
                    labels={labels}
                    dictionary={dictionary}
                    takenBy={
                      new Map(
                        candidates.flatMap((value) => {
                          const source = blockingSource(taken, slot, value);
                          return source && value !== swap.add ? [[value, labels.takenSource(source, resolved)] as const] : [];
                        }),
                      )
                    }
                  />
                ) : (
                  <div role="radiogroup" aria-label={`${title}: ${t.addTitle}`} className="grid gap-3 lg:grid-cols-2">
                    {candidates.map((value) => {
                      const text = description(slot, value);
                      const blocked = value === swap.add ? null : blockingSource(taken, slot, value);
                      return (
                        <div key={value} className="space-y-1.5">
                          <OptionCard
                            role="radio"
                            title={labels.pick(slot, value, resolved)}
                            origin={labels.origin(value)}
                            media={picture?.(value)}
                            checked={swap.add === value}
                            disabled={blocked !== null}
                            hint={blocked ? labels.takenSource(blocked, resolved) : undefined}
                            onSelect={() => setSwap(slot.id, { remove: swap.remove, add: swap.add === value ? '' : value })}
                          />
                          {text && labels.text(text) && (
                            <button type="button" className="realm-details-link" onClick={() => setDetail({ slot, value, text })}>
                              <Icon name="info" />
                              {dictionary.ui.details}
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </section>
        );
      })}
      {detail && (
        <DetailDrawer open title={labels.pick(detail.slot, detail.value, resolved)} onClose={() => setDetail(null)} closeLabel={dictionary.ui.close}>
          <div className="space-y-4">
            <RulesText text={labels.text(detail.text)} />
            {!detail.value.startsWith('campaign:') && <SrdNotice dictionary={dictionary} />}
          </div>
        </DetailDrawer>
      )}
    </div>
  );
}
