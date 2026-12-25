import type { DrawingPart, ObjectPart, RoomPart } from '../parts';

/** Ids for tests: the same number gives the same id */
export const idOf = (number: number): string => `00000000-0000-4000-8000-${number.toString(16).padStart(12, '0')}`;

export const barrel = (number: number, change: Partial<ObjectPart> = {}): ObjectPart => ({
  id: idOf(number),
  kind: 'object',
  order: 0,
  asset: 'wine-barrel@1',
  x: 4,
  y: 3,
  width: 0.5,
  height: 0.5,
  turn: 0,
  ...change,
});

/** 4 x 3 cells from 10, 5 */
export const room = (number: number, change: Partial<RoomPart> = {}): RoomPart => ({
  id: idOf(number),
  kind: 'room',
  order: 0,
  name: 'Cellar',
  outline: { shape: 'corners', corners: [{ x: 10, y: 5 }, { x: 14, y: 5 }, { x: 14, y: 8 }, { x: 10, y: 8 }] },
  wall: 'stone-wall@1',
  floor: 'cobblestone@1',
  decay: 0,
  openings: [],
  ...change,
});

export const EVERY_KIND: DrawingPart[] = [
  { id: idOf(1), kind: 'stroke', order: 3, material: 'grass@1', points: [{ x: 1, y: 2 }], width: 3, opacity: 90, soft: 40 },
  { id: idOf(2), kind: 'stroke', order: 4, material: 'gravel@1', points: [{ x: 1, y: 2 }, { x: -3.5, y: 8 }], width: 1, opacity: 100, soft: 0, cuts: [{ points: [{ x: 0, y: 3 }], width: 0.5, soft: 20 }] },
  { id: idOf(3), kind: 'area', order: 1, material: 'farm-soil@2', outline: { shape: 'oval', x: 5, y: 5, width: 8, height: 4, turn: 30 }, soft: 10 },
  { id: idOf(4), kind: 'line', order: 0, line: 'river', material: 'water@1', points: [{ x: 0, y: 0 }, { x: 9, y: 9 }], width: 2 },
  room(5, { group: idOf(90), locked: true, ai: 'generated', openings: [{ id: idOf(51), kind: 'door', wall: 3, at: 0.5, width: 1, secret: true }] }),
  barrel(6, { mirrored: true, secret: true }),
  { id: idOf(7), kind: 'label', order: 0, text: 'Harbour', x: 3, y: 4, size: 1.2, turn: 350 },
  { id: idOf(8), kind: 'place', order: 0, nodeId: idOf(80), x: 3, y: 4 },
];
