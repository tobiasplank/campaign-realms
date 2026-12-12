/**
 * Encounters page (phase P5): DM roles prepare encounters (P5c), start a
 * prepared or a quick one and run it (P5d); players follow the running one
 * and roll their own initiative. Prepared encounters are DM-only campaign
 * content; running encounters are encrypted events. Everything is
 * decrypted in the browser.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import ConfirmButton from '../base/ConfirmButton';
import Icon from '../base/Icon';
import SelectField from '../base/SelectField';
import IdentityGate from '../identity/IdentityGate';
import { getTranslations, type Locale } from '../../i18n';
import type { TranslationDictionary } from '../../i18n/en';
import type { Identity } from '../../lib/crypto/identity';
import type { CampaignCharacterRecord, CharacterRecord } from '../../lib/characters/wire';
import type { ContentSource } from '../../lib/rules/srd521/content';
import { loadCharacterSheets, type DerivedSheet } from '../../lib/encounters/initiative';
import CharacterLink from './CharacterLink';
import { loadNpcCombatStats, sheetAttackOptions } from '../../lib/encounters/npcCombat';
import type { AttackOption } from '../../lib/encounters/events';
import { ensureCampaignKeys, type CampaignKeys } from '../../lib/campaign/keys';
import { useRealtime } from '../../lib/realtime/useRealtime';
import { formatMessage } from '../../lib/ui/format';
import { showToast } from '../../lib/ui/toast';
import { PARTICIPANT_LABEL_MAX, participantKey, type EncounterPayload, type EncounterSide, type ParticipantSource, type PreparedParticipant } from '../../lib/encounters/prepared';
import { parseFightParam } from '../../lib/world/secret';
import {
  deletePreparedEncounter,
  loadEncounterSources,
  loadPreparedEncounters,
  savePreparedEncounter,
  sourceKey,
  type CombatStats,
  type EncounterSources,
  type OpenEncounter,
  type SourceOption,
} from '../../lib/encounters/sources';
import { appendEvents, loadRunningEncounter, startEncounter, type LoadedEncounter, type OutgoingEvent } from '../../lib/encounters/client';
import { buildLaunch } from '../../lib/encounters/launch';
import { deriveState, type EncounterState } from '../../lib/encounters/state';
import { storeLootPrefill } from '../../lib/items/loot';
import { loadStatBlock } from '../../lib/companions/creatures';
import { fetchCampaignContent, openCampaignContent } from '../../lib/campaignContent/client';
import { localize, type LocalizedText } from '../../lib/srd/content';
import { usePartyData } from '../campaign/workspace/CampaignParties';
import EncounterEditor from './EncounterEditor';
import EncounterRun from './EncounterRun';
import ParticipantPicker from './ParticipantPicker';
import { useNpcBooking } from './useNpcBooking';

interface EncountersAppProps {
  lang: Locale;
  userId: string;
  campaignId: string;
  isDm: boolean;
  records: CampaignCharacterRecord[];
  /** The reader's own characters in this campaign */
  ownRecords: CharacterRecord[];
  /** SRD rules content for deriving the character sheets */
  sources: ContentSource[];
}

const PREPARED_TABLES = ['campaign_content'] as const;
const RUNNING_TABLES = ['campaign_encounters', 'campaign_encounter_events', 'campaign_keys'] as const;

type Surprise = 'none' | EncounterSide;
type Editing = { id: string | null } | { quick: true; extra?: PreparedParticipant } | null;

/** Character sheets the reader can open, derived (initiative, hit points) */
function useCharacterSheets(props: EncountersAppProps, identity: Identity, keys: CampaignKeys | null): ReadonlyMap<string, DerivedSheet> {
  const [sheets, setSheets] = useState<ReadonlyMap<string, DerivedSheet>>(new Map());
  useEffect(() => {
    if (!keys) return;
    let active = true;
    loadCharacterSheets({ campaignId: props.campaignId, keys, identity, sources: props.sources, own: props.ownRecords, shared: props.isDm ? props.records : [] })
      .then((loaded) => active && setSheets(loaded))
      .catch((err) => console.error('[encounters] Reading the sheets failed:', err));
    return () => {
      active = false;
    };
  }, [props.campaignId, props.sources, props.ownRecords, props.records, props.isDm, identity, keys]);
  return sheets;
}

