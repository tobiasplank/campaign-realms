/**
 * Server-side render of the wizard steps with real SRD data: catches
 * runtime errors in the components and checks the key output.
 */
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { getTranslations } from '../../../../i18n';
import { createRulesLabels } from '../../labels';
import { resolveBuild } from '../../../../lib/rules/srd521/choices';
import { deriveFromResolved } from '../../../../lib/rules/srd521/derive';
import type { CharacterBuild } from '../../../../lib/rules/srd521/types';
import { makeBuild, ref, srd } from '../../../../lib/rules/srd521/__tests__/fixtures';
import RulesText from '../../../base/RulesText';
import { StepClass, StepClassOptions, StepSpells, StepSubclass } from '../StepContent';
import StepDetails from '../StepDetails';
import PortraitImage from '../../PortraitImage';
import PortraitGallery from '../PortraitGallery';
import { artFor } from '../../../../lib/art';
import { artPicturePath } from '../../../../lib/srd/pictureKinds';
import { STORY_FIELDS } from '../../../../lib/rules/srd521/parse';
import { wizardSearch } from '../../../base/wizard/WizardSearch';
import ChoiceSlots from '../ChoiceSlots';
import SpellDetails from '../SpellDetails';
import type { CharacterDraft, StepProps } from '../types';

// As if the packs were there: the path stands for the picture
vi.mock('../../../../lib/srd/useSrdPicture', () => ({ useSrdPicture: (_kind: string, path: string | null | undefined) => path ?? null }));

const dictionary = getTranslations('de');
const labels = createRulesLabels(dictionary, 'de', srd);

function props(build: CharacterBuild): StepProps {
  const data: CharacterDraft = { build, notes: '', name: '', portrait: null, story: Object.fromEntries(STORY_FIELDS.map((field) => [field, ''])) as CharacterDraft['story'], references: {} };
  return { data, update: () => undefined, content: srd, resolved: resolveBuild(build, srd), labels, t: dictionary.characterWizard, dictionary };
}

const cleric = makeBuild({
  level: 5,
  class: ref('class', 'cleric'),
  abilities: { method: 'standard-array', base: { str: 14, dex: 8, con: 13, int: 10, wis: 15, cha: 12 } },
  hitPoints: { method: 'rolled', rolls: [5, 7, 2, 8] },
  choices: { 'class.subclass': [ref('subclass', 'life-domain')], 'class.spells': [ref('spell', 'bless'), ref('spell', 'shield-of-faith')] },
});

