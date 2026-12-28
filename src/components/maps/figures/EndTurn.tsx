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
import type { MapAccess } from '../OpenMapPage';

interface EndTurnProps extends Pick<FightSendProps, 'loaded' | 'stale' | 'onChanged'> {
  lang: Locale;
  access: MapAccess;
}

export default function EndTurn({ lang, access: { campaignId, keys, identity }, loaded, stale, onChanged }: EndTurnProps) {
  const dictionary = getTranslations(lang);
  const { busy, course, endTurn } = useFightSend({ dictionary, campaignId, userId: identity.userId, keys, loaded, stale, onChanged });
  return (
    <Button variant="primary" size="sm" icon="chevron-right" busy={busy === 'turn'} disabled={!course || busy !== null} onClick={() => void endTurn(stateOf(loaded))}>
      {dictionary.encounters.run.endTurn}
    </Button>
  );
}
