/**
 * PaperDialog for pages (plan 20261221_plan_next_stage/07): fetched with its
 * own stylesheet right after the page has started, so no click waits for it.
 * The stylesheet comes by its address on purpose: Astro puts every imported
 * one into the page's head, also those of parts that load later.
 */
import { later } from '../base/Later';
import openStyles from '../../styles/paper-open.css?url';

/** Resolves once the styles are in force; a failed file leaves nothing behind, so it can be asked for again */
const loadStyles = (href: string) =>
  new Promise<void>((resolve, reject) => {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = href;
    link.onload = () => resolve();
    link.onerror = () => {
      link.remove();
      reject(new Error('styles'));
    };
    document.head.append(link);
  });

export const PaperDialog = later(async () => {
  const [part] = await Promise.all([import('./PaperDialog'), loadStyles(openStyles)]);
  return part;
});
