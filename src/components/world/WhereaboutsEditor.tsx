/**
 * WhereaboutsEditor: DM roles set where parties and characters are (plan
 * 20261220_plan_session_and_sheet_polish.md, phase 6). One editor for the
 * world page's "Whereabouts" tab and the cockpit's inline panel. Saving
 * stores the whereabouts (`saveWhereabouts`) and then the boards, shops and
 * offered quests shown by place again for the characters there
 * (`reconcilePlaces`). Under a place players must not know of stands that they
 * don't see it.
 *
 * It loads what it needs itself (whereabouts, parties, characters and their
 * names, memberships) and reloads on change signals while nothing is edited.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import Icon from '../base/Icon';
import UserAvatar from '../base/UserAvatar';
import { NameHint } from '../campaign/workspace/AcceptButton';
import WorldPicker from './WorldPicker';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/base';
import '../../i18n/parts/codex';
import '../../i18n/parts/logs';
import '../../i18n/parts/world';
import type { Identity } from '../../lib/crypto/identity';
import type { CampaignKeys } from '../../lib/campaign/keys';
import { loadParties } from '../../lib/campaign/parties';
import { mayAccept, nameStateOf, type NameState } from '../../lib/campaign/nameState';
import { characterNames } from '../../lib/campaign/characterCards';
import { fetchCampaignPlayers } from '../../lib/characters/client';
import { npcNames } from '../../lib/npcs/client';
import { reconcilePlaces } from '../../lib/quests/places';
import { useRealtime } from '../../lib/realtime/useRealtime';
import { localize } from '../../lib/srd/content';
import { formatMessage } from '../../lib/ui/format';
import { compareLabels } from '../../lib/ui/collate';
import { showToast } from '../../lib/ui/toast';
import { useDelayedFlag } from '../../lib/ui/useDelayedFlag';
import { fetchWikiRecipients, type WikiRecipients } from '../../lib/wiki/store';
import { loadWhereabouts, saveWhereabouts, type OpenWhereabouts, type WorldGraph } from '../../lib/world';
import { withCharacterPlace, withPartyPlace, type WhereaboutsPayload } from '../../lib/world/whereabouts';
import '../../styles/campaign.css';

interface WhereaboutsEditorProps {
  campaignId: string;
  lang: string;
  dictionary: TranslationDictionary;
  keys: CampaignKeys;
  identity: Identity;
  graph: WorldGraph | null;
  reloadGraph: () => Promise<void>;
  /** The cockpit's narrow column: no intro, smaller headings */
  compact?: boolean;
  /** The campaign's overview: a line for each party that says where it is; a press opens what can be set */
  rows?: boolean;
}

