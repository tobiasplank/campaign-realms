/** Copies a text and says how that went, in a toast */
import { showToast } from './toast';

export function copyText(text: string, done: string, failed: string): void {
  navigator.clipboard.writeText(text).then(
    () => showToast(done),
    () => showToast(failed, 'warning'),
  );
}
