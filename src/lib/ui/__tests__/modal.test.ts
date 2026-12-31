import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { openModal, ownCancel } from '../modal';

const outer = { name: 'dialog' };
const question = { name: 'question above it' };

function press(target: unknown) {
  const close = vi.fn();
  const preventDefault = vi.fn();
  ownCancel(close)({ target, currentTarget: outer, preventDefault });
  return { close, preventDefault };
}

describe('ownCancel', () => {
  it('closes the dialog Escape was meant for', () => {
    const { close, preventDefault } = press(outer);
    expect(close).toHaveBeenCalledOnce();
    expect(preventDefault).toHaveBeenCalledOnce();
  });

  it('leaves the dialog open when a question above it or a file input inside was cancelled', () => {
    const { close, preventDefault } = press(question);
    expect(close).not.toHaveBeenCalled();
    expect(preventDefault).not.toHaveBeenCalled();
  });

  it('answers Escape in every native dialog of the islands', () => {
    const components = join(import.meta.dirname, '../../../components');
    const own = readdirSync(components, { recursive: true, encoding: 'utf8' })
      .filter((file) => file.endsWith('.tsx') && /onCancel=\{\(event\)/.test(readFileSync(join(components, file), 'utf8')))
      .sort();
    expect(own).toEqual([]);
  });
});

describe('openModal', () => {
  const element = () => ({ addEventListener: vi.fn(), tabIndex: 0, dataset: {} as Record<string, string>, focus: vi.fn() });
  const dialogOf = (label: string | null) => ({ ...element(), open: false, showModal: vi.fn(), getAttribute: () => label });

  it('starts at the heading that names the dialog, else at the dialog, never at a button', () => {
    const heading = element();
    vi.stubGlobal('document', { getElementById: (id: string) => (id === 'title' ? heading : null) });
    const named = dialogOf('title');
    const unnamed = dialogOf(null);
    openModal(named as unknown as HTMLDialogElement);
    openModal(unnamed as unknown as HTMLDialogElement);
    vi.unstubAllGlobals();
    expect(named.showModal).toHaveBeenCalledOnce();
    expect(heading.focus).toHaveBeenCalledOnce();
    expect(heading.tabIndex).toBe(-1);
    expect(named.focus).not.toHaveBeenCalled();
    expect(unnamed.focus).toHaveBeenCalledOnce();
  });

  it('leaves an open dialog as it is', () => {
    const dialog = { ...dialogOf('title'), open: true };
    openModal(dialog as unknown as HTMLDialogElement);
    expect(dialog.showModal).not.toHaveBeenCalled();
  });
});
