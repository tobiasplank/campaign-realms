/**
 * WhereaboutsEditor: DM roles set where parties and characters are (plan
 * 20261220_plan_session_and_sheet_polish.md, phase 6; redesign). One editor
 * for the world page, where everybody stands with a picture, and for the
 * lines of the campaign's overview and the session's column. Saving
 * stores the whereabouts (`saveWhereabouts`) and then the boards, shops and
 * offered quests shown by place again for the characters there
 * (`reconcilePlaces`). Under a place players must not know of stands that they
 * don't see it.
 *
 * It loads what it needs itself (whereabouts, parties, characters and their
 * names, memberships) and reloads on change signals while nothing is edited.
 */
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import Icon from '../base/Icon';
import PictureRow from '../base/PictureRow';
import { NameHint } from '../campaign/workspace/AcceptButton';
import PortraitImage from '../character/PortraitImage';
import { WorldChoice } from './WorldPicker';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/base';
import '../../i18n/parts/codex';
import '../../i18n/parts/logs';
import '../../i18n/parts/world';
import type { Identity } from '../../lib/crypto/identity';
import type { CampaignKeys } from '../../lib/campaign/keys';
import { loadParties } from '../../lib/campaign/parties';
import { mayAccept, nameStateOf, type NameState } from '../../lib/campaign/nameState';
import { openCharacterCards, type CardSummary } from '../../lib/campaign/characterCards';
import { fetchCampaignPlayers } from '../../lib/characters/client';
import { npcFaces } from '../../lib/npcs/client';
import { reconcilePlaces } from '../../lib/quests/places';
import { useRealtime } from '../../lib/realtime/useRealtime';
import { localize } from '../../lib/srd/content';
import { formatMessage } from '../../lib/ui/format';
import { scrollBehavior } from '../../lib/ui/motion';
import { compareLabels } from '../../lib/ui/collate';
import { showToast } from '../../lib/ui/toast';
import { useDelayedFlag } from '../../lib/ui/useDelayedFlag';
import { fetchWikiRecipients, type WikiRecipients } from '../../lib/wiki/store';
import { loadWhereabouts, saveWhereabouts, whereaboutsRows, type OpenWhereabouts, type WorldGraph } from '../../lib/world';
import { withCharacterPlace, withPartyPlace, type WhereaboutsPayload } from '../../lib/world/whereabouts';
import { CodeFileError } from '../../lib/ui/codeFile';
import { saveProblem } from './saveProblem';
import FormerNote from '../campaign/former/FormerNote';
import '../../styles/campaign.css';
import '../../styles/world.css';

interface WhereaboutsEditorProps {
  campaignId: string;
  lang: string;
  dictionary: TranslationDictionary;
  keys: CampaignKeys;
  identity: Identity;
  graph: WorldGraph | null;
  reloadGraph: () => Promise<void>;
  /** The campaign's overview and the session's column: a line for each party that says where it is; a press opens what can be set */
  rows?: boolean;
}

type Face = Pick<CardSummary, 'name' | 'portrait' | 'art'>;

interface Loaded {
  stored: OpenWhereabouts;
  recipients: WikiRecipients;
  parties: { id: string; name: string }[];
  faces: ReadonlyMap<string, Face>;
  /** What is known about characters whose names can't be read, for whom a place is set */
  unnamed: ReadonlyMap<string, NameState>;
}

