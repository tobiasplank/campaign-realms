/** The small paper of a quest: what stays when it ended and what others see of it */
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { getTranslations } from '../../../i18n';
import '../../../i18n/parts/quests';
import QuestPaperView, { type PaperContent } from '../QuestPaper';
import { paperLabels, veiledPaperContent } from '../QuestBoards';

const { quests } = getTranslations('en');
const labels = paperLabels(quests);
const content: PaperContent = { paper: 'charter', state: 'open', kicker: '', title: 'The silent mill', body: 'Who looks after it?', footLeft: 'Party', footRight: '40 gp', progress: { done: 1, total: 2 } };
const paper = (change: Partial<PaperContent>) => renderToStaticMarkup(<QuestPaperView id="a" content={{ ...content, ...change }} labels={labels} />);
/** Everything on the sheet but the mark, so what gives it its size */
const sheet = (html: string) => html.replace(/ data-end="[a-z]+"/, '').replace(/<div class="realm-mark .*?<\/div>/, '').replace(/<span class="realm-qp__tag">.*?<\/span>/, '');

describe('the paper of a quest', () => {
  it('keeps seal, goals and reward when it ended; only the mark comes on top', () => {
    const ended = paper({ state: 'completed' });
    expect(ended).toContain('realm-qp__seal');
    expect(ended).toContain(quests.statuses.completed);
    expect(sheet(ended)).toBe(sheet(paper({})));
  });

  it('shows others the title and the hint on a sealed paper without a nail', () => {
    const sealed = renderToStaticMarkup(<QuestPaperView id="a" content={veiledPaperContent({ title: 'The silent mill', hint: 'Whispers' }, quests)} labels={labels} />);
    expect(sealed).toContain('The silent mill');
    expect(sealed).toContain('Whispers');
    expect(sealed).not.toContain('realm-qp__nail');
    expect(sealed).not.toContain(quests.boards.sealedText);
  });

  it('reads a veil from before without a title as it was', () => {
    const sealed = (hint: string) => renderToStaticMarkup(<QuestPaperView id="a" content={veiledPaperContent({ hint }, quests)} labels={labels} />);
    expect(sealed('')).toContain(quests.boards.sealedText);
    expect(sealed('Whispers')).toContain('Whispers');
    expect(sealed('Whispers')).not.toContain('realm-qp__title');
  });
});
