/**
 * The player characters of a campaign by party, as cards or as a table
 * (players page, area "Characters"; redesign, stage 9). DM roles also see
 * where each sheet stands and, beside the characters, what waits for them.
 */
import { useState } from 'react';
import Button from '../../base/Button';
import Dialog from '../../base/Dialog';
import Icon from '../../base/Icon';
import UserAvatar from '../../base/UserAvatar';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/campaign';
import '../../../i18n/parts/characters';
import '../../../i18n/parts/players';
import { answerAdvancement } from '../../../lib/campaign/answerAdvancement';
import { ensureCampaignKeys } from '../../../lib/campaign/keys';
import { nameStateOf } from '../../../lib/campaign/nameState';
import { itemRequestsPath } from '../../../lib/campaign/invites';
import { acceptPartyRequest, declinePartyRequest } from '../../../lib/campaign/parties';
import { campaignPlayersPath } from '../../../lib/campaign/paths';
import { countsAtOnce, type CampaignCharacterRules } from '../../../lib/campaign/rules';
import { formatMessage } from '../../../lib/ui/format';
import { showToast } from '../../../lib/ui/toast';
import { AcceptButton } from '../workspace/AcceptButton';
import AdvancementMarker from './AdvancementMarker';
import CountLine from './CountLine';
import { SheetActions, SheetState, type CheckedSheet } from './OpenPoints';
import Roster, { counted, type RosterShared } from './Roster';
import type { Advancements } from './useAdvancementFlags';
import ViewToggle, { useOverviewView } from './ViewToggle';
import WaitingList, { type WaitingEntry } from './WaitingList';
import '../../../styles/campaign.css';
import '../../../styles/party.css';

interface Props {
  shared: RosterShared;
  /** DM roles only: the sheets that were checked, by character */
  sheets: ReadonlyMap<string, CheckedSheet>;
  /** Null while the cards are read, false when none could be */
  cardsRead: boolean | null;
  /** Members without a character in this campaign */
  without: { id: string; name: string; avatarUrl: string | null }[];
  advancements: Advancements;
  rules: CampaignCharacterRules;
  /** Requests for items that wait for a DM role */
  asked: number;
  /** "New character" link; null when the member can't bring one (guests) */
  newCharacterHref: string | null;
}

