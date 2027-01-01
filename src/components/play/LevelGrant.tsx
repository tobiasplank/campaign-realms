/**
 * DM roles in a campaign with milestones: grants a character its next level
 * on the sheet, where XP campaigns have the XP bar, and takes a granted
 * level back while the player hasn't levelled up yet.
 */
import { useState } from 'react';
import Button from '../base/Button';
import type { TranslationDictionary } from '../../i18n/en';
import { grantedUpTo } from '../../lib/campaign/advancements';
import { MAX_LEVEL } from '../../lib/rules/srd521/validate';
import { formatMessage } from '../../lib/ui/format';
import { showToast } from '../../lib/ui/toast';
import type { AdvancementState } from './useAdvancement';

interface Props {
  state: AdvancementState;
  /** Level of the sheet */
  level: number;
  /** The DM role's own character */
  own?: boolean;
  labels: TranslationDictionary['advancement'];
}

export default function LevelGrant({ state, level, own = false, labels }: Props) {
  const t = labels.grant;
  const [busy, setBusy] = useState<'grant' | 'back' | null>(null);
  if (!state.value?.standing) return null;
  const granted = grantedUpTo(state.value.standing, level);

  const change = async (to: number) => {
    setBusy(to > granted ? 'grant' : 'back');
    try {
      const outcome = await state.setLevel(granted, to, t.reason);
      if (outcome === 'done') showToast(formatMessage(to > granted ? t.granted : t.takenBack, { level: Math.max(to, granted) }));
      else showToast(formatMessage(outcome === 'leveled' ? t.leveled : t.changed, { level: granted }), 'warning');
    } catch (err) {
      console.error('[advancement] Changing the granted level failed:', err);
      showToast(t.failed, 'danger');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-2">
      {granted > level && <p className="text-xs text-fg-secondary">{formatMessage(own ? t.openOwn : t.open, { level: granted })}</p>}
      <div className="flex flex-wrap justify-center gap-2 sm:justify-start">
        {granted < MAX_LEVEL && (
          <Button variant="secondary" size="sm" icon="level-up" busy={busy === 'grant'} disabled={busy !== null} onClick={() => void change(granted + 1)}>
            {formatMessage(t.grant, { level: granted + 1 })}
          </Button>
        )}
        {granted > level && (
          <Button variant="ghost" size="sm" icon="undo" busy={busy === 'back'} disabled={busy !== null} onClick={() => void change(granted - 1)}>
            {formatMessage(t.takeBack, { level: granted })}
          </Button>
        )}
      </div>
    </div>
  );
}
