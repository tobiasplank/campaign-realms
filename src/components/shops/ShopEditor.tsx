/**
 * The form of a shop (phase H, DM roles; redesign): the shop itself, its
 * goods and its prices, a tab each. Goods, papers and discounts are rows with
 * a dialog of their own. Kinds, what the merchant buys and the smith come
 * from Q2 and Q3 (plan 20261217_plan_item_quality_and_shop_services). Prices
 * are entered in gold and stored in copper. Campaign items in the stock keep
 * their name, category and price as stocked, so customers who can't open the
 * item see the same price.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode, type SubmitEvent } from 'react';
import ActionMenu from '../base/ActionMenu';
import Alert from '../base/Alert';
import Button from '../base/Button';
import Checkbox from '../base/Checkbox';
import ChoiceRows from '../base/ChoiceRows';
import { later } from '../base/Later';
import NumberField from '../base/NumberField';
import PictureRow from '../base/PictureRow';
import FormTop from '../base/FormTop';
import SegmentedControl from '../base/SegmentedControl';
import SelectField from '../base/SelectField';
import Tabs, { tabPanelProps } from '../base/Tabs';
import TextField from '../base/TextField';
import Toggle from '../base/Toggle';
import AudiencePicker from '../codex/AudiencePicker';
import WorldPicker from '../world/WorldPicker';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/base';
import '../../i18n/parts/codex';
import '../../i18n/parts/items';
import '../../i18n/parts/shops';
import '../../i18n/parts/world';
import type { Identity } from '../../lib/crypto/identity';
import type { SealColor } from '../../lib/documents/document';
import { defaultStage, stageName } from '../../lib/items/conditions';
import type { OpenShop, ShopVisibility } from '../../lib/shops';
import { buyPrice, type Customer } from '../../lib/shops/order';
import { DEFAULT_BUYBACK, DEFAULT_HAGGLE_DC, DEFAULT_SHOP_FACTOR, DEFAULT_SMITH, REPAIRABLE_CATEGORIES, SERVICE_CATEGORIES, SHOP_LIMITS, SHOP_TYPES, SMITH_MODES, servicesOfType, withTypeServices, type AdjustmentTarget, type BaseStockLine, type ServiceCategory, type ShelfPaper, type ShopPayload, type ShopServices, type ShopType, type SmithMode, type SmithSettings } from '../../lib/shops/shop';
import type { IconName } from '../base/Icon';
import type { WorldGraph } from '../../lib/world';
import { formatMessage } from '../../lib/ui/format';
import { scrollBehavior } from '../../lib/ui/motion';
import { putBack } from '../../lib/ui/putBack';
import { showToast, showUndoToast } from '../../lib/ui/toast';
import ItemPicture from './ItemPicture';
import ShopHead from './ShopHead';
import SignWords from './SignWords';
import { priceLabel, stageLabel, type ShopContext } from './context';
import { adjustmentName, adjustmentRows, newAdjustmentRow, newStockRow, stockRows, storedAdjustments, storedStock, toCopper, toGp, type AdjustmentRow, type StockRow } from './editorRows';
import '../../styles/campaign.css';
import '../../styles/shops.css';

/** Who sees the shop; 'place' for the characters at its place, kept up to date by `reconcilePlaces` */
export type ShopAccess = ShopVisibility | 'place';

export interface ShopDraft {
  payload: ShopPayload;
  visibility: ShopAccess;
  cash: number | null;
  notes: string;
  baseStock: BaseStockLine[];
  /** Missing: the papers stay as they are */
  papers?: ShelfPaper[];
  /** Documents whose wax changes with the save */
  seals?: ReadonlyMap<string, SealColor | null>;
}

const ShopPapersField = later(() => import('./ShopPapersField'), { spinner: true });
const StockDialog = later(() => import('./StockDialog'));
const AdjustmentDialog = later(() => import('./AdjustmentDialog'));

interface ShopEditorProps {
  dictionary: TranslationDictionary;
  lang: string;
  campaignId: string;
  identity: Identity;
  context: ShopContext;
  graph: WorldGraph | null;
  reloadGraph: () => Promise<void>;
  shop: OpenShop | null;
  /** Null without the documents module */
  documentsHref: string | null;
  /** Documents on the shelves of other shops */
  taken: ReadonlySet<string>;
  busy: boolean;
  /** Something changed without a field telling so, e.g. a row taken out */
  onChanged: () => void;
  onCancel: () => void;
  onSave: (draft: ShopDraft) => void;
}

