/**
 * Orders of one shop waiting for a DM role (audit WP-05, F-A9b-2; redesign):
 * the automat leaves haggled orders alone because the roll comes from the
 * customer's browser, and orders it can't check (no derivable sheet, or
 * entries that can't be read, after a change of the DM key). The DM checks
 * them and books (after the same checks as the automat) or declines. At a
 * smith whose outcome a DM role decides (Q3), the DM chooses the stage each
 * repair reaches.
 */
import { useCallback, useEffect, useState } from 'react';
import Button from '../base/Button';
import SelectField from '../base/SelectField';
import { AcceptButton, NameHint } from '../campaign/workspace/AcceptButton';
import PortraitImage from '../character/PortraitImage';
import type { CharacterPicture } from '../encounters/useCharacterPortraits';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/base';
import '../../i18n/parts/items';
import '../../i18n/parts/shops';
import type { Identity } from '../../lib/crypto/identity';
import { decideShopOrder, loadDecisionRequests, type DecisionRequest, type OpenShop } from '../../lib/shops';
import type { PricedOrder } from '../../lib/shops/order';
import { haggleShift, repairTargets } from '../../lib/shops/order';
import type { RepairRecord, TradeLine } from '../../lib/shops/shop';
import type { NameState } from '../../lib/campaign/nameState';
import { playersUnread } from '../../lib/campaign/playersUnread';
import { defaultStage } from '../../lib/items/conditions';
import { useRealtime } from '../../lib/realtime/useRealtime';
import { formatMessage } from '../../lib/ui/format';
import { showToast } from '../../lib/ui/toast';
import { priceLabel, stageLabel, type ShopContext } from './context';
import '../../styles/campaign.css';
import '../../styles/shops.css';

interface ShopOrdersProps {
  shop: OpenShop;
  dictionary: TranslationDictionary;
  lang: string;
  context: ShopContext;
  campaignId: string;
  identity: Identity;
  characterName: (id: string) => string;
  portraits: ReadonlyMap<string, CharacterPicture>;
  /** Title of a paper on the shelf */
  titleOf: (paperId: string) => string | undefined;
  /** What is known about the character: only then the DM knows whose order it is */
  nameState: (id: string) => NameState;
  onChanged: () => Promise<void>;
}

/** What can't be priced can only wait or be declined */
const CLOSED: readonly DecisionRequest['unchecked'][] = ['order', 'shop', 'rules', 'papers'];

const LIVE_TABLES = ['campaign_inventory_entries'] as const;

/** What the customer does, by what the order moves */
function deedOf(priced: PricedOrder | null): 'buys' | 'sells' | 'repairs' | 'trades' {
  if (!priced) return 'trades';
  const buys = priced.bought.length + priced.papers.length > 0;
  const kinds = [buys, priced.sold.length > 0, priced.repaired.length > 0].filter(Boolean).length;
  return kinds !== 1 ? 'trades' : buys ? 'buys' : priced.sold.length > 0 ? 'sells' : 'repairs';
}

