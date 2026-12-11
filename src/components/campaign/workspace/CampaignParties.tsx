/**
 * Adventuring parties on the campaign page (plan section 7.10, phase 10d):
 *
 * - a filter above the character lists (all, one party),
 * - party management for DM roles (create, rename, dissolve),
 * - per character: its parties, joining and leaving. DM roles add directly
 *   and accept requests; players ask for their own characters to join.
 */
import { useCallback, useEffect, useState } from 'react';
import Button from '../../base/Button';
import ConfirmButton from '../../base/ConfirmButton';
import Checkbox from '../../base/Checkbox';
import Icon from '../../base/Icon';
import Tag from '../../base/Tag';
import TextField from '../../base/TextField';
import type { TranslationDictionary } from '../../../i18n/en';
import type { Identity } from '../../../lib/crypto/identity';
import { cachedCampaignKeys, ensureCampaignKeys } from '../../../lib/campaign/keys';
import { localize, type LocalizedText } from '../../../lib/srd/content';
import {
  acceptPartyRequest,
  deleteParty,
  fetchMemberships,
  forgetParty,
  joinParty,
  leaveParty,
  loadParties,
  PARTY_LIMITS,
  saveParty,
  type OpenParty,
  type PartyMembership,
} from '../../../lib/campaign/parties';
import { updateRulesetManifest } from '../../../lib/campaignContent/library';
import { fetchCampaignContent, openCampaignContent } from '../../../lib/campaignContent/client';
import { formatMessage } from '../../../lib/ui/format';
import { showToast } from '../../../lib/ui/toast';
import { useRealtime } from '../../../lib/realtime/useRealtime';

type Labels = TranslationDictionary['parties'];

export interface PartyData {
  parties: OpenParty[];
  memberships: PartyMembership[];
  /** null while loading or when the parties can't be opened */
  ready: boolean;
  /** Loading failed; `reload` tries again */
  failed: boolean;
  reload: () => void;
  nameOf: (text: LocalizedText) => string;
}

const PARTY_TABLES = ['campaign_content', 'campaign_party_members'] as const;

/** Parties and memberships of a campaign, kept current through change signals */
export function usePartyData(campaignId: string, identity: Identity, locale: string): PartyData {
  const [parties, setParties] = useState<OpenParty[]>([]);
  const [memberships, setMemberships] = useState<PartyMembership[]>([]);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [run, setRun] = useState(0);
  const nameOf = useCallback((text: LocalizedText) => localize(text, locale, ['en']), [locale]);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const keys = cachedCampaignKeys(campaignId) ?? (await ensureCampaignKeys(campaignId, identity));
        const [loaded, rows] = await Promise.all([loadParties(campaignId, keys, identity, nameOf), fetchMemberships(campaignId)]);
        if (!active) return;
        setParties(loaded);
        setMemberships(rows);
        setReady(true);
        setFailed(false);
      } catch (err) {
        console.error('[parties] Loading the parties failed:', err);
        if (active) setFailed(true);
      }
    })();
    return () => {
      active = false;
    };
  }, [campaignId, identity, nameOf, run]);

  const reload = useCallback(() => setRun((count) => count + 1), []);
  useRealtime(campaignId, PARTY_TABLES, reload, { throttleMs: 1000 });
  return { parties, memberships, ready, failed, reload, nameOf };
}

/** Filter chips: all characters or one party */
export function PartyFilter({ data, value, onChange, labels }: { data: PartyData; value: string | null; onChange: (party: string | null) => void; labels: Labels }) {
  if (data.parties.length === 0) return null;
  const chip = (id: string | null, label: string) => (
    <button
      key={id ?? 'all'}
      type="button"
      aria-pressed={value === id}
      onClick={() => onChange(id)}
      className={`rounded-full border px-3 py-1 text-xs transition-colors ${value === id ? 'border-line-accent bg-surface-hover text-accent' : 'border-line-subtle text-fg-secondary hover:bg-surface-hover'}`}
    >
      {label}
    </button>
  );
  return (
    <div role="group" aria-label={labels.filterLabel} className="flex flex-wrap items-center gap-2">
      {chip(null, labels.filterAll)}
      {data.parties.map((party) => chip(party.id, data.nameOf(party.name)))}
    </div>
  );
}

