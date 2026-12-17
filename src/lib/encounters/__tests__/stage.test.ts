import { describe, expect, it } from 'vitest';
import { parseStagePanels, STAGE_PANELS_DEFAULT } from '../stage';

describe('parseStagePanels (S1)', () => {
  it('reads a stored choice', () => {
    expect(parseStagePanels(JSON.stringify({ combatants: false, log: true }))).toEqual({ combatants: false, log: true });
  });

  it('falls back to both panels open for anything else', () => {
    for (const raw of [null, '', 'nope', '[]', '{"combatants":false}', '{"combatants":false,"log":1}', '{"combatants":true,"log":true,"x":true}']) {
      expect(parseStagePanels(raw)).toEqual(STAGE_PANELS_DEFAULT);
    }
  });
});
