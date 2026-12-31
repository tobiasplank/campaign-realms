/**
 * Level-up step "Replace" (plan 20261206_plan_level_up.md, section 12.4): the
 * class that gains a level may allow replacing one earlier pick per slot
 * (cantrips, prepared spells, class options, a fighting style). Keeping
 * everything is the default; the replacement goes into `LevelUpPlan.swaps`
 * and the engine applies it (`applyLevelUp`).
 */
import { useMemo, useState, type ReactNode } from 'react';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/advancing';
import '../../../i18n/parts/base';
import '../../../i18n/parts/characterWizard';
import '../../../i18n/parts/characters';
import type { LevelUpPlan, LevelUpSwap, LevelUpSwapSlot } from '../../../lib/rules/srd521/advancement';
import type { RulesContent } from '../../../lib/rules/srd521/content';
import { blockingSource, takenOptions } from '../../../lib/rules/srd521/sources';
import type { ChoiceSlot } from '../../../lib/rules/srd521/types';
import type { LocalizedText } from '../../../lib/srd/content';
import { teaser } from '../../../lib/srd/teaser';
import { formatMessage } from '../../../lib/ui/format';
import Button from '../../base/Button';
import DetailDrawer from '../../base/DetailDrawer';
import RulesText from '../../base/RulesText';
import WizardStepHeader from '../../base/wizard/WizardStepHeader';
import SrdNotice from '../../content/SrdNotice';
import type { RulesLabels } from '../labels';
import { SCHOOL_ICONS } from '../schoolIcons';
import { spellLevelLabel } from '../SpellPicture';
import { ChoiceHead, ChoiceList, ChoiceRow } from '../wizard/choice';
import { classOption } from '../wizard/ChoiceSlots';
import { optionPictures, pictureKindOf, thingPicture, useOptionPictures } from '../wizard/optionPictures';
import SpellPicker from '../wizard/SpellPicker';
import { sharedSwap, swapSlotsOf, withSwap, type LevelInfo } from './plan';
import '../../../styles/level-up.css';

interface SwapStepProps {
  levels: readonly LevelInfo[];
  plan: LevelUpPlan;
  onChange: (plan: LevelUpPlan) => void;
  content: RulesContent;
  labels: RulesLabels;
  dictionary: TranslationDictionary;
}

export default function SwapStep({ levels, plan, ...rest }: SwapStepProps) {
  const t = rest.dictionary.levelUp.swapStep;
  const groups = levels.map((info) => ({ info, slots: swapSlotsOf(info, plan) })).filter(({ slots }) => slots.length > 0);
  return (
    <div className="realm-level-step">
      <WizardStepHeader title={t.title} description={t.text} />
      {groups.map(({ info, slots }) => (
        <LevelSwaps key={info.level} info={info} slots={slots} plan={plan} heading={groups.length > 1 ? formatMessage(t.level, { level: info.level }) : undefined} {...rest} />
      ))}
    </div>
  );
}

