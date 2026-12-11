/**
 * The codex (wiki plan, phases P3 and P4): the campaign's encrypted wiki.
 * Entries are campaign content of kind 'wiki', their secret passages rows of
 * kind 'wiki_fragment'; both are decrypted in the browser, and the views
 * (list, geography, organization, relations) are built from what the reader
 * can open. Routing stays inside the island: ?entry=<code>, ?edit=<code|new>
 * and ?view=<view>.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import Alert from '../base/Alert';
import Icon from '../base/Icon';
import IdentityGate from '../identity/IdentityGate';
import { getTranslations, type Locale } from '../../i18n';
import type { TranslationDictionary } from '../../i18n/en';
import type { Identity } from '../../lib/crypto/identity';
import { ensureCampaignKeys, type CampaignKeys } from '../../lib/campaign/keys';
import { characterNames } from '../../lib/campaign/characterCards';
import { loadParties } from '../../lib/campaign/parties';
import type { CampaignCharacterRecord } from '../../lib/characters/wire';
import { localize } from '../../lib/srd/content';
import { audienceLabel } from '../../lib/wiki/audience';
import { useRealtime } from '../../lib/realtime/useRealtime';
import { formatMessage } from '../../lib/ui/format';
import { buildWikiGraph } from '../../lib/wiki/graph';
import { loadWiki, type OpenWikiItem } from '../../lib/wiki/store';
import type { AudienceOptions } from './AudiencePicker';
import CodexEditor from './CodexEditor';
import CodexTextEdit from './CodexTextEdit';
import WikiComments from './WikiComments';
import { commentsOf, type OpenWikiComment } from '../../lib/wiki/comments';
import { editorsOf, fetchWikiEditors, type WikiEditors } from '../../lib/wiki/editors';
import { fetchUnlockRecipients } from '../../lib/campaignContent/unlocks';
import CodexEntry from './CodexEntry';
import CodexHome from './CodexHome';
import { parseRoute, routeQuery, type CodexRoute, type SecretView } from './shared';

interface CodexAppProps {
  lang: Locale;
  userId: string;
  campaignId: string;
  isDm: boolean;
  /** Characters of the campaign (names for audiences, DM roles) */
  records: CampaignCharacterRecord[];
}

const LIVE_TABLES = ['campaign_content', 'wiki_editors', 'campaign_party_members'] as const;

