/**
 * Renders the choice slots of the rules engine (choices.ts) generically:
 * skills, tools, languages, equipment options, species options, feats.
 * Slots come from the content, so homebrew needs no extra UI.
 */
import OptionCard from '../../base/OptionCard';
import { formatMessage } from '../../../lib/ui/format';
import type { ChoiceSlot } from '../../../lib/rules/srd521/types';
import type { StepProps } from './types';

interface ChoiceSlotsProps extends StepProps {
  slots: ChoiceSlot[];
}

export const isSlotOpen = (slot: ChoiceSlot, picks: Map<string, string[]>): boolean =>
  slot.options !== null && (picks.get(slot.id)?.length ?? 0) < Math.min(slot.count, slot.options.length);

export default function ChoiceSlots({ slots, data, update, resolved, labels, t }: ChoiceSlotsProps) {
  const setPicks = (slot: ChoiceSlot, picks: string[]) => {
    const choices = { ...data.build.choices };
    if (picks.length === 0) delete choices[slot.id];
    else choices[slot.id] = picks;
    update({ build: { ...data.build, choices } });
  };

  return (
    <div className="space-y-6">
      {slots.map((slot) => {
        const picks = resolved.picks.get(slot.id) ?? [];
        const title = labels.slotTitle(slot);
        if (slot.options === null) {
          return (
            <section key={slot.id} className="space-y-2">
              <h3 className="text-sm font-semibold text-fg">{title}</h3>
              <p className="text-xs text-fg-muted">{t.choices.pending}</p>
            </section>
          );
        }
        const single = slot.count === 1;
        const full = picks.length >= slot.count;
        return (
          <section key={slot.id} className="space-y-3" aria-label={title}>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="text-sm font-semibold text-fg">{title}</h3>
              <span className="text-2xs text-fg-muted">
                {formatMessage(t.choices.progress, { picked: picks.length, count: slot.count })}
              </span>
            </div>
            <div
              role={single ? 'radiogroup' : 'group'}
              aria-label={title}
              className={slot.kind === 'equipment-option' ? 'grid gap-2' : 'grid gap-2 sm:grid-cols-2 lg:grid-cols-3'}
            >
              {slot.options.map((value) => {
                const checked = picks.includes(value);
                return (
                  <OptionCard
                    key={value}
                    role={single ? 'radio' : 'checkbox'}
                    title={slot.kind === 'equipment-option' ? value.toUpperCase() : labels.pick(slot, value, resolved)}
                    description={slot.kind === 'equipment-option' ? labels.pick(slot, value, resolved) : undefined}
                    checked={checked}
                    disabled={!checked && full && !single}
                    onSelect={() => {
                      if (single) setPicks(slot, checked ? [] : [value]);
                      else setPicks(slot, checked ? picks.filter((pick) => pick !== value) : [...picks, value]);
                    }}
                  />
                );
              })}
            </div>
          </section>
        );
      })}
    </div>
  );
}
