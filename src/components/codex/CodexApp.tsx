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

const LIVE_TABLES = ['campaign_content'] as const;

function Codex({ identity, dictionary, ...props }: CodexAppProps & { identity: Identity; dictionary: TranslationDictionary }) {
  const t = dictionary.codex;
  const [keys, setKeys] = useState<CampaignKeys | null>(null);
  const [items, setItems] = useState<OpenWikiItem[] | null>(null);
  const [unreadable, setUnreadable] = useState(0);
  const [fragmentIds, setFragmentIds] = useState<Set<string>>(new Set());
  const [audiences, setAudiences] = useState<AudienceOptions>({ parties: [], characters: [] });
  const [failed, setFailed] = useState(false);
  const [route, setRoute] = useState<CodexRoute>(() => parseRoute(window.location.search));

  const reload = useCallback(async () => {
    try {
      const campaignKeys = await ensureCampaignKeys(props.campaignId, identity);
      const result = await loadWiki(props.campaignId, campaignKeys, identity);
      setKeys(campaignKeys);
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

  // DM roles choose audiences by name: parties and characters of the campaign
  useEffect(() => {
    if (!props.isDm || !keys) return;
    let active = true;
    const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, props.lang);
    void Promise.all([
      loadParties(props.campaignId, keys, identity, (text) => localize(text, props.lang, ['en'])).catch(() => []),
      characterNames(props.campaignId, props.records, identity).catch(() => new Map<string, string>()),
    ]).then(([parties, characters]) => {
      if (!active) return;
      setAudiences({
        parties: parties.map((party) => ({ id: party.id, name: localize(party.name, props.lang, ['en']) })).sort(byName),
        characters: [...characters].map(([id, name]) => ({ id, name })).sort(byName),
      });
    });
    return () => {
      active = false;
    };
  }, [props.isDm, props.campaignId, props.records, props.lang, keys, identity]);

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
  if (route.page === 'edit') {
    const current = route.code ? (items.find((item) => item.code === route.code) ?? null) : null;
    page =
      props.isDm && (route.code === null || current) ? (
        <CodexEditor
          key={route.code ?? 'new'}
          {...common}
          dictionary={dictionary}
          campaignId={props.campaignId}
          keys={keys}
          identity={identity}
          current={current}
          reserved={fragmentIds}
          onSaved={reload}
        />
      ) : (
        <Alert tone="warning">{t.entry.notFound}</Alert>
      );
  } else if (route.page === 'entry') {
    const shown = items.find((item) => item.code === route.code);
    page = <CodexEntry key={route.code} {...common} lang={props.lang} code={route.code} moved={shown?.moved.length ?? 0} />;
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