export default function WhereaboutsEditor(props: WhereaboutsEditorProps) {
  const { campaignId, lang, dictionary, keys, identity, graph } = props;
  const t = dictionary.world.whereabouts;
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState(false);
  const [draft, setDraft] = useState<WhereaboutsPayload | null>(null);
  const [busy, setBusy] = useState(false);
  /** The party or character whose place is being set, and whether the places to choose from are out */
  const [open, setOpen] = useState<string | null>(null);
  const [choosing, setChoosing] = useState(false);
  const whereabouts = draft ?? loaded?.stored.whereabouts ?? null;
  const dirty = draft !== null && JSON.stringify(draft) !== JSON.stringify(loaded?.stored.whereabouts);

  const load = useCallback(async () => {
    try {
      const [stored, recipients, parties, players] = await Promise.all([
        loadWhereabouts(campaignId, keys, identity),
        fetchWikiRecipients(campaignId, identity),
        loadParties(campaignId, keys, identity, (text) => localize(text, lang, ['en'])),
        fetchCampaignPlayers(campaignId),
      ]);
      // Parties hold NPCs too, whose names stand in a list of their own
      const known = new Set(players.records.map((record) => record.id));
      const withNpcs = [...recipients.memberships, ...recipients.characters].some((row) => !known.has(row.characterId));
      const [characters, npcs] = await Promise.all([
        openCharacterCards(campaignId, players.records, identity).catch(() => null),
        withNpcs
          ? npcFaces(campaignId, keys, identity).catch((err: unknown) => {
              console.warn('[world] Reading the names of the NPCs failed:', err);
              return new Map<string, Face>();
            })
          : new Map<string, Face>(),
      ]);
      const faces = characters && new Map<string, Face>([...npcs, ...characters]);
      setLoaded({
        stored,
        recipients,
        parties: parties.map((party) => ({ id: party.id, name: localize(party.name, lang, ['en']) })).sort((a, b) => compareLabels(a.name, b.name, lang)),
        faces: faces ?? new Map(),
        unnamed: new Map(players.records.filter((record) => !faces?.has(record.id)).map((record) => [record.id, nameStateOf(record.id, faces, players.records)])),
      });
      setFailed(false);
    } catch (err) {
      console.error('[world] Loading the whereabouts failed:', err);
      setFailed(true);
    }
  }, [campaignId, keys, identity, lang]);

  useEffect(() => {
    void load();
  }, [load]);

  // Another DM's save or a party change shows at once, unless this editor holds unsaved changes
  useRealtime(campaignId, ['campaign_content', 'campaign_party_members'], () => {
    if (!dirty && !busy) void load();
  }, { throttleMs: 1000 });

  // On the world's page what can be set stands beside the list, on narrow ones below it
  const openedPart = useRef<HTMLElement>(null);
  useEffect(() => {
    if (open) openedPart.current?.scrollIntoView({ block: 'nearest', behavior: scrollBehavior() });
  }, [open]);

  const active = useMemo(() => (loaded?.recipients.memberships ?? []).filter((row) => row.status === 'active'), [loaded]);
  // A spinner only when loading takes a moment
  const slow = useDelayedFlag(!loaded && !failed);
  const worldCreate = useMemo(() => ({ campaignId, keys, identity, onCreated: props.reloadGraph }), [campaignId, keys, identity, props.reloadGraph]);

  if (failed && !loaded) return <Alert tone="danger">{t.loadFailed}</Alert>;
  if (!loaded || !whereabouts) return slow ? <Icon name="loader" className="animate-spin text-accent" /> : null;

  const nameOf = (id: string) => loaded.faces.get(id)?.name ?? dictionary.campaignLogs.unknownCharacter;
  const membersOf = (partyId: string) => active.filter((row) => row.partyId === partyId).map((row) => row.characterId);
  const partyOf = (characterId: string) => active.find((row) => row.characterId === characterId)?.partyId ?? null;
  const lone = loaded.recipients.characters.map((character) => character.characterId).filter((id) => !partyOf(id));
  const list = new Intl.ListFormat(lang, { type: 'conjunction' });
  const change = (next: (current: WhereaboutsPayload) => WhereaboutsPayload) => setDraft((current) => next(current ?? loaded.stored.whereabouts));
  const nameState = (id: string): NameState => loaded.unnamed.get(id) ?? 'named';

  const save = async () => {
    if (!draft) return;
    setBusy(true);
    try {
      const stored = await saveWhereabouts(campaignId, draft, loaded.stored, keys, identity);
      // Shown at once: the load below may fail
      setLoaded((now) => now && { ...now, stored });
      setDraft(null);
      // The page's own runs make up for it (AudienceAutomat.tsx)
      await reconcilePlaces(campaignId, keys, identity, lang).catch((err: unknown) => console.error('[world] Moving boards, shops and quests along failed:', err));
      showToast(t.saved);
      await load();
    } catch (err) {
      console.error('[world] Saving the whereabouts failed:', err);
      showToast(err instanceof CodeFileError ? saveProblem(err, dictionary, t.saveFailed) : t.saveFailed, 'danger');
    } finally {
      setBusy(false);
    }
  };

  const placeName = (id: string | undefined) => (id ? graph && (graph.byId.get(id)?.payload.title ?? dictionary.world.unknown) : dictionary.world.none);
  const placeOf = (id: string): string | undefined => whereabouts.parties[id] ?? whereabouts.characters[id];
  const show = (id: string | null, choose = false) => {
    setOpen(id);
    setChoosing(choose);
  };
  /** Where a party or a character is, and what can be done about it; `partyId`: the one a character left */
  const detail = (id: string, set: (current: WhereaboutsPayload, place: string | null) => WhereaboutsPayload, partyId: string | null = null) => {
    const place = placeOf(id);
    const state = nameState(id);
    if (!mayAccept(state)) return <NameHint state={state} dictionary={dictionary} />;
    return (
      <>
        <NameHint state={state} dictionary={dictionary} />
        <div className="flex min-h-12 items-center gap-3">
          <Icon name="map-pin" size="1.375rem" className="shrink-0 text-fg-secondary" />
          <span className="min-w-0 flex-1 break-words">
            <b>{placeName(place)}</b>
            {place && graph?.byId.get(place)?.visibility === 'gm' && <span className="block text-2xs text-fg-secondary">{t.hiddenPlace}</span>}
          </span>
          <Button variant="ghost" onClick={() => setChoosing(!choosing)} aria-expanded={choosing}>
            {place ? t.change : t.choose}
          </Button>
        </div>
        {choosing && (
          <WorldChoice
            graph={graph}
            value={place ?? null}
            onChange={(next) => {
              change((current) => set(current, next));
              setChoosing(false);
            }}
            kind="place"
            labels={dictionary.world}
            types={dictionary.codex.types}
            create={worldCreate}
          />
        )}
        {place && !partyId && (
          <Button variant="ghost" className="-ml-2 justify-self-start" onClick={() => change((current) => set(current, null))}>
            {t.noPlace}
          </Button>
        )}
        {partyId && id in whereabouts.characters && (
          <Button
            variant="ghost"
            icon="users"
            className="-ml-2 justify-self-start"
            onClick={() => {
              change((current) => set(current, null));
              show(null);
            }}
          >
            {t.rejoin}
          </Button>
        )}
      </>
    );
  };
  const partyDetail = (id: string) => detail(id, (current, place) => withPartyPlace(current, id, place));
  const characterDetail = (id: string) => detail(id, (current, place) => withCharacterPlace(current, id, place), partyOf(id));
  /** Starts where the party is; a party without a place leaves that to be chosen */
  const splitOff = (id: string, partyId: string) => {
    const place = whereabouts.parties[partyId];
    if (place) change((current) => withCharacterPlace(current, id, place));
    show(id, true);
  };
  const splitButton = (id: string, partyId: string) =>
    mayAccept(nameState(id)) && (
      <Button variant="ghost" aria-label={formatMessage(t.splitOffName, { name: nameOf(id) })} onClick={() => splitOff(id, partyId)}>
        {t.splitOff}
      </Button>
    );
  const saveButton = (
    <Button variant={props.rows ? 'ghost' : 'primary'} onClick={() => void save()} disabled={!dirty || busy} busy={busy}>
      {t.save}
    </Button>
  );
  const nobody = loaded.parties.length === 0 && lone.length === 0;

  if (props.rows) {
    const apartOf = (partyId: string) => membersOf(partyId).filter((id) => id in whereabouts.characters);
    /** One party with everybody in it needs no name */
    const together = loaded.parties.length === 1 && lone.length === 0 && apartOf(loaded.parties[0].id).length === 0;
    const row = (id: string, name: string, opened: ReactNode) => (
      <div key={id}>
        <button type="button" className="realm-where-row" aria-expanded={open === id} onClick={() => show(open === id ? null : id)}>
          <Icon name="map-pin" size="1.375rem" className="shrink-0 text-fg-secondary" />
          <span className="min-w-0 flex-1 break-words">{name}</span>
          <b className="min-w-0 break-words text-right">{placeName(placeOf(id))}</b>
          <Icon name={open === id ? 'chevron-up' : 'chevron-down'} className="shrink-0" />
        </button>
        {open === id && <div className="space-y-2 px-4 pb-3">{opened}</div>}
      </div>
    );
    if (nobody) return <p className="px-4 py-3 text-fg-muted">{t.empty}</p>;
    return (
      <>
        {loaded.parties.map((party) => (
          <Fragment key={party.id}>
            {row(
              party.id,
              together ? t.together : party.name,
              <>
                {partyDetail(party.id)}
                {membersOf(party.id)
                  .filter((id) => !(id in whereabouts.characters))
                  .map((id) => (
                    <div key={id} className="flex min-h-11 items-center gap-3">
                      <span className="min-w-0 flex-1 break-words">{nameOf(id)}</span>
                      {splitButton(id, party.id)}
                    </div>
                  ))}
              </>,
            )}
            {/* Who has no place yet is open before standing here */}
            {membersOf(party.id)
              .filter((id) => id in whereabouts.characters || id === open)
              .map((id) => row(id, nameOf(id), characterDetail(id)))}
          </Fragment>
        ))}
        {lone.map((id) => row(id, nameOf(id), characterDetail(id)))}
        {(dirty || busy) && <div className="px-2 py-1">{saveButton}</div>}
      </>
    );
  }

  if (nobody) return <p className="text-fg-secondary">{t.empty}</p>;
  const placeButton = (id: string, name: string) => (
    <Button variant="ghost" className="shrink-0 text-right max-sm:max-w-[45%]" aria-expanded={open === id} aria-label={formatMessage(t.placeOf, { name, place: placeName(placeOf(id)) ?? '' })} onClick={() => show(open === id ? null : id, !placeOf(id))}>
      {placeOf(id) ? placeName(placeOf(id)) : t.choose}
    </Button>
  );
  const characterRow = (id: string, partyId: string | null) => {
    const face = loaded.faces.get(id);
    const follows = partyId !== null && !(id in whereabouts.characters);
    return (
      <PictureRow
        key={id}
        picture={<PortraitImage portrait={face?.portrait ?? null} art={face?.art} alt="" className="realm-picture-rows__picture" />}
        name={nameOf(id)}
        detail={partyId === null ? t.noParty : follows ? t.follows : t.apart}
        end={follows ? splitButton(id, partyId) : placeButton(id, nameOf(id))}
        current={open === id}
      />
    );
  };
  const opened = open && (loaded.parties.find((party) => party.id === open)?.name ?? nameOf(open));
  return (
    <div className="realm-where-page" data-open={open !== null}>
      <div className="grid gap-6">
      <FormerNote rows={whereaboutsRows(loaded.stored)} isDm />
      {loaded.parties.map((party) => {
        const members = membersOf(party.id);
        return (
          <ul key={party.id} className="realm-surface realm-list-rule realm-picture-rows">
            <PictureRow
              picture={
                <span className="realm-world-pic realm-picture-rows__picture" data-sign="group">
                  <Icon name="users" />
                </span>
              }
              name={party.name}
              detail={list.format(members.map(nameOf))}
              end={placeButton(party.id, party.name)}
              current={open === party.id}
            />
            {members.map((id) => characterRow(id, party.id))}
          </ul>
        );
      })}
      {lone.length > 0 && <ul className="realm-surface realm-list-rule realm-picture-rows">{lone.map((id) => characterRow(id, null))}</ul>}
      <p className="text-fg-secondary">{t.note}</p>
      </div>
      {open && (
        <section ref={openedPart} className="realm-where-opened" aria-label={opened ?? undefined}>
          <h2 className="mb-2 font-bold">{opened}</h2>
          <div className="realm-surface grid gap-1 p-3">{loaded.parties.some((party) => party.id === open) ? partyDetail(open) : characterDetail(open)}</div>
        </section>
      )}
      <div className="realm-where-save max-sm:*:w-full">{saveButton}</div>
    </div>
  );
}
