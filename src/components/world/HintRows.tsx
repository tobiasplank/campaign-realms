/**
 * What of an entry or article is not linked yet, for DM roles (places and
 * organizations, stage 3): a quiet line with what to do about it. At the entry,
 * at the article, and all of them in one place.
 */
import { Fragment, useState, type ReactNode } from 'react';
import Button from '../base/Button';
import Dialog from '../base/Dialog';
import Icon, { type IconName } from '../base/Icon';
import { saveProblem } from './saveProblem';
import { WorldChoice } from './WorldPicker';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/base';
import '../../i18n/parts/codex';
import '../../i18n/parts/world';
import '../../i18n/parts/worldPairs';
import type { CampaignKeys } from '../../lib/campaign/keys';
import type { Identity } from '../../lib/crypto/identity';
import { formatMessage } from '../../lib/ui/format';
import { showToast } from '../../lib/ui/toast';
import { collected, type Clash, type WorldHint } from '../../lib/world/hints';
import type { WorldGraph } from '../../lib/world';
import { connect, enterAgain, keepApart, linkBoth, putAway, settleChoice, settleClash } from '../../lib/world/pairs';
import '../../styles/campaign.css';

export interface HintContext {
  campaignId: string;
  keys: CampaignKeys;
  identity: Identity;
  dictionary: TranslationDictionary;
  graph: WorldGraph;
  /** After something was decided: both pages are up to date again */
  onSettled: () => Promise<void>;
}

const SIGNS: Record<WorldHint['kind'], IconName> = { place: 'map-pin', group: 'flag', name: 'link', clash: 'link', left: 'link', choice: 'link' };

const titleOf = (hint: WorldHint): string => ('article' in hint ? hint.article : hint.node).payload.title;

function clashWords({ what, said, counts, ranks }: Clash, { graph, dictionary }: HintContext): string {
  const t = dictionary.worldPairs.clash;
  const name = (id: string) => graph.byId.get(id)?.payload.title ?? dictionary.world.unknown;
  if (what === 'rank' && ranks) return formatMessage(t.rank, { said: name(said), rank: ranks[0], counts: ranks[1] });
  if (what === 'member') return formatMessage(t.member, { said: name(said) });
  const [both, only] = what === 'above' ? [t.above, t.aboveOnly] : [t.place, t.placeOnly];
  return counts ? formatMessage(both, { said: name(said), counts: name(counts) }) : formatMessage(only, { said: name(said) });
}