/**
 * Dissolves a party: its unlocks end with it (plan section 7.9), so the
 * ruleset manifest forgets the party first; without a manifest there are none.
 */
export async function dissolveParty(campaignId: string, identity: Identity, partyId: string): Promise<void> {
  const keys = cachedCampaignKeys(campaignId) ?? (await ensureCampaignKeys(campaignId, identity));
  const records = await fetchCampaignContent(campaignId, ['ruleset']);
  const record = records[0];
  if (record) {
    const result = await openCampaignContent(record, keys, identity);
    if (result.ok && result.value.kind === 'ruleset') {
      await updateRulesetManifest(campaignId, keys, identity, { manifest: result.value.payload, handle: result.handle }, (manifest) => forgetParty(manifest, partyId));
    }
  }
  await deleteParty(campaignId, partyId);
}

/** Form to create a party or change its name and description (DM roles) */
export function PartyForm({
  campaignId,
  identity,
  locale,
  party,
  data,
  labels,
  onDone,
}: {
  campaignId: string;
  identity: Identity;
  locale: string;
  /** null: a new party */
  party: OpenParty | null;
  data: PartyData;
  labels: Labels;
  onDone: () => void;
}) {
  const [name, setName] = useState(party ? data.nameOf(party.name) : '');
  const [description, setDescription] = useState(party ? data.nameOf(party.description) : '');
  const [busy, setBusy] = useState(false);
  const [nameError, setNameError] = useState(false);

  const save = async () => {
    if (!name.trim()) {
      setNameError(true);
      return;
    }
    setBusy(true);
    try {
      const keys = cachedCampaignKeys(campaignId) ?? (await ensureCampaignKeys(campaignId, identity));
      await saveParty(campaignId, { previous: party, locale, name, description }, keys, identity);
      showToast(party ? labels.renamed : labels.created);
      data.reload();
      onDone();
    } catch (err) {
      console.error('[parties] Saving a party failed:', err);
      showToast(labels.failed, 'danger');
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <TextField
        label={labels.name}
        value={name}
        maxLength={PARTY_LIMITS.name}
        required
        error={nameError ? labels.nameRequired : null}
        onChange={(value) => {
          setNameError(false);
          setName(value);
        }}
      />
      <TextField label={labels.description} value={description} rows={2} maxLength={PARTY_LIMITS.description} onChange={setDescription} />
      <div className="flex justify-end gap-2">
        <Button variant="ghost" size="sm" onClick={onDone}>
          {labels.cancel}
        </Button>
        <Button variant="primary" size="sm" icon="check" type="submit" busy={busy}>
          {labels.save}
        </Button>
      </div>
    </form>
  );
}

/** Create, rename and dissolve parties (DM roles) */
export function PartyManager({ campaignId, identity, locale, data, labels }: { campaignId: string; identity: Identity; locale: string; data: PartyData; labels: Labels }) {
  // undefined: no form; null: a new party
  const [editing, setEditing] = useState<OpenParty | null | undefined>(undefined);
  const [busy, setBusy] = useState<string | null>(null);

  const dissolve = async (party: OpenParty) => {
    setBusy(party.id);
    try {
      await dissolveParty(campaignId, identity, party.id);
      showToast(labels.dissolved);
      data.reload();
    } catch (err) {
      console.error('[parties] Dissolving a party failed:', err);
      showToast(labels.failed, 'danger');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-3 rounded-xl border border-line-subtle bg-surface-sunken p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="max-w-2xl text-xs text-fg-muted">{labels.manageIntro}</p>
        {editing === undefined && (
          <Button variant="secondary" size="sm" icon="plus" onClick={() => setEditing(null)}>
            {labels.create}
          </Button>
        )}
      </div>

      {data.parties.length > 0 && (
        <ul className="divide-y divide-line-subtle">
          {data.parties.map((party) => (
            <li key={party.id} className="flex flex-wrap items-center justify-between gap-3 py-2">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-fg">{data.nameOf(party.name)}</p>
                {data.nameOf(party.description) && <p className="text-xs text-fg-muted">{data.nameOf(party.description)}</p>}
              </div>
              <div className="flex gap-2">
                <Button variant="ghost" size="sm" icon="pencil" onClick={() => setEditing(party)}>
                  {labels.rename}
                </Button>
                <ConfirmButton variant="ghost" size="sm" icon="trash" confirmLabel={labels.dissolveConfirm} busy={busy === party.id} onConfirm={() => dissolve(party)}>
                  {labels.dissolve}
                </ConfirmButton>
              </div>
            </li>
          ))}
        </ul>
      )}

      {editing !== undefined && (
        <PartyForm
          key={editing?.id ?? 'new'}
          campaignId={campaignId}
          identity={identity}
          locale={locale}
          party={editing}
          data={data}
          labels={labels}
          onDone={() => setEditing(undefined)}
        />
      )}
    </div>
  );
}

/** A character's parties as a short line */
export function PartyLine({ characterId, data, labels }: { characterId: string; data: PartyData; labels: Labels }) {
  const rows = data.memberships.filter((row) => row.characterId === characterId);
  if (rows.length === 0) return null;
  const names = new Map(data.parties.map((party) => [party.id, data.nameOf(party.name)]));
  return (
    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-fg-muted">
      <Icon name="flag" className="text-fg-faint" />
      {rows.map((row) => (
        <span key={row.partyId}>
          {names.get(row.partyId) ?? labels.unknownParty}
          {row.status === 'requested' && ` (${labels.requestedShort})`}
        </span>
      ))}
    </p>
  );
}

/**
 * Join and leave for one character. DM roles add and remove directly and
 * accept requests; the owner asks to join and leaves.
 */
export function PartyAssign({ campaignId, characterId, isDm, data, labels }: { campaignId: string; characterId: string; isDm: boolean; data: PartyData; labels: Labels }) {
  const [busy, setBusy] = useState<string | null>(null);
  const status = new Map(data.memberships.filter((row) => row.characterId === characterId).map((row) => [row.partyId, row.status]));

  const run = async <T,>(partyId: string, action: () => Promise<T>, message: string | ((result: T) => string)) => {
    setBusy(partyId);
    try {
      const result = await action();
      showToast(typeof message === 'string' ? message : message(result));
      data.reload();
    } catch (err) {
      console.error('[parties] Changing a membership failed:', err);
      showToast(labels.failed, 'danger');
    } finally {
      setBusy(null);
    }
  };

  if (data.parties.length === 0) return <p className="text-xs text-fg-muted">{isDm ? labels.noPartiesDm : labels.noParties}</p>;
  return (
    <ul className="space-y-2">
      {data.parties.map((party) => {
        const current = status.get(party.id);
        const name = data.nameOf(party.name);
        return (
          <li key={party.id} className="flex flex-wrap items-center justify-between gap-2">
            <Checkbox
              checked={current !== undefined}
              disabled={busy === party.id}
              label={name}
              onChange={(checked) =>
                checked
                  ? void run(party.id, () => joinParty(campaignId, party.id, characterId), (row) => formatMessage(row.status === 'active' ? labels.added : labels.requestSent, { party: name }))
                  : void run(party.id, () => leaveParty(campaignId, party.id, characterId), formatMessage(labels.left, { party: name }))
              }
            />
            {current === 'requested' && (
              <span className="flex items-center gap-2">
                <Tag variant="warning">{labels.requested}</Tag>
                {isDm && (
                  <Button variant="secondary" size="sm" icon="check" busy={busy === party.id} onClick={() => void run(party.id, () => acceptPartyRequest(campaignId, party.id, characterId), formatMessage(labels.accepted, { party: name }))}>
                    {labels.accept}
                  </Button>
                )}
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}
