import { describe, expect, it } from 'vitest';
import { applyAccepted, applyChange, parseDmProposal, parsePlayerAnswers, PROPOSAL_VERSION, type DmProposal } from '../proposals.ts';
import { fighterBuild, ref } from './fixtures.ts';

const proposal: DmProposal = {
  version: PROPOSAL_VERSION,
  message: 'Welcome',
  items: [
    { id: 'a1', key: 'content.former|class', label: 'Class missing', change: { kind: 'field', field: 'background', to: ref('background', 'sage') }, comment: '' },
    { id: 'b2', label: 'Feat', change: { kind: 'pick', slotId: 'species.trait.versatile.feat', from: ref('feat', 'alert'), to: ref('feat', 'skilled') }, comment: 'fits better' },
    { id: 'c3', label: 'Level', change: { kind: 'level', to: 1 }, comment: '' },
    { id: 'd4', label: 'Note', change: { kind: 'note' }, comment: 'pick a language' },
  ],
};

describe('proposals', () => {
  it('parses what it wrote and rejects tampered input', () => {
    expect(parseDmProposal(JSON.parse(JSON.stringify(proposal)))).toEqual(proposal);
    expect(parseDmProposal({ ...proposal, items: [{ ...proposal.items[0], change: { kind: 'field', field: 'level', to: 'x' } }] })).toBeNull();
    expect(parseDmProposal({ ...proposal, items: [proposal.items[0], proposal.items[0]] })).toBeNull();
    expect(parseDmProposal({ ...proposal, extra: 1 })).toBeNull();
    expect(parsePlayerAnswers({ version: 1, answers: [{ id: 'a1', accepted: true, comment: '' }] })).not.toBeNull();
    expect(parsePlayerAnswers({ version: 1, answers: [{ id: 'a1', accepted: 'yes', comment: '' }] })).toBeNull();
  });

  it('applies only accepted items', () => {
    const build = fighterBuild();
    const next = applyAccepted(build, proposal, new Set(['b2', 'd4']));
    expect(next.background).toBe(build.background);
    expect(next.choices['species.trait.versatile.feat']).toEqual([ref('feat', 'skilled')]);
    expect(applyChange(build, { kind: 'level', to: 3 }).level).toBe(3);
    expect(applyChange(build, { kind: 'pick', slotId: 'new.slot', from: null, to: 'x' }).choices['new.slot']).toEqual(['x']);
  });

  it('removes picks from a choice with too many', () => {
    const build = { ...fighterBuild(), choices: { ...fighterBuild().choices, 'class.skills': ['athletics', 'history', 'perception'] } };
    const change = { kind: 'remove' as const, slotId: 'class.skills', picks: ['history'] };
    expect(parseDmProposal({ ...proposal, items: [{ id: 'e5', label: 'Skills', change, comment: '' }] })?.items[0].change).toEqual(change);
    expect(parseDmProposal({ ...proposal, items: [{ id: 'e5', label: 'Skills', change: { ...change, picks: [] }, comment: '' }] })).toBeNull();
    expect(parseDmProposal({ ...proposal, items: [{ id: 'e5', label: 'Skills', change: { ...change, picks: ['history', 'history'] }, comment: '' }] })).toBeNull();
    expect(applyChange(build, change).choices['class.skills']).toEqual(['athletics', 'perception']);
  });
});
