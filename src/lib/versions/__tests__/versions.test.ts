/** Version numbers, change entries and how merges raise them (plan 01, phase 1) */
import { describe, expect, it } from 'vitest';
import history from '../../../data/version-history.json';
import base from '../../../data/versions.json';
import { applyMerge, computeVersions, parseVersionBase, rollbackFloor, type Merge, type VersionState } from '../compute';
import { ownVersion } from '../current';
import { parseChangeEntry, type ChangeEntry } from '../entry';
import { parseVersionHistory } from '../history';
import type { PartId } from '../parts';
import { compareVersions, formatVersion, parseVersion, raise, versionOrder, type Version } from '../version';

const v = (text: string): Version => {
  const version = parseVersion(text);
  if (!version) throw new Error(text);
  return version;
};

const entry = (id: string, fields: object): ChangeEntry => {
  const parsed = parseChangeEntry(id, { summary: 'Something changes', ...fields });
  if (!parsed) throw new Error(id);
  return parsed;
};

const merge = (commit: string, ...entries: ChangeEntry[]): Merge => ({ commit, date: '2026-12-28T12:00:00Z', entries });

const start: VersionState = {
  app: v('0.30.0-alpha'),
  assistantPackage: v('0.2.0'),
  parts: { encounters: v('0.7.0-alpha'), quests: v('0.3.0-alpha'), assistant: v('0.1.0-alpha') },
};

const partText = (state: VersionState, part: PartId): string | null => {
  const version = state.parts[part];
  return version ? formatVersion(version) : null;
};

describe('version numbers', () => {
  it('reads and writes them', () => {
    for (const text of ['0.0.1-alpha', '0.30.0-alpha', '0.0.1-beta', '1.0.0', '12.3.45']) expect(formatVersion(v(text))).toBe(text);
  });

  it.each(['', '1.0', '01.0.0', '1.0.0-rc', '1.0.0-release', '0.30.0-alpha+dev', 'v1.0.0', ' 1.0.0', '1.0.0\n', null, 1])('rejects %j', (text) => {
    expect(parseVersion(text)).toBeNull();
  });

  it('orders by stage first, then by number', () => {
    const order = ['0.0.1-alpha', '0.9.0-alpha', '0.30.0-alpha', '0.0.1-beta', '0.2.0-beta', '1.0.0', '1.0.1', '1.10.0', '2.0.0'];
    const shuffled = [...order].reverse();
    expect(shuffled.map(v).sort(compareVersions).map(formatVersion)).toEqual(order);
    expect(compareVersions(v('0.3.0-beta'), v('0.3.0-beta'))).toBe(0);
    expect(order.map((text) => versionOrder(v(text))).slice(2, 6)).toEqual(['0.0.30.0', '1.0.0.1', '1.0.2.0', '2.1.0.0']);
  });

  it('raises the minor number for a major step until 1.0.0', () => {
    expect(formatVersion(raise(v('0.7.2-alpha'), 'major'))).toBe('0.8.0-alpha');
    expect(formatVersion(raise(v('0.7.2-alpha'), 'minor'))).toBe('0.8.0-alpha');
    expect(formatVersion(raise(v('0.7.2-alpha'), 'patch'))).toBe('0.7.3-alpha');
    expect(formatVersion(raise(v('0.7.2-alpha'), 'none'))).toBe('0.7.2-alpha');
    expect(formatVersion(raise(v('1.7.2'), 'major'))).toBe('2.0.0');
  });

  it('names test runs', () => {
    expect(ownVersion()).toBe('0.0.0+test');
  });
});

