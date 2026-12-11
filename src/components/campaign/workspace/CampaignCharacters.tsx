/**
 * Characters on the campaign page (plan sections 6.5 and 6.11):
 *
 * - "My characters": the member's own characters in this campaign with their
 *   approval status, plus "Create character" and "Bring a character".
 * - "Characters of the campaign": everyone else's characters. DM roles review
 *   and approve them; other members open what the owners share.
 *
 * Names and status need keys, so the lists decrypt in the browser once the
 * member's keys are unlocked.
 */
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import Button from '../../base/Button';
import Icon from '../../base/Icon';
import IdentityGate from '../../identity/IdentityGate';
import { getTranslations, type Locale } from '../../../i18n';
import type { TranslationDictionary } from '../../../i18n/en';
import { formatMessage } from '../../../lib/ui/format';
import { loadIdentityState, type Identity } from '../../../lib/crypto/identity';
import { ensureCampaignKeys } from '../../../lib/campaign/keys';
import { campaignWelcomePath } from '../../../lib/campaign/invites';
import { campaignCharacterPath, characterPath, NEW_CHARACTER_PATH } from '../../../lib/characters/paths';
import { openOwnSection } from '../../../lib/characters/client';
import { approvalState, approvalTarget, openGrantedSection, type ApprovalState } from '../../../lib/characters/sharing';
import type { ApprovalRecord, CampaignCharacterRecord, CharacterRecord } from '../../../lib/characters/wire';
import type { CharacterCardSection } from '../../../lib/rules/srd521/parse';
import { useRealtime } from '../../../lib/realtime/useRealtime';
import { onCampaignKeysChanged, onIdentityUnlocked } from '../../../lib/realtime/events';
import type { CampaignCharacterLists } from '../../../lib/characters/server';
import { membersOf } from '../../../lib/campaign/parties';
import { PartyAssign, PartyFilter, PartyLine, PartyManager, usePartyData } from './CampaignParties';

interface CampaignCharactersProps {
  lang: Locale;
  userId: string;
  campaignId: string;
  campaignPublicId: string;
  isDm: boolean;
  /** Guests watch only; they have no "My characters" */
  canBring: boolean;
  /** The member's own characters in this campaign, with their owner grants */
  own: CharacterRecord[];
  ownApprovals: Record<string, ApprovalRecord[]>;
  /** Everyone else's characters (sections as RLS allows) */
  others: CampaignCharacterRecord[];
}

type Status = 'draft' | 'pending' | 'approved' | 'changed' | 'selfApproved' | null;

interface Row {
  id: string;
  href: string;
  card: CharacterCardSection | null;
  ownerName: string | null;
  status: Status;
}

const STATUS_STYLE: Record<Exclude<Status, null>, string> = {
  draft: 'border-line text-fg-muted bg-surface-sunken',
  pending: 'border-warning-line text-warning bg-warning-surface',
  changed: 'border-warning-line text-warning bg-warning-surface',
  approved: 'border-success-line text-success bg-success-surface',
  selfApproved: 'border-success-line text-success bg-success-surface',
};

const toStatus = (state: ApprovalState): Status => (state.kind === 'approved' && state.selfApproved ? 'selfApproved' : state.kind);

async function openRows(props: CampaignCharactersProps, identity: Identity): Promise<{ own: Row[]; others: Row[] }> {
  const own = await Promise.all(
    props.own.map(async (record): Promise<Row> => {
      const [card, sheet] = await Promise.all([
        openOwnSection(record.id, 'card', record.sections.card, identity),
        openOwnSection(record.id, 'sheet', record.sections.sheet, identity),
      ]);
      let status: Status = record.status === 'complete' ? null : 'draft';
      if (!status && sheet.ok) {
        const target = { characterId: record.id, campaignId: props.campaignId, ruleset: record.ruleset, ownerId: identity.userId, approvals: props.ownApprovals[record.id] ?? [] };
        status = toStatus(await approvalState(target, sheet.plaintext));
      }
      return { id: record.id, href: characterPath(record.publicId), card: card.ok ? card.value : null, ownerName: null, status };
    }),
  );

  const keys = props.others.length > 0 ? await ensureCampaignKeys(props.campaignId, identity) : null;
  const others = await Promise.all(
    props.others.map(async (record): Promise<Row> => {
      let card: CharacterCardSection | null = null;
      let status: Status = record.status === 'complete' ? null : 'draft';
      if (keys) {
        const ownerKeys = record.owner.signingKeys;
        const [openedCard, sheet] = await Promise.all([
          openGrantedSection(record.id, 'card', record.sections.card, ownerKeys, keys),
          openGrantedSection(record.id, 'sheet', record.sections.sheet, ownerKeys, keys),
        ]);
        if (openedCard.ok) card = openedCard.value;
        // Members who can't read the sheet can't verify the approval; they see no status.
        if (!status && sheet.ok) status = toStatus(await approvalState(approvalTarget(record), sheet.plaintext));
      }
      return { id: record.id, href: campaignCharacterPath(props.campaignPublicId, record.publicId), card, ownerName: record.owner.name, status };
    }),
  );
  return { own, others };
}

