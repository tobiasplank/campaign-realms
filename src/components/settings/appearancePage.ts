/** Page script of the appearance settings (pages/settings/appearance.astro): every choice applies at once */
import { apiFetch } from '../../lib/api/request';
import { normalizeAppearance, type AppearanceKey } from '../../lib/appearance';
import { forgetMenuUse } from '../../lib/campaign/menuUseStore';
import { appearanceStore, currentAppearance } from '../../lib/ui/appearanceStore';
import { setChoice, type ChoiceChangeDetail } from '../../lib/ui/choice-group';
import { parseMessages } from '../../lib/ui/pageMessages';
import { showToast } from '../../lib/ui/toast';
import { parseLocaleSetting } from '../../i18n/negotiate';

export function setupAppearanceSettings(): void {
  const page = document.querySelector<HTMLElement>('[data-appearance-settings]');
  if (!page) return;
  const messages = parseMessages(page.dataset.messages) ?? {};
  const { apply, settle } = appearanceStore(() => showToast(messages.syncFailed ?? '', 'danger'));
  const state = currentAppearance();

  // This browser may know better than the server what holds
  page.querySelectorAll<HTMLElement>('[data-choice-group]').forEach((group) => {
    const key = group.dataset.choiceGroup as AppearanceKey;
    if (key in state) setChoice(group, String(state[key]));
  });
  const ownLink = page.querySelector('[data-own-colors]');
  const markOwn = (theme: string) => ownLink?.classList.toggle('realm-chosen', theme === 'own');
  markOwn(state.theme);

  async function saveLanguage(value: string) {
    const language = parseLocaleSetting(value);
    if (!language) return;
    try {
      const response = await apiFetch('/api/user/language', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ language }) });
      if (!response.ok) throw new Error(`status ${response.status}`);
      // Loading again would drop changes that still wait to be sent
      await settle();
      // Every text on the page comes from the server in the request's language
      window.location.reload();
    } catch (err) {
      console.error('[appearance] Saving the language failed:', err instanceof Error ? err.message : 'unknown');
      showToast(messages.languageFailed ?? '', 'danger');
    }
  }

  page.addEventListener('choice-change', (event) => {
    const { group, value } = (event as CustomEvent<ChoiceChangeDetail>).detail;
    if (group === 'language') {
      void saveLanguage(value);
      return;
    }
    if (!(group in state)) return;
    const key = group as AppearanceKey;
    apply({ [key]: normalizeAppearance({ [key]: value })[key] });
    if (key === 'theme') {
      markOwn(value);
      showToast((messages.themeChanged ?? '').replace('{theme}', page.querySelector(`[data-choice-value="${value}"]`)?.textContent?.trim() ?? value));
    }
  });

  const toggle = (id: string, checked: boolean, onChange: (checked: boolean) => void) => {
    const input = document.getElementById(id);
    if (!(input instanceof HTMLInputElement)) return;
    input.checked = checked;
    input.addEventListener('change', () => onChange(input.checked));
  };
  toggle('reduced-motion', state.reducedMotion, (reducedMotion) => apply({ reducedMotion }));
  toggle('menu-order', state.menuOrder === 'used', (used) => {
    if (!used) forgetMenuUse();
    apply({ menuOrder: used ? 'used' : 'fixed' });
  });
}
