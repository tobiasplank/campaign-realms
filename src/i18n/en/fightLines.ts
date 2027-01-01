/** Lines of a running fight in the campaign's streams, with their versions for the reader (`[I18N-7]`, src/lib/ui/address.ts). */
export const texts = {
  fightLines: {
    start: "The encounter \"{title}\" begins.",
    paused: "The fight is paused.",
    resumed: "The fight goes on.",
    join: {
      other: "Joining: {names}.",
      names: "You join.",
      namesAlso: "You join. Also joining: {names}.",
    },
    leave: {
      other: "{name} leaves the encounter.",
      name: "You leave the encounter.",
    },
    unveil: "{name} shows up.",
    arrives: {
      other: "Arriving in round {round}: {names}.",
      names: "You arrive in round {round}.",
      namesAlso: "You arrive in round {round}, and so do {names}.",
    },
    arrived: {
      other: "Now in the fight: {names}.",
      names: "You are now in the fight.",
      namesAlso: "You are now in the fight, and so are {names}.",
    },
    init: {
      other: "{name} rolls initiative {value}.",
      name: "You roll initiative {value}.",
    },
    inits: "Initiative: {list}.",
    you: "You",
    order: "The DM changed the turn order.",
    turnOnly: {
      other: "It's {name}'s turn.",
      name: "It's your turn.",
    },
    health: {
      other: "{name}: {state}.",
      name: "You: {state}.",
    },
    reveal: "{name}: AC {ac}, HP {hp}/{hpMax}.",
    hide: "The values of {name} are hidden again.",
    pcDamage: {
      other: "{name} takes {amount} damage.",
      name: "You take {amount} damage.",
    },
    pcHeal: {
      other: "{name} regains {amount} hit points.",
      name: "You regain {amount} hit points.",
    },
    pcTemp: {
      other: "{name} gets {amount} temporary hit points.",
      name: "You get {amount} temporary hit points.",
    },
    pcRevive: {
      other: "The DM corrects the death of {name}: back with {amount} hit points.",
      name: "The DM corrects your death: back with {amount} hit points.",
    },
    pcSet: {
      other: "The DM sets the hit points of {name} to {amount}.",
      name: "The DM sets your hit points to {amount}.",
    },
    pcUndo: {
      other: "The DM takes back a change to {name}.",
      name: "The DM takes back a change to you.",
    },
    attack: {
      other: "{attacker} attacks {target} with {attack}: {total}.",
      attacker: "You attack {target} with {attack}: {total}.",
      target: "{attacker} attacks you with {attack}: {total}.",
      attackerTarget: "You attack yourself with {attack}: {total}.",
    },
    attackCritical: {
      other: "{attacker} attacks {target} with {attack}: critical hit ({total}).",
      attacker: "You attack {target} with {attack}: critical hit ({total}).",
      target: "{attacker} attacks you with {attack}: critical hit ({total}).",
      attackerTarget: "You attack yourself with {attack}: critical hit ({total}).",
    },
    resolved: {
      other: "{attacker} against {target}: {outcome}, {amount} damage.",
      attacker: "You against {target}: {outcome}, {amount} damage.",
      target: "{attacker} against you: {outcome}, {amount} damage.",
      attackerTarget: "You against yourself: {outcome}, {amount} damage.",
    },
    resolvedNoDamage: {
      other: "{attacker} against {target}: {outcome}.",
      attacker: "You against {target}: {outcome}.",
      target: "{attacker} against you: {outcome}.",
      attackerTarget: "You against yourself: {outcome}.",
    },
    damageRolled: {
      other: "{attacker} rolls {amount} damage against {target}.",
      attacker: "You roll {amount} damage against {target}.",
      target: "{attacker} rolls {amount} damage against you.",
      attackerTarget: "You roll {amount} damage against yourself.",
    },
    rerollOpen: {
      other: "{name} re-rolls the d20: {old} or {die}.",
      name: "You re-roll the d20: {old} or {die}.",
    },
    reroll: {
      other: "{name} re-rolls the d20 from {old} to {die} and keeps {kept}.",
      name: "You re-roll the d20 from {old} to {die} and keep {kept}.",
    },
    conditionOn: {
      other: "{name} is now {condition}.",
      name: "You are now {condition}.",
    },
    conditionOff: {
      other: "{name} is no longer {condition}.",
      name: "You are no longer {condition}.",
    },
    concentrationOn: {
      other: "{name} concentrates.",
      name: "You concentrate.",
    },
    concentrationOff: {
      other: "{name} stops concentrating.",
      name: "You stop concentrating.",
    },
    concentrationKept: {
      other: "{name} keeps concentration ({total} against DC {dc}).",
      name: "You keep concentration ({total} against DC {dc}).",
    },
    concentrationLost: {
      other: "{name} loses concentration ({total} against DC {dc}).",
      name: "You lose concentration ({total} against DC {dc}).",
    },
    deathSave: {
      other: "{name} rolls a death save: {die}.",
      name: "You roll a death save: {die}.",
    },
    saveAction: {
      other: "{actor} uses {action}: {targets} make a {ability} saving throw.",
      actor: "You use {action}: {targets} make a {ability} saving throw.",
      targets: "{actor} uses {action}: you make a {ability} saving throw.",
      targetsAlso: "{actor} uses {action}: you make a {ability} saving throw. Also rolling: {targets}.",
      actorTargets: "You use {action} and make a {ability} saving throw yourself.",
      actorTargetsAlso: "You use {action} and make a {ability} saving throw yourself. Also rolling: {targets}.",
    },
    save: {
      other: "{name} rolls {total} on the saving throw.",
      name: "You roll {total} on the saving throw.",
    },
    effect: {
      other: "{actor} uses {action} on {targets}.",
      actor: "You use {action} on {targets}.",
      targets: "{actor} uses {action} on you.",
      targetsAlso: "{actor} uses {action} on you, and also on {targets}.",
      actorTargets: "You use {action} on yourself.",
      actorTargetsAlso: "You use {action} on yourself, and also on {targets}.",
    },
    effectAlone: {
      other: "{actor} uses {action}.",
      actor: "You use {action}.",
    },
    act: {
      other: "{name} takes the {action} action.",
      name: "You take the {action} action.",
    },
    actHelp: {
      other: "{name} takes the {action} action for {target}.",
      name: "You take the {action} action for {target}.",
      target: "{name} takes the {action} action for you.",
    },
    roll: {
      other: "{name} rolls {label}: {total}.",
      name: "You roll {label}: {total}.",
    },
    rollDm: "The Dungeon Master rolls {label}: {total}.",
    rollSomeone: "Roll {label}: {total}.",
    gaveUp: {
      other: "{name} gives up.",
      name: "You give up.",
    },
    fightsOn: {
      other: "{name} fights on.",
      name: "You fight on.",
    },
    flees: {
      other: "{name} wants to flee.",
      name: "You want to flee.",
    },
    staysToFight: {
      other: "{name} wants to fight.",
      name: "You want to fight.",
    },
    lobbyModes: { fight: "The fight begins: everyone rolls initiative.", pursuit: "The pursuit begins: everyone rolls initiative.", open: "Back to the choice between fight and pursuit." },
    chase: "Pursuit: {quarry}, lead {lead}.",
    quarries: { players: "the players flee", opponents: "the opponents flee" },
    move: {
      other: "{name}: {move} {total}.",
      name: "You: {move} {total}.",
    },
    moves: { run: "Run", hide: "Hide", obstacle: "Obstacle" },
    chaseRound: "Pursuit round {round} closed: lead {lead}.",
    chaseHidden: "The quarry hid and escaped.",
    chaseOff: "The pursuit is over.",
    pursuit: {
      other: "Pursuit: {pursuers} after {quarry}.",
      pursuers: "Pursuit: you are after {quarry}.",
      pursuersAlso: "Pursuit: you are after {quarry}. Also pursuing: {pursuers}.",
      quarry: "Pursuit: you flee from {pursuers}.",
      quarryAlso: "Pursuit: you flee from {pursuers}. Also fleeing: {quarry}.",
    },
    runs: {
      other: "{name} runs {distance}.",
      name: "You run {distance}.",
    },
    sprints: {
      other: "{name} sprints {distance}.",
      name: "You sprint {distance}.",
    },
    grabs: {
      other: "{name} grabs {target}.",
      name: "You grab {target}.",
      target: "{name} grabs you.",
    },
    shoves: {
      other: "{name} shoves {target}.",
      name: "You shove {target}.",
      target: "{name} shoves you.",
    },
    tears: {
      other: "{name} tears loose from {by}.",
      name: "You tear loose from {by}.",
      by: "{name} tears loose from you.",
    },
    tearFails: {
      other: "{name} doesn't get loose from {by}.",
      name: "You don't get loose from {by}.",
      by: "{name} doesn't get loose from you.",
    },
    letsGo: {
      other: "{name} lets go of {target}.",
      name: "You let go of {target}.",
      target: "{name} lets go of you.",
    },
    placed: {
      other: "The DM changed the pursuit for {names}.",
      names: "The DM changed the pursuit for you.",
      namesAlso: "The DM changed the pursuit for you, and also for {names}.",
    },
    slips: {
      other: "{names}: rolled Stealth to escape.",
      names: "You roll Stealth to escape.",
      namesAlso: "You roll Stealth to escape. Also rolling: {names}.",
    },
    complication: "In the way: {text}",
    wayFree: "The way is free.",
    idea: {
      other: "{name} has an idea: {text}",
      name: "You have an idea: {text}",
    },
    obstructs: {
      other: "{name} throws something in the way of the pursuers.",
      name: "You throw something in the way of the pursuers.",
    },
    slipped: {
      other: "Escaped: {names}.",
      names: "You escaped.",
      namesAlso: "You escaped. Also escaped: {names}.",
    },
    seen: {
      other: "Spotted: {names}.",
      names: "You were spotted.",
      namesAlso: "You were spotted. Also spotted: {names}.",
    },
    end: "The encounter is over.",
  },
};
