/**
 * Renders the choice slots of the rules engine (choices.ts) generically:
 * skills, tools, languages, equipment options, species options, feats,
 * class options, ability points and spells. Slots come from the content, so
 * homebrew needs no extra UI.
 *
 * - Spell slots use the SpellPicker (filters and spell texts).
 * - Ability points (`ability-increase`) are distributed with steppers.
 * - Feats, subclasses and class options say in a few words what they do and
 *   show their rules text on demand;
 *   repeatable class options can be taken several times.
 */
import SrdNotice from '../../content/SrdNotice';
import { Fragment, useMemo, useState, type ReactNode } from 'react';
import Button from '../../base/Button';
import DetailDrawer from '../../base/DetailDrawer';
import NumberStepper from '../../base/NumberStepper';
import { useWizardFilter, WizardSearchAll } from '../../base/wizard/WizardSearch';
import RulesText from '../../base/RulesText';
import { compareLabels } from '../../../lib/ui/collate';
import { formatMessage } from '../../../lib/ui/format';
import { maxPicksOf, type ResolvedBuild } from '../../../lib/rules/srd521/choices';
import { abilityScoresBefore, SCORE_MAX } from '../../../lib/rules/srd521/abilities';
import type { LocalizedText } from '../../../lib/srd/content';
import { teaser } from '../../../lib/srd/teaser';
import type { ClassOption, EquipmentOption } from '../../../lib/srd/schema';
import type { ChoiceSlot } from '../../../lib/rules/srd521/types';
import { ChoiceHead, ChoiceList, ChoiceRow, ChoiceTile, ChoiceTiles, ChoiceWords } from './choice';
import { optionPictures, pictureKindOf, thingPicture, useOptionPictures } from './optionPictures';
import SpellPicker from './SpellPicker';
import { deriveFromResolved } from '../../../lib/rules/srd521/derive';
import { alwaysReady, readyAnyway } from '../../../lib/rules/srd521/swapping';
import { blockingSource, takenOptions } from '../../../lib/rules/srd521/sources';
import { isSlotOpen, slotAnchorId } from '../../../lib/characters/wizardChecklist';
import type { StepProps } from './types';
import '../../../i18n/parts/base';
import '../../../i18n/parts/vocabulary';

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

/** What a starting equipment option holds */
const equipmentOf = (resolved: ResolvedBuild, slot: ChoiceSlot, value: string): EquipmentOption | null =>
  (slot.source === 'class' ? resolved.classEntry : resolved.background)?.data.startingEquipment.find(({ key }) => key === value) ?? null;

const count = (picks: string[], value: string) => picks.filter((pick) => pick === value).length;

