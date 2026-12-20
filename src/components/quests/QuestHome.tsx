/**
 * Quest overview (plan 20261219_plan_ui_feedback_round, F3.2): where the
 * party is, the quest bag with the accepted quests, the notice boards in
 * reach as miniatures and the shops at the place. One board opens on its
 * own page with a board or list display.
 */
import { useEffect, useMemo, useState } from 'react';
import ActionMenu from '../base/ActionMenu';
import Button from '../base/Button';
import { useConfirmation } from '../base/ConfirmBar';
import Icon from '../base/Icon';
import SegmentedControl from '../base/SegmentedControl';
import UserAvatar from '../base/UserAvatar';
import { PaperList, QuestBoard, QuestCloth, type BoardLabels, type PaperEntry } from './QuestBoards';
import type { PaperLabels } from './QuestPaper';
import type { ShowRule } from '../../lib/quests/board';
import { formatMessage } from '../../lib/ui/format';

export interface HomeBoard {
  id: string;
  name: string;
  /** Place path, e.g. "Phandalin › Stonehill" */
  place: string | null;
  show: ShowRule;
  here: boolean;
  papers: PaperEntry[];
  /** Category of each paper (chips) */
  categories: Record<string, string>;
  fresh: number;
}

export interface WhereaboutsLine {
  id: string;
  name: string;
  members: string[];
  place: string | null;
}

export interface ShopLink {
  id: string;
  name: string;
  detail: string;
  href: string | null;
}

const DISPLAY_KEY = 'realm-quest-display';
type Display = 'board' | 'list';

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

function SectionTitle({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="mb-3 mt-8 first:mt-0">
      <h2 className="flex flex-wrap items-baseline gap-x-3 gap-y-1 font-serif text-lg font-bold text-heading">
        {title}
        {hint && <small className="font-sans text-xs font-normal text-fg-muted">{hint}</small>}
      </h2>
      <div className="mt-1 h-px bg-gradient-to-r from-line-gold to-transparent" />
    </div>
  );
}

