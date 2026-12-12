/**
 * Experience Points and granted levels in player management (step L5 of
 * the level-up plan): DM roles award XP or grant levels to single
 * characters, parties or everyone, answer players' entries ('propose') and
 * fold players' own entries ('trusted') into the ledger. The ledger is
 * encrypted campaign content; the server sees no amounts or recipients.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import Alert from '../../base/Alert';
import Button from '../../base/Button';
import Checkbox from '../../base/Checkbox';
import NumberField from '../../base/NumberField';
import NumberStepper from '../../base/NumberStepper';
import TextField from '../../base/TextField';
import type { TranslationDictionary } from '../../../i18n/en';
import type { Locale } from '../../../i18n';
import type { Identity } from '../../../lib/crypto/identity';
import { ensureCampaignKeys } from '../../../lib/campaign/keys';
import { membersOf } from '../../../lib/campaign/parties';
import { uuidV7 } from '../../../lib/crypto/campaignContent';
import {
  ADVANCEMENT_LIMITS,
  addLedgerEntry,
  entryForRequest,
  openRequests,
  rejectRequest,
  type LedgerEntry,
  type OpenRequest,
} from '../../../lib/campaign/advancements';
import { loadAdvancementRequests, loadLedger, notifyAdvancement, updateLedger, type OpenLedger } from '../../../lib/campaign/advancementStore';
import type { CampaignCharacterRules } from '../../../lib/campaign/rules';
import { levelForXp, xpForLevel } from '../../../lib/rules/srd521/advancement';
import { useRealtime } from '../../../lib/realtime/useRealtime';
import { formatMessage } from '../../../lib/ui/format';
import { showToast } from '../../../lib/ui/toast';
import type { PartyData } from '../workspace/CampaignParties';

/** A complete character of the campaign as player management shows it */
export interface AdvancementCharacter {
  id: string;
  name: string;
  ownerId: string;
  ownerName: string;
  /** Level of the sheet */
  level: number | null;
}

interface AdvancementManagerProps {
  campaignId: string;
  identity: Identity;
  rules: CampaignCharacterRules;
  characters: AdvancementCharacter[];
  parties: PartyData;
  /** Display names of the campaign's members by user id */
  memberNames: ReadonlyMap<string, string>;
  dictionary: TranslationDictionary;
  lang: Locale;
}

const LIVE_TABLES = ['campaign_content', 'campaign_messages'] as const;
const LOG_SHOWN = 10;

