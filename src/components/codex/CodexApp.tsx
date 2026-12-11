/**
 * The codex (wiki plan, phase P3): the campaign's encrypted wiki. Entries
 * are campaign content of kind 'wiki', decrypted in the browser; the views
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
import { useRealtime } from '../../lib/realtime/useRealtime';
import { formatMessage } from '../../lib/ui/format';
import { buildWikiGraph } from '../../lib/wiki/graph';
import { loadWiki, type OpenWikiItem } from '../../lib/wiki/store';
import CodexEditor from './CodexEditor';
import CodexEntry from './CodexEntry';
import CodexHome from './CodexHome';
import { parseRoute, routeQuery, type CodexRoute } from './shared';

interface CodexAppProps {
  lang: Locale;
  userId: string;
  campaignId: string;
  isDm: boolean;
}

const LIVE_TABLES = ['campaign_content'] as const;

function Codex({ identity, dictionary, ...props }: CodexAppProps & { identity: Identity; dictionary: TranslationDictionary }) {
  const t = dictionary.codex;
  const [keys, setKeys] = useState<CampaignKeys | null>(null);
  const [items, setItems] = useState<OpenWikiItem[] | null>(null);
  const [unreadable, setUnreadable] = useState(0);
  const [failed, setFailed] = useState(false);
  const [route, setRoute] = useState<CodexRoute>(() => parseRoute(window.location.search));

  const reload = useCallback(async () => {
    try {
      const campaignKeys = await ensureCampaignKeys(props.campaignId, identity);
      const result = await loadWiki(props.campaignId, campaignKeys, identity);
      setKeys(campaignKeys);
      setItems(result.items);
      setUnreadable(result.unreadable);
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

  const common = { t, graph, isDm: props.isDm, navigate, openHref };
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
          onSaved={reload}
        />
      ) : (
        <Alert tone="warning">{t.entry.notFound}</Alert>
      );
  } else if (route.page === 'entry') {
    page = <CodexEntry key={route.code} {...common} lang={props.lang} code={route.code} />;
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