interface Loaded {
  stored: OpenWhereabouts;
  recipients: WikiRecipients;
  parties: { id: string; name: string }[];
  names: ReadonlyMap<string, string>;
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
  /** `rows`: the party or lone character that is open */
  const [open, setOpen] = useState<string | null>(null);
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
        characterNames(campaignId, players.records, identity).catch(() => null),
        withNpcs
          ? npcNames(campaignId, keys, identity).catch((err: unknown) => {
              console.warn('[world] Reading the names of the NPCs failed:', err);
              return new Map<string, string>();
            })
          : new Map<string, string>(),
      ]);
      const names = characters && new Map([...npcs, ...characters]);
      setLoaded({
        stored,
        recipients,
        parties: parties.map((party) => ({ id: party.id, name: localize(party.name, lang, ['en']) })).sort((a, b) => compareLabels(a.name, b.name, lang)),
        names: names ?? new Map(),
        unnamed: new Map(players.records.filter((record) => !names?.has(record.id)).map((record) => [record.id, nameStateOf(record.id, names, players.records)])),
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

  const active = useMemo(() => (loaded?.recipients.memberships ?? []).filter((row) => row.status === 'active'), [loaded]);
  // A spinner only when loading takes a moment
  const slow = useDelayedFlag(!loaded && !failed);
  const worldCreate = useMemo(() => ({ campaignId, keys, identity, onCreated: props.reloadGraph }), [campaignId, keys, identity, props.reloadGraph]);

  if (failed && !loaded) return <Alert tone="danger">{t.loadFailed}</Alert>;
  if (!loaded || !whereabouts) return slow ? <Icon name="loader" className="animate-spin text-accent" /> : null;

  const nameOf = (id: string) => loaded.names.get(id) ?? dictionary.campaignLogs.unknownCharacter;
  const membersOf = (partyId: string) => active.filter((row) => row.partyId === partyId).map((row) => row.characterId);
  const partyOf = (characterId: string) => active.find((row) => row.characterId === characterId)?.partyId ?? null;
  const lone = loaded.recipients.characters.map((character) => character.characterId).filter((id) => !partyOf(id));
  const list = new Intl.ListFormat(lang, { type: 'conjunction' });
  const change = (next: (current: WhereaboutsPayload) => WhereaboutsPayload) => setDraft((current) => next(current ?? loaded.stored.whereabouts));
  const picker = (label: string, value: string | null, onChange: (id: string | null) => void) => (
    <div className="space-y-1.5">
      <WorldPicker label={label} graph={graph} value={value} onChange={onChange} kind="place" labels={dictionary.world} types={dictionary.codex.types} create={worldCreate} />
      {value && graph?.byId.get(value)?.visibility === 'gm' && (
        <p className="flex items-center gap-1.5 text-2xs text-fg-muted">
          <Icon name="eye-off" />
          {t.hiddenPlace}
        </p>
      )}
    </div>
  );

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
      showToast(t.saveFailed, 'danger');
    } finally {
      setBusy(false);
    }
  };

  const heading = props.compact ? 'font-serif text-sm font-bold text-heading' : 'block font-serif text-heading';
  const partyPlace = (partyId: string) => picker(t.place, whereabouts.parties[partyId] ?? null, (id) => change((current) => withPartyPlace(current, partyId, id)));
  const memberList = (party: { id: string; name: string }, members: string[]) =>
    members.map((id) => {
      const apart = id in whereabouts.characters;
      return (
        <div key={id} className="ml-2 space-y-2 border-l border-line-subtle pl-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span className="min-w-0">
              <b className="text-heading">{nameOf(id)}</b>
              <span className="block text-2xs text-fg-muted">{formatMessage(apart ? t.apart : t.memberOf, { party: party.name })}</span>
            </span>
            <Button
              variant="ghost"
              size="sm"
              icon={apart ? 'undo' : 'map-pin'}
              onClick={() => change((current) => withCharacterPlace(current, id, apart ? null : (current.parties[party.id] ?? null)))}
              disabled={!mayAccept(nameState(id)) || (!apart && !whereabouts.parties[party.id])}
            >
              {apart ? t.rejoin : t.splitOff}
            </Button>
          </div>
          <NameHint state={nameState(id)} dictionary={dictionary} />
          {apart && mayAccept(nameState(id)) && picker(t.place, whereabouts.characters[id] ?? null, (world) => change((current) => withCharacterPlace(current, id, world)))}
        </div>
      );
    });
  const lonePlace = (id: string) => (
    <>
      <NameHint state={nameState(id)} dictionary={dictionary} />
      {mayAccept(nameState(id)) && picker(t.place, whereabouts.characters[id] ?? null, (world) => change((current) => withCharacterPlace(current, id, world)))}
    </>
  );
  const saveButton = (
    <Button variant={props.compact ? 'ghost' : 'primary'} size={props.compact ? 'sm' : 'md'} icon="save" onClick={() => void save()} disabled={!dirty || busy} busy={busy}>
      {t.save}
    </Button>
  );

  if (props.rows) {
    const placeName = (id: string | undefined) => (id ? graph && (graph.byId.get(id)?.payload.title ?? dictionary.world.unknown) : dictionary.world.none);
    const apartOf = (partyId: string) => membersOf(partyId).filter((id) => id in whereabouts.characters);
    /** One party with everybody in it needs no name */
    const together = loaded.parties.length === 1 && lone.length === 0 && apartOf(loaded.parties[0].id).length === 0;
    const row = (name: string, place: string | undefined, opens: string) => (
      <button key={name} type="button" className="realm-where-row" aria-expanded={open === opens} onClick={() => setOpen(open === opens ? null : opens)}>
        <Icon name="map-pin" size="1.375rem" className="shrink-0 text-fg-secondary" />
        <span className="min-w-0 flex-1 break-words">{name}</span>
        <b className="min-w-0 break-words text-right">{placeName(place)}</b>
        <Icon name={open === opens ? 'chevron-up' : 'chevron-down'} className="shrink-0" />
      </button>
    );
    if (loaded.parties.length === 0 && lone.length === 0) return <p className="px-4 py-3 text-fg-muted">{t.empty}</p>;
    return (
      <>
        {loaded.parties.map((party) => (
          <div key={party.id}>
            {row(together ? t.together : party.name, whereabouts.parties[party.id], party.id)}
            {apartOf(party.id).map((id) => row(nameOf(id), whereabouts.characters[id], party.id))}
            {open === party.id && (
              <div className="space-y-3 px-4 pb-3">
                {partyPlace(party.id)}
                {memberList(party, membersOf(party.id))}
              </div>
            )}
          </div>
        ))}
        {lone.map((id) => (
          <div key={id}>
            {row(nameOf(id), whereabouts.characters[id], id)}
            {open === id && <div className="space-y-2 px-4 pb-3">{lonePlace(id)}</div>}
          </div>
        ))}
        {(dirty || busy) && <div className="px-2 py-1">{saveButton}</div>}
      </>
    );
  }

  return (
    <div className="space-y-4">
      {!props.compact && <p className="text-xs text-fg-muted">{t.intro}</p>}
      {loaded.parties.length === 0 && lone.length === 0 && <p className="text-sm text-fg-muted">{t.empty}</p>}
      {loaded.parties.map((party) => {
        const members = membersOf(party.id);
        return (
          <div key={party.id} className="space-y-3 border-t border-line-subtle pt-4 first:border-t-0 first:pt-0">
            <div className="flex items-center gap-3">
              {!props.compact && (
                <span className="flex">
                  {members.slice(0, 4).map((id, index) => (
                    <UserAvatar key={id} src={null} name={nameOf(id)} size="sm" className={index > 0 ? '-ml-2' : ''} />
                  ))}
                </span>
              )}
              <span className="min-w-0">
                <b className={heading}>{party.name}</b>
                {members.length > 0 && <span className="block text-2xs text-fg-muted">{formatMessage(t.partyMembers, { names: list.format(members.map(nameOf)) })}</span>}
              </span>
            </div>
            {partyPlace(party.id)}
            {memberList(party, members)}
          </div>
        );
      })}
      {lone.map((id) => (
        <div key={id} className="space-y-2 border-t border-line-subtle pt-4 first:border-t-0 first:pt-0">
          <div className="flex items-center gap-3">
            {!props.compact && <UserAvatar src={null} name={nameOf(id)} size="sm" />}
            <span className="min-w-0">
              <b className={heading}>{nameOf(id)}</b>
              <span className="block text-2xs text-fg-muted">{t.noParty}</span>
            </span>
          </div>
          {lonePlace(id)}
        </div>
      ))}
      {!props.compact && <p className="rounded-lg bg-surface-sunken p-3 text-xs text-fg-secondary">{t.note}</p>}
      {saveButton}
    </div>
  );
}
