/**
 * Reward input of the quest editor: experience, coins of the standard
 * currency and items. Used for the final reward, the advance and partial
 * rewards of objectives (phase Q2).
 */
import Button from '../base/Button';
import NumberField from '../base/NumberField';
import SelectField from '../base/SelectField';
import type { TranslationDictionary } from '../../i18n/en';
import { uuidV7 } from '../../lib/crypto/campaignContent';
import { STANDARD_COINS } from '../../lib/campaign/currency';
import { QUEST_LIMITS, type QuestReward, type QuestRewardItem } from '../../lib/quests/quest';

export interface RewardItemRow extends QuestRewardItem {
  key: string;
}

export interface RewardState {
  xp: number | null;
  coins: Record<string, number | null>;
  items: RewardItemRow[];
}

export const rewardState = (reward: QuestReward | undefined): RewardState => ({
  xp: reward?.xp || null,
  coins: { ...(reward?.coins ?? {}) },
  items: (reward?.items ?? []).map((item) => ({ ...item, key: uuidV7() })),
});

/** The input as a reward (text from elsewhere) */
export function toReward(state: RewardState, text = ''): QuestReward {
  return {
    xp: state.xp ?? 0,
    coins: Object.fromEntries(Object.entries(state.coins).filter((entry): entry is [string, number] => typeof entry[1] === 'number' && entry[1] > 0)),
    items: state.items.filter((item) => item.ref && item.quantity > 0).map((item) => ({ ref: item.ref, quantity: item.quantity, ...(item.condition ? { condition: item.condition } : {}) })),
    text,
  };
}

interface RewardFieldsProps {
  value: RewardState;
  onChange: (value: RewardState) => void;
  dictionary: TranslationDictionary;
  itemOptions: { value: string; label: string }[];
  stageOptions: { value: string; label: string }[] | null;
}

export default function RewardFields({ value, onChange, dictionary, itemOptions, stageOptions }: RewardFieldsProps) {
  const f = dictionary.quests.form;
  const setItem = (key: string, change: Partial<RewardItemRow>) => onChange({ ...value, items: value.items.map((entry) => (entry.key === key ? { ...entry, ...change } : entry)) });
  return (
    <div className="space-y-3">
      <NumberField label={f.xp} value={value.xp} onChange={(xp) => onChange({ ...value, xp })} min={0} max={QUEST_LIMITS.xp} optional />
      <div className="grid gap-2 sm:grid-cols-5">
        {STANDARD_COINS.map((coin) => (
          <NumberField
            key={coin}
            label={dictionary.currencies.coins[coin].name}
            value={value.coins[coin] ?? null}
            onChange={(amount) => onChange({ ...value, coins: { ...value.coins, [coin]: amount } })}
            min={0}
            max={QUEST_LIMITS.coins}
            optional
          />
        ))}
      </div>
      {value.items.map((row) => (
        <div key={row.key} className="grid gap-2 rounded-md border border-line-subtle bg-surface-sunken p-3 sm:grid-cols-[minmax(0,1fr)_7rem_10rem_auto] sm:items-end">
          <SelectField label={f.item} value={row.ref} onChange={(ref) => setItem(row.key, { ref })} options={itemOptions} />
          <NumberField label={f.quantity} value={row.quantity} onChange={(quantity) => setItem(row.key, { quantity: quantity ?? 1 })} min={1} max={QUEST_LIMITS.quantity} />
          {stageOptions ? <SelectField label={f.condition} value={row.condition ?? ''} onChange={(condition) => setItem(row.key, { condition: condition || undefined })} options={stageOptions} /> : <span />}
          <Button type="button" variant="ghost" icon="trash" aria-label={f.remove} onClick={() => onChange({ ...value, items: value.items.filter((entry) => entry.key !== row.key) })} />
        </div>
      ))}
      {value.items.length < QUEST_LIMITS.rewardItems && (
        <Button type="button" variant="secondary" size="sm" icon="plus" onClick={() => onChange({ ...value, items: [...value.items, { key: uuidV7(), ref: '', quantity: 1 }] })}>
          {f.addItem}
        </Button>
      )}
    </div>
  );
}
