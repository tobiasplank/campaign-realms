/**
 * NPCs of a campaign as a table or as cards (player management, tab "NPCs";
 * plan 20261211_plan_phaseP2e_npcs). DM roles create NPCs, reveal or hide
 * them, assign them to a member and add them to parties. Members see the
 * NPCs that are revealed, assigned to them or in one of their parties; an
 * unrevealed NPC shows as "unknown member".
 */
import { Fragment, useCallback, useEffect, useState, type ReactNode } from 'react';
import Alert from '../../base/Alert';
import Button from '../../base/Button';
import ConfirmButton from '../../base/ConfirmButton';
import Icon from '../../base/Icon';
import { later } from '../../base/Later';
import Tag from '../../base/Tag';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/campaign';
import '../../../i18n/parts/npcs';
import '../../../i18n/parts/players';
import type { Identity } from '../../../lib/crypto/identity';
import { ensureCampaignKeys, type CampaignKeys } from '../../../lib/campaign/keys';
import { useRealtime } from '../../../lib/realtime/useRealtime';
import { showToast } from '../../../lib/ui/toast';
import CharacterAvatar from '../../character/CharacterAvatar';
import { formatMessage } from '../../../lib/ui/format';
import { campaignPlayersPath } from '../../../lib/campaign/paths';
import type { CharacterCardSection } from '../../../lib/rules/srd521/parse';
import { fetchNpcs, openNpcSection } from '../../../lib/npcs/client';
import { assignNpc, NpcNotesKept, setNpcRevealed } from '../../../lib/npcs/saving';
import type { NpcListResponse, NpcRecord } from '../../../lib/npcs/wire';
import type { CampaignPlayer } from '../../../lib/characters/server';
import { PartyLine } from '../workspace/CampaignParties';
import type { usePartyData } from '../workspace/usePartyData';
import { canBringCharacters } from '../../../lib/rbac';
import NpcAssignPanel from './NpcAssignPanel';
import ViewToggle, { useOverviewView } from './ViewToggle';

const LIVE_TABLES = ['characters', 'campaign_npcs', 'character_key_grants', 'campaign_party_members'] as const;

interface NpcRow {
  record: NpcRecord;
  /** null when the card can't be opened (hidden from this member) */
  card: CharacterCardSection | null;
}

interface Props {
  campaignId: string;
  campaignPublicId: string;
  lang: string;
  isDm: boolean;
  identity: Identity;
  members: CampaignPlayer[];
  parties: ReturnType<typeof usePartyData>;
  /** NPC parties, shown above the NPCs that are in no party */
  partySection?: ReactNode;
  dictionary: TranslationDictionary;
}

const NpcCreateDialog = later(() => import('./NpcCreateDialog'));