export default function CharacterOverview({ shared, sheets, cardsRead, without, advancements, rules, asked, newCharacterHref }: Props) {
  const { campaignId, campaignPublicId, identity, isDm, parties, records, cards, dictionary } = shared;
  const t = dictionary.players;
  const [view, setView] = useOverviewView('realm.players.characters.view');
  const [creating, setCreating] = useState(false);
  const [showsWaiting, setShowsWaiting] = useState(false);
  const [accepting, setAccepting] = useState<string | null>(null);

  const nameOf = (id: string) => cards.get(id)?.name || dictionary.characters.card.unnamed;
  const partyName = (id: string) => {
    const party = parties.parties.find((entry) => entry.id === id);
    return party ? parties.nameOf(party.name) : dictionary.parties.unknownParty;
  };
  const isRecord = new Set(records.map((record) => record.id));
  const requests = parties.memberships.filter((row) => row.status === 'requested');

  const { ledger } = advancements;
  const entries: WaitingEntry[] = !isDm
    ? []
    : [
        ...requests.filter((row) => isRecord.has(row.characterId)).map(({ partyId, characterId }) => ({
          id: `${partyId}:${characterId}`,
          characterId,
          text: formatMessage(t.waiting.join, { character: nameOf(characterId), party: partyName(partyId) }),
          acceptLabel: t.waiting.accept,
          answer: (accepted: boolean) => (accepted ? acceptPartyRequest : declinePartyRequest)(campaignId, partyId, characterId),
        })),
        // What counts without an answer asks for none
        ...advancements.open
          .filter(({ request }) => !countsAtOnce(rules, request))
          .map((open) => ({
            id: open.id,
            characterId: open.request.characterId,
            text: formatMessage(open.request.kind === 'xp' ? t.waiting.xp : t.waiting.level, { character: nameOf(open.request.characterId), amount: open.request.amount }),
            ...(open.request.reason ? { detail: open.request.reason } : {}),
            acceptLabel: t.waiting.confirm,
            answer: async (accepted: boolean) => {
              if (!ledger) return;
              const keys = await ensureCampaignKeys(campaignId, identity);
              advancements.setLedger(await answerAdvancement({ campaignId, identity, keys, ledger }, open, accepted, cards.get(open.request.characterId)?.level));
            },
          })),
      ];
  const waitingCount = entries.length + (isDm ? asked : 0);
  const waitingList = (
    <WaitingList
      entries={entries}
      items={isDm && asked > 0 ? { count: asked === 1 ? t.waiting.oneItem : formatMessage(t.waiting.items, { count: asked }), href: itemRequestsPath(campaignPublicId) } : null}
      cards={cards}
      cardsRead={cardsRead}
      records={records}
      onAnswered={() => {
        parties.reload();
        advancements.reload();
      }}
      dictionary={dictionary}
    />
  );

  const accept = async (partyId: string, id: string) => {
    setAccepting(id);
    try {
      await acceptPartyRequest(campaignId, partyId, id);
      showToast(formatMessage(dictionary.parties.accepted, { party: partyName(partyId) }));
    } catch (err) {
      console.error('[parties] Accepting failed:', err instanceof Error ? err.name : 'unknown');
      showToast(dictionary.parties.failed, 'danger');
    } finally {
      setAccepting(null);
      parties.reload();
    }
  };

  const newParty = (className: string) => (
    <div className={className}>
      <Button variant="primary" icon="plus" className="max-lg:w-full" aria-haspopup="dialog" onClick={() => setCreating(true)}>
        {dictionary.parties.create}
      </Button>
    </div>
  );
  const newCharacter = (className: string, variant: 'primary' | 'ghost') =>
    newCharacterHref && (
      <div className={className}>
        <a className={`realm-btn realm-btn--${variant} realm-btn--md max-lg:w-full`} href={newCharacterHref}>
          {variant === 'primary' && <Icon name="plus" />}
          {dictionary.characters.review.create}
        </a>
      </div>
    );
  const pcParties = parties.parties.filter((party) => party.cast === 'pc');
  const line = [counted(records.length, t.counts.characters), ...(pcParties.length > 0 ? [counted(pcParties.length, t.counts.parties)] : [])];

  return (
    <div className="space-y-6">
      <CountLine text={new Intl.ListFormat(shared.lang, { type: 'unit' }).format(line)} label={t.moreActions} items={isDm && newCharacterHref ? [{ id: 'character', label: dictionary.characters.review.create, icon: 'user-plus', href: newCharacterHref }] : []} />
      <div className="realm-module-top max-md:hidden!">
        <div className="realm-picture-actions realm-group-ways">
          <ViewToggle value={view} onChange={setView} labels={t.view} />
          {isDm && newCharacter('', 'ghost')}
          {isDm ? newParty('max-lg:hidden') : newCharacter('max-lg:hidden', 'primary')}
        </div>
      </div>

      {waitingCount > 0 && (
        <button type="button" className="realm-surface realm-waiting realm-waiting--link lg:hidden!" aria-haspopup="dialog" onClick={() => setShowsWaiting(true)}>
          <Icon name="bell" className="text-xl text-gold" />
          <span className="min-w-0 flex-1 text-sm font-semibold">{waitingCount === 1 ? t.waiting.one : formatMessage(t.waiting.count, { count: waitingCount })}</span>
          <Icon name="chevron-right" />
        </button>
      )}

      <div className="realm-group-page" data-aside={waitingCount > 0 || (isDm && without.length > 0) || undefined}>
        <Roster
          {...shared}
          cast="pc"
          elsewhere={dictionary.roster.inNpcParties}
          view={view}
          shape="portrait"
          columns={{ name: t.columns.name, player: t.columns.player, what: t.columns.classLevel, role: t.columns.role, state: t.columns.status }}
          adds={(id) => {
            const sheet = sheets.get(id);
            const advancing = advancements.flags.has(id);
            return {
              state: (sheet || advancing) && (
                <>
                  {sheet && <SheetState sheet={sheet} dictionary={dictionary} />}
                  {advancing && <AdvancementMarker label={t.advancement} />}
                </>
              ),
              act: sheet && <SheetActions sheet={sheet} campaignPublicId={campaignPublicId} dictionary={dictionary} />,
            };
          }}
          asks={(id) => {
            const request = requests.find((row) => row.characterId === id);
            if (!request) return null;
            return {
              role: formatMessage(t.asksToJoin, { party: partyName(request.partyId) }),
              ...(isDm
                ? {
                    act: (
                      <AcceptButton
                        variant="ghost"
                        state={nameStateOf(id, cardsRead ? cards : null, records)}
                        label={t.waiting.accept}
                        busy={accepting === id}
                        disabled={accepting !== null}
                        onAccept={() => void accept(request.partyId, id)}
                        dictionary={dictionary}
                      />
                    ),
                  }
                : {}),
            };
          }}
          creating={creating}
          onCreated={() => setCreating(false)}
          withoutParty={dictionary.roster.withoutParty}
          empty={<Nobody isDm={isDm} dictionary={dictionary} />}
        />
        <aside className="space-y-8">
          {waitingCount > 0 && (
            <section className="max-lg:hidden" aria-labelledby="players-waiting">
              <h2 id="players-waiting" className="realm-section-title">
                {t.waiting.heading} <span className="text-fg-secondary">{waitingCount}</span>
              </h2>
              {waitingList}
            </section>
          )}
          {isDm && without.length > 0 && (
            <section aria-labelledby="players-without">
              <h2 id="players-without" className="realm-section-title">
                {t.membersWithout}
              </h2>
              <ul className="realm-surface realm-list-rule">
                {without.map((member) => (
                  <li key={member.id}>
                    <a className="realm-waiting realm-waiting--link" href={`${campaignPlayersPath(campaignPublicId)}?tab=members#member-${member.id}`}>
                      <UserAvatar src={member.avatarUrl} name={member.name || t.unnamedMember} size="md" />
                      <span className="min-w-0 flex-1 text-sm font-semibold">{member.name || t.unnamedMember}</span>
                      <Icon name="chevron-right" />
                    </a>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </aside>
      </div>

      {isDm ? newParty('realm-module-new lg:hidden') : newCharacter('realm-module-new lg:hidden', 'primary')}
      <Dialog open={showsWaiting && waitingCount > 0} title={t.waiting.heading} onClose={() => setShowsWaiting(false)} closeLabel={dictionary.roster.close}>
        <div className="pb-3">{waitingList}</div>
      </Dialog>
    </div>
  );
}

function Nobody({ isDm, dictionary }: { isDm: boolean; dictionary: TranslationDictionary }) {
  const t = dictionary.players;
  return (
    <div className="max-w-xl space-y-1">
      <h2 className="font-serif text-2xl font-semibold">{t.nobody.title}</h2>
      <p>{isDm ? t.nobody.dm : t.nobody.player}</p>
    </div>
  );
}
