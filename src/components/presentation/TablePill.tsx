/**
 * A hint on the other pages of the campaign and on the own character sheet that
 * the DM shows something (plan 07b, 20261229_plan_picture_albums.md): the way to the table, in the header of campaign pages and on phones as a strip above the bar. It loads when the page has nothing
 * else to do, never asks for the vault, and hidden it stays away until
 * something else is shown.
 */
import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import Icon from '../base/Icon';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/presentation';
import { useCampaignKeys } from '../campaign/workspace/useCampaignKeys';
import { fetchContentOutline } from '../../lib/campaignContent/client';
import { loadIdentityState, type Identity } from '../../lib/crypto/identity';
import type { Shown } from '../../lib/presentation/piece';
import { loadStage } from '../../lib/presentation/store';
import { onIdentityUnlocked } from '../../lib/realtime/events';
import { useRealtime } from '../../lib/realtime/useRealtime';
import '../../styles/campaign-head.css';

const TABLES = ['campaign_content'] as const;
const HIDDEN_KEY = 'realm:table-pill-hidden';
const markOf = (piece: Shown) => `${piece.id}|${piece.at}`;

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
  const [shown, setShown] = useState<Shown | null>(null);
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

  const [place] = useState(() => document.querySelector('[data-live]'));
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
  const strip = (
    <aside className="realm-live" data-table aria-label={t.label}>
      <a className="realm-live__link" href={tableHref} title={shown.type === 'picture' ? shown.line : shown.type === 'map' ? shown.title : shown.writing?.title}>
        <Icon name="eye" className="shrink-0" />
        <span className="min-w-0 truncate">
          <span className="realm-live__long">{t.text}</span>
          <span className="realm-live__short">{t.look}</span>
          <span className="realm-live__name">{t.label}</span>
        </span>
        <span className="realm-live__go">{t.open}</span>
      </a>
      <button type="button" className="realm-btn realm-btn--icon realm-live__hide shrink-0" aria-label={t.hide} title={t.hide} onClick={hide}>
        <Icon name="close" />
      </button>
    </aside>
  );
  return (
    <>
      {spoken}
      {place ? createPortal(strip, place) : strip}
    </>
  );
}
