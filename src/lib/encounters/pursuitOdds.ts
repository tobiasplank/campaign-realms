/**
 * How a pursuit with given numbers usually ends (plan
 * documentation/20261221_plan_next_stage/05_pursuits_and_factions.md, section
 * 4, phase 2): plays many simplified pursuits with the functions of
 * pursuitTrack.ts. One quarry, everyone with Speed 30 and average values;
 * all sprint and push, nobody attacks or casts, the first successful grab
 * counts as caught, and every second round the quarry is out of sight. The
 * tests keep the defaults in balance with it, the settings and the start of
 * a pursuit show what a change does. Pure; dice come from `random`.
 */
import { lostFeet } from './complications';
import type { PursuitRules } from './pursuitRules';
import { BESIDE_FEET, freeSprints, grabSaveMode, isBreathless, mayEscape, mayGrab, nearestDistance, runGain, slipsAway, sprintDc, turnFeet, type Placed } from './pursuitTrack';

export interface OddsInput {
  rules: PursuitRules;
  /** Feet between the quarry and every pursuer */
  distance: number;
  pursuers: number;
  random: () => number;
  /** Pursuits played */
  plays?: number;
  quarrySpeed?: number;
  pursuerSpeed?: number;
  /** Share of the rounds with something in the way (half of a d12 table) */
  complications?: number;
}

export interface Odds {
  /** Share of the pursuits that end with the quarry caught, 0 to 1 */
  caught: number;
  /** Rounds on average */
  rounds: number;
  /** Share of the pursuits longer than ten rounds */
  long: number;
}

/** Values of an ordinary creature of low level */
const AVERAGE = { check: 4, con: 1, proficiency: 2, stealth: 3, perception: 12, grabDc: 12, grabSave: 2 };
const ROUNDS_MAX = 40;

interface Runner extends Placed {
  speed: number;
  sprints: number;
  exhaustion: number;
}

/** Same dice every time, so a line about the odds only changes when a number does */
export function steadyDice(): () => number {
  let state = 20261224;
  return () => (state = (state * 48271) % 2147483647) / 2147483647;
}

export function pursuitOdds({ rules, distance, pursuers, random, plays = 2000, quarrySpeed = 30, pursuerSpeed = 30, complications = 0.5 }: OddsInput): Odds {
  const d20 = () => 1 + Math.floor(random() * 20);
  const breath = freeSprints(rules, AVERAGE);
  let caught = 0;
  let rounds = 0;
  let long = 0;

  /** A sprint with a push; false when the runner is out of breath afterwards */
  const run = (runner: Runner, lost: number, limit = Infinity): boolean => {
    const penalty = 2 * runner.exhaustion;
    const pushed = d20() + AVERAGE.check - penalty >= rules.pushDc ? rules.pushFeet : 0;
    const way = turnFeet(runner.speed, runner.exhaustion, [], 1) + pushed;
    runner.position = Math.min(Math.max(limit, runner.position), runner.position + runGain(way, 0, lostFeet(way, lost)));
    runner.sprints++;
    const dc = sprintDc(rules, runner.sprints, breath);
    if (dc !== null && d20() + AVERAGE.con - penalty < dc) runner.exhaustion++;
    return !isBreathless(rules, runner.speed, runner.exhaustion);
  };

  const play = (): { caught: boolean; rounds: number } => {
    const quarry: Runner = { pid: 'quarry', position: distance, speed: quarrySpeed, sprints: 0, exhaustion: 0 };
    let hunters: Runner[] = Array.from({ length: pursuers }, (_, index) => ({ pid: `p${index}`, position: 0, speed: pursuerSpeed, sprints: 0, exhaustion: 0 }));
    for (let round = 1; round <= ROUNDS_MAX; round++) {
      const stumbles = random() < complications && d20() + AVERAGE.check - 2 * quarry.exhaustion < rules.complicationDc;
      if (!run(quarry, stumbles ? rules.complicationLoss : 0)) return { caught: true, rounds: round };
      const running: Runner[] = [];
      for (const hunter of hunters) {
        const goesOn = run(hunter, 0, quarry.position);
        if (mayGrab(rules, true, hunter, quarry)) {
          const others = hunters.filter((other) => other !== hunter && nearestDistance(quarry, [other])! <= BESIDE_FEET);
          const dice = grabSaveMode(quarry, [hunter, ...others]) === 'advantage' ? [d20(), d20()] : [d20()];
          if (Math.max(...dice) + AVERAGE.grabSave - 2 * quarry.exhaustion < AVERAGE.grabDc) return { caught: true, rounds: round };
        }
        if (goesOn) running.push(hunter);
      }
      hunters = running;
      if (hunters.length === 0) return { caught: false, rounds: round };
      const hides = random() < 0.5 && mayEscape(rules, round, nearestDistance(quarry, hunters));
      if (hides && slipsAway(d20() + AVERAGE.stealth - 2 * quarry.exhaustion, [AVERAGE.perception])) return { caught: false, rounds: round };
    }
    return { caught: false, rounds: ROUNDS_MAX };
  };

  for (let index = 0; index < plays; index++) {
    const result = play();
    if (result.caught) caught++;
    if (result.rounds > 10) long++;
    rounds += result.rounds;
  }
  return { caught: caught / plays, rounds: rounds / plays, long: long / plays };
}
