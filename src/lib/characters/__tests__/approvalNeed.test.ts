/** Which sheets wait for a DM role (approvalNeed.ts), with real signatures and snapshots */
import { describe, expect, it } from 'vitest';
import { generateRawAesKey } from '../../crypto/aes';
import { hashSheetPlaintext, sealApprovalSnapshot, signApproval } from '../../crypto/characterSections';
import { bytesToBase64, utf8ToBytes } from '../../crypto/encoding';
import { generateSigningKeypair, serializeSigningPrivateKeys, serializeSigningPublicKeys } from '../../crypto/signing';
import { addLedgerEntry, emptyLedger, type LedgerEntry } from '../../campaign/advancements';
import { DEFAULT_CHARACTER_RULES } from '../../campaign/rules';
import { createRulesContent } from '../../rules/srd521/content';
import { fighterBuild, loadSrdSources, makeBuild, ref } from '../../rules/srd521/__tests__/fixtures';
import type { Companion } from '../../rules/srd521/companions';
import { resolveBuild } from '../../rules/srd521/choices';
import { validateResolved } from '../../rules/srd521/validate';
import type { CharacterBuild } from '../../rules/srd521/types';
import { allowanceOf } from '../allowances';
import { allowedLevel, approvalNeed, approvalReasons, checkedLevel, STRICT_APPROVAL, type ApprovalRules } from '../approvalNeed';
import { givenBy, givenCompanionId, isGiven, looksGiven } from '../givenCompanions';
import type { StreamedRoll } from '../rollProof';
import type { ApprovalTarget } from '../sharing';

const CHARACTER = '0193a1b2-0000-7000-8000-00000000c001';
const CAMPAIGN = '0193a1b2-0000-7000-8000-000000000001';
const OWNER = '0193a1b2-0000-7000-8000-0000000000aa';
const DM = '0193a1b2-0000-7000-8000-0000000000bb';
const dm = generateSigningKeypair();
const key = generateRawAesKey();

const FEAT = '0193a1b2-0000-7000-8000-00000000f001';
const sources = loadSrdSources();
const alert = sources.find((entry) => entry.ref === ref('feat', 'alert') || entry.slug === 'alert');
const content = createRulesContent(sources);

const rules: ApprovalRules = { mode: 'violations', rules: { ...DEFAULT_CHARACTER_RULES, maxStartingLevel: 1, advancement: 'xp' }, ledger: emptyLedger(), requests: [], rollsOf: async () => [], given: async () => false, allowancesOf: () => [] };
const target: ApprovalTarget = { characterId: CHARACTER, campaignId: CAMPAIGN, ruleset: 'srd-5.2.1', ownerId: OWNER, approvals: [] };

const sheetOf = (build: CharacterBuild, revision = 1, companions?: Companion[]) => {
  const value = { version: 1 as const, build, notes: '', ...(companions ? { companions } : {}) };
  return { value, plaintext: utf8ToBytes(JSON.stringify(value)), handle: { key, keyVersion: 1, revision } };
};
const changed = (patch: Partial<CharacterBuild>) => ({ ...fighterBuild(), ...patch });

/** The target with this build approved by a DM role */
async function approved(build: CharacterBuild, companions?: Companion[]): Promise<ApprovalTarget> {
  const { plaintext } = sheetOf(build, 1, companions);
  const sheetHash = await hashSheetPlaintext(plaintext);
  const signature = signApproval({ characterId: CHARACTER, campaignId: CAMPAIGN, revision: 1, ruleset: 'srd-5.2.1', sheetHash }, serializeSigningPrivateKeys(dm));
  const snapshot = await sealApprovalSnapshot(key, { characterId: CHARACTER, campaignId: CAMPAIGN, keyVersion: 1, revision: 1 }, plaintext);
  return { ...target, approvals: [{ id: 'a1', approver: { id: DM, name: 'DM', signingKeys: serializeSigningPublicKeys(dm) }, revision: 1, keyVersion: 1, sheetHash: bytesToBase64(sheetHash), signature: bytesToBase64(signature), snapshot, approvedAt: '2026-12-28T12:00:00Z' }] };
}
const settled = async (build: CharacterBuild, of: ApprovalTarget = target, by: ApprovalRules = rules) => (await approvalNeed(of, sheetOf(build, 2), content, by)).settled;

