/** Which steps of a wizard carry a check mark */
import { describe, expect, it } from 'vitest';
import { stepDone } from '../useWizard';

const flow = [{ key: 'a' }, { key: 'b', open: true }, { key: 'c' }];

describe('stepDone', () => {
  it('marks passed steps, but none that still waits for a decision', () => {
    expect(flow.map(({ key }) => stepDone(flow, 2, key))).toEqual([true, false, false]);
    expect(flow.map(({ key }) => stepDone(flow, -1, key))).toEqual([true, false, true]);
    // Something that exists already is not walked through again
    expect(flow.map(({ key }) => stepDone(flow, 0, key, true))).toEqual([true, false, true]);
  });

  it('knows no steps outside the flow', () => {
    expect(stepDone(flow, 2, 'delete')).toBe(false);
  });
});