function Pill({ tone, icon, children }: { tone: 'here' | 'dm' | 'count' | 'hidden'; icon?: 'map-pin' | 'eye' | 'eye-off'; children: React.ReactNode }) {
  const tones = {
    here: 'bg-accent/15 text-accent',
    dm: 'bg-gold/15 text-gold',
    hidden: 'bg-surface-sunken text-fg-muted border border-line-subtle',
    count: 'border border-line-subtle text-fg-secondary',
  } as const;
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-2xs font-semibold ${tones[tone]}`}>
      {icon && <Icon name={icon} />}
      {children}
    </span>
  );
}

interface HomeProps {
  b: BoardLabels;
  labels: PaperLabels;
  isDm: boolean;
  summary: string;
  whereabouts: WhereaboutsLine[];
  bagTitle: string;
  bag: PaperEntry[];
  finished: number;
  onChronicle: () => void;
  boards: HomeBoard[];
  onOpenBoard: (id: string) => void;
  shopsTitle: string;
  shops: ShopLink[];
  /** DM roles: buttons above the overview */
  actions?: React.ReactNode;
  /** DM roles: creates a notice board (there is none until a DM makes one) */
  onCreateBoard?: () => void;
  /** DM roles: three-dot menu of each board (edit, delete) */
  boardActions?: { onEdit: (id: string) => void; onDelete: (id: string) => Promise<void> };
}

export default function QuestHome(props: HomeProps) {
  const { b, labels } = props;
  const confirmation = useConfirmation(b.cancel);
  const boardActions = props.boardActions;
  const [display] = useDisplay();
  return (
    <div>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-fg-muted">{props.summary}</p>
        <div className="flex flex-wrap items-center gap-2">
          {props.whereabouts.map((line) => (
            <div key={line.id} className="realm-surface flex items-center gap-3 rounded-full border border-line-gold py-1.5 pl-2 pr-4">
              <span className="flex">
                {line.members.slice(0, 5).map((member, index) => (
                  <UserAvatar key={`${member}-${index}`} src={null} name={member} size="xs" className={index > 0 ? '-ml-2' : ''} />
                ))}
              </span>
              <span className="text-xs leading-tight">
                <b className="block font-serif text-sm text-heading">{line.name}</b>
                <span className="text-fg-muted">{b.staysIn}</span>
              </span>
              <span className={`inline-flex items-center gap-1 text-sm font-semibold ${line.place ? 'text-gold' : 'text-fg-muted'}`}>
                <Icon name="map-pin" />
                {line.place ?? b.nowhere}
              </span>
            </div>
          ))}
          {props.actions}
        </div>
      </div>

      <SectionTitle title={b.bag} hint={props.isDm ? b.bagHintDm : b.bagHint} />
      {display === 'list' ? (
        <PaperList papers={props.bag} b={b} />
      ) : (
        <QuestCloth
          title={props.bagTitle}
          papers={props.bag}
          labels={labels}
          empty={b.bagEmpty}
          footer={
            props.finished > 0 ? (
              <button type="button" className="underline-offset-2 hover:underline" onClick={props.onChronicle}>
                {formatMessage(b.chronicleLink, { count: props.finished })} →
              </button>
            ) : undefined
          }
        />
      )}
      {display === 'list' && props.bag.length === 0 && <p className="text-sm text-fg-muted">{b.bagEmpty}</p>}

      {/* No board exists or none is in reach: players see no board area at all */}
      {(props.boards.length > 0 || props.onCreateBoard) && <SectionTitle title={b.boardsTitle} hint={props.isDm ? b.boardsHintDm : b.boardsHint} />}
      {props.boards.length === 0 ? (
        props.onCreateBoard && (
          <div className="realm-tile flex flex-wrap items-center justify-between gap-3 p-4">
            <p className="text-sm text-fg-muted">{b.noBoardsDm}</p>
            <Button variant="secondary" size="sm" icon="plus" onClick={props.onCreateBoard}>
              {b.createBoard}
            </Button>
          </div>
        )
      ) : (
        <ul className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
          {props.boards.map((board) => (
            <li key={board.id} className="relative space-y-2">
              {boardActions && (
                <div className="absolute right-2 top-2 z-10 rounded-full bg-surface">
                  <ActionMenu
                    label={formatMessage(b.boardActions, { name: board.name })}
                    items={[
                      { id: 'open', label: b.openBoardShort, icon: 'eye', onSelect: () => props.onOpenBoard(board.id) },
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
                </div>
              )}
              <button
                type="button"
                onClick={() => props.onOpenBoard(board.id)}
                aria-label={formatMessage(b.openBoard, { name: board.name })}
                className={`realm-surface block w-full overflow-hidden rounded-xl border border-line-subtle text-left transition hover:border-line-gold focus-visible:border-line-gold ${board.show === 'hidden' ? 'opacity-70' : ''}`}
              >
                <QuestBoard name={board.name} papers={board.papers.slice(0, 6).map((paper) => ({ ...paper, onOpen: undefined }))} labels={labels} empty="" mini />
                <span className="block p-3">
                  <b className="block font-serif text-base text-heading">{board.name}</b>
                  <span className="mt-0.5 flex items-center gap-1 text-xs text-fg-muted">
                    <Icon name="map-pin" />
                    {board.place ?? b.noPlace}
                  </span>
                  <span className="mt-2 flex flex-wrap gap-1.5">
                    {board.here && (
                      <Pill tone="here" icon="map-pin">
                        {props.isDm ? b.partyHere : b.here}
                      </Pill>
                    )}
                    {!board.here && board.show === 'always' && board.place && (
                      <Pill tone="dm" icon="eye">
                        {b.shownByDm}
                      </Pill>
                    )}
                    {board.show === 'hidden' && (
                      <Pill tone="hidden" icon="eye-off">
                        {b.hiddenBoard}
                      </Pill>
                    )}
                    <Pill tone="count">
                      {board.papers.length === 1 ? b.noticesOne : formatMessage(b.notices, { count: board.papers.length })}
                      {board.fresh > 0 ? ` · ${formatMessage(b.fresh, { count: board.fresh })}` : ''}
                    </Pill>
                  </span>
                </span>
              </button>
              {confirmation.bar(board.id)}
            </li>
          ))}
        </ul>
      )}

      {props.shops.length > 0 && (
        <>
          <SectionTitle title={props.shopsTitle} hint={b.shopsHint} />
          <ul className="flex flex-wrap gap-3">
            {props.shops.map((shop) => {
              const inner = (
                <>
                  <span className="flex size-10 items-center justify-center rounded-full border border-line-gold bg-surface-sunken text-gold">
                    <Icon name="store" />
                  </span>
                  <span>
                    <b className="block font-serif text-heading">{shop.name}</b>
                    <span className="text-xs text-fg-muted">{shop.detail}</span>
                  </span>
                </>
              );
              return (
                <li key={shop.id}>
                  {shop.href ? (
                    <a href={shop.href} className="realm-surface flex min-w-[15rem] items-center gap-3 rounded-xl border border-line-subtle px-4 py-3 transition hover:border-line-gold">
                      {inner}
                    </a>
                  ) : (
                    <span className="realm-surface flex min-w-[15rem] items-center gap-3 rounded-xl border border-line-subtle px-4 py-3">{inner}</span>
                  )}
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}

/** One board (or the chronicle) on its own page */
export function BoardPage({ board, b, labels, onBack, hint }: { board: HomeBoard; b: BoardLabels; labels: PaperLabels; onBack: () => void; hint?: string }) {
  const [display, setDisplay] = useDisplay();
  const [chip, setChip] = useState<string>('all');
  const chips = useMemo(() => [...new Set(Object.values(board.categories))].sort(), [board.categories]);
  const papers = chip === 'all' ? board.papers : board.papers.filter((entry) => board.categories[entry.id] === chip);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="ghost" size="sm" icon="arrow-left" onClick={onBack}>
          {b.back}
        </Button>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {chips.length > 1 && (
            <div className="flex flex-wrap gap-1.5" role="group" aria-label={b.chips.all}>
              {['all', ...chips].map((value) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={chip === value}
                  onClick={() => setChip(value)}
                  className={`rounded-full border px-3 py-1 text-xs transition ${chip === value ? 'border-line-gold bg-gold/10 text-gold' : 'border-line-subtle text-fg-muted hover:text-fg'}`}
                >
                  {value === 'all' ? b.chips.all : value}
                </button>
              ))}
            </div>
          )}
          <SegmentedControl label={b.display} value={display} onChange={setDisplay} options={(['board', 'list'] as const).map((value) => ({ value, label: b.displays[value] }))} />
        </div>
      </div>
      {hint && <p className="text-sm text-fg-muted">{hint}</p>}
      {display === 'board' ? (
        <QuestBoard name={board.name} papers={papers} labels={labels} empty={b.boardEmpty} />
      ) : papers.length === 0 ? (
        <p className="text-sm text-fg-muted">{b.boardEmpty}</p>
      ) : (
        <PaperList papers={papers} b={b} />
      )}
    </div>
  );
}
