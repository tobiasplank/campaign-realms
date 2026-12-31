/**
 * One adventuring party on the players pages: its emblem, name and leader,
 * what DM roles may do with it, the vote and the way to its storage; its
 * members are the children. Every change opens a window of its own.
 */
import { useState, type ReactNode } from 'react';
import ActionMenu, { type ActionMenuItem } from '../../base/ActionMenu';
import Button from '../../base/Button';
import Checkbox from '../../base/Checkbox';
import ConfirmDialog from '../../base/ConfirmDialog';
import Dialog from '../../base/Dialog';
import Icon from '../../base/Icon';
import { later } from '../../base/Later';
import { useWikiImage } from '../../codex/useWikiImage';
import type { Locale } from '../../../i18n';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/base';
import '../../../i18n/parts/campaign';
import '../../../i18n/parts/npcs';
import '../../../i18n/parts/players';
import type { PartyPicture } from '../../../lib/campaign/party';
import { joinParty, type OpenParty } from '../../../lib/campaign/parties';
import { partyAnchor } from '../../../lib/campaign/paths';
import { changeRoster, eligibleOf, isCharacterInactive, isPartyInactive, settingsOf, tallyParty, type Roster, type RosterAction } from '../../../lib/campaign/roster';
import type { Identity } from '../../../lib/crypto/identity';
import { cropFrameStyle } from '../../../lib/images/crop';
import type { ContentSource } from '../../../lib/rules/srd521/content';
import { formatMessage } from '../../../lib/ui/format';
import { scrollBehavior } from '../../../lib/ui/motion';
import { showToast } from '../../../lib/ui/toast';
import type { CampaignModules } from '../../../types/database.types';
import { dissolveParty, PartyForm } from '../workspace/CampaignParties';
import type { HolderPicture } from '../shared/HolderFace';
import type { PartyData } from '../workspace/usePartyData';
import '../../../styles/party.css';

// Loaded when they are shown (fix plan S8)
const PartyStorage = later(() => import('../distribution/PartyStorage'), { spinner: true });
const VoteDialog = later(() => import('./VoteDialog'));

/**
 * Links from other pages point at a party with #party-<id>. The roster
 * renders after the browser looked for the anchor, so the party scrolls
 * itself into view once it appears (once per page load).
 */
let scrolledToLinked = false;
const scrollToLinked = (element: HTMLElement | null) => {
  if (!element || scrolledToLinked || window.location.hash !== `#${element.id}`) return;
  scrolledToLinked = true;
  requestAnimationFrame(() => element.scrollIntoView({ behavior: scrollBehavior(), block: 'start' }));
};

export interface PartyContext {
  campaignId: string;
  campaignPublicId: string;
  identity: Identity;
  lang: string;
  isDm: boolean;
  parties: PartyData;
  roster: Roster;
  /** Reloads leaders, votes and the inactive state */
  onRosterChanged: () => void;
  npcIds: ReadonlySet<string>;
  /** Characters the caller acts for */
  own: ReadonlySet<string>;
  /** Everyone who can be added to a party */
  everyone: readonly string[];
  nameOf: (id: string) => string;
  faceOf: (id: string) => HolderPicture | undefined;
  /** Rules content, for the names of items in the storage */
  sources: ContentSource[];
  /** Which papers may lie in the storage, and where mentions on them lead */
  modules: CampaignModules;
  dictionary: TranslationDictionary;
}

type WindowKind = 'edit' | 'add' | 'vote' | 'storage' | 'dissolve';

