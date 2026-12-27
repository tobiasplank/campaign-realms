/**
 * The figures of an open map (plan 20261227_plan_map_figures.md, step 3), the
 * same way for DM roles and players: what shows, what is chosen, and every
 * change with its way back.
 */
import { useEffect, useMemo, useState } from 'react';
import { getTranslations, type Locale } from '../../../i18n';
import '../../../i18n/parts/mapFigures';
import type { FigureChange } from '../../../lib/maps/figures/changes';
import { undoing } from '../../../lib/maps/figures/changes';
import { FIGURES_MAX, type Figure } from '../../../lib/maps/figures/figure';
import { bareCell, sourcesOfMap, sourcesOfViews } from '../../../lib/maps/figures/look';
import { newMark } from '../../../lib/maps/figures/seal';
import { landing, spotsAround } from '../../../lib/maps/figures/spots';
import { boardTokens, calledIn, copyTokens } from '../../../lib/maps/figures/token';
import type { Point } from '../../../lib/maps/grid';
import type { MapGridSettings } from '../../../lib/maps/map';
import type { Size } from '../../../lib/srd/vocabulary';
import { formatMessage } from '../../../lib/ui/format';
import { ServerMessageError } from '../../../lib/ui/serverMessage';
import { dismissToast, showToast, showUndoToast } from '../../../lib/ui/toast';
import type { MapItem } from '../MapsApp';
import type { MapAccess } from '../OpenMapPage';
import type { FigureMove, FigureToken } from './FigureLayer';
import type { Placing } from './FigurePanel';
import { useBoard } from './useBoard';
import { useCopies } from './useCopies';
import { useFaces } from './useFaces';
import { useFights } from './useFights';

const NO_START: Point = { x: 0, y: 0 };

interface FiguresOptions {
  lang: Locale;
  access: MapAccess;
  item: MapItem;
  userId: string;
  publicId: string;
  isDm: boolean;
  /** The grid the reader sees */
  grid: MapGridSettings | null;
  /** The panel asks for names before there is a figure */
  needed: boolean;
  /** A fight is being put on this map */
  fighting?: boolean;
  /** Where the characters stand in what players see (useRoomyItem) */
  onSpots?: (spots: readonly Point[]) => void;
}

/** Moves follow each other quickly: only the last one offers the way back */
const TOPIC = 'map-figures';

