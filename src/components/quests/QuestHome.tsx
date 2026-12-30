/**
 * Quest overview (plan 20261219_plan_ui_feedback_round, F3.2; redesign): the
 * quest bag with the accepted quests beside the notice board where the reader
 * is, further boards below. Papers open right there; a board also opens on a
 * page of its own, as board or as list. Shops have their own page and never
 * stand among the boards.
 */
import { useEffect, useMemo, useState } from 'react';
import ActionMenu from '../base/ActionMenu';
import Button from '../base/Button';
import { useConfirmation } from '../base/ConfirmBar';
import Icon from '../base/Icon';
import SegmentedControl from '../base/SegmentedControl';
import { PaperList, QuestBoard, QuestCloth, type BoardLabels, type PaperEntry } from './QuestBoards';
import type { PaperLabels } from './QuestPaper';
import type { ShowRule } from '../../lib/quests/board';
import { formatMessage } from '../../lib/ui/format';
import '../../styles/campaign.css';

export interface HomeBoard {
  id: string;
  name: string;
  /** Place path, with the shop the board hangs in, e.g. "Phandalin › Stonehill" */
  place: string | null;
  show: ShowRule;
  here: boolean;
  papers: PaperEntry[];
  /** Category of each paper (chips) */
  categories: Record<string, string>;
}

const DISPLAY_KEY = 'realm-quest-display';
type Display = 'board' | 'list';

/** Papers shown of a board on the overview; the rest hangs on its own page */
const SHOWN = 6;

function useDisplay(): [Display, (value: Display) => void] {
  const [display, setDisplay] = useState<Display>('board');
  useEffect(() => {
    if (window.localStorage.getItem(DISPLAY_KEY) === 'list') setDisplay('list');
  }, []);
  return [
    display,
    (value) => {
      setDisplay(value);
      window.localStorage.setItem(DISPLAY_KEY, value);
    },
  ];
}

const noticesOf = (board: HomeBoard, b: BoardLabels) => (board.papers.length === 1 ? b.noticesOne : formatMessage(b.notices, { count: board.papers.length }));

interface HomeProps {
  b: BoardLabels;
  labels: PaperLabels;
  isDm: boolean;
  bag: PaperEntry[];
  boards: HomeBoard[];
  onOpenBoard: (id: string) => void;
  /** DM roles: creates a notice board (there is none until a DM makes one) */
  onCreateBoard?: () => void;
  /** DM roles: three-dot menu of each board (edit, delete) */
  boardActions?: { onEdit: (id: string) => void; onDelete: (id: string) => Promise<void> };
}

export default function QuestHome(props: HomeProps) {
  const { b, labels, boardActions, isDm } = props;
  const confirmation = useConfirmation(b.cancel);
  const boardPart = (board: HomeBoard) => (
    <section key={board.id} aria-label={board.name}>
      <div>
      <h2 className="realm-section-title !items-center">
        <span className="min-w-0 flex-1 !font-serif !text-[length:inherit] !text-fg [overflow-wrap:anywhere]">{board.name}</span>
        {board.here ? (
          <span className="realm-quest-here">{isDm ? b.partyHere : b.here}</span>
        ) : board.show === 'hidden' ? (
          <span className="inline-flex items-center gap-1.5">
            <Icon name="eye-off" />
            {b.hiddenBoard}
          </span>
        ) : null}
        {boardActions && (
          <ActionMenu
            label={formatMessage(b.boardActions, { name: board.name })}
            items={[
              { id: 'edit', label: b.editBoard, icon: 'pencil', onSelect: () => boardActions.onEdit(board.id) },
              {
                id: 'delete',
                label: b.deleteBoard,
                icon: 'trash',
                tone: 'danger',
                onSelect: () => confirmation.ask({ key: board.id, text: formatMessage(b.deleteBoardQuestion, { name: board.name }), label: b.deleteBoard, run: () => boardActions.onDelete(board.id) }),
              },
            ]}
          />
        )}
      </h2>
      {confirmation.bar(board.id)}
      </div>
      <QuestBoard papers={board.papers.slice(0, SHOWN)} labels={labels} empty={b.boardEmpty} />
      <div className="mt-1 flex flex-wrap items-center justify-between gap-x-4">
        <span className="text-2xs text-fg-secondary">{board.papers.length > SHOWN ? noticesOf(board, b) : (board.place ?? '')}</span>
        <Button variant="ghost" size="sm" onClick={() => props.onOpenBoard(board.id)} aria-label={formatMessage(b.openBoard, { name: board.name })}>
          {b.openBoardShort}
        </Button>
      </div>
    </section>
  );
  const [first, ...others] = props.boards;
  return (
    <div className="space-y-8">
      <div className={first ? 'realm-quest-home space-y-8 lg:space-y-0' : undefined}>
        <section>
          <h2 className="realm-section-title !items-center">
            {b.bag}
            <span>{isDm ? b.bagHintDm : b.bagHint}</span>
          </h2>
          <QuestCloth papers={props.bag} labels={labels} empty={b.bagEmpty} />
        </section>
        {first && boardPart(first)}
      </div>
      {others.length > 0 && <div className="grid grid-cols-[minmax(0,1fr)] gap-x-10 gap-y-8 lg:grid-cols-2">{others.map(boardPart)}</div>}
      {props.onCreateBoard && props.boards.length === 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="max-w-2xl text-fg-secondary">{b.noBoardsDm}</p>
          <Button variant="ghost" icon="plus" onClick={props.onCreateBoard}>
            {b.createBoard}
          </Button>
        </div>
      ) : (
        props.boards.length > 0 && <p className="text-fg-secondary">{isDm ? b.boardsHintDm : b.boardsHint}</p>
      )}
    </div>
  );
}

/** One board on its own page */
export function BoardPage({ board, b, labels, onBack }: { board: HomeBoard; b: BoardLabels; labels: PaperLabels; onBack: () => void }) {
  const [display, setDisplay] = useDisplay();
  const [chip, setChip] = useState<string>('all');
  const chips = useMemo(() => [...new Set(Object.values(board.categories))].sort(), [board.categories]);
  // The last quest of a category may be gone: then everything shows again
  const papers = chip === 'all' || !chips.includes(chip) ? board.papers : board.papers.filter((entry) => board.categories[entry.id] === chip);
  return (
    <div className="space-y-5" data-own-head>
      <header className="realm-on-picture space-y-1">
        <Button variant="ghost" size="sm" icon="arrow-left" className="-ml-2" onClick={onBack}>
          {b.back}
        </Button>
        <h1 className="realm-module-header__title">{board.name}</h1>
        <p>{[noticesOf(board, b), board.place].filter(Boolean).join(', ')}</p>
      </header>
      <div className="flex flex-wrap items-center justify-between gap-x-8 gap-y-2">
        {chips.length > 1 && <SegmentedControl label={b.chips.label} value={chip} onChange={setChip} options={[{ value: 'all', label: b.chips.all }, ...chips.map((value) => ({ value, label: value }))]} className="realm-segmented--filter" />}
        <SegmentedControl label={b.display} value={display} onChange={setDisplay} options={(['board', 'list'] as const).map((value) => ({ value, label: b.displays[value] }))} />
      </div>
      {display === 'board' || papers.length === 0 ? <QuestBoard papers={papers} labels={labels} empty={b.boardEmpty} /> : <PaperList papers={papers} b={b} endings={labels.endings} />}
      {papers.some((entry) => entry.content.state === 'sealed') && <p className="max-w-2xl text-fg-secondary">{b.sealedMeaning}</p>}
    </div>
  );
}