export default function PartyBlock({ party, context, children }: { party: OpenParty; context: PartyContext; children: ReactNode }) {
  const { campaignId, identity, isDm, parties, roster, npcIds, own, nameOf, dictionary } = context;
  const t = dictionary.roster;
  const p = dictionary.parties;
  const [open, setOpen] = useState<WindowKind | null>(null);
  const [busy, setBusy] = useState(false);
  const close = () => setOpen(null);

  const run = async (work: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try {
      await work();
      showToast(done);
      close();
      parties.reload();
      context.onRosterChanged();
    } catch (err) {
      console.error('[roster] Action failed:', err);
      showToast(t.failed, 'danger');
    } finally {
      setBusy(false);
    }
  };
  const change = (action: RosterAction, done: string) => run(() => changeRoster(campaignId, action), done);

  const members = parties.memberships.filter((row) => row.partyId === party.id);
  const settings = settingsOf(roster, party.id);
  const inactive = isPartyInactive(roster, party.id);
  // Players hear of no leader they don't know as a member
  const leads = settings?.leaderCharacterId ?? null;
  const leader = isDm || members.some((row) => row.characterId === leads) ? leads : null;
  const eligible = eligibleOf(party.id, parties.memberships, roster, npcIds);
  const voters = inactive || eligible.length < 2 ? [] : eligible.filter((id) => own.has(id));
  const ownActive = members.filter((row) => row.status === 'active' && own.has(row.characterId)).map((row) => row.characterId);
  const name = parties.nameOf(party.name);
  const description = parties.nameOf(party.description);

  const items: ActionMenuItem[] = [];
  if (isDm) {
    items.push({ id: 'edit', label: p.rename, icon: 'pencil', onSelect: () => setOpen('edit') }, { id: 'add', label: t.addCharacters, icon: 'plus', onSelect: () => setOpen('add') });
    if (leader) items.push({ id: 'unlead', label: t.removeLeader, icon: 'flag', onSelect: () => void change({ action: 'appoint', partyId: party.id, characterId: null }, t.leaderRemoved) });
    items.push(
      inactive
        ? { id: 'active', label: t.setActive, icon: 'circle-play', onSelect: () => void change({ action: 'partyInactive', partyId: party.id, inactive: false }, formatMessage(t.partyActivated, { party: name })) }
        : { id: 'inactive', label: t.setInactive, icon: 'circle-pause', onSelect: () => void change({ action: 'partyInactive', partyId: party.id, inactive: true }, formatMessage(t.partyDeactivated, { party: name })) },
      { id: 'dissolve', label: p.dissolve, icon: 'trash', tone: 'danger', separated: true, onSelect: () => setOpen('dissolve') },
    );
  }

  return (
    <section id={partyAnchor(party.id)} ref={scrollToLinked} className="realm-party" aria-labelledby={`${partyAnchor(party.id)}-name`}>
      <PartyEmblem picture={party.picture ?? null} />
      <div className="realm-party__words">
        <h2 id={`${partyAnchor(party.id)}-name`} className="realm-party__name">
          {name}
        </h2>
        <p className="text-xs text-fg-secondary">{leader ? formatMessage(settings?.leaderSource === 'dm' ? t.leaderAppointed : t.leaderElected, { character: nameOf(leader) }) : t.noLeader}</p>
      </div>
      <div className="realm-party__menu">
        <ActionMenu label={formatMessage(t.partyActions, { party: name })} items={items} busy={busy} />
      </div>
      {description && <p className="realm-party__about">{description}</p>}
      <div className="realm-party__list">{children}</div>
      <div className="realm-party__ways">
        {voters.length > 0 && (
          <Button variant="ghost" size="sm" icon="vote" aria-haspopup="dialog" onClick={() => setOpen('vote')}>
            {t.vote}
          </Button>
        )}
        {(isDm || ownActive.length > 0) && (
          <Button variant="ghost" size="sm" icon="package" aria-haspopup="dialog" onClick={() => setOpen('storage')}>
            {t.storage}
          </Button>
        )}
      </div>

      {open === 'edit' && (
        <Dialog open title={name} description={t.editParty} onClose={close} closeLabel={t.close}>
          <PartyForm campaignId={campaignId} identity={identity} locale={context.lang} party={party} data={parties} dictionary={dictionary} onDone={close} />
        </Dialog>
      )}
      {open === 'add' && (
        <Dialog open size="sm" title={t.addCharacters} description={name} onClose={close} closeLabel={t.close}>
          <AddCharacters
            campaignId={campaignId}
            party={party}
            candidates={context.everyone.filter((id) => !members.some((row) => row.characterId === id) && !isCharacterInactive(roster, id))}
            nameOf={nameOf}
            parties={parties}
            labels={t}
            onDone={close}
          />
        </Dialog>
      )}
      {open === 'storage' && (
        <Dialog open unsaved={false} size="lg" title={formatMessage(dictionary.partyStorage.title, { party: name })} onClose={close} closeLabel={t.close}>
          <PartyStorage
            campaignId={campaignId}
            campaignPublicId={context.campaignPublicId}
            identity={identity}
            partyId={party.id}
            isDm={isDm}
            isLeader={leader !== null && own.has(leader)}
            ownCharacters={ownActive.map((id) => ({ id, name: nameOf(id) }))}
            nameOf={nameOf}
            faceOf={context.faceOf}
            sources={context.sources}
            modules={context.modules}
            dictionary={dictionary}
            lang={context.lang as Locale}
          />
        </Dialog>
      )}
      {open === 'vote' && voters.length > 0 && (
        <VoteDialog
          partyId={party.id}
          partyName={name}
          voters={voters}
          eligible={eligible}
          leader={leader}
          roster={roster}
          tally={tallyParty(party.id, parties.memberships, roster, npcIds)}
          nameOf={nameOf}
          busy={busy}
          onVote={(action) => change(action, action.action === 'vote' ? t.voted : t.voteWithdrawn)}
          onClose={close}
          dictionary={dictionary}
        />
      )}
      <ConfirmDialog
        open={open === 'dissolve'}
        title={formatMessage(t.dissolveTitle, { party: name })}
        keepLabel={t.keepParty}
        label={p.dissolve}
        closeLabel={t.close}
        busy={busy}
        onConfirm={() => void run(() => dissolveParty(campaignId, identity, party), p.dissolved)}
        onClose={close}
      >
        {t.dissolveConfirm}
      </ConfirmDialog>
    </section>
  );
}

