import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sheetInput } from '../sheetInput';
import { sheetSwipe } from '../sheetSwipe';

class FakeElement extends EventTarget {
  value?: string;
  checked?: boolean;
  textContent = '';
  isConnected = true;
  scrollTop = 0;
  parentElement: FakeElement | null = null;
  readonly names: string[];
  readonly attributes: Record<string, string>;
  constructor(names: string[], more: Partial<Pick<FakeElement, 'value' | 'checked' | 'textContent' | 'attributes'>> = {}) {
    super();
    this.names = names;
    this.attributes = more.attributes ?? {};
    Object.assign(this, more);
  }
  /** Only whether one of its names stands in the selector */
  matches(selector: string): boolean {
    const parts = selector.replace(/:not\([^)]*\)/g, '').split(', ');
    return parts.some((part) => this.names.includes(part));
  }
  getAttribute(name: string): string | null {
    return this.attributes[name] ?? null;
  }
  closest(selector: string): FakeElement | null {
    return this.matches(selector) ? this : (this.parentElement?.closest(selector) ?? null);
  }
  contains(other: unknown): boolean {
    return other === this;
  }
  getClientRects(): unknown[] {
    return [{}];
  }
}

/** A sheet that holds `fields`; events for them pass through it, as captured ones do */
class FakeSheet extends FakeElement {
  fields: FakeElement[] = [];
  grip = new FakeElement(['.realm-sheet-grip', '[data-sheet-head]']);
  offsetHeight = 700;
  style = { setProperty: () => {}, removeProperty: () => {} } as unknown as CSSStyleDeclaration;
  querySelectorAll(selector: string): FakeElement[] {
    for (const field of this.fields) field.parentElement ??= this;
    return this.fields.filter((field) => field.isConnected && field.matches(selector));
  }
  querySelector(selector: string): FakeElement | null {
    return selector === '.realm-sheet-grip' ? this.grip : (this.querySelectorAll(selector)[0] ?? null);
  }
  fire(type: string, more: object = {}): void {
    const event = new Event(type, { cancelable: true });
    for (const [key, value] of Object.entries(more)) Object.defineProperty(event, key, { value });
    this.dispatchEvent(event);
  }
}

const text = (value = '') => new FakeElement(['textarea'], { value });
const check = (checked = false) => new FakeElement(['input[type="checkbox"]'], { checked });
const main = () => new FakeElement(['.realm-btn--primary']);
const watch = (fields: FakeElement[], { choices = true, names = ['dialog'] } = {}) => {
  const sheet = new FakeSheet(names);
  sheet.fields = fields;
  sheet.grip.parentElement = sheet;
  return { sheet, input: sheetInput(sheet as unknown as HTMLElement, choices, () => {}) };
};
const enter = (sheet: FakeSheet, change: () => void) => {
  sheet.fire('pointerdown');
  sheet.fire('beforeinput');
  change();
  sheet.fire('input');
};

