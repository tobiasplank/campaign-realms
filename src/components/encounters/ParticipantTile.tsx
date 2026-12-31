/**
 * A chosen participant in the wizard (split from ParticipantBoard.tsx): name,
 * where it comes from, its number and a menu that moves it to another side or
 * faction or takes it out.
 */
import ActionMenu, { type ActionMenuItem } from '../base/ActionMenu';
import NumberStepper from '../base/NumberStepper';
import PictureRow from '../base/PictureRow';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/encounters';
import type { CombatantImage } from '../../lib/encounters/events';
import { isSecretlyLate } from '../../lib/encounters/latecomers';
import { isCountable, PARTICIPANT_COUNT_MAX, type PreparedParticipant } from '../../lib/encounters/prepared';
import { formatMessage } from '../../lib/ui/format';
import SourcePicture, { type PictureSources } from './SourcePicture';

interface ParticipantTileProps extends Pick<PictureSources, 'portraits' | 'faceOf'> {
  dictionary: TranslationDictionary;
  item: PreparedParticipant;
  name: string;
  /** Challenge rating of a monster or creature, as the lists show it */
  challenge?: string;
  /** Members of a party */
  members: string[];
  images: ReadonlyMap<string, CombatantImage>;
  /** Where it can move */
  moves: ActionMenuItem[];
  onCount: (count: number) => void;
  onRemove: () => void;
  /** Opens when it comes; fights only */
  onLater?: () => void;
  onOpen: () => void;
}

export default function ParticipantTile({ dictionary, item, name, challenge, members, images, portraits, faceOf, moves, onCount, onRemove, onLater, onOpen }: ParticipantTileProps) {
  const t = dictionary.encounters;
  const what = item.source === 'party' ? members.join(', ') || t.wizard.noMembers : challenge ? formatMessage(t.challengeValue, { cr: challenge }) : t.sourceNames[item.source];
  const detail = item.arrives === undefined ? what : [what, formatMessage(isSecretlyLate(item) ? t.run.arrivesSecretly : t.run.arrivesIn, { round: item.arrives })].join(', ');
  return (
    <PictureRow
      picture={<SourcePicture of={item} images={images} portraits={portraits} faceOf={faceOf} />}
      name={name}
      detail={detail}
      onOpen={onOpen}
      end={
        <span className="realm-participant__end">
          {isCountable(item.source) && (
            <NumberStepper
              value={item.count}
              min={1}
              max={PARTICIPANT_COUNT_MAX}
              onChange={onCount}
              label={formatMessage(t.countOf, { name })}
              decreaseLabel={t.countLess}
              increaseLabel={t.countMore}
              remove={{ label: formatMessage(t.wizard.removeNamed, { name }), onRemove }}
            />
          )}
          <ActionMenu
            label={formatMessage(t.factions.actionsFor, { name })}
            heading={t.factions.moveTo}
            items={[...moves, ...(onLater ? [{ id: 'later', label: t.run.comesLater, icon: 'clock' as const, separated: true, onSelect: onLater }] : []), { id: 'remove', label: t.remove, icon: 'trash', tone: 'danger', separated: true, onSelect: onRemove }]}
          />
        </span>
      }
    />
  );
}
