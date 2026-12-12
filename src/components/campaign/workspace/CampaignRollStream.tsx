/**
 * Dice stream of the campaign (plan 20261206_plan_level_up.md, section
 * 5.3): the latest rolls made for characters, decrypted with the campaign
 * key in the browser. New rolls appear live (`campaign_messages` signal).
 * Shown once the vault is unlocked; other islands on the page ask for it.
 */
import { useCallback, useEffect, useState } from 'react';
import Alert from '../../base/Alert';
import Icon from '../../base/Icon';
import { getTranslations, type Locale } from '../../../i18n';
import type { TranslationDictionary } from '../../../i18n/en';
import { formatMessage } from '../../../lib/ui/format';
import { loadIdentityState, type Identity } from '../../../lib/crypto/identity';
import { loadRolls, rollTotal, type StreamRoll } from '../../../lib/campaign/rollStream';
import { onIdentityUnlocked } from '../../../lib/realtime/events';
import { useRealtime } from '../../../lib/realtime/useRealtime';
import { localDice } from '../../play/useRoller';

interface CampaignRollStreamProps {
  lang: Locale;
  userId: string;
  campaignId: string;
}

const LIVE_TABLES = ['campaign_messages', 'campaign_keys'] as const;

export function occasionText(roll: StreamRoll, t: TranslationDictionary['rollStream']): string {
  const { occasion } = roll;
  return occasion.kind === 'ability-scores' ? t.occasions['ability-scores'] : formatMessage(t.occasions[occasion.kind], { level: occasion.level });
}

export default function CampaignRollStream({ lang, userId, campaignId }: CampaignRollStreamProps) {
  const dictionary = getTranslations(lang);
  const t = dictionary.rollStream;
  const [identity, setIdentity] = useState<Identity | null>(null);
  const [rolls, setRolls] = useState<StreamRoll[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [run, setRun] = useState(0);
  useRealtime(campaignId, LIVE_TABLES, () => setRun((count) => count + 1), { enabled: identity !== null });

  const checkIdentity = useCallback(() => {
    void loadIdentityState(userId).then((state) => {
      if (state.state === 'unlocked') setIdentity(state.identity);
    });
  }, [userId]);
  useEffect(() => {
    checkIdentity();
    return onIdentityUnlocked(checkIdentity);
  }, [checkIdentity]);

  useEffect(() => {
    if (!identity) return;
    let active = true;
    loadRolls(campaignId, identity)
      .then((loaded) => {
        if (!active) return;
        setRolls(loaded);
        setFailed(false);
      })
      .catch((err) => {
        console.error('[rolls] Loading the dice stream failed:', err);
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [campaignId, identity, run]);

  if (!identity || (!rolls && !failed)) return null;
  const time = new Intl.DateTimeFormat(lang, { dateStyle: 'short', timeStyle: 'short' });

  return (
    <section className="mb-6 p-5 rounded-xl border border-line bg-surface space-y-3" aria-labelledby="roll-stream-title">
      <h3 id="roll-stream-title" className="flex items-center gap-2 font-serif font-bold text-heading">
        <Icon name="dices" className="text-accent" />
        {t.title}
      </h3>
      <p className="text-xs text-fg-muted max-w-3xl">{t.text}</p>
      {failed && <Alert tone="danger">{t.loadFailed}</Alert>}
      {rolls && rolls.length === 0 && <p className="text-sm text-fg-muted">{t.empty}</p>}
      {rolls && rolls.length > 0 && (
        <ol className="divide-y divide-line-subtle" aria-live="polite">
          {rolls.map((roll) => (
            <li key={roll.id} className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 py-2.5">
              <div className="min-w-0 space-y-0.5">
                <p className="text-sm font-semibold text-fg">{occasionText(roll, t)}</p>
                <p className="text-2xs text-fg-muted">
                  {formatMessage(t.byline, { player: roll.senderName || '-', character: roll.characterName || t.unnamedCharacter })}
                  {' · '}
                  <time dateTime={roll.createdAt}>{time.format(new Date(roll.createdAt))}</time>
                </p>
              </div>
              <div className="text-right space-y-0.5">
                <p className="text-xs text-fg-secondary">
                  {localDice(roll.formula, dictionary.characters.rolls)}
                  {roll.groups.length > 1 && ` × ${roll.groups.length}`}
                </p>
                <p className="text-sm font-semibold text-fg">
                  {roll.groups.length > 1 ? roll.groups.map((group) => group.join(' ')).join(' | ') : `${roll.groups[0].join(' + ')}${roll.groups[0].length > 1 ? ` = ${rollTotal(roll)}` : ''}`}
                </p>
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
