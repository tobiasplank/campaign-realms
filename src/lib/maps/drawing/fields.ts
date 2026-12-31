/**
 * Two changes of the same part put together field by field (plan
 * 20261227_plan_map_drawing_together.md): when a drag ends, when an unsaved
 * change meets one of somebody else, and for undo. merge.ts only decides
 * which state of a part counts; this makes sure that nobody's change to
 * another field is lost with the other state. Pure.
 *
 * What is `secret` has counters of its own (merge.ts) and is left alone here.
 */
import { isUuid, recordOf } from '../../validate';
import { stable } from './merge';
import { parsePart, type DrawingPart, type RoomOpening } from './parts';
import { refitted } from './shapes';

/** Whose value counts when both changed the same field */
type Side = 'ours' | 'theirs';
type Fields = Readonly<Record<string, unknown>>;

/** Fields that only make sense together. What was rubbed out lies where the part lies: apart they would uncover it. */
const TOGETHER: Record<DrawingPart['kind'], readonly (readonly string[])[]> = {
  stroke: [['points', 'cuts']],
  area: [['outline', 'cuts']],
  line: [],
  room: [],
  object: [['x', 'y', 'width', 'height']],
  label: [['x', 'y']],
  place: [['x', 'y']],
};
const FIELD_NAME_MAX = 40;
const IN_WALL = [['wall', 'at']] as const;

function joined(together: readonly (readonly string[])[], base: Fields, ours: Fields, theirs: Fields, wins: Side): Record<string, unknown> {
  const alone = [...new Set([...Object.keys(theirs), ...Object.keys(ours)])].filter((field) => !together.some((group) => group.includes(field)));
  return Object.fromEntries(
    [...together, ...alone.map((field) => [field])].flatMap((group) => {
      const [was, mine, other] = [base, ours, theirs].map((from) => stable(group.map((field) => from[field])));
      const from = other === was ? ours : mine === was || wins === 'theirs' ? theirs : ours;
      return group.flatMap((field) => (from[field] === undefined ? [] : [[field, from[field]]]));
    }),
  );
}

const plain = ({ secret: _secret, ...opening }: RoomOpening) => stable(opening);

/** Doors go one by one: added by either they stay; one that was removed goes, unless the other changed it and wins */
function openingsOf(base: readonly RoomOpening[], ours: readonly RoomOpening[], theirs: readonly RoomOpening[], wins: Side): object[] {
  const known = new Set(theirs.map(({ id }) => id));
  return [...theirs, ...ours.filter(({ id }) => !known.has(id))].flatMap(({ id }): object[] => {
    const [was, mine, other] = [base, ours, theirs].map((list) => list.find((opening) => opening.id === id));
    if (mine && other) return [joined(IN_WALL, recordOf(was ?? (wins === 'ours' ? other : mine)), recordOf(mine), recordOf(other), wins)];
    const left = mine ?? other;
    if (!left) return [];
    return !was || (wins === (mine ? 'ours' : 'theirs') && plain(left) !== plain(was)) ? [left] : [];
  });
}

/** A door of one may stand in a wall the other made shorter */
const fitted = (part: DrawingPart | null, ...of: readonly DrawingPart[]): DrawingPart | null => (part?.kind === 'room' && of.every((side) => stable(side) !== stable(part)) ? parsePart(refitted(part)) : part);

/** `ours` and `theirs` both come from `base`: what one of them left as it was is taken from the other. Null when that makes no part. */
export function mergedPart(base: DrawingPart, ours: DrawingPart, theirs: DrawingPart, wins: Side): DrawingPart | null {
  if (base.kind !== ours.kind || base.kind !== theirs.kind) return wins === 'ours' ? ours : theirs;
  const fields = joined(TOGETHER[theirs.kind], recordOf(base), recordOf(ours), recordOf(theirs), wins);
  if (theirs.secret) fields.secret = true;
  else delete fields.secret;
  if (base.kind === 'room' && ours.kind === 'room' && theirs.kind === 'room') fields.openings = openingsOf(base.openings, ours.openings, theirs.openings, wins);
  return fitted(parsePart(fields), ours, theirs);
}


const DOOR = 'opening ';
const GROUPS: ReadonlyMap<string, readonly string[]> = new Map(Object.values(TOGETHER).flat().map((group) => [group.join('+'), group]));

/** What a part says, by field; those that belong together and each door of a room count as one. Missing means it isn't there. */
export function textsOf(part: DrawingPart | null): Map<string, string> {
  if (!part) return new Map();
  const { id: _id, kind, secret: _secret, openings: _openings, ...fields } = recordOf(part);
  const groups = TOGETHER[part.kind];
  const alone = Object.keys(fields).filter((field) => !groups.some((group) => group.includes(field)));
  return new Map([
    ['kind', stable(kind)],
    ...alone.map((field) => [field, stable(fields[field])] as const),
    ...groups.map((group) => [group.join('+'), stable(group.map((field) => fields[field]))] as const),
    ...(part.kind === 'room' ? part.openings.map((opening) => [`${DOOR}${opening.id}`, plain(opening)] as const) : []),
  ]);
}
/** Whether a part can have a field of this name, as far as storing its counter goes */
export const isFieldName = (value: unknown): value is string => typeof value === 'string' && (value.startsWith(DOOR) ? isUuid(value.slice(DOOR.length)) : value.length <= FIELD_NAME_MAX);

/** `one` with the fields of `other` that are in `names` (`textsOf`). Null when that makes no part. */
export function pickedFields(one: DrawingPart, other: DrawingPart, names: ReadonlySet<string>): DrawingPart | null {
  if (one.kind !== other.kind) return null;
  const { openings: _openings, ...fields } = recordOf(one);
  const from = recordOf(other);
  for (const name of names) {
    if (name.startsWith(DOOR)) continue;
    for (const field of GROUPS.get(name) ?? [name]) {
      if (from[field] === undefined) delete fields[field];
      else fields[field] = from[field];
    }
  }
  if (one.kind === 'room' && other.kind === 'room') {
    const takes = ({ id }: RoomOpening) => names.has(`${DOOR}${id}`);
    fields.openings = [...one.openings.filter((opening) => !takes(opening)), ...other.openings.filter(takes)].sort((a, b) => (a.id < b.id ? -1 : 1));
  }
  return fitted(parsePart(fields), one, other);
}

/** A change made to a part as it was, put on the part as it is now: whatever somebody else changed meanwhile stays */
export const rebased = (was: DrawingPart, changed: DrawingPart, now: DrawingPart): DrawingPart => (was === now ? changed : (mergedPart(was, changed, now, 'ours') ?? changed));