function List({ rows, action, dictionary, extra }: { rows: Row[]; action: string; dictionary: TranslationDictionary; extra?: (row: Row) => { line: ReactNode; button: ReactNode; panel: ReactNode } }) {
  const t = dictionary.characters.review;
  return (
    <ul className="divide-y divide-line-subtle">
      {rows.map((row) => {
        const { id, href, card, ownerName, status } = row;
        const more = extra?.(row);
        return (
        <li key={id} className="flex flex-wrap items-center justify-between gap-3 py-3">
          <div className="min-w-0 space-y-0.5">
            <p className="font-semibold text-sm text-fg truncate">{card?.name ?? dictionary.characters.card.unnamed}</p>
            <p className="text-xs text-fg-muted">
              {[card?.classLabel, card ? formatMessage(dictionary.characters.card.level, { level: card.level }) : null, ownerName ? formatMessage(t.playedBy, { name: ownerName }) : null]
                .filter(Boolean)
                .join(' · ')}
            </p>
            {more?.line}
          </div>
          <div className="flex items-center gap-3">
            {more?.button}
            {status && status !== 'approved' && status !== 'selfApproved' && <span className={`text-2xs px-2 py-0.5 rounded border ${STATUS_STYLE[status]}`}>{t.status[status]}</span>}
            <a className="realm-btn realm-btn--secondary realm-btn--sm" href={href}>
              <Icon name="eye" />
              {action}
            </a>
          </div>
          {more?.panel && <div className="basis-full">{more.panel}</div>}
        </li>
        );
      })}
    </ul>
  );
}

function Lists({ props, identity, dictionary }: { props: CampaignCharactersProps; identity: Identity; dictionary: TranslationDictionary }) {
  const t = dictionary.characters.review;
  const [rows, setRows] = useState<{ own: Row[]; others: Row[] } | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    openRows(props, identity)
      .then((result) => active && setRows(result))
      .catch((err) => {
        console.error('[characters] Opening the campaign characters failed:', err);
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [props, identity]);

  const p = dictionary.parties;
  const parties = usePartyData(props.campaignId, identity, props.lang);
  const [filter, setFilter] = useState<string | null>(null);
  const [managing, setManaging] = useState(false);
  const [assigning, setAssigning] = useState<string | null>(null);
  // A dissolved party can't stay selected
  const activeFilter = filter && parties.parties.some((party) => party.id === filter) ? filter : null;

  if (failed) return <p className="text-xs text-fg-muted">{t.locked}</p>;
  if (!rows) return <Icon name="loader" className="animate-spin text-accent" />;

  const members = activeFilter ? membersOf(activeFilter, parties.memberships) : null;
  const visible = (list: Row[]) => (members ? list.filter((row) => members.has(row.id)) : list);
  const own = visible(rows.own);
  const others = visible(rows.others);

  /** Party line and controls; DM roles manage every character, players their own */
  const extra = (mine: boolean) => (row: Row) => {
    const canAssign = parties.ready && (props.isDm || mine);
    const open = assigning === row.id;
    return {
      line: <PartyLine characterId={row.id} data={parties} labels={p} />,
      button: canAssign ? (
        <Button variant="ghost" size="sm" icon="flag" aria-expanded={open} onClick={() => setAssigning(open ? null : row.id)}>
          {p.assign}
        </Button>
      ) : null,
      panel: canAssign && open ? (
        <div className="mt-1 rounded-lg border border-line-subtle bg-surface-sunken p-3">
          <PartyAssign campaignId={props.campaignId} characterId={row.id} isDm={props.isDm} data={parties} labels={p} />
        </div>
      ) : null,
    };
  };

  return (
    <div className="space-y-5">
      {(parties.parties.length > 0 || props.isDm) && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <PartyFilter data={parties} value={activeFilter} onChange={setFilter} labels={p} />
            {props.isDm && parties.ready && (
              <Button variant="ghost" size="sm" icon="flag" aria-expanded={managing} onClick={() => setManaging(!managing)}>
                {p.manage}
              </Button>
            )}
          </div>
          {managing && <PartyManager campaignId={props.campaignId} identity={identity} locale={props.lang} data={parties} labels={p} />}
        </div>
      )}
      {members && own.length + others.length === 0 && <p className="text-xs text-fg-muted">{p.filterEmpty}</p>}
      {props.canBring && own.length > 0 && (
        <div>
          <h4 className="text-xs font-semibold text-fg-muted">{t.myHeading}</h4>
          <List rows={own} action={dictionary.characters.card.open} dictionary={dictionary} extra={extra(true)} />
        </div>
      )}
      {others.length > 0 && (
        <div>
          <h4 className="text-xs font-semibold text-fg-muted">{t.othersHeading}</h4>
          <List rows={others} action={props.isDm ? t.open : t.view} dictionary={dictionary} extra={extra(false)} />
        </div>
      )}
    </div>
  );
}

