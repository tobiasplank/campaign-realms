/**
 * A DM role turns an own character of the campaign into an NPC (plan
 * 20261221_plan_next_stage/04, FB-18). The dialog says what stays, changes
 * and goes; there is no way back. While a fight, a trade or a transfer of
 * the character is open it says which one instead.
 */
import { useEffect, useState } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import Dialog from '../base/Dialog';
import Icon, { type IconName } from '../base/Icon';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/base';
import '../../i18n/parts/toNpc';
import type { Identity } from '../../lib/crypto/identity';
import { ensureCampaignKeys } from '../../lib/campaign/keys';
import { CharacterApiError, fetchOwnCharacter } from '../../lib/characters/client';
import { convertToNpc, fetchNpcBlockers } from '../../lib/characters/convertToNpc';
import { isFightBlocker, needsSheet, npcBlockerTexts, resolveText, type AbsentFight, type NpcBlocker } from '../../lib/characters/npcBlockers';
import { withoutAbsent } from '../../lib/characters/npcFights';
import { characterPath } from '../../lib/characters/paths';
import type { CharacterRecord } from '../../lib/characters/wire';
import { loadEncounterTitles } from '../../lib/encounters/titles';
import { formatMessage } from '../../lib/ui/format';
import { showToast } from '../../lib/ui/toast';

export interface ConvertTarget {
  id: string;
  name: string;
  /** Names of its parties, which it keeps */
  parties: string[];
}

interface ConvertToNpcDialogProps {
  /** Null while the dialog is closed */
  target: ConvertTarget | null;
  onClose: () => void;
  identity: Identity;
  campaignId: string;
  /** Name of another character of the campaign, null when it can't be read */
  nameOf: (characterId: string) => string | null;
  onDone: () => void;
  lang: string;
  dictionary: TranslationDictionary;
}

type Check = { state: 'loading' } | { state: 'failed'; text: string; sheet?: string } | { state: 'blocked'; blockers: NpcBlocker[]; titles: ReadonlyMap<string, string>; sheet?: string } | { state: 'free'; record: CharacterRecord; absent: AbsentFight[] };

