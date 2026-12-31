/**
 * Everything the documents page works with (plan
 * 20261221_plan_next_stage/07, phase 2): names, the documents the reader
 * holds or may see, and what happens to them. Lists, reader and editor only
 * show and ask.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/codex';
import '../../i18n/parts/documents';
import { openCharacterCards, type CardSummary } from '../../lib/campaign/characterCards';
import { ensureCampaignKeys, type CampaignKeys } from '../../lib/campaign/keys';
import { loadParties } from '../../lib/campaign/parties';
import { playersUnread } from '../../lib/campaign/playersUnread';
import { ContentRequestError } from '../../lib/campaignContent/client';
import { fetchCampaignRecords } from '../../lib/characters/client';
import type { CampaignCharacterRecord } from '../../lib/characters/wire';
import { uuidV7 } from '../../lib/crypto/campaignContent';
import type { Identity } from '../../lib/crypto/identity';
import type { PortraitRef } from '../../lib/rules/srd521/portrait';
import { passDocument, type Passing } from '../../lib/documents/pass';
import { breakSeal, canReceive, deleteDocument, fetchDocumentRecipients, giveDocument, isWhole, loadDocuments, saveDocument, saveFolder, type OpenDocument } from '../../lib/documents';
import { nameOfMember } from '../../lib/documents/view';
import { documentsChecked } from '../../lib/documents/checked';
import { copyDraft, draftOf, type DocumentDraft } from '../../lib/documents/draft';
import { useRealtime } from '../../lib/realtime/useRealtime';
import { localize } from '../../lib/srd/content';
import { compareLabels } from '../../lib/ui/collate';
import { formatMessage } from '../../lib/ui/format';
import { showFailure, showToast } from '../../lib/ui/toast';
import type { WikiRecipients } from '../../lib/wiki/store';

const LIVE_TABLES = ['campaign_content', 'campaign_document_seals', 'campaign_document_steps', 'campaign_party_members'] as const;

/** Characters come and go, and a member who leaves changes the campaign's keys and every wrapped card */
const PEOPLE_TABLES = ['characters', 'character_edits', 'character_key_grants', 'campaign_members', 'campaign_keys'] as const;

/** A character with its picture */
export interface CharacterOption extends NamedOption {
  portrait: PortraitRef | null;
  art?: string;
}

export interface NamedOption {
  id: string;
  name: string;
}

interface Input {
  lang: string;
  campaignId: string;
  identity: Identity;
  dictionary: TranslationDictionary;
  isDm: boolean;
  records: CampaignCharacterRecord[];
  members: NamedOption[];
}

export interface Giving {
  /** Audience keys (`c:`, `p:`); several get a copy each */
  targets: string[];
  copies: boolean;
  sealed: boolean;
  /** `w:` and the person of the world in whose name it comes */
  from: `w:${string}` | null;
}