const TABS = ['shop', 'goods', 'prices'] as const;
type EditorTab = (typeof TABS)[number];

const TARGET_ICONS: Record<AdjustmentTarget['kind'], IconName> = { category: 'store', item: 'package', party: 'users', character: 'user' };
/** The price nobody in particular pays */
const ANYONE: Customer = { characterId: '', partyIds: [] };

function Section({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="space-y-4">
      <h2 className="realm-section-title !mb-0 !items-center">
        {title}
        {aside}
      </h2>
      {children}
    </section>
  );
}

export default function ShopEditor(props: ShopEditorProps) {
  const { dictionary, context, shop } = props;
  const t = dictionary.shops;
  const f = t.form;
  const start = shop?.payload;
  const secret = shop?.secret?.payload;
  const [tab, setTab] = useState<EditorTab>('shop');
  const form = useRef<HTMLFormElement>(null);

  const [name, setName] = useState(start?.name ?? '');
  const [description, setDescription] = useState(start?.description ?? '');
  const [worldId, setWorldId] = useState<string | null>(start?.worldId ?? null);
  const [merchantId, setMerchantId] = useState<string | null>(start?.merchant.worldId ?? null);
  const [merchantName, setMerchantName] = useState(start?.merchant.name ?? '');
  const [open, setOpen] = useState(start?.open ?? true);
  const [visibility, setVisibility] = useState<ShopAccess>(start?.show === 'place' ? 'place' : start?.audience ? 'selected' : shop?.visibility === 'gm' ? 'gm' : 'party');
  const [audience, setAudience] = useState(start?.show === 'place' ? 'gm' : (start?.audience ?? 'gm'));
  const [notes, setNotes] = useState(secret?.notes ?? '');

  const [stock, setStock] = useState<StockRow[]>(() => stockRows(shop, context));
  const [stockDialog, setStockDialog] = useState<{ row: StockRow; isNew: boolean } | null>(null);
  const [papers, setPapers] = useState<{ papers: ShelfPaper[]; seals: ReadonlyMap<string, SealColor | null> } | null>(null);

  const [factor, setFactor] = useState<number | null>(start?.factor ?? DEFAULT_SHOP_FACTOR);
  const [buyback, setBuyback] = useState<number | null>(start?.buyback ?? DEFAULT_BUYBACK);
  const [haggleOn, setHaggleOn] = useState(start?.haggle.enabled ?? false);
  const [dc, setDc] = useState<number | null>(start?.haggle.dc ?? DEFAULT_HAGGLE_DC);
  const [adjustments, setAdjustments] = useState<AdjustmentRow[]>(() => adjustmentRows(shop, context));
  const [adjustmentDialog, setAdjustmentDialog] = useState<{ row: AdjustmentRow; isNew: boolean } | null>(null);
  // New shops start as a general store; shops saved before Q2 keep buying everything until a kind is set
  const [kind, setKind] = useState<ShopType | ''>(shop ? (start?.type ?? '') : 'general');
  const [services, setServices] = useState<ShopServices | null>(shop ? (start?.services ?? null) : withTypeServices('general'));
  // The smith (Q3): the best stage starts at the campaign's default stage
  const [smith, setSmith] = useState<SmithSettings>(() => start?.smith ?? { ...DEFAULT_SMITH, best: defaultStage(context.stages)?.id ?? DEFAULT_SMITH.best });
  const [cashUnlimited, setCashUnlimited] = useState(secret ? secret.cash === null : true);
  const [cashGp, setCashGp] = useState<number | null>(toGp(secret?.cash ?? null));
  const [error, setError] = useState<string | null>(null);
  const repairs = services?.repairs ?? [];

  const chooseKind = (next: ShopType | '') => {
    setKind(next);
    setServices(servicesOfType(next || null, context.stages.length === 0 ? start?.services?.repairs : undefined));
  };
  const changeServices = (change: (current: ShopServices) => ShopServices) => setServices((current) => change(current ?? { buys: [...SERVICE_CATEGORIES], repairs: [] }));
  const toggleService = (list: 'buys' | 'repairs', category: ServiceCategory, on: boolean) => changeServices((base) => ({ ...base, [list]: SERVICE_CATEGORIES.filter((entry) => (entry === category ? on : base[list].includes(entry))) }));
  /** What a shop of this kind repairs, otherwise everything that can be */
  const usualRepairs = () => {
    const usual = kind ? withTypeServices(kind).repairs : [];
    return usual.length > 0 ? usual : [...REPAIRABLE_CATEGORIES];
  };

  const worldCreate = useMemo(() => ({ campaignId: props.campaignId, keys: context.keys, identity: props.identity, onCreated: props.reloadGraph }), [props.campaignId, context.keys, props.identity, props.reloadGraph]);

  const stored = storedStock(stock, shop, context);
  const payload: ShopPayload = {
    v: 1,
    name: name.trim(),
    description: description.trim(),
    worldId,
    merchant: { worldId: merchantId, name: merchantId ? '' : merchantName.trim() },
    open,
    factor: factor ?? DEFAULT_SHOP_FACTOR,
    buyback: buyback ?? 0,
    adjustments: storedAdjustments(adjustments),
    haggle: { enabled: haggleOn, dc: dc ?? DEFAULT_HAGGLE_DC },
    stock: stored.stock,
    ...(kind ? { type: kind } : {}),
    ...(services ? { services } : {}),
    ...(repairs.length > 0 ? { smith } : {}),
    ...(visibility === 'selected' ? { audience } : {}),
  };

  // What is missing stands at the top of the tab where it is entered
  const refuse = (message: string) => {
    setError(message);
    setTab('shop');
    form.current?.scrollIntoView({ block: 'start', behavior: scrollBehavior() });
  };
  const submit = (event: SubmitEvent) => {
    event.preventDefault();
    if (!payload.name) return refuse(f.nameRequired);
    if (visibility === 'place' && !worldId) return refuse(f.visibilityPlaceRequired);
    setError(null);
    props.onSave({ payload, visibility, cash: cashUnlimited ? null : Math.max(0, toCopper(cashGp) ?? 0), notes, baseStock: stored.baseStock, ...papers });
  };
  // A dialog of a row stands outside of the form
  const { onChanged } = props;
  const isFirst = useRef(true);
  useEffect(() => {
    if (!isFirst.current) onChanged();
    isFirst.current = false;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only a changed list counts, not a new function
  }, [stock, adjustments]);

  const put = <T extends { id: string }>(row: T) => (list: T[]) => (list.some((entry) => entry.id === row.id) ? list.map((entry) => (entry.id === row.id ? row : entry)) : [...list, row]);
  // What the lists hold when a removal is undone, long after the click that removed
  const latest = useRef({ stock, adjustments });
  useEffect(() => {
    latest.current = { stock, adjustments };
  }, [stock, adjustments]);
  const takeOut = <T extends { id: string }>(setList: (change: (list: T[]) => T[]) => void, current: () => readonly T[], max: number, row: T, label: string) => {
    const at = current().findIndex((entry) => entry.id === row.id);
    setList((list) => list.filter((entry) => entry.id !== row.id));
    showUndoToast(formatMessage(f.removed, { name: label }), () => {
      const next = putBack(current(), row, at, max, (entry) => entry.id);
      if (next) setList(() => next);
      else showToast(formatMessage(f.noRoom, { name: label }), 'warning');
    });
  };

  const price = (copper: number) => priceLabel(copper, context, dictionary, props.lang);
  const stockRow = (row: StockRow) => {
    const line = stored.stock.find((entry) => entry.id === row.id);
    const label = line?.name ?? context.itemLabel(row.ref);
    const unit = line ? buyPrice(payload, line, context.infoOf(line.ref), ANYONE, context.stages) : null;
    const amount = row.unlimited ? t.unlimited : row.base ? formatMessage(t.ofBase, { count: row.quantity ?? 0, base: row.base }) : row.quantity ? formatMessage(t.inStock, { count: row.quantity }) : t.soldOut;
    return (
      <PictureRow
        key={row.id}
        picture={<ItemPicture look={context.lookOf(row.ref, line?.category)} />}
        name={label}
        detail={[stageLabel(context, dictionary, row.condition || undefined), amount, row.priceGp !== null && f.hasOwnPrice].filter(Boolean).join(', ')}
        end={
          <span className="realm-shop-end">
            <span className={unit === null ? 'text-2xs text-fg-secondary' : 'realm-shop-price'}>{unit === null ? t.notForSale : price(unit)}</span>
            <ActionMenu
              label={formatMessage(f.actionsFor, { name: label })}
              items={[
                { id: 'change', label: f.change, icon: 'pencil', onSelect: () => setStockDialog({ row, isNew: false }) },
                { id: 'remove', label: f.remove, icon: 'trash', tone: 'danger', separated: true, onSelect: () => takeOut(setStock, () => latest.current.stock, SHOP_LIMITS.stock, row, label) },
              ]}
            />
          </span>
        }
      />
    );
  };
  const adjustmentRow = (row: AdjustmentRow) => {
    const label = adjustmentName(row, context, dictionary);
    const amount = formatMessage((row.percent ?? 0) < 0 ? f.cheaper : f.dearer, { percent: Math.abs(row.percent ?? 0) });
    return (
      <li key={row.id}>
        <span>
          <SignWords icon={TARGET_ICONS[row.kind]} title={label} text={row.note.trim() ? formatMessage(f.withNote, { amount, note: row.note.trim() }) : amount} />
          <ActionMenu
            label={formatMessage(f.actionsFor, { name: label })}
            items={[
              { id: 'change', label: f.change, icon: 'pencil', onSelect: () => setAdjustmentDialog({ row, isNew: false }) },
              { id: 'remove', label: f.remove, icon: 'trash', tone: 'danger', separated: true, onSelect: () => takeOut(setAdjustments, () => latest.current.adjustments, SHOP_LIMITS.adjustments, row, label) },
            ]}
          />
        </span>
      </li>
    );
  };

  const hasRepairs = repairs.length > 0;
  return (
    <>
      <form ref={form} className="max-w-3xl space-y-6" onSubmit={submit} noValidate data-own-head>
        <FormTop cancel={f.cancel} onCancel={props.onCancel} save={f.save} busy={props.busy} />
        <ShopHead title={shop ? f.editTitle : f.createTitle} line={name.trim() || undefined} />
        <Tabs tabs={TABS.map((id) => ({ id, label: f.tabs[id] }))} value={tab} onChange={setTab} label={f.tabs.label} idPrefix="shop-form" className="realm-tabs--fill" />
        {error && <Alert tone="danger">{error}</Alert>}

        <div {...tabPanelProps('shop-form', 'shop', tab === 'shop')} className="space-y-5">
          <TextField label={f.name} value={name} onChange={setName} required maxLength={SHOP_LIMITS.name} />
          <SelectField label={f.kind} value={kind} onChange={(value: ShopType | '') => chooseKind(value)} options={[{ value: '', label: f.kindNone }, ...SHOP_TYPES.map((type) => ({ value: type, label: t.types[type] }))]} hint={f.kindHint} />
          <div>
            <WorldPicker label={f.location} graph={props.graph} value={worldId} onChange={setWorldId} kind="place" labels={dictionary.world} types={dictionary.codex.types} create={worldCreate} />
            <p className="mt-1.5 text-2xs text-fg-muted">{f.locationHint}</p>
          </div>
          <WorldPicker label={f.merchant} graph={props.graph} value={merchantId} onChange={setMerchantId} kind="person" labels={dictionary.world} types={dictionary.codex.types} create={worldCreate} />
          {!merchantId && <TextField label={f.merchantName} value={merchantName} onChange={setMerchantName} maxLength={SHOP_LIMITS.merchant} hint={f.merchantNameHint} />}
          <TextField label={f.description} value={description} onChange={setDescription} rows={3} maxLength={SHOP_LIMITS.description} />
          <ChoiceRows
            label={f.visibility}
            value={visibility}
            onChange={setVisibility}
            options={[
              { value: 'place', label: f.visibilityPlace, detail: f.visibilityPlaceHint },
              { value: 'party', label: f.visibilityAll },
              { value: 'selected', label: f.visibilitySelected },
              { value: 'gm', label: f.visibilityDm, detail: f.visibilityDmHint },
            ]}
          />
          {visibility === 'selected' && <AudiencePicker value={audience} onChange={setAudience} options={{ parties: context.parties, characters: context.characters }} t={dictionary.codex.audience} />}
          <div className="realm-surface realm-shop-more">
            <span>
              <SignWords icon="store" title={f.open} text={f.openHint} />
              <Toggle checked={open} ariaLabel={f.open} onChange={setOpen} />
            </span>
          </div>
          <TextField label={f.notesDm} value={notes} onChange={setNotes} rows={3} maxLength={SHOP_LIMITS.notes} />
        </div>

        <div {...tabPanelProps('shop-form', 'goods', tab === 'goods')} className="space-y-8">
          <Section
            title={t.stock}
            aside={
              stock.length < SHOP_LIMITS.stock && (
                <Button type="button" variant="ghost" size="sm" icon="plus" onClick={() => setStockDialog({ row: newStockRow(), isNew: true })}>
                  {f.addStock}
                </Button>
              )
            }
          >
            {stock.length === 0 ? <p className="text-sm text-fg-secondary">{t.stockEmpty}</p> : <ul className="realm-surface realm-list-rule realm-picture-rows">{stock.map(stockRow)}</ul>}
            <p className="text-sm text-fg-secondary">{f.stockHint}</p>
            {stock.some((row) => !row.unlimited && row.quantity) && (
              <Button type="button" variant="ghost" size="sm" className="-ml-2" onClick={() => setStock((list) => list.map((row) => (row.unlimited ? row : { ...row, base: row.quantity ? row.quantity : row.base })))}>
                {f.baseFromStock}
              </Button>
            )}
          </Section>
          {props.documentsHref && (
            <ShopPapersField
              shop={shop}
              taken={props.taken}
              documentsHref={props.documentsHref}
              onChange={(next, seals) => setPapers({ papers: next, seals })}
              onTouched={onChanged}
              price={price}
              campaignId={props.campaignId}
              keys={context.keys}
              identity={props.identity}
              dictionary={dictionary}
            />
          )}
        </div>

        <div {...tabPanelProps('shop-form', 'prices', tab === 'prices')} className="space-y-8">
          <div className="space-y-5">
            <div>
              <div className="grid grid-cols-2 items-start gap-4">
                <NumberField label={f.factor} value={factor} onChange={setFactor} min={SHOP_LIMITS.factor.min} max={SHOP_LIMITS.factor.max} />
                <NumberField label={f.buyback} value={buyback} onChange={setBuyback} min={SHOP_LIMITS.buyback.min} max={SHOP_LIMITS.buyback.max} />
              </div>
              <p className="mt-2 text-sm text-fg-secondary">{f.pricesHint}</p>
            </div>
            <fieldset>
              <legend className="realm-field-label mb-1.5">{f.buys}</legend>
              <div className="realm-surface realm-check-list realm-shop-kinds">
                {SERVICE_CATEGORIES.map((category) => (
                  <Checkbox key={category} label={t.services[category]} checked={(services?.buys ?? SERVICE_CATEGORIES).includes(category)} onChange={(on) => toggleService('buys', category, on)} />
                ))}
              </div>
            </fieldset>
          </div>

          <Section title={f.homebrew}>
            <div className="realm-surface realm-list-rule realm-shop-more">
              <span>
                <SignWords icon="handshake" title={f.haggle} text={formatMessage(f.haggleHint, { dc: dc ?? DEFAULT_HAGGLE_DC })} />
                <Toggle checked={haggleOn} ariaLabel={f.haggle} onChange={setHaggleOn} />
              </span>
              {/* Without item conditions there is nothing to repair; what is stored stays */}
              {context.stages.length > 0 && (
                <span>
                  <SignWords icon="wrench" title={f.smith} text={f.smithHint} />
                  <Toggle checked={hasRepairs} ariaLabel={f.smith} onChange={(on) => changeServices((base) => ({ ...base, repairs: on ? usualRepairs() : [] }))} />
                </span>
              )}
            </div>
            {haggleOn && (
              <div>
                <NumberField label={f.dc} value={dc} onChange={setDc} min={SHOP_LIMITS.dc.min} max={SHOP_LIMITS.dc.max} className="max-w-40" />
                <p className="mt-2 text-sm text-fg-secondary">{f.haggleRules}</p>
              </div>
            )}
            {context.stages.length > 0 && hasRepairs && (
              <div className="space-y-4">
                <fieldset>
                  <legend className="realm-field-label mb-1.5">{f.repairs}</legend>
                  <div className="realm-surface realm-check-list">
                    {REPAIRABLE_CATEGORIES.map((category) => (
                      <Checkbox key={category} label={t.services[category]} checked={repairs.includes(category)} onChange={(on) => toggleService('repairs', category, on)} />
                    ))}
                  </div>
                </fieldset>
                <SelectField label={f.smithBest} value={smith.best} onChange={(best) => setSmith((current) => ({ ...current, best }))} options={context.stages.filter((stage) => !stage.unusable).map((stage) => ({ value: stage.id, label: stageName(stage, dictionary.itemConditions.stages) }))} />
                <NumberField label={f.smithPercent} value={smith.percent} onChange={(percent) => setSmith((current) => ({ ...current, percent: percent ?? 0 }))} min={SHOP_LIMITS.smithPercent.min} max={SHOP_LIMITS.smithPercent.max} hint={f.smithPercentHint} />
                <div className="space-y-1.5">
                  <p className="realm-field-label">{f.smithMode}</p>
                  <SegmentedControl<SmithMode> label={f.smithMode} value={smith.mode} onChange={(mode) => setSmith((current) => ({ ...current, mode }))} options={SMITH_MODES.map((mode) => ({ value: mode, label: f.smithModes[mode] }))} />
                </div>
                {smith.mode === 'rolled' && <NumberField label={f.smithBonus} value={smith.bonus} onChange={(bonus) => setSmith((current) => ({ ...current, bonus: bonus ?? 0 }))} min={SHOP_LIMITS.smithBonus.min} max={SHOP_LIMITS.smithBonus.max} className="max-w-60" />}
              </div>
            )}
          </Section>

          <Section
            title={f.adjustments}
            aside={
              adjustments.length < SHOP_LIMITS.adjustments && (
                <Button type="button" variant="ghost" size="sm" icon="plus" aria-label={f.addAdjustment} onClick={() => setAdjustmentDialog({ row: newAdjustmentRow(), isNew: true })}>
                  {f.addShort}
                </Button>
              )
            }
          >
            {adjustments.length > 0 && <ul className="realm-surface realm-list-rule realm-shop-more">{adjustments.map(adjustmentRow)}</ul>}
            <p className="text-sm text-fg-secondary">{f.adjustmentsHint}</p>
          </Section>

          <Section title={t.cash} aside={<span>{t.onlyDms}</span>}>
            {!cashUnlimited && <NumberField label={f.cashGp} value={cashGp} onChange={setCashGp} min={0} max={SHOP_LIMITS.cash / 100} step={0.01} optional className="max-w-60" />}
            <Toggle label={t.cashUnlimited} checked={cashUnlimited} onChange={setCashUnlimited} />
          </Section>
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pt-2">
          <Button type="submit" variant="primary" busy={props.busy} className="min-w-48 flex-1 sm:flex-none">
            {f.save}
          </Button>
          <Button type="button" variant="ghost" onClick={props.onCancel} disabled={props.busy}>
            {f.cancel}
          </Button>
        </div>
      </form>
      {stockDialog && (
        <StockDialog
          key={stockDialog.row.id}
          {...stockDialog}
          context={context}
          dictionary={dictionary}
          onDone={(row) => {
            setStock(put(row));
            setStockDialog(null);
          }}
          onClose={() => setStockDialog(null)}
        />
      )}
      {adjustmentDialog && (
        <AdjustmentDialog
          key={adjustmentDialog.row.id}
          {...adjustmentDialog}
          context={context}
          dictionary={dictionary}
          onDone={(row) => {
            setAdjustments(put(row));
            setAdjustmentDialog(null);
          }}
          onClose={() => setAdjustmentDialog(null)}
        />
      )}
    </>
  );
}
