/** A reaction prompt has little time: it stays in view below the header however far the fight is scrolled */
import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import EncounterStage from '../EncounterStage';

describe('reaction prompts of a running fight', () => {
  it('stand in the stage itself, where nothing ends their sticking', () => {
    const html = renderToStaticMarkup(<EncounterStage isDm={false} head={() => <header />} prompts={<i />} notices={<b />} turn={() => <p />} aside={null} drawers={() => null} />);
    expect(html).toMatch(/<\/header><i><\/i><div class="realm-stage__notices/);
  });

  it('stick below the header, upon a painting too, and scroll where the window is low', () => {
    const rule = readFileSync('src/styles/fight.css', 'utf8').match(/\n\.realm-reaction-prompt \{([^}]*)\}/)?.[1];
    expect(rule).toContain('top: var(--realm-clear-over);');
    expect(rule).toMatch(/max-height: calc\(100dvh - var\(--realm-head-height\)/);
  });

  it('leave only the newest sticking when several ask, so no answer of an older one shows below it', () => {
    expect(readFileSync('src/styles/fight.css', 'utf8')).toMatch(/\.realm-reaction-prompt:has\(~ \.realm-reaction-prompt\) \{\s*position: static;/);
  });

  it('wrap long answers instead of cutting them off on a phone', () => {
    expect(readFileSync('src/styles/fight.css', 'utf8')).toMatch(/\.realm-reaction-prompt \.realm-btn \{[^}]*white-space: normal;/);
  });

  it('keep above the strip of what the DM shows', () => {
    const css = readFileSync('src/styles/fight.css', 'utf8');
    const rule = css.match(/\n\.realm-reaction-prompt \{([^}]*)\}/)?.[1];
    expect(rule).toContain('bottom: calc(0.75rem + var(--realm-live-inset, 0px));');
    expect(rule).toMatch(/max-height: [^;]*- var\(--realm-live-inset, 0px\)/);
    expect(css).toMatch(/\.realm-reaction-prompt ~ \.realm-reaction-prompt \{\s*bottom: var\(--realm-live-inset, 0px\);/);
  });
});
