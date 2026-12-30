/**
 * Pieces shared by the distribution wizard, the distribution log and the
 * party storage: share mode controls, and texts for coins and items.
 */
import Button from '../../base/Button';
import NumberField from '../../base/NumberField';
import SegmentedControl from '../../base/SegmentedControl';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/items';
import type { CurrencyBook, Purse } from '../../../lib/campaign/currency';
import { evenPercents, type SplitMode } from '../../../lib/campaign/distribution';
import type { HeldItem, ItemChange } from '../../../lib/campaign/inventory';
import { formatMessage } from '../../../lib/ui/format';
import { formatPurse, purseLines } from '../currency/labels';
import { stageName, type ConditionStage } from '../../../lib/items/conditions';

type Labels = TranslationDictionary['distribution'];
type CurrencyLabels = TranslationDictionary['currencies'];

/** "Everyone the same" or a split, and how to split */
export type ShareChoice = { mode: 'each' | 'split'; split: Exclude<SplitMode, 'each'> };
export const shareModeOf = (choice: ShareChoice): SplitMode => (choice.mode === 'each' ? 'each' : choice.split);

export interface Recipient {
  /** Character id or `party:<id>` */
  key: string;
  name: string;
}

/** "+3 GP, -1 PP" */
export function signedPurse(purse: Purse, book: CurrencyBook, c: CurrencyLabels, lang: string): string {
  return purseLines(purse, book)
    .map((line) => `${line.count > 0 ? '+' : ''}${formatPurse({ [line.key]: line.count }, book, c, lang)}`)
    .join(', ');
}

/** "2 Rope, Silver key" (signed when asked) */
export function itemsText(items: readonly (HeldItem | ItemChange)[], labelOf: (item: HeldItem | ItemChange) => string, lang: string, signed = false): string {
  return items
    .map((item) => {
      const count = signed && item.quantity > 0 ? `+${item.quantity.toLocaleString(lang)}` : item.quantity.toLocaleString(lang);
      return signed || item.quantity !== 1 ? `${count} ${labelOf(item)}` : labelOf(item);
    })
    .join(', ');
}

interface ShareControlsProps {
  choice: ShareChoice;
  onChange: (choice: ShareChoice) => void;
  /** Recipients for percent fields; percent and individual are left out when there is only one */
  recipients: readonly Recipient[];
  percents: Readonly<Record<string, number | null>>;
  onPercents: (percents: Record<string, number | null>) => void;
  t: Labels;
  /** Without percent (items) */
  noPercent?: boolean;
  /** The percent fields stand beside each recipient instead; the sum stays here */
  percentElsewhere?: boolean;
}

/** Mode, split kind and the percent fields */
export function ShareControls({ choice, onChange, recipients, percents, onPercents, t, noPercent, percentElsewhere }: ShareControlsProps) {
  const sum = recipients.reduce((total, recipient) => total + (percents[recipient.key] ?? 0), 0);
  const choose = (split: ShareChoice['split']) => {
    onChange({ mode: 'split', split });
    if (split === 'percent' && recipients.every((recipient) => percents[recipient.key] == null)) onPercents(evenPercents(recipients.map((recipient) => recipient.key)));
  };
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-4">
        <div className="space-y-2">
          <p className="text-sm font-medium text-fg">{t.mode}</p>
          <SegmentedControl
            label={t.mode}
            value={choice.mode}
            onChange={(mode) => (mode === 'split' ? choose(choice.split) : onChange({ ...choice, mode }))}
            options={[
              { value: 'each', label: t.modeEach },
              { value: 'split', label: t.modeSplit },
            ]}
          />
        </div>
        {choice.mode === 'split' && (
          <div className="space-y-2">
            <p className="text-sm font-medium text-fg">{t.splitMode}</p>
            <SegmentedControl
              label={t.splitMode}
              value={choice.split}
              onChange={choose}
              options={[
                { value: 'equal' as const, label: t.splitEqual },
                ...(noPercent ? [] : [{ value: 'percent' as const, label: t.splitPercent }]),
                { value: 'individual' as const, label: t.splitIndividual },
              ]}
            />
          </div>
        )}
      </div>
      {choice.mode === 'split' && choice.split === 'percent' && !noPercent && (
        <div className="space-y-2 rounded-lg border border-line-subtle bg-surface-sunken/40 p-3">
          {!percentElsewhere && (
            <div className="flex flex-wrap gap-3">
              {recipients.map((recipient) => (
                <NumberField
                  key={recipient.key}
                  label={recipient.name}
                  value={percents[recipient.key] ?? null}
                  onChange={(value) => onPercents({ ...percents, [recipient.key]: value })}
                  min={0}
                  max={100}
                  optional
                  hint="%"
                  className="w-36"
                />
              ))}
            </div>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <p className={`text-2xs ${sum === 100 ? 'text-fg-muted' : 'text-warning'}`} aria-live="polite">
              {formatMessage(t.percentSum, { sum })}
            </p>
            <Button size="sm" variant="ghost" icon="rotate-ccw" onClick={() => onPercents(evenPercents(recipients.map((recipient) => recipient.key)))}>
              {t.percentEven}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

/** Item names with their condition in brackets while conditions are on (phase L) */
export function withConditionLabels(
  labelOf: (item: HeldItem | ItemChange) => string,
  stages: readonly ConditionStage[],
  dictionary: TranslationDictionary,
): (item: HeldItem | ItemChange) => string {
  if (stages.length === 0) return labelOf;
  return (item) => {
    const stage = 'ref' in item && item.condition ? stages.find((entry) => entry.id === item.condition) : undefined;
    return stage ? `${labelOf(item)} (${stageName(stage, dictionary.itemConditions.stages)})` : labelOf(item);
  };
}
