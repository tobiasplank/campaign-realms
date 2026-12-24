/**
 * Which names of places have room on the map (plan 09, building plan 3):
 * where two would lie on each other, the earlier one stays and the other
 * place shows a dot until someone points at it. Pure.
 */
export interface NameBox {
  /** Middle of the upper edge, in screen pixels at the current scale */
  x: number;
  y: number;
  width: number;
  height: number;
}

/** One answer per box, in their order */
export function haveRoom(boxes: readonly NameBox[]): boolean[] {
  const taken: NameBox[] = [];
  return boxes.map((box) => {
    const free = taken.every((other) => Math.abs(box.x - other.x) * 2 >= box.width + other.width || box.y >= other.y + other.height || other.y >= box.y + box.height);
    if (free) taken.push(box);
    return free;
  });
}

/** What a bar over the map takes, in screen pixels from the corner of the map */
export interface PanelBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** True when a name would lie partly or wholly under a bar: half a name reads worse than none */
export const underPanel = (name: NameBox, panels: readonly PanelBox[]): boolean =>
  panels.some((panel) => name.x + name.width / 2 > panel.left && name.x - name.width / 2 < panel.right && name.y + name.height > panel.top && name.y < panel.bottom);
