/**
 * Server-side render of the wizard steps with real SRD data: catches
 * runtime errors in the components and checks the key output.
 */
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { getTranslations } from '../../../../i18n';
import { createRulesLabels } from '../../labels';
import { resolveBuild } from '../../../../lib/rules/srd521/choices';
import { deriveFromResolved } from '../../../../lib/rules/srd521/derive';
import type { CharacterBuild } from '../../../../lib/rules/srd521/types';
import { makeBuild, ref, srd } from '../../../../lib/rules/srd521/__tests__/fixtures';
import RulesText from '../../../base/RulesText';
import { StepClass, StepClassOptions, StepSpecies, StepSpells, StepSubclass } from '../StepContent';
import PortraitImage from '../../PortraitImage';
import PortraitGallery from '../PortraitGallery';
import { artFor } from '../../../../lib/art';
import { SpellDetails } from '../SpellPicker';
import type { CharacterDraft, StepProps } from '../types';

const dictionary = getTranslations('de');
const labels = createRulesLabels(dictionary, 'de', srd);

function props(build: CharacterBuild): StepProps {
  const data: CharacterDraft = { build, notes: '', name: '', portrait: null, story: {} as CharacterDraft['story'], references: {} };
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
    expect(html).toContain(labels.entry('spell', ref('spell', 'spirit-guardians')));
    // Bless is always prepared: locked in the picker
    expect(html).toContain(dictionary.characterWizard.spellPicker.alwaysPrepared);
    // Spell texts open in the detail drawer, not inline (phase F4).
    expect(html).toContain('realm-details-link');
    expect(html).not.toContain('<details');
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

  it('species step offers the painted portraits and the picture shows them', () => {
    if (!artFor('species-dwarf')) return;
    const build = makeBuild({ species: ref('species', 'dwarf') });
    const draft = props(build);
    const html = renderToStaticMarkup(<StepSpecies {...{ ...draft, data: { ...draft.data, art: 'species-dwarf-2' } }} />);
    expect(html).toContain(dictionary.characterWizard.speciesStep.portraitTitle);
    expect(html).toContain('/art/species-dwarf-2.webp');
    expect(html).toMatch(/aria-checked="true"[^>]*aria-label="Porträt 2"/);
    expect(renderToStaticMarkup(<PortraitImage portrait={null} art="species-dwarf-2" alt="Brunhild" />)).toContain('/art/species-dwarf-2.webp');
    // Unknown or foreign ids show the emblem, never a broken picture
    expect(renderToStaticMarkup(<PortraitImage portrait={null} art="class-wizard" alt="Brunhild" />)).not.toContain('/art/');
  });

  it('the portrait gallery groups every painted portrait by species', () => {
    if (!artFor('species-dwarf')) return;
    const html = renderToStaticMarkup(
      <PortraitGallery open onClose={() => undefined} selected="species-elf-2" onSelect={() => undefined} content={srd} labels={labels} t={dictionary.characterWizard.speciesStep} closeLabel="x" />,
    );
    expect(html).toContain('Zwerg');
    expect(html).toContain('/art/species-elf-2.webp');
    expect(html).toMatch(/aria-checked="true"[^>]*aria-label="Elf, Porträt 2"/);
  });
});