function CampaignCharactersView(props: CampaignCharactersProps) {
  const { lang, userId, campaignPublicId, canBring, own, others } = props;
  const dictionary = getTranslations(lang);
  const t = dictionary.characters.review;
  const [identity, setIdentity] = useState<Identity | null>(null);
  const [locked, setLocked] = useState(false);
  const [unlocking, setUnlocking] = useState(false);
  const hasRows = own.length + others.length > 0;

  useEffect(() => {
    if (!hasRows) return;
    let active = true;
    const check = () =>
      loadIdentityState(userId)
        .then((state) => {
          if (!active) return;
          if (state.state === 'unlocked') setIdentity(state.identity);
          else setLocked(true);
        })
        .catch(() => active && setLocked(true));
    void check();
    // Unlocking in another island (the dashboard) opens the lists too
    const stop = onIdentityUnlocked(() => void check());
    return () => {
      active = false;
      stop();
    };
  }, [userId, hasRows]);

  const lists = (unlocked: Identity) => <Lists props={props} identity={unlocked} dictionary={dictionary} />;

  return (
    <section className="mb-6 p-5 rounded-2xl border border-line bg-surface space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h3 className="flex items-center gap-2 font-serif font-bold text-heading">
            <Icon name="users" className="text-accent" />
            {t.heading}
          </h3>
          <p className="text-xs text-fg-muted">
            {canBring && own.length === 0 ? t.myEmpty : hasRows ? t.text : t.empty}
          </p>
        </div>
        {canBring && (
          <div className="flex flex-wrap gap-2">
            <a className="realm-btn realm-btn--primary realm-btn--sm" href={`${NEW_CHARACTER_PATH}?campaign=${campaignPublicId}`}>
              <Icon name="plus" />
              {t.create}
            </a>
            <a className="realm-btn realm-btn--secondary realm-btn--sm" href={campaignWelcomePath(campaignPublicId)}>
              <Icon name="users" />
              {t.bring}
            </a>
          </div>
        )}
      </div>
      {identity && lists(identity)}
      {!identity && locked && !unlocking && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-fg-muted">{t.locked}</p>
          <Button variant="secondary" size="sm" icon="lock-open" onClick={() => setUnlocking(true)}>
            {t.unlock}
          </Button>
        </div>
      )}
      {!identity && unlocking && (
        <IdentityGate userId={userId} labels={dictionary.identity} compact>
          {lists}
        </IdentityGate>
      )}
    </section>
  );
}

const LIST_TABLES = ['characters', 'character_approvals', 'character_key_grants', 'campaign_members'] as const;

/**
 * Keeps the lists current (phase F3): change signals of the campaign reload
 * them through the API, new campaign keys reopen them.
 */
export default function CampaignCharacters(props: CampaignCharactersProps) {
  const [lists, setLists] = useState<CampaignCharacterLists>({ own: props.own, ownApprovals: props.ownApprovals, others: props.others });

  const reload = useCallback(async () => {
    try {
      const response = await fetch(`/api/campaigns/${props.campaignId}/characters`);
      if (!response.ok) return;
      const body = (await response.json()) as { success: boolean } & CampaignCharacterLists;
      if (body.success) setLists({ own: body.own, ownApprovals: body.ownApprovals, others: body.others });
    } catch (err) {
      console.error('[characters] Reloading the campaign characters failed:', err);
    }
  }, [props.campaignId]);

  useRealtime(props.campaignId, LIST_TABLES, () => void reload(), { throttleMs: 1500 });
  useEffect(() => onCampaignKeysChanged(props.campaignId, () => setLists((current) => ({ ...current }))), [props.campaignId]);

  return <CampaignCharactersView {...props} {...lists} />;
}
