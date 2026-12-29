/** The second click of a ConfirmButton: only one that was meant, never the rest of a double tap or a held Enter */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { isValidElement, type ReactElement } from 'react';
import { QUICK_MS } from '../../../lib/ui/quickPress';
import { fakePage } from '../../play/__tests__/fakeReact';
import ConfirmButton from '../ConfirmButton';

const page = vi.hoisted(() => ({ hooks: {} as Record<string, unknown> }));
vi.mock('react', async (original) => ({ ...(await original<object>()), ...Object.fromEntries(['useState', 'useRef', 'useEffect'].map((name) => [name, (...args: unknown[]) => (page.hooks[name] as (...given: unknown[]) => unknown)(...args)])) }));

interface Shown {
  variant: string;
  onClick: (press: { timeStamp: number; detail: number }) => void;
  onKeyDown: (press: { key: string; repeat: boolean; preventDefault: () => void }) => void;
  onBlur: () => void;
}

const onConfirm = vi.fn();
let react = fakePage();
let button: ReactElement<Shown>;

const render = () =>
  react.render(() => {
    const element: unknown = ConfirmButton({ children: 'Long rest', confirmLabel: 'Long rest?', onConfirm });
    if (isValidElement<Shown>(element)) button = element;
  });
const press = (timeStamp: number, detail = 1) => {
  button.props.onClick({ timeStamp, detail });
  render();
};
const asks = () => button.props.variant === 'danger';
/** Whether the browser still turns this Enter into a click */
const enterClicks = (repeat: boolean) => {
  const preventDefault = vi.fn();
  button.props.onKeyDown({ key: 'Enter', repeat, preventDefault });
  return preventDefault.mock.calls.length === 0;
};

beforeEach(() => {
  vi.stubGlobal('window', { setTimeout: () => 0, clearTimeout: () => undefined, addEventListener: () => undefined, removeEventListener: () => undefined });
  onConfirm.mockClear();
  react = fakePage();
  page.hooks = react.hooks;
  render();
});

describe('ConfirmButton', () => {
  it('goes ahead at a second click after a moment', () => {
    press(1000);
    expect(asks()).toBe(true);
    press(1000 + QUICK_MS);
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(asks()).toBe(false);
  });

  it('only asks at a quick double tap, and still takes the answer afterwards', () => {
    press(1000);
    press(1150);
    expect(onConfirm).not.toHaveBeenCalled();
    expect(asks()).toBe(true);
    press(1150 + QUICK_MS);
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('does not take a slow double click of the device for an answer', () => {
    press(1000);
    press(1000 + QUICK_MS + 100, 2);
    expect(onConfirm).not.toHaveBeenCalled();
    expect(asks()).toBe(true);
  });

  it('does not take a held Enter for an answer, but Enter pressed again', () => {
    expect(enterClicks(false)).toBe(true);
    press(1000, 0);
    expect(enterClicks(true)).toBe(false);
    expect(enterClicks(false)).toBe(true);
    press(3000, 0);
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('asks anew after the focus left', () => {
    press(1000);
    button.props.onBlur();
    render();
    press(3000);
    expect(onConfirm).not.toHaveBeenCalled();
    expect(asks()).toBe(true);
  });
});
