/**
 * Loading states only for real work (`[UI-6]`): turns true once `active`
 * has stayed true for `delayMs`, so quick requests never flash a spinner.
 * Added with the SRD admin editor (phase I2 of
 * 20261214_plan_content_images_and_srd_editing.md).
 */
import { useEffect, useState } from 'react';

export function useDelayedFlag(active: boolean, delayMs = 300): boolean {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (!active) {
      setShown(false);
      return;
    }
    const timer = window.setTimeout(() => setShown(true), delayMs);
    return () => window.clearTimeout(timer);
  }, [active, delayMs]);
  return active && shown;
}
