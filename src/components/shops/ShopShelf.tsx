/**
 * The papers on the shelf of a shop (plan 20261221_plan_next_stage/07): each
 * one from outside with its price, the same for customers and DM roles, who
 * also read its title. Loaded only for shops that have some.
 */
import Button from '../base/Button';
import PaperLine from '../character/trades/PaperLine';
import { paperName } from '../character/trades/paperName';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/shops';
import type { ShopPaper } from '../../lib/shops/shop';
import { formatMessage } from '../../lib/ui/format';
import { useDelayedFlag } from '../../lib/ui/useDelayedFlag';

interface ShopShelfProps {
  papers: readonly ShopPaper[];
  price: (paper: ShopPaper) => string;
  /** DM roles: its title */
  titleOf: (paperId: string) => string | undefined;
  /** The paper in the cart */
  chosen: string | null;
  /** Null for those who can't buy */
  onChoose: ((paperId: string) => void) | null;
  /** Opens a paper without a seal */
  onRead: (paperId: string) => void;
  /** The one that is being fetched */
  reading: string | null;
  dictionary: TranslationDictionary;
}

export default function ShopShelf({ papers, price, titleOf, chosen, onChoose, onRead, reading, dictionary }: ShopShelfProps) {
  const t = dictionary.shops;
  const slow = useDelayedFlag(reading !== null);
  const mixed = papers.some((paper) => !paper.look.sealed);
  return (
    <section className="space-y-2" aria-labelledby="shop-papers">
      <h3 id="shop-papers" className="text-xs font-semibold uppercase tracking-wider text-fg-muted">
        {t.papers.heading}
      </h3>
      <ul className="space-y-1.5">
        {papers.map((paper) => (
          <PaperLine key={paper.id} look={paper.look} title={titleOf(paper.id)} dictionary={dictionary}>
            <span className="ml-auto flex items-center gap-3">
              <span className="text-sm font-medium text-heading">{price(paper)}</span>
              {paper.look.sealed ? (
                // Prices stand below each other
                mixed && <span className="hidden w-12 sm:block" />
              ) : (
                <Button
                  variant="secondary"
                  size="sm"
                  icon="eye"
                  busy={slow && reading === paper.id}
                  aria-label={formatMessage(t.papers.readNamed, { paper: titleOf(paper.id) || paperName(paper.look, dictionary) })}
                  title={t.papers.read}
                  onClick={() => onRead(paper.id)}
                />
              )}
              {onChoose && (
                <Button variant="secondary" size="sm" icon="shopping-cart" disabled={chosen !== null} aria-label={`${t.addToCart}: ${paperName(paper.look, dictionary)}`} onClick={() => onChoose(paper.id)}>
                  {t.addToCart}
                </Button>
              )}
            </span>
          </PaperLine>
        ))}
      </ul>
      {onChoose && papers.length > 1 && <p className="text-2xs text-fg-muted">{t.papers.single}</p>}
    </section>
  );
}
