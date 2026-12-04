import { describe, expect, it } from 'vitest';
import { createRulesContent } from '../content.ts';
import { parseCharacterSheet, SECTION_VERSION } from '../parse.ts';
import { collectReferences, formerRef, isFormerRef, reduceReferences, relinkFormerRefs } from '../references.ts';
import { validateCharacterBuild } from '../validate.ts';
import { fighterBuild, loadSrdSources, ref, srd } from './fixtures.ts';

const LINEAGE = '0193a1b2-0000-7000-8000-00000000000a';
const OLD_ID = '0193a1b2-0000-7000-8000-000000000001';
const COPY_ID = '0193a1b2-0000-7000-8000-000000000002';

/** SRD plus a campaign copy of the Alert feat */
function withFeat(contentId: string, revision = 1) {
  const alert = srd.get('feat', ref('feat', 'alert'))!;
  return createRulesContent([
    ...loadSrdSources(),
    { kind: 'feat', ref: `campaign:${contentId}@${revision}`, name: { en: 'Night Eyes', de: 'Nachtaugen' }, data: alert.data, lineageId: LINEAGE },
  ]);
}

const campaignBuild = () => {
  const build = fighterBuild();
  build.choices['species.trait.versatile.feat'] = [`campaign:${OLD_ID}@1`];
  return build;
};

describe('character references', () => {
  const content = withFeat(OLD_ID);

  it('collects kind, name and lineage of campaign entries', () => {
    expect(collectReferences(campaignBuild(), content)).toEqual({
      [LINEAGE]: { kind: 'feat', name: { en: 'Night Eyes', de: 'Nachtaugen' }, contentId: OLD_ID },
    });
    expect(collectReferences(fighterBuild(), content)).toEqual({});
  });

  it('reduces campaign references to former references with name only', () => {
    const references = collectReferences(campaignBuild(), content);
    const reduced = reduceReferences(campaignBuild(), references);
    expect(reduced.build.choices['species.trait.versatile.feat']).toEqual([formerRef(LINEAGE)]);
    expect(reduced.references).toEqual({ [LINEAGE]: { kind: 'feat', name: { en: 'Night Eyes', de: 'Nachtaugen' } } });
    // SRD references stay as they are
    expect(reduced.build.class).toBe(ref('class', 'fighter'));
  });

  it('uses the content id as lineage when nothing is known', () => {
    const reduced = reduceReferences(campaignBuild(), {});
    expect(reduced.build.choices['species.trait.versatile.feat']).toEqual([formerRef(OLD_ID)]);
    expect(reduced.references).toEqual({});
  });

  it('marks former references as incomplete, not as errors', () => {
    const { build } = reduceReferences(campaignBuild(), collectReferences(campaignBuild(), content));
    const issues = validateCharacterBuild(build, srd);
    expect(issues.filter((issue) => issue.code === 'content.former').map((issue) => issue.severity)).toEqual(['incomplete']);
    expect(issues.some((issue) => issue.code === 'content.unknown')).toBe(false);
  });

  it('keeps former references across saves and relinks to a copy of the lineage', () => {
    const { build, references } = reduceReferences(campaignBuild(), collectReferences(campaignBuild(), content));
    expect(collectReferences(build, srd, references)).toEqual(references);

    expect(relinkFormerRefs(build, srd)).toEqual({ build, relinked: 0 });
    const copy = withFeat(COPY_ID, 3);
    const relinked = relinkFormerRefs(build, copy);
    expect(relinked.relinked).toBe(1);
    expect(relinked.build.choices['species.trait.versatile.feat']).toEqual([`campaign:${COPY_ID}@3`]);
  });

  it('parses sheets with references and rejects malformed ones', () => {
    const { build, references } = reduceReferences(campaignBuild(), collectReferences(campaignBuild(), content));
    const sheet = { version: SECTION_VERSION, build, notes: '', references };
    expect(parseCharacterSheet(JSON.parse(JSON.stringify(sheet)))).toEqual(sheet);
    expect(isFormerRef(build.choices['species.trait.versatile.feat'][0])).toBe(true);
    expect(parseCharacterSheet({ ...sheet, references: { 'not-a-uuid': references[LINEAGE] } })).toBeNull();
    expect(parseCharacterSheet({ ...sheet, references: { [LINEAGE]: { kind: 'monster', name: { en: 'x' } } } })).toBeNull();
    expect(isFormerRef('former:nope')).toBe(false);
  });
});
