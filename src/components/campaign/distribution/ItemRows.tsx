/**
 * The items being shared out (redesign step 19): one row per item with who
 * gets or loses how many, how many each has before and after, and on request
 * how it is shared. An item just chosen flies to those who get it, or comes
 * from those who lose it; while amounts are typed only the numbers move.
 */
import { useEffect, useRef, useState } from 'react';
import Button from '../../base/Button';
import NumberField from '../../base/NumberField';
import NumberStepper from '../../base/NumberStepper';
import SelectField from '../../base/SelectField';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/items';
import '../../../i18n/parts/players';
import '../../../styles/campaign.css';
import '../../../styles/play.css';
import { shareItem } from '../../../lib/campaign/distribution';
import { INVENTORY_LIMITS } from '../../../lib/campaign/inventory';
import { shareKey, type ItemShare } from '../../../lib/campaign/shareHoldings';
import { stageName, type ConditionStage } from '../../../lib/items/conditions';
import type { RulesContent } from '../../../lib/rules/srd521/content';
import { fly } from '../../../lib/ui/fly';
import { formatMessage } from '../../../lib/ui/format';
import HolderFace, { type HolderPicture } from '../shared/HolderFace';
import ItemPicture from './ItemPicture';
import { Change, ShareControls, changeOf, signedNumber, type ItemRow, type Recipient } from './shared';
import styles from '../../../styles/shares.late.css?url';

export { styles };

export interface ItemHolder extends Recipient {
  /** What changes, line by line */
  items: readonly ItemShare[];
  /** The holdings can be read */
  known: boolean;
}

interface ItemRowsProps {
  rows: readonly ItemRow[];
  recipients: readonly Recipient[];
  /** Everyone whose items change: the recipients, before them the chest a leader hands out from */
  holders: readonly ItemHolder[];
  taking: boolean;
  /** The row that was just added */
  added: string | null;
  pictures: ReadonlyMap<string, HolderPicture>;
  content: RulesContent;
  /** Conditions to choose from; empty where they are off or fixed */
  stages: readonly ConditionStage[];
  defaultCondition: string | null;
  onChange: (key: string, patch: Partial<ItemRow>) => void;
  onCondition: (row: ItemRow, condition: string) => void;
  onRemove: (key: string) => void;
  /** Says what can't be split: "{remainder}" */
  remainderText: string;
  dictionary: TranslationDictionary;
  lang: string;
}

export default function ItemRows(props: ItemRowsProps) {
  return (
    <ul className="realm-surface realm-list-rule">
      {props.rows.map((row) => (
        <ItemLine key={row.key} row={row} {...props} />
      ))}
    </ul>
  );
}

/** From so many recipients on everything flies at once */
const TOGETHER_FROM = 7;

