/**
 * A few lines that stand in for React, so tests run real hooks without a
 * browser: state, refs and effects whose dependencies changed, run after each
 * render. Used as `vi.mock('react', ...)` with `page.hooks`.
 */
type Slot = { value?: unknown; deps?: readonly unknown[]; stop?: (() => void) | void };

export function fakePage() {
  let slots: Slot[] = [];
  let at = 0;
  let due: (() => void)[] = [];
  let dirty = false;
  const next = (): Slot => (slots[at++] ??= {});
  const changed = (slot: Slot, deps?: readonly unknown[]) => !deps || !slot.deps || deps.some((dep, index) => !Object.is(dep, slot.deps?.[index]));
  const memo = (make: () => unknown, deps: readonly unknown[]) => {
    const slot = next();
    if (changed(slot, deps)) Object.assign(slot, { value: make(), deps });
    return slot.value;
  };
  return {
    /** The page is loaded again: everything it held is gone */
    reset() {
      for (const slot of slots) slot.stop?.();
      slots = [];
    },
    /** Renders until nothing changes any more */
    render(component: () => void) {
      do {
        dirty = false;
        at = 0;
        due = [];
        component();
        for (const run of due) run();
      } while (dirty);
    },
    changed: () => dirty,
    hooks: {
      useMemo: memo,
      useCallback: (fn: unknown, deps: readonly unknown[]) => memo(() => fn, deps),
      useRef: (value: unknown) => memo(() => ({ current: value }), []),
      useState(initial: unknown) {
        const slot = next();
        if (!('value' in slot)) slot.value = initial;
        const set = memo(
          () => (to: unknown) => {
            const value: unknown = typeof to === 'function' ? to(slot.value) : to;
            if (Object.is(value, slot.value)) return;
            slot.value = value;
            dirty = true;
          },
          [],
        );
        return [slot.value, set];
      },
      useEffect(effect: () => void | (() => void), deps?: readonly unknown[]) {
        const slot = next();
        if (!changed(slot, deps)) return;
        slot.deps = deps;
        due.push(() => {
          slot.stop?.();
          slot.stop = effect();
        });
      },
    },
  };
}
