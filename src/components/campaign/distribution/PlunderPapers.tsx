/**
 * Papers of a plundered shop in the distribution wizard (plan
 * 20261221_plan_next_stage/07): each one goes to one chest or one character,
 * or stays. The page before hands over only their ids; what they are is read
 * here. Loaded only for a shop with papers.
 */
import { useEffect, useMemo, useState } from 'react';
import Alert from '../../base/Alert';
import SelectField from '../../base/SelectField';
import PaperLine from '../../character/trades/PaperLine';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/documents';
import '../../../i18n/parts/players';
import { ensureCampaignKeys } from '../../../lib/campaign/keys';
import type { Identity } from '../../../lib/crypto/identity';
import { judgeShelf, loadPaperStore } from '../../../lib/documents/shopPapers';
import { receiversOf } from '../../../lib/documents/pass';
import { loadShops } from '../../../lib/shops';
import { shelfPapers, type ShelfPaper } from '../../../lib/shops/shop';
import { formatMessage } from '../../../lib/ui/format';
import type { WikiRecipients } from '../../../lib/wiki/store';

export interface PaperTarget {
  /** `c:<character>` or `p:<party>` */
  value: string;
  label: string;
}

/** Leaves a paper in the shop */
const STAYS = 'stay';

interface PlunderPapersProps {
  campaignId: string;
  identity: Identity;
  shopId: string;
  paperIds: readonly string[];
  /** Those chosen as recipients first */
  targets: readonly PaperTarget[];
  /** Target of each paper by its id, '' while undecided */
  chosen: Readonly<Record<string, string>>;
  /** Null in the summary, which only names where they go */
  onChoose: ((next: Record<string, string>) => void) | null;
  dictionary: TranslationDictionary;
}

interface Loaded {
  papers: (ShelfPaper & { title: string })[];
  recipients: WikiRecipients;
}

export default function PlunderPapers({ campaignId, identity, shopId, paperIds, targets, chosen, onChoose, dictionary }: PlunderPapersProps) {
  const t = dictionary.distribution.papers;
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    const stay = (ids: readonly string[]) => ids.length > 0 && onChoose?.(Object.fromEntries(ids.map((id) => [id, STAYS])));
    (async () => {
      const keys = await ensureCampaignKeys(campaignId, identity);
      const [shops, store] = await Promise.all([loadShops(campaignId, keys, identity), loadPaperStore(campaignId, keys, identity)]);
      const shop = shops.find((entry) => entry.id === shopId);
      const papers = shelfPapers(shop?.payload ?? {}, shop?.secret?.payload ?? {}).flatMap((paper) => {
        if (!paperIds.includes(paper.id)) return [];
        const found = judgeShelf(paper, store);
        const document = store.documents.find((entry) => entry.id === paper.documentId);
        const title = document?.inside.state === 'open' ? document.inside.row.payload.title : '';
        return found.state === 'gone' || found.state === 'waiting' ? [] : [{ ...paper, title, ...(found.state === 'changed' ? { look: found.look } : {}) }];
      });
      return { papers, recipients: store.recipients };
    })().then(
      (next) => {
        if (!active) return;
        setLoaded(next);
        // Nobody has to decide about what isn't there
        stay(paperIds.filter((id) => !next.papers.some((paper) => paper.id === id)));
      },
      (err: unknown) => {
        console.error('[distribution] Loading the papers of a shop failed:', err instanceof Error ? err.name : 'unknown');
        if (!active) return;
        setFailed(true);
        stay(paperIds);
      },
    );
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per step: what was chosen meanwhile stays
  }, [campaignId, identity, shopId]);

  const [open, closed] = useMemo(() => {
    const ready = (target: PaperTarget) => Boolean(loaded && receiversOf(target.value, loaded.recipients)?.length);
    return [targets.filter(ready), targets.filter((target) => !ready(target))];
  }, [targets, loaded]);

  if (failed) return <Alert tone="info">{t.loadFailed}</Alert>;
  if (!loaded) return <p className="text-xs text-fg-muted">{dictionary.documents.loading}</p>;
  const missing = paperIds.length - loaded.papers.length;
  const labelOf = (value: string | undefined) => targets.find((target) => target.value === value)?.label ?? t.stay;
  return (
    <section className="space-y-2" aria-labelledby="plunder-papers">
      <h3 id="plunder-papers" className="font-serif text-xl font-semibold text-heading">
        {t.heading}
      </h3>
      {onChoose && <p className="text-xs text-fg-secondary">{t.hint}</p>}
      {onChoose ? (
        <ul className="realm-surface realm-list-rule">
          {loaded.papers.map((paper) => (
            <PaperLine key={paper.id} look={paper.look} title={paper.title} dictionary={dictionary}>
              <SelectField
                hideLabel
                className="w-full sm:w-60"
                label={formatMessage(t.to, { title: paper.title })}
                value={chosen[paper.id] ?? ''}
                onChange={(to) => onChoose({ [paper.id]: to })}
                options={[...(chosen[paper.id] ? [] : [{ value: '', label: t.choose }]), ...open, { value: STAYS, label: t.stay }]}
              />
            </PaperLine>
          ))}
        </ul>
      ) : (
        <ul className="space-y-1 text-xs text-fg-secondary">
          {loaded.papers.map((paper) => (
            <li key={paper.id}>{formatMessage(t.goes, { title: paper.title, target: labelOf(chosen[paper.id]) })}</li>
          ))}
        </ul>
      )}
      {missing > 0 && <p className="text-2xs text-warning">{formatMessage(t.someGone, { count: missing })}</p>}
      {onChoose && closed.length > 0 && <p className="text-2xs text-fg-muted">{formatMessage(t.noKey, { names: new Intl.ListFormat(document.documentElement.lang || 'en').format(closed.map((target) => target.label)) })}</p>}
    </section>
  );
}
