/**
 * Documents of a campaign (plan 20261221_plan_next_stage/07, phase 2).
 * Players find the papers they hold on a cloth and may write their own; DM
 * roles get a list with folders and templates, write, give and take back.
 * An open document lies in front of either (`?document=<id>`).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Alert from '../base/Alert';
import type { ActionMenuItem } from '../base/ActionMenu';
import Button from '../base/Button';
import EmptyArt from '../base/EmptyArt';
import { later } from '../base/Later';
import SearchField from '../base/SearchField';
import IdentityGate from '../identity/IdentityGate';
import { MentionProvider, useMentionDirectory } from '../mentions/mentions';
import { SheetLinkProvider } from '../character/SheetLink';
import { useWorldGraph } from '../world/useWorldGraph';
import { SmallDocument } from './DocumentPaper';
import { useDocuments, type NamedOption } from './useDocuments';
import { getTranslations, type Locale } from '../../i18n';
import type { TranslationDictionary } from '../../i18n/en';
import '../../styles/play.css';
import '../../i18n/parts/base';
import '../../i18n/parts/codex';
import '../../i18n/parts/documents';
import '../../i18n/parts/identity';
import type { CampaignCharacterRecord } from '../../lib/characters/wire';
import { uuidV7 } from '../../lib/crypto/campaignContent';
import type { Identity } from '../../lib/crypto/identity';
import { canReceive, type OpenDocument } from '../../lib/documents';
import { copyDraft, draftOf, emptyDraft, type DocumentDraft } from '../../lib/documents/draft';
import { SEEN_EVENT, parseSeen, seenKey } from '../../lib/documents/seen';
import { holdersOf, matchesSearch, plainPage, searchText } from '../../lib/documents/view';
import { passagesOf } from '../../lib/textFragments';
import { compareLabels } from '../../lib/ui/collate';
import { formatMessage } from '../../lib/ui/format';

// Loaded when they are shown (fix plan S8)
const DocumentList = later(() => import('./DocumentList'), { spinner: true });
const DocumentReader = later(() => import('./DocumentReader'));
const DocumentEditor = later(() => import('./DocumentEditor'), { spinner: true });
const GiveDialog = later(() => import('./GiveDialog'));
const FolderDialog = later(() => import('./FolderDialog'));

interface DocumentsAppProps {
  lang: Locale;
  userId: string;
  campaignId: string;
  campaignPublicId: string;
  isDm: boolean;
  records: CampaignCharacterRecord[];
  members: NamedOption[];
  /** Members with a DM role; everything else was written by a player */
  dmIds: string[];
  codexHref: string | null;
  questsHref: string | null;
}

export default function DocumentsApp(props: DocumentsAppProps) {
  const dictionary = getTranslations(props.lang);
  return (
    <IdentityGate userId={props.userId} labels={dictionary.identity}>
      {(identity) => (
        <SheetLinkProvider records={props.records} userId={props.userId} campaignPublicId={props.campaignPublicId} dictionary={dictionary}>
          <Documents {...props} identity={identity} dictionary={dictionary} />
        </SheetLinkProvider>
      )}
    </IdentityGate>
  );
}

/** What the editor works on: a stored document, or a draft without one */
interface Editing {
  document: OpenDocument | null;
  draft: DocumentDraft;
}

const EXCERPT = 90;
const excerptOf = (text: string) => (text.length > EXCERPT ? `${text.slice(0, EXCERPT).trimEnd()} …` : text);

