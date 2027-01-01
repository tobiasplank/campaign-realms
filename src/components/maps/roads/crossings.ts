/** Where one road meets others, and whether a bridge stands there (plan 10, phase 2) */
import type { Point } from '../../../lib/maps/grid';
import { crossingsOf, withoutBridges } from '../../../lib/maps/network/graph';
import type { MapRoads, RoadBridge, RoadLine } from '../../../lib/maps/network/roads';

export interface RoadCrossing extends Point {
  other: RoadLine;
  bridge: RoadBridge | null;
}

export const sameCrossing = (one: RoadBridge, other: RoadBridge): boolean => one.x === other.x && one.y === other.y && one.lines.every((id) => other.lines.includes(id));

/** Real crossings only: where a road ends on another nobody needs a bridge */
export function crossingsWith(line: RoadLine, { lines, bridges }: MapRoads): RoadCrossing[] {
  const isInside = ({ points }: RoadLine, at: number) => at > 0 && at < points.length - 1;
  return lines
    .filter((other) => other.id !== line.id)
    .flatMap((other) => {
      const all = crossingsOf([line, other]).filter(({ lines: [one, two] }) => one !== two);
      const own = bridges.filter(({ lines: pair }) => pair.includes(line.id) && pair.includes(other.id));
      return all.flatMap((crossing) => {
        const [one, two] = crossing.lines[0] === 0 ? crossing.at : [crossing.at[1], crossing.at[0]];
        if (!isInside(line, one) || !isInside(other, two)) return [];
        const bridge = own.find((candidate) => !withoutBridges([line, other], all, [candidate]).includes(crossing)) ?? null;
        return [{ x: crossing.x, y: crossing.y, other, bridge }];
      });
    });
}
