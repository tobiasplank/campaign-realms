/**
 * NPCs of a campaign by party, as cards or as a table (players page, area
 * "NPCs"; plan 20261211_plan_phaseP2e_npcs; redesign, stage 9). DM roles
 * create NPCs, reveal or hide them, assign them to a member and add them to
 * parties. Members see the NPCs that are revealed or that they play; one they
 * only travel with shows as "unknown member" in their party on the characters
 * page and not here.
 */
import { useEffect, useState } from 'react';
import type { ActionMenuItem } from '../../base/ActionMenu';
import Alert from '../../base/Alert';
import Button from '../../base/Button';
import ConfirmDialog from '../../base/ConfirmDialog';
import Dialog from '../../base/Dialog';
import { later } from '../../base/Later';
import { LoadingNote } from '../../base/Placeholder';
import SearchField from '../../base/SearchField';
import '../../../i18n/parts/campaign';
import '../../../i18n/parts/npcs';
import '../../../i18n/parts/players';
import type { CampaignPlayer } from '../../../lib/characters/server';
import { npcsForPlayer } from '../../../lib/campaign/parties';
import { npcPath } from '../../../lib/campaign/paths';
import { assignNpc, NpcNotesKept, setNpcRevealed } from '../../../lib/npcs/saving';
import { canBringCharacters } from '../../../lib/rbac';
import { formatMessage } from '../../../lib/ui/format';
import { showToast } from '../../../lib/ui/toast';
import CountLine from './CountLine';
import Roster, { counted, type RosterShared } from './Roster';
import type { NpcSummary, Npcs } from './useNpcs';
import ViewToggle, { useOverviewView } from './ViewToggle';
import '../../../styles/campaign.css';
import '../../../styles/party.css';

// Loaded when they are shown (fix plan S8)
const NpcCreateDialog = later(() => import('./NpcCreateDialog'));
const NpcAssignPanel = later(() => import('./NpcAssignPanel'), { spinner: true });

const same = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase();