export function useFigures({ lang, access, item, userId, publicId, isDm, grid, needed, fighting = false, onSpots }: FiguresOptions) {
  const t = getTranslations(lang).mapFigures;
  const { open, views, scene } = item;
  const { hand, version, failed: boardFailed } = useBoard(access, isDm ? open : null, () => showToast(formatMessage(t.full, { max: FIGURES_MAX }), 'warning'));
  /** Another one only when copies are found elsewhere or opened with another key: the maps load anew with every change of content */
  const found = open ? `${open.id} ${open.map.payload.picture.key}` : `${item.version} ${views?.map(({ first, keys }) => first + keys.length).join(' ') ?? ''}`;
  const sources = useMemo(() => (isDm ? null : open ? sourcesOfMap(open) : views ? sourcesOfViews(views) : null), [isDm, found]); // eslint-disable-line react-hooks/exhaustive-deps -- `found` stands for map and views
  const copies = useCopies(access.campaignId, sources);
  const board = useMemo(() => (hand ? { figures: hand.figures(), seen: hand.loaded().seen } : null), [hand, version]); // eslint-disable-line react-hooks/exhaustive-deps -- the hand stays the same object, `version` tells of changes
  const some = (board?.figures.length ?? 0) + copies.figures.length > 0;
  const faces = useFaces(access, userId, publicId, needed || some);
  const standing = useMemo(() => (board?.figures ?? copies.figures).map(({ of }) => of), [board, copies.figures]);
  const fights = useFights(lang, access, userId, standing, fighting);
  const start = scene.start ?? NO_START;
  const { figures: seen, canMove } = copies;
  useEffect(() => onSpots?.(seen.filter(({ of }) => of.kind === 'character').map(({ x, y }) => ({ x, y }))), [seen, onSpots]);
  const tokens = useMemo((): FigureToken[] => (board ? boardTokens(board.figures, board.seen, faces, fights) : copyTokens(seen, start, canMove, faces, fights)), [board, seen, start.x, start.y, faces, fights]); // eslint-disable-line react-hooks/exhaustive-deps -- `canMove` follows from the copies, `start` from its numbers
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const here = useMemo(() => new Set(tokens.flatMap(({ key }) => (chosen.has(key) ? [key] : []))), [tokens, chosen]);

  const bare = bareCell(scene.size);
  const within = ({ x, y }: Point): Point => ({ x: Math.min(scene.size.width, Math.max(0, x)), y: Math.min(scene.size.height, Math.max(0, y)) });
  /** Changes that belong together, with one way back; no text: it shows by itself */
  const change = (changes: FigureChange[], done?: string) => {
    if (!hand) return;
    const before = hand.figures();
    const back = changes.flatMap((one) => undoing(before, one, newMark));
    hand.change(changes);
    if (done && back.length > 0) showUndoToast(done, () => hand.change(back), 'success', undefined, TOPIC);
  };
  const told = (some: readonly FigureToken[], one: string, many: string) => (some.length === 1 ? formatMessage(one, { name: calledIn(t, some[0]) }) : formatMessage(many, { count: some.length }));

  const moveOwn = async (character: string, from: Point, to: Point) => {
    const inCopy = ({ x, y }: Point): Point => ({ x: x + start.x, y: y + start.y });
    /** Null, or why it stays where it is */
    const put = async (at: Point): Promise<string | null> => {
      const result = await copies.move(character, inCopy(at));
      return result === 'moved' ? null : result === 'unseen' ? t.cantSee : t.notMoved;
    };
    const problem = await put(to);
    if (problem) return showToast(problem, 'warning');
    if (copies.sees(character, inCopy(from))) {
      const back = async () => {
        const refused = await put(from);
        if (refused) throw new ServerMessageError(refused);
      };
      return showUndoToast(t.done.movedOwn, back, 'success', undefined, TOPIC);
    }
    // Out of the fog there is no way back, nor to a move before
    dismissToast(TOPIC);
    showToast(t.done.movedOwn, 'success');
  };

  return {
    tokens,
    faces,
    /** The running fight, when somebody on this map takes part in it */
    fight: fights.running,
    /** The loaded fight behind it */
    loaded: fights.loaded,
    /** Its newest state could not be loaded */
    stale: fights.stale,
    reloadFight: fights.reload,
    /** All figures as DM roles store them; null until they are read, and for players */
    stored: board?.figures ?? null,
    /** Puts figures where others stood, all in one step */
    exchange: (drop: readonly string[], figures: readonly Figure[], done: string) => change([{ do: 'drop', ids: drop }, { do: 'place', figures }], done),
    chosen: here,
    bare,
    /** Null for players; what is not stored yet */
    state: hand?.state() ?? null,
    problem: hand?.problem() ?? null,
    retry: () => hand?.retry(),
    discard: () => hand?.discard(),
    failed: boardFailed || copies.failed,
    choose: (key: string) => setChosen(new Set(here.has(key) ? [...here].filter((one) => one !== key) : [...here, key])),
    chooseNone: () => setChosen(new Set()),
    move: (moves: FigureMove[]) => {
      if (isDm) change([{ do: 'move', spot: newMark(), to: moves.map(({ token, to }) => ({ id: token.key, x: to.x, y: to.y })) }], told(moves.map(({ token }) => token), t.done.moved, t.done.movedMany));
      else for (const { token, to } of moves) if (token.card) void moveOwn(token.card.id, { x: token.x, y: token.y }, to);
    },
    /** False while the figures aren't there yet: whom to place stays chosen */
    place: ({ who, name, hidden, each }: Placing, at: Point): boolean => {
      if (!hand) {
        showToast(boardFailed ? t.loadFailed : t.notYet, 'info');
        return false;
      }
      const sizes = who.map((_, index): Size => each?.[index].size ?? 'medium');
      const taken = tokens.map(({ x, y, size }) => ({ x, y, size }));
      const spots = who.length === 1 ? [landing(grid, sizes[0], at)] : spotsAround(grid, bare, scene.size, at, sizes, taken);
      const figures = who.map((of, index): Figure => ({ id: newMark(), of, size: sizes[index], spot: newMark(), ...within(spots[index]), ...((each?.[index].hidden ?? hidden) ? { kept: true } : {}) }));
      change([{ do: 'place', figures }], figures.length === 1 && name ? formatMessage(t.done.placed, { name }) : formatMessage(t.done.placedMany, { count: figures.length }));
      return true;
    },
    resize: (token: FigureToken, size: Size) => {
      const spot = within(landing(grid, size, token));
      // Another size may need another spot in the grid
      change([{ do: 'size', ids: [token.key], size }, ...(spot.x === token.x && spot.y === token.y ? [] : [{ do: 'move', spot: newMark(), to: [{ id: token.key, ...spot }] } as const])]);
    },
    keep: (keys: readonly string[], keep: boolean) => change([{ do: keep ? 'keep' : 'show', ids: keys }]),
    drop: (keys: readonly string[]) => change([{ do: 'drop', ids: keys }], told(tokens.filter(({ key }) => keys.includes(key)), t.done.dropped, t.done.droppedMany)),
  };
}

export type FiguresInHand = ReturnType<typeof useFigures>;
