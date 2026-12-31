/**
 * Papers in the shop editor (plan 20261221_plan_next_stage/07, DM roles;
 * redesign): documents nobody has yet, each with its price, or a new one
 * written right here. A dialog changes price and wax of one. Which document a paper is stands only in the secret row of the shop.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import ActionMenu from '../base/ActionMenu';
import Alert from '../base/Alert';
import Button from '../base/Button';
import ComboboxField from '../base/ComboboxField';
import { later } from '../base/Later';
import { LoadingNote } from '../base/Placeholder';
import NumberField from '../base/NumberField';
import SelectField from '../base/SelectField';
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
import { putBack } from '../../lib/ui/putBack';
import { showToast, showUndoToast } from '../../lib/ui/toast';
import { RowDialog } from './StockDialog';
import '../../styles/campaign.css';
import '../../styles/shops.css';

const NewShopPaper = later(() => import('./NewShopPaper'));
const OutsidePaper = later(() => import('../documents/OutsidePaper'));

interface ShopPapersFieldProps {
  shop: OpenShop | null;
  /** Documents on the shelves of other shops */
  taken: ReadonlySet<string>;
  documentsHref: string;
  /** Every paper that stays; never called while the documents are not loaded, so nothing is lost then */
  onChange: (papers: ShelfPaper[], seals: ReadonlyMap<string, SealColor | null>) => void;
  /** The member changed something, not only what loaded */
  onTouched: () => void;
  price: (copper: number) => string;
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