/** The party's picture (3:1), or a sign that stands for a party; the sign as well when the picture can't be read */
function PartyEmblem({ picture }: { picture: PartyPicture | null }) {
  const url = useWikiImage(picture);
  return picture && url !== null ? (
    <div className="realm-party__emblem" data-picture>
      {url && <img src={url} alt="" style={cropFrameStyle(picture.crop)} />}
    </div>
  ) : (
    <div className="realm-party__emblem">
      <Icon name="users" />
    </div>
  );
}

/** DM roles add several characters to a party at once */
function AddCharacters({
  campaignId,
  party,
  candidates,
  nameOf,
  parties,
  labels,
  onDone,
}: {
  campaignId: string;
  party: OpenParty;
  /** Character and NPC ids */
  candidates: string[];
  nameOf: (id: string) => string;
  parties: PartyData;
  labels: TranslationDictionary['roster'];
  onDone: () => void;
}) {
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const add = async () => {
    setBusy(true);
    try {
      for (const id of selected) await joinParty(campaignId, party.id, id);
      showToast(formatMessage(labels.charactersAdded, { count: selected.length }));
      parties.reload();
      onDone();
    } catch (err) {
      console.error('[roster] Adding characters failed:', err);
      showToast(labels.failed, 'danger');
    } finally {
      setBusy(false);
    }
  };
  if (candidates.length === 0) return <p>{labels.noCandidates}</p>;
  return (
    <div className="space-y-4 pb-3">
      <div className="realm-surface realm-list-rule px-4">
        {candidates.map((candidate) => (
          <div key={candidate} className="flex items-center py-2">
            <Checkbox label={nameOf(candidate)} checked={selected.includes(candidate)} onChange={(on) => setSelected((current) => (on ? [...current, candidate] : current.filter((id) => id !== candidate)))} />
          </div>
        ))}
      </div>
      <div className="flex justify-center">
        <Button variant="primary" className="w-full max-w-80" busy={busy} disabled={selected.length === 0} onClick={() => void add()}>
          {labels.addSelected}
        </Button>
      </div>
    </div>
  );
}