export function useDocuments({ lang, campaignId, identity, dictionary, isDm, records: firstRecords, members }: Input) {
  const t = dictionary.documents;
  const [records, setRecords] = useState(firstRecords);
  const [keys, setKeys] = useState<CampaignKeys | null>(null);
  const [parties, setParties] = useState<NamedOption[]>([]);
  const [characters, setCharacters] = useState<CharacterOption[]>([]);
  const [documents, setDocuments] = useState<OpenDocument[] | null>(null);
  /** Papers that are there but can't be opened with the key the reader was given */
  const [locked, setLocked] = useState(0);
  const [recipients, setRecipients] = useState<WikiRecipients | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      const campaignKeys = await ensureCampaignKeys(campaignId, identity);
      const [groups, cards] = await Promise.all([
        loadParties(campaignId, campaignKeys, identity, (text) => localize(text, lang, ['en'])).catch(() => []),
        openCharacterCards(campaignId, records, identity).catch(() => new Map<string, CardSummary>()),
      ]);
      if (!active) return;
      const byName = (a: NamedOption, b: NamedOption) => compareLabels(a.name, b.name, lang);
      setParties(groups.map((party) => ({ id: party.id, name: localize(party.name, lang, ['en']) })).sort(byName));
      // A card whose key is being renewed can't be opened for a moment: its character keeps the name
      setCharacters((before) => {
        const known = new Map(before.map((entry) => [entry.id, entry]));
        for (const [id, { name, portrait, art }] of cards) known.set(id, { id, name, portrait, ...(art ? { art } : {}) });
        return records.flatMap(({ id }) => known.get(id) ?? []).sort(byName);
      });
      setKeys(campaignKeys);
    })().catch((err) => {
      console.error('[documents] Opening the documents failed:', err);
      if (active) setFailed(true);
    });
    return () => {
      active = false;
    };
  }, [campaignId, identity, lang, records]);

  const ownCharacterIds = useMemo(() => records.filter((record) => record.owner.id === identity.userId).map((record) => record.id), [records, identity.userId]);
  const reload = useCallback(async (): Promise<OpenDocument[]> => {
    if (!keys) return [];
    const [loaded, people] = await Promise.all([loadDocuments(campaignId, keys, identity, setLocked), fetchDocumentRecipients(campaignId, identity, ownCharacterIds).catch(() => null)]);
    setDocuments(loaded);
    if (people) setRecipients(people);
    setFailed(false);
    return loaded;
  }, [keys, campaignId, identity, ownCharacterIds]);
  const refresh = useCallback(() => {
    reload().catch((err) => {
      console.error('[documents] Loading the documents failed:', err);
      setFailed(true);
    });
  }, [reload]);
  useEffect(refresh, [refresh]);
  useRealtime(campaignId, LIVE_TABLES, refresh, { enabled: keys !== null, throttleMs: 1000 });
  useRealtime(campaignId, PEOPLE_TABLES, () => void fetchCampaignRecords(campaignId).then(setRecords, (err: unknown) => console.error('[documents] Loading the characters failed:', err)), { throttleMs: 1500 });

  const names = useMemo(() => ({ parties: new Map(parties.map((party) => [party.id, party.name])), characters: new Map(characters.map((character) => [character.id, character.name])) }), [parties, characters]);
  const personName = useCallback(
    (userId: string) => {
      return nameOfMember(userId, records, names.characters, members) ?? dictionary.codex.comments.unknownAuthor;
    },
    [records, names, members, dictionary],
  );

  /** Runs a change, then reads the documents again. False when it failed. */
  const run = async (work: (campaignKeys: CampaignKeys) => Promise<unknown>, done: string | null, failure: string): Promise<boolean> => {
    if (!keys) return false;
    setBusy(true);
    try {
      await work(keys);
      if (done) showToast(done);
      return true;
    } catch (err) {
      console.error('[documents] Changing a document failed:', err);
      showFailure(err, failure, err instanceof ContentRequestError);
      return false;
    } finally {
      // Also after a failure: some of it may be stored
      await reload().catch((err) => console.error('[documents] Loading the documents failed:', err));
      setBusy(false);
    }
  };

  const store = (draft: DocumentDraft, previous: OpenDocument | null, campaignKeys: CampaignKeys) =>
    saveDocument({ campaignId, ...draft, secret: isDm ? draft.secret : null, previous }, recipients, { isDm, keys: campaignKeys, identity });

  /** Returns the id of the stored document, null when saving failed */
  const save = async (draft: DocumentDraft, previous: OpenDocument | null, done: string): Promise<string | null> => {
    let id: string | null = null;
    const ok = await run(async (campaignKeys) => void (id = await store(draft, previous, campaignKeys)), done, t.saveFailed);
    return ok ? id : null;
  };

  const give = (document: OpenDocument, { targets, copies, sealed, from }: Giving, given: string): Promise<boolean> =>
    run(
      async (campaignKeys) => {
        const draft = draftOf(document);
        if (!draft) throw new Error('document-not-open');
        // Asked again: players may have left their party since the page loaded them
        const people = await fetchDocumentRecipients(campaignId, identity);
        setRecipients(people);
        if (!targets.every((target) => canReceive(target, people))) throw new Error('nobody-to-receive');
        documentsChecked(campaignId).forget();
        // A broken seal stays broken; otherwise the wax follows the choice
        const dressed = { ...draft, outside: { ...draft.outside } };
        const broken = document.seal !== null && !isWhole(document.seal);
        if (!broken || copies) {
          if (sealed) dressed.outside.seal ??= 'red';
          else delete dressed.outside.seal;
        }
        const changed = dressed.outside.seal !== draft.outside.seal;
        // Without its wax the text is open to whoever holds the document: only after it has left them
        const opening = !copies && changed && !sealed;
        const ids: string[] = [];
        if (copies) for (const _target of targets) ids.push(await store(copyDraft(dressed, uuidV7), null, campaignKeys));
        else ids.push(changed && !opening ? await store(dressed, document, campaignKeys) : document.id);
        // The rows just stored, with the handles giving needs
        const fresh = copies || (changed && !opening) ? await loadDocuments(campaignId, campaignKeys, identity) : [document];
        for (const [index, id] of ids.entries()) {
          const stored = fresh.find((entry) => entry.id === id);
          if (!stored) throw new Error('document-not-open');
          await giveDocument(campaignId, stored, targets[index], people, campaignKeys, identity, from);
        }
        if (opening) {
          const given = (await loadDocuments(campaignId, campaignKeys, identity)).find((entry) => entry.id === document.id);
          if (!given) throw new Error('document-not-open');
          await store(dressed, given, campaignKeys);
        }
      },
      formatMessage(t.giveDialog.given, { name: given }),
      t.giveDialog.failed,
    );

  /** A step of a member; the people behind a chest are asked for again right before it */
  const pass = (document: OpenDocument, passing: Passing, done: string): Promise<boolean> =>
    run(async (campaignKeys) => passDocument(campaignId, document, passing, await fetchDocumentRecipients(campaignId, identity, ownCharacterIds), campaignKeys, identity), done, t.pass.failed);

  return {
    keys,
    parties,
    characters,
    names,
    documents,
    recipients,
    ownCharacterIds,
    /** Why nothing changes hands: without the list of characters nobody could tell whom a paper goes to. Null as soon as the list is there. */
    playersMissing: records.length === 0 ? playersUnread() : null,
    personName,
    failed,
    busy,
    locked,
    save,
    give,
    pass,
    /** DM roles: undoes the last step of a member (`holder`: `c:` or `p:`) */
    giveBack: (document: OpenDocument, holder: string, name: string) =>
      run(
        async (campaignKeys) => {
          documentsChecked(campaignId).forget();
          await giveDocument(campaignId, document, holder, await fetchDocumentRecipients(campaignId, identity), campaignKeys, identity);
        },
        formatMessage(t.giveDialog.given, { name }),
        t.giveDialog.failed,
      ),
    takeBack: (document: OpenDocument) => run(
        async (campaignKeys) => {
          if (!recipients) return;
          documentsChecked(campaignId).forget();
          await giveDocument(campaignId, document, 'gm', recipients, campaignKeys, identity);
        },
        t.takenBack,
        t.saveFailed,
      ),
    remove: (document: OpenDocument) =>
      run(
        async (campaignKeys) => {
          // Only DM roles present
          if (isDm) await (await import('../../lib/presentation/store')).takeOff({ campaignId, keys: campaignKeys, identity }, document.id);
          await deleteDocument(campaignId, document);
        },
        t.deleted,
        t.deleteFailed,
      ),
    openSeal: (document: OpenDocument) => run(() => breakSeal(campaignId, document.payload.textId), null, t.seal.breakFailed),
    putInFolder: (list: readonly OpenDocument[], folder: string) =>
      run(
        async (campaignKeys) => {
          for (const document of list) await saveFolder(campaignId, document, folder, campaignKeys, identity);
        },
        t.saved,
        t.saveFailed,
      ),
  };
}

export type DocumentsState = ReturnType<typeof useDocuments>;