export default function ShopPapersField({ shop, taken, documentsHref, onChange, onTouched, price, campaignId, keys, identity, dictionary }: ShopPapersFieldProps) {
  const t = dictionary.shops.papers;
  const [store, setStore] = useState<PaperStore | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  // What the shelf holds when a removal is undone or a new paper has loaded, long after the click
  const latest = useRef(rows);
  const [failed, setFailed] = useState(false);
  const [adding, setAdding] = useState(false);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<Row | null>(null);

  const change = (next: Row[]) => {
    latest.current = next;
    setRows(next);
    const kept = next.filter((row) => row.note !== 'gone');
    onChange(
      kept.map((row) => row.paper),
      new Map(kept.flatMap(({ paper, before }) => (paper.look === before.look ? [] : [[paper.documentId, shelfWax(paper.look)] as const]))),
    );
  };
  /** The wax goes on or off when the shop is saved; until then the row shows it already */
  const withWax = (row: Row, wax: SealColor | null, copper: number): Row => {
    const { kind, cover } = row.before.look;
    const paper = wax === shelfWax(row.before.look) ? row.before : seenAnew(row.before, { kind, cover, ...(wax ? { seal: wax, sealed: true as const } : {}) });
    return { ...row, paper: { ...paper, price: copper } };
  };
  const edit = (next: Row[]) => {
    change(next);
    onTouched();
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
  if (!store) return <LoadingNote>{dictionary.documents.loading}</LoadingNote>;

  const add = (document: OpenDocument | undefined, copper: number) => {
    if (document) {
      const paper = { id: uuidV7(), look: shelfLook(document), price: copper, documentId: document.id };
      edit([...latest.current, { paper, before: paper }]);
    }
    setAdding(false);
  };
  const created = async (documentId: string, copper: number) => {
    setCreating(false);
    try {
      const loaded = await loadPaperStore(campaignId, keys, identity);
      setStore(loaded);
      add(loaded.documents.find((document) => document.id === documentId), copper);
    } catch (err) {
      console.error('[shops] Loading the documents failed:', err instanceof Error ? err.name : 'unknown');
      setAdding(false);
    }
  };
  const full = rows.length >= SHOP_LIMITS.papers;

  const nameOf = ({ paper }: Row) => titleOf(byId.get(paper.documentId)) || paperName(paper.look, dictionary);
  const remove = (row: Row) => {
    const name = nameOf(row);
    const at = rows.indexOf(row);
    edit(rows.filter((entry) => entry !== row));
    showUndoToast(formatMessage(dictionary.shops.form.removed, { name }), () => {
      // The same document may have been put on the shelf again
      const next = putBack(latest.current, row, at, SHOP_LIMITS.papers, (entry) => entry.paper.documentId);
      if (next) edit(next);
      else showToast(formatMessage(dictionary.shops.form.noRoom, { name }), 'warning');
    });
  };

  return (
    <section className="space-y-4">
      <h2 className="realm-section-title !mb-0 !items-center">
        {t.heading}
        {!full && (
          <Button type="button" variant="ghost" size="sm" icon="plus" onClick={() => setCreating(true)}>
            {t.create}
          </Button>
        )}
      </h2>
      {rows.length > 0 && (
        <ul className="realm-surface realm-list-rule realm-shop-more">
          {rows.map((row) => {
            const { paper, note } = row;
            const name = nameOf(row);
            const cost = price(paper.price);
            return (
              <li key={paper.id}>
                <span>
                  <span className="grid h-14 w-16 shrink-0 place-items-center" aria-hidden="true">
                    <OutsidePaper look={paper.look} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block break-words text-sm font-semibold text-fg">{name}</span>
                    <span className="block break-words text-2xs text-fg-secondary">{formatMessage(paper.look.sealed ? t.sealedFor : t.readableFor, { price: cost })}</span>
                    {note && <span className="block text-2xs text-warning">{t[note]}</span>}
                  </span>
                  <ActionMenu
                    label={formatMessage(dictionary.shops.form.actionsFor, { name })}
                    items={[
                      ...(note === 'gone' ? [] : [{ id: 'change', label: t.change, icon: 'pencil' as const, onSelect: () => setEditing(row) }]),
                      // Beside the form, which must not be left
                      { id: 'open', label: t.open, icon: 'eye' as const, onSelect: () => window.open(`${documentsHref}?document=${paper.documentId}`, '_blank', 'noopener') },
                      { id: 'remove', label: t.remove, icon: 'trash' as const, tone: 'danger' as const, separated: true, onSelect: () => remove(row) },
                    ]}
                  />
                </span>
              </li>
            );
          })}
        </ul>
      )}
      <p className="text-sm text-fg-secondary">{t.hint}</p>
      {adding && <ComboboxField single label={t.pick} searchLabel={t.pick} placeholder={t.pickOne} options={free} value={[]} onChange={([id]) => add(byId.get(id ?? ''), 100)} clearLabel={dictionary.ui.clearSearch} noMatches={dictionary.ui.noMatches} />}
      {full ? (
        <p className="text-2xs text-fg-muted">{formatMessage(t.limit, { count: SHOP_LIMITS.papers })}</p>
      ) : free.length === 0 ? (
        <p className="text-2xs text-fg-muted">{t.none}</p>
      ) : (
        !adding && (
          <Button type="button" variant="ghost" size="sm" icon="mail" className="-ml-2" onClick={() => setAdding(true)}>
            {t.add}
          </Button>
        )
      )}
      {creating && <NewShopPaper onCreated={(id, copper) => void created(id, copper)} onClose={() => setCreating(false)} campaignId={campaignId} keys={keys} identity={identity} dictionary={dictionary} />}
      {editing && (
        <PaperDialog
          key={editing.paper.id}
          row={editing}
          name={nameOf(editing)}
          dictionary={dictionary}
          onDone={(wax, copper) => {
            const next = withWax(editing, wax, copper);
            edit(rows.map((row) => (row.paper.id === next.paper.id ? next : row)));
            setEditing(null);
          }}
          onClose={() => setEditing(null)}
        />
      )}
    </section>
  );
}

function PaperDialog({ row: { paper }, name, dictionary, onDone, onClose }: { row: Row; name: string; dictionary: TranslationDictionary; onDone: (wax: SealColor | null, copper: number) => void; onClose: () => void }) {
  const t = dictionary.shops.papers;
  const [gold, setGold] = useState<number | null>(paper.price / 100);
  const [wax, setWax] = useState(shelfWax(paper.look));
  return (
    <RowDialog title={name} label={dictionary.shops.form.apply} disabled={false} dictionary={dictionary} onDone={() => onDone(wax, Math.round((gold ?? 0) * 100))} onClose={onClose}>
      <NumberField label={t.price} value={gold} onChange={setGold} min={0} max={SHOP_LIMITS.price / 100} step={0.01} />
      {/* Broken wax stays broken */}
      {(!paper.look.seal || paper.look.sealed) && (
        <SelectField<SealColor | 'none'> label={t.dialog.seal} value={wax ?? 'none'} options={(['none', ...SEAL_COLORS] as const).map((value) => ({ value, label: dictionary.documents.seals[value] }))} onChange={(value) => setWax(value === 'none' ? null : value)} hint={t.sealHint} />
      )}
    </RowDialog>
  );
}
