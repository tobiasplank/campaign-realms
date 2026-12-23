/**
 * Events of a long fight (plan 20261221_plan_next_stage/04, phase P1): rounds
 * of turns with attacks, their outcome, hit points and saves in the mix a
 * played fight has. Nobody falls, so the fight can go on for as long as a
 * measurement needs. Events only follow the shapes of
 * `src/lib/encounters/events.ts`; the caller checks them with `eventProblem`.
 */

/**
 * @param combatants joined combatants with `pid`, `kind` and `characterId`
 * @param owners owner's user id by character id
 * @param dm user id of the Dungeon Master
 * @param first number of the first event
 * @param count how many events to make
 * @param random random numbers from 0 to 1
 */
export function fightEvents({ combatants, owners, dm, first, count, random }) {
  const out = [];
  let seq = first;
  const push = (event, authorId = dm, scope = 'all') => {
    out.push({ seq, authorId, scope, event });
    return seq++;
  };
  const die = (sides) => 1 + Math.floor(random() * sides);
  const pick = (list) => list[Math.floor(random() * list.length)];
  const heroes = combatants.filter((item) => item.kind === 'pc');
  const foes = combatants.filter((item) => item.kind !== 'pc');
  const authorOf = (item) => (item.characterId ? owners[item.characterId] : dm);
  const hp = new Map(heroes.map((item) => [item.pid, 60]));
  const report = (hero, applied) =>
    push({ t: 'pcstate', pid: hero.pid, applied, hp: hp.get(hero.pid), hpMax: 80, temp: 0, dying: false, dead: false, conditions: [], deathSaves: { successes: 0, failures: 0 } }, authorOf(hero));

  // Player characters roll their own initiative
  for (const hero of heroes) {
    const roll = die(20);
    push({ t: 'init', pid: hero.pid, value: roll + 2, dice: [roll], mod: 2 }, authorOf(hero));
  }
  const order = [...heroes, ...foes];
  for (let round = 1; out.length < count; round++) {
    for (const actor of order) {
      if (out.length >= count) break;
      push({ t: 'turn', pid: actor.pid, round });
      const isHero = actor.kind === 'pc';
      const target = pick(isHero ? foes : heroes);
      const kind = random();
      if (kind < 0.12) {
        const targets = [target.pid];
        const act = push({ t: 'saveact', pid: actor.pid, targets, name: 'Burst of sparks', ability: 'dex', dc: 13, half: true, damage: { formula: '1d4', dice: [die(4)], mod: 0 } }, authorOf(actor));
        push({ t: 'save', act, pid: target.pid, mode: 'normal', dice: [die(20)], mod: 1 }, authorOf(target));
      } else if (kind < 0.2) {
        push({ t: 'act', pid: actor.pid, action: 'dash' }, authorOf(actor));
      } else {
        const attack = push({ t: 'attack', pid: actor.pid, target: target.pid, name: 'Weapon attack', mode: 'normal', dice: [1 + die(18)], mod: 5, damage: null, later: '1d4' }, authorOf(actor));
        const hit = random() < 0.65;
        const amount = hit ? die(4) : 0;
        push({ t: 'resolve', attack, outcome: hit ? 'hit' : 'miss', amount: 0 });
        if (hit) push({ t: 'dmg', attack, target: target.pid, damage: { formula: '1d4', dice: [amount], mod: 0 } }, authorOf(actor));
        if (hit && target.kind === 'pc') {
          hp.set(target.pid, Math.max(20, hp.get(target.pid) - amount));
          report(target, seq - 1);
        }
      }
      // Dungeon Masters heal opponents again, so nobody falls
      if (isHero) push({ t: 'hp', pid: target.pid, change: 'heal', amount: 10 }, dm, 'gm');
      else push({ t: 'health', pid: actor.pid, state: random() < 0.5 ? 'scratched' : 'unhurt' });
      if (isHero && hp.get(actor.pid) < 40) {
        const heal = push({ t: 'effect', pid: actor.pid, targets: [actor.pid], name: 'Healing', heal: { formula: '2d8+20', dice: [die(8), die(8)], mod: 20 } }, authorOf(actor));
        hp.set(actor.pid, 65);
        report(actor, heal);
      }
      if (random() < 0.1) push({ t: 'cond', pid: actor.pid, condition: 'prone', on: random() < 0.5 }, authorOf(actor));
    }
  }
  return out.slice(0, count);
}
