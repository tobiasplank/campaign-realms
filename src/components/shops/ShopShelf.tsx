/**
 * The papers on the shelf of a shop (plan 20261221_plan_next_stage/07;
 * redesign): each one from outside with its price, the same for customers
 * and DM roles, who also read its title. Loaded only for shops that have
 * some.
 */
import Button from '../base/Button';
import { paperName } from '../character/trades/paperName';
import OutsidePaper, { styles } from '../documents/OutsidePaper';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/documents';
import '../../i18n/parts/shops';
import type { ShopPaper } from '../../lib/shops/shop';
import { formatMessage } from '../../lib/ui/format';
import { useDelayedFlag } from '../../lib/ui/useDelayedFlag';
import '../../styles/shops.css';

export { styles };

interface ShopShelfProps {
  papers: readonly ShopPaper[];
  price: (paper: ShopPaper) => string;
  /** DM roles: its title */
  titleOf?: (paperId: string) => string | undefined;
  /** The paper in the cart */
  chosen?: string | null;
  /** Null for those who can't buy */
  onChoose?: ((paperId: string) => void) | null;
  /** Opens a paper without a seal */
  onRead: (paperId: string) => void;
  /** The one that is being fetched */
  reading: string | null;
  dictionary: TranslationDictionary;
}

export default function ShopShelf({ papers, price, titleOf, chosen = null, onChoose = null, onRead, reading, dictionary }: ShopShelfProps) {
  const t = dictionary.shops;
  const slow = useDelayedFlag(reading !== null);
  return (
    <div className="space-y-4">
      <ul className="realm-shop-shelf">
        {papers.map((paper) => {
          const name = paperName(paper.look, dictionary);
          const title = titleOf?.(paper.id);
          const cover = paper.look.cover.trim();
          return (
            <li key={paper.id}>
              <span className="realm-shop-shelf__paper" aria-hidden="true">
                <OutsidePaper look={paper.look} />
              </span>
              <span className="block break-words text-sm font-semibold text-fg">{title ? formatMessage(t.papers.named, { title }) : name}</span>
              <span className="block break-words text-2xs text-fg-secondary">{[title && name, cover && formatMessage(dictionary.documents.trade.outside, { text: cover })].filter(Boolean).join(', ')}</span>
              <span className="mt-1 flex min-h-9 flex-wrap items-center justify-between gap-x-3">
                <span className="realm-shop-price">{price(paper)}</span>
                {onChoose &&
                  (chosen === paper.id ? (
                    <span className="text-2xs text-fg-secondary">{t.papers.inCart}</span>
                  ) : (
                    <Button variant="ghost" size="sm" icon="plus" className="-mr-2" disabled={chosen !== null} aria-label={`${t.addToCart}: ${name}`} onClick={() => onChoose(paper.id)}>
                      {t.addToCart}
                    </Button>
                  ))}
              </span>
              {!paper.look.sealed && (
                <Button variant="ghost" size="sm" icon="eye" className="-ml-2" busy={slow && reading === paper.id} aria-label={formatMessage(t.papers.readNamed, { paper: title || name })} onClick={() => onRead(paper.id)}>
                  {t.papers.read}
                </Button>
              )}
            </li>
          );
        })}
      </ul>
      {onChoose && papers.length > 1 && <p className="text-sm text-fg-secondary">{t.papers.single}</p>}
    </div>
  );
}