/** Weapon attacks and armor class from the derived sheets (phase P6c) */
function useSheetCombat(sheets: ReadonlyMap<string, DerivedSheet>, dictionary: TranslationDictionary, lang: string) {
  return useMemo(() => {
    const attacks = new Map<string, AttackOption[]>();
    const armor = new Map<string, number>();
    const conSaves = new Map<string, number>();
    for (const [id, { sheet, content }] of sheets) {
      armor.set(id, sheet.armorClass.value);
      conSaves.set(id, sheet.abilities.con.save);
      attacks.set(id, sheetAttackOptions(sheet, content, lang, dictionary.characters.play.unarmedStrike));
    }
    return { attacks, armor, conSaves };
  }, [sheets, dictionary, lang]);
}

/** Links the reader's own characters in the running encounter to their play state */
function OwnCharacterLinks({ props, identity, dictionary, sheets, loaded }: { props: EncountersAppProps; identity: Identity; dictionary: TranslationDictionary; sheets: ReadonlyMap<string, DerivedSheet>; loaded: LoadedEncounter | null }) {
  const present = useMemo(
    () => (loaded?.encounter ? new Set(deriveState(loaded.events, loaded.authority).combatants.flatMap((item) => (item.characterId ? [item.characterId] : []))) : new Set<string>()),
    [loaded],
  );
  return (
    <>
      {props.ownRecords.map((record) => {
        const derived = sheets.get(record.id);
        return derived && present.has(record.id) ? <CharacterLink key={record.id} campaignId={props.campaignId} record={record} derived={derived} identity={identity} dictionary={dictionary} /> : null;
      })}
    </>
  );
}

