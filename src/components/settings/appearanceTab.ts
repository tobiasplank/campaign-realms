/**
 * Page script of the appearance settings (AppearanceSettingsTab.astro):
 * applies every choice at once, keeps it in this browser and sends it to the
 * account. Loaded once the page has nothing else to do, because every page
 * with the profile menu holds the settings dialog.
 */
import { apiFetch } from '../../lib/api/request';
import {
  APPEARANCE_COOKIE_MAX_AGE,
  APPEARANCE_FIELDS,
  frameFor,
  largeFrameFor,
  normalizeAppearance,
  smallFrameFor,
  withFrame,
  withLargeFrame,
  withSmallFrame,
  type AppearanceKey,
  type FrameSet,
  type LargeFrame,
  type SmallFrame,
  type AppearanceSettings,
} from '../../lib/appearance';
import { forgetMenuUse } from '../../lib/campaign/menuUseStore';
import { showToast } from '../../lib/ui/toast';
import { setChoice, type ChoiceChangeDetail } from '../../lib/ui/choice-group';
import { parseMessages } from '../../lib/ui/pageMessages';
import { parseLocaleSetting } from '../../i18n/negotiate';

const SYNC_DELAY_MS = 300;

/** A choice or switch the member changed before this script was there */
export type EarlyChange = ChoiceChangeDetail | { toggle: string; checked: boolean };

