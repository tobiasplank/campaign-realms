/**
 * Shop editor (phase H, DM roles): name, location, merchant, visibility,
 * price factor, buyback, haggling, discounts and surcharges, stock, the
 * merchant's cash and DM notes, and the kind of shop with what it buys
 * (Q2, plan 20261217_plan_item_quality_and_shop_services) and its smith (Q3). Prices are entered in gold and stored in
 * copper. Campaign items in the stock keep their name, category and price
 * as stocked, so customers who can't open the item see the same price.
 */
import { useMemo, useState, type SubmitEvent, type ReactNode } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import Checkbox from '../base/Checkbox';
import { later } from '../base/Later';
import NumberField from '../base/NumberField';
import SegmentedControl from '../base/SegmentedControl';
import ComboboxField from '../base/ComboboxField';
import SelectField from '../base/SelectField';
import TextField from '../base/TextField';
import { playersUnread } from '../../lib/campaign/playersUnread';
import AudiencePicker from '../codex/AudiencePicker';
import WorldPicker from '../world/WorldPicker';
import type { ShopContext } from './ShopsApp';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/base';
import '../../i18n/parts/codex';
import '../../i18n/parts/items';
import '../../i18n/parts/shops';
import '../../i18n/parts/world';
import type { Identity } from '../../lib/crypto/identity';
import { uuidV7 } from '../../lib/crypto/campaignContent';
import { defaultStage, stageName } from '../../lib/items/conditions';
import Tag from '../base/Tag';
import type { SealColor } from '../../lib/documents/document';
import type { WorldGraph } from '../../lib/world';
import { clip } from '../../lib/validate';
import { contentKey } from '../../lib/srd/content';
import { DEFAULT_BUYBACK, DEFAULT_HAGGLE_DC, DEFAULT_SHOP_FACTOR, DEFAULT_SMITH, REPAIRABLE_CATEGORIES, SERVICE_CATEGORIES, SMITH_MODES, type SmithMode, type SmithSettings, SHOP_CATEGORIES, SHOP_LIMITS, SHOP_TYPES, servicesOfType, withTypeServices, type ServiceCategory, type ShopServices, type ShopType, type AdjustmentTarget, type ShopCategory, type ShelfPaper, type ShopPayload, type StockLine, type BaseStockLine, baseStockKey } from '../../lib/shops/shop';
import type { OpenShop, ShopVisibility } from '../../lib/shops';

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

interface ShopEditorProps {
  dictionary: TranslationDictionary;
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
  onCancel: () => void;
  onSave: (draft: ShopDraft) => void;
}

type TargetKind = AdjustmentTarget['kind'];

interface AdjustmentRow {
  id: string;
  kind: TargetKind;
  /** Category, item reference or party / character id */
  value: string;
  percent: number | null;
  note: string;
}

interface StockRow {
  id: string;
  ref: string;
  condition: string;
  unlimited: boolean;
  quantity: number | null;
  /** Gold pieces; null for the item's own price */
  priceGp: number | null;
  /** Default stock (phase H2); null for none */
  base: number | null;
}

function Fieldset({ legend, children, hint }: { legend: string; children: ReactNode; hint?: string }) {
  return (
    <fieldset className="space-y-3 rounded-lg border border-line-subtle bg-surface p-4">
      <legend className="px-1 text-sm font-semibold text-heading">{legend}</legend>
      {hint && <p className="text-2xs text-fg-muted">{hint}</p>}
      {children}
    </fieldset>
  );
}

const toGp = (copper: number | undefined | null) => (copper === undefined || copper === null ? null : copper / 100);
const toCopper = (gp: number | null) => (gp === null ? null : Math.round(gp * 100));

const targetValue = (target: AdjustmentTarget): string => (target.kind === 'category' ? target.category : target.kind === 'item' ? target.ref : target.id);