/** Two methods for ability scores the campaign doesn't allow */
const POINTS: ApprovalRules = { ...rules, rules: { ...rules.rules, abilityMethods: ['point-buy'] } };

describe('a sheet within the rules', () => {
  it('waits for nobody, also after a change', async () => {
    expect(await settled(fighterBuild())).toBe(true);
    expect(await settled(changed({ alignment: 'neutral' }), await approved(fighterBuild()))).toBe(true);
  });

  it('waits for nobody once a DM role allowed what breaks the rules, as long as it stands like that', async () => {
    const build = changed({ level: 3 });
    const resolved = resolveBuild(build, content);
    const issues = validateResolved(resolved, content, { maxLevel: 1 });
    const allowed = issues.filter((issue) => issue.severity !== 'warning').map((issue) => allowanceOf(issue, issues, resolved));
    const by: ApprovalRules = { ...rules, allowancesOf: (id) => (id === CHARACTER ? allowed : []) };
    expect(await settled(build)).toBe(false);
    expect(await settled(build, target, by)).toBe(true);
    expect(await settled({ ...build, level: 4 }, target, by)).toBe(false);
    for (const unknown of [null, 'locked', 'damaged'] as const) expect(await settled(build, target, { ...rules, allowancesOf: () => unknown })).toBe(false);
  });

  it('says nothing about the level while the approvals could not be loaded', async () => {
    const need = await approvalNeed({ ...target, approvalsUnread: true }, sheetOf(changed({ level: 3 }), 2), content, rules);
    expect([need.state.kind, need.maxLevel]).toEqual(['unread', 20]);
  });

  it('waits after every change where the campaign wants that, and when its rules are unknown', async () => {
    for (const by of [{ ...rules, mode: 'always' as const }, STRICT_APPROVAL]) {
      expect(await settled(fighterBuild(), target, by)).toBe(false);
      expect(await settled(changed({ alignment: 'neutral' }), await approved(fighterBuild()), by)).toBe(false);
      expect(await settled(fighterBuild(), await approved(fighterBuild()), by)).toBe(true);
    }
  });
});

describe('a sheet that breaks a rule', () => {
  it('waits: a method the campaign forbids, an open choice, too high a level', async () => {
    expect(await settled(fighterBuild(), target, POINTS)).toBe(false);
    const { 'class.skills': _open, ...choices } = fighterBuild().choices;
    expect(await settled(changed({ choices }))).toBe(false);
    expect(await settled(changed({ level: 2 }))).toBe(false);
  });

  it('waits no more once a DM role approved it, until something else breaks a rule', async () => {
    const of = await approved(fighterBuild());
    expect(await settled(changed({ alignment: 'neutral' }), of, POINTS)).toBe(true);
    expect(await approvalNeed(of, sheetOf(changed({ alignment: 'neutral' }), 2), content, POINTS)).toMatchObject({ settled: true, excused: true });
    expect(await approvalNeed(of, sheetOf(changed({ alignment: 'neutral' }), 2), content, rules)).toMatchObject({ settled: true, excused: false });
    const other = changed({ abilities: { method: 'standard-array', base: { str: 14, dex: 15, con: 13, int: 8, wis: 10, cha: 12 } } });
    expect(await settled(other, of, POINTS)).toBe(false);
    const { 'class.skills': _open, ...choices } = fighterBuild().choices;
    expect(await settled(changed({ choices }), of, POINTS)).toBe(false);
  });

  it('counts an approval only while its snapshot can be read', async () => {
    const of = await approved(fighterBuild());
    const sheet = sheetOf(changed({ alignment: 'neutral' }), 2);
    const rekeyed = { ...sheet, handle: { ...sheet.handle, keyVersion: 2 } };
    expect(await approvalNeed(of, rekeyed, content, POINTS)).toMatchObject({ settled: false, renew: true });
    expect(await approvalNeed(of, sheet, content, POINTS)).toMatchObject({ settled: true, renew: false });
    expect(await approvalNeed(of, rekeyed, content, rules)).toMatchObject({ settled: true, renew: false });
  });

  it('names no reached level while the approval has to be renewed', async () => {
    const of = await approved(changed({ level: 3 }));
    const sheet = sheetOf(changed({ level: 3, alignment: 'neutral' }), 2);
    const need = await approvalNeed(of, { ...sheet, handle: { ...sheet.handle, keyVersion: 2 } }, content, rules);
    expect(need).toMatchObject({ settled: false, renew: true });
    expect(checkedLevel(need)).toBe(20);
    expect(checkedLevel(await approvalNeed(of, sheet, content, rules))).toBe(3);
  });
});

