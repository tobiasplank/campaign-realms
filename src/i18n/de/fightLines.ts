/** German lines of a running fight in the campaign's streams, with their versions for the reader (`[I18N-7]`, src/lib/ui/address.ts). */
import type { texts as english } from '../en/fightLines';

export const texts: typeof english = {
  fightLines: {
    start: "Das Encounter „{title}“ beginnt.",
    paused: "Der Kampf ist pausiert.",
    resumed: "Der Kampf geht weiter.",
    join: {
      other: "Kommen dazu: {names}.",
      names: "Du kommst dazu.",
      namesAlso: "Du kommst dazu. Ebenfalls dabei: {names}.",
    },
    leave: {
      other: "{name} verlässt das Encounter.",
      name: "Du verlässt das Encounter.",
    },
    unveil: "{name} taucht auf.",
    arrives: {
      other: "Kommt in Runde {round} dazu: {names}.",
      names: "Du kommst in Runde {round} dazu.",
      namesAlso: "Du kommst in Runde {round} dazu, ebenso {names}.",
    },
    arrived: {
      other: "Ist jetzt dabei: {names}.",
      names: "Du bist jetzt dabei.",
      namesAlso: "Du bist jetzt dabei, ebenso {names}.",
    },
    init: {
      other: "{name} würfelt Initiative {value}.",
      name: "Du würfelst Initiative {value}.",
    },
    inits: "Initiative: {list}.",
    you: "Du",
    order: "Der DM hat die Reihenfolge geändert.",
    turnOnly: {
      other: "{name} ist am Zug.",
      name: "Du bist am Zug.",
    },
    health: {
      other: "{name}: {state}.",
      name: "Du: {state}.",
    },
    reveal: "{name}: RK {ac}, TP {hp}/{hpMax}.",
    hide: "Die Werte von {name} sind wieder verborgen.",
    pcDamage: {
      other: "{name} erleidet {amount} Schaden.",
      name: "Du erleidest {amount} Schaden.",
    },
    pcHeal: {
      other: "{name} erhält {amount} Trefferpunkte zurück.",
      name: "Du erhältst {amount} Trefferpunkte zurück.",
    },
    pcTemp: {
      other: "{name} erhält {amount} temporäre Trefferpunkte.",
      name: "Du erhältst {amount} temporäre Trefferpunkte.",
    },
    pcRevive: {
      other: "Der DM korrigiert den Tod von {name}: zurück mit {amount} Trefferpunkten.",
      name: "Der DM korrigiert deinen Tod: zurück mit {amount} Trefferpunkten.",
    },
    pcSet: {
      other: "Der DM setzt die Trefferpunkte von {name} auf {amount}.",
      name: "Der DM setzt deine Trefferpunkte auf {amount}.",
    },
    pcUndo: {
      other: "Der DM nimmt eine Änderung an {name} zurück.",
      name: "Der DM nimmt eine Änderung an dir zurück.",
    },
    attack: {
      other: "{attacker} greift {target} mit {attack} an: {total}.",
      attacker: "Du greifst {target} mit {attack} an: {total}.",
      target: "{attacker} greift dich mit {attack} an: {total}.",
      attackerTarget: "Du greifst dich selbst mit {attack} an: {total}.",
    },
    attackCritical: {
      other: "{attacker} greift {target} mit {attack} an: kritischer Treffer ({total}).",
      attacker: "Du greifst {target} mit {attack} an: kritischer Treffer ({total}).",
      target: "{attacker} greift dich mit {attack} an: kritischer Treffer ({total}).",
      attackerTarget: "Du greifst dich selbst mit {attack} an: kritischer Treffer ({total}).",
    },
    resolved: {
      other: "{attacker} gegen {target}: {outcome}, {amount} Schaden.",
      attacker: "Du gegen {target}: {outcome}, {amount} Schaden.",
      target: "{attacker} gegen dich: {outcome}, {amount} Schaden.",
      attackerTarget: "Du gegen dich selbst: {outcome}, {amount} Schaden.",
    },
    resolvedNoDamage: {
      other: "{attacker} gegen {target}: {outcome}.",
      attacker: "Du gegen {target}: {outcome}.",
      target: "{attacker} gegen dich: {outcome}.",
      attackerTarget: "Du gegen dich selbst: {outcome}.",
    },
    damageRolled: {
      other: "{attacker} würfelt {amount} Schaden gegen {target}.",
      attacker: "Du würfelst {amount} Schaden gegen {target}.",
      target: "{attacker} würfelt {amount} Schaden gegen dich.",
      attackerTarget: "Du würfelst {amount} Schaden gegen dich selbst.",
    },
    rerollOpen: {
      other: "{name} wiederholt den W20: {old} oder {die}.",
      name: "Du wiederholst den W20: {old} oder {die}.",
    },
    reroll: {
      other: "{name} wiederholt den W20 ({old} wird {die}) und behält {kept}.",
      name: "Du wiederholst den W20 ({old} wird {die}) und behältst {kept}.",
    },
    conditionOn: {
      other: "{name}: {condition}.",
      name: "Du hast jetzt den Zustand {condition}.",
    },
    conditionOff: {
      other: "{name}: nicht mehr {condition}.",
      name: "Du hast den Zustand {condition} nicht mehr.",
    },
    concentrationOn: {
      other: "{name} konzentriert sich.",
      name: "Du konzentrierst dich.",
    },
    concentrationOff: {
      other: "{name} beendet die Konzentration.",
      name: "Du beendest die Konzentration.",
    },
    concentrationKept: {
      other: "{name} hält die Konzentration ({total} gegen SG {dc}).",
      name: "Du hältst die Konzentration ({total} gegen SG {dc}).",
    },
    concentrationLost: {
      other: "{name} verliert die Konzentration ({total} gegen SG {dc}).",
      name: "Du verlierst die Konzentration ({total} gegen SG {dc}).",
    },
    deathSave: {
      other: "{name} würfelt einen Todesrettungswurf: {die}.",
      name: "Du würfelst einen Todesrettungswurf: {die}.",
    },
    saveAction: {
      other: "{actor} setzt {action} ein: {targets} machen einen Rettungswurf auf {ability}.",
      actor: "Du setzt {action} ein: {targets} machen einen Rettungswurf auf {ability}.",
      targets: "{actor} setzt {action} ein: Du machst einen Rettungswurf auf {ability}.",
      targetsAlso: "{actor} setzt {action} ein: Du machst einen Rettungswurf auf {ability}, ebenso {targets}.",
      actorTargets: "Du setzt {action} ein und machst selbst einen Rettungswurf auf {ability}.",
      actorTargetsAlso: "Du setzt {action} ein und machst selbst einen Rettungswurf auf {ability}, ebenso {targets}.",
    },
    save: {
      other: "{name} würfelt {total} beim Rettungswurf.",
      name: "Du würfelst {total} beim Rettungswurf.",
    },
    effect: {
      other: "{actor} setzt {action} auf {targets} ein.",
      actor: "Du setzt {action} auf {targets} ein.",
      targets: "{actor} setzt {action} auf dich ein.",
      targetsAlso: "{actor} setzt {action} auf dich ein, ebenso auf {targets}.",
      actorTargets: "Du setzt {action} auf dich selbst ein.",
      actorTargetsAlso: "Du setzt {action} auf dich selbst ein, ebenso auf {targets}.",
    },
    effectAlone: {
      other: "{actor} setzt {action} ein.",
      actor: "Du setzt {action} ein.",
    },
    act: {
      other: "{name} führt die Aktion {action} aus.",
      name: "Du führst die Aktion {action} aus.",
    },
    actHelp: {
      other: "{name} führt die Aktion {action} für {target} aus.",
      name: "Du führst die Aktion {action} für {target} aus.",
      target: "{name} führt die Aktion {action} für dich aus.",
    },
    roll: {
      other: "{name} würfelt {label}: {total}.",
      name: "Du würfelst {label}: {total}.",
    },
    rollDm: "Der DM würfelt {label}: {total}.",
    rollSomeone: "Wurf {label}: {total}.",
    gaveUp: {
      other: "{name} gibt auf.",
      name: "Du gibst auf.",
    },
    fightsOn: {
      other: "{name} kämpft weiter.",
      name: "Du kämpfst weiter.",
    },
    flees: {
      other: "{name} will fliehen.",
      name: "Du willst fliehen.",
    },
    staysToFight: {
      other: "{name} will kämpfen.",
      name: "Du willst kämpfen.",
    },
    lobbyModes: { fight: "Der Kampf beginnt: Alle würfeln Initiative.", pursuit: "Die Verfolgung beginnt: Alle würfeln Initiative.", open: "Zurück zur Auswahl zwischen Kampf und Verfolgung." },
    chase: "Verfolgung: {quarry}, Vorsprung {lead}.",
    quarries: { players: "die Spieler fliehen", opponents: "die Gegner fliehen" },
    move: {
      other: "{name}: {move} {total}.",
      name: "Du: {move} {total}.",
    },
    moves: { run: "Laufen", hide: "Verstecken", obstacle: "Hindernis" },
    chaseRound: "Verfolgungsrunde {round} abgeschlossen: Vorsprung {lead}.",
    chaseHidden: "Die Fliehenden haben sich versteckt und sind entkommen.",
    chaseOff: "Die Verfolgung ist vorbei.",
    pursuit: {
      other: "Verfolgung: {pursuers} hinter {quarry} her.",
      pursuers: "Verfolgung: Du bist hinter {quarry} her.",
      pursuersAlso: "Verfolgung: Du bist hinter {quarry} her. Ebenfalls auf der Jagd: {pursuers}.",
      quarry: "Verfolgung: Du fliehst vor {pursuers}.",
      quarryAlso: "Verfolgung: Du fliehst vor {pursuers}. Ebenfalls auf der Flucht: {quarry}.",
    },
    runs: {
      other: "{name} läuft {distance}.",
      name: "Du läufst {distance}.",
    },
    sprints: {
      other: "{name} sprintet {distance}.",
      name: "Du sprintest {distance}.",
    },
    grabs: {
      other: "{name} packt {target}.",
      name: "Du packst {target}.",
      target: "{name} packt dich.",
    },
    shoves: {
      other: "{name} schubst {target}.",
      name: "Du schubst {target}.",
      target: "{name} schubst dich.",
    },
    tears: {
      other: "{name} reißt sich von {by} los.",
      name: "Du reißt dich von {by} los.",
      by: "{name} reißt sich von dir los.",
    },
    tearFails: {
      other: "{name} kommt nicht von {by} los.",
      name: "Du kommst nicht von {by} los.",
      by: "{name} kommt nicht von dir los.",
    },
    letsGo: {
      other: "{name} lässt {target} los.",
      name: "Du lässt {target} los.",
      target: "{name} lässt dich los.",
    },
    placed: {
      other: "Der DM hat die Verfolgung geändert für: {names}.",
      names: "Der DM hat die Verfolgung für dich geändert.",
      namesAlso: "Der DM hat die Verfolgung für dich geändert, ebenso für: {names}.",
    },
    slips: {
      other: "{names}: Heimlichkeit gewürfelt, um zu entkommen.",
      names: "Du würfelst Heimlichkeit, um zu entkommen.",
      namesAlso: "Du würfelst Heimlichkeit, um zu entkommen, ebenso {names}.",
    },
    complication: "Im Weg: {text}",
    wayFree: "Der Weg ist frei.",
    idea: {
      other: "{name} hat eine eigene Idee: {text}",
      name: "Du hast eine eigene Idee: {text}",
    },
    obstructs: {
      other: "{name} wirft den Verfolgern etwas in den Weg.",
      name: "Du wirfst den Verfolgern etwas in den Weg.",
    },
    slipped: {
      other: "Entkommen: {names}.",
      names: "Du bist entkommen.",
      namesAlso: "Du bist entkommen. Ebenfalls entkommen: {names}.",
    },
    seen: {
      other: "Gesehen: {names}.",
      names: "Du wurdest gesehen.",
      namesAlso: "Du wurdest gesehen. Ebenfalls gesehen: {names}.",
    },
    end: "Das Encounter ist vorbei.",
  },
};
