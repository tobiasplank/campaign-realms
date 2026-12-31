/**
 * The running fight in the header of every campaign page, on phones as a
 * strip above the bar (plan 20261230_plan_redesign_foundation.md): round,
 * whether an own character acts, and the way to the fight; the whole of it is
 * the link. Loads only once the vault is unlocked in this tab (it never asks for
 * it) and reloads on the encounter signals. On phones it hides per page for this tab.
 * Paused fights have no pill; it comes back when the fight goes on.
 */
import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import Icon from '../base/Icon';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/encounters';
import { useCampaignKeys } from '../campaign/workspace/useCampaignKeys';
import { loadIdentityState, type Identity } from '../../lib/crypto/identity';
import { withTitle } from '../../lib/encounters/note';
import { fightPill } from '../../lib/encounters/pill';
import { stateOf } from '../../lib/encounters/openedFights';
import { useRunningFight } from '../../lib/encounters/useRunningFight';
import { formatMessage } from '../../lib/ui/format';
import { WIDE_WORKSPACE } from '../../lib/ui/media';
import { useEncounterNotes } from './useEncounterNotes';
import '../../styles/campaign-head.css';

const IDENTITY_CHECK_MS = 30_000;
const hiddenKey = (path: string) => `realm:fight-pill-hidden:${path}`;

interface Props {
  lang: Locale;
  userId: string;
  campaignId: string;
  fightHref: string;
}

export default function FightPill({ lang, userId, campaignId, fightHref }: Props) {
  const dictionary = getTranslations(lang).encounters;
  const t = dictionary.pill;
  const [identity, setIdentity] = useState<Identity | null>(null);
  const { loaded } = useRunningFight(campaignId, identity);
  // The key for the name the fight may carry since a pause (FB-5)
  const { keys } = useCampaignKeys(campaignId, loaded?.encounter ? identity : null);
  const { notes } = useEncounterNotes(campaignId, loaded?.encounter ? keys : null, identity);
  const [hidden, setHidden] = useState(() => window.sessionStorage.getItem(hiddenKey(window.location.pathname)) === '1');

  useEffect(() => {
    if (identity) return;
    let active = true;
    const check = () =>
      loadIdentityState(userId)
        .then((state) => active && state.state === 'unlocked' && setIdentity(state.identity))
        .catch(() => undefined);
    void check();
    const timer = window.setInterval(check, IDENTITY_CHECK_MS);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [identity, userId]);

  const shown = loaded?.encounter ? loaded : null;

  const pill = useMemo(() => (shown ? fightPill(withTitle(stateOf(shown), shown.encounter ? notes?.get(shown.encounter.id)?.note : undefined), shown.authority, userId, (type) => (type ? dictionary.run.unknownKinds[type] : dictionary.run.unknownCreature)) : null), [shown, notes, userId, dictionary]);

  // The overview's painted button starts a fight or leads to the one that runs
  const runs = loaded ? loaded.encounter !== null : null;
  useEffect(() => {
    if (runs !== null) document.querySelector('[data-session-control]')?.toggleAttribute('data-fights', runs);
  }, [runs]);

  // While that button is in view, phones need no second way there (campaign-head.css)
  useEffect(() => {
    const control = document.querySelector('[data-session-control]');
    const button = control?.querySelector('[data-fight-go]');
    if (!control || !button) return;
    const watch = new IntersectionObserver((entries) => control.toggleAttribute('data-fight-shown', entries[entries.length - 1].isIntersecting));
    watch.observe(button);
    return () => watch.disconnect();
  }, []);

  const [place] = useState(() => document.querySelector('[data-live]'));
  if (!pill || (hidden && !(place && window.matchMedia(WIDE_WORKSPACE).matches))) return null;
  const hide = () => {
    window.sessionStorage.setItem(hiddenKey(window.location.pathname), '1');
    setHidden(true);
  };
  const round = pill.round > 0 ? formatMessage(t.round, { round: pill.round }) : t.running;
  const own = pill.ownEscape ? t.ownEscape : pill.ownTurn ? t.yours : pill.ownNext ? t.ownNext : null;
  const strip = (
    <aside className="realm-live" data-fight data-stress={own ? '' : undefined} aria-label={t.label}>
      <a className="realm-live__link" href={fightHref} title={[pill.title || dictionary.run.untitled, pill.closing ? t.closing : pill.turnName && formatMessage(t.turn, { name: pill.turnName })].filter(Boolean).join(': ')}>
        <Icon name="swords" className="shrink-0" />
        <span className="min-w-0 truncate" aria-live="polite">
          <span className="realm-live__long">{own ?? (pill.round > 0 ? formatMessage(t.fight, { round }) : t.running)}</span>
          <span className="realm-live__short">{pill.ownEscape ? t.escapeShort : pill.ownTurn ? t.ownShort : pill.ownNext ? t.nextShort : round}</span>
        </span>
        <span className="realm-live__go">{t.go}</span>
      </a>
      <button type="button" className="realm-btn realm-btn--icon realm-live__hide shrink-0" aria-label={t.hide} title={t.hide} onClick={hide}>
        <Icon name="close" />
      </button>
    </aside>
  );
  return place ? createPortal(strip, place) : strip;
}