describe('spells nobody prepared yet', () => {
  const open = (slug: string, picks: Record<string, string[]> = {}) => [...approvalReasons({ build: makeBuild({ level: 1, class: ref('class', slug), choices: picks }) }, content, rules.rules, 1, []).keys()].map((reason) => (JSON.parse(reason) as string[]).slice(0, 2).join('|'));

  it('wait for nobody where a Long Rest changes them, but do where only a level does', () => {
    for (const slug of ['wizard', 'cleric', 'druid']) {
      expect(open(slug)).toContain('choice.incomplete|class.skills');
      expect(open(slug)).toContain('choice.incomplete|class.cantrips');
      expect(open(slug)).not.toContain('choice.incomplete|class.spells');
    }
    expect(open('bard')).toContain('choice.incomplete|class.spells');
  });

  it('still wait when one of them is not allowed', () => {
    expect(open('cleric', { 'class.spells': [ref('spell', 'fireball')] })).toContain('choice.invalid|class.spells');
  });
});

describe('scores typed in by hand', () => {
  const typed = (str: number) => changed({ abilities: { method: 'manual', base: { str, dex: 14, con: 13, int: 8, wis: 10, cha: 12 } } });

  it('are a hint where the campaign allows them, and wait where it forbids the method', async () => {
    expect(await settled(typed(18))).toBe(true);
    expect(await settled(typed(18), target, POINTS)).toBe(false);
    const of = await approved(typed(18));
    expect(await settled({ ...typed(18), alignment: 'neutral' }, of, POINTS)).toBe(true);
    expect(await settled(typed(17), of, POINTS)).toBe(false);
  });
});

describe('what only a DM role gives', () => {
  it('waits: training beyond the rules', async () => {
    const training = { weapons: [ref('item', 'longbow')] };
    expect(await settled(changed({ training }))).toBe(false);
    expect(await approvalNeed(await approved(changed({ training })), sheetOf(changed({ training, alignment: 'neutral' }), 2), content, rules)).toMatchObject({ settled: true, excused: false });
  });

  it('waits: content of the campaign that a DM role approves by hand, or that it does not allow at all', async () => {
    if (!alert) throw new Error('no feat');
    const own = `campaign:${FEAT}@1`;
    const build = changed({ choices: { ...fighterBuild().choices, 'species.trait.versatile.feat': [own] } });
    const withFeat = (requiresApproval: boolean) => createRulesContent([...sources, { ...alert, ref: own, ...(requiresApproval ? { requiresApproval } : {}) } as (typeof sources)[number]]);
    const homebrew = { ...rules, rules: { ...rules.rules, homebrew: true } };
    const need = async (by: ApprovalRules, requires: boolean) => (await approvalNeed(target, sheetOf(build), withFeat(requires), by)).settled;
    expect(await need(homebrew, false)).toBe(true);
    expect(await need(homebrew, true)).toBe(false);
    expect(await need({ ...homebrew, rules: { ...homebrew.rules, homebrew: false } }, false)).toBe(false);
  });
});