/** The running encounter, reloaded live */
function useRunningEncounter(campaignId: string, identity: Identity) {
  const [loaded, setLoaded] = useState<LoadedEncounter | null>(null);
  const [failed, setFailed] = useState(false);
  const [run, setRun] = useState(0);
  useEffect(() => {
    let active = true;
    loadRunningEncounter(campaignId, identity)
      .then((result) => {
        if (!active) return;
        setLoaded(result);
        setFailed(false);
      })
      .catch((err) => {
        console.error('[encounters] Loading the running encounter failed:', err);
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [campaignId, identity, run]);
  const reload = useCallback(() => setRun((count) => count + 1), []);
  useRealtime(campaignId, RUNNING_TABLES, reload, { throttleMs: 250 });
  return { loaded, failed, reload };
}

function SurpriseField({ t, value, onChange }: { t: TranslationDictionary['encounters']; value: Surprise; onChange: (value: Surprise) => void }) {
  const options: { value: Surprise; label: string }[] = [
    { value: 'none', label: t.surpriseNone },
    { value: 'players', label: t.sides.players },
    { value: 'enemies', label: t.sides.enemies },
    { value: 'allies', label: t.sides.allies },
    { value: 'neutral', label: t.sides.neutral },
  ];
  return <SelectField<Surprise> label={t.surprise} value={value} options={options} onChange={onChange} hint={t.surpriseHint} className="max-w-xs" />;
}

function DmEncounters({ identity, dictionary, ...props }: EncountersAppProps & { identity: Identity; dictionary: TranslationDictionary }) {
  const t = dictionary.encounters;
  const [keys, setKeys] = useState<CampaignKeys | null>(null);
  const [prepared, setPrepared] = useState<OpenEncounter[] | null>(null);
  const [sources, setSources] = useState<EncounterSources | null>(null);
  const [failed, setFailed] = useState(false);
  const [editing, setEditing] = useState<Editing>(null);
  const [starting, setStarting] = useState<string | null>(null);
  const [surprise, setSurprise] = useState<Surprise>('none');
  const [busy, setBusy] = useState(false);
  const [run, setRun] = useState(0);
  const parties = usePartyData(props.campaignId, identity, props.lang);
  const running = useRunningEncounter(props.campaignId, identity);
  useNpcBooking({ campaignId: props.campaignId, identity, keys, loaded: running.loaded, sources: props.sources, enabled: true });
  const sheets = useCharacterSheets(props, identity, keys);
  const initiativeMods = useMemo(() => new Map([...sheets].map(([id, derived]) => [id, derived.sheet.initiative])), [sheets]);
  const combat = useSheetCombat(sheets, dictionary, props.lang);

  /** Loot of the defeated opponents for the distribution page (phase L4) */
  const prepareLoot = useCallback(
    async (state: EncounterState) => {
      if (!keys) return;
      const defeated = state.combatants.filter((item) => item.kind === 'monster' && item.side === 'enemies' && item.health === 'defeated' && item.source);
      const creatureIds = new Set(defeated.flatMap((item) => (item.source?.startsWith('creature:') ? [item.source.slice('creature:'.length)] : [])));
      const creatures = new Map<string, { xp: number; gear: string }>();
      if (creatureIds.size > 0) {
        const rows = (await fetchCampaignContent(props.campaignId, ['creature'])).filter((row) => creatureIds.has(row.id));
        for (const row of rows) {
          const opened = await openCampaignContent(row, keys, identity).catch(() => null);
          if (!opened?.ok || opened.value.kind !== 'creature') continue;
          const data = opened.value.payload.data as { xp?: unknown; details?: { gear?: LocalizedText } };
          creatures.set(row.id, { xp: Number.isInteger(data.xp) ? (data.xp as number) : 0, gear: data.details?.gear ? localize(data.details.gear, props.lang) : '' });
        }
      }
      let xp = 0;
      const gear: string[] = [];
      for (const item of defeated) {
        const source = item.source ?? '';
        if (source.startsWith('srd:')) {
          const block = await loadStatBlock(source.slice(4));
          if (!block) continue;
          xp += block.data.xp;
          if (block.data.details.gear) gear.push(localize(block.data.details.gear, props.lang));
        } else {
          const creature = creatures.get(source.slice('creature:'.length));
          if (!creature) continue;
          xp += creature.xp;
          if (creature.gear) gear.push(creature.gear);
        }
      }
      const characters = [...new Set(state.combatants.flatMap((item) => (item.kind === 'pc' && item.characterId ? [item.characterId] : [])))];
      storeLootPrefill(props.campaignId, { v: 1, title: state.title, characters, xp, gear });
      window.location.assign(window.location.pathname.replace(/\/encounters\/?$/, '/players/distribute') + '?loot=1');
    },
    [keys, identity, props.campaignId, props.lang],
  );

  // `?start=<id>` (from the planning module) opens the start form of a prepared encounter once
  const [linked, setLinked] = useState(() => (typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get('start')));
  useEffect(() => {
    if (!linked || !prepared) return;
    if (prepared.some((item) => item.id === linked)) {
      setSurprise('none');
      setStarting(linked);
      requestAnimationFrame(() => document.getElementById(`prepared-${linked}`)?.scrollIntoView({ block: 'center' }));
    }
    setLinked(null);
  }, [linked, prepared]);

  // `?fight=<source>:<ref>&label=` (world persons, merchants): joins the running encounter or opens a quick one
  const [fight, setFight] = useState(() => {
    if (typeof window === 'undefined') return null;
    const params = new URLSearchParams(window.location.search);
    const fighter = parseFightParam(params.get('fight'));
    return fighter ? { ...fighter, label: (params.get('label') ?? '').trim().slice(0, PARTICIPANT_LABEL_MAX) } : null;
  });
  useEffect(() => {
    if (!fight || !sources || !keys || !running.loaded) return;
    setFight(null);
    window.history.replaceState(null, '', window.location.pathname);
    const option = [...sources.srd, ...sources.creatures, ...sources.npcs].find((item) => item.source === fight.source && item.ref === fight.ref);
    if (!option) {
      showToast(t.fightMissing, 'warning');
      return;
    }
    if (running.loaded.encounter) void addToRunning(option, fight.label || undefined);
    else {
      setSurprise('none');
      setEditing({ quick: true, extra: { key: participantKey(), source: fight.source, ref: fight.ref, count: 1, side: 'enemies', ...(fight.label ? { label: fight.label } : {}) } });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fight, sources, keys, running.loaded]);

  useEffect(() => {
    let active = true;
    void (async () => {
      const loadedKeys = await ensureCampaignKeys(props.campaignId, identity);
      const [list, loadedSources] = await Promise.all([
        loadPreparedEncounters(props.campaignId, loadedKeys, identity),
        loadEncounterSources(props.campaignId, loadedKeys, identity, props.records, props.lang),
      ]);
      if (!active) return;
      setKeys(loadedKeys);
      setPrepared(list);
      setSources(loadedSources);
      setFailed(false);
    })().catch((err) => {
      console.error('[encounters] Loading failed:', err);
      if (active) setFailed(true);
    });
    return () => {
      active = false;
    };
  }, [props.campaignId, props.records, props.lang, identity, run]);

  const reload = useCallback(() => setRun((count) => count + 1), []);
  useRealtime(props.campaignId, PREPARED_TABLES, reload, { throttleMs: 1000, enabled: editing === null });

  const options = useMemo<Record<ParticipantSource, SourceOption[]>>(
    () => ({
      srd: sources?.srd ?? [],
      creature: sources?.creatures ?? [],
      npc: sources?.npcs ?? [],
      pc: sources?.characters ?? [],
      party: parties.parties.map((party) => ({ source: 'party' as const, ref: party.id, name: parties.nameOf(party.name) })),
    }),
    [sources, parties],
  );
  const names = useMemo(() => new Map(Object.values(options).flat().map((option) => [sourceKey(option.source, option.ref), option.name])), [options]);
  const nameOf = useCallback(
    (participant: Pick<PreparedParticipant, 'source' | 'ref' | 'label'>) => participant.label ?? names.get(sourceKey(participant.source, participant.ref)) ?? t.unknownParticipant,
    [names, t.unknownParticipant],
  );
  const summary = (payload: EncounterPayload) =>
    payload.participants.length === 0 ? t.noParticipants : payload.participants.map((item) => (item.count > 1 ? `${item.count} × ${nameOf(item)}` : nameOf(item))).join(', ');

  /** NPC values are read fresh from their sheets on every start, so wounds carry over */
  const npcStatsFor = async (participants: readonly PreparedParticipant[]): Promise<Map<string, CombatStats>> => {
    if (!keys || !participants.some((item) => item.source === 'npc')) return new Map();
    return loadNpcCombatStats({ campaignId: props.campaignId, keys, identity, sources: props.sources, locale: props.lang, unarmedName: dictionary.characters.play.unarmedStrike }).catch((err: unknown) => {
      console.error('[encounters] Loading NPC values failed:', err);
      return new Map<string, CombatStats>();
    });
  };

  const launchContext = (surprised: Surprise, npcStats: ReadonlyMap<string, CombatStats>) => ({
    npcStats,
    names,
    creatureStats: new Map((sources?.creatures ?? []).flatMap((option): [string, CombatStats][] => (option.stats ? [[option.ref, option.stats]] : []))),
    partyMembers: new Map(
      parties.parties.map((party) => [party.id, parties.memberships.filter((member) => member.partyId === party.id && member.status === 'active').map((member) => member.characterId)]),
    ),
    characters: new Set(props.records.map((record) => record.id)),
    surprised: new Set<EncounterSide>(surprised === 'none' ? [] : [surprised]),
    unknownName: t.unknownParticipant,
    characterInitMods: initiativeMods,
    locale: props.lang,
  });

  /** Starts a running encounter from a prepared or quick one */
  const start = async (payload: EncounterPayload, surprised: Surprise) => {
    if (!keys) return;
    setBusy(true);
    try {
      const launch = await buildLaunch(payload.participants, launchContext(surprised, await npcStatsFor(payload.participants)));
      const encounterId = await startEncounter(props.campaignId);
      const events: OutgoingEvent[] = [{ scope: 'all', event: { t: 'start', title: payload.name } }];
      if (launch.combatants.length > 0) events.push({ scope: 'all', event: { t: 'join', combatants: launch.combatants } });
      if (launch.stats.length > 0) events.push({ scope: 'gm', event: { t: 'stats', entries: launch.stats } });
      if (payload.notes) events.push({ scope: 'gm', event: { t: 'notes', text: payload.notes } });
      if (launch.initiatives.length > 0) events.push({ scope: 'all', event: { t: 'inits', rolls: launch.initiatives } });
      await appendEvents(props.campaignId, encounterId, keys, events);
      showToast(t.started);
      setEditing(null);
      setStarting(null);
      running.reload();
    } catch (err) {
      console.error('[encounters] Starting failed:', err);
      showToast(t.startFailed, 'danger');
      running.reload();
    } finally {
      setBusy(false);
    }
  };

  /** Adds participants to the running encounter (monsters roll at once) */
  const addToRunning = async (option: SourceOption, label?: string) => {
    const encounter = running.loaded?.encounter;
    if (!keys || !encounter || !running.loaded) return;
    const state = deriveState(running.loaded.events, running.loaded.authority);
    const present = new Set(state.combatants.flatMap((item) => (item.characterId ? [item.characterId] : [])));
    const participant: PreparedParticipant = { key: participantKey(), source: option.source, ref: option.ref, count: 1, side: option.source === 'pc' || option.source === 'party' ? 'players' : 'enemies', ...(label ? { label } : {}) };
    try {
      const launch = await buildLaunch([participant], launchContext('none', await npcStatsFor([participant])), present);
      if (launch.combatants.length === 0) {
        showToast(t.alreadyIn);
        return;
      }
      // Monsters of the same kind are numbered on
      const same = state.combatants.filter((item) => item.name === launch.combatants[0].name || item.name.startsWith(`${launch.combatants[0].name} `)).length;
      if (launch.combatants.length === 1 && launch.combatants[0].kind !== 'pc' && same > 0) launch.combatants[0].name = `${launch.combatants[0].name} ${same + 1}`;
      const events: OutgoingEvent[] = [{ scope: 'all', event: { t: 'join', combatants: launch.combatants } }];
      if (launch.stats.length > 0) events.push({ scope: 'gm', event: { t: 'stats', entries: launch.stats } });
      if (launch.initiatives.length > 0) events.push({ scope: 'all', event: { t: 'inits', rolls: launch.initiatives } });
      await appendEvents(props.campaignId, encounter.id, keys, events);
      showToast(formatMessage(t.joined, { name: label || option.name }));
      running.reload();
    } catch (err) {
      console.error('[encounters] Adding failed:', err);
      showToast(t.run.sendFailed, 'danger');
    }
  };

  const save = async (payload: EncounterPayload) => {
    if (!keys || !editing || 'quick' in editing) return;
    setBusy(true);
    try {
      const previous = editing.id ? (prepared?.find((item) => item.id === editing.id)?.handle ?? null) : null;
      await savePreparedEncounter(props.campaignId, payload, previous, keys, identity);
      showToast(t.saved);
      setEditing(null);
      reload();
    } catch (err) {
      console.error('[encounters] Saving failed:', err);
      showToast(t.saveFailed, 'danger');
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id: string) => {
    try {
      await deletePreparedEncounter(props.campaignId, id);
      showToast(t.deleted);
      reload();
    } catch (err) {
      console.error('[encounters] Deleting failed:', err);
      showToast(t.deleteFailed, 'danger');
    }
  };

  if (failed || running.failed) return <Alert tone="danger">{t.loadFailed}</Alert>;
  if (!prepared || !sources || !keys || !running.loaded) return <Icon name="loader" className="animate-spin text-accent" />;

  const live = running.loaded.encounter ? { ...running.loaded, encounter: running.loaded.encounter } : null;
  if (live) {
    const state = deriveState(live.events, live.authority);
    // Characters and NPCs are single persons: once in the encounter, they can't be added again
    const taken = new Set(
      state.combatants.flatMap((item) => (item.characterId ? [sourceKey('pc', item.characterId)] : item.npcId ? [sourceKey('npc', item.npcId)] : [])),
    );
    return (
      <>
      <OwnCharacterLinks props={props} identity={identity} dictionary={dictionary} sheets={sheets} loaded={live} />
      <EncounterRun
        dictionary={dictionary}
        campaignId={props.campaignId}
        userId={props.userId}
        isDm
        keys={keys}
        initiativeMods={initiativeMods}
        pcAttacks={combat.attacks}
        pcArmor={combat.armor}
        pcConSaves={combat.conSaves}
        loaded={live}
        onChanged={running.reload}
        onLoot={prepareLoot}
        addPanel={<ParticipantPicker t={t} ui={dictionary.ui} options={options} taken={taken} onAdd={(option) => void addToRunning(option)} />}
      />
      </>
    );
  }

  if (editing) {
    if ('quick' in editing) {
      // Quick encounter: every player character of the campaign against what the DM picks
      const initial: EncounterPayload = {
        v: 1,
        name: t.quickName,
        participants: [
          ...(sources.characters ?? []).map((option) => ({ key: participantKey(), source: 'pc' as const, ref: option.ref, count: 1, side: 'players' as const })),
          ...(editing.extra ? [editing.extra] : []),
        ],
      };
      return (
        <section className="space-y-4 rounded-xl border border-line bg-surface p-5">
          <h2 className="font-serif text-xl font-semibold text-heading">{t.quickTitle}</h2>
          <EncounterEditor
            dictionary={dictionary}
            initial={initial}
            options={options}
            nameOf={nameOf}
            busy={busy}
            onSave={(payload) => void start(payload, surprise)}
            onCancel={() => setEditing(null)}
            saveLabel={t.startNow}
            extra={<SurpriseField t={t} value={surprise} onChange={setSurprise} />}
          />
        </section>
      );
    }
    const current = editing.id ? (prepared.find((item) => item.id === editing.id)?.payload ?? null) : null;
    return (
      <section className="space-y-4 rounded-xl border border-line bg-surface p-5">
        <h2 className="font-serif text-xl font-semibold text-heading">{editing.id ? t.editTitle : t.newTitle}</h2>
        <EncounterEditor dictionary={dictionary} initial={current} options={options} nameOf={nameOf} busy={busy} onSave={(payload) => void save(payload)} onCancel={() => setEditing(null)} />
      </section>
    );
  }

  return (
    <section className="space-y-4" aria-labelledby="prepared-encounters">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="prepared-encounters" className="font-serif text-xl font-semibold text-heading">
          {t.prepared}
        </h2>
        <div className="flex flex-wrap gap-2">
          <Button
            icon="swords"
            onClick={() => {
              setSurprise('players');
              setEditing({ quick: true });
            }}
          >
            {t.quickEncounter}
          </Button>
          <Button variant="primary" icon="plus" onClick={() => setEditing({ id: null })}>
            {t.newEncounter}
          </Button>
        </div>
      </div>
      {prepared.length === 0 ? (
        <p className="text-sm text-fg-muted">{t.noPrepared}</p>
      ) : (
        <ul className="space-y-2">
          {prepared.map((item) => (
            <li key={item.id} id={`prepared-${item.id}`} className="space-y-3 rounded-lg border border-line-subtle bg-surface px-4 py-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <p className="font-serif text-base font-semibold text-heading">{item.payload.name}</p>
                  <p className="truncate text-xs text-fg-muted">{summary(item.payload)}</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant="primary"
                    icon="swords"
                    onClick={() => {
                      setSurprise('none');
                      setStarting(starting === item.id ? null : item.id);
                    }}
                  >
                    {t.start}
                  </Button>
                  <Button size="sm" variant="ghost" icon="pencil" onClick={() => setEditing({ id: item.id })}>
                    {t.edit}
                  </Button>
                  <ConfirmButton size="sm" variant="ghost" icon="trash" confirmLabel={t.confirmDelete} onConfirm={() => remove(item.id)} ariaLabel={formatMessage(t.deleteNamed, { name: item.payload.name })}>
                    {t.delete}
                  </ConfirmButton>
                </div>
              </div>
              {starting === item.id && (
                <div className="flex flex-wrap items-end gap-3 border-t border-line-subtle pt-3">
                  <SurpriseField t={t} value={surprise} onChange={setSurprise} />
                  <Button variant="primary" icon="swords" busy={busy} onClick={() => void start(item.payload, surprise)}>
                    {t.startNow}
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function PlayerEncounters({ identity, dictionary, ...props }: EncountersAppProps & { identity: Identity; dictionary: TranslationDictionary }) {
  const t = dictionary.encounters;
  const running = useRunningEncounter(props.campaignId, identity);
  const [keys, setKeys] = useState<CampaignKeys | null>(null);
  useEffect(() => {
    void ensureCampaignKeys(props.campaignId, identity)
      .then(setKeys)
      .catch((err) => console.error('[encounters] Opening the keys failed:', err));
  }, [props.campaignId, identity]);
  const sheets = useCharacterSheets(props, identity, keys);
  const initiativeMods = useMemo(() => new Map([...sheets].map(([id, derived]) => [id, derived.sheet.initiative])), [sheets]);
  const combat = useSheetCombat(sheets, dictionary, props.lang);

  if (running.failed) return <Alert tone="danger">{t.loadFailed}</Alert>;
  if (!running.loaded || !keys) return <Icon name="loader" className="animate-spin text-accent" />;
  if (!running.loaded.encounter) return <p className="text-sm text-fg-muted">{t.playerWaiting}</p>;
  return (
    <>
    <OwnCharacterLinks props={props} identity={identity} dictionary={dictionary} sheets={sheets} loaded={running.loaded} />
    <EncounterRun
      dictionary={dictionary}
      campaignId={props.campaignId}
      userId={props.userId}
      isDm={false}
      keys={keys}
      initiativeMods={initiativeMods}
      pcAttacks={combat.attacks}
      pcArmor={combat.armor}
      pcConSaves={combat.conSaves}
      loaded={{ ...running.loaded, encounter: running.loaded.encounter }}
      onChanged={running.reload}
    />
    </>
  );
}

export default function EncountersApp(props: EncountersAppProps) {
  const dictionary = getTranslations(props.lang);
  return (
    <IdentityGate userId={props.userId} labels={dictionary.identity}>
      {(identity) => (props.isDm ? <DmEncounters {...props} identity={identity} dictionary={dictionary} /> : <PlayerEncounters {...props} identity={identity} dictionary={dictionary} />)}
    </IdentityGate>
  );
}
