/**
 * The reader's own characters in a running fight (split from EncounterRun.tsx,
 * fix plan documentation/20261223_audit_2a_fixplan.md, S9): at a glance
 * outside their turn (G8), and the sheet's key values on their turn (G2).
 */
import '../../i18n/parts/encounters';
import '../../i18n/parts/vocabulary';
import type { Combatant } from '../../lib/encounters/state';
import { formatMessage } from '../../lib/ui/format';
import { speedWithConditions } from '../../lib/play/conditions';
import { formatMeasure } from '../../lib/ui/units';
import CombatantAvatar from './CombatantAvatar';
import type { Fight } from './fightActions';
import { TurnNoteEditor } from './TurnNote';
import '../../styles/play.css';
import '../../styles/fight.css';

/** Players outside their turn: their own characters at a glance (G8) */
export function OwnCards({ fight }: { fight: Fight }) {
  const { dictionary, t, lang, ownInFight, pcArmor, ownPlay, portraits } = fight;
  const conditionNames = dictionary.vocabulary.conditions;
  const andList = new Intl.ListFormat(lang, { type: 'conjunction' });
  const ownCard = (item: Combatant) => {
    const armor = item.characterId ? pcArmor.get(item.characterId) : undefined;
    const values = [
      item.pc ? `${formatMessage(t.hpValue, { hp: item.pc.hp, hpMax: item.pc.hpMax })}${item.pc.temp > 0 ? ` ${formatMessage(t.hpTemp, { temp: item.pc.temp })}` : ''}` : null,
      armor === undefined ? null : formatMessage(t.acValue, { ac: armor }),
      item.pc?.dead ? t.dead : item.pc?.dying ? t.dying : null,
      item.gaveUp ? t.gaveUp : null,
    ].filter((value): value is string => value !== null);
    return (
      <li key={item.pid} className="flex items-start gap-3 rounded-lg border border-line-subtle bg-surface-sunken px-3 py-2">
        <CombatantAvatar combatant={item} portraits={portraits} size="md" sheetOf={item.name} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-fg">{item.name}</p>
          <p className="text-xs text-fg-secondary">{values.join(' · ')}</p>
          {(item.conditions.length > 0 || item.concentrating || item.dodging) && (
            <p className="text-xs text-warning">
              {andList.format([...item.conditions.map((condition) => conditionNames[condition]), ...(item.concentrating ? [t.track.concentrating] : []), ...(item.dodging ? [t.track.dodging] : [])])}
            </p>
          )}
          {item.characterId && ownPlay.has(item.characterId) && !item.pc?.dead && <TurnNoteEditor dictionary={dictionary} play={ownPlay.get(item.characterId)!} />}
        </div>
      </li>
    );
  };
  return (
    <ul className="grid gap-2 sm:grid-cols-2" aria-label={t.ownCharacters}>
      {ownInFight.map(ownCard)}
    </ul>
  );
}

/** Players on their turn: the sheet's key values as tiles (G2) */
export function TurnStats({ fight, item, characterId }: { fight: Fight; item: Combatant; characterId: string }) {
  const { dictionary, t, pcArmor, pcSpeed } = fight;
  const sheet = dictionary.statBlock;
  const armor = pcArmor.get(characterId);
  const speed = pcSpeed.get(characterId);
  const tiles: [string, string, string | null][] = [
    [sheet.hitPoints, item.pc ? `${item.pc.hp}/${item.pc.hpMax}` : '–', item.pc && item.pc.temp > 0 ? formatMessage(t.hpTemp, { temp: item.pc.temp }) : null],
    [sheet.armorClass, armor === undefined ? '–' : String(armor), null],
    [sheet.speed, speed === undefined ? '–' : formatMeasure(speedWithConditions(speed, [], fight.exhaustionNow(item)), 'foot'), null],
    [sheet.initiative, item.initiative === null ? '–' : String(item.initiative), null],
  ];
  return (
    <dl className="grid basis-full grid-cols-2 gap-2 sm:grid-cols-4" aria-label={formatMessage(t.turnStats, { name: item.name })}>
      {tiles.map(([label, value, extra]) => (
        <div key={label} className="realm-stat-tile realm-stat-tile--fit">
          <dt className="block truncate text-2xs text-fg-muted">{label}</dt>
          <dd className="block whitespace-nowrap font-mono text-xl font-bold leading-tight text-fg sm:text-2xl">{value}</dd>
          {extra && <dd className="text-2xs text-accent">{extra}</dd>}
        </div>
      ))}
    </dl>
  );
}
