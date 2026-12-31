/**
 * useWizard: navigation state for a wizard described as WizardStep data.
 *
 * - Flattens the visible main steps (parents followed by their children)
 *   into the linear order used by Next / Back.
 * - Jumping forward validates every step before the target and stops at
 *   the first invalid one; going back never validates. Only `open` goes
 *   straight to a step: whoever follows a link or the checklist to one open
 *   point must land there, whatever else is still missing.
 * - Keeps the current step in the URL (?step=...), so reload, deep links
 *   and the browser back button work.
 * - Falls back to the parent (or the first step) when the current step
 *   disappears, e.g. when a module is switched off while its config is open.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { WizardStep } from './types';

const URL_PARAM = 'step';

export interface WizardPosition {
  /** 1-based position among the top-level main steps */
  current: number;
  total: number;
}

export interface WizardState<TData> {
  currentKey: string;
  currentStep: WizardStep<TData>;
  /** Linear order of all visible main steps including children */
  flow: WizardStep<TData>[];
  topLevel: WizardStep<TData>[];
  footer: WizardStep<TData>[];
  /** null while a footer step is open */
  position: WizardPosition | null;
  isFirst: boolean;
  isLast: boolean;
  error: string | null;
  /** Rises with every refused step, also when the message stays the same */
  refusals: number;
  clearError: () => void;
  isComplete: (key: string) => boolean;
  /** Validates the current step and advances; returns false at the last step */
  next: () => boolean;
  back: () => void;
  goTo: (key: string) => void;
  /** Opens a step without looking at the ones before it (address, checklist); submitting still validates all */
  open: (key: string) => void;
  /** Validates the whole flow; jumps to the first invalid step */
  validateAll: () => boolean;
}

function readStepFromUrl(): string | null {
  if (typeof window === 'undefined') return null;
  return new URLSearchParams(window.location.search).get(URL_PARAM);
}

function writeStepToUrl(key: string, mode: 'push' | 'replace') {
  if (typeof window === 'undefined') return;
  const url = new URL(window.location.href);
  if (url.searchParams.get(URL_PARAM) === key) return;
  url.searchParams.set(URL_PARAM, key);
  if (mode === 'push') window.history.pushState({ ...window.history.state, wizardStep: key }, '', url);
  else window.history.replaceState({ ...window.history.state, wizardStep: key }, '', url);
}

/** Whether a step shows as done: passed once (going back takes nothing away) or settled by what is there, not marked open and with nothing it refuses */
export function stepDone(step: { open?: boolean; done?: boolean } | undefined, passed: boolean, refusal: string | null | undefined): boolean {
  return step !== undefined && !step.open && !refusal && (passed || step.done === true);
}

/** What keeps a step from being passed; null when nothing does */
export const refusalOf = <TData>(step: Pick<WizardStep<TData>, 'blocked' | 'validate'>, data: TData): string | null => step.blocked || step.validate?.(data) || null;