describe('the highest level that needs no approval', () => {
  const entry = (patch: Partial<LedgerEntry>): LedgerEntry => ({ id: '00000000-0000-7000-8000-000000000100', at: '2026-12-28T12:00:00.000Z', by: DM, kind: 'xp', characters: [CHARACTER], amount: 900, reason: '', ...patch });
  const having = (...entries: LedgerEntry[]): ApprovalRules => ({ ...rules, ledger: entries.reduce((ledger, next) => addLedgerEntry(ledger, next), emptyLedger()) });

  it('follows experience, granted levels, the starting level and the approved one', () => {
    expect(allowedLevel(rules, target, null)).toBe(1);
    expect(allowedLevel(having(entry({})), target, null)).toBe(3);
    expect(allowedLevel(having(entry({ kind: 'level', amount: 4 })), target, null)).toBe(4);
    expect(allowedLevel({ ...rules, rules: { ...rules.rules, maxStartingLevel: 5 } }, target, null)).toBe(5);
    expect(allowedLevel(rules, target, 7)).toBe(7);
    expect(allowedLevel({ ...rules, rules: { ...rules.rules, maxStartingLevel: 5 } }, target, 2)).toBe(2);
    expect(allowedLevel({ ...rules, rules: { ...rules.rules, advancement: 'free' } }, target, null)).toBe(20);
  });

  it('stays at what is known when the ledger can not be read', () => {
    expect(allowedLevel({ ...having(entry({})), ledger: null }, target, 2)).toBe(2);
  });
});

describe('the starting level', () => {
  const from5: ApprovalRules = { ...rules, rules: { ...rules.rules, maxStartingLevel: 5 } };
  const at = (level: number) => makeBuild({ level });
  const levels = async (of: ApprovalTarget, level: number, keyVersion = 1) => {
    const sheet = sheetOf(at(level), 2);
    return (await approvalNeed(of, { ...sheet, handle: { ...sheet.handle, keyVersion } }, content, from5)).maxLevel;
  };

  it('is for characters nobody approved yet, not for one that plays already', async () => {
    expect(await levels(target, 5)).toBe(5);
    expect(await levels(await approved(at(2)), 5)).toBe(2);
    expect(await levels(await approved(at(2)), 5, 2)).toBe(1);
  });
});

describe('several violations at one place', () => {
  it('each wait, also beside one that was approved', async () => {
    const levels = { level: 3, multiclass: [{ class: ref('class', 'cleric'), level: 1 }, { class: ref('class', 'wizard'), level: 1 }] };
    const scored = (int: number) => changed({ ...levels, abilities: { method: 'manual', base: { str: 15, dex: 14, con: 13, int, wis: 8, cha: 10 } } });
    const reasons = (int: number) => [...approvalReasons({ build: scored(int) }, content, { ...rules.rules, multiclass: true }, 20, []).keys()].filter((reason) => reason.includes('multiclass.prerequisite'));
    expect(reasons(14)).toHaveLength(1);
    expect(reasons(8)).toHaveLength(2);
    const by = { ...rules, rules: { ...rules.rules, multiclass: true } };
    const need = await approvalNeed(await approved(scored(14)), sheetOf(scored(8), 2), content, by);
    expect(need.settled).toBe(false);
  });
});