describe('wizard steps', () => {
  it('class step shows the level and hit point rolls', () => {
    const html = renderToStaticMarkup(<StepClass {...props(cleric)} maxLevel={20} campaignLimit={false} />);
    expect(html).toContain(dictionary.characterWizard.classStep.level);
    expect(html).toContain('Würfe: 5, 7, 2, 8');
    const campaign = renderToStaticMarkup(<StepClass {...props(cleric)} maxLevel={5} campaignLimit />);
    expect(campaign).toContain('Diese Kampagne erlaubt Startstufen bis 5.');
    expect(campaign).toContain('Würfe: 5, 7, 2, 8');
  });

  it('hides the level control when only level 1 is allowed', () => {
    const html = renderToStaticMarkup(<StepClass {...props(makeBuild())} maxLevel={1} campaignLimit />);
    expect(html).not.toContain(dictionary.characterWizard.classStep.level);
  });

  it('subclass step lists the subclass with its features', () => {
    const html = renderToStaticMarkup(<StepSubclass {...props(cleric)} />);
    expect(html).toContain('3, 6, 17');
    expect(html).toContain(labels.entry('subclass', ref('subclass', 'life-domain')));
  });

  it('spells step shows spellcasting values, always prepared spells and the picker', () => {
    const p = props(cleric);
    const html = renderToStaticMarkup(<StepSpells {...p} spellcasting={deriveFromResolved(p.resolved, srd).spellcastingClasses} />);
    expect(html).toContain(dictionary.characterWizard.spellsStep.alwaysPreparedTitle);
    expect(html).toContain(labels.entry('spell', ref('spell', 'revivify')));
    // The chosen spells come first, the long rest of the list waits behind a button
    expect(html).toContain(labels.entry('spell', ref('spell', 'shield-of-faith')));
    expect(html).toMatch(/Alle \d+ Zauber zeigen/);
    // Bless is always prepared already: it takes no place
    expect(p.resolved.picks.get('class.spells')).not.toContain(ref('spell', 'bless'));
    // Spell texts open in the detail drawer, not inline (phase F4).
    expect(html).toContain('aria-label="Mehr zu Schild des Glaubens"');
    expect(html).not.toContain('<details');
  });

  it('spells step leaves out what is always prepared, and says when a chosen spell is', () => {
    const { choices } = dictionary.characterWizard;
    const sorcerer = (species: string, spells: string[], more: Record<string, string[]> = {}) =>
      makeBuild({ level: 5, class: ref('class', 'sorcerer'), species: ref('species', species), choices: { 'class.subclass': [ref('subclass', 'draconic-sorcery')], 'class.spells': spells.map((slug) => ref('spell', slug)), ...more } });
    // A search shows every spell it finds, not only the first ones
    const { Provider } = wizardSearch({ label: '', placeholder: '', clearLabel: '' });
    const shownIn = (build: CharacterBuild, query: string) => {
      const p = props(build);
      return renderToStaticMarkup(<Provider query={query}><ChoiceSlots {...p} slots={p.resolved.slots.filter(({ id }) => id === 'class.spells')} /></Provider>);
    };
    const draconic = shownIn(sorcerer('human', ['shield', 'chromatic-orb']), 'ma');
    expect(shownIn(sorcerer('human', [], { 'class.subclass': [] }), 'chromatic')).toContain(labels.entry('spell', ref('spell', 'chromatic-orb')));
    expect(draconic).not.toContain(labels.entry('spell', ref('spell', 'chromatic-orb')));
    expect(draconic).toContain(choices.alwaysComes);
    expect(draconic).not.toContain(choices.alwaysAnyway);
    // The species brings it too: it stays in sight, for it takes a place
    const elf = shownIn(sorcerer('elf', ['shield', 'misty-step'], { 'species.option.elven-lineage': ['high-elf'] }), 'misty');
    expect(elf).toContain(labels.entry('spell', ref('spell', 'misty-step')));
    expect(elf).toContain(choices.alwaysAnyway);
    expect(shownIn(sorcerer('elf', ['shield'], { 'species.option.elven-lineage': ['high-elf'] }), 'misty')).not.toContain(labels.entry('spell', ref('spell', 'misty-step')));
  });

  it('spell details render the full text with tables', () => {
    const withTable = srd.list('spell').find((spell) => labels.text(spell.description).includes('|'));
    expect(withTable).toBeDefined();
    const html = renderToStaticMarkup(<SpellDetails spell={withTable!} labels={labels} dictionary={dictionary} />);
    expect(html).toContain('<table');
    expect(html).toContain(dictionary.characterWizard.spellPicker.castingTime);
  });

  it('class options step renders invocations and ability points', () => {
    const warlock = makeBuild({
      level: 5,
      class: ref('class', 'warlock'),
      choices: {
        'class.options.eldritch-invocations': ['agonizing-blast', 'agonizing-blast', 'pact-of-the-blade'],
        'class.feature.ability-score-improvement.feat': [ref('feat', 'ability-score-improvement')],
        'class.feature.ability-score-improvement.feat.ability-score-improvement.abilities': ['cha', 'cha'],
      },
    });
    const html = renderToStaticMarkup(<StepClassOptions {...props(warlock)} />);
    expect(html).toContain(labels.text(srd.get('class', ref('class', 'warlock'))!.data.optionLists![0].name));
    expect(html).toContain('2-mal');
    expect(html).toContain('+2');
    expect(html).not.toContain('class.cantrips');
  });

  it('renders rules Markdown without raw HTML', () => {
    const html = renderToStaticMarkup(<RulesText text={'**Fett.** <b>roh</b>\n\n- a\n\n- b'} />);
    expect(html).toContain('<strong class="font-semibold text-fg">Fett.</strong> &lt;b&gt;roh&lt;/b&gt;');
    expect(html).toContain('<li>a</li><li>b</li>');
  });

  it('person step offers the painted portraits of the species, and the picture shows them', () => {
    if (!artFor('species-dwarf')) return;
    const build = makeBuild({ species: ref('species', 'dwarf') });
    const draft = props(build);
    const html = renderToStaticMarkup(<StepDetails {...{ ...draft, data: { ...draft.data, art: 'species-dwarf-2' } }} />);
    expect(html).toContain(dictionary.characterWizard.speciesStep.portraitTitle);
    expect(html).toContain(artPicturePath('species-dwarf-2'));
    expect(html).toMatch(/aria-checked="true"[^>]*aria-label="Porträt 2"/);
    expect(renderToStaticMarkup(<PortraitImage portrait={null} art="species-dwarf-2" alt="Brunhild" />)).toContain(artPicturePath('species-dwarf-2'));
    // Unknown or foreign ids show the emblem, never a broken picture
    expect(renderToStaticMarkup(<PortraitImage portrait={null} art="class-wizard" alt="Brunhild" />)).not.toContain('<img');
    // Never an address of their own, which would tell the server the choice ([SEC-1])
    expect(html).not.toContain('"/art/');
  });

  it('the portrait gallery groups every painted portrait by species', () => {
    if (!artFor('species-dwarf')) return;
    const html = renderToStaticMarkup(
      <PortraitGallery open onClose={() => undefined} selected="species-elf-2" onSelect={() => undefined} content={srd} labels={labels} t={dictionary.characterWizard.speciesStep} closeLabel="x" />,
    );
    expect(html).toContain('Zwerg');
    expect(html).toContain(artPicturePath('species-elf-2'));
    expect(html).toMatch(/aria-checked="true"[^>]*aria-label="Elf, Porträt 2"/);
  });
});