/** Kinds whose options stand in the order of their names; the others keep the order of the rules */
const BY_NAME: ReadonlySet<ChoiceSlot['kind']> = new Set(['skill', 'tool', 'language', 'item', 'weapon-mastery', 'feat']);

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
  // Choices that were complete when the step opened, until their others are asked for
  const [settled, setSettled] = useState<ReadonlyMap<string, readonly string[]>>(() => new Map(slots.filter((slot) => !isSlotOpen(slot, resolved.picks)).map(({ id }) => [id, resolved.picks.get(id) ?? []])));
  const unfold = (id: string) => setSettled((before) => new Map([...before].filter(([other]) => other !== id)));
  const taken = useMemo(() => takenOptions(resolved, content), [resolved, content]);
  // Always prepared spells have no place to take: only one chosen before they were stays in sight
  const spellSlots = slots.some(({ kind }) => kind === 'spell');
  const always = useMemo(() => (spellSlots ? alwaysReady(deriveFromResolved(resolved, content)) : new Set<string>()), [spellSlots, resolved, content]);
  const offered = (slot: ChoiceSlot): string[] => {
    const picks = resolved.picks.get(slot.id) ?? [];
    return slot.kind === 'spell' ? (slot.options ?? []).filter((value) => picks.includes(value) || !always.has(value)) : (slot.options ?? []);
  };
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
    <div className="space-y-8">
      {slots.map((slot) => {
        const picks = resolved.picks.get(slot.id) ?? [];
        const title = labels.slotTitle(slot);
        const titleHit = !filter.active || filter.matches([title]);
        const matching = titleHit ? offered(slot) : offered(slot).filter((value) => filter.matches(optionTexts(slot, value)));
        const shownOptions = BY_NAME.has(slot.kind) ? [...matching].sort((a, b) => compareLabels(labels.pick(slot, a, resolved), labels.pick(slot, b, resolved))) : matching;
        if (!titleHit && shownOptions.length === 0) return null;
        if (slot.options === null) {
          return (
            <section key={slot.id} id={slotAnchorId(slot.id)} data-open-choice={isSlotOpen(slot, resolved.picks) ? 'true' : undefined} className="space-y-2">
              <ChoiceHead title={title} />
              <p className="text-sm text-fg-secondary">{t.choices.pending}</p>
            </section>
          );
        }
        const parts = labels.slotParts(slot);
        const header = <ChoiceHead title={parts.title} hint={parts.source ?? undefined} picked={picks.length} count={slot.count} progress={formatMessage(t.choices.progress, { picked: picks.length, count: slot.count })} />;

        if (slot.kind === 'cantrip' || slot.kind === 'spell' || slot.kind === 'spellbook' || slot.kind === 'spellbook-copy') {
          const options = offered(slot);
          const takenBy = new Map<string, string>();
          for (const option of slot.options ?? []) {
            const source = blockingSource(taken, slot, option);
            if (source) takenBy.set(option, labels.takenSource(source, resolved));
          }
          const picker = (
            <SpellPicker
              slot={{ ...slot, options }}
              picks={picks}
              onChange={(next) => setPicks(slot, next)}
              content={content}
              labels={labels}
              dictionary={dictionary}
              takenBy={takenBy}
              kept={kept?.get(slot.id)}
              anyway={new Set(picks.filter((value) => readyAnyway(slot, value, always)))}
            />
          );
          return (
            <section key={slot.id} id={slotAnchorId(slot.id)} data-open-choice={isSlotOpen(slot, resolved.picks) ? 'true' : undefined} className="space-y-3" aria-label={title}>
              {header}
              {/* A matching slot title shows every spell; otherwise the picker filters by the step search */}
              {titleHit && filter.active ? <WizardSearchAll>{picker}</WizardSearchAll> : picker}
              {options.length < (slot.options?.length ?? 0) && <p className="text-xs text-fg-secondary">{t.choices.alwaysComes}</p>}
            </section>
          );
        }

        if (slot.kind === 'ability-increase') {
          // Scores as this slot finds them, so no point goes above the feat's limit
          const scores = resolved.build.abilities ? abilityScoresBefore(resolved, slot.id) : null;
          const limit = slot.maximum ?? SCORE_MAX;
          return (
            <section key={slot.id} id={slotAnchorId(slot.id)} data-open-choice={isSlotOpen(slot, resolved.picks) ? 'true' : undefined} className="space-y-3" aria-label={title}>
              {header}
              <ul className="realm-surface realm-list-rule px-4">
                {slot.options.map((ability) => {
                  const times = count(picks, ability);
                  const free = slot.count - picks.length;
                  return (
                    <li key={ability} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-1">
                      <span className="min-w-0 text-sm text-fg">
                        {labels.ability(ability)}
                        {scores && <span className="ml-1.5 text-xs text-fg-secondary">({scores[ability as keyof typeof scores]})</span>}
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
        const role = single ? 'radio' : 'checkbox';
        const full = picks.length >= slot.count;
        const choose = (value: string) => {
          const checked = picks.includes(value);
          if (single) setPicks(slot, checked ? [] : [value]);
          else setPicks(slot, checked ? picks.filter((pick) => pick !== value) : [...picks, value]);
        };
        const stateOf = (value: string) => {
          const checked = picks.includes(value);
          // Already granted elsewhere (feedback 3.4): grey out and name the source.
          const blocked = blockingSource(taken, slot, value);
          const fixed = checked && (kept?.get(slot.id)?.has(value) ?? false);
          const reason = blocked ? labels.takenSource(blocked, resolved) : undefined;
          const entryKind = slot.kind === 'feat' ? 'feat' : slot.kind === 'subclass' ? 'subclass' : null;
          return {
            checked,
            fixed,
            locked: fixed || (!checked && blocked !== null),
            disabled: fixed || (!checked && ((full && !single) || blocked !== null)),
            conflict: checked && blocked !== null,
            hint: fixed ? t.choices.kept : reason ? (checked ? formatMessage(t.choices.takenConflict, { reason }) : reason) : entryKind && content.get(entryKind, value)?.requiresApproval ? t.choices.needsApproval : undefined,
          };
        };
        const frame = (children: ReactNode) => (
          <section key={slot.id} id={slotAnchorId(slot.id)} data-open-choice={isSlotOpen(slot, resolved.picks) ? 'true' : undefined} className="space-y-3" aria-label={title}>
            {header}
            {children}
          </section>
        );

        // Two or three short names need no list
        if (slot.kind === 'ability' || slot.kind === 'size' || (slot.kind === 'skill' && slot.options.length <= 3)) {
          const reasons = shownOptions.flatMap((value) => {
            const { hint } = stateOf(value);
            return hint ? [formatMessage(t.choices.reason, { option: labels.pick(slot, value, resolved), reason: hint })] : [];
          });
          return frame(
            <>
              <ChoiceWords
                label={title}
                role={role}
                onSelect={choose}
                words={shownOptions.map((value) => {
                  const { checked, disabled } = stateOf(value);
                  return { value, label: labels.pick(slot, value, resolved), checked, disabled };
                })}
              />
              {reasons.map((reason) => (
                <p key={reason} className="text-xs text-fg-secondary">
                  {reason}
                </p>
              ))}
            </>,
          );
        }

        const picture = optionPictures(pictured, content, pictureKindOf(slot), slot.options);
        // What was chosen when the step opened stands alone, also once it is given up; the others come on request
        const before = settled.get(slot.id) ?? [];
        const stays = shownOptions.filter((value) => picks.includes(value) || before.includes(value));
        const folded = before.length > 0 && !filter.active && shownOptions.length > stays.length + (single ? 3 : 14);
        const listed = folded ? stays : shownOptions;
        const others = folded && (
          <div className="text-center">
            <Button onClick={() => unfold(slot.id)}>{t.choices.others}</Button>
          </div>
        );

        if (slot.kind === 'language' && picture) {
          return frame(
            <>
              <ChoiceTiles label={title} role={role} small>
                {listed.map((value) => {
                  const { checked, disabled, hint } = stateOf(value);
                  return <ChoiceTile key={value} role={role} title={labels.pick(slot, value, resolved)} text={hint ?? labels.origin(value)} picture={picture(value)} checked={checked} disabled={disabled} onSelect={() => choose(value)} />;
                })}
              </ChoiceTiles>
              {others}
            </>,
          );
        }

        const names = !picture && !['equipment-option', 'class-option', 'feat', 'subclass', 'option', 'species-option', 'weapon-mastery'].includes(slot.kind);
        return frame(
          <>
            <ChoiceList label={title} role={role} columns={names}>
              {listed.map((value) => {
                const state = stateOf(value);
                const times = count(picks, value);
                const option = slot.kind === 'class-option' ? classOption(resolved, slot, value) : undefined;
                const terms = [
                  option?.prerequisite ? formatMessage(t.choices.prerequisite, { text: labels.text(option.prerequisite.text) }) : null,
                  option?.cost !== undefined ? formatMessage(t.choices.cost, { cost: option.cost }) : null,
                ]
                  .filter(Boolean)
                  .join(' · ');
                const rules = labels.text(details(slot, value));
                const name = labels.pick(slot, value, resolved);
                const kit = slot.kind === 'equipment-option' ? equipmentOf(resolved, slot, value) : null;
                const weapon = slot.kind === 'weapon-mastery' ? content.get('item', value) : null;
                const mastery = weapon?.data.weapon?.mastery;
                const textOf = () => {
                  if (kit) return kit.items.length > 0 ? name : t.choices.coinsOnly;
                  if (mastery) return dictionary.vocabulary.masteries[mastery];
                  return rules ? teaser(rules) : undefined;
                };
                return (
                  <ChoiceRow
                    key={value}
                    role={role}
                    title={kit && kit.items.length > 0 ? t.choices.equipmentTitle : name}
                    text={textOf()}
                    more={terms || undefined}
                    origin={labels.origin(value)}
                    picture={weapon ? thingPicture('item', weapon, 'slot-weapon') : picture?.(value)}
                    checked={state.checked}
                    disabled={state.disabled}
                    locked={state.locked}
                    hint={state.hint}
                    hintTone={state.conflict ? 'warning' : undefined}
                    onSelect={() => choose(value)}
                    info={rules ? { label: formatMessage(t.choices.detailsOf, { name }), open: () => setDetail({ slot, value }) } : undefined}
                    end={
                      maxPicksOf(slot, value) > 1 && state.checked && !state.fixed ? (
                        <NumberStepper
                          value={times}
                          min={1}
                          max={Math.min(maxPicksOf(slot, value), times + slot.count - picks.length)}
                          onChange={(next) => setTimes(slot, picks, value, next)}
                          label={name}
                          decreaseLabel={t.choices.remove}
                          increaseLabel={t.choices.add}
                          format={(n) => formatMessage(t.choices.times, { count: n })}
                        />
                      ) : undefined
                    }
                  >
                    {kit && kit.items.length > 0 && (
                      <span className="realm-choice-things" aria-hidden="true">
                        {kit.items.map((item, index) => (
                          <Fragment key={index}>{thingPicture('item', 'item' in item ? content.get('item', content.resolve('item', item.item)) : null, 'package')}</Fragment>
                        ))}
                      </span>
                    )}
                  </ChoiceRow>
                );
              })}
            </ChoiceList>
            {others}
          </>,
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
