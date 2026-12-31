import { describe, expect, it, vi } from 'vitest';
import type { DragEvent } from 'react';
import { DRAG_TYPE, dropProps } from '../itemDrag';

const drag = (line: unknown) => {
  const preventDefault = vi.fn();
  const event = { preventDefault, dataTransfer: { getData: (type: string) => (type === DRAG_TYPE ? JSON.stringify(line) : '') } };
  return { event: event as unknown as DragEvent, preventDefault };
};

describe('dropping an item on the portrait', () => {
  it('uses a consumable up', () => {
    const onUse = vi.fn();
    const { event, preventDefault } = drag({ ref: 'srd:item:potion-of-healing' });
    const props = dropProps({ fits: true, onUse }, false, vi.fn());
    expect(props['data-fits']).toBe('yes');
    props.onDragOver(event);
    props.onDrop(event);
    expect(preventDefault).toHaveBeenCalledTimes(2);
    expect(onUse).toHaveBeenCalledExactlyOnceWith({ ref: 'srd:item:potion-of-healing' });
  });

  it('takes nothing else', () => {
    const onUse = vi.fn();
    const other = dropProps({ fits: false, onUse }, false, vi.fn());
    const sword = drag({ ref: 'srd:item:longsword' });
    other.onDragOver(sword.event);
    expect(sword.preventDefault).not.toHaveBeenCalled();
    other.onDrop(sword.event);
    dropProps({ fits: true, onUse }, false, vi.fn()).onDrop(drag({ ref: 1 }).event);
    expect(onUse).not.toHaveBeenCalled();
  });
});
