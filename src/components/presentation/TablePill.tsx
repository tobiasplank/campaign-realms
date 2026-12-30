/**
 * A hint on the other pages of the campaign and on the own character sheet that
 * the DM shows something (plan 07b, 20261229_plan_picture_albums.md): a pill with the way to the table. It loads when the page has nothing
 * else to do, never asks for the vault, and hidden it stays away until
 * something else is shown.
 */
import { useCallback, useEffect, useState } from 'react';
import Icon from '../base/Icon';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/presentation';
import { useCampaignKeys } from '../campaign/workspace/useCampaignKeys';
import { fetchContentOutline } from '../../lib/campaignContent/client';
import { loadIdentityState, type Identity } from '../../lib/crypto/identity';
import type { StagePiece } from '../../lib/presentation/piece';
import { loadStage } from '../../lib/presentation/store';
import { onIdentityUnlocked } from '../../lib/realtime/events';
import { useRealtime } from '../../lib/realtime/useRealtime';
import '../../styles/campaign.css';

const TABLES = ['campaign_content'] as const;
const HIDDEN_KEY = 'realm:table-pill-hidden';
const markOf = (piece: StagePiece) => `${piece.id}|${piece.at}`;

interface Props {
  lang: Locale;
  userId: string;
  campaignId: string;
  tableHref: string;
}

export default function TablePill({ lang, userId, campaignId, tableHref }: Props) {
  const t = getTranslations(lang).presentation.pill;
  const [identity, setIdentity] = useState<Identity | null>(null);
  const [used, setUsed] = useState(false);
  const { keys } = useCampaignKeys(campaignId, used ? identity : null);
  const [shown, setShown] = useState<StagePiece | null>(null);
  const [hidden, setHidden] = useState(() => window.sessionStorage.getItem(HIDDEN_KEY));

  useEffect(() => {
    let active = true;
    const look = () =>
      void loadIdentityState(userId).then(
        (state) => active && state.state === 'unlocked' && setIdentity(state.identity),
        () => undefined,
      );
    look();
    const stop = onIdentityUnlocked(look);
    return () => {
      active = false;
      stop();
    };
  }, [userId]);

  const load = useCallback(async () => {
    if (!identity) return;
    try {
      // Most campaigns have nothing on the table: one small question, no keys
      if (!used) {
        if ((await fetchContentOutline(campaignId, 'stage')).length > 0) setUsed(true);
        return;
      }
      if (keys) setShown((await loadStage({ campaignId, keys, identity }))?.shown ?? null);
    } catch (err) {
      console.error('[presentation] Looking at the table failed:', err instanceof Error ? err.name : 'unknown');
    }
  }, [campaignId, identity, keys, used]);
  useEffect(() => void load(), [load]);
  useRealtime(campaignId, TABLES, () => void load(), { enabled: identity !== null, throttleMs: 1000 });

  const told = shown && hidden !== markOf(shown);
  // Said once: the words stay the same while the DM leafs through an album
  const spoken = (
    <p className="sr-only" aria-live="polite">
      {told ? t.text : ''}
    </p>
  );
  if (!told) return spoken;
  const hide = () => {
    window.sessionStorage.setItem(HIDDEN_KEY, markOf(shown));
    setHidden(markOf(shown));
  };
  return (
    <>
      {spoken}
      <aside className="realm-fight-pill" data-table aria-label={t.label}>
        <Icon name="eye" className="shrink-0 text-accent" />
        <div className="min-w-0">
          <p className="text-sm font-semibold leading-snug text-fg">{t.text}</p>
          {shown.line && <p className="truncate text-2xs text-fg-secondary">{shown.line}</p>}
        </div>
        <a className="realm-btn realm-btn--primary realm-btn--sm shrink-0" href={tableHref}>
          {t.open}
        </a>
        <button type="button" className="realm-btn realm-btn--ghost realm-btn--sm shrink-0" aria-label={t.hide} title={t.hide} onClick={hide}>
          <Icon name="close" />
        </button>
      </aside>
    </>
  );
}
