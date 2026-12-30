/**
 * Renders the choice slots of the rules engine (choices.ts) generically:
 * skills, tools, languages, equipment options, species options, feats,
 * class options, ability points and spells. Slots come from the content, so
 * homebrew needs no extra UI.
 *
 * - Spell slots use the SpellPicker (filters and spell texts).
 * - Ability points (`ability-increase`) are distributed with steppers.
 * - Feats, subclasses and class options show their rules text on demand;
 *   repeatable class options can be taken several times.
 */
import SrdNotice from '../../content/SrdNotice';
import { useMemo, useState } from 'react';
import DetailDrawer from '../../base/DetailDrawer';
import Icon from '../../base/Icon';
import NumberStepper from '../../base/NumberStepper';
import OptionCard from '../../base/OptionCard';
import { useWizardFilter, WizardSearchAll } from '../../base/wizard/WizardSearch';
import RulesText from '../../base/RulesText';
import { formatMessage } from '../../../lib/ui/format';
import { maxPicksOf, type ResolvedBuild } from '../../../lib/rules/srd521/choices';
import { abilityScoresBefore, SCORE_MAX } from '../../../lib/rules/srd521/abilities';
import type { LocalizedText } from '../../../lib/srd/content';
import type { ClassOption } from '../../../lib/srd/schema';
import type { ChoiceSlot } from '../../../lib/rules/srd521/types';
import { optionPictures, pictureKindOf, useOptionPictures } from './optionPictures';
import SpellPicker from './SpellPicker';
import { blockingSource, takenOptions } from '../../../lib/rules/srd521/sources';
import { isSlotOpen, slotAnchorId } from '../../../lib/characters/wizardChecklist';
import type { StepProps } from './types';
import '../../../i18n/parts/base';

interface ChoiceSlotsProps extends StepProps {
  slots: ChoiceSlot[];
  /** Picks per slot id made at an earlier level: shown as chosen, can't be removed (level up) */
  kept?: ReadonlyMap<string, ReadonlySet<string>>;
}

/** The class option behind a value of a `<class prefix>.options.<list>` slot (first or further class) */
export function classOption(resolved: ResolvedBuild, slot: ChoiceSlot, value: string): ClassOption | undefined {
  for (const cls of resolved.classes) {
    const list = cls.entry.data.optionLists?.find((candidate) => `${cls.prefix}.options.${candidate.key}` === slot.id);
    if (list) return list.options.find((option) => option.key === value);
  }
  return undefined;
}

const count = (picks: string[], value: string) => picks.filter((pick) => pick === value).length;

