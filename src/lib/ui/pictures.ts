/**
 * Whether the page loads the pictures of items, spells and monsters (plan
 * 20261221_plan_next_stage/06_text_items.md, 5b): the setting `pictures`
 * (`data-pictures` on <html>, src/lib/appearance.ts); by default the device
 * decides with its data saver, which only some browsers report.
 */
interface Connection extends EventTarget {
  saveData?: boolean;
}

const connection = (): Connection | undefined => ('connection' in navigator && navigator.connection instanceof EventTarget ? navigator.connection : undefined);

export function picturesWanted(): boolean {
  const { pictures } = document.documentElement.dataset;
  if (pictures === 'always' || pictures === 'never') return pictures === 'always';
  return connection()?.saveData !== true;
}

/** Calls back when the setting or the device's data saver changes */
export function onPicturesChange(changed: () => void): () => void {
  const observer = new MutationObserver(changed);
  observer.observe(document.documentElement, { attributeFilter: ['data-pictures'] });
  const device = connection();
  device?.addEventListener('change', changed);
  return () => {
    observer.disconnect();
    device?.removeEventListener('change', changed);
  };
}