export default function ShopOrders(props: ShopOrdersProps) {
  const { shop, context, dictionary } = props;
  const t = dictionary.shops;
  const [requests, setRequests] = useState<DecisionRequest[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  // Chosen results by order and repair line
  const [results, setResults] = useState<Record<string, string[]>>({});

  const load = useCallback(async () => {
    try {
      const all = await loadDecisionRequests(props.campaignId, context.keys, props.identity);
      setRequests(all.filter((request) => request.shopId === shop.id));
    } catch (err) {
      console.error('[shops] Loading orders waiting for a decision failed:', err);
    }
  }, [props.campaignId, context.keys, props.identity, shop.id]);
  useEffect(() => void load(), [load]);
  useRealtime(props.campaignId, LIVE_TABLES, () => void load(), { throttleMs: 1500 });

  if (requests.length === 0) return null;

  const price = (copper: number) => priceLabel(copper, context, dictionary, props.lang);
  const lineText = (line: TradeLine) => {
    const stage = stageLabel(context, dictionary, line.condition);
    const name = line.stockId ? (shop.payload.stock.find((entry) => entry.id === line.stockId)?.name ?? context.itemLabel(line.ref)) : context.itemLabel(line.ref);
    return `${line.quantity} x ${name}${stage ? ` (${stage})` : ''}`;
  };

  const fallback = defaultStage(context.stages);
  const stageText = (id: string | undefined) => stageLabel(context, dictionary, id ?? fallback?.id) ?? '';
  // The smith may also fail: the stage the item came in at is a choice too
  const choices = (line: RepairRecord) => [...repairTargets(shop.payload, context.infoOf(line.ref), context.stages, line.from).map((stage) => stage.id), line.from ?? fallback?.id ?? ''];
  const chosen = (request: DecisionRequest) => (request.priced?.repaired ?? []).map((line, index) => results[request.distributionId]?.[index] ?? line.target);

  const hintOf = ({ unchecked, outlook }: DecisionRequest) =>
    unchecked === 'papers' ? t.papers.waiting : unchecked === 'holdings' || unchecked === 'order' ? t.decisions.unread[unchecked][outlook] : unchecked === 'shop' || unchecked === 'rules' ? t.decisions.unread[unchecked] : t.decisions.unchecked;

  const rollText = (total: number) => {
    const { dc } = shop.payload.haggle;
    const shift = haggleShift(total, dc);
    return formatMessage(shift < 0 ? t.decisions.rollBetter : shift > 0 ? t.decisions.rollWorse : t.decisions.rollEven, { total, dc, percent: Math.abs(shift) });
  };

  const decide = async (request: DecisionRequest, approve: boolean) => {
    setBusy(request.distributionId);
    try {
      const outcome = await decideShopOrder(props.campaignId, context.keys, props.identity, request.distributionId, approve, request.decidesRepairs ? chosen(request) : []);
      if (outcome === 'waiting') showToast(t.decisions.failed, 'danger');
      else showToast(outcome === null ? t.decisions.gone : outcome === 'booked' ? t.decisions.booked : t.decisions.declined, outcome === 'booked' ? 'success' : 'info');
      await Promise.all([load(), props.onChanged()]);
    } catch (err) {
      console.error('[shops] Deciding an order failed:', err);
      showToast(t.decisions.failed, 'danger');
    } finally {
      setBusy(null);
    }
  };

  const main = requests.find((request) => !CLOSED.includes(request.unchecked));
  return (
    <section aria-labelledby={`orders-${shop.id}`}>
      <h2 id={`orders-${shop.id}`} className="realm-section-title">
        {t.decisions.title}
        <span>{requests.length === 1 ? t.decisions.countOne : formatMessage(t.decisions.count, { count: requests.length })}</span>
      </h2>
      <ul className="space-y-4">
        {requests.map((request) => {
          const { priced } = request;
          const name = props.characterName(request.characterId);
          const face = props.portraits.get(request.characterId);
          const state = props.nameState(request.characterId);
          const rolls = Object.values(request.haggle);
          return (
            <li key={request.distributionId} className="realm-surface space-y-3 px-4 py-3 text-sm">
              <div className="flex items-start gap-3">
                <PortraitImage portrait={face && 'portrait' in face ? face.portrait : null} art={face && 'art' in face ? face.art : null} alt="" className="realm-picture-rows__picture" />
                <div className="min-w-0 flex-1 space-y-0.5">
                  <h3 className="realm-picture-rows__name">{formatMessage(t.decisions.deeds[deedOf(priced)], { name })}</h3>
                  {priced && (
                    <>
                      {priced.bought.length > 0 && <p>{formatMessage(t.journalBought, { items: priced.bought.map(lineText).join(', ') })}</p>}
                      {priced.papers.length > 0 && <p>{formatMessage(t.papers.line, { items: priced.papers.map(({ id }) => (props.titleOf(id) ? formatMessage(t.papers.named, { title: props.titleOf(id) ?? '' }) : t.papers.one)).join(', ') })}</p>}
                      {priced.sold.length > 0 && <p>{formatMessage(t.journalSold, { items: priced.sold.map(lineText).join(', ') })}</p>}
                      {priced.repaired.length > 0 && (
                        <p>
                          {formatMessage(t.journalRepaired, {
                            items: priced.repaired.map((line) => formatMessage(t.repairAsked, { count: line.quantity, item: context.itemLabel(line.ref), from: stageText(line.from), target: stageText(line.target) })).join(', '),
                          })}
                        </p>
                      )}
                    </>
                  )}
                  {rolls.length > 0 && <p className="text-2xs text-fg-secondary">{formatMessage(t.decisions.rolls, { rolls: rolls.map(rollText).join('; ') })}</p>}
                  <p className="text-2xs text-fg-secondary">{new Date(request.createdAt).toLocaleString(props.lang, { dateStyle: 'medium', timeStyle: 'short' })}</p>
                </div>
                {priced && (
                  <p className="text-end">
                    <span className="block text-2xs text-fg-secondary">{priced.total >= 0 ? t.decisions.pays : t.decisions.gets}</span>
                    <span className="realm-shop-price">{price(Math.abs(priced.total))}</span>
                  </p>
                )}
              </div>
              {request.unchecked && <p className="text-xs text-warning">{hintOf(request)}</p>}
              {request.decidesRepairs &&
                priced?.repaired.map((line, index) => (
                  <SelectField
                    key={`${line.ref}@${line.from ?? ''}`}
                    label={formatMessage(t.decisions.result, { item: context.itemLabel(line.ref) })}
                    value={chosen(request)[index]}
                    onChange={(value) =>
                      setResults((current) => {
                        const next = [...chosen(request)];
                        next[index] = value;
                        return { ...current, [request.distributionId]: next };
                      })
                    }
                    options={choices(line).map((id) => ({ value: id, label: stageText(id) }))}
                  />
                ))}
              {priced && priced.problems.length > 0 && <p className="text-xs text-danger">{t.reasons[priced.problems[0]]}</p>}
              <NameHint state={state} dictionary={dictionary} />
              <div className="flex flex-wrap items-center justify-end gap-x-4 gap-y-2">
                <Button variant="danger" size="sm" disabled={busy !== null || (state === 'unread' && playersUnread() !== null)} onClick={() => void decide(request, false)}>
                  {t.decisions.decline}
                </Button>
                {!CLOSED.includes(request.unchecked) && (
                  <AcceptButton
                    state={state}
                    label={formatMessage(t.decisions.approve, { name })}
                    variant={request === main ? 'primary' : 'ghost'}
                    busy={busy === request.distributionId}
                    disabled={busy !== null}
                    onAccept={() => void decide(request, true)}
                    dictionary={dictionary}
                  />
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
