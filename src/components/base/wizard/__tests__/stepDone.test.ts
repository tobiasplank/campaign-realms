/** Which steps of a wizard carry a check mark */
import { describe, expect, it } from 'vitest';
import { stepDone } from '../useWizard';

describe('stepDone', () => {
  it('marks passed steps, but none that still waits for a decision or refuses', () => {
    expect(stepDone({}, true, null)).toBe(true);
    expect(stepDone({}, false, null)).toBe(false);
    expect(stepDone({ open: true }, true, null)).toBe(false);
    expect(stepDone({}, true, 'Choose a class.')).toBe(false);
  });

  it('follows what is there, not the step someone is on', () => {
    expect(stepDone({ done: true }, false, undefined)).toBe(true);
    expect(stepDone({ done: true, open: true }, true, null)).toBe(false);
  });

  it('knows no steps outside the flow', () => {
    expect(stepDone(undefined, true, null)).toBe(false);
  });
});