function LevelSwaps({ info, slots, heading, plan, onChange, content, labels, dictionary }: Omit<SwapStepProps, 'levels'> & { info: LevelInfo; slots: LevelUpSwapSlot[]; heading?: string }) {
  const { index, resolvedAfter: resolved } = info;
  const t = dictionary.levelUp.swapStep;
  const { choices } = dictionary.characterWizard;
  const [detail, setDetail] = useState<{ slot: ChoiceSlot; value: string; text: LocalizedText } | null>(null);
  /** Slots where a pick to replace is being chosen */
  const [asking, setAsking] = useState<ReadonlySet<string>>(new Set());
  const pictured = useOptionPictures();
  const taken = useMemo(() => takenOptions(resolved, content), [resolved, content]);

  const ask = (slot: string, on: boolean) => setAsking((current) => new Set([...current].filter((id) => id !== slot).concat(on ? slot : [])));
  const groups = new Map(slots.map((entry) => [entry.slot.id, entry.group]));
  const setSwap = (slot: string, next: Omit<LevelUpSwap, 'level' | 'slot'> | null) => onChange(withSwap(plan, slots, index, slot, next));
  /** Titles of the other slots that share the slot's replacement */
  const sharing = (slot: string): string[] => slots.filter((entry) => entry.slot.id !== slot && entry.group === groups.get(slot)).map((entry) => labels.slotTitle(entry.slot));
  /** Why a slot takes no replacement now: another one has it, named with what goes and what comes */
  const usedText = ({ slot: id, remove, add }: LevelUpSwap): string => {
    const slot = slots.find((entry) => entry.slot.id === id)?.slot;
    if (!slot) return '';
    const names = { slot: labels.slotTitle(slot), remove: labels.pick(slot, remove, resolved) };
    return add ? formatMessage(t.used, { ...names, add: labels.pick(slot, add, resolved) }) : formatMessage(t.usedOpen, names);
  };

  const description = (slot: ChoiceSlot, value: string): LocalizedText | undefined => {
    if (slot.kind === 'feat') return content.get('feat', value)?.description;
    if (slot.kind === 'class-option') return classOption(resolved, slot, value)?.description;
    return undefined;
  };

  return (
    <>
      {slots.map(({ slot, picks }) => {
        const swap = plan.swaps?.find((entry) => entry.level === index && entry.slot === slot.id);
        const title = labels.slotTitle(slot);
        const parts = labels.slotParts(slot);
        const current = resolved.picks.get(slot.id) ?? [];
        // Replacements: options not picked yet (the chosen replacement stays selectable)
        const candidates = (slot.options ?? []).filter((value) => value !== swap?.remove && (!current.includes(value) || value === swap?.add));
        const spells = slot.kind === 'cantrip' || slot.kind === 'spell';
        const optionPicture = optionPictures(pictured, content, pictureKindOf(slot), slot.options ?? []);
        const used = swap ? null : sharedSwap(plan, slots, index, slot.id);
        const others = sharing(slot.id);
        const open = !swap && !used && asking.has(slot.id);
        const reasonOf = (value: string) => {
          const source = value === swap?.add ? null : blockingSource(taken, slot, value);
          return source ? labels.takenSource(source, resolved) : undefined;
        };
        const row = (value: string, state: { checked: boolean; hint?: string; onSelect: () => void }): ReactNode => {
          const spell = spells ? content.get('spell', value) : null;
          const text = description(slot, value);
          const rules = labels.text(text);
          const name = labels.pick(slot, value, resolved);
          return (
            <ChoiceRow
              key={value}
              role="radio"
              circle
              title={name}
              text={spell ? spellLevelLabel(spell.data.level, dictionary) : rules ? teaser(rules) : undefined}
              origin={labels.origin(value)}
              picture={spell ? pictured && thingPicture('spell', spell, SCHOOL_ICONS[spell.data.school]) : optionPicture?.(value)}
              info={text && rules ? { label: formatMessage(choices.detailsOf, { name }), open: () => setDetail({ slot, value, text }) } : undefined}
              disabled={Boolean(state.hint)}
              locked={Boolean(state.hint)}
              {...state}
            />
          );
        };
        return (
          <section key={slot.id} className="space-y-4" aria-label={heading ? `${heading}: ${title}` : title} data-open-choice={(swap && !swap.add) || undefined}>
            <ChoiceHead title={parts.title} hint={[heading, parts.source].filter(Boolean).join(', ') || undefined} />
            {others.length > 0 && <p className="text-xs text-fg-secondary">{used ? usedText(used) : formatMessage(t.shared, { slots: others.join(', ') })}</p>}
            <ChoiceList label={title} role="radio">
              <ChoiceRow
                role="radio"
                circle
                title={t.keep}
                checked={!swap && !open}
                onSelect={() => {
                  ask(slot.id, false);
                  setSwap(slot.id, null);
                }}
              />
              <ChoiceRow role="radio" circle title={t.replace} checked={Boolean(swap) || open} disabled={used !== null} onSelect={() => !swap && ask(slot.id, true)} />
            </ChoiceList>
            {(swap || open) && (
              <div className="space-y-2">
                <h4 className="realm-level-subhead">{t.removeTitle}</h4>
                <ChoiceList label={`${title}: ${t.removeTitle}`} role="radio">
                  {(swap ? [swap.remove] : picks).map((value) =>
                    row(value, {
                      checked: swap?.remove === value,
                      onSelect: () => !swap && setSwap(slot.id, { remove: value, add: '' }),
                    }),
                  )}
                </ChoiceList>
                {swap && picks.length > 1 && (
                  <div className="text-center">
                    <Button
                      onClick={() => {
                        setSwap(slot.id, null);
                        ask(slot.id, true);
                      }}
                    >
                      {t.another}
                    </Button>
                  </div>
                )}
              </div>
            )}
            {swap && (
              <div className="space-y-2">
                <h4 className="realm-level-subhead">{t.addTitle}</h4>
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
                          const reason = reasonOf(value);
                          return reason ? [[value, reason] as const] : [];
                        }),
                      )
                    }
                  />
                ) : (
                  <ChoiceList label={`${title}: ${t.addTitle}`} role="radio">
                    {candidates.map((value) => row(value, { checked: swap.add === value, hint: reasonOf(value), onSelect: () => setSwap(slot.id, { remove: swap.remove, add: value }) }))}
                  </ChoiceList>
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
    </>
  );
}
