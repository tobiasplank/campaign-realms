/**
 * Papers in the shop editor (plan 20261221_plan_next_stage/07, DM roles):
 * documents nobody has yet, each with its price, or a new one written right
 * here. Which document a paper is stands only in the secret row of the shop.
 */
import { useEffect, useMemo, useState } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import ComboboxField from '../base/ComboboxField';
import Icon from '../base/Icon';
import { later } from '../base/Later';
import NumberField from '../base/NumberField';
import SelectField from '../base/SelectField';
import PaperLine from '../character/trades/PaperLine';
import { paperName } from '../character/trades/paperName';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/base';
import '../../i18n/parts/documents';
import '../../i18n/parts/shops';
import type { CampaignKeys } from '../../lib/campaign/keys';
import type { Identity } from '../../lib/crypto/identity';
import { uuidV7 } from '../../lib/crypto/campaignContent';
import type { OpenDocument } from '../../lib/documents';
import { SEAL_COLORS, type SealColor } from '../../lib/documents/document';
import { isUnheld, judgeShelf, loadPaperStore, seenAnew, shelfLook, shelfWax, type PaperStore } from '../../lib/documents/shopPapers';
import type { OpenShop } from '../../lib/shops';
import { SHOP_LIMITS, shelfPapers, type ShelfPaper } from '../../lib/shops/shop';
import { formatMessage } from '../../lib/ui/format';

const NewShopPaper = later(() => import('./NewShopPaper'));

interface ShopPapersFieldProps {
  shop: OpenShop | null;
  /** Documents on the shelves of other shops */
  taken: ReadonlySet<string>;
  documentsHref: string;
  /** Every paper that stays; never called while the documents are not loaded, so nothing is lost then */
  onChange: (papers: ShelfPaper[], seals: ReadonlyMap<string, SealColor | null>) => void;
  campaignId: string;
  keys: CampaignKeys;
  identity: Identity;
  dictionary: TranslationDictionary;
}

interface Row {
  paper: ShelfPaper;
  /** As it is without a new choice of wax */
  before: ShelfPaper;
  note?: 'changed' | 'gone';
}

const titleOf = (document: OpenDocument | undefined): string => (document?.inside.state === 'open' ? document.inside.row.payload.title : '');

/** The shelf as it is stored, against the documents as they are now */
const rowsOf = (shop: OpenShop | null, store: PaperStore): Row[] =>
  shelfPapers(shop?.payload ?? {}, shop?.secret?.payload ?? {}).map((paper): Row => {
    const found = judgeShelf(paper, store);
    if (found.state !== 'changed') return { paper, before: paper, ...(found.state === 'gone' ? { note: 'gone' } : {}) };
    const now = seenAnew(paper, found.look);
    return { paper: now, before: now, note: 'changed' };
  });

