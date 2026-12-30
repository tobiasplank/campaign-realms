/**
 * What the entries of an account menu do, wherever it stands: the dropdown of
 * the navbar (ProfileDropdown.astro), the campaign header and the phone's menu
 * (CampaignHeader.astro, CampaignMenu.astro). Several menus of one page may
 * each call this; every button is wired once.
 */
import { followMenuUse } from '../campaign/menuUseStore';
import { watchSignOut } from '../auth/signOutForms';
import { WHATS_NEW_OPEN_EVENT, WHATS_NEW_SEEN_EVENT } from '../releases/wire';

const ACTIONS: readonly [selector: string, event: string, detail?: unknown][] = [
  ['[data-open-settings]', 'open-settings-modal', { tab: 'account' }],
  ['[data-open-feedback]', 'realm:feedback'],
  ['[data-open-whats-new]', WHATS_NEW_OPEN_EVENT],
  ['[data-open-bug-report]', 'realm:report-bug', { code: 'manual', message: '' }],
];

let started = false;

export function startAccountActions(): void {
  watchSignOut();
  if (started) return;
  started = true;
  followMenuUse();
  document.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target : null;
    const action = ACTIONS.find(([selector]) => target?.closest(selector));
    if (!action) return;
    event.preventDefault();
    // The menu closes first, so the dialog gives the focus back to its button
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    window.dispatchEvent(new CustomEvent(action[1], { detail: action[2] }));
  });
  // Seen notes drop the marker without a reload
  window.addEventListener(WHATS_NEW_SEEN_EVENT, () => document.querySelectorAll('[data-whats-new-dot]').forEach((dot) => dot.remove()));
}