export default function NpcOverview({ shared: page, npcs: { npcs: all, loaded, failed, reload }, members }: { shared: RosterShared; npcs: Npcs; members: CampaignPlayer[] }) {
  const { npcs, memberships } = page.isDm ? { npcs: all, memberships: page.parties.memberships } : npcsForPlayer(all, page.parties.memberships, { userId: page.userId, characters: new Set(page.records.map(({ id }) => id)) });
  const shared: RosterShared = { ...page, npcs, parties: { ...page.parties, memberships } };
  const { campaignId, campaignPublicId, lang, isDm, identity, dictionary } = shared;
  const t = dictionary.npcs;
  const [view, setView] = useOverviewView('realm.players.npcs.view');
  const [query, setQuery] = useState('');
  const [creating, setCreating] = useState<'npc' | 'party' | null>(null);
  const [assigning, setAssigning] = useState<NpcSummary | null>(null);
  const [deleting, setDeleting] = useState<NpcSummary | null>(null);
  const [busy, setBusy] = useState(false);

  // "Create NPC" on the campaign dashboard links here with ?new=1
  useEffect(() => {
    if (!isDm) return;
    const url = new URL(window.location.href);
    if (url.searchParams.get('new') !== '1') return;
    setCreating('npc');
    url.searchParams.delete('new');
    window.history.replaceState(null, '', url);
  }, [isDm]);

  const act = async (action: () => Promise<unknown>, message: string) => {
    setBusy(true);
    try {
      await action();
      showToast(message);
      setAssigning(null);
      setDeleting(null);
      reload();
    } catch (err) {
      console.error('[npcs] Action failed:', err);
      showToast(err instanceof NpcNotesKept ? t.notesKept : t.failedAction, 'danger');
    } finally {
      setBusy(false);
    }
  };
  // Opened by few, so it loads with the click
  const remove = async ({ record, portrait }: NpcSummary) => {
    if (loaded) await (await import('../../../lib/npcs/secretStore')).deleteNpcWithSecret(record, loaded.keys, identity, portrait);
  };

  const byId = new Map(npcs.map((npc) => [npc.id, npc]));
  const itemsOf = (npc: NpcSummary): ActionMenuItem[] => {
    if (!isDm || !loaded) return [];
    const { list, keys } = loaded;
    return [
      { id: 'edit', label: t.editNpc, icon: 'pencil', href: npcPath(campaignPublicId, npc.publicId) },
      {
        id: 'reveal',
        label: npc.revealed ? t.hide : t.reveal,
        icon: npc.revealed ? 'eye-off' : 'eye',
        onSelect: () => void act(() => setNpcRevealed(npc.record, !npc.revealed, list, keys, identity), npc.revealed ? t.hiddenToast : t.revealedToast),
      },
      { id: 'assign', label: t.assign, icon: 'user-plus', onSelect: () => setAssigning(npc) },
      { id: 'delete', label: t.delete, icon: 'trash', tone: 'danger', separated: true, onSelect: () => setDeleting(npc) },
    ];
  };
  const leader = (id: string) => members.find((member) => member.id === id)?.name || dictionary.players.unnamedMember;
  const wanted = same(query.trim());
  const create = (className: string) =>
    isDm && (
      <div className={className}>
        <Button variant="primary" icon="plus" className="max-lg:w-full" aria-haspopup="dialog" disabled={!loaded} onClick={() => setCreating('npc')}>
          {t.create}
        </Button>
      </div>
    );

  return (
    <div className="space-y-6">
      <CountLine text={loaded && (npcs.length > 0 || isDm) ? counted(npcs.length, dictionary.players.counts.npcs) : ''} label={dictionary.players.moreActions} items={isDm ? [{ id: 'party', label: dictionary.parties.create, icon: 'flag', onSelect: () => setCreating('party') }] : []} />
      <div className="realm-module-top">
        {npcs.length > 0 && (
          <div className="realm-module-search">
            <SearchField label={t.search} hideLabel placeholder={t.search} clearLabel={t.searchClear} value={query} onChange={setQuery} />
          </div>
        )}
        <div className="realm-picture-actions realm-group-ways max-md:hidden!">
          <ViewToggle value={view} onChange={setView} labels={dictionary.players.view} />
          {isDm && (
            <Button variant="ghost" aria-haspopup="dialog" onClick={() => setCreating('party')}>
              {dictionary.parties.create}
            </Button>
          )}
          {create('max-lg:hidden')}
        </div>
      </div>
      {!isDm && <p className="max-w-2xl text-fg-secondary">{t.introPlayer}</p>}
      {failed && <Alert tone="danger">{t.failed}</Alert>}
      {!loaded ? (
        !failed && <LoadingNote>{t.loading}</LoadingNote>
      ) : (
        <Roster
          {...shared}
          cast="npc"
          view={view}
          shape="wide"
          columns={{ name: t.columns.name, what: t.columns.role, role: t.columns.assigned, state: t.columns.state }}
          adds={(id) => {
            const npc = byId.get(id);
            if (!npc) return null;
            return {
              items: itemsOf(npc),
              ...(npc.controllerId ? { role: formatMessage(t.playedBy, { name: leader(npc.controllerId) }) } : {}),
              // Said only where it differs from the normal case
              ...(isDm && !npc.revealed ? { state: <span className="font-semibold text-gold">{t.hidden}</span> } : {}),
            };
          }}
          matches={wanted ? (person) => same(`${person.name} ${person.what ?? ''}`).includes(wanted) : undefined}
          creating={creating === 'party'}
          onCreated={() => setCreating(null)}
          withoutParty={t.withoutParty}
          elsewhere={t.inCharacterParties}
          empty={<p className="text-fg-secondary">{isDm ? t.empty : t.emptyPlayer}</p>}
          noMatches={formatMessage(t.noMatches, { query: query.trim() })}
        />
      )}
      {create('realm-module-new lg:hidden')}

      {creating === 'npc' && loaded && <NpcCreateDialog campaignId={campaignId} campaignPublicId={campaignPublicId} keys={loaded.keys} identity={identity} lang={lang} onClose={() => setCreating(null)} dictionary={dictionary} />}
      {assigning && loaded && (
        <Dialog open size="sm" title={assigning.name || t.unnamed} description={t.assignTitle} onClose={() => setAssigning(null)} closeLabel={dictionary.roster.close}>
          <NpcAssignPanel
            record={assigning.record}
            members={members.filter((member) => canBringCharacters(member.role))}
            dictionary={dictionary}
            campaignId={campaignId}
            parties={null}
            onSave={(target, canPlay) => act(() => assignNpc(assigning.record, target, canPlay, loaded.list, loaded.keys, identity), t.assigned)}
          />
        </Dialog>
      )}
      <ConfirmDialog
        open={deleting !== null}
        title={formatMessage(t.deleteTitle, { name: deleting?.name || t.unnamed })}
        keepLabel={t.keep}
        label={t.deleteForGood}
        closeLabel={dictionary.roster.close}
        busy={busy}
        onConfirm={() => deleting && void act(() => remove(deleting), t.deleted)}
        onClose={() => setDeleting(null)}
      >
        {t.deleteText}
      </ConfirmDialog>
    </div>
  );
}