describe('change entries', () => {
  const good = { parts: { encounters: 'minor', realtime: 'patch' }, summary: ' Pause a fight ' };

  it('reads the fields', () => {
    expect(parseChangeEntry('20261228-pause-fights', { ...good, note: '20261228-pause', minClient: false })).toEqual({
      id: '20261228-pause-fights',
      parts: { encounters: 'minor', realtime: 'patch' },
      summary: 'Pause a fight',
      note: '20261228-pause',
      minClient: false,
    });
    expect(parseChangeEntry('20261228-a', { parts: { quests: 'none' }, summary: 'Tidy up', reason: 'Only moves code' })?.reason).toBe('Only moves code');
    expect(parseChangeEntry('20261228-a', { ...good, rollback: false, rollbackReason: 'Drops a column' })?.noRollback).toBe('Drops a column');
    expect(parseChangeEntry('20261228-a', { parts: {}, summary: 'The beta starts', stage: 'beta' })?.stage).toBe('beta');
  });

  it.each([
    ['an unknown key', { ...good, version: '1.0.0' }],
    ['an unknown part', { ...good, parts: { fights: 'minor' } }],
    ['a name every object has', { ...good, parts: { constructor: 'minor' } }],
    ['an unknown step', { ...good, parts: { encounters: 'huge' } }],
    ['no part', { ...good, parts: {} }],
    ['no summary', { parts: good.parts }],
    ['an empty summary', { ...good, summary: '  ' }],
    ['a long summary', { ...good, summary: 'x'.repeat(201) }],
    ['the step none without a reason', { ...good, parts: { encounters: 'none' } }],
    ['shut out pages without a major step', { ...good, minClient: true }],
    ['no way back without a reason', { ...good, rollback: false }],
    ['a needless rollback flag', { ...good, rollback: true, rollbackReason: 'Fine' }],
    ['a way back to the alpha', { ...good, stage: 'alpha' }],
    ['a note that is a path', { ...good, note: '../secret' }],
    ['a list', [good]],
    ['nothing', null],
  ])('rejects %s', (_, value) => {
    expect(parseChangeEntry('20261228-a', value)).toBeNull();
  });

  it.each(['pause', '2026-12-28-pause', '20261228', '20261228-Pause', '20261228-a--b'])('rejects the name %s', (id) => {
    expect(parseChangeEntry(id, good)).toBeNull();
  });
});

describe('the counted start', () => {
  const counted = { commit: 'a'.repeat(40), app: '0.0.1-beta', assistantPackage: '0.3.0', parts: {} };

  it('may name the oldest version that still writes', () => {
    expect(parseVersionBase(counted)?.minClient).toBeNull();
    expect(parseVersionBase({ ...counted, minClient: '0.0.1-beta' })?.minClient).toEqual(v('0.0.1-beta'));
    expect(parseVersionBase({ ...counted, minClient: 'old' })).toBeNull();
  });
});