describe('what was entered in a sheet', () => {
  it('is text that differs from what stood there, and nothing once it is back', () => {
    const field = text('Before');
    const { sheet, input } = watch([field]);
    expect(input.isChanged()).toBe(false);
    enter(sheet, () => (field.value = 'Before and after'));
    expect(input.isChanged()).toBe(true);
    enter(sheet, () => (field.value = 'Before'));
    expect(input.isChanged()).toBe(false);
  });

  it('counts choices only where something is submitted, and none in panels', () => {
    const run = (others: FakeElement[], choices = true) => {
      const box = check();
      const { sheet, input } = watch([box, ...others], { choices });
      enter(sheet, () => (box.checked = true));
      return input.isChanged();
    };
    expect(run([])).toBe(false);
    expect(run([main()])).toBe(true);
    expect(run([text()])).toBe(true);
    expect(run([main()], false)).toBe(false);
  });

  it('is what a button chose as well', () => {
    const list = new FakeElement(['button[role="combobox"]', 'button'], { value: '', textContent: 'One' });
    const segment = new FakeElement(['[role="radio"]', 'button'], { attributes: { 'aria-checked': 'false' } });
    const { sheet, input } = watch([list, segment, main()]);
    enter(sheet, () => (list.textContent = 'Two'));
    expect(input.isChanged()).toBe(true);
    enter(sheet, () => (list.textContent = 'One'));
    enter(sheet, () => (segment.attributes['aria-checked'] = 'true'));
    expect(input.isChanged()).toBe(true);
  });

  it('stays entered when its field goes away, unless the window says that it was stored', () => {
    const run = (names: string[], choices = true) => {
      const field = text('12');
      const { sheet, input } = watch([field, main()], { choices, names });
      enter(sheet, () => (field.value = '7'));
      field.isConnected = false;
      return input.isChanged();
    };
    expect(run(['dialog'])).toBe(true);
    expect(run(['dialog', '[data-unsaved="false"]'])).toBe(false);
    // Panels beside a page store such fields themselves
    expect(run(['aside'], false)).toBe(false);
    const list = new FakeElement(['button[role="combobox"]'], { textContent: 'One' });
    const chosen = watch([list, main()]);
    enter(chosen.sheet, () => (list.textContent = 'Two'));
    list.isConnected = false;
    expect(chosen.input.isChanged()).toBe(false);
    const untouched = text('12');
    const { sheet, input } = watch([untouched]);
    enter(sheet, () => {});
    untouched.isConnected = false;
    expect(input.isChanged()).toBe(false);
  });

  it('is also what only the window knows of, on itself or on a part of it', () => {
    expect(watch([], { names: ['dialog', '[data-unsaved="true"]'] }).input.isChanged()).toBe(true);
    const part = new FakeElement(['[data-unsaved="true"]']);
    const { input } = watch([part]);
    expect(input.isChanged()).toBe(true);
    part.isConnected = false;
    expect(input.isChanged()).toBe(false);
  });

  it('counts the number of a stepper and the value of a control without a field', () => {
    const count = new FakeElement(['[role="group"] > output'], { textContent: '1' });
    const list = new FakeElement(['[data-choice]'], { attributes: { 'data-choice': '' } });
    for (const [field, change] of [
      [count, () => (count.textContent = '2')],
      [list, () => (list.attributes['data-choice'] = 'a,b')],
    ] as const) {
      const { sheet, input } = watch([field, main()]);
      enter(sheet, change);
      expect(input.isChanged()).toBe(true);
    }
  });

  describe('in a control without a field', () => {
    beforeEach(() => void vi.stubGlobal('Element', FakeElement));
    afterEach(() => void vi.unstubAllGlobals());
    const build = () => {
      const crop = new FakeElement(['[data-choice]'], { attributes: { 'data-choice': '[null]' } });
      const frame = new FakeElement(['div']);
      frame.parentElement = crop;
      return { crop, frame, ...watch([crop, main()]) };
    };

    it('is what was drawn or moved by keys, without any input event', () => {
      for (const [first, then] of [['pointerdown', 'pointermove'], ['focusin', 'keydown']]) {
        const { crop, frame, sheet, input } = build();
        sheet.fire(first, { target: frame });
        sheet.fire(then, { target: frame });
        expect(input.isChanged()).toBe(false);
        crop.attributes['data-choice'] = '[{"x":0.2}]';
        expect(input.isChanged()).toBe(true);
        crop.attributes['data-choice'] = '[null]';
        expect(input.isChanged()).toBe(false);
      }
    });

    it('is nothing that changed by itself while the sheet was only opened and drawn', () => {
      const { crop, sheet, input } = build();
      sheet.fire('focusin', { target: sheet.grip });
      sheet.fire('pointerdown', { target: sheet.grip });
      crop.attributes['data-choice'] = '[{"x":0.2}]';
      sheet.fire('pointermove', { target: sheet.grip });
      expect(input.isChanged()).toBe(false);
    });
  });

  it('is no button that only changes the view', () => {
    const tab = new FakeElement(['[role="radio"]', 'button'], { attributes: { 'aria-checked': 'false' } });
    tab.parentElement = new FakeElement(['[data-switches-view]']);
    const { sheet, input } = watch([tab, main()]);
    enter(sheet, () => (tab.attributes['aria-checked'] = 'true'));
    expect(input.isChanged()).toBe(false);
  });

  it('leaves the fields of a window over it to that window', () => {
    const over = new FakeElement(['dialog']);
    const field = text();
    field.parentElement = over;
    const { sheet, input } = watch([field]);
    enter(sheet, () => (field.value = 'x'));
    expect(input.isChanged()).toBe(false);
  });

  it('asks nothing where it is kept, or after the dialog closed', () => {
    const field = text();
    const kept = watch([field], { names: ['dialog', '[data-keeps-input]'] });
    enter(kept.sheet, () => (field.value = 'x'));
    expect(kept.input.isChanged()).toBe(false);
    const other = text();
    const closed = watch([other]);
    enter(closed.sheet, () => (other.value = 'x'));
    closed.sheet.fire('close');
    expect(closed.input.isChanged()).toBe(false);
  });
});