export default function ShopEditor(props: ShopEditorProps) {
  const { dictionary, context, shop } = props;
  const t = dictionary.shops;
  const f = t.form;
  const start = shop?.payload;
  const [name, setName] = useState(start?.name ?? '');
  const [description, setDescription] = useState(start?.description ?? '');
  const [worldId, setWorldId] = useState<string | null>(start?.worldId ?? null);
  const [merchantId, setMerchantId] = useState<string | null>(start?.merchant.worldId ?? null);
  const [merchantName, setMerchantName] = useState(start?.merchant.name ?? '');
  const [open, setOpen] = useState(start?.open ?? true);
  const [visibility, setVisibility] = useState<ShopAccess>(start?.show === 'place' ? 'place' : start?.audience ? 'selected' : shop?.visibility === 'gm' ? 'gm' : 'party');
  const [audience, setAudience] = useState(start?.show === 'place' ? 'gm' : (start?.audience ?? 'gm'));
  const [factor, setFactor] = useState<number | null>(start?.factor ?? DEFAULT_SHOP_FACTOR);
  const [buyback, setBuyback] = useState<number | null>(start?.buyback ?? DEFAULT_BUYBACK);
  const [haggleOn, setHaggleOn] = useState(start?.haggle.enabled ?? false);
  // New shops start as a general store; shops saved before Q2 keep buying everything until a kind is set
  const [kind, setKind] = useState<ShopType | ''>(shop ? (start?.type ?? '') : 'general');
  const [services, setServices] = useState<ShopServices | null>(shop ? (start?.services ?? null) : withTypeServices('general'));
  const chooseKind = (next: ShopType | '') => {
    setKind(next);
    setServices(servicesOfType(next || null, context.stages.length === 0 ? start?.services?.repairs : undefined));
  };
  const toggleService = (list: 'buys' | 'repairs', category: ServiceCategory, on: boolean) =>
    setServices((current) => {
      const base = current ?? { buys: [...SERVICE_CATEGORIES], repairs: [] };
      return { ...base, [list]: SERVICE_CATEGORIES.filter((entry) => (entry === category ? on : base[list].includes(entry))) };
    });
  // The smith (Q3): the best stage starts at the campaign's default stage
  const [smith, setSmith] = useState<SmithSettings>(() => start?.smith ?? { ...DEFAULT_SMITH, best: defaultStage(context.stages)?.id ?? DEFAULT_SMITH.best });
  const repairs = services?.repairs ?? [];
  const [dc, setDc] = useState<number | null>(start?.haggle.dc ?? DEFAULT_HAGGLE_DC);
  const secret = shop?.secret?.payload;
  const [adjustments, setAdjustments] = useState<AdjustmentRow[]>(() =>
    (start?.adjustments ?? []).map((entry) => ({
      id: entry.id,
      kind: entry.target.kind,
      value: entry.target.kind === 'item' ? context.currentRef(entry.target.ref) : targetValue(entry.target),
      percent: entry.percent,
      note: secret?.adjustmentNotes?.[entry.id] ?? entry.note ?? '',
    })),
  );
  const [stock, setStock] = useState<StockRow[]>(() => {
    // Campaign items keep a snapshot price; only show it when it differs from the item
    const ownPrice = (line: { ref: string; price?: number }) =>
      line.price !== undefined && !(line.ref.startsWith('campaign:') && line.price === context.infoOf(line.ref)?.cost) ? toGp(line.price) : null;
    // The items to pick have today's revision, the lines the one they were added with
    const today = <T extends { ref: string }>(line: T): T => ({ ...line, ref: context.currentRef(line.ref) });
    const base = new Map((secret?.baseStock ?? []).map(today).map((line) => [baseStockKey(line), line]));
    const rows: StockRow[] = (start?.stock ?? []).map(today).map((line) => {
      const key = baseStockKey(line);
      const entry = base.get(key);
      base.delete(key);
      return { id: line.id, ref: line.ref, condition: line.condition ?? '', unlimited: line.quantity === null, quantity: line.quantity, priceGp: ownPrice(line), base: entry?.quantity ?? null };
    });
    // Default lines whose stock line is gone come back as sold-out rows
    for (const line of base.values()) rows.push({ id: uuidV7(), ref: line.ref, condition: line.condition ?? '', unlimited: false, quantity: 0, priceGp: ownPrice(line), base: line.quantity });
    return rows;
  });
  const [cashUnlimited, setCashUnlimited] = useState(secret ? secret.cash === null : true);
  const [cashGp, setCashGp] = useState<number | null>(toGp(secret?.cash ?? null));
  const [notes, setNotes] = useState(secret?.notes ?? '');
  const [papers, setPapers] = useState<{ papers: ShelfPaper[]; seals: ReadonlyMap<string, SealColor | null> } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const worldCreate = useMemo(() => ({ campaignId: props.campaignId, keys: context.keys, identity: props.identity, onCreated: props.reloadGraph }), [props.campaignId, context.keys, props.identity, props.reloadGraph]);
  const itemOptions = useMemo(() => context.items.map((item) => ({ value: item.ref, label: item.label })), [context.items]);
  // About 500 items: a searchable pick instead of a select
  const itemPick = (label: string, ref: string, onPick: (ref: string) => void) => (
    <ComboboxField single label={label} searchLabel={label} placeholder={f.pickItem} options={!ref || itemOptions.some((option) => option.value === ref) ? itemOptions : [...itemOptions, { value: ref, label: context.itemLabel(ref) }]} value={ref ? [ref] : []} onChange={(refs) => onPick(refs[0] ?? '')} clearLabel={dictionary.ui.clearSearch} noMatches={dictionary.ui.noMatches} />
  );
  const stageOptions = useMemo(() => [{ value: '', label: f.noCondition }, ...context.stages.map((stage) => ({ value: stage.id, label: stageName(stage, dictionary.itemConditions.stages) }))], [context.stages, dictionary, f.noCondition]);
  const valueOptions = (kind: TargetKind, value: string) => {
    if (kind === 'category') return SHOP_CATEGORIES.map((category) => ({ value: category, label: t.categories[category] }));
    const list = kind === 'party' ? context.parties : context.characters;
    return [{ value: '', label: f.pickWho }, ...list.map((entry) => ({ value: entry.id, label: entry.name })), ...(value && !list.some((entry) => entry.id === value) ? [{ value, label: t.unknown }] : [])];
  };

  const submit = (event: SubmitEvent) => {
    event.preventDefault();
    const cleanName = name.trim();
    if (!cleanName) {
      setError(f.nameRequired);
      return;
    }
    if (visibility === 'place' && !worldId) {
      setError(f.visibilityPlaceRequired);
      return;
    }
    const baseStock: BaseStockLine[] = [];
    const baseKeys = new Set<string>();
    const lines: StockLine[] = stock
      .filter((row) => row.ref)
      .map((row) => {
        const campaign = row.ref.startsWith('campaign:');
        const info = campaign ? context.infoOf(row.ref) : null;
        // An item nobody can open here keeps what its line says
        const stored = campaign ? start?.stock.find((line) => line.id === row.id && contentKey(line.ref) === contentKey(row.ref)) : undefined;
        const own = toCopper(row.priceGp);
        const snapshot = campaign ? (info?.cost ?? undefined) : undefined;
        const price = own ?? snapshot;
        const line: StockLine = {
          id: row.id,
          ref: row.ref,
          ...(row.condition ? { condition: row.condition } : {}),
          quantity: row.unlimited ? null : Math.max(0, row.quantity ?? 0),
          ...(price !== undefined && price !== null ? { price } : {}),
          ...(info ? { name: clip(context.itemLabel(row.ref), SHOP_LIMITS.name), category: info.category } : { ...(stored?.name ? { name: stored.name } : {}), ...(stored?.category ? { category: stored.category } : {}) }),
        };
        if (!row.unlimited && row.base !== null && row.base > 0 && !baseKeys.has(baseStockKey(line))) {
          baseKeys.add(baseStockKey(line));
          const { id: _id, ...rest } = line;
          baseStock.push({ ...rest, quantity: Math.min(row.base, SHOP_LIMITS.quantity) });
        }
        return line;
      });
    const payload: ShopPayload = {
      v: 1,
      name: cleanName,
      description: description.trim(),
      worldId,
      merchant: { worldId: merchantId, name: merchantId ? '' : merchantName.trim() },
      open,
      factor: factor ?? DEFAULT_SHOP_FACTOR,
      buyback: buyback ?? 0,
      adjustments: adjustments
        .filter((row) => row.value && row.percent !== null && row.percent !== 0)
        .map((row) => ({
          id: row.id,
          target: (row.kind === 'category' ? { kind: 'category', category: row.value as ShopCategory } : row.kind === 'item' ? { kind: 'item', ref: row.value } : { kind: row.kind, id: row.value }) as AdjustmentTarget,
          percent: row.percent ?? 0,
          note: row.note.trim(),
        })),
      haggle: { enabled: haggleOn, dc: dc ?? DEFAULT_HAGGLE_DC },
      stock: lines,
      ...(kind ? { type: kind } : {}),
      ...(services ? { services } : {}),
      ...(repairs.length > 0 ? { smith } : {}),
      ...(visibility === 'selected' ? { audience } : {}),
    };
    setError(null);
    props.onSave({ payload, visibility, cash: cashUnlimited ? null : Math.max(0, toCopper(cashGp) ?? 0), notes, baseStock, ...papers });
  };

  return (
    <form className="space-y-5" onSubmit={submit} noValidate>
      <h2 className="font-serif text-xl font-bold text-heading">{shop ? f.editTitle : f.createTitle}</h2>
      {error && <Alert tone="danger">{error}</Alert>}

      <Fieldset legend={f.basics}>
        <TextField label={f.name} value={name} onChange={setName} required maxLength={SHOP_LIMITS.name} />
        <TextField label={f.description} value={description} onChange={setDescription} rows={3} maxLength={SHOP_LIMITS.description} />
        <WorldPicker label={f.location} graph={props.graph} value={worldId} onChange={setWorldId} kind="place" labels={dictionary.world} types={dictionary.codex.types} create={worldCreate} />
        <p className="text-2xs text-fg-muted">{f.locationHint}</p>
        <WorldPicker label={f.merchant} graph={props.graph} value={merchantId} onChange={setMerchantId} kind="person" labels={dictionary.world} types={dictionary.codex.types} create={worldCreate} />
        {!merchantId && <TextField label={f.merchantName} value={merchantName} onChange={setMerchantName} maxLength={SHOP_LIMITS.merchant} hint={f.merchantNameHint} />}
        <Checkbox label={f.open} description={f.openHint} checked={open} onChange={setOpen} />
      </Fieldset>

      <Fieldset legend={f.kind} hint={f.kindHint}>
        <SelectField label={f.kind} value={kind} onChange={(value: ShopType | '') => chooseKind(value)} options={[{ value: '', label: f.kindNone }, ...SHOP_TYPES.map((type) => ({ value: type, label: t.types[type] }))]} />
        <div className="space-y-2">
          <p className="text-xs font-medium text-fg-secondary">{f.buys}</p>
          <p className="text-2xs text-fg-muted">{f.buysHint}</p>
          <div className="grid gap-2 sm:grid-cols-2">
            {SERVICE_CATEGORIES.map((category) => (
              <Checkbox key={category} label={t.services[category]} checked={(services?.buys ?? SERVICE_CATEGORIES).includes(category)} onChange={(on) => toggleService('buys', category, on)} />
            ))}
          </div>
        </div>
      </Fieldset>

      {/* Without item conditions there is nothing to repair; what is stored stays */}
      {context.stages.length > 0 && (
        <fieldset className="space-y-3 rounded-lg border border-line-subtle bg-surface p-4">
          <legend className="flex items-center gap-2 px-1 text-sm font-semibold text-heading">
            {f.smith}
            <Tag variant="gold">{dictionary.ui.houseRule}</Tag>
          </legend>
          <p className="text-2xs text-fg-muted">{f.smithHint}</p>
          <div className="space-y-2">
            <p className="text-xs font-medium text-fg-secondary">{f.repairs}</p>
            <div className="grid gap-2 sm:grid-cols-2">
              {REPAIRABLE_CATEGORIES.map((category) => (
                <Checkbox key={category} label={t.services[category]} checked={repairs.includes(category)} onChange={(on) => toggleService('repairs', category, on)} />
              ))}
            </div>
          </div>
          {repairs.length > 0 && (
            <>
              <div className="grid gap-3 sm:grid-cols-2">
                <SelectField label={f.smithBest} value={smith.best} onChange={(best) => setSmith((current) => ({ ...current, best }))} options={context.stages.filter((stage) => !stage.unusable).map((stage) => ({ value: stage.id, label: stageName(stage, dictionary.itemConditions.stages) }))} />
                <NumberField label={f.smithPercent} value={smith.percent} onChange={(percent) => setSmith((current) => ({ ...current, percent: percent ?? 0 }))} min={SHOP_LIMITS.smithPercent.min} max={SHOP_LIMITS.smithPercent.max} hint={f.smithPercentHint} />
              </div>
              <SegmentedControl<SmithMode>
                label={f.smithMode}
                value={smith.mode}
                onChange={(mode) => setSmith((current) => ({ ...current, mode }))}
                options={SMITH_MODES.map((mode) => ({ value: mode, label: f.smithModes[mode] }))}
              />
              {smith.mode === 'rolled' && <NumberField label={f.smithBonus} value={smith.bonus} onChange={(bonus) => setSmith((current) => ({ ...current, bonus: bonus ?? 0 }))} min={SHOP_LIMITS.smithBonus.min} max={SHOP_LIMITS.smithBonus.max} />}
            </>
          )}
        </fieldset>
      )}

      <Fieldset legend={f.visibility}>
        <SegmentedControl
          label={f.visibility}
          value={visibility}
          onChange={setVisibility}
          options={[
            { value: 'party', label: f.visibilityAll },
            { value: 'place', label: f.visibilityPlace },
            { value: 'selected', label: f.visibilitySelected },
            { value: 'gm', label: f.visibilityDm },
          ]}
        />
        {visibility === 'selected' && <AudiencePicker value={audience} onChange={setAudience} options={{ parties: context.parties, characters: context.characters }} t={dictionary.codex.audience} />}
        {visibility === 'place' && <p className="text-2xs text-fg-muted">{f.visibilityPlaceHint}</p>}
        {visibility === 'gm' && <p className="text-2xs text-fg-muted">{f.visibilityDmHint}</p>}
      </Fieldset>

      <Fieldset legend={f.prices} hint={f.pricesHint}>
        <div className="grid gap-3 sm:grid-cols-2">
          <NumberField label={f.factor} value={factor} onChange={setFactor} min={SHOP_LIMITS.factor.min} max={SHOP_LIMITS.factor.max} hint={f.factorHint} />
          <NumberField label={f.buyback} value={buyback} onChange={setBuyback} min={SHOP_LIMITS.buyback.min} max={SHOP_LIMITS.buyback.max} hint={f.buybackHint} />
        </div>
        <Checkbox label={f.haggle} description={f.haggleHint} checked={haggleOn} onChange={setHaggleOn} />
        {haggleOn && <NumberField label={f.dc} value={dc} onChange={setDc} min={SHOP_LIMITS.dc.min} max={SHOP_LIMITS.dc.max} />}
        <div className="space-y-2">
          <p className="text-xs font-medium text-fg-secondary">{f.adjustments}</p>
          <p className="text-2xs text-fg-muted">{f.adjustmentsHint}</p>
          {adjustments.map((row) => {
            const update = (change: Partial<AdjustmentRow>) => setAdjustments((list) => list.map((entry) => (entry.id === row.id ? { ...entry, ...change } : entry)));
            return (
              <div key={row.id} className="grid gap-2 rounded-md border border-line-subtle bg-surface-sunken p-3 sm:grid-cols-[9rem_minmax(0,1fr)_7rem_minmax(0,1fr)_auto] sm:items-end">
                <SelectField
                  label={f.target}
                  value={row.kind}
                  onChange={(kind: TargetKind) => update({ kind, value: kind === 'category' ? SHOP_CATEGORIES[0] : '' })}
                  options={(['category', 'item', 'party', 'character'] as const).map((kind) => ({ value: kind, label: f.targets[kind] }))}
                />
                {row.kind === 'item' ? itemPick(f.targetValue, row.value, (value) => update({ value })) : <SelectField label={f.targetValue} value={row.value} onChange={(value) => update({ value })} options={valueOptions(row.kind, row.value)} hint={(row.kind === 'character' && playersUnread()) || undefined} />}
                <NumberField label={f.percent} value={row.percent} onChange={(percent) => update({ percent })} min={SHOP_LIMITS.adjustment.min} max={SHOP_LIMITS.adjustment.max} />
                <TextField label={f.note} value={row.note} onChange={(note) => update({ note })} maxLength={SHOP_LIMITS.note} />
                <Button type="button" variant="ghost" icon="trash" aria-label={f.remove} onClick={() => setAdjustments((list) => list.filter((entry) => entry.id !== row.id))} />
              </div>
            );
          })}
          {adjustments.length < SHOP_LIMITS.adjustments && (
            <Button type="button" variant="secondary" size="sm" icon="plus" onClick={() => setAdjustments((list) => [...list, { id: uuidV7(), kind: 'category', value: SHOP_CATEGORIES[0], percent: null, note: '' }])}>
              {f.addAdjustment}
            </Button>
          )}
        </div>
      </Fieldset>

      <Fieldset legend={t.stock} hint={f.stockHint}>
        <div className="@container space-y-2">
          {stock.map((row) => {
            const update = (change: Partial<StockRow>) => setStock((list) => list.map((entry) => (entry.id === row.id ? { ...entry, ...change } : entry)));
            return (
              // By the width of the list, which the open session cockpit takes from
              <div key={row.id} className="grid gap-2 rounded-md border border-line-subtle bg-surface-sunken p-3 @md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_7rem] @md:items-end @5xl:grid-cols-[minmax(0,1fr)_9rem_auto_6rem_7rem_7rem_auto]">
                <div className="min-w-0 @md:@max-5xl:col-span-full">{itemPick(f.item, row.ref, (ref) => update({ ref }))}</div>
                {context.stages.length > 0 ? <SelectField label={f.condition} value={row.condition} onChange={(condition) => update({ condition })} options={stageOptions} /> : <span />}
                <Checkbox label={t.unlimited} checked={row.unlimited} onChange={(unlimited) => update({ unlimited })} className="@md:pb-2" />
                <NumberField label={f.quantity} value={row.unlimited ? null : row.quantity} onChange={(quantity) => update({ quantity })} min={0} max={SHOP_LIMITS.quantity} disabled={row.unlimited} optional />
                <NumberField label={f.baseQuantity} value={row.unlimited ? null : row.base} onChange={(base) => update({ base })} min={0} max={SHOP_LIMITS.quantity} disabled={row.unlimited} optional />
                <NumberField label={f.ownPrice} value={row.priceGp} onChange={(priceGp) => update({ priceGp })} min={0} max={SHOP_LIMITS.price / 100} step={0.01} optional />
                <Button type="button" variant="ghost" icon="trash" aria-label={f.remove} onClick={() => setStock((list) => list.filter((entry) => entry.id !== row.id))} />
              </div>
            );
          })}
        </div>
        {stock.length < SHOP_LIMITS.stock && (
          <Button type="button" variant="secondary" size="sm" icon="plus" onClick={() => setStock((list) => [...list, { id: uuidV7(), ref: '', condition: '', unlimited: false, quantity: 1, priceGp: null, base: null }])}>
            {f.addStock}
          </Button>
        )}
        {stock.some((row) => !row.unlimited && row.ref) && (
          <Button type="button" variant="ghost" size="sm" icon="copy" onClick={() => setStock((list) => list.map((row) => (row.unlimited ? row : { ...row, base: row.quantity && row.quantity > 0 ? row.quantity : row.base })))}>
            {f.baseFromStock}
          </Button>
        )}
      </Fieldset>

      {props.documentsHref && (
        <Fieldset legend={t.papers.heading} hint={t.papers.hint}>
          <ShopPapersField shop={shop} taken={props.taken} documentsHref={props.documentsHref} onChange={(next, seals) => setPapers({ papers: next, seals })} campaignId={props.campaignId} keys={context.keys} identity={props.identity} dictionary={dictionary} />
        </Fieldset>
      )}

      <Fieldset legend={f.secret} hint={f.secretHint}>
        <Checkbox label={t.cashUnlimited} checked={cashUnlimited} onChange={setCashUnlimited} />
        {!cashUnlimited && <NumberField label={f.cashGp} value={cashGp} onChange={setCashGp} min={0} max={SHOP_LIMITS.cash / 100} step={0.01} optional />}
        <TextField label={f.notes} value={notes} onChange={setNotes} rows={3} maxLength={SHOP_LIMITS.notes} />
      </Fieldset>

      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="primary" icon="save" busy={props.busy}>
          {f.save}
        </Button>
        <Button type="button" variant="ghost" onClick={props.onCancel} disabled={props.busy}>
          {f.cancel}
        </Button>
      </div>
    </form>
  );
}
