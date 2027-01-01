/** CodeField.tsx: which code it takes, and that the app's code stays what it asks for by default */
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { en } from '../../../i18n/en';
import CodeField from '../CodeField';

const draw = (props: Partial<Parameters<typeof CodeField>[0]> = {}) => renderToStaticMarkup(<CodeField field="code" labels={en.auth} {...props} />);
const places = (markup: string) => markup.match(/data-code-place="/g)?.length;

describe('the code field of islands', () => {
  it('takes the code of the app, or a recovery code behind a switch', () => {
    const markup = draw();
    expect(markup).toContain('data-shape="app"');
    expect(markup).toContain('inputMode="numeric"');
    expect(markup).toContain(en.auth.mfaChallenge.appLabel);
    expect(markup).toContain('data-code-switch');
    expect(places(markup)).toBe(6 + 8);
  });

  it('takes a mailed code, which has letters and nothing in its place', () => {
    const markup = draw({ shape: 'mail' });
    expect(markup).toContain('data-shape="mail"');
    expect(markup).toContain('inputMode="text"');
    expect(markup).toContain(en.auth.mfaChallenge.mailLabel);
    expect(markup).not.toContain(en.auth.mfaChallenge.appLabel);
    expect(markup).not.toContain('data-code-switch');
    expect(places(markup)).toBe(8);
  });
});
