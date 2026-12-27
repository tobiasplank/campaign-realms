/**
 * Ends the running turn from the bar of the fight on a map (plan
 * 20261227_plan_map_figures.md, section 4.1): the same events and the same
 * way to send them as on the page of the fight. Shown only while the reader
 * may end it (`mayEnd`).
 */
import Button from '../../base/Button';
import { useFightSend, type FightSendProps } from '../../encounters/useFightSend';
import { getTranslations, type Locale } from '../../../i18n';
import '../../../i18n/parts/encounters';
import { stateOf } from '../../../lib/encounters/openedFights';
import { loadHiddenRolls } from '../../../lib/encounters/settings';
import { turnEndEvents } from '../../../lib/encounters/turnEnd';
import { showToast } from '../../../lib/ui/toast';
import type { MapAccess } from '../OpenMapPage';

interface EndTurnProps extends Pick<FightSendProps, 'loaded' | 'stale' | 'onChanged'> {
  lang: Locale;
  access: MapAccess;
}

export default function EndTurn({ lang, access: { campaignId, keys, identity }, loaded, stale, onChanged }: EndTurnProps) {
  const dictionary = getTranslations(lang);
  const t = dictionary.encounters.run;
  const { busy, setBusy, course, send } = useFightSend({ dictionary, campaignId, userId: identity.userId, keys, loaded, stale, onChanged });
  const end = async () => {
    const state = stateOf(loaded);
    let hidden = false;
    if (state.track) {
      // The end of a round in a pursuit may roll: asked now, so that a roll meant to be hidden never shows
      setBusy('turn');
      try {
        hidden = await loadHiddenRolls(campaignId);
      } catch (err) {
        console.error('[maps] Reading hidden rolls failed:', err instanceof Error ? err.name : 'unknown');
        showToast(t.sendFailed, 'danger');
        return setBusy(null);
      }
    }
    const events = turnEndEvents(state, hidden);
    if (events.length > 0) await send('turn', events);
    else setBusy(null);
  };
  return (
    <Button variant="primary" size="sm" icon="chevron-right" busy={busy === 'turn'} disabled={!course || busy !== null} onClick={() => void end()}>
      {t.endTurn}
    </Button>
  );
}
