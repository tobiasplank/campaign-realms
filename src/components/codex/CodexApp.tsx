/**
 * The codex (wiki plan, phases P3 and P4): the campaign's encrypted wiki.
 * Entries are campaign content of kind 'wiki', their secret passages rows of
 * kind 'wiki_fragment'; both are decrypted in the browser, and the views
 * (list, geography, organization, relations) are built from what the reader
 * can open. Routing stays inside the island: ?entry=<code>, ?edit=<code|new>
 * and ?view=<view>.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { later } from '../base/Later';
import Alert from '../base/Alert';
import Icon from '../base/Icon';
import IdentityGate from '../identity/IdentityGate';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/codex';
import '../../i18n/parts/identity';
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
import { deleteWikiEntry, fetchWikiRecipients, loadWiki, saveWikiEntry, type OpenWikiItem } from '../../lib/wiki/store';
import type { EntryActions } from './EntryMenu';
import { showToast } from '../../lib/ui/toast';
import type { AudienceOptions } from './AudiencePicker';
import WikiComments from './WikiComments';
import { commentsOf, type OpenWikiComment } from '../../lib/wiki/comments';
import { editorsOf, fetchWikiEditors, type WikiEditors } from '../../lib/wiki/editors';
import { fetchUnlockRecipients, type UnlockRecipientsResponse } from '../../lib/campaignContent/unlocks';
import { characterReach, knowledgeOf } from '../../lib/wiki/knowledge';
import { fetchWikiReads, markWikiRead, newWikiEntries } from '../../lib/wiki/reads';
import SelectField from '../base/SelectField';
import CodexEntry from './CodexEntry';
import CodexHome from './CodexHome';
import { parseRoute, routeQuery, type CodexRoute, type SecretView } from './shared';

// Loaded when they are shown (fix plan S8)
const CodexEditor = later(() => import('./CodexEditor'), { spinner: true });
const CodexTextEdit = later(() => import('./CodexTextEdit'), { spinner: true });

interface CodexAppProps {
  lang: Locale;
  userId: string;
  campaignId: string;
  isDm: boolean;
  /** Characters of the campaign: names for audiences (DM roles), the own ones for the knowledge view (players) */
  records: CampaignCharacterRecord[];
}

/** Knowledge view: everything the player's characters see together */
const ALL = 'all';

const LIVE_TABLES = ['campaign_content', 'wiki_editors', 'campaign_party_members'] as const;

