/** What becomes of the items when a quest ends (plan 07, phase 3b): each leaves the inventories or stays */
import PictureRow from '../base/PictureRow';
import SegmentedControl from '../base/SegmentedControl';
import type { DetailsProps } from './questFacts';
import QuestItemPicture from './QuestItemPicture';
import { holdersLine } from './questHolders';
import '../../i18n/parts/quests';
import type { OpenQuest } from '../../lib/quests';
import type { QuestHoldings } from '../../lib/quests/questHoldings';
import { handOver, suggestsHandOver, type QuestItemEntry } from '../../lib/quests/questItems';
import type { QuestEnding } from '../../lib/quests/quest';
import { formatMessage } from '../../lib/ui/format';
import '../../styles/campaign.css';

export type ItemChoices = Readonly<Record<string, boolean>>;

/** What was chosen, before that what is suggested, each with as many pieces as are there; two lines never count the same piece */
export function handedItems({ items, payload }: Pick<OpenQuest, 'items' | 'payload'>, choices: ItemChoices, ending: QuestEnding, holdings: QuestHoldings | null): QuestItemEntry[] {
  if (!holdings) return [];
  const goes = items.filter((entry) => choices[entry.id] ?? suggestsHandOver(entry, ending, payload.objectives));
  const parts = handOver(goes.map(({ id, ref, need }) => ({ ref, need: need ?? 1, reason: id })), holdings.holders);
  return goes.flatMap((entry) => {
    const need = -parts.flatMap(({ reason, items: pieces }) => (reason === entry.id ? pieces : [])).reduce((sum, { quantity }) => sum + quantity, 0);
    return need > 0 ? [{ ...entry, need }] : [];
  });
}

const piecesOf = (entry: QuestItemEntry, holdings: QuestHoldings) =>
  handOver([{ ref: entry.ref, need: entry.need ?? 1, reason: '' }], holdings.holders).map(({ holder, items }) => ({ holder, count: items.reduce((sum, { quantity }) => sum - quantity, 0) }));

interface QuestItemsEndProps extends DetailsProps {
  ending: QuestEnding;
  holdings: QuestHoldings;
  choices: ItemChoices;
  onChoose: (choices: ItemChoices) => void;
}

export default function QuestItemsEnd({ ending, holdings, choices, onChoose, ...props }: QuestItemsEndProps) {
  const { quest, dictionary, context } = props;
  const t = dictionary.quests.items.end;
  const lines = quest.items.map((entry) => ({ entry, pieces: piecesOf(entry, holdings) })).filter(({ pieces }) => pieces.length > 0);
  if (lines.length === 0) return null;
  return (
    <section>
      <h2 className="realm-section-title">{t.title}</h2>
      <ul className="realm-surface realm-list-rule realm-picture-rows realm-picture-rows--below">
        {lines.map(({ entry, pieces }) => {
          const goes = choices[entry.id] ?? suggestsHandOver(entry, ending, quest.payload.objectives);
          const name = context.itemLabel(entry.ref);
          const count = pieces.reduce((sum, piece) => sum + piece.count, 0);
          return (
            <PictureRow
              key={entry.id}
              picture={<QuestItemPicture itemRef={entry.ref} context={context} />}
              name={count > 1 ? formatMessage(t.pieces, { count, item: name }) : name}
              detail={goes ? formatMessage(t.goesFrom, { who: holdersLine(pieces, holdings, props) }) : t.staysThere}
              end={
                <SegmentedControl
                  label={name}
                  value={goes ? 'goes' : 'stays'}
                  onChange={(value) => onChoose({ ...choices, [entry.id]: value === 'goes' })}
                  options={[
                    { value: 'goes', label: t.goes },
                    { value: 'stays', label: t.stays },
                  ]}
                />
              }
            />
          );
        })}
      </ul>
    </section>
  );
}