/** Sets up the controls, then applies what was changed before, in the order it happened */
export function setupAppearanceSettings(early: readonly EarlyChange[] = []) {
  const tab = document.querySelector<HTMLElement>('[data-appearance-settings-tab]');
  if (!tab) return;
  const root = document.documentElement;

  // The <html> attributes are the current truth (SSR + localStorage override).
  const current: Record<string, unknown> = {};
  for (const [key, field] of Object.entries(APPEARANCE_FIELDS)) {
    current[key] = root.getAttribute(field.attribute);
  }
  const state: AppearanceSettings = normalizeAppearance(current);

  // Reflect the actual state in the controls (it may differ from SSR).
  tab.querySelectorAll<HTMLElement>('[data-choice-group]').forEach((group) => {
    const key = group.dataset.choiceGroup as AppearanceKey;
    if (key in state) setChoice(group, String(state[key]));
  });

  // The frame set belongs to the active theme
  const frameGroup = tab.querySelector<HTMLElement>('[data-choice-group="frame"]');
  const showFrame = () => frameGroup && setChoice(frameGroup, frameFor(state.theme, state.frames));
  showFrame();

  // The drawings made for the active theme stand on top, the others behind "More"
  const showDrawing = (name: string, active: string) => {
    const group = tab.querySelector<HTMLElement>(`[data-choice-group="${name}"]`);
    const fitting = group?.querySelector('[data-drawing-fitting]');
    const others = group?.querySelector('[data-drawing-others]');
    if (!group || !fitting || !others) return;
    const own = group.querySelector(`[data-drawing-group="${state.theme}"]`);
    if (own && own.parentElement !== fitting) {
      const previous = fitting.querySelector('[data-drawing-group]');
      if (previous) others.prepend(previous);
      fitting.prepend(own);
    }
    setChoice(group, active);
    const more = group.querySelector<HTMLDetailsElement>('[data-drawing-more]');
    if (more && others.querySelector(`[data-choice-value="${active}"]`)) more.open = true;
  };
  // The large frame follows the small one, which follows the ornament set, until the member chooses
  const showLargeFrame = () => showDrawing('largeFrame', largeFrameFor(state.theme, state.largeFrames, smallFrameFor(state.theme, state.smallFrames, frameFor(state.theme, state.frames))));
  const showDrawings = () => {
    showDrawing('smallFrame', smallFrameFor(state.theme, state.smallFrames, frameFor(state.theme, state.frames)));
    showLargeFrame();
  };
  showDrawings();

  // The previews need every drawing; the page itself loads only the chosen ones (BaseDocument.astro)
  const pickers = tab.querySelectorAll('[data-choice-group="largeFrame"], [data-choice-group="smallFrame"]');
  const nearPreviews = new IntersectionObserver((entries) => {
    if (!entries.some((entry) => entry.isIntersecting)) return;
    nearPreviews.disconnect();
    document.dispatchEvent(new Event('realm:all-frames'));
  }, { rootMargin: '600px' });
  pickers.forEach((picker) => nearPreviews.observe(picker));

  const messages = parseMessages(tab.dataset.messages) ?? {};

  async function saveLanguage(value: string) {
    const language = parseLocaleSetting(value);
    if (!language) return;
    try {
      const response = await apiFetch('/api/user/language', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ language }),
      });
      if (!response.ok) throw new Error(`status ${response.status}`);
      // Loading again would drop changes that still wait to be sent
      await sendWaiting();
      // Every text on the page comes from the server in the request's language
      window.location.reload();
    } catch (err) {
      console.error('[Appearance Settings] Language error:', err);
      showToast(messages.languageFailed ?? '', 'danger');
    }
  }

  let syncTimer: number | undefined;
  /** The last request; the next one waits for it, so the account keeps the newest state */
  let sending = Promise.resolve();

  async function sync() {
    try {
      const response = await apiFetch('/api/user/appearance', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(state),
      });
      if (!response.ok) throw new Error(`status ${response.status}`);
    } catch (err) {
      console.error('[Appearance Settings] Sync error:', err);
      showToast(messages.syncFailed ?? '', 'danger');
    }
  }

  /** Sends at once what still waits, and answers when everything has been sent */
  function sendWaiting(): Promise<void> {
    if (syncTimer !== undefined) {
      window.clearTimeout(syncTimer);
      syncTimer = undefined;
      sending = sending.then(sync);
    }
    return sending;
  }

  function queueSync() {
    window.clearTimeout(syncTimer);
    syncTimer = window.setTimeout(() => void sendWaiting(), SYNC_DELAY_MS);
  }

  function apply<K extends AppearanceKey>(key: K, value: AppearanceSettings[K]) {
    const { storageKey, attribute } = APPEARANCE_FIELDS[key];
    state[key] = value;
    root.setAttribute(attribute, String(value));
    localStorage.setItem(storageKey, String(value));
    document.cookie = `${storageKey}=${value}; path=/; max-age=${APPEARANCE_COOKIE_MAX_AGE}; SameSite=Lax`;
    queueSync();
  }

  const themeLabels: Record<string, string> = JSON.parse(tab.dataset.themeLabels || '{}');
  const themeChangedTemplate = tab.dataset.themeChangedTemplate || '{theme}';

  tab.addEventListener('choice-change', (event) => {
    const { group, value } = (event as CustomEvent<ChoiceChangeDetail>).detail;
    if (group === 'language') {
      void saveLanguage(value);
      return;
    }
    if (group === 'frame') {
      apply('frames', withFrame(state.frames, state.theme, value as FrameSet));
      showDrawings();
      return;
    }
    if (group === 'smallFrame') {
      apply('smallFrames', withSmallFrame(state.smallFrames, state.theme, value as SmallFrame));
      showLargeFrame();
      return;
    }
    if (group === 'largeFrame') {
      apply('largeFrames', withLargeFrame(state.largeFrames, state.theme, value as LargeFrame));
      return;
    }
    if (!(group in APPEARANCE_FIELDS)) return;
    const validated = normalizeAppearance({ ...state, [group]: value });
    const key = group as AppearanceKey;
    apply(key, validated[key]);

    if (key === 'theme') {
      showFrame();
      showDrawings();
      const message = themeChangedTemplate.replace('{theme}', themeLabels[value] ?? value);
      showToast(message);
    }
  });

  const menuToggle = document.getElementById('appearance-menu-order-toggle') as HTMLInputElement | null;
  if (menuToggle) {
    menuToggle.checked = state.menuOrder === 'used';
    menuToggle.addEventListener('change', () => {
      if (!menuToggle.checked) forgetMenuUse();
      apply('menuOrder', menuToggle.checked ? 'used' : 'fixed');
    });
  }

  const motionToggle = document.getElementById('appearance-reduced-motion-toggle') as HTMLInputElement | null;
  if (motionToggle) {
    motionToggle.checked = state.reducedMotion;
    motionToggle.addEventListener('change', () => apply('reducedMotion', motionToggle.checked));
  }

  // Of several languages only the last counts: each one loads the page again
  const language = early.findLast((change) => 'group' in change && change.group === 'language');
  for (const change of early) {
    if ('group' in change && change.group === 'language' && change !== language) continue;
    if ('toggle' in change) {
      const input = document.getElementById(change.toggle);
      if (!(input instanceof HTMLInputElement)) continue;
      input.checked = change.checked;
      input.dispatchEvent(new Event('change', { bubbles: true }));
    } else {
      const group = tab.querySelector<HTMLElement>(`[data-choice-group="${change.group}"]`);
      if (!group) continue;
      setChoice(group, change.value);
      group.dispatchEvent(new CustomEvent<ChoiceChangeDetail>('choice-change', { bubbles: true, detail: change }));
    }
  }
}