export default function AdvancementManager({ campaignId, identity, rules, characters, parties, memberNames, dictionary, lang }: AdvancementManagerProps) {
  const t = dictionary.advancement;
  const isXp = rules.advancement === 'xp';
  const [ledger, setLedger] = useState<OpenLedger | null>(null);
  const [requests, setRequests] = useState<OpenRequest[]>([]);
  const [failed, setFailed] = useState(false);
  const [run, setRun] = useState(0);
  const [selected, setSelected] = useState<string[]>([]);
  const [amount, setAmount] = useState<number | null>(isXp ? 100 : null);
  const [level, setLevel] = useState(2);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const folding = useRef(false);
  useRealtime(campaignId, LIVE_TABLES, () => setRun((count) => count + 1), { throttleMs: 1500 });

  // Before its first entry a character stands at the threshold of its level (plan section 12.1)
  const levels = new Map(characters.map((character) => [character.id, character.level ?? 1]));
  const startXp = (id: string) => xpForLevel(levels.get(id) ?? 1);
  const owners = new Map(characters.map((character) => [character.id, character.ownerId]));
  const nameOf = (id: string) => characters.find((character) => character.id === id)?.name ?? t.unknownCharacter;

  useEffect(() => {
    let active = true;
    (async () => {
      const keys = await ensureCampaignKeys(campaignId, identity);
      const [loaded, entries] = await Promise.all([loadLedger(campaignId, keys, identity), loadAdvancementRequests(campaignId, keys)]);
      return { loaded, entries };
    })()
      .then(({ loaded, entries }) => {
        if (!active) return;
        setLedger(loaded);
        setRequests(entries);
        setFailed(false);
      })
      .catch((err) => {
        console.error('[advancement] Loading failed:', err);
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [campaignId, identity, run]);

  const save = useCallback(
    async (change: Parameters<typeof updateLedger>[4]) => {
      if (!ledger) return false;
      const keys = await ensureCampaignKeys(campaignId, identity);
      setLedger(await updateLedger(campaignId, keys, identity, ledger, change));
      return true;
    },
    [campaignId, identity, ledger],
  );

  const open = ledger && !ledger.unreadable ? openRequests(ledger.ledger, requests, owners) : [];
  const trusted = isXp && rules.playerAdvancement === 'trusted';

  // Players' own XP entries ('trusted') already count; DM clients fold them into the ledger.
  useEffect(() => {
    if (!trusted || folding.current || !ledger || ledger.unreadable) return;
    const fold = open.filter((entry) => entry.request.kind === 'xp');
    if (fold.length === 0) return;
    folding.current = true;
    const at = new Date().toISOString();
    save((current) => fold.reduce((next, entry) => addLedgerEntry(next, entryForRequest(entry, uuidV7(), at), startXp), current))
      .catch((err) => console.error('[advancement] Folding players entries failed:', err))
      .finally(() => (folding.current = false));
  });

  if (failed) return <Alert tone="danger">{t.loadFailed}</Alert>;
  if (!ledger) return null;
  if (ledger.unreadable) return <Alert tone="warning">{t.unreadable}</Alert>;

  const toggle = (id: string, on: boolean) => setSelected((current) => (on ? [...new Set([...current, id])] : current.filter((entry) => entry !== id)));
  const selectGroup = (ids: readonly string[]) => setSelected([...new Set(ids)]);

  const award = async () => {
    setError(null);
    if (selected.length === 0) return setError(t.chooseRecipients);
    if (isXp && (amount === null || amount === 0)) return;
    const entry: LedgerEntry = {
      id: uuidV7(),
      at: new Date().toISOString(),
      by: identity.userId,
      kind: isXp ? 'xp' : 'level',
      characters: selected,
      amount: isXp ? (amount as number) : level,
      reason: reason.trim(),
    };
    setBusy(true);
    try {
      await save((current) => addLedgerEntry(current, entry, startXp));
      // Corrections downward go without a notification
      if (entry.amount > 0) void notifyAdvancement(campaignId, isXp ? 'xp_awarded' : 'level_granted', entry.characters);
      setReason('');
      setSelected([]);
      showToast(t.awarded);
    } catch (err) {
      console.error('[advancement] Saving failed:', err);
      setError(t.awardFailed);
    } finally {
      setBusy(false);
    }
  };

  const answer = async (request: OpenRequest, accepted: boolean) => {
    setBusy(true);
    try {
      await save((current) => (accepted ? addLedgerEntry(current, entryForRequest(request, uuidV7(), new Date().toISOString()), startXp) : rejectRequest(current, request.id)));
      if (accepted) void notifyAdvancement(campaignId, request.request.kind === 'xp' ? 'xp_awarded' : 'level_granted', [request.request.characterId]);
    } catch (err) {
      console.error('[advancement] Answering failed:', err);
      showToast(t.awardFailed, 'danger');
    } finally {
      setBusy(false);
    }
  };

  const date = new Intl.DateTimeFormat(lang, { dateStyle: 'short', timeStyle: 'short' });
  const playerName = (userId: string) => memberNames.get(userId) || t.none;
  const standing = (id: string) => ledger.ledger.characters[id] ?? { xp: startXp(id), level: null };
  const log = [...ledger.ledger.log].reverse().slice(0, LOG_SHOWN);

  return (
    <div className="space-y-5">
      <p className="text-xs text-fg-muted max-w-3xl">{isXp ? t.introXp : t.introMilestone}</p>
      {characters.length === 0 ? (
        <p className="text-sm text-fg-muted">{t.noCharacters}</p>
      ) : (
        <>
          <table className="w-full text-xs">
            <thead>
              <tr className="text-left text-fg-muted">
                <th className="font-medium py-1">{t.tableCharacter}</th>
                {isXp ? <th className="font-medium py-1">{t.tableXp}</th> : null}
                <th className="font-medium py-1">{isXp ? t.tableEarned : t.tableGranted}</th>
                <th className="font-medium py-1">{t.tableSheet}</th>
              </tr>
            </thead>
            <tbody>
              {characters.map((character) => {
                const { xp, level: granted } = standing(character.id);
                const reached = isXp ? levelForXp(xp) : granted;
                return (
                  <tr key={character.id} className="border-t border-line-subtle">
                    <td className="py-1.5 pr-2 text-fg">
                      {character.name}
                      <span className="block text-2xs text-fg-muted">{character.ownerName}</span>
                    </td>
                    {isXp ? <td className="py-1.5 pr-2 text-fg-secondary">{xp.toLocaleString(lang)}</td> : null}
                    <td className="py-1.5 pr-2 text-fg-secondary">{reached ? formatMessage(t.levelValue, { level: reached }) : t.none}</td>
                    <td className="py-1.5 text-fg-secondary">{character.level ? formatMessage(t.levelValue, { level: character.level }) : t.none}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>

          {/* XP are awarded in the distribution; levels (milestones) here */}
          {!isXp && (
          <section className="space-y-3 rounded-xl border border-line-subtle bg-surface-sunken/40 p-4" aria-label={t.grantLevel}>
            <fieldset className="space-y-2">
              <legend className="text-sm font-semibold text-fg">{t.recipients}</legend>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="ghost" onClick={() => selectGroup(characters.map((character) => character.id))}>
                  {t.selectAll}
                </Button>
                {parties.parties.map((party) => {
                  const members = membersOf(party.id, parties.memberships);
                  const ids = characters.filter((character) => members.has(character.id)).map((character) => character.id);
                  if (ids.length === 0) return null;
                  return (
                    <Button key={party.id} size="sm" variant="ghost" onClick={() => selectGroup(ids)}>
                      {formatMessage(t.selectParty, { party: parties.nameOf(party.name) })}
                    </Button>
                  );
                })}
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                {characters.map((character) => (
                  <Checkbox
                    key={character.id}
                    checked={selected.includes(character.id)}
                    onChange={(on) => toggle(character.id, on)}
                    label={character.name}
                    description={character.ownerName}
                  />
                ))}
              </div>
            </fieldset>
            <div className="flex flex-wrap items-start gap-4">
              {isXp ? (
                <NumberField
                  label={t.amountXp}
                  value={amount}
                  onChange={setAmount}
                  min={-ADVANCEMENT_LIMITS.xp}
                  max={ADVANCEMENT_LIMITS.xp}
                  hint={t.amountXpHint}
                  className="w-48"
                />
              ) : (
                <div className="space-y-1.5">
                  <span className="block text-sm font-medium text-fg">{t.level}</span>
                  <NumberStepper value={level} min={1} max={20} onChange={setLevel} label={t.level} decreaseLabel={`${t.level} -1`} increaseLabel={`${t.level} +1`} />
                </div>
              )}
              <TextField label={t.reason} value={reason} onChange={setReason} maxLength={ADVANCEMENT_LIMITS.reason} className="flex-1 min-w-[12rem]" />
            </div>
            {error && <Alert tone="warning">{error}</Alert>}
            <Button variant="primary" size="sm" icon="level-up" busy={busy} disabled={busy} onClick={() => void award()}>
              {isXp ? t.awardXp : t.grantLevel}
            </Button>
          </section>
          )}
        </>
      )}

      {open.length > 0 && !trusted && (
        <section className="space-y-2" aria-label={t.requestsHeading}>
          <h3 className="text-sm font-semibold text-fg">{t.requestsHeading}</h3>
          <ul className="space-y-2">
            {open.map((entry) => (
              <li key={entry.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line-subtle bg-surface px-3 py-2">
                <div className="min-w-0">
                  <p className="text-sm text-fg">
                    {formatMessage(entry.request.kind === 'xp' ? t.requestXp : t.requestLevel, {
                      player: playerName(entry.senderId),
                      amount: entry.request.amount.toLocaleString(lang),
                      level: entry.request.amount,
                      character: nameOf(entry.request.characterId),
                    })}
                  </p>
                  {entry.request.reason && <p className="text-2xs text-fg-muted">{entry.request.reason}</p>}
                </div>
                <div className="flex gap-2">
                  <Button size="sm" variant="primary" disabled={busy} onClick={() => void answer(entry, true)}>
                    {t.accept}
                  </Button>
                  <Button size="sm" variant="ghost" disabled={busy} onClick={() => void answer(entry, false)}>
                    {t.reject}
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {log.length > 0 && (
        <section className="space-y-2" aria-label={t.logHeading}>
          <h3 className="text-sm font-semibold text-fg">{t.logHeading}</h3>
          <ul className="divide-y divide-line-subtle text-xs">
            {log.map((entry) => (
              <li key={entry.id} className="py-1.5">
                <p className="text-fg">
                  {formatMessage(entry.kind === 'xp' ? t.logXp : t.logLevel, {
                    amount: entry.amount.toLocaleString(lang),
                    level: entry.amount,
                    characters: entry.characters.map(nameOf).join(', '),
                  })}
                  {entry.reason && <span className="text-fg-muted"> · {entry.reason}</span>}
                </p>
                <p className="text-2xs text-fg-muted">{formatMessage(t.logBy, { name: playerName(entry.by), date: date.format(new Date(entry.at)) })}</p>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