export default function NpcOverview({ campaignId, campaignPublicId, lang, isDm, identity, members, parties, partySection, dictionary }: Props) {
  const t = dictionary.npcs;
  const [view, setView] = useOverviewView('realm.players.npcs.view');
  const [list, setList] = useState<NpcListResponse | null>(null);
  const [rows, setRows] = useState<NpcRow[] | null>(null);
  const [keys, setKeys] = useState<CampaignKeys | null>(null);
  const [failed, setFailed] = useState(false);
  const [creating, setCreating] = useState(false);
  const [open, setOpen] = useState<string | null>(null);

  // "Create NPC" on the campaign dashboard links here with ?new=1
  useEffect(() => {
    if (!isDm) return;
    const url = new URL(window.location.href);
    if (url.searchParams.get('new') !== '1') return;
    setCreating(true);
    url.searchParams.delete('new');
    window.history.replaceState(null, '', url);
  }, [isDm]);

  const load = useCallback(async () => {
    try {
      const [next, campaignKeys] = await Promise.all([fetchNpcs(campaignId), ensureCampaignKeys(campaignId, identity)]);
      const opened = await Promise.all(
        next.records.map(async (record): Promise<NpcRow> => {
          const card = await openNpcSection(record, 'card', next, campaignKeys, identity).catch(() => null);
          return { record, card: card?.ok ? card.value : null };
        }),
      );
      setList(next);
      setKeys(campaignKeys);
      setRows(opened);
      setFailed(false);
    } catch (err) {
      console.error('[npcs] Loading failed:', err);
      setFailed(true);
    }
  }, [campaignId, identity]);

  useEffect(() => {
    void load();
  }, [load]);
  useRealtime(campaignId, LIVE_TABLES, () => void load(), { throttleMs: 1500 });

  // With a party section the list below it holds the NPCs in no party
  const inParty = new Set(parties.memberships.map((membership) => membership.characterId));
  const shown = rows && partySection ? rows.filter((row) => !inParty.has(row.record.id)) : rows;

  const memberName = (id: string | null) => (id ? members.find((member) => member.id === id)?.name || dictionary.players.unnamedMember : null);
  const nameOf = (row: NpcRow) => (row.card ? row.card.name || t.unnamed : t.unknown);
  // Hidden NPCs stay plain text: there is nothing to open
  const nameLink = (row: NpcRow) =>
    row.card ? (
      <a className="font-semibold text-fg underline-offset-4 hover:text-accent hover:underline" href={`${campaignPlayersPath(campaignPublicId)}/npcs/${row.record.publicId}`}>
        {nameOf(row)}
      </a>
    ) : (
      nameOf(row)
    );

  const act = async (action: () => Promise<unknown>, message: string) => {
    try {
      await action();
      showToast(message);
      await load();
    } catch (err) {
      console.error('[npcs] Action failed:', err);
      showToast(err instanceof NpcNotesKept ? t.notesKept : t.failedAction, 'danger');
    }
  };

  const assignment = (row: NpcRow) => {
    const name = memberName(row.record.settings.controllerId);
    return name ? formatMessage(t.playedBy, { name }) : t.withDm;
  };

  const visibility = (row: NpcRow) =>
    // A tag only marks what differs from the normal case
    row.record.settings.revealed ? null : <Tag variant="neutral">{t.hidden}</Tag>;

  // Opened by few, so it loads with the click
  const remove = async ({ record, card }: NpcRow) => {
    if (keys) await (await import('../../../lib/npcs/secretStore')).deleteNpcWithSecret(record, keys, identity, card?.portrait ?? null);
  };

  const actions = (row: NpcRow) =>
    isDm ? (
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="realm-details-link" aria-expanded={open === row.record.id} onClick={() => setOpen(open === row.record.id ? null : row.record.id)}>
          {t.assign}
        </button>
        {keys && list && (
          <Button
            size="sm"
            variant="ghost"
            icon={row.record.settings.revealed ? 'eye-off' : 'eye'}
            onClick={() =>
              void act(
                () => setNpcRevealed(row.record, !row.record.settings.revealed, list, keys, identity),
                row.record.settings.revealed ? t.hiddenToast : t.revealedToast,
              )
            }
          >
            {row.record.settings.revealed ? t.hide : t.reveal}
          </Button>
        )}
        <ConfirmButton size="sm" variant="danger" icon="trash" confirmLabel={t.deleteConfirm} onConfirm={() => act(() => remove(row), t.deleted)}>
          {t.delete}
        </ConfirmButton>
      </div>
    ) : null;

  const details = (row: NpcRow) =>
    keys && list ? (
      <div className="rounded-lg border border-line-subtle bg-surface-sunken p-3">
        <NpcAssignPanel
          record={row.record}
          members={members.filter((member) => canBringCharacters(member.role))}
          dictionary={dictionary}
          campaignId={campaignId}
          parties={parties}
          onSave={(target, canPlay) => act(() => assignNpc(row.record, target, canPlay, list, keys, identity), t.assigned)}
        />
      </div>
    ) : null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-fg-muted max-w-3xl">{isDm ? t.intro : t.introPlayer}</p>
        <div className="flex flex-wrap items-center gap-3">
          <ViewToggle value={view} onChange={setView} labels={dictionary.players.view} />
          {isDm && (
            <Button variant="primary" icon="plus" onClick={() => setCreating(true)}>
              {t.create}
            </Button>
          )}
        </div>
      </div>

      {failed && <Alert tone="danger">{t.failed}</Alert>}

      {creating && keys && <NpcCreateDialog campaignId={campaignId} campaignPublicId={campaignPublicId} keys={keys} identity={identity} lang={lang} onClose={() => setCreating(false)} dictionary={dictionary} />}

      {partySection}

      {partySection && shown && shown.length > 0 && <h2 className="font-serif text-lg font-bold text-heading">{t.withoutParty}</h2>}

      {!rows && !failed ? (
        <p className="flex items-center gap-2 text-sm text-fg-muted">
          <Icon name="loader" className="animate-spin text-accent" />
          {t.loading}
        </p>
      ) : rows && rows.length === 0 ? (
        <p className="text-sm text-fg-muted">{isDm ? t.empty : t.emptyPlayer}</p>
      ) : !shown || shown.length === 0 ? null : view === 'table' ? (
        <div className="overflow-x-auto rounded-xl border border-line realm-surface">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-fg-muted whitespace-nowrap">
                <th className="px-4 py-2 font-medium">{t.columns.name}</th>
                <th className="px-4 py-2 font-medium">{t.columns.role}</th>
                <th className="px-4 py-2 font-medium">{t.columns.assigned}</th>
                <th className="px-4 py-2 font-medium">{t.columns.parties}</th>
                {isDm && <th className="px-4 py-2 font-medium">{t.columns.state}</th>}
                {isDm && (
                  <th className="px-4 py-2 font-medium">
                    <span className="sr-only">{t.columns.actions}</span>
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {shown.map((row) => (
                <Fragment key={row.record.id}>
                  <tr className="border-t border-line-subtle align-top">
                    <td className="px-4 py-3 font-semibold text-fg">{nameLink(row)}</td>
                    <td className="px-4 py-3 text-fg-secondary">{row.card?.classLabel ?? ''}</td>
                    <td className="px-4 py-3 text-fg-secondary">{assignment(row)}</td>
                    <td className="px-4 py-3">
                      <PartyLine characterId={row.record.id} data={parties} labels={dictionary.parties} />
                    </td>
                    {isDm && <td className="px-4 py-3">{visibility(row)}</td>}
                    {isDm && <td className="px-4 py-3">{actions(row)}</td>}
                  </tr>
                  {isDm && open === row.record.id && (
                    <tr>
                      <td colSpan={6} className="px-4 pb-3">
                        {details(row)}
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {shown.map((row) => (
            <li key={row.record.id} className="rounded-xl border border-line realm-surface p-4 space-y-3">
              <div className="flex items-start gap-3">
                <CharacterAvatar portrait={row.card?.portrait ?? null} art={row.card?.art} />
                <div className="min-w-0 flex-1 space-y-0.5">
                  <p className="font-semibold text-fg truncate">{nameLink(row)}</p>
                  {row.card?.classLabel && <p className="text-xs text-fg-muted">{row.card.classLabel}</p>}
                  <p className="flex items-center gap-1.5 text-xs text-fg-secondary">
                    <Icon name="user" className="text-fg-faint" />
                    {assignment(row)}
                  </p>
                  <PartyLine characterId={row.record.id} data={parties} labels={dictionary.parties} />
                </div>
                {isDm && visibility(row)}
              </div>
              {actions(row)}
              {isDm && open === row.record.id && details(row)}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