export function useWizard<TData>(steps: WizardStep<TData>[], data: TData, exists = false): WizardState<TData> {
  const topLevel = useMemo(() => steps.filter((step) => step.placement !== 'footer'), [steps]);
  const footer = useMemo(() => steps.filter((step) => step.placement === 'footer'), [steps]);
  const flow = useMemo(() => topLevel.flatMap((step) => [step, ...(step.children ?? [])]), [topLevel]);

  const parentOf = useMemo(() => {
    const map = new Map<string, string>();
    for (const step of topLevel) {
      for (const child of step.children ?? []) map.set(child.key, step.key);
    }
    return map;
  }, [topLevel]);

  // Remember parents of steps that may disappear later.
  const knownParents = useRef(new Map<string, string>());
  parentOf.forEach((parent, child) => knownParents.current.set(child, parent));

  const allKeys = useMemo(() => new Set([...flow, ...footer].map((step) => step.key)), [flow, footer]);

  const [currentKey, setCurrentKey] = useState<string>(() => flow[0]?.key ?? '');
  const [error, setError] = useState<string | null>(null);
  const [refusals, setRefusals] = useState(0);
  const refuse = useCallback((message: string) => {
    setError(message);
    setRefusals((count) => count + 1);
  }, []);

  // Adopt the step from the URL after hydration (kept out of the initial
  // state so server and client render the same markup).
  useEffect(() => {
    const fromUrl = readStepFromUrl();
    if (fromUrl && allKeys.has(fromUrl)) setCurrentKey(fromUrl);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- read the step from the URL once after hydration
  }, []);

  // Fall back when the current step is no longer part of the wizard.
  useEffect(() => {
    if (allKeys.has(currentKey)) return;
    const parent = knownParents.current.get(currentKey);
    setCurrentKey(parent && allKeys.has(parent) ? parent : flow[0]?.key ?? '');
  }, [allKeys, currentKey, flow]);

  useEffect(() => {
    if (currentKey) writeStepToUrl(currentKey, 'replace');
  }, [currentKey]);

  useEffect(() => {
    const onPopState = () => {
      const fromUrl = readStepFromUrl();
      if (!fromUrl) return;
      setError(null);
      if (allKeys.has(fromUrl)) {
        setCurrentKey(fromUrl);
        return;
      }
      // History entry of a step that no longer exists (e.g. a module that was
      // switched off): show its parent and correct the URL.
      const parent = knownParents.current.get(fromUrl);
      const fallback = parent && allKeys.has(parent) ? parent : flow[0]?.key;
      if (fallback) {
        setCurrentKey(fallback);
        writeStepToUrl(fallback, 'replace');
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [allKeys, flow]);

  const flowIndex = flow.findIndex((step) => step.key === currentKey);
  const currentStep = flow[flowIndex] ?? footer.find((step) => step.key === currentKey) ?? flow[0];

  // What was refused may be put right on the step itself: the message goes with its reason
  useEffect(() => {
    if (error && !(currentStep && refusalOf(currentStep, data))) setError(null);
  }, [error, currentStep, data]);

  const navigate = useCallback((key: string) => {
    setError(null);
    setCurrentKey(key);
    writeStepToUrl(key, 'push');
  }, []);

  /** Validates flow steps [0, endExclusive); jumps to the first invalid one. */
  const validateBefore = useCallback(
    (endExclusive: number): boolean => {
      for (let i = 0; i < endExclusive; i++) {
        const message = refusalOf(flow[i], data);
        if (message) {
          if (flow[i].key !== currentKey) navigate(flow[i].key);
          refuse(message);
          return false;
        }
      }
      return true;
    },
    [flow, data, currentKey, navigate, refuse]
  );

  const goTo = useCallback(
    (key: string) => {
      if (key === currentKey) return;
      const targetIndex = flow.findIndex((step) => step.key === key);
      // Moving forward in the flow requires every earlier step to be valid.
      // Footer steps (targetIndex -1) and moving back need no validation.
      if (targetIndex > 0 && targetIndex > flowIndex && !validateBefore(targetIndex)) return;
      navigate(key);
    },
    [currentKey, flow, flowIndex, validateBefore, navigate]
  );

  const open = useCallback(
    (key: string) => {
      if (key !== currentKey) navigate(key);
    },
    [currentKey, navigate]
  );

  const next = useCallback((): boolean => {
    if (flowIndex === -1) return false;
    const message = refusalOf(flow[flowIndex], data);
    if (message) {
      refuse(message);
      return false;
    }
    if (flowIndex >= flow.length - 1) return false;
    navigate(flow[flowIndex + 1].key);
    return true;
  }, [flow, flowIndex, data, navigate, refuse]);

  const back = useCallback(() => {
    if (flowIndex === -1) {
      // From a footer step back to the end of the main flow.
      const last = flow[flow.length - 1];
      if (last) navigate(last.key);
      return;
    }
    if (flowIndex > 0) navigate(flow[flowIndex - 1].key);
  }, [flow, flowIndex, navigate]);

  const validateAll = useCallback(() => validateBefore(flow.length), [validateBefore, flow.length]);

  // Steps someone has gone past, by key: the flow may change behind them
  const [passed, setPassed] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    const before = (flowIndex === -1 ? flow : flow.slice(0, flowIndex)).map(({ key }) => key);
    setPassed((known) => (before.every((key) => known.has(key)) ? known : new Set([...known, ...before])));
  }, [flow, flowIndex]);

  const isComplete = useCallback(
    (key: string) => {
      const step = flow.find((candidate) => candidate.key === key);
      return stepDone(step, exists || passed.has(key), step?.validate?.(data));
    },
    [flow, passed, exists, data]
  );

  const topKey = parentOf.get(currentKey) ?? currentKey;
  const topIndex = topLevel.findIndex((step) => step.key === topKey);

  return {
    currentKey: currentStep?.key ?? currentKey,
    currentStep,
    flow,
    topLevel,
    footer,
    position: topIndex === -1 ? null : { current: topIndex + 1, total: topLevel.length },
    isFirst: flowIndex === 0,
    isLast: flowIndex === flow.length - 1,
    error,
    refusals,
    clearError: () => setError(null),
    isComplete,
    next,
    back,
    goTo,
    open,
    validateAll,
  };
}
