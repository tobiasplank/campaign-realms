/**
 * Non-player characters on the campaign's overview (redesign, stage 5): the
 * ones changed or added most recently.
 *
 * Every member gets the NPCs the server lists for them. An NPC whose card
 * the member can't open (not revealed, not assigned to them, not in one of
 * their parties) is a stranger: a figure in shadow named "Unknown". DM roles
 * open every card.
 */
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import Icon from '../../base/Icon';
import { KeptArea, PlaceholderRows } from '../../base/Placeholder';
import PortraitImage from '../../character/PortraitImage';
import { getTranslations, type Locale } from '../../../i18n';
import '../../../i18n/parts/characters';
import '../../../i18n/parts/npcs';
import type { TranslationDictionary } from '../../../i18n/en';
import { loadIdentityState, type Identity } from '../../../lib/crypto/identity';
import { ensureCampaignKeys } from '../../../lib/campaign/keys';
import { campaignPlayersPath } from '../../../lib/campaign/paths';
import { fetchNpcs, openNpcSection } from '../../../lib/npcs/client';
import type { NpcRecord } from '../../../lib/npcs/wire';
import type { CharacterCardSection } from '../../../lib/rules/srd521/parse';
import { useRealtime } from '../../../lib/realtime/useRealtime';
import { onCampaignKeysChanged, onIdentityUnlocked } from '../../../lib/realtime/events';
import OverviewZone from '../dashboard/OverviewZone';
import { PLACE } from '../dashboard/overviewPlaces';
import '../../../styles/dashboard.css';

interface CampaignNpcsProps {
  lang: Locale;
  userId: string;
  campaignId: string;
  campaignPublicId: string;
  isDm: boolean;
}

interface NpcRow {
  record: NpcRecord;
  /** null: the member doesn't know this NPC */
  card: CharacterCardSection | null;
}

const LIVE_TABLES = ['characters', 'campaign_npcs', 'character_key_grants', 'campaign_party_members'] as const;
const ROWS_SHOWN = 3;

async function loadRows(campaignId: string, identity: Identity): Promise<NpcRow[]> {
  const [list, keys] = await Promise.all([fetchNpcs(campaignId), ensureCampaignKeys(campaignId, identity)]);
  const rows = await Promise.all(
    list.records.map(async (record): Promise<NpcRow> => {
      const card = await openNpcSection(record, 'card', list, keys, identity).catch(() => null);
      return { record, card: card?.ok ? card.value : null };
    }),
  );
  // Most recently changed or added first
  return rows.sort((a, b) => Date.parse(b.record.updatedAt) - Date.parse(a.record.updatedAt));
}

/** A figure in shadow with a question mark */
function Stranger({ label }: { label: string }) {
  return (
    <span className="realm-npc-stranger realm-picture-rows__picture realm-picture-rows__picture--large" role="img" aria-label={label}>
      <Icon name="emblem-silhouette" size={40} className="realm-npc-stranger__figure" />
      <Icon name="circle-help" className="realm-npc-stranger__mark" />
    </span>
  );
}

function NpcLine({ row, href, dictionary }: { row: NpcRow; href: string; dictionary: TranslationDictionary }) {
  const t = dictionary.npcs;
  if (!row.card) {
    return (
      <li>
        <Stranger label={t.strangerPortrait} />
        <p className="realm-picture-rows__name text-fg-secondary">{t.stranger}</p>
      </li>
    );
  }
  return (
    <li>
      <a href={href} className="realm-picture-rows__link">
        <PortraitImage portrait={row.card.portrait ?? null} art={row.card.art} alt="" className="realm-picture-rows__picture realm-picture-rows__picture--large" />
        <span className="min-w-0 flex-1">
          <span className="realm-picture-rows__name">{row.card.name || t.unnamed}</span>
          {row.card.classLabel && <span className="line-clamp-2 text-fg-secondary">{row.card.classLabel}</span>}
        </span>
        <Icon name="chevron-right" className="shrink-0 text-fg-secondary" />
      </a>
    </li>
  );
}

export default function CampaignNpcs({ lang, userId, campaignId, campaignPublicId, isDm }: CampaignNpcsProps) {
  const dictionary = getTranslations(lang);
  const t = dictionary.npcs;
  const [identity, setIdentity] = useState<Identity | null>(null);
  const [locked, setLocked] = useState(false);
  const [rows, setRows] = useState<NpcRow[] | null>(null);
  const [failed, setFailed] = useState(false);
  const playersHref = campaignPlayersPath(campaignPublicId);

  useEffect(() => {
    let active = true;
    const check = () =>
      loadIdentityState(userId)
        .then((state) => {
          if (!active) return;
          if (state.state === 'unlocked') {
            setIdentity(state.identity);
            setLocked(false);
          } else setLocked(true);
        })
        .catch(() => active && setLocked(true));
    void check();
    // Unlocking in another island opens the NPCs too
    const stop = onIdentityUnlocked(() => void check());
    return () => {
      active = false;
      stop();
    };
  }, [userId]);

  const load = useCallback(async () => {
    if (!identity) return;
    try {
      setRows(await loadRows(campaignId, identity));
      setFailed(false);
    } catch (err) {
      console.error('[npcs] Loading the dashboard NPCs failed:', err);
      setFailed(true);
    }
  }, [campaignId, identity]);

  useEffect(() => {
    void load();
  }, [load]);
  useRealtime(campaignId, LIVE_TABLES, () => void load(), { throttleMs: 1500 });
  useEffect(() => onCampaignKeysChanged(campaignId, () => void load()), [campaignId, load]);

  const zone = (children: ReactNode) => (
    <OverviewZone
      title={t.dashboardHeading}
      acts="below"
      actions={
        <>
          {isDm && (
            <a className="realm-btn realm-btn--ghost realm-btn--sm" href={`${playersHref}?tab=npcs&new=1`}>
              {t.dashboardCreate}
            </a>
          )}
          <a className="realm-btn realm-btn--ghost realm-btn--sm" href={`${playersHref}?tab=npcs`}>
            {t.showAll}
          </a>
        </>
      }
    >
      {children}
    </OverviewZone>
  );

  return (
    <KeptArea area={`campaign:${campaignPublicId}:npcs`} ready={rows !== null || failed || locked} className={PLACE.npcs} placeholder={zone(<PlaceholderRows count={ROWS_SHOWN} className="h-20" />)}>
      {zone(
        <>
          {locked && !identity && <p className="text-fg-secondary">{dictionary.characters.review.locked}</p>}
          {failed && <p className="text-fg-secondary">{t.failed}</p>}
          {rows?.length === 0 && <p className="text-fg-secondary">{isDm ? t.empty : t.emptyPlayer}</p>}
          {rows && rows.length > 0 && (
            <div className="realm-surface">
              <ul className="realm-list-rule realm-picture-rows">
                {rows.slice(0, ROWS_SHOWN).map((row) => (
                  <NpcLine key={row.record.id} row={row} href={`${playersHref}/npcs/${row.record.publicId}`} dictionary={dictionary} />
                ))}
              </ul>
            </div>
          )}
        </>,
      )}
    </KeptArea>
  );
}
