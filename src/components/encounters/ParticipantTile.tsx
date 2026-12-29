/**
 * A chosen participant in the wizard (split from ParticipantBoard.tsx): name,
 * where it comes from, its number and a menu that moves it to another side or
 * faction or takes it out.
 */
import ActionMenu, { type ActionMenuItem } from '../base/ActionMenu';
import Icon from '../base/Icon';
import NumberStepper from '../base/NumberStepper';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/encounters';
import { isCountable, PARTICIPANT_COUNT_MAX, type PreparedParticipant } from '../../lib/encounters/prepared';
import { formatMessage } from '../../lib/ui/format';
import { SOURCE_ICONS } from './sourceIcons';
import '../../styles/play.css';

interface ParticipantTileProps {
  dictionary: TranslationDictionary;
  item: PreparedParticipant;
  name: string;
  /** Members of a party */
  members: string[];
  /** Where it can move */
  moves: ActionMenuItem[];
  onCount: (count: number) => void;
  onRemove: () => void;
  onOpen: () => void;
}

export default function ParticipantTile({ dictionary, item, name, members, moves, onCount, onRemove, onOpen }: ParticipantTileProps) {
  const t = dictionary.encounters;
  return (
    <li className="realm-tile flex flex-wrap items-center gap-2 px-3 py-2">
      <Icon name={SOURCE_ICONS[item.source]} className="shrink-0 text-fg-muted" />
      <button type="button" className="min-w-36 flex-1 text-left" onClick={onOpen}>
        <span className="block break-words text-sm font-semibold text-fg hover:text-accent">{name}</span>
        <span className="block text-2xs text-fg-muted">
          {t.sourceNames[item.source]}
          {item.source === 'party' && ` · ${members.join(', ') || t.wizard.noMembers}`}
        </span>
      </button>
      {isCountable(item.source) && (
        <NumberStepper value={item.count} min={1} max={PARTICIPANT_COUNT_MAX} onChange={onCount} label={t.count} decreaseLabel={t.countLess} increaseLabel={t.countMore} format={(value) => `× ${value}`} remove={{ label: formatMessage(t.wizard.removeNamed, { name }), onRemove }} />
      )}
      <ActionMenu
        label={formatMessage(t.factions.actionsFor, { name })}
        heading={t.factions.moveTo}
        items={[...moves, { id: 'remove', label: t.remove, icon: 'trash', tone: 'danger', separated: true, onSelect: onRemove }]}
      />
    </li>
  );
}