export default function ChoiceSlots(props: ChoiceSlotsProps) {
  const { slots, data, update, resolved, content, labels, t, dictionary, kept } = props;

  const setPicks = (slot: ChoiceSlot, picks: string[]) => {
    const choices = { ...data.build.choices };
    if (picks.length === 0) delete choices[slot.id];
    else choices[slot.id] = picks;
    update({ build: { ...data.build, choices } });
  };

  /** Sets how often `value` is picked, keeping the order of the other picks */
  const setTimes = (slot: ChoiceSlot, picks: string[], value: string, times: number) => {
    const others = picks.filter((pick) => pick !== value);
    setPicks(slot, [...others, ...Array.from({ length: times }, () => value)]);
  };

  const [detail, setDetail] = useState<{ slot: ChoiceSlot; value: string } | null>(null);
  // Step search: a matching slot title shows all its options, otherwise only the matching options
  const filter = useWizardFilter();
  const pictured = useOptionPictures();
  const optionTexts = (slot: ChoiceSlot, value: string): string[] => {
    const entryKind = slot.kind === 'feat' ? 'feat' : slot.kind === 'subclass' ? 'subclass' : slot.kind === 'cantrip' || slot.kind === 'spell' ? 'spell' : null;
    const names = entryKind ? Object.values(content.get(entryKind, value)?.name ?? {}) : [];
    const lines = slot.kind === 'equipment-option' ? labels.equipmentLines(slot, value, resolved) : [];
    return [labels.pick(slot, value, resolved), ...names, ...lines];
  };
  const taken = useMemo(() => takenOptions(resolved, content), [resolved, content]);
  const detailText = detail ? details(detail.slot, detail.value) : undefined;
  const detailKind = detail ? (detail.slot.kind === 'feat' ? 'feat' : detail.slot.kind === 'subclass' ? 'subclass' : detail.slot.kind === 'cantrip' || detail.slot.kind === 'spell' ? 'spell' : null) : null;
  const detailModified = detail && detailKind ? content.get(detailKind, detail.value)?.modified === true : false;

  function details(slot: ChoiceSlot, value: string): LocalizedText | undefined {
    switch (slot.kind) {
      case 'feat':
        return content.get('feat', value)?.description;
      case 'subclass':
        return content.get('subclass', value)?.description;
      case 'class-option':
        return classOption(resolved, slot, value)?.description;
      default:
        return undefined;
    }
  }

  return (
    <div className="space-y-6">
      {slots.map((slot) => {
        const picks = resolved.picks.get(slot.id) ?? [];
        const title = labels.slotTitle(slot);
        const titleHit = !filter.active || filter.matches([title]);
        const shownOptions = titleHit ? (slot.options ?? []) : (slot.options ?? []).filter((value) => filter.matches(optionTexts(slot, value)));
        if (!titleHit && shownOptions.length === 0) return null;
        if (slot.options === null) {
          return (
            <section key={slot.id} id={slotAnchorId(slot.id)} data-open-choice={isSlotOpen(slot, resolved.picks) ? 'true' : undefined} className="scroll-mt-24 space-y-2">
              <h3 className="text-sm font-semibold text-fg">{title}</h3>
              <p className="text-xs text-fg-muted">{t.choices.pending}</p>
            </section>
          );
        }
        const header = (
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="text-sm font-semibold text-fg">{title}</h3>
            <span className="text-2xs text-fg-muted">{formatMessage(t.choices.progress, { picked: picks.length, count: slot.count })}</span>
          </div>
        );

        if (slot.kind === 'cantrip' || slot.kind === 'spell' || slot.kind === 'spellbook' || slot.kind === 'spellbook-copy') {
          const takenBy = new Map<string, string>();
          for (const option of slot.options ?? []) {
            const source = blockingSource(taken, slot, option);
            if (source) takenBy.set(option, labels.takenSource(source, resolved));
          }
          const picker = (
            <SpellPicker
              slot={slot}
              picks={picks}
              onChange={(next) => setPicks(slot, next)}
              content={content}
              labels={labels}
              dictionary={dictionary}
              takenBy={takenBy}
              kept={kept?.get(slot.id)}
            />
          );
          return (
            <section key={slot.id} id={slotAnchorId(slot.id)} data-open-choice={isSlotOpen(slot, resolved.picks) ? 'true' : undefined} className="scroll-mt-24 space-y-3" aria-label={title}>
              {header}
              {/* A matching slot title shows every spell; otherwise the picker filters by the step search */}
              {titleHit && filter.active ? <WizardSearchAll>{picker}</WizardSearchAll> : picker}
            </section>
          );
        }

        if (slot.kind === 'ability-increase') {
          // Scores as this slot finds them, so no point goes above the feat's limit
          const scores = resolved.build.abilities ? abilityScoresBefore(resolved, slot.id) : null;
          const limit = slot.maximum ?? SCORE_MAX;
          return (
            <section key={slot.id} id={slotAnchorId(slot.id)} data-open-choice={isSlotOpen(slot, resolved.picks) ? 'true' : undefined} className="scroll-mt-24 space-y-3" aria-label={title}>
              {header}
              <ul className="grid gap-2 sm:grid-cols-2">
                {slot.options.map((ability) => {
                  const times = count(picks, ability);
                  const free = slot.count - picks.length;
                  return (
                    <li key={ability} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-lg border border-line-subtle bg-surface px-3 py-2">
                      <span className="min-w-0 text-sm text-fg">
                        {labels.ability(ability)}
                        {scores && <span className="ml-1 text-2xs text-fg-faint">({scores[ability as keyof typeof scores]})</span>}
                      </span>
                      <NumberStepper
                        value={times}
                        min={0}
                        max={Math.min(maxPicksOf(slot, ability), times + free, scores ? Math.max(times, limit - scores[ability as keyof typeof scores]) : Infinity)}
                        onChange={(next) => setTimes(slot, picks, ability, next)}
                        label={labels.ability(ability)}
                        decreaseLabel={`${labels.ability(ability)}: ${t.choices.remove}`}
                        increaseLabel={`${labels.ability(ability)}: ${t.choices.add}`}
                        format={(value) => `+${value}`}
                      />
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        }

        const single = slot.count === 1;
        const full = picks.length >= slot.count;
        const picture = optionPictures(pictured, content, pictureKindOf(slot), slot.options);
        const wide = slot.kind === 'equipment-option' || slot.kind === 'class-option' || slot.kind === 'feat' || slot.kind === 'subclass';
        return (
          <section key={slot.id} id={slotAnchorId(slot.id)} data-open-choice={isSlotOpen(slot, resolved.picks) ? 'true' : undefined} className="scroll-mt-24 space-y-3" aria-label={title}>
            {header}
            <div
              role={single ? 'radiogroup' : 'group'}
              aria-label={title}
              className={slot.kind === 'equipment-option' ? 'grid gap-2' : picture ? 'realm-option-grid' : wide ? 'grid gap-3 lg:grid-cols-2' : 'grid gap-2 sm:grid-cols-2 lg:grid-cols-3'}
            >
              {shownOptions.map((value) => {
                const times = count(picks, value);
                const checked = times > 0;
                const option = slot.kind === 'class-option' ? classOption(resolved, slot, value) : undefined;
                const note = [
                  option?.prerequisite ? formatMessage(t.choices.prerequisite, { text: labels.text(option.prerequisite.text) }) : null,
                  option?.cost !== undefined ? formatMessage(t.choices.cost, { cost: option.cost }) : null,
                ]
                  .filter(Boolean)
                  .join(' · ');
                const text = details(slot, value);
                const repeatable = maxPicksOf(slot, value) > 1;
                // Already granted elsewhere (feedback 3.4): grey out and name the source.
                const blocked = blockingSource(taken, slot, value);
                const blockedLabel = blocked ? labels.takenSource(blocked, resolved) : undefined;
                const entryKind = slot.kind === 'feat' ? 'feat' : slot.kind === 'subclass' ? 'subclass' : null;
                const approvalHint = entryKind && content.get(entryKind, value)?.requiresApproval ? t.choices.needsApproval : undefined;
                const fixed = checked && (kept?.get(slot.id)?.has(value) ?? false);
                return (
                  <div key={value} className="space-y-1.5">
                    <OptionCard
                      role={single ? 'radio' : 'checkbox'}
                      title={slot.kind === 'equipment-option' ? formatMessage(t.choices.equipmentOption, { key: value.toUpperCase() }) : labels.pick(slot, value, resolved)}
                      origin={labels.origin(value)}
                      media={picture?.(value)}
                      description={slot.kind === 'equipment-option' ? undefined : note || undefined}
                      checked={checked}
                      disabled={fixed || (!checked && full && !single) || (!checked && blocked !== null)}
                      hint={fixed ? t.choices.kept : blockedLabel && checked ? formatMessage(t.choices.takenConflict, { reason: blockedLabel }) : (blockedLabel ?? approvalHint)}
                      hintTone={blocked && checked ? 'warning' : 'muted'}
                      onSelect={() => {
                        if (single) setPicks(slot, checked ? [] : [value]);
                        else setPicks(slot, checked ? picks.filter((pick) => pick !== value) : [...picks, value]);
                      }}
                    >
                      {slot.kind === 'equipment-option' && (
                        <span className="mt-2 grid grid-cols-[repeat(auto-fill,minmax(min(100%,12rem),1fr))] gap-x-4 gap-y-1">
                          {labels.equipmentLines(slot, value, resolved).map((line, index) => (
                            <span key={index} className="flex items-start gap-1.5 text-xs text-fg-secondary">
                              <Icon name="package" className="mt-0.5 shrink-0 text-fg-faint" />
                              {line}
                            </span>
                          ))}
                        </span>
                      )}
                    </OptionCard>
                    {repeatable && checked && !fixed && (
                      <NumberStepper
                        value={times}
                        min={1}
                        max={Math.min(maxPicksOf(slot, value), times + slot.count - picks.length)}
                        onChange={(next) => setTimes(slot, picks, value, next)}
                        label={labels.pick(slot, value, resolved)}
                        decreaseLabel={t.choices.remove}
                        increaseLabel={t.choices.add}
                        format={(n) => formatMessage(t.choices.times, { count: n })}
                      />
                    )}
                    {text && labels.text(text) && (
                      <button type="button" className="realm-details-link" onClick={() => setDetail({ slot, value })}>
                        <Icon name="info" />
                        {dictionary.ui.details}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        );
      })}
      {detail && detailText && (
        <DetailDrawer open title={labels.pick(detail.slot, detail.value, resolved)} onClose={() => setDetail(null)} closeLabel={dictionary.ui.close}>
          <div className="space-y-4">
            <RulesText text={labels.text(detailText)} />
            {/* Options without a campaign reference are SRD rules (feats, spells, subclasses, skills, tools) */}
            {!detail.value.startsWith('campaign:') && <SrdNotice dictionary={dictionary} modified={detailModified} />}
          </div>
        </DetailDrawer>
      )}
    </div>
  );
}
