/**
 * Notices between the header and the page of a campaign (redesign, plan
 * 20261230_plan_redesign_foundation.md): a page with a painting reaches under
 * the header, so every notice there marks itself with `data-workspace-notice`;
 * without the mark the page would lie upon it and its buttons.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

/** What the layout puts there, and the file that draws it; dialogs and what stands in the header take no room */
const NOTICES: Record<string, string> = {
  SessionTimer: 'components/campaign/workspace/SessionBar.tsx',
  KeyNotice: 'components/campaign/workspace/KeyNoticeText.tsx',
  StorageNotice: 'components/campaign/workspace/StorageNotice.astro',
  TakeoverNotice: 'components/campaign/crowns/TakeoverNotice.tsx',
};
const WITHOUT_ROOM = ['WorkspaceParts', 'CrownAnswer'];

describe('notices above a campaign page', () => {
  it.each(Object.entries(NOTICES))('%s keeps its place above a painting', (_name, path) => {
    expect(read(path)).toContain('data-workspace-notice');
  });

  it('knows everything the layout puts between header and page', () => {
    const layout = read('layouts/CampaignWorkspaceLayout.astro');
    const between = layout.slice(layout.indexOf('<CampaignHeader '), layout.indexOf('<div data-workspace-stage'));
    const parts = new Set([...between.matchAll(/<([A-Z]\w+)/g)].map((match) => match[1]));
    parts.delete('CampaignHeader');
    expect([...parts].sort()).toEqual([...Object.keys(NOTICES), ...WITHOUT_ROOM].sort());
  });

  it('moves the page under the header only without a notice', () => {
    const css = read('styles/campaign-head.css');
    expect(css).toContain('.realm-workspace:has([data-head-picture]):not(:has([data-workspace-notice]:not([hidden]))) {\n  --realm-head-over: var(--realm-head-height);');
    expect(css).toMatch(/\[data-workspace-stage\] \{\s*margin-top: calc\(-1 \* var\(--realm-head-over\)\);/);
  });

  it('gives the header full ground while a bar stands right below it, so nothing shows between the two', () => {
    const css = read('styles/campaign-head.css');
    expect(css).toMatch(/:has\(:is\(\.realm-form-top, \.realm-sheet-bar\)\[data-stuck\]\)[^{]*\.realm-head::before \{\s*bottom: 0;\s*background: var\(--realm-ground\);/);
    // The bar of a member's own sheet, outside the campaign's frame
    expect(read('styles/sheet.css')).toMatch(/body:has\(\.realm-sheet-bar\[data-stuck\]\) \.realm-navbar \{\s*background-color: var\(--realm-ground\);/);
  });
});
