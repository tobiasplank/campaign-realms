/**
 * Orders of one shop waiting for a DM role (audit WP-05, F-A9b-2): the
 * automat leaves haggled orders alone because the roll comes from the
 * customer's browser, and orders it can't check (no derivable sheet, or
 * entries that can't be read, after a change of the DM key). The DM checks them and books (after the same checks as the
 * automat) or declines. At a smith whose outcome a DM role decides (Q3),
 * the DM chooses the stage each repair reaches.
 */
import { useCallback, useEffect, useState } from 'react';
import Button from '../base/Button';
import SelectField from '../base/SelectField';
import { AcceptButton, NameHint } from '../campaign/workspace/AcceptButton';
import Tag from '../base/Tag';
import type { Identity } from '../../lib/crypto/identity';
import { decideShopOrder, loadDecisionRequests, type DecisionRequest, type OpenShop } from '../../lib/shops';
import type { RepairRecord, TradeLine } from '../../lib/shops/shop';
import { repairTargets } from '../../lib/shops/order';
import type { NameState } from '../../lib/campaign/nameState';
import { playersUnread } from '../../lib/campaign/playersUnread';
import { defaultStage } from '../../lib/items/conditions';
import { useRealtime } from '../../lib/realtime/useRealtime';
import { formatMessage } from '../../lib/ui/format';
import { showToast } from '../../lib/ui/toast';
import { priceLabel, stageLabel, type ShopContext, type ShopLabels } from './ShopsApp';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/base';

interface ShopDecisionsProps {
  shop: OpenShop;
  t: ShopLabels;
  dictionary: TranslationDictionary;
  lang: string;
  context: ShopContext;
  campaignId: string;
  identity: Identity;
  characterName: (id: string) => string;
  /** Title of a paper on the shelf */
  titleOf: (paperId: string) => string | undefined;
  /** What is known about the character: only then the DM knows whose order it is */
  nameState: (id: string) => NameState;
  onChanged: () => Promise<void>;
}

/** What can't be priced can only wait or be declined */
const CLOSED: readonly DecisionRequest['unchecked'][] = ['order', 'shop', 'rules', 'papers'];

const LIVE_TABLES = ['campaign_inventory_entries'] as const;

export default function ShopDecisions(props: ShopDecisionsProps) {
  const { shop, t, context } = props;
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

  const price = (copper: number) => priceLabel(copper, context, props.dictionary, props.lang);
  const lineText = (line: TradeLine) => {
    const stage = stageLabel(context, props.dictionary, line.condition);
    const name = line.stockId ? (shop.payload.stock.find((entry) => entry.id === line.stockId)?.name ?? context.itemLabel(line.ref)) : context.itemLabel(line.ref);
    return `${line.quantity} x ${name}${stage ? ` (${stage})` : ''}`;
  };

  const fallback = defaultStage(context.stages);
  const stageText = (id: string | undefined) => stageLabel(context, props.dictionary, id ?? fallback?.id) ?? '';
  // The smith may also fail: the stage the item came in at is a choice too
  const choices = (line: RepairRecord) => [...repairTargets(shop.payload, context.infoOf(line.ref), context.stages, line.from).map((stage) => stage.id), line.from ?? fallback?.id ?? ''];
  const chosen = (request: DecisionRequest) => (request.priced?.repaired ?? []).map((line, index) => results[request.distributionId]?.[index] ?? line.target);

  const hintOf = ({ unchecked, outlook }: DecisionRequest) =>
    unchecked === 'papers' ? t.papers.waiting : unchecked === 'holdings' || unchecked === 'order' ? t.decisions.unread[unchecked][outlook] : unchecked === 'shop' || unchecked === 'rules' ? t.decisions.unread[unchecked] : t.decisions.unchecked;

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

  return (
    <section className="space-y-3 border-t border-line-subtle pt-4" aria-labelledby={`decisions-${shop.id}`}>
      <h3 id={`decisions-${shop.id}`} className="font-serif text-base font-bold text-heading">
        {t.decisions.title}
      </h3>
      <p className="text-xs text-fg-muted">{t.decisions.intro}</p>
      <ul className="space-y-2">
        {requests.map((request) => (
          <li key={request.distributionId} className="space-y-1 rounded-md border border-line-subtle bg-surface-sunken p-3 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-medium text-heading">{props.characterName(request.characterId)}</span>
              <span className="flex items-center gap-2 text-2xs text-fg-muted">
                {new Date(request.createdAt).toLocaleString(props.lang)}
                <Tag variant="warning">{t.decisions.waiting}</Tag>
              </span>
            </div>
            {Object.keys(request.haggle).length > 0 && <p className="text-xs text-fg-secondary">{formatMessage(t.decisions.rolls, { rolls: Object.values(request.haggle).join(', ') })}</p>}
            {request.unchecked && <p className="text-xs text-warning">{hintOf(request)}</p>}
            {request.priced && (
              <>
                {request.priced.bought.length > 0 && <p className="text-xs text-fg-secondary">{formatMessage(t.journalBought, { items: request.priced.bought.map(lineText).join(', ') })}</p>}
                {request.priced.papers.length > 0 && <p className="text-xs text-fg-secondary">{formatMessage(t.papers.line, { items: request.priced.papers.map(({ id }) => (props.titleOf(id) ? formatMessage(t.papers.named, { title: props.titleOf(id) ?? '' }) : t.papers.one)).join(', ') })}</p>}
                {request.priced.sold.length > 0 && <p className="text-xs text-fg-secondary">{formatMessage(t.journalSold, { items: request.priced.sold.map(lineText).join(', ') })}</p>}
                {request.priced.repaired.length > 0 && (
                  <p className="text-xs text-fg-secondary">
                    {formatMessage(t.journalRepaired, {
                      items: request.priced.repaired.map((line) => formatMessage(t.repairAsked, { count: line.quantity, item: context.itemLabel(line.ref), from: stageText(line.from), target: stageText(line.target) })).join(', '),
                    })}
                  </p>
                )}
                {request.decidesRepairs &&
                  request.priced.repaired.map((line, index) => (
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
                <p className="text-xs text-fg">
                  {request.priced.total >= 0 ? formatMessage(t.journalPaid, { amount: price(request.priced.total) }) : formatMessage(t.journalReceived, { amount: price(-request.priced.total) })}
                </p>
                {request.priced.problems.length > 0 && <p className="text-2xs text-danger">{t.reasons[request.priced.problems[0]]}</p>}
              </>
            )}
            <NameHint state={props.nameState(request.characterId)} dictionary={props.dictionary} />
            <div className="flex flex-wrap gap-2 pt-1">
              {!CLOSED.includes(request.unchecked) && (
                <AcceptButton state={props.nameState(request.characterId)} label={t.decisions.approve} busy={busy === request.distributionId} disabled={busy !== null} onAccept={() => void decide(request, true)} dictionary={props.dictionary} />
              )}
              <Button variant="ghost" size="sm" icon="close" disabled={busy !== null || (props.nameState(request.characterId) === 'unread' && playersUnread() !== null)} onClick={() => void decide(request, false)}>
                {t.decisions.decline}
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