export default function ShopPapersField({ shop, taken, documentsHref, onChange, campaignId, keys, identity, dictionary }: ShopPapersFieldProps) {
  const t = dictionary.shops.papers;
  const [store, setStore] = useState<PaperStore | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [failed, setFailed] = useState(false);
  const [adding, setAdding] = useState(false);
  const [creating, setCreating] = useState(false);

  const change = (next: Row[]) => {
    setRows(next);
    const kept = next.filter((row) => row.note !== 'gone');
    onChange(
      kept.map((row) => row.paper),
      new Map(kept.flatMap(({ paper, before }) => (paper.look === before.look ? [] : [[paper.documentId, shelfWax(paper.look)] as const]))),
    );
  };
  /** The wax goes on or off when the shop is saved; until then the row shows it already */
  const chooseWax = (row: Row, wax: SealColor | null) => {
    const { price } = row.paper;
    const { kind, cover } = row.before.look;
    const paper = wax === shelfWax(row.before.look) ? { ...row.before, price } : { ...seenAnew(row.before, { kind, cover, ...(wax ? { seal: wax, sealed: true as const } : {}) }), price };
    change(rows.map((entry) => (entry.paper.id === row.paper.id ? { ...entry, paper } : entry)));
  };
  useEffect(() => {
    let active = true;
    loadPaperStore(campaignId, keys, identity).then(
      (loaded) => {
        if (!active) return;
        setStore(loaded);
        change(rowsOf(shop, loaded));
      },
      (err: unknown) => {
        console.error('[shops] Loading the documents failed:', err instanceof Error ? err.name : 'unknown');
        if (active) setFailed(true);
      },
    );
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per opened editor: later signals must not take back what was entered
  }, []);

  const byId = useMemo(() => new Map((store?.documents ?? []).map((document) => [document.id, document])), [store]);
  const free = useMemo(
    () =>
      (store?.documents ?? [])
        .filter((document) => isUnheld(document) && !document.secret?.payload.template && !taken.has(document.id) && !rows.some((row) => row.paper.documentId === document.id))
        .map((document) => ({ value: document.id, label: `${titleOf(document)} (${dictionary.documents.kinds[document.payload.kind]})` })),
    [store, taken, rows, dictionary],
  );

  if (failed) return <Alert tone="info">{t.loadFailed}</Alert>;
  if (!store) return <p className="text-xs text-fg-muted">{dictionary.documents.loading}</p>;

  const add = (document: OpenDocument | undefined, price: number) => {
    if (document) {
      const paper = { id: uuidV7(), look: shelfLook(document), price, documentId: document.id };
      change([...rows, { paper, before: paper }]);
    }
    setAdding(false);
  };
  const created = async (documentId: string, price: number) => {
    setCreating(false);
    try {
      const loaded = await loadPaperStore(campaignId, keys, identity);
      setStore(loaded);
      add(loaded.documents.find((document) => document.id === documentId), price);
    } catch (err) {
      console.error('[shops] Loading the documents failed:', err instanceof Error ? err.name : 'unknown');
      setAdding(false);
    }
  };
  const full = rows.length >= SHOP_LIMITS.papers;

  return (
    <div className="space-y-3">
      {rows.length > 0 && (
        <ul className="space-y-1.5">
          {rows.map((entry) => {
            const { paper, note } = entry;
            const title = titleOf(byId.get(paper.documentId));
            const name = title || paperName(paper.look, dictionary);
            return (
              <PaperLine key={paper.id} look={paper.look} title={title} dictionary={dictionary}>
                {/* Broken wax stays broken */}
                {note !== 'gone' && (!paper.look.seal || paper.look.sealed) && (
                  <SelectField<SealColor | 'none'>
                    label={t.dialog.seal}
                    value={shelfWax(paper.look) ?? 'none'}
                    options={(['none', ...SEAL_COLORS] as const).map((value) => ({ value, label: dictionary.documents.seals[value] }))}
                    onChange={(value) => chooseWax(entry, value === 'none' ? null : value)}
                    className="w-36"
                  />
                )}
                {note !== 'gone' && (
                  <NumberField
                    label={t.price}
                    value={paper.price / 100}
                    onChange={(price) => change(rows.map((row) => (row.paper.id === paper.id ? { ...row, paper: { ...paper, price: Math.round((price ?? 0) * 100) } } : row)))}
                    min={0}
                    max={SHOP_LIMITS.price / 100}
                    step={0.01}
                    className="w-28"
                  />
                )}
                <span className="flex items-center gap-1 self-end">
                  <a className="realm-btn realm-btn--ghost" href={`${documentsHref}?document=${paper.documentId}`} target="_blank" rel="noopener" aria-label={`${t.open}: ${name}`} title={t.open}>
                    <Icon name="eye" />
                  </a>
                  <Button type="button" variant="ghost" icon="trash" aria-label={formatMessage(t.removeNamed, { name })} onClick={() => change(rows.filter((row) => row.paper.id !== paper.id))} />
                </span>
                {note && <span className="basis-full text-2xs text-warning">{t[note]}</span>}
              </PaperLine>
            );
          })}
        </ul>
      )}
      {adding && (
        <ComboboxField single label={t.pick} searchLabel={t.pick} placeholder={t.pickOne} options={free} value={[]} onChange={([id]) => add(byId.get(id ?? ''), 100)} clearLabel={dictionary.ui.clearSearch} noMatches={dictionary.ui.noMatches} />
      )}
      {full ? (
        <p className="text-2xs text-fg-muted">{formatMessage(t.limit, { count: SHOP_LIMITS.papers })}</p>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="secondary" size="sm" icon="plus" onClick={() => setCreating(true)}>
            {t.create}
          </Button>
          {free.length > 0 ? (
            !adding && (
              <Button type="button" variant="secondary" size="sm" icon="folder" onClick={() => setAdding(true)}>
                {t.add}
              </Button>
            )
          ) : (
            <span className="text-2xs text-fg-muted">{t.none}</span>
          )}
        </div>
      )}
      {creating && <NewShopPaper onCreated={(id, price) => void created(id, price)} onClose={() => setCreating(false)} campaignId={campaignId} keys={keys} identity={identity} dictionary={dictionary} />}
    </div>
  );
}
