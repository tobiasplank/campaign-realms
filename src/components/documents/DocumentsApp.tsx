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
import KeyEmpty from '../campaign/workspace/KeyEmpty';
import { later } from '../base/Later';
import SearchField from '../base/SearchField';
import IdentityGate from '../identity/IdentityGate';
import { MentionProvider, useMentionDirectory } from '../mentions/mentions';
import { SheetLinkProvider } from '../character/SheetLink';
import { useWorldGraph } from '../world/useWorldGraph';
import { LyingDocument } from './DocumentPaper';
import { useDocuments, type NamedOption } from './useDocuments';
import { useHandover, type PaperEnding } from './useHandover';
import { useSeenDocuments } from './useSeenDocuments';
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
import { belongsTo, inChest, isNpc, memberStep, npcHolder, readableBy, usersBehind, type MemberStep } from '../../lib/documents/place';
import { holdersOf, matchesSearch, searchText } from '../../lib/documents/view';
import { matchesKind } from '../../lib/world';
import { dayLabel } from '../../lib/ui/dayDividers';
import { compareLabels } from '../../lib/ui/collate';
import { formatMessage } from '../../lib/ui/format';
import '../../styles/writing.css';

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
  dmIds: string[] | null;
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

function Documents(props: DocumentsAppProps & { identity: Identity; dictionary: TranslationDictionary }) {
  const { dictionary, identity, isDm, campaignId, lang, userId } = props;
  const t = dictionary.documents;
  const state = useDocuments({ lang, campaignId, identity, dictionary, isDm, records: props.records, members: props.members });
  const { documents, keys, names, recipients, playersMissing, personName, busy } = state;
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
  const isNew = useSeenDocuments({ campaignId, userId, isDm, documents, selected });

  const select = useCallback((id: string | null) => {
    setSelected(id);
    const url = new URL(window.location.href);
    if (id) url.searchParams.set('document', id);
    else url.searchParams.delete('document');
    window.history.replaceState(null, '', url);
  }, []);

  const handover = useHandover({ state, dictionary, lang, isDm, userId, graph, onGone: () => select(null) });
  const current = documents?.find((document) => document.id === selected) ?? null;
  const loaded = documents !== null;
  useEffect(() => {
    if (loaded) DocumentReader.preload();
  }, [loaded]);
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

  const npcName = (id: string) => graph?.byId.get(id)?.payload.title ?? dictionary.codex.audience.unknown;
  const nameOfHolders = (document: OpenDocument): string[] => {
    const npc = npcHolder(document);
    if (npc) return [formatMessage(t.npcHolder, { name: npcName(npc) })];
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

  // Once passed on, a letter stays as it is, also when it comes back to its writer
  const canChange = (document: OpenDocument) => document.inside.state === 'open' && (isDm || (document.record.creatorId === userId && !document.step && !document.record.grants.some((grant) => grant.recipientKind === 'user' && grant.recipientId !== userId)));

  const characterName = (ref: string) => names.characters.get(ref.slice(2)) ?? dictionary.codex.audience.unknown;
  const partyName = (ref: string) => names.parties.get(ref.slice(2)) ?? dictionary.codex.audience.unknown;
  const lastStep = (document: OpenDocument): MemberStep | null => (isDm && recipients ? memberStep(document.place, document.step, recipients) : null);

  /** DM roles: what a member did with it last, and when */
  const stepText = (document: OpenDocument): string | null => {
    const last = lastStep(document);
    if (!last || !recipients) return null;
    const { step, by, from, to, at } = last;
    // Whoever took it is its new holder, everyone else had it before; the character counts only when it is one of theirs
    const actor = step === 'taken' ? (to && by && belongsTo(to, new Set([by]), recipients) ? to : null) : from;
    const who = actor ? characterName(actor) : by ? personName(by) : dictionary.codex.comments.unknownAuthor;
    const words = t.steps;
    const text =
      step === 'burnt'
        ? formatMessage(words.burnt, { who })
        : step === 'stored'
          ? formatMessage(words.stored, { who, name: to ? partyName(to) : '' })
          : step === 'taken'
            ? from
              ? formatMessage(words.taken, { who, name: partyName(from) })
              : formatMessage(words.takenSomewhere, { who })
            : formatMessage(words.given, { who, to: isNpc(to) ? npcName(to.slice(2)) : to ? characterName(to) : '' });
    return formatMessage(words.at, { step: text, day: dayLabel(at, lang), time: new Intl.DateTimeFormat(lang, { timeStyle: 'short' }).format(new Date(at)) });
  };

  /** DM roles: undoing that step. The person comes from the server, their claim only names the character or chest. */
  const returnOf = (document: OpenDocument): { holder: string; label: string; name: string } | null => {
    const last = lastStep(document);
    if (!last || !recipients || last.step === 'stored') return null;
    const only = recipients.characters.filter((entry) => entry.ownerId === last.by);
    const holder = last.from ?? (last.step !== 'taken' && only.length === 1 ? `c:${only[0].characterId}` : null);
    // The button names whom it goes back to: not to somebody unknown
    if (!holder || !canReceive(holder, recipients) || playersMissing || !(inChest(holder) ? names.parties : names.characters).has(holder.slice(2))) return null;
    return inChest(holder)
      ? { holder, label: t.actions.backToChest, name: formatMessage(t.giveDialog.storage, { name: partyName(holder) }) }
      : { holder, label: formatMessage(t.actions.backTo, { name: characterName(holder) }), name: characterName(holder) };
  };

  /** Everything behind the three dots, in the list and on the open paper */
  const menuOf = (document: OpenDocument): ActionMenuItem[] => {
    if (!isDm) {
      const edits = canChange(document) ? [{ id: 'edit', label: t.actions.edit, icon: 'pencil' as const, onSelect: () => edit(document) }] : [];
      return [...handover.actionsOf(document).menu, ...edits];
    }
    if (!canChange(document)) return [];
    if (document.secret?.payload.template) return [{ id: 'edit', label: t.actions.edit, icon: 'pencil', onSelect: () => edit(document) }];
    return [
      ...(returnOf(document) ? [{ id: 'give', label: t.actions.giveAgain, icon: 'hand-coins' as const, onSelect: () => setGiving(document.id) }] : []),
      { id: 'edit', label: t.actions.edit, icon: 'pencil', onSelect: () => edit(document) },
      { id: 'duplicate', label: t.actions.duplicate, icon: 'copy', onSelect: () => void duplicate(document, false) },
      { id: 'folder', label: t.actions.toFolder, icon: 'folder', onSelect: () => setFiling([document]) },
      { id: 'template', label: t.actions.asTemplate, icon: 'star', onSelect: () => void duplicate(document, true) },
      ...(document.record.visibility === 'selected' ? [{ id: 'back', label: t.actions.takeBack, icon: 'undo' as const, onSelect: () => void state.takeBack(document) }] : []),
    ];
  };
  const mainOf = (document: OpenDocument) => {
    if (!isDm) return handover.actionsOf(document).main;
    if (!canChange(document)) return undefined;
    if (document.secret?.payload.template) return { label: t.actions.useTemplate, icon: 'star' as const, onSelect: () => startFrom(document) };
    const back = returnOf(document);
    if (back) return { label: back.label, icon: 'undo' as const, onSelect: () => void state.giveBack(document, back.holder, back.name) };
    return { label: t.actions.give, icon: 'hand-coins' as const, onSelect: () => setGiving(document.id) };
  };
  /** Deleting it for good, for players also burning it */
  const endingOf = (document: OpenDocument): PaperEnding | undefined => {
    if (!canChange(document)) return isDm ? undefined : handover.actionsOf(document).ending;
    const holders = nameOfHolders(document);
    // The question says who holds it
    if (isDm && playersMissing && holders.length > 0) return undefined;
    const name = document.inside.state === 'open' ? document.inside.row.payload.title : t.kinds[document.payload.kind];
    return {
      id: 'delete',
      label: t.actions.delete,
      icon: 'trash',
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
          share={handover.actionsOf(current).share}
          menu={menuOf(current)}
          ending={endingOf(current)}
          hint={isDm ? (playersMissing ?? undefined) : handover.actionsOf(current).hint}
          origin={handover.actionsOf(current).origin}
        />
      )}
      {isDm && givingDocument && recipients && (
        <GiveDialog
          document={givingDocument}
          dictionary={dictionary}
          parties={state.parties}
          characters={state.characters.filter((character) => recipients.characters.some((entry) => entry.characterId === character.id && !props.dmIds?.includes(entry.ownerId)))}
          reachable={(audience) => canReceive(audience, recipients)}
          holders={listed(nameOfHolders(givingDocument))}
          sendersFor={(targets) =>
            readableBy((graph?.nodes ?? []).filter((node) => matchesKind(node.payload.type, 'person')), targets.flatMap((target) => usersBehind(target, recipients))).map((node) => ({ id: node.id, name: node.payload.title }))
          }
          busy={busy}
          missing={playersMissing}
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
      {handover.dialog}
    </>
  );

  const lockedNote = state.locked > 0 && <Alert tone="warning">{formatMessage(isDm ? t.locked.dm : t.locked.player, { count: state.locked })}</Alert>;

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
        {lockedNote}
        <KeyEmpty needs="dm" rows={['document']} size="stage" art="empty-quests" title={isDm ? t.empty.title : t.empty.playerTitle} action={create}>
          {isDm ? t.empty.text : t.empty.playerText}
        </KeyEmpty>
        {dialogs}
      </MentionProvider>
    );
  }

  if (isDm) {
    return (
      <MentionProvider value={mentions}>
        {lockedNote}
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
          endingOf={endingOf}
          stepText={stepText}
          isNew={isNew}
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

  const shown = documents.filter((document) => (filter === 'all' || (filter === 'unread' ? isNew(document) : document.record.creatorId === userId)) && matchesSearch(texts.get(document.id) ?? '', query));
  return (
    <MentionProvider value={mentions}>
      <div className="space-y-5">
        {lockedNote}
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
              {shown.map((document) => (
                <LyingDocument key={document.id} document={document} nameOf={nameOf} isNew={isNew(document)} dictionary={dictionary} onOpen={() => select(document.id)} />
              ))}
            </div>
          )}
        </section>
        {dialogs}
      </div>
    </MentionProvider>
  );
}