function Codex({ identity, dictionary, ...props }: CodexAppProps & { identity: Identity; dictionary: TranslationDictionary }) {
  const t = dictionary.codex;
  const ownRecords = useMemo(() => props.records.filter((record) => record.owner.id === props.userId), [props.records, props.userId]);
  const [keys, setKeys] = useState<CampaignKeys | null>(null);
  const [items, setItems] = useState<OpenWikiItem[] | null>(null);
  const [unreadable, setUnreadable] = useState(0);
  const [fragmentIds, setFragmentIds] = useState<Set<string>>(new Set());
  const [comments, setComments] = useState<OpenWikiComment[]>([]);
  const [editors, setEditors] = useState<WikiEditors>({ editors: [], editable: [] });
  /** Parties the reader may address a comment to */
  const [commentParties, setCommentParties] = useState<string[]>([]);
  /** Party memberships of the player's parties (knowledge view) */
  const [memberships, setMemberships] = useState<UnlockRecipientsResponse['memberships']>([]);
  const [reads, setReads] = useState<Map<string, string>>(new Map());
  const [knowledge, setKnowledge] = useState<string>(() => window.localStorage.getItem(`codex-knowledge:${props.campaignId}`) ?? ALL);
  const [audiences, setAudiences] = useState<AudienceOptions>({ parties: [], characters: [] });
  const [failed, setFailed] = useState(false);
  const [route, setRoute] = useState<CodexRoute>(() => parseRoute(window.location.search));
  /** The entry in the open editor: it stays with what was typed when someone deletes the entry meanwhile */
  const editing = useRef<OpenWikiItem | null>(null);

  const reload = useCallback(async () => {
    try {
      const campaignKeys = await ensureCampaignKeys(props.campaignId, identity);
      const [result, rights, readState] = await Promise.all([
        loadWiki(props.campaignId, campaignKeys, identity),
        fetchWikiEditors(props.campaignId).catch(() => null),
        fetchWikiReads(props.campaignId).catch(() => null),
      ]);
      setKeys(campaignKeys);
      if (readState) setReads(readState);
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
      characterNames(props.campaignId, props.isDm ? props.records : ownRecords, identity).catch(() => new Map<string, string>()),
      props.isDm ? Promise.resolve(null) : fetchUnlockRecipients(props.campaignId).catch(() => null),
    ]).then(([parties, characters, own]) => {
      if (!active) return;
      setAudiences({
        parties: parties.map((party) => ({ id: party.id, name: localize(party.name, props.lang, ['en']) })).sort(byName),
        characters: [...characters].map(([id, name]) => ({ id, name })).sort(byName),
      });
      setCommentParties(props.isDm ? parties.map((party) => party.id) : [...new Set((own?.memberships ?? []).map((row) => row.partyId))]);
      setMemberships(own?.memberships ?? []);
    });
    return () => {
      active = false;
    };
  }, [props.isDm, props.campaignId, props.records, ownRecords, props.lang, keys, identity, items]);

  // The player's own characters; with two or more the wiki can show what one of them knows
  const ownCharacters = useMemo(
    () => (props.isDm ? [] : ownRecords.map((record) => ({ id: record.id, name: audiences.characters.find((character) => character.id === record.id)?.name ?? '' })).filter((character) => character.name)),
    [props.isDm, ownRecords, audiences],
  );
  const knownAs = ownCharacters.length >= 2 && ownCharacters.some((character) => character.id === knowledge) ? knowledge : ALL;
  const chooseKnowledge = (value: string) => {
    setKnowledge(value);
    window.localStorage.setItem(`codex-knowledge:${props.campaignId}`, value);
  };
  const viewItems = useMemo(() => (!items || knownAs === ALL ? items : knowledgeOf(items, characterReach(knownAs, memberships))), [items, knownAs, memberships]);

  // New is per member: everything any of their characters sees counts
  const newIds = useMemo(() => newWikiEntries(items ?? [], comments, reads, props.userId), [items, comments, reads, props.userId]);

  // Opening an entry marks it read
  const openedId = route.page === 'entry' ? items?.find((item) => item.code === route.code)?.id : undefined;
  useEffect(() => {
    if (!openedId || (!newIds.has(openedId) && reads.has(openedId))) return;
    let active = true;
    void markWikiRead(props.campaignId, openedId)
      .then((readAt) => {
        if (active) setReads((current) => new Map(current).set(openedId, readAt));
      })
      .catch((err: unknown) => console.error('[codex] Marking the entry read failed:', err));
    return () => {
      active = false;
    };
  }, [openedId, newIds, reads, props.campaignId]);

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

  const graph = useMemo(() => buildWikiGraph(viewItems ?? [], props.lang), [viewItems, props.lang]);

  if (failed && !items) return <Alert tone="danger">{t.failed}</Alert>;
  if (!items || !keys) {
    return (
      <div className="flex items-center gap-3 py-12 text-sm text-fg-muted" role="status">
        <Icon name="loader" className="animate-spin" />
        {t.loading}
      </div>
    );
  }

  const entryActions: EntryActions = {
    canEdit: (item) => props.isDm || editors.editable.includes(item.id),
    onDelete: props.isDm
      ? async (item) => {
          const stored = items.find((entry) => entry.id === item.id);
          if (!stored) return;
          try {
            await deleteWikiEntry(props.campaignId, stored, commentsOf(comments, stored.id));
            showToast(t.editor.deleted);
            if (route.page !== 'home') navigate({ page: 'home', view: 'list' }, true);
            await reload();
          } catch (err) {
            console.error('[codex] Deleting the entry failed:', err);
            showToast(t.entry.deleteFailed, 'danger');
          }
        }
      : undefined,
  };
  const common = { t, graph, isDm: props.isDm, navigate, openHref, secretView };
  let page;
  if (route.page !== 'edit') editing.current = null;
  const partyNames = new Map(audiences.parties.map((party) => [party.id, party.name]));
  if (route.page === 'edit') {
    const stored = route.code ? items.find((item) => item.code === route.code) : undefined;
    const open = editing.current?.code === route.code ? editing.current : null;
    const current = stored ?? open;
    if (current && (props.isDm || open || editors.editable.includes(current.id))) editing.current = current;
    page =
      !props.isDm && current && editing.current === current ? (
        <CodexTextEdit key={current.code} t={t} dictionary={dictionary} graph={graph} campaignId={props.campaignId} keys={keys} identity={identity} item={current} navigate={navigate} onSaved={reload} />
      ) : props.isDm && (route.code === null || current) ? (
        <CodexEditor
          key={route.code ?? 'new'}
          {...common}
          dictionary={dictionary}
          lang={props.lang}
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
        origin={keys ? { campaignId: props.campaignId, keys, identity, lang: props.lang } : null}
        code={route.code}
        moved={shown?.moved.length ?? 0}
        canEdit={props.isDm || (shown ? editors.editable.includes(shown.id) : false)}
        actions={entryActions}
        onRemoveAi={
          props.isDm && keys && shown
            ? async () => {
                // DM roles read every secret passage, so the article is stored again as it is, without the mark
                const recipients = await fetchWikiRecipients(props.campaignId, identity);
                const visibility = shown.visibility === 'party' || shown.visibility === 'selected' ? shown.visibility : 'gm';
                await saveWikiEntry({ campaignId: props.campaignId, payload: { ...shown.payload, ai: false }, visibility, previous: shown, id: shown.id, reserved: fragmentIds }, recipients, keys, identity);
                await reload();
              }
            : undefined
        }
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
    page = <CodexHome {...common} dictionary={dictionary} view={route.view} newIds={newIds} actions={entryActions} />;
  }

  return (
    <div className="space-y-4">
      {unreadable > 0 && <Alert tone="warning">{formatMessage(t.unreadable, { count: unreadable })}</Alert>}
      {ownCharacters.length >= 2 && route.page !== 'edit' && (
        <div className="max-w-sm">
          <SelectField
            label={t.knowledge.label}
            value={knownAs}
            options={[{ value: ALL, label: t.knowledge.all }, ...ownCharacters.map((character) => ({ value: character.id, label: character.name }))]}
            onChange={chooseKnowledge}
            hint={knownAs === ALL ? t.knowledge.allHint : t.knowledge.oneHint}
          />
        </div>
      )}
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
