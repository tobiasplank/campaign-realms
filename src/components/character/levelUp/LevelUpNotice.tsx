/**
 * Decides when a character sheet celebrates a new level (feedback of the play
 * session on 2026-12-29): once per level and device when Experience Points or
 * the DM brought it, and at every press of a level up button of the page
 * (`realm:level-up`). The celebration itself loads when it is shown.
 */
import { useEffect, useState, type ComponentProps } from 'react';
import { LEVEL_UP_EVENT, levelUpUnseen, markLevelUpSeen } from '../../../lib/characters/levelUpMoment';
import { later } from '../../base/Later';
import type LevelUpMoment from './LevelUpMoment';

type MomentProps = ComponentProps<typeof LevelUpMoment>;

const Moment = later<MomentProps>(() => import('./LevelUpMoment'), { failed: (props) => props.onFailed() });

/** How long to wait before asking again whether the page is free */
const LOOK_AGAIN_MS = 1500;

/** Nobody types and no other dialog waits for an answer */
const pageIsFree = () => !document.querySelector('dialog[open]') && !document.activeElement?.matches('input, textarea, select, [contenteditable="true"]');

export default function LevelUpNotice({ characterId, earned, ...moment }: Omit<MomentProps, 'onClose' | 'onFailed'> & { characterId: string }) {
  const [open, setOpen] = useState<'by-itself' | 'asked' | null>(null);
  const { level, href } = moment;

  useEffect(() => {
    const ask = () => setOpen('asked');
    window.addEventListener(LEVEL_UP_EVENT, ask);
    return () => window.removeEventListener(LEVEL_UP_EVENT, ask);
  }, []);

  useEffect(() => {
    if (!earned || !levelUpUnseen(characterId, level)) return;
    const look = () => {
      if (!pageIsFree()) return;
      window.clearInterval(timer);
      // Another window may have shown it meanwhile
      if (levelUpUnseen(characterId, level)) setOpen((current) => current ?? 'by-itself');
    };
    const timer = window.setInterval(look, LOOK_AGAIN_MS);
    look();
    return () => window.clearInterval(timer);
  }, [characterId, earned, level]);

  useEffect(() => {
    if (open && earned) markLevelUpSeen(characterId, level);
  }, [open, characterId, earned, level]);

  if (!open) return null;
  return (
    <Moment
      {...moment}
      earned={earned}
      onClose={() => setOpen(null)}
      // Whoever pressed the button gets to the wizard also without the celebration
      onFailed={() => (open === 'asked' ? window.location.assign(href) : setOpen(null))}
    />
  );
}
