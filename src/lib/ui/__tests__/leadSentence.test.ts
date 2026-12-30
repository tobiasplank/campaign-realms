import { expect, it } from 'vitest';
import { leadSentence } from '../leadSentence';

it('makes the first sentence the title', () => {
  expect(leadSentence('Too little memory. Close other tabs. Then try again.')).toEqual({ title: 'Too little memory', text: 'Close other tabs. Then try again.' });
  expect(leadSentence('Nothing arrived? Look into the spam folder.')).toEqual({ title: 'Nothing arrived?', text: 'Look into the spam folder.' });
});

it('leaves a single sentence as it is', () => {
  expect(leadSentence('The code is wrong.')).toEqual({ title: '', text: 'The code is wrong.' });
  expect(leadSentence('Es dauert z. B. eine Minute.').title).toBe('');
});
