/**
 * Encounters page (phase P5): DM roles prepare encounters (P5c) and run
 * them (P5d); players follow the running one. Prepared encounters are
 * DM-only campaign content, decrypted in the browser.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import ConfirmButton from '../base/ConfirmButton';
import Icon from '../base/Icon';
import IdentityGate from '../identity/IdentityGate';
import { getTranslations, type Locale } from '../../i18n';
import type { TranslationDictionary } from '../../i18n/en';
import type { Identity } from '../../lib/crypto/identity';
import type { CampaignCharacterRecord } from '../../lib/characters/wire';
import { ensureCampaignKeys, type CampaignKeys } from '../../lib/campaign/keys';
import { useRealtime } from '../../lib/realtime/useRealtime';
import { formatMessage } from '../../lib/ui/format';
import { showToast } from '../../lib/ui/toast';
import type { EncounterPayload, ParticipantSource, PreparedParticipant } from '../../lib/encounters/prepared';
import {
  deletePreparedEncounter,
  loadEncounterSources,
  loadPreparedEncounters,
  savePreparedEncounter,
  sourceKey,
  type EncounterSources,
  type OpenEncounter,
  type SourceOption,
} from '../../lib/encounters/sources';
import { usePartyData } from '../campaign/workspace/CampaignParties';
import EncounterEditor from './EncounterEditor';

interface EncountersAppProps {
  lang: Locale;
  userId: string;
  campaignId: string;
  isDm: boolean;
  records: CampaignCharacterRecord[];
}

const LIVE_TABLES = ['campaign_content'] as const;

type Editing = { id: string | null } | null;

function DmEncounters({ identity, dictionary, ...props }: EncountersAppProps & { identity: Identity; dictionary: TranslationDictionary }) {
  const t = dictionary.encounters;
  const [keys, setKeys] = useState<CampaignKeys | null>(null);
  const [prepared, setPrepared] = useState<OpenEncounter[] | null>(null);
  const [sources, setSources] = useState<EncounterSources | null>(null);
  const [failed, setFailed] = useState(false);
  const [editing, setEditing] = useState<Editing>(null);
  const [busy, setBusy] = useState(false);
  const [run, setRun] = useState(0);
  const parties = usePartyData(props.campaignId, identity, props.lang);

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
  useRealtime(props.campaignId, LIVE_TABLES, reload, { throttleMs: 1000, enabled: editing === null });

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

  const save = async (payload: EncounterPayload) => {
    if (!keys || !editing) return;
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

  if (failed) return <Alert tone="danger">{t.loadFailed}</Alert>;
  if (!prepared || !sources) return <Icon name="loader" className="animate-spin text-accent" />;

  if (editing) {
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
        <Button variant="primary" icon="plus" onClick={() => setEditing({ id: null })}>
          {t.newEncounter}
        </Button>
      </div>
      {prepared.length === 0 ? (
        <p className="text-sm text-fg-muted">{t.noPrepared}</p>
      ) : (
        <ul className="space-y-2">
          {prepared.map((item) => (
            <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line-subtle bg-surface px-4 py-3">
              <div className="min-w-0 flex-1">
                <p className="font-serif text-base font-semibold text-heading">{item.payload.name}</p>
                <p className="truncate text-xs text-fg-muted">{summary(item.payload)}</p>
              </div>
              <div className="flex gap-2">
                <Button size="sm" variant="ghost" icon="pencil" onClick={() => setEditing({ id: item.id })}>
                  {t.edit}
                </Button>
                <ConfirmButton size="sm" variant="ghost" icon="trash" confirmLabel={t.confirmDelete} onConfirm={() => remove(item.id)} ariaLabel={formatMessage(t.deleteNamed, { name: item.payload.name })}>
                  {t.delete}
                </ConfirmButton>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function PlayerEncounters({ dictionary }: { dictionary: TranslationDictionary }) {
  return <p className="text-sm text-fg-muted">{dictionary.encounters.playerWaiting}</p>;
}

export default function EncountersApp(props: EncountersAppProps) {
  const dictionary = getTranslations(props.lang);
  return (
    <IdentityGate userId={props.userId} labels={dictionary.identity}>
      {(identity) => (props.isDm ? <DmEncounters {...props} identity={identity} dictionary={dictionary} /> : <PlayerEncounters dictionary={dictionary} />)}
    </IdentityGate>
  );
}