function HintRow({ hint, named, context, onOpen }: { hint: WorldHint; named: boolean; context: HintContext; onOpen?: (() => void) | null }) {
  const { campaignId, keys, identity, dictionary, graph } = context;
  const t = dictionary.worldPairs;
  const [busy, setBusy] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const name = titleOf(hint);
  const run = (work: () => Promise<unknown>) => async () => {
    setBusy(true);
    try {
      await work();
      await context.onSettled();
    } catch (err) {
      console.error('[world] Answering a hint failed:', err);
      showToast(saveProblem(err, dictionary, t.failed), 'danger');
    } finally {
      setBusy(false);
      setChoosing(false);
    }
  };
  const action = (label: string, work: () => Promise<unknown>, spoken?: string) => (
    <Button variant="ghost" size="sm" disabled={busy} aria-label={spoken} onClick={() => void run(work)()}>
      {label}
    </Button>
  );
  const away = (kind: 'place' | 'group' | 'left') => action(t.away, () => putAway(campaignId, kind, hint.id, keys, identity), formatMessage(t.awayName, { name }));

  let about: ReactNode;
  let actions: ReactNode;
  let taken: readonly string[] = [];
  if (hint.kind === 'place' || hint.kind === 'group') {
    about = hint.kind === 'place' ? t.noPlace : t.noGroup;
    taken = [hint.node.id];
    actions = (
      <>
        <Button variant="ghost" size="sm" disabled={busy} aria-expanded={choosing} aria-label={formatMessage(t.linkTo, { name })} onClick={() => setChoosing(!choosing)}>
          {t.link}
        </Button>
        {away(hint.kind)}
      </>
    );
  } else if (hint.kind === 'name') {
    about = t.sameName;
    actions = (
      <>
        {action(t.link, () => linkBoth(campaignId, hint, keys, identity), formatMessage(t.linkTo, { name }))}
        {action(t.twoThings, () => keepApart(campaignId, hint, keys, identity))}
      </>
    );
  } else if (hint.kind === 'clash') {
    const { clashes } = hint;
    // What only few readers know would become known to more with it, or stays with the DMs
    const opens = hint.node.visibility === 'party' && hint.article.visibility !== 'party' && clashes.some(({ what }) => what !== 'member');
    about = (
      <>
        {clashes.map((clash) => (
          <span key={`${clash.what}-${clash.said}`} className="block">
            {clashWords(clash, context)}
          </span>
        ))}
        {opens && <span className="block">{t.takeOverOpen}</span>}
        {clashes.some(({ what }) => what === 'member') && <span className="block">{t.takeOverSecret}</span>}
      </>
    );
    actions = (
      <>
        {action(t.takeOver, () => settleClash(campaignId, hint, 'article', keys, identity))}
        {action(t.keep, () => settleClash(campaignId, hint, 'entry', keys, identity))}
      </>
    );
  } else if (hint.kind === 'choice') {
    const { slot, options, node, article } = hint;
    const opens = node.visibility === 'party' && article.visibility !== 'party';
    const counts = slot === 'place' ? node.payload.parentId : slot === 'above' ? node.ties?.partOf : null;
    about = (
      <>
        {formatMessage(t.choice[slot], { rank: article.payload.rank ?? '' })}
        {slot !== 'rank' && <span className="block">{t.choice.rest}</span>}
        {opens && <span className="block">{t.takeOverOpen}</span>}
      </>
    );
    actions = (
      <>
        {options
          .filter((id) => id !== counts)
          .map((id) => (
            <Fragment key={id}>{action(graph.byId.get(id)?.payload.title ?? dictionary.world.unknown, () => settleChoice(campaignId, hint, id, keys, identity))}</Fragment>
          ))}
        {action(counts ? formatMessage(t.choice.stay, { counts: graph.byId.get(counts)?.payload.title ?? dictionary.world.unknown }) : t.keep, () => putAway(campaignId, 'choice', hint.id, keys, identity))}
      </>
    );
  } else {
    about = t.left;
    actions = (
      <>
        {action(t.enter, () => enterAgain(campaignId, hint.id, keys, identity))}
        {away('left')}
      </>
    );
  }
  return (
    <li className="py-2 px-4" aria-busy={busy || undefined}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Icon name={SIGNS[hint.kind]} className="shrink-0 text-fg-secondary" />
        <span className="min-w-0 flex-1 basis-48 break-words text-sm">
          {named &&
            (onOpen ? (
              <button type="button" className="realm-details-link -ml-1 font-semibold" aria-label={formatMessage(t.open, { name })} onClick={onOpen}>
                {name}
              </button>
            ) : (
              <b>{name}</b>
            ))}
          <span className="block text-fg-secondary">{about}</span>
        </span>
        <span className="-ml-2 flex flex-wrap items-center gap-x-1">{actions}</span>
      </div>
      {choosing && (hint.kind === 'place' || hint.kind === 'group') && (
        <div className="pt-2">
          <WorldChoice graph={graph} value={null} taken={taken} kind={hint.kind} labels={dictionary.world} types={dictionary.codex.types} onChange={(id) => (id ? void run(() => connect(campaignId, hint, id, keys, identity))() : setChoosing(false))} />
        </div>
      )}
    </li>
  );
}

interface HintRowsProps extends HintContext {
  hints: readonly WorldHint[];
  /** Everything at once, behind a button, with the way to each; without it the rows stand where they are about */
  wayTo?: (hint: WorldHint) => (() => void) | null;
}

export default function HintRows({ hints, wayTo, ...context }: HintRowsProps) {
  const t = context.dictionary.worldPairs;
  const [open, setOpen] = useState(false);
  const shown = wayTo ? collected(hints) : hints;
  if (shown.length === 0 && !open) return null;
  const rows = shown.length > 0 && (
    <ul className="realm-surface realm-list-rule" aria-label={t.title}>
      {shown.map((hint) => (
        <HintRow key={`${hint.kind}-${hint.id}`} hint={hint} named={wayTo !== undefined} context={context} onOpen={wayTo?.(hint)} />
      ))}
    </ul>
  );
  if (!wayTo) return rows;
  return (
    <>
      <Button variant="ghost" icon="link" className="-ml-2 justify-self-start text-left" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        {formatMessage(t.count, { count: shown.length })}
      </Button>
      {open && (
        <Dialog open title={t.title} onClose={() => setOpen(false)} closeLabel={context.dictionary.ui.close}>
          <div className="min-h-40 space-y-3 pb-3">
            <p className="text-2xs text-fg-secondary">{shown.length > 0 ? t.intro : t.none}</p>
            {rows}
          </div>
        </Dialog>
      )}
    </>
  );
}