describe('companions', () => {
  const dragon: Companion = { id: 'abc123', creature: 'srd:monster:adult-red-dragon', name: 'Rex' };
  const horse: Companion = { id: 'def456', creature: 'srd:monster:riding-horse', name: 'Star' };
  const need = async (companions: Companion[], of: ApprovalTarget = target, by: ApprovalRules = rules) => approvalNeed(of, sheetOf(fighterBuild(), 2, companions), content, by);

  it('wait when they are new or another creature, not when renamed or removed', async () => {
    expect(await need([dragon])).toMatchObject({ settled: false, companions: [dragon] });
    const of = await approved(fighterBuild(), [horse]);
    expect(await need([{ ...horse, name: 'Moon' }], of)).toMatchObject({ settled: true, excused: false });
    expect((await approvalNeed(of, sheetOf(fighterBuild(), 2), content, rules)).settled).toBe(true);
    expect(await need([horse, dragon], of)).toMatchObject({ settled: false, companions: [dragon] });
    expect((await need([{ ...horse, creature: dragon.creature }], of)).settled).toBe(false);
  });

  it('do not wait when a DM role assigned exactly this creature to this character', async () => {
    const dmKey = generateRawAesKey();
    const by: ApprovalRules = { ...rules, given: (companion, id) => isGiven(companion, id, dmKey) };
    const given = { ...horse, id: await givenCompanionId(dmKey, CHARACTER, horse.creature) };
    expect(looksGiven(given)).toBe(true);
    expect(given.id).toMatch(/^[a-z0-9]{24}$/);
    expect((await need([given], target, by)).settled).toBe(true);
    expect((await need([{ ...given, name: 'Moon' }], target, by)).settled).toBe(true);
    expect((await need([{ ...given, creature: dragon.creature }], target, by)).settled).toBe(false);
    expect(await isGiven(given, OWNER, dmKey)).toBe(false);
    expect(await isGiven(given, CHARACTER, generateRawAesKey())).toBe(false);
    expect(looksGiven(horse)).toBe(false);
  });

  it('count as assigned with the DM key in use now', async () => {
    const [before, now] = [generateRawAesKey(), generateRawAesKey()];
    const given = { ...horse, id: await givenCompanionId(before, CHARACTER, horse.creature) };
    const by = (isDm: boolean, dmKey: Uint8Array | null): ApprovalRules => ({ ...rules, given: givenBy(isDm, dmKey) });
    expect((await need([given], target, by(true, before))).settled).toBe(true);
    expect((await need([given], target, by(true, now))).settled).toBe(false);
    expect((await need([given], target, by(true, null))).settled).toBe(false);
    expect((await need([given], await approved(fighterBuild(), [given]), by(true, now))).settled).toBe(true);
    // The owner's browser holds no DM key and goes by the form
    expect((await need([given], target, by(false, null))).settled).toBe(true);
    expect((await need([horse], target, by(false, null))).settled).toBe(false);
  });

  it('wait when nobody can tell where they come from', async () => {
    expect((await need([dragon], target, { ...rules, given: () => Promise.reject(new Error('offline')) })).settled).toBe(false);
  });
});

describe('rolled values', () => {
  const dice = [[6, 6, 6, 1], [5, 5, 5, 1], [5, 4, 4, 1], [4, 4, 4, 1], [4, 3, 3, 1], [3, 3, 2, 1]];
  const rolled = changed({ abilities: { method: 'rolled', base: { str: 18, dex: 15, con: 13, int: 8, wis: 10, cha: 12 }, rolls: dice } });
  const only: ApprovalRules = { ...rules, rules: { ...rules.rules, abilityMethods: ['rolled'] } };
  const stream = (...rolls: StreamedRoll[]): ApprovalRules => ({ ...only, rollsOf: async (id) => (id === OWNER ? rolls : []) });
  const scores = (groups: number[][]): StreamedRoll => ({ occasion: { kind: 'ability-scores' }, formula: '4d6', groups });

  it('count when the stream shows them, wait otherwise where typed values are forbidden', async () => {
    expect(await settled(rolled, target, stream(scores(dice)))).toBe(true);
    expect(await settled(rolled, target, only)).toBe(false);
    expect(await settled(rolled, target, stream(scores([[6, 6, 6, 6], ...dice.slice(1)])))).toBe(false);
    expect(await settled(rolled, target, { ...only, rollsOf: () => Promise.reject(new Error('offline')) })).toBe(false);
    const typed: ApprovalRules = { ...only, rules: { ...only.rules, abilityMethods: ['rolled', 'manual'] } };
    expect(await settled(rolled, target, typed)).toBe(true);
  });

  it('stay approved once a DM role approved them, also after the stream forgot the roll', async () => {
    const of = await approved(rolled);
    expect(await settled({ ...rolled, alignment: 'neutral' }, of, only)).toBe(true);
    const others = { ...rolled, abilities: { method: 'rolled' as const, base: { str: 18, dex: 18, con: 18, int: 18, wis: 18, cha: 18 }, rolls: dice.map(() => [6, 6, 6, 1]) } };
    expect(await settled(others, of, only)).toBe(false);
  });
});
