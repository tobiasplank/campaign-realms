/**
 * The running fight's stage (plan 20261215_plan_session_one_feedback.md, S1;
 * redesign, stage 7): head, then the turn. Wide stages stand in columns: DM
 * roles have the order on the left, the turn in the middle and the chosen
 * combatant on the right; players the turn (which takes two columns itself)
 * and their own plan and values beside it. Narrow ones show one thing below
 * the other. The stage's own width decides, not the window's.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import '../../styles/fight.css';

/** Smallest stage width in pixels that holds three columns */
const STAGE_WIDE_MIN = 60 * 16;

interface EncounterStageProps {
  isDm: boolean;
  head: (wide: boolean) => ReactNode;
  /** Reaction prompts, right under the head, where a player looks first (G8). They stand in the stage itself: inside another box they would stop sticking at its end */
  prompts: ReactNode;
  /** What asks or tells right now, across the whole width */
  notices: ReactNode;
  /** DM roles: the order; only shown in columns */
  order?: ReactNode;
  turn: (wide: boolean) => ReactNode;
  /** Beside the turn; only shown in columns */
  aside: ReactNode;
  /** What opens over the stage */
  drawers: (wide: boolean) => ReactNode;
}

export default function EncounterStage({ isDm, head, prompts, notices, order, turn, aside, drawers }: EncounterStageProps) {
  const host = useRef<HTMLDivElement>(null);
  const [wide, setWide] = useState(() => typeof window !== 'undefined' && window.innerWidth >= STAGE_WIDE_MIN + 64);
  useEffect(() => {
    const element = host.current;
    if (!element || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([entry]) => setWide(entry.contentRect.width >= STAGE_WIDE_MIN));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return (
    <section ref={host} className="realm-stage" aria-labelledby="running-encounter">
      {head(wide)}
      {prompts}
      <div className="realm-stage__notices space-y-4">{notices}</div>
      {wide ? (
        <div className="realm-stage__columns" data-order={isDm || undefined}>
          {isDm && <div className="min-w-0">{order}</div>}
          <div className="min-w-0">{turn(true)}</div>
          <div className="min-w-0 space-y-6">{aside}</div>
        </div>
      ) : (
        turn(false)
      )}
      {drawers(wide)}
    </section>
  );
}
