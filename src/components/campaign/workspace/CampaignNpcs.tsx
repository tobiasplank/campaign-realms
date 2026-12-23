/**
 * Non-player characters on the campaign page, next to the player characters:
 * the NPCs changed or added most recently. On wide pages the panel takes the
 * height of the player character panel and shows as many rows as fit; when
 * the panels stack it shows two rows.
 *
 * Every member gets the NPCs the server lists for them. An NPC whose card
 * the member can't open (not revealed, not assigned to them, not in one of
 * their parties) is a stranger: a figure in shadow named "Unknown". DM roles
 * open every card.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import Icon from '../../base/Icon';
import { KeptArea, PlaceholderCards } from '../../base/Placeholder';
import { PortraitImage } from '../../character/wizard/StepDetails';
import { getTranslations, type Locale } from '../../../i18n';
import '../../../i18n/parts/characters';
import '../../../i18n/parts/npcs';
import type { TranslationDictionary } from '../../../i18n/en';
import { loadIdentityState, type Identity } from '../../../lib/crypto/identity';
import { ensureCampaignKeys } from '../../../lib/campaign/keys';
import { campaignPlayersPath } from '../../../lib/campaign/dashboard';
import { fetchNpcs, openNpcSection } from '../../../lib/npcs/client';
import type { NpcRecord } from '../../../lib/npcs/wire';
import type { CharacterCardSection } from '../../../lib/rules/srd521/parse';
import { useRealtime } from '../../../lib/realtime/useRealtime';
import { onCampaignKeysChanged, onIdentityUnlocked } from '../../../lib/realtime/events';
import '../../../styles/campaign.css';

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
/** Rows while the panels stack and the panel has no height of its own */
const STACKED_ROWS = 2;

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
    <span className="realm-npc-stranger w-12 h-12 shrink-0" role="img" aria-label={label}>
      <Icon name="emblem-silhouette" size={40} className="realm-npc-stranger__figure" />
      <Icon name="circle-help" className="realm-npc-stranger__mark" />
    </span>
  );
}

function NpcCard({ row, href, dictionary }: { row: NpcRow; href: string; dictionary: TranslationDictionary }) {
  const t = dictionary.npcs;
  if (!row.card) {
    return (
      <li className="realm-character-card">
        <Stranger label={t.strangerPortrait} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-fg-muted">{t.stranger}</p>
          <p className="truncate text-2xs text-fg-faint">{t.npcLabel}</p>
        </div>
      </li>
    );
  }
  const name = row.card.name || t.unnamed;
  return (
    <li className="realm-character-card">
      <PortraitImage portrait={row.card.portrait ?? null} art={row.card.art} alt={name} className="w-12 h-12 shrink-0" />
      <div className="min-w-0 flex-1">
        <a href={href} className="realm-character-card__open block truncate text-sm font-semibold text-heading">
          {name}
        </a>
        <p className="truncate text-2xs text-fg-muted">{row.card.classLabel || t.npcLabel}</p>
      </div>
    </li>
  );
}

/**
 * How many cards fit: columns from the grid, rows from the height the panel
 * gets from its row (wide pages) or STACKED_ROWS when the panels stack.
 */
function useFit(rowCount: number) {
  const panel = useRef<HTMLElement | null>(null);
  const area = useRef<HTMLDivElement | null>(null);
  const grid = useRef<HTMLUListElement | null>(null);
  const [fit, setFit] = useState(STACKED_ROWS);

  const measure = useCallback(() => {
    const list = grid.current;
    const box = panel.current;
    if (!box || !area.current || !list) return;
    const columns = getComputedStyle(list).gridTemplateColumns.split(' ').filter(Boolean).length || 1;
    const sized = getComputedStyle(box).position === 'absolute';
    const card = list.firstElementChild as HTMLElement | null;
    const gap = parseFloat(getComputedStyle(list).rowGap) || 0;
    // Room for the cards: the area fills the panel below its header
    const room = area.current.clientHeight;
    const rows = sized && card ? Math.max(1, Math.floor((room + gap) / (card.offsetHeight + gap))) : STACKED_ROWS;
    setFit(columns * rows);
  }, []);

  useLayoutEffect(() => {
    measure();
    const observer = new ResizeObserver(() => measure());
    // The cell follows the player character panel; the panel follows its cards
    const cell = panel.current?.closest('.realm-npc-cell');
    if (cell) observer.observe(cell);
    if (panel.current) observer.observe(panel.current);
    return () => observer.disconnect();
  }, [measure, rowCount]);

  return { panel, area, grid, fit };
}

export default function CampaignNpcs({ lang, userId, campaignId, campaignPublicId, isDm }: CampaignNpcsProps) {
  const dictionary = getTranslations(lang);
  const t = dictionary.npcs;
  const [identity, setIdentity] = useState<Identity | null>(null);
  const [locked, setLocked] = useState(false);
  const [rows, setRows] = useState<NpcRow[] | null>(null);
  const [failed, setFailed] = useState(false);
  const { panel, area, grid, fit } = useFit(rows?.length ?? 0);
  const playersHref = campaignPlayersPath(campaignPublicId);
  const cardsArea = `campaign:${campaignPublicId}:npcs`;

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

  const visible = rows?.slice(0, fit) ?? [];

  return (
    <section ref={panel} className="realm-npc-panel flex h-full flex-col gap-4 realm-frame realm-frame--standard p-5" data-drawing="3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h3 className="flex items-center gap-2 font-serif font-bold text-heading">
            <Icon name="user" className="text-accent" />
            {t.dashboardHeading}
          </h3>
          <p className="text-xs text-fg-muted">{t.dashboardText}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {isDm && (
            <a className="realm-btn realm-btn--secondary realm-btn--sm" href={`${playersHref}?tab=npcs&new=1`}>
              <Icon name="plus" />
              {t.dashboardCreate}
            </a>
          )}
          <a className="realm-btn realm-btn--secondary realm-btn--sm" href={`${playersHref}?tab=npcs`}>
            <Icon name="arrow-right" />
            {t.showAll}
          </a>
        </div>
      </div>
      <div ref={area} className="min-h-0 flex-1 overflow-hidden">
        {locked && !identity && <p className="text-xs text-fg-muted">{dictionary.characters.review.locked}</p>}
        {failed && <p className="text-xs text-fg-muted">{t.failed}</p>}
        {/* On wide pages the panel takes the height of the characters beside it, so only the stacked one needs its own */}
        {!rows && !failed && !locked && (
          <KeptArea area={cardsArea} ready={false} placeholder={<PlaceholderCards count={STACKED_ROWS} />}>
            {null}
          </KeptArea>
        )}
        {rows && (
          <KeptArea area={cardsArea} ready placeholder={null}>
            {rows.length === 0 && <p className="text-xs text-fg-muted">{isDm ? t.empty : t.emptyPlayer}</p>}
            {visible.length > 0 && (
              <ul ref={grid} className="realm-character-grid">
                {visible.map((row) => (
                  <NpcCard key={row.record.id} row={row} href={`${playersHref}/npcs/${row.record.publicId}`} dictionary={dictionary} />
                ))}
              </ul>
            )}
          </KeptArea>
        )}
      </div>
    </section>
  );
}