export default function ConvertToNpcDialog({ target, onClose, identity, campaignId, nameOf, onDone, lang, dictionary }: ConvertToNpcDialogProps) {
  const t = dictionary.toNpc;
  const [check, setCheck] = useState<Check>({ state: 'loading' });
  const [run, setRun] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const id = target?.id ?? null;

  useEffect(() => {
    if (!id) return;
    let active = true;
    setCheck({ state: 'loading' });
    (async (): Promise<Check> => {
      // The own record with its owner grants; the roster only has the campaign's view
      const [record, found] = await Promise.all([fetchOwnCharacter(id), fetchNpcBlockers(id)]);
      if (!record || record.campaignId !== campaignId || record.status !== 'complete') return { state: 'failed', text: t.failed };
      if (record.rekeyRequired) return { state: 'failed', text: t.rekeyFirst, sheet: characterPath(record.publicId) };
      const { blockers, absent } = await withoutAbsent(found, campaignId, identity, record);
      if (blockers.length === 0) return { state: 'free', record, absent };
      // Unreadable titles leave the sentence without a name
      const titles = blockers.some(isFightBlocker) ? await loadEncounterTitles(campaignId, identity).catch(() => new Map<string, string>()) : new Map<string, string>();
      return { state: 'blocked', blockers, titles, ...(needsSheet(blockers) ? { sheet: characterPath(record.publicId) } : {}) };
    })()
      .then((next) => active && setCheck(next))
      .catch((err: unknown) => {
        console.error('[characters] Checking the conversion failed:', err);
        if (active) setCheck({ state: 'failed', text: err instanceof CharacterApiError && err.status !== 500 ? err.message : t.failed });
      });
    return () => {
      active = false;
    };
  }, [id, campaignId, identity, run, t]);

  const close = () => {
    if (busy) return;
    setError(null);
    onClose();
  };

  const confirm = async () => {
    if (!target || check.state !== 'free') return;
    setBusy(true);
    setError(null);
    try {
      await convertToNpc(check.record, identity, await ensureCampaignKeys(campaignId, identity), check.absent);
      showToast(formatMessage(t.done, { character: target.name }));
      onDone();
      onClose();
    } catch (err) {
      console.error('[characters] Turning a character into an NPC failed:', err);
      if (err instanceof CharacterApiError && err.status === 409) {
        // The character changed since the dialog opened: say what is open now
        setRun((count) => count + 1);
        setError(err.message);
      } else {
        setError(err instanceof CharacterApiError && err.status === 422 ? t.damaged : err instanceof CharacterApiError && err.status !== 500 ? err.message : t.failed);
      }
    } finally {
      setBusy(false);
    }
  };

  const parties = target?.parties ?? [];
  const list = (heading: string, icon: IconName, points: string[]) => (
    <section className="space-y-1">
      <h3 className="font-serif text-xl font-medium text-heading">{heading}</h3>
      <ul className="realm-surface realm-list-rule px-3 text-sm text-fg">
        {points.map((point, index) => (
          <li key={`${index}:${point}`} className="flex items-center gap-3 py-2">
            <Icon name={icon} className="shrink-0 text-fg-secondary" />
            <span className="min-w-0 break-words hyphens-auto">{point}</span>
          </li>
        ))}
      </ul>
    </section>
  );

  return (
    <Dialog
      open={target !== null}
      title={formatMessage(t.title, { character: target?.name ?? '' })}
      description={t.text}
      onClose={close}
      closeLabel={dictionary.ui.close}
      size="sm"
    >
      {check.state === 'loading' && <Icon name="loader" className="animate-spin text-fg-faint" />}
      {check.state === 'failed' && <Alert tone="danger">{check.text}</Alert>}
      {check.state === 'blocked' && target && (
        <div className="space-y-3" role="status">
          {list(t.blocked, 'hourglass', npcBlockerTexts(check.blockers, { character: target.name, fight: (fight) => check.titles.get(fight) ?? null, other: nameOf }, t.blockers))}
          <p className="text-sm text-fg-secondary">{resolveText(check.blockers, t)}</p>
        </div>
      )}
      {(check.state === 'blocked' || check.state === 'failed') && check.sheet && (
        <a className="realm-btn realm-btn--secondary realm-btn--sm mt-4" href={check.sheet}>
          <Icon name="book-open" />
          {t.openSheet}
        </a>
      )}
      {check.state === 'free' && (
        <div className="space-y-4">
          {list(t.stays, 'check', [t.staysSheet, ...(parties.length > 0 ? [formatMessage(parties.length === 1 ? t.staysParties.one : t.staysParties.other, { parties: new Intl.ListFormat(lang).format(parties) })] : [])])}
          {list(t.changes, 'arrow-right', [t.changesHidden, ...(parties.length > 0 ? [t.changesParty] : []), t.changesLimit, t.changesEncounters])}
          {list(t.goes, 'minus', [t.goesShares, ...(parties.length > 0 ? [t.goesVotes] : [])])}
          <p className="flex items-center gap-2 text-sm font-semibold text-warning">
            <Icon name="warning" className="shrink-0" />
            {t.final}
          </p>
          {error && <Alert tone="danger">{error}</Alert>}
        </div>
      )}
      <div className="flex flex-col items-center gap-1 pt-5 pb-3">
        {(check.state === 'free' || check.state === 'loading') && (
          <Button variant="primary" className="w-full max-w-80" busy={busy} disabled={busy || check.state !== 'free'} onClick={() => void confirm()}>
            {t.confirm}
          </Button>
        )}
        <Button variant="ghost" onClick={close} disabled={busy}>
          {t.cancel}
        </Button>
      </div>
    </Dialog>
  );
}
