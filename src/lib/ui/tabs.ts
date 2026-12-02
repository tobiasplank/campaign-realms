/**
 * Client helper for tab groups built from <TabButton> elements.
 *
 * Markup contract: buttons carry data-tab-btn="<id>", panes carry
 * data-tab-pane="<id>" inside the same container. The active button gets
 * aria-selected="true" (styled in global.css), inactive panes are hidden.
 */
export function switchTab(container: ParentNode, tabId: string): void {
  container.querySelectorAll<HTMLElement>('[data-tab-btn]').forEach((button) => {
    button.setAttribute('aria-selected', String(button.dataset.tabBtn === tabId));
  });
  container.querySelectorAll<HTMLElement>('[data-tab-pane]').forEach((pane) => {
    pane.hidden = pane.dataset.tabPane !== tabId;
  });
}

/** Wires every [data-tab-btn] inside the container to switchTab. */
export function setupTabs(container: ParentNode, onChange?: (tabId: string) => void): void {
  container.querySelectorAll<HTMLElement>('[data-tab-btn]').forEach((button) => {
    button.addEventListener('click', () => {
      const tabId = button.dataset.tabBtn;
      if (!tabId) return;
      switchTab(container, tabId);
      onChange?.(tabId);
    });
  });
}