describe('swiping a sheet with a form', () => {
  let now = 0;
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('Element', FakeElement);
    vi.stubGlobal('Node', FakeElement);
    vi.stubGlobal('window', { setTimeout: globalThis.setTimeout, matchMedia: () => ({ matches: false }) });
    vi.stubGlobal('document', { documentElement: { dataset: {}, getAttribute: () => null, hasAttribute: () => false } });
    vi.stubGlobal('getComputedStyle', () => ({ overflowY: 'visible', touchAction: 'auto' }));
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const swipeAt = (sheet: FakeSheet, target: FakeElement) => {
    const at = (type: string, y: number) => sheet.fire(type, { target, touches: type === 'touchend' ? [] : [{ clientX: 100, clientY: y }], timeStamp: (now += 20) });
    at('touchstart', 100);
    for (let y = 120; y <= 400; y += 40) at('touchmove', y);
    at('touchend', 400);
    vi.advanceTimersByTime(1000);
  };
  const build = (fields: FakeElement[]) => {
    const { sheet, input } = watch(fields);
    const [close, ask] = [vi.fn(), vi.fn()];
    sheetSwipe(sheet as unknown as HTMLElement, close, () => ({ ...input, ask }));
    return { sheet, close, ask };
  };

  it('closes without a question while nothing was entered', () => {
    const { sheet, close, ask } = build([text()]);
    swipeAt(sheet, sheet.grip);
    expect(close).toHaveBeenCalledTimes(1);
    expect(ask).not.toHaveBeenCalled();
  });

  it('asks instead of closing when text was typed, also after a tap on the grip', () => {
    const field = text();
    const { sheet, close, ask } = build([field]);
    enter(sheet, () => (field.value = 'A long report'));
    swipeAt(sheet, sheet.grip);
    expect(ask).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1000);
    sheet.fire('click', { target: sheet.grip, detail: 0 });
    expect(ask).toHaveBeenCalledTimes(2);
    expect(close).not.toHaveBeenCalled();
  });

  it('does nothing when the middle of the form is pulled', () => {
    const { sheet, close, ask } = build([text()]);
    const line = new FakeElement(['p']);
    line.parentElement = sheet;
    swipeAt(sheet, line);
    expect(close).not.toHaveBeenCalled();
    expect(ask).not.toHaveBeenCalled();
    // The same pull closes a sheet that is only read
    const read = build([]);
    line.parentElement = read.sheet;
    swipeAt(read.sheet, line);
    expect(read.close).toHaveBeenCalledTimes(1);
  });
});
