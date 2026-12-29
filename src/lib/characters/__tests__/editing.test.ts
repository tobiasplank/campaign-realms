/** Which edits of a complete character are stored (editing.ts) */
import { describe, expect, it } from 'vitest';
import type { Issue } from '../../rules/srd521/types';
import { opensNothingNew } from '../editing';

const issue = (code: string, path: string, severity: Issue['severity'] = 'incomplete', count = 1): Issue => ({ severity, code, path, params: { count } });

describe('opensNothingNew', () => {
  it('takes a complete build', () => expect(opensNothingNew([], [])).toBe(true));

  it('refuses choices a new class left open', () => {
    expect(opensNothingNew([], [issue('choice.open', 'class:skills')])).toBe(false);
    expect(opensNothingNew([issue('choice.open', 'species:size')], [issue('choice.open', 'species:size'), issue('choice.open', 'class:skills')])).toBe(false);
  });

  it('lets a character with an open point be edited, also when only part of it is filled', () => {
    expect(opensNothingNew([issue('choice.open', 'class:spells', 'incomplete', 3)], [issue('choice.open', 'class:spells', 'incomplete', 1)])).toBe(true);
  });

  it('does not mind warnings, but one that became an error', () => {
    expect(opensNothingNew([], [issue('choice.left-over', 'x', 'warning')])).toBe(true);
    expect(opensNothingNew([issue('choice.left-over', 'x', 'warning')], [issue('choice.left-over', 'x', 'error')])).toBe(false);
  });
});
