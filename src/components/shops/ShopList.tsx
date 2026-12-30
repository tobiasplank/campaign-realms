/**
 * The shops somebody knows (redesign of the shops): with pictures and a
 * search as a page of its own, as a narrow list of names beside an open shop.
 */
import type { ReactNode } from 'react';
import Artwork from '../base/Artwork';
import Icon from '../base/Icon';
import PictureRow from '../base/PictureRow';
import SearchField from '../base/SearchField';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/base';
import '../../i18n/parts/shops';
import '../../i18n/parts/world';
import type { OpenShop } from '../../lib/shops';
import { shopArt } from '../../lib/shops/art';
import type { WorldGraph } from '../../lib/world';
import { merchantName, matches, placeName } from './context';
import '../../styles/shops.css';

interface ShopListProps {
  shops: readonly OpenShop[];
  graph: WorldGraph | null;
  dictionary: TranslationDictionary;
  isDm: boolean;
  /** Beside the open shop: names only */
  narrow: boolean;
  /** The shop that is open beside the list */
  current: string | null;
  /** Shops where an order waits */
  waiting: ReadonlySet<string>;
  query: string;
  onQuery: (query: string) => void;
  onOpen: (id: string) => void;
  /** DM roles: the button for a new shop */
  children?: ReactNode;
}

/** Beside an open shop the list is searched only once it is long */
const SEARCH_FROM = 7;

export default function ShopList({ shops, graph, dictionary, isDm, narrow, current, waiting, query, onQuery, onOpen, children }: ShopListProps) {
  const t = dictionary.shops;
  const visible = shops.filter((shop) => matches(query, `${shop.payload.name} ${merchantName(shop, graph)} ${placeName(shop, graph, '') ?? ''}`));
  const notes = (shop: OpenShop) => (
    <>
      {!shop.payload.open && <span className="font-bold text-danger">{t.closed}</span>}
      {isDm && shop.visibility === 'gm' && shop.payload.show !== 'place' && (
        <span className="inline-flex items-center gap-1">
          <Icon name="eye-off" />
          {t.hidden}
        </span>
      )}
      {waiting.has(shop.id) && <span className="font-bold text-gold">{t.waits}</span>}
    </>
  );
  return (
    <section className="space-y-4" aria-label={t.listLabel}>
      {(!narrow || shops.length >= SEARCH_FROM) && <SearchField value={query} onChange={onQuery} placeholder={narrow ? t.searchShort : t.search} label={t.searchLabel} clearLabel={t.clearSearch} hideLabel className="max-w-md" />}
      {visible.length === 0 ? (
        <p className="text-sm text-fg-secondary">{t.noMatches}</p>
      ) : narrow ? (
        <ul className="realm-surface realm-list-rule realm-shop-names">
          {visible.map((shop) => (
            <li key={shop.id}>
              <button type="button" aria-current={shop.id === current ? 'true' : undefined} onClick={() => onOpen(shop.id)}>
                <span className={`realm-shop-names__name${shop.id === current ? ' realm-chosen' : ''}`}>{shop.payload.name}</span>
                <span className="realm-shop-notes text-2xs">{notes(shop)}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <ul className="realm-surface realm-list-rule realm-picture-rows">
          {visible.map((shop) => {
            const place = placeName(shop, graph, dictionary.world.unknown);
            const kind = [shop.payload.type && t.types[shop.payload.type], place].filter(Boolean).join(', ');
            return (
              <PictureRow
                key={shop.id}
                picture={<Artwork id={shopArt(shop.payload.type)} sizes="6rem" className="realm-picture-rows__picture realm-picture-rows__picture--large realm-shop-picture" />}
                name={shop.payload.name}
                detail={
                  <span className="realm-shop-notes">
                    {(kind || merchantName(shop, graph)) && <span>{kind || merchantName(shop, graph)}</span>}
                    {notes(shop)}
                  </span>
                }
                end={<Icon name="chevron-right" className="shrink-0 text-xl text-fg-secondary" />}
                onOpen={() => onOpen(shop.id)}
              />
            );
          })}
        </ul>
      )}
      {children}
    </section>
  );
}
