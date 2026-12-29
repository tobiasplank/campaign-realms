import { describe, expect, it } from 'vitest';
import { joinProposals, waitingText } from '../waitingProposal';
import { createRulesLabels } from '../../../src/components/character/labels';
import { loadTranslations } from '../../../src/i18n';
import { fighterBuild, srd } from '../../../src/lib/rules/srd521/__tests__/fixtures';
import { parseDmProposal, PROPOSAL_LIMITS, PROPOSAL_VERSION, type BuildChange, type DmProposal, type ProposalItem } from '../../../src/lib/rules/srd521/proposals';

const point = (id: string, change: BuildChange, comment = ''): ProposalItem => ({ id, label: '', change, comment });
const waiting = (items: ProposalItem[], message = ''): DmProposal => ({ version: PROPOSAL_VERSION, items, message });

const skills = point('a1', { kind: 'choice', slotId: 'class.skills', picks: ['athletics', 'perception'] });
const ideals = point('a2', { kind: 'story', field: 'ideals', text: 'Waiting ideal.' }, 'From the other DM');
const wolf = point('a3', { kind: 'companion', creature: 'srd:monster:wolf', name: 'Grey' });

describe('a new change while a proposal waits', () => {
  it('keeps the points about other decisions and names the replaced ones', () => {
    const next = point('b1', { kind: 'choice', slotId: 'class.skills', picks: ['history', 'insight'] });
    const joined = joinProposals(waiting([skills, ideals, wolf], 'First.'), [next], 'Second.');
    expect(joined?.proposal.items).toEqual([ideals, wolf, next]);
    expect(joined?.replaced).toEqual([skills]);
    expect(joined?.proposal.message).toBe('First.\n\nSecond.');
    expect(parseDmProposal(JSON.parse(JSON.stringify(joined?.proposal)))).toEqual(joined?.proposal);
  });

  it('replaces a single pick by the whole choice', () => {
    const pick = point('a4', { kind: 'pick', slotId: 'class.skills', from: null, to: 'athletics' });
    expect(joinProposals(waiting([pick]), [skills], '')?.kept).toEqual([]);
  });

  it('replaces only the facts and proficiencies named anew', () => {
    const facts = point('a5', { kind: 'profile', profile: { age: '30', faith: 'None' } });
    const training = point('a6', { kind: 'training', training: { skills: ['stealth'], saves: ['dex'] } });
    const joined = joinProposals(waiting([facts, training]), [point('b2', { kind: 'profile', profile: { age: '31' } }), point('b3', { kind: 'training', training: { skills: [] } })], '');
    expect(joined?.kept.map((item) => item.change)).toEqual([{ kind: 'profile', profile: { faith: 'None' } }, { kind: 'training', training: { saves: ['dex'] } }]);
    expect(joined?.replaced).toEqual([facts, training]);
  });

  it('writes nothing when every point waits already', () => {
    expect(joinProposals(waiting([skills, ideals]), [{ ...skills, id: 'b4', change: { picks: ['athletics', 'perception'], slotId: 'class.skills', kind: 'choice' } }], 'Again')).toBeNull();
  });

  it('starts a new proposal when none can be read', () => {
    expect(joinProposals(null, [skills], 'Hello')).toEqual({ proposal: waiting([skills], 'Hello'), kept: [], replaced: [] });
  });

  it('refuses instead of dropping points or cutting a message', () => {
    const full = Array.from({ length: PROPOSAL_LIMITS.items }, (_, index) => point(`n${index}`, { kind: 'note' }));
    expect(() => joinProposals(waiting(full), [skills], '')).toThrow(/at most/);
    expect(() => joinProposals(waiting([ideals], 'a'.repeat(PROPOSAL_LIMITS.message)), [skills], 'More')).toThrow(/no room/);
  });
});

describe('the waiting proposal in character_read', () => {
  it('shows every point with its revision, and says when it cannot be read', async () => {
    const dictionary = await loadTranslations('en');
    const words = { build: fighterBuild(), content: srd, labels: createRulesLabels(dictionary, 'en', srd), dictionary };
    const text = waitingText({ status: 'sent', revision: 4, proposal: waiting([skills, ideals], 'Please check.') }, words);
    expect(text).toContain('Revision 4');
    expect(text).toContain('Athletics, Perception');
    expect(text).toContain('Waiting ideal. [comment: From the other DM]');
    expect(waitingText({ status: 'sent', revision: 4, proposal: null }, words)).toContain('cannot be read');
    expect(waitingText(null, words)).toBe('');
  });
});