describe('counting merges', () => {
  it('raises every number once per merge, by its highest step', () => {
    const { state, changes, raised } = applyMerge(start, [
      entry('20261228-a', { parts: { encounters: 'patch', quests: 'patch' } }),
      entry('20261228-b', { parts: { encounters: 'minor' } }),
      entry('20261228-c', { parts: { encounters: 'patch' } }),
    ]);
    expect(raised).toBe(true);
    expect(formatVersion(state.app)).toBe('0.31.0-alpha');
    expect(partText(state, 'encounters')).toBe('0.8.0-alpha');
    expect(partText(state, 'quests')).toBe('0.3.1-alpha');
    expect(changes.map(({ part }) => part)).toEqual(['encounters', 'quests']);
    expect(formatVersion(state.assistantPackage)).toBe('0.2.0');
  });

  it('keeps the number when nobody notices the change', () => {
    const { state, changes, raised } = applyMerge(start, [entry('20261228-a', { parts: { encounters: 'none' }, reason: 'Moves code' })]);
    expect({ raised, changes, app: formatVersion(state.app), encounters: partText(state, 'encounters') }).toEqual({ raised: false, changes: [], app: '0.30.0-alpha', encounters: '0.7.0-alpha' });
  });

  it('starts a new part with the first version of the stage', () => {
    const { state, changes } = applyMerge(start, [entry('20261228-a', { parts: { world: 'minor' } })]);
    expect(partText(state, 'world')).toBe('0.0.1-alpha');
    expect(changes).toEqual([{ part: 'world', from: null, to: v('0.0.1-alpha') }]);
  });

  it('follows the order of the merges, not of the names, and gives the same result again', () => {
    const merges = [merge('b', entry('20270105-late', { parts: { quests: 'minor' } })), merge('a', entry('20261228-early', { parts: { encounters: 'patch' } }))];
    const first = computeVersions(start, merges);
    expect(first.merges.map(({ version }) => formatVersion(version))).toEqual(['0.31.0-alpha', '0.31.1-alpha']);
    expect(computeVersions(start, merges)).toEqual(first);
  });

  it('starts again with the beta and the release', () => {
    const { state, merges } = computeVersions(start, [
      merge('a', entry('20270101-beta', { parts: { encounters: 'minor' }, stage: 'beta' })),
      merge('b', entry('20270102-fix', { parts: { assistant: 'patch', world: 'minor' } })),
      merge('c', entry('20270103-again', { parts: {}, stage: 'beta' })),
      merge('d', entry('20270104-release', { parts: {}, stage: 'release' })),
      merge('e', entry('20270105-new', { parts: { assistant: 'minor', logs: 'minor' } })),
    ]);
    // A stage that already runs doesn't start again
    expect(merges.map(({ version }) => formatVersion(version))).toEqual(['0.0.1-beta', '0.1.0-beta', '0.1.0-beta', '1.0.0', '1.1.0']);
    expect(partText(merges.length ? state : start, 'encounters')).toBe('1.0.0');
    expect(partText(state, 'assistant')).toBe('1.1.0');
    expect(partText(state, 'logs')).toBe('1.0.0');
  });

  it('only ever raises the number of the assistant package', () => {
    const steps = [
      entry('20270101-a', { parts: { assistant: 'minor' } }),
      entry('20270102-b', { parts: { quests: 'minor' } }),
      entry('20270103-c', { parts: {}, stage: 'beta' }),
      entry('20270104-d', { parts: { assistant: 'patch' } }),
      entry('20270105-e', { parts: {}, stage: 'release' }),
      entry('20270106-f', { parts: { assistant: 'patch' } }),
    ];
    let state = start;
    const numbers = steps.map((step) => {
      state = applyMerge(state, [step]).state;
      return formatVersion(state.assistantPackage);
    });
    expect(numbers).toEqual(['0.2.1', '0.2.1', '0.2.2', '0.2.3', '1.0.0', '1.0.1']);
  });

  it('knows how far a server may go back', () => {
    const { merges } = computeVersions(start, [
      merge('a', entry('20270101-a', { parts: { quests: 'minor' }, rollback: false, rollbackReason: 'Drops a column' })),
      merge('b', entry('20270102-b', { parts: { quests: 'patch' } })),
    ]);
    expect(rollbackFloor(merges)).toEqual({ version: v('0.31.0-alpha'), reason: 'Drops a column' });
    expect(rollbackFloor(merges.slice(1))).toBeNull();
  });
});

describe('the counted past', () => {
  const rows = parseVersionHistory(history);
  const state = parseVersionBase(base);

  it('parses', () => {
    expect(rows).toHaveLength(35);
    expect(rows?.filter((row) => row.online)).toHaveLength(19);
    expect(state).not.toBeNull();
  });

  it('rises with every step and ends in the starting state', () => {
    const parts: Partial<Record<PartId, Version>> = {};
    let before: Version | null = null;
    for (const row of rows ?? []) {
      if (before) expect(compareVersions(row.version, before), formatVersion(row.version)).toBeGreaterThan(0);
      before = row.version;
      for (const [part, version] of Object.entries(row.parts) as [PartId, Version][]) {
        const known = parts[part];
        const label = `${part} in ${formatVersion(row.version)}`;
        // One step at a time: the first version, or the last one raised by a patch or a minor step
        expect(known ? [raise(known, 'patch'), raise(known, 'minor')] : [v('0.0.1-alpha')], label).toContainEqual(version);
        parts[part] = version;
      }
    }
    expect(before).toEqual(state?.app);
    expect(parts).toEqual(state?.parts);
    expect(rows?.at(-1)?.commit).toBe(state?.commit);
  });

  it('rejects broken files', () => {
    expect(parseVersionHistory([{ ...history[0], extra: 1 }])).toBeNull();
    expect(parseVersionHistory([{ ...history[0], title: { en: 'Only English' } }])).toBeNull();
    expect(parseVersionHistory([{ ...history[0], version: '0.30' }])).toBeNull();
    expect(parseVersionHistory({})).toBeNull();
    expect(parseVersionBase({ ...base, commit: '4a70a4f' })).toBeNull();
    expect(parseVersionBase({ ...base, app: '0.0.1-beta' })).toBeNull();
    expect(parseVersionBase({ ...base, assistantPackage: '0.2.0-alpha' })).toBeNull();
    expect(parseVersionBase({ ...base, parts: { fights: '0.0.1-alpha' } })).toBeNull();
  });
});
