/** The values above a spell's text read as words: a trigger that names another spell brings no stars */
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { getTranslations } from '../../../../i18n';
import { ref, srd } from '../../../../lib/rules/srd521/__tests__/fixtures';
import { createRulesLabels } from '../../labels';
import type { ChoiceSlot } from '../../../../lib/rules/srd521/types';
import SpellDetails from '../SpellDetails';
import SpellPicker from '../SpellPicker';

describe('casting time', () => {
  const dictionary = getTranslations('de');
  const labels = createRulesLabels(dictionary, 'de', srd);
  const shield = srd.get('spell', ref('spell', 'shield'));

  it('names the trigger without marks in the details and in the list', () => {
    if (!shield) throw new Error('no such spell');
    const details = renderToStaticMarkup(<SpellDetails spell={shield} labels={labels} dictionary={dictionary} />);
    const slot = { id: 'class.spells', kind: 'spell', source: 'class', count: 1, options: [shield.ref] } satisfies ChoiceSlot;
    const list = renderToStaticMarkup(<SpellPicker slot={slot} picks={[]} onChange={() => {}} content={srd} labels={labels} dictionary={dictionary} />);
    for (const html of [details, list]) {
      expect(html).toContain('Zaubers Magisches Geschoss ausgewählt');
      expect(html).not.toContain('*');
    }
  });
});