function Documents(props: DocumentsAppProps & { identity: Identity; dictionary: TranslationDictionary }) {
  const { dictionary, identity, isDm, campaignId, lang, userId } = props;
  const t = dictionary.documents;
  const state = useDocuments({ lang, campaignId, identity, dictionary, isDm, records: props.records, members: props.members });
  const { documents, keys, names, recipients, personName, busy } = state;
  const { graph } = useWorldGraph(campaignId, keys, identity, lang);
  const mentions = useMentionDirectory({ campaignId, keys, identity, lang, dictionary, records: props.records, graph, quests: props.questsHref !== null, codexHref: props.codexHref, questsHref: props.questsHref, characterNames: keys ? names.characters : undefined });
  const { resolve } = mentions;
  const nameOf = useCallback((ref: string) => resolve(ref)?.name ?? '', [resolve]);

  const [selected, setSelected] = useState<string | null>(() => new URLSearchParams(window.location.search).get('document'));
  const [editing, setEditing] = useState<Editing | null>(null);
  const [giving, setGiving] = useState<string | null>(null);
  /** Documents to put into a folder; an empty list starts a new folder */
  const [filing, setFiling] = useState<OpenDocument[] | null>(null);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<'all' | 'unread' | 'own'>('all');
  const [seen, setSeen] = useState<ReadonlySet<string>>(() => parseSeen(window.localStorage.getItem(seenKey(campaignId))));

  const select = useCallback((id: string | null) => {
    setSelected(id);
    const url = new URL(window.location.href);
    if (id) url.searchParams.set('document', id);
    else url.searchParams.delete('document');
    window.history.replaceState(null, '', url);
  }, []);

  const current = documents?.find((document) => document.id === selected) ?? null;
  const loaded = documents !== null;
  useEffect(() => {
    if (loaded) DocumentReader.preload();
  }, [loaded]);
  // Own papers were never unread, an opened one is not any more; a sealed one stays new until its seal is broken
  useEffect(() => {
    if (!documents || isDm) return;
    const read = documents.filter((document) => document.record.creatorId === userId || (document.id === selected && document.inside.state === 'open')).map((document) => document.id);
    setSeen((before) => {
      if (read.every((id) => before.has(id))) return before;
      const next = new Set([...before, ...read]);
      window.localStorage.setItem(seenKey(campaignId), JSON.stringify([...next].slice(-500)));
      return next;
    });
  }, [documents, selected, isDm, userId, campaignId]);
  useEffect(() => {
    if (loaded) window.dispatchEvent(new Event(SEEN_EVENT));
  }, [loaded, documents, seen]);

  // Dialogs and the editor take the button that opened them along: focus goes back to the document's own
  const worked = selected ?? giving ?? filing?.[0]?.id ?? (editing ? (editing.document?.id ?? 'new') : null);
  const lastWorked = useRef<string | null>(null);
  const waiting = busy || worked !== null || filing !== null;
  useEffect(() => {
    if (worked) lastWorked.current = worked;
    if (waiting || !lastWorked.current) return;
    const button = window.document.querySelector<HTMLElement>(`[data-document="${lastWorked.current}"] button`);
    if (window.document.activeElement === window.document.body) button?.focus({ preventScroll: true });
    lastWorked.current = null;
  }, [worked, waiting]);

  const texts = useMemo(() => new Map((documents ?? []).map((document) => [document.id, searchText(document, t.kinds[document.payload.kind], nameOf)])), [documents, t, nameOf]);

  if (state.failed && !documents) return <Alert tone="danger">{t.loadFailed}</Alert>;
  if (!documents || !keys) return <p className="text-sm text-fg-muted">{t.loading}</p>;

  const nameOfHolders = (document: OpenDocument): string[] => {
    if (!recipients) return [];
    const { parties, characters } = holdersOf(document, recipients);
    const unknown = dictionary.codex.audience.unknown;
    return [...parties.map((id) => formatMessage(t.giveDialog.storage, { name: names.parties.get(id) ?? unknown })), ...characters.map((id) => names.characters.get(id) ?? unknown)];
  };
  const listed = (values: string[]) => new Intl.ListFormat(lang).format(values);

  const edit = (document: OpenDocument) => {
    const draft = draftOf(document);
    if (!draft) return;
    select(null);
    setEditing({ document, draft });
  };
  const begin = (draft: DocumentDraft) => {
    select(null);
    setEditing({ document: null, draft });
  };
  const startFrom = (document: OpenDocument) => {
    const draft = draftOf(document);
    if (draft) begin(copyDraft(draft, uuidV7));
  };
  const duplicate = async (document: OpenDocument, template: boolean) => {
    const draft = draftOf(document);
    if (!draft) return;
    const copy = copyDraft(draft, uuidV7);
    select(null);
    await state.save(template ? { ...copy, secret: { ...copy.secret, folder: '', template: true } } : copy, null, template ? t.templateSaved : t.duplicated);
  };

  const canChange = (document: OpenDocument) => document.inside.state === 'open' && (isDm || (document.record.creatorId === userId && !document.record.grants.some((grant) => grant.recipientKind === 'user' && grant.recipientId !== userId)));

  /** Everything behind the three dots, in the list and on the open paper */
  const menuOf = (document: OpenDocument): ActionMenuItem[] => {
    if (!canChange(document)) return [];
    if (!isDm) return [];
    if (document.secret?.payload.template) return [{ id: 'edit', label: t.actions.edit, icon: 'pencil', onSelect: () => edit(document) }];
    return [
      { id: 'edit', label: t.actions.edit, icon: 'pencil', onSelect: () => edit(document) },
      { id: 'duplicate', label: t.actions.duplicate, icon: 'copy', onSelect: () => void duplicate(document, false) },
      { id: 'folder', label: t.actions.toFolder, icon: 'folder', onSelect: () => setFiling([document]) },
      { id: 'template', label: t.actions.asTemplate, icon: 'star', onSelect: () => void duplicate(document, true) },
      ...(document.record.visibility === 'selected' ? [{ id: 'back', label: t.actions.takeBack, icon: 'undo' as const, onSelect: () => void state.takeBack(document) }] : []),
    ];
  };
  const mainOf = (document: OpenDocument) => {
    if (!canChange(document)) return undefined;
    if (!isDm) return { label: t.actions.edit, icon: 'pencil' as const, onSelect: () => edit(document) };
    if (document.secret?.payload.template) return { label: t.actions.useTemplate, icon: 'star' as const, onSelect: () => startFrom(document) };
    return { label: t.actions.give, icon: 'hand-coins' as const, onSelect: () => setGiving(document.id) };
  };
  const deletionOf = (document: OpenDocument) => {
    if (!canChange(document)) return undefined;
    const holders = nameOfHolders(document);
    const name = document.inside.state === 'open' ? document.inside.row.payload.title : t.kinds[document.payload.kind];
    return {
      question: isDm && holders.length > 0 ? formatMessage(t.deleteHeld, { name, holders: listed(holders) }) : formatMessage(t.deleteQuestion, { name }),
      run: async () => {
        if (await state.remove(document)) select(null);
      },
    };
  };

  const folders = [...new Set(documents.flatMap((document) => document.secret?.payload.folder || []))].sort((a, b) => compareLabels(a, b, lang));

  if (editing) {
    const isTemplate = Boolean(editing.draft.secret.template);
    const save = async (draft: DocumentDraft, give: boolean) => {
      const id = await state.save(draft, editing.document, isTemplate ? t.templateSaved : t.saved);
      if (!id) return;
      lastWorked.current = id;
      setEditing(null);
      if (give) setGiving(id);
    };
    return (
      <MentionProvider value={mentions}>
        <DocumentEditor
          key={editing.document?.id ?? 'new'}
          dictionary={dictionary}
          campaignId={campaignId}
          isDm={isDm}
          draft={editing.draft}
          document={editing.document}
          templates={documents.filter((document) => document.secret?.payload.template)}
          folders={folders}
          parties={state.parties}
          characters={state.characters}
          names={names}
          busy={busy}
          onSave={(draft, give) => void save(draft, give)}
          onCancel={() => setEditing(null)}
        />
      </MentionProvider>
    );
  }

  const givingDocument = documents.find((document) => document.id === giving);
  const dialogs = (
    <>
      {current && (
        <DocumentReader
          document={current}
          dictionary={dictionary}
          isDm={isDm}
          ownCharacterIds={state.ownCharacterIds}
          names={names}
          personName={personName}
          busy={busy}
          onBreak={() => void state.openSeal(current)}
          onClose={() => select(null)}
          main={mainOf(current)}
          menu={menuOf(current)}
          deletion={deletionOf(current)}
        />
      )}
      {isDm && givingDocument && recipients && (
        <GiveDialog
          document={givingDocument}
          dictionary={dictionary}
          parties={state.parties}
          characters={state.characters.filter((character) => recipients.characters.some((entry) => entry.characterId === character.id && !props.dmIds.includes(entry.ownerId)))}
          reachable={(audience) => canReceive(audience, recipients)}
          holders={listed(nameOfHolders(givingDocument))}
          busy={busy}
          onGive={async (choice, label) => {
            if (await state.give(givingDocument, choice, label)) setGiving(null);
          }}
          onClose={() => setGiving(null)}
        />
      )}
      {isDm && filing && (
        <FolderDialog
          chosen={filing}
          documents={documents.filter((document) => !document.secret?.payload.template && document.inside.state === 'open')}
          folders={folders}
          dictionary={dictionary}
          busy={busy}
          onSave={async (list, folder) => {
            if (await state.putInFolder(list, folder)) setFiling(null);
          }}
          onClose={() => setFiling(null)}
        />
      )}
    </>
  );

  const create = (
    <span data-document="new">
      <Button variant={isDm ? 'primary' : 'secondary'} icon="plus" onClick={() => begin(emptyDraft())}>
        {isDm ? t.create : t.write}
      </Button>
    </span>
  );

  if (documents.length === 0) {
    return (
      <MentionProvider value={mentions}>
        <EmptyArt size="stage" art="empty-quests" title={isDm ? t.empty.title : t.empty.playerTitle} action={create}>
          {isDm ? t.empty.text : t.empty.playerText}
        </EmptyArt>
        {dialogs}
      </MentionProvider>
    );
  }

  if (isDm) {
    return (
      <MentionProvider value={mentions}>
        <DocumentList
          documents={documents}
          dictionary={dictionary}
          lang={lang}
          dmIds={props.dmIds}
          folders={folders}
          query={query}
          onQuery={setQuery}
          matches={(document) => matchesSearch(texts.get(document.id) ?? '', query)}
          holdersOf={nameOfHolders}
          personName={personName}
          mainOf={mainOf}
          menuOf={menuOf}
          deletionOf={deletionOf}
          create={create}
          busy={busy}
          onOpen={select}
          onNewFolder={() => setFiling([])}
          onBuiltIn={begin}
        />
        {dialogs}
      </MentionProvider>
    );
  }

  const isNew = (document: OpenDocument) => document.record.creatorId !== userId && !seen.has(document.id);
  const shown = documents.filter((document) => (filter === 'all' || (filter === 'unread' ? isNew(document) : document.record.creatorId === userId)) && matchesSearch(texts.get(document.id) ?? '', query));
  return (
    <MentionProvider value={mentions}>
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="realm-chip-row" role="group" aria-label={t.filterLabel}>
            {(['all', 'unread', 'own'] as const).map((value) => (
              <button key={value} type="button" className="realm-filter-chip" aria-pressed={filter === value} onClick={() => setFilter(value)}>
                {t.filters[value]}
              </button>
            ))}
          </div>
          <div className="ml-auto">{create}</div>
        </div>
        <SearchField label={t.search} hideLabel value={query} onChange={setQuery} placeholder={t.search} clearLabel={t.clearSearch} />
        <section className="realm-cloth" aria-label={t.cloth}>
          <span className="realm-cloth__fold" style={{ left: '33%' }} aria-hidden="true" />
          <span className="realm-cloth__fold" style={{ left: '66%' }} aria-hidden="true" />
          <p className="realm-cloth__label" aria-hidden="true">
            {t.cloth}
          </p>
          {shown.length === 0 ? (
            <p className="realm-cloth__empty">{t.noMatches}</p>
          ) : (
            <div className="realm-cloth__papers">
              {shown.map((document) => {
                const inside = document.inside.state === 'open' ? document.inside : null;
                return (
                  <div key={document.id} className="contents" data-document={document.id}>
                    <SmallDocument
                      id={document.id}
                      outside={document.payload}
                      inside={inside?.row.payload ?? null}
                      excerpt={inside ? excerptOf(plainPage(inside.row.payload.pages[0], passagesOf(inside.fragments), nameOf)) : ''}
                      isNew={isNew(document)}
                      dictionary={dictionary}
                      onOpen={() => select(document.id)}
                    />
                  </div>
                );
              })}
            </div>
          )}
        </section>
        {dialogs}
      </div>
    </MentionProvider>
  );
}
