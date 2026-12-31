/**
 * How the stroke of hit points shows a change that just happened (redesign,
 * stage 6): what is lost or gained stays marked for a moment. A gain then
 * stays until the red has grown over it, so the stroke never falls back.
 */

export interface HitPointMark {
  /** The hit points before the change */
  from: number;
  /** The red follows to the new value */
  follows: boolean;
}

/** How long a change stays marked, and how long the red takes to follow (the transition in play.css, with a little room) */
export const MARK_MS = 1400;
export const FOLLOW_MS = 760;

/** Hit points changed: several changes in a row count from the first one, unless the red already followed it */
export const markChange = (mark: HitPointMark | null, before: number): HitPointMark => (mark && !mark.follows ? mark : { from: before, follows: false });

/** The time of a mark is over: the red follows a gain before the mark goes */
export const nextMark = (mark: HitPointMark, hp: number): HitPointMark | null => (!mark.follows && mark.from < hp ? { ...mark, follows: true } : null);
