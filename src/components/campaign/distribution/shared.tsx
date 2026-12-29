/**
 * Pieces shared by the distribution wizard, the distribution log and the
 * party storage: share mode controls, and texts for coins and items.
 */
import Button from '../../base/Button';
import NumberField from '../../base/NumberField';
import SegmentedControl from '../../base/SegmentedControl';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/items';
import type { Locale } from '../../../i18n';
import type { Identity } from '../../../lib/crypto/identity';
import type { CampaignKeys } from '../../../lib/campaign/keys';
import { loadCampaignContext } from '../../../lib/characters/campaignContext';
import { characterContentSources } from '../../../lib/campaignContent/characterContent';
import { createRulesContent, type ContentSource, type RulesContent } from '../../../lib/rules/srd521/content';
import { createRulesLabels, type RulesLabels } from '../../character/labels';
import type { CurrencyBook, Purse } from '../../../lib/campaign/currency';
import { evenPercents, type SplitMode } from '../../../lib/campaign/distribution';
import type { HeldItem, ItemChange } from '../../../lib/campaign/inventory';
import { formatMessage } from '../../../lib/ui/format';
import { formatPurse, purseLines } from '../currency/labels';
import { activeStages, stageName, type ConditionStage } from '../../../lib/items/conditions';
import { loadConditionSettings } from '../../../lib/items/conditionStore';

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

/** Preview of the shares: one line per recipient and what stays */
export function SharePreview({ lines, remainder, t }: { lines: { key: string; name: string; text: string }[]; remainder: string | null; t: Labels }) {
  return (
    <div className="space-y-2 rounded-lg border border-line-subtle bg-surface p-3" aria-live="polite">
      <p className="text-2xs font-semibold uppercase tracking-wider text-fg-muted">{t.preview}</p>
      <ul className="max-w-xl divide-y divide-line-subtle">
        {lines.map((line) => (
          <li key={line.key} className="flex justify-between gap-6 py-1 text-xs">
            <span className="text-fg-secondary">{line.name}</span>
            <span className="text-fg">{line.text || t.nothingShared}</span>
          </li>
        ))}
      </ul>
      {remainder && <p className="text-2xs text-fg-muted">{remainder}</p>}
    </div>
  );
}

export interface ItemTexts {
  content: RulesContent;
  labels: RulesLabels;
  /** Name of a held item, with its condition in brackets */
  labelOf: (item: HeldItem | ItemChange) => string;
  /** Name of the condition of a held item; null without one */
  conditionOf: (item: HeldItem) => string | null;
}

/** Rules, names and conditions of items, for lists of held items */
export async function loadItemTexts(
  campaignId: string,
  keys: CampaignKeys,
  identity: Identity,
  sources: ContentSource[],
  dictionary: TranslationDictionary,
  lang: Locale,
): Promise<ItemTexts> {
  const [context, conditions] = await Promise.all([
    loadCampaignContext(campaignId, keys, identity),
    loadConditionSettings(campaignId, keys, identity)
      .then((loaded) => loaded.settings)
      .catch(() => null),
  ]);
  const content = createRulesContent(
    characterContentSources(sources, context.library.ruleset.manifest, context.library.entries, context.revisions, { characterId: null, partyIds: [] }),
  );
  return itemTexts(content, createRulesLabels(dictionary, lang, content), activeStages(conditions), dictionary);
}

export function itemTexts(content: RulesContent, labels: RulesLabels, stages: readonly ConditionStage[], dictionary: TranslationDictionary): ItemTexts {
  return {
    content,
    labels,
    labelOf: withConditionLabels((item) => ('ref' in item ? labels.entry('item', item.ref) : item.name), stages, dictionary),
    conditionOf: (item) => {
      const stage = 'ref' in item && item.condition ? stages.find((entry) => entry.id === item.condition) : undefined;
      return stage ? stageName(stage, dictionary.itemConditions.stages) : null;
    },
  };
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
