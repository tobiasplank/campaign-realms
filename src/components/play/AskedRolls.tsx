/**
 * Shows the rolls DM roles ask for: as a dialog, or while the member is in
 * the middle of something as a hint that waits (src/lib/ui/occupied.ts). On
 * the own sheet and, through campaign/workspace/OwnRolls.tsx, on every page
 * of the campaign. What is rolled, declined or withdrawn elsewhere goes from
 * here, too.
 */
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/asks';
import { unrolledAnnouncement } from '../../lib/campaign/rollAnnounce';
import { closedOffers, rememberClosed } from '../../lib/campaign/closedOffers';
import { formatMessage } from '../../lib/ui/format';
import { setNeedsYou } from '../../lib/ui/needsYou';
import { isOccupied } from '../../lib/ui/occupied';
import { dismissToast, showLastingToast, showToast } from '../../lib/ui/toast';
import RollAskDialog from './RollAskDialog';
import { useRollStream } from './RollStream';
import type { AskedRoll } from './useAskedRolls';
import type { Roller } from './useRoller';

/** A roll that just came into the dialog waits this long for a click: it may have been meant for the one before */
export const SETTLE_MS = 600;

interface AskedRollsProps {
  userId: string;
  asks: readonly AskedRoll[];
  /** Takes a roll off the list; false when it was gone */
  onTake: (id: string) => Promise<boolean>;
  roller: Roller;
  /** Heals the character after a roll asked with `then: 'heal'` (a potion a DM role used) */
  onHeal: (amount: number) => void;
  /** Whose roll it is, where the member has more than one character; null says "you" */
  character: string | null;
  dictionary: TranslationDictionary;
}

const topicOf = (id: string) => `roll:${id}`;

export default function AskedRolls({ userId, asks, onTake, roller, onHeal, character, dictionary }: AskedRollsProps) {
  const t = dictionary.asks;
  const stream = useRollStream();
  /** Rolls in the dialog; the others wait as hints */
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const source = useId();
  const placed = useRef(new Set<string>());
  const hinted = useRef(new Set<string>());
  const inDialog = asks.filter(({ id }) => opened.has(id));
  const textOf = useCallback(({ roll }: AskedRoll) => (character ? formatMessage(t.rollFor, { character, roll: roll.label }) : formatMessage(t.roll, { roll: roll.label })), [t, character]);
  const open = useCallback((id: string) => {
    dismissToast(topicOf(id));
    setOpened((current) => new Set([...current, id]));
  }, []);
  const hint = useCallback(
    (ask: AskedRoll) => {
      hinted.current.add(ask.id);
      showLastingToast(textOf(ask), { label: t.rollNow, run: () => open(ask.id) }, 'info', topicOf(ask.id));
    },
    [textOf, t, open],
  );

  const dialogOpen = inDialog.length > 0;
  const currentId = inDialog[0]?.id ?? null;
  const [settled, setSettled] = useState<string | null>(null);
  useEffect(() => {
    if (currentId === null) return;
    const timer = window.setTimeout(() => setSettled(currentId), SETTLE_MS);
    return () => window.clearTimeout(timer);
  }, [currentId]);
  useEffect(() => {
    const fresh = asks.filter(({ id }) => !placed.current.has(id));
    for (const { id } of fresh) placed.current.add(id);
    // One more joins those in the dialog; one put aside on another page only hints
    const closed = closedOffers(userId);
    const free = dialogOpen || !isOccupied();
    const opening = fresh.filter(({ id }) => free && !closed.has(id));
    if (opening.length > 0) setOpened((current) => new Set([...current, ...opening.map(({ id }) => id)]));
    fresh.filter((ask) => !opening.includes(ask)).forEach(hint);
    for (const id of hinted.current) {
      if (asks.some((ask) => ask.id === id)) continue;
      hinted.current.delete(id);
      dismissToast(topicOf(id));
    }
  }, [userId, asks, dialogOpen, hint]);
  useEffect(() => setNeedsYou(source, asks.map((ask) => ({ key: topicOf(ask.id), icon: 'dices', text: textOf(ask), openLabel: t.open, open: () => open(ask.id) }))), [source, asks, textOf, open, t.open]);
  useEffect(() => {
    const shown = hinted.current;
    return () => {
      for (const id of shown) dismissToast(topicOf(id));
      setNeedsYou(source, []);
    };
  }, [source]);

  /** One window rolls: the one that takes the roll off the list */
  const take = async (id: string, then: () => void) => {
    setBusy(true);
    try {
      if (await onTake(id)) then();
      else showToast(t.rollGone, 'info');
    } catch (err) {
      console.error('[play] Taking an asked roll failed:', err);
      showToast(t.rollFailed, 'danger');
    } finally {
      setBusy(false);
    }
  };

  const ask = inDialog[0];
  if (!ask) return null;
  const { roll } = ask;
  const rollNow = () => {
    if (roll.type === 'd20') roller.d20(roll.kind, roll.label, roll.modifier, roll.ability, roll.skill, { ask: ask.id });
    else {
      const entry = roller.formula(roll.kind, roll.label, roll.formula, { ...(roll.critical ? { critical: true } : {}), ...(roll.percent !== undefined ? { percent: roll.percent } : {}) });
      if (entry && roll.then === 'heal') onHeal(entry.total);
    }
  };
  const aside = () => {
    setOpened(new Set());
    for (const item of inDialog) {
      rememberClosed(userId, item.id);
      hint(item);
    }
  };
  return <RollAskDialog key={ask.id} roll={roll} more={inDialog.length - 1} character={character} roller={roller} busy={busy || settled !== ask.id} onRoll={() => void take(ask.id, rollNow)} onDecline={() => void take(ask.id, () => stream?.(unrolledAnnouncement(ask.id, roll.label)))} onClose={aside} dictionary={dictionary} />;
}
