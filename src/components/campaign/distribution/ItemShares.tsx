/**
 * Who gets or loses which items (feedback of the session on 2026-12-29):
 * picture, name and the count before and after for every recipient. What
 * comes and what goes differ by sign, symbol and border, not only by color.
 */
import ItemPicture from './ItemPicture';
import Icon from '../../base/Icon';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/players';
import type { ItemChange } from '../../../lib/campaign/inventory';
import type { ItemShare } from '../../../lib/campaign/shareHoldings';
import type { RulesContent } from '../../../lib/rules/srd521/content';
import ShareCard, { type ShareFace } from './ShareCard';
import type { Recipient } from './shared';
import styles from '../../../styles/shares.late.css?url';

export { styles };

interface ItemSharesProps {
  shares: readonly (Recipient & { items: readonly ItemShare[]; known: boolean })[];
  faces: ReadonlyMap<string, ShareFace>;
  content: RulesContent;
  labelOf: (item: ItemChange) => string;
  t: TranslationDictionary['distribution'];
  lang: string;
}

export default function ItemShares({ shares, faces, content, labelOf, t, lang }: ItemSharesProps) {
  const signed = (amount: number) => amount.toLocaleString(lang, { signDisplay: 'exceptZero' });
  const spokenOf = (items: readonly ItemShare[]) => items.map(({ item, amount, short }) => [`${signed(amount)} ${labelOf(item)}`, short && t.notEnoughFor].filter(Boolean).join(' · ')).join(', ') || t.noChange;
  return (
    <ul className="grid gap-3 xl:grid-cols-2">
      {shares.map(({ items, known, ...recipient }) => (
        <ShareCard key={recipient.key} recipient={recipient} face={faces.get(recipient.key)} spoken={spokenOf(items)}>
          {!known && items.length > 0 && <p className="text-2xs text-fg-muted">{t.xpBar.unknown}</p>}
          {items.length === 0 ? (
            <p className="text-2xs text-fg-muted">{t.noChange}</p>
          ) : (
            <ul className="space-y-2">
              {items.map(({ key, item, amount, before, after, short }) => (
                <li key={key} className="realm-item-share" data-less={amount < 0 ? 'true' : undefined}>
                  <span className="relative shrink-0">
                    <ItemPicture itemRef={'ref' in item ? item.ref : null} content={content} />
                    <span className="realm-item-share__sign" aria-hidden="true">
                      <Icon name={amount < 0 ? 'minus' : 'plus'} />
                    </span>
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block break-words text-sm font-semibold text-fg">{labelOf(item)}</span>
                    {before !== null && after !== null && (
                      <span className="flex items-center gap-1.5 text-2xs text-fg-muted">
                        {before.toLocaleString(lang)}
                        <Icon name="arrow-right" />
                        <span className="font-semibold text-fg">{after.toLocaleString(lang)}</span>
                      </span>
                    )}
                    {short && <span className="block text-2xs font-semibold text-warning">{t.notEnoughFor}</span>}
                  </span>
                  <span className="tabular-nums shrink-0 text-base font-semibold text-[color:var(--realm-share)]">{signed(amount)}</span>
                </li>
              ))}
            </ul>
          )}
        </ShareCard>
      ))}
    </ul>
  );
}