function ItemLine({ row, recipients, holders, taking, added, pictures, content, stages, defaultCondition, onChange, onCondition, onRemove, remainderText, dictionary, lang }: ItemRowsProps & { row: ItemRow }) {
  const t = dictionary.distribution;
  const [open, setOpen] = useState(false);
  const line = useRef<HTMLLIElement>(null);
  const fresh = useRef(added === row.key);
  useEffect(() => {
    if (!fresh.current) return;
    fresh.current = false;
    const picture = line.current?.querySelector('.realm-text-item-icon') ?? null;
    const faces = [...(line.current?.querySelectorAll('[data-changes] [data-face]') ?? [])];
    const step = faces.length >= TOGETHER_FROM ? 0 : taking ? 300 : 240;
    faces.forEach((face, index) => void (taking ? fly(face, picture, { duration: 760, delay: index * step, scale: 1 }) : fly(picture, face, { duration: 700, delay: index * step })));
  }, [taking]);

  const count = (value: number) => value.toLocaleString(lang);
  const quantity = row.quantity ?? 0;
  const { shares, remainder } = shareItem(quantity, recipients.map(({ key }) => key), row.mode, row.individual);
  const lineOf = shareKey(changeOf(row, 1), defaultCondition);
  const given = recipients.reduce((sum, { key }) => sum + (shares[key] ?? 0), 0);
  const amountOf = (holder: ItemHolder) => (recipients.some(({ key }) => key === holder.key) ? (shares[holder.key] ?? 0) * (taking ? -1 : 1) : -given);
  const way = row.mode === 'each' ? (quantity === 1 ? t.way.eachOne : t.way.each) : row.mode === 'equal' ? t.way.equal : t.way.individual;

  return (
    <li ref={line} className="space-y-2 p-3">
      <div className="flex items-center gap-3.5">
        <ItemPicture itemRef={row.ref ?? null} content={content} />
        <div className="min-w-0 flex-1">
          <h3 className="realm-picture-rows__name">{row.label}</h3>
          <p className="realm-picture-rows__detail">{[formatMessage(way, { count: count(quantity) }), !row.ref && t.freeTextTag].filter(Boolean).join(' · ')}</p>
        </div>
        <Button size="sm" variant="ghost" icon="close" aria-label={formatMessage(t.remove, { item: row.label })} onClick={() => onRemove(row.key)} />
      </div>
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(9rem,1fr))] gap-x-4 gap-y-2">
        {holders.map((holder) => {
          const amount = amountOf(holder);
          const share = holder.items.find((entry) => entry.key === lineOf);
          const gone = amount < 0 && share?.after === 0 && !share.short;
          return (
            <li key={holder.key} className="flex min-w-0 items-center gap-2" data-changes={amount !== 0 || undefined}>
              <span className={gone ? 'realm-item-gone' : undefined}>
                <HolderFace holder={holder.key} picture={pictures.get(holder.key)} small />
              </span>
              <span className="min-w-0 flex-1 leading-tight">
                <span className="block break-words text-xs text-fg">{holder.name}</span>
                <span className="block text-2xs text-fg-secondary">
                  {share?.short ? (
                    <span className="font-semibold text-warning">{t.notEnoughShort}</span>
                  ) : amount === 0 ? (
                    t.noChange
                  ) : share && share.before !== null && share.after !== null ? (
                    <Change text={t.countChange} before={count(share.before)} after={count(share.after)} />
                  ) : (
                    !holder.known && t.unknownShort
                  )}
                </span>
              </span>
              {amount !== 0 && <span className={`realm-num text-lg font-semibold ${amount < 0 ? 'realm-loss' : 'realm-gain'}`}>{signedNumber(amount, lang)}</span>}
            </li>
          );
        })}
      </ul>
      {remainder > 0 && row.mode !== 'individual' && <p className="text-xs text-fg-secondary">{formatMessage(remainderText, { remainder: `${count(remainder)} ${row.label}` })}</p>}
      {open && (
        <div className="space-y-3 pb-1 pt-2">
          <ShareControls
            choice={row.mode === 'each' ? { mode: 'each', split: 'equal' } : { mode: 'split', split: row.mode === 'individual' ? 'individual' : 'equal' }}
            onChange={(choice) => onChange(row.key, { mode: choice.mode === 'each' ? 'each' : choice.split === 'individual' ? 'individual' : 'equal' })}
            t={t}
          />
          {row.mode === 'individual' ? (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(9rem,1fr))] gap-3">
              {recipients.map((recipient) => (
                <NumberField
                  key={recipient.key}
                  label={recipient.name}
                  value={row.individual[recipient.key] ?? null}
                  onChange={(value) => onChange(row.key, { individual: { ...row.individual, [recipient.key]: value } })}
                  min={0}
                  max={INVENTORY_LIMITS.quantity}
                  optional
                />
              ))}
            </div>
          ) : (
            <NumberStepper
              value={row.quantity ?? 1}
              min={1}
              max={INVENTORY_LIMITS.quantity}
              typeable
              onChange={(next) => onChange(row.key, { quantity: next })}
              label={formatMessage(t.quantity, { item: row.label })}
              decreaseLabel={`${row.label} -1`}
              increaseLabel={`${row.label} +1`}
            />
          )}
          {row.ref && stages.length > 0 && (
            <SelectField
              label={taking ? dictionary.itemConditions.takeCondition : dictionary.itemConditions.newCondition}
              value={row.condition ?? defaultCondition ?? ''}
              options={stages.map((stage) => ({ value: stage.id, label: stageName(stage, dictionary.itemConditions.stages) }))}
              onChange={(condition) => onCondition(row, condition)}
              className="max-w-xs"
            />
          )}
        </div>
      )}
      <div className="-mb-1 -mr-2 flex justify-end">
        <Button size="sm" variant="ghost" aria-expanded={open} aria-label={formatMessage(open ? t.way.closeOf : t.way.changeOf, { item: row.label })} onClick={() => setOpen(!open)}>
          {open ? t.way.close : t.way.change}
        </Button>
      </div>
    </li>
  );
}
