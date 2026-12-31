/**
 * Pieces shared by the distribution wizard, the distribution log and the
 * party storage: share mode controls, and texts for coins and items.
 */
import Button from '../../base/Button';
import SegmentedControl from '../../base/SegmentedControl';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/items';
import '../../../styles/campaign.css';
import type { CurrencyBook, Purse } from '../../../lib/campaign/currency';
import { evenPercents, type ItemMode, type SplitMode } from '../../../lib/campaign/distribution';
import type { HeldItem, ItemChange, TextDetails } from '../../../lib/campaign/inventory';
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

/** An item being shared out, with how it is */
export interface ItemRow {
  key: string;
  label: string;
  ref?: string;
  name?: string;
  /** Description and picture of a text item from the storage */
  details?: TextDetails;
  /** Stage of the item condition (phase L), for catalog items while conditions are on */
  condition?: string;
  quantity: number | null;
  mode: ItemMode;
  individual: Record<string, number | null>;
}

/** So many pieces of a row */
export const changeOf = (row: ItemRow, quantity: number): ItemChange =>
  row.ref ? { ref: row.ref, quantity, ...(row.condition ? { condition: row.condition } : {}) } : { name: row.name ?? row.label, quantity, ...row.details };

/** With its sign, and a real minus */
export const signedNumber = (amount: number, lang: string) => amount.toLocaleString(lang, { signDisplay: 'exceptZero' }).replace('-', '\u2212');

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
      return signed || item.quantity !== 1 ? `${count}${signed ? '' : ' ×'} ${labelOf(item)}` : labelOf(item);
    })
    .join(', ');
}

interface ShareControlsProps {
  choice: ShareChoice;
  onChange: (choice: ShareChoice) => void;
  /** Percent of each recipient, typed beside each of them; left out where nothing is split by percent (items) */
  percents?: { recipients: readonly Recipient[]; values: Readonly<Record<string, number | null>>; onChange: (percents: Record<string, number | null>) => void };
  t: Labels;
}

/** Everyone the same or a split, and how it is split */
export function ShareControls({ choice, onChange, percents, t }: ShareControlsProps) {
  const keys = percents?.recipients.map((recipient) => recipient.key) ?? [];
  const sum = keys.reduce((total, key) => total + (percents?.values[key] ?? 0), 0);
  const choose = (split: ShareChoice['split']) => {
    onChange({ mode: 'split', split });
    if (split === 'percent' && keys.every((key) => percents?.values[key] == null)) percents?.onChange(evenPercents(keys));
  };
  return (
    <div className="space-y-2">
      <SegmentedControl
        className="realm-segmented--fill"
        label={t.mode}
        value={choice.mode}
        onChange={(mode) => (mode === 'split' ? choose(choice.split) : onChange({ ...choice, mode }))}
        options={[
          { value: 'each', label: t.modeEach },
          { value: 'split', label: t.modeSplit },
        ]}
      />
      {choice.mode === 'split' && (
        <SegmentedControl
          className="realm-segmented--filter"
          label={t.splitMode}
          value={choice.split}
          onChange={choose}
          options={[
            { value: 'equal' as const, label: t.splitEqual },
            ...(percents ? [{ value: 'percent' as const, label: t.splitPercent }] : []),
            { value: 'individual' as const, label: t.splitIndividual },
          ]}
        />
      )}
      {percents && choice.mode === 'split' && choice.split === 'percent' && (
        <div className="flex flex-wrap items-center gap-x-3">
          <p className={`text-xs ${sum === 100 ? 'text-fg-secondary' : 'text-warning'}`} aria-live="polite">
            {formatMessage(t.percentSum, { sum })}
          </p>
          <Button size="sm" variant="ghost" onClick={() => percents.onChange(evenPercents(keys))}>
            {t.percentEven}
          </Button>
        </div>
      )}
    </div>
  );
}

/** A text whose `{after}` stands out: "9,100 to **9,400** XP" */
export function Change({ text, before, after }: { text: string; before: string; after: string }) {
  const [start, end = ''] = formatMessage(text, { before }).split('{after}');
  return (
    <>
      {start}
      <b className="font-bold text-fg">{after}</b>
      {end}
    </>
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
