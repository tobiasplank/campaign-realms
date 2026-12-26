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

interface ShopShelfProps {
  papers: readonly ShopPaper[];
  price: (paper: ShopPaper) => string;
  /** DM roles: its title */
  titleOf: (paperId: string) => string | undefined;
  /** The paper in the cart */
  chosen: string | null;
  /** Null for those who can't buy */
  onChoose: ((paperId: string) => void) | null;
  dictionary: TranslationDictionary;
}

export default function ShopShelf({ papers, price, titleOf, chosen, onChoose, dictionary }: ShopShelfProps) {
  const t = dictionary.shops;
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