function Codex({ identity, dictionary, ...props }: CodexAppProps & { identity: Identity; dictionary: TranslationDictionary }) {
  const t = dictionary.codex;
  const [keys, setKeys] = useState<CampaignKeys | null>(null);
  const [items, setItems] = useState<OpenWikiItem[] | null>(null);
  const [unreadable, setUnreadable] = useState(0);
  const [fragmentIds, setFragmentIds] = useState<Set<string>>(new Set());
  const [comments, setComments] = useState<OpenWikiComment[]>([]);
  const [editors, setEditors] = useState<WikiEditors>({ editors: [], editable: [] });
  /** Parties the reader may address a comment to */
  const [commentParties, setCommentParties] = useState<string[]>([]);
  const [audiences, setAudiences] = useState<AudienceOptions>({ parties: [], characters: [] });
  const [failed, setFailed] = useState(false);
  const [route, setRoute] = useState<CodexRoute>(() => parseRoute(window.location.search));

  const reload = useCallback(async () => {
    try {
      const campaignKeys = await ensureCampaignKeys(props.campaignId, identity);
      const [result, rights] = await Promise.all([loadWiki(props.campaignId, campaignKeys, identity), fetchWikiEditors(props.campaignId).catch(() => null)]);
      setKeys(campaignKeys);
      setComments(result.comments);
      if (rights) setEditors(rights);
      setItems(result.items);
      setUnreadable(result.unreadable);
      setFragmentIds(result.fragmentIds);
      setFailed(false);
    } catch (err) {
      console.error('[codex] Loading the codex failed:', err);
      setFailed(true);
    }
  }, [props.campaignId, identity]);

  useEffect(() => {
    void reload();
  }, [reload]);
  useRealtime(props.campaignId, LIVE_TABLES, () => void reload());

  // Names of parties for everyone (comments); DM roles also choose audiences of characters
  useEffect(() => {
    if (!keys) return;
    let active = true;
    const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, props.lang);
    void Promise.all([
      loadParties(props.campaignId, keys, identity, (text) => localize(text, props.lang, ['en'])).catch(() => []),
      props.isDm ? characterNames(props.campaignId, props.records, identity).catch(() => new Map<string, string>()) : Promise.resolve(new Map<string, string>()),
      props.isDm ? Promise.resolve(null) : fetchUnlockRecipients(props.campaignId).catch(() => null),
    ]).then(([parties, characters, own]) => {
      if (!active) return;
      setAudiences({
        parties: parties.map((party) => ({ id: party.id, name: localize(party.name, props.lang, ['en']) })).sort(byName),
        characters: [...characters].map(([id, name]) => ({ id, name })).sort(byName),
      });
      setCommentParties(props.isDm ? parties.map((party) => party.id) : [...new Set((own?.memberships ?? []).map((row) => row.partyId))]);
    });
    return () => {
      active = false;
    };
  }, [props.isDm, props.campaignId, props.records, props.lang, keys, identity, items]);

  const secretView: SecretView = useMemo(() => {
    const names = { parties: new Map(audiences.parties.map((party) => [party.id, party.name])), characters: new Map(audiences.characters.map((character) => [character.id, character.name])) };
    const labelOf = (audience: string) => audienceLabel(audience, names, { dmOnly: t.audience.dmOnly, unknown: t.audience.unknown });
    return {
      options: audiences,
      labelOf,
      title: props.isDm ? (audience: string) => formatMessage(t.secrets.visibleTo, { names: labelOf(audience) }) : () => t.secrets.shared,
      veilLabel: t.secrets.veilLabel,
    };
  }, [audiences, props.isDm, t]);

  useEffect(() => {
    const onPop = () => setRoute(parseRoute(window.location.search));
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const navigate = useCallback((next: CodexRoute, replace = false) => {
    const url = `${window.location.pathname}${routeQuery(next)}`;
    if (replace) window.history.replaceState(null, '', url);
    else window.history.pushState(null, '', url);
    setRoute(next);
    window.scrollTo({ top: 0 });
  }, []);

  /** Links inside the codex are handled without a page load */
  const openHref = useCallback((href: string) => navigate(parseRoute(new URL(href, window.location.href).search)), [navigate]);

  const graph = useMemo(() => buildWikiGraph(items ?? [], props.lang), [items, props.lang]);

  if (failed && !items) return <Alert tone="danger">{t.failed}</Alert>;
  if (!items || !keys) {
    return (
      <div className="flex items-center gap-3 py-12 text-sm text-fg-muted" role="status">
        <Icon name="loader" className="animate-spin" />
        {t.loading}
      </div>
    );
  }

  const common = { t, graph, isDm: props.isDm, navigate, openHref, secretView };
  let page;
  const partyNames = new Map(audiences.parties.map((party) => [party.id, party.name]));
  if (route.page === 'edit') {
    const current = route.code ? (items.find((item) => item.code === route.code) ?? null) : null;
    page =
      !props.isDm && current && editors.editable.includes(current.id) ? (
        <CodexTextEdit key={current.code} t={t} dictionary={dictionary} graph={graph} campaignId={props.campaignId} keys={keys} identity={identity} item={current} navigate={navigate} onSaved={reload} />
      ) : props.isDm && (route.code === null || current) ? (
        <CodexEditor
          key={route.code ?? 'new'}
          {...common}
          dictionary={dictionary}
          campaignId={props.campaignId}
          keys={keys}
          identity={identity}
          current={current}
          reserved={fragmentIds}
          editors={current ? editorsOf(editors.editors, current.id) : { parties: [], characters: [] }}
          comments={current ? commentsOf(comments, current.id) : []}
          onSaved={reload}
        />
      ) : (
        <Alert tone="warning">{t.entry.notFound}</Alert>
      );
  } else if (route.page === 'entry') {
    const shown = items.find((item) => item.code === route.code);
    page = (
      <CodexEntry
        key={route.code}
        {...common}
        lang={props.lang}
        code={route.code}
        moved={shown?.moved.length ?? 0}
        canEdit={props.isDm || (shown ? editors.editable.includes(shown.id) : false)}
        comments={
          shown && (
            <WikiComments
              t={t}
              lang={props.lang}
              campaignId={props.campaignId}
              entryId={shown.id}
              keys={keys}
              identity={identity}
              isDm={props.isDm}
              comments={commentsOf(comments, shown.id)}
              parties={audiences.parties.filter((party) => commentParties.includes(party.id))}
              partyNames={partyNames}
              onChanged={reload}
            />
          )
        }
      />
    );
  } else {
    page = <CodexHome {...common} dictionary={dictionary} view={route.view} />;
  }

  return (
    <div className="space-y-4">
      {unreadable > 0 && <Alert tone="warning">{formatMessage(t.unreadable, { count: unreadable })}</Alert>}
      {page}
    </div>
  );
}

export default function CodexApp(props: CodexAppProps) {
  const dictionary = getTranslations(props.lang);
  return (
    <IdentityGate userId={props.userId} labels={dictionary.identity}>
      {(identity) => <Codex {...props} identity={identity} dictionary={dictionary} />}
    </IdentityGate>
  );
}
