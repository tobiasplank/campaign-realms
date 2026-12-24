/**
 * When a player is asked for initiative (plan
 * documentation/20261221_plan_next_stage/05_pursuits_and_factions.md, phase
 * 3): once DM roles chose what begins, and later for own characters who join
 * a running fight. The window opens by itself, once per question; closed
 * without a roll it opens again from the lobby.
 */
import { useEffect, useState } from 'react';
import type { FightState } from './useFight';

export interface InitiativeCall {
  /** What begins; `late`: the fight already runs */
  mode: 'fight' | 'pursuit' | 'late';
  /** Own characters asked, also those who have rolled since */
  pids: string[];
}

export function useInitiativeCall({ isDm, state, lobby, chasing, missing, mine }: FightState) {
  const mode: InitiativeCall['mode'] | null = isDm || state.ended || chasing ? null : lobby ? state.lobbyMode : 'late';
  const waiting = mode === null ? '' : missing.filter(mine).map((item) => item.pid).join(' ');
  const [asked, setAsked] = useState<(InitiativeCall & { open: boolean }) | null>(null);
  useEffect(() => {
    setAsked((last) => {
      const before = last?.mode === mode ? last : null;
      if (mode === null || waiting === '') return before;
      const pids = waiting.split(' ');
      if (before && pids.every((pid) => before.pids.includes(pid))) return before;
      return { mode, pids: before?.open ? [...new Set([...before.pids, ...pids])] : pids, open: true };
    });
  }, [mode, waiting]);
  const show = (open: boolean) => setAsked((last) => (last ? { ...last, open } : null));
  return { call: asked?.open && asked.mode === mode ? asked : null, close: () => show(false), reopen: () => show(true) };
}
