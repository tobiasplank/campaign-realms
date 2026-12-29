/**
 * The open points of a character on its page in the campaign, for DM roles
 * (change entry 20261228-background-increases): what is the matter, and a
 * button that allows it as it stands. What is allowed stands below and can be
 * taken back. Missing choices can't be allowed, they are made on the sheet.
 */
import { useState } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import Icon from '../base/Icon';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/takeover';
import { describeProblem } from '../campaign/players/problemText';
import { AllowanceError } from '../../lib/characters/allowanceStore';
import type { ResolvedBuild } from '../../lib/rules/srd521/choices';
import type { Problem } from '../../lib/rules/srd521/problems';
import type { Issue } from '../../lib/rules/srd521/types';
import { formatMessage } from '../../lib/ui/format';
import type { RulesLabels } from './labels';

interface RulePointsProps {
  points: readonly Problem[];
  allowed: readonly Problem[];
  /** The whole check */
  issues: readonly Issue[];
  resolved: ResolvedBuild;
  /** What is allowed could not be loaded, or nobody can read it any more */
  unknown: 'unread' | 'damaged' | null;
  characterName: string;
  playerName: string;
  labels: RulesLabels;
  dictionary: TranslationDictionary;
  lang: string;
  onChange: (point: Problem, on: boolean) => Promise<void>;
}

const keyOf = ({ issue }: Problem): string => `${issue.code}|${issue.path ?? ''}`;

export default function RulePoints({ points, allowed, issues, resolved, unknown, characterName, playerName, labels, dictionary, lang, onChange }: RulePointsProps) {
  const t = dictionary.takeover.card;
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (points.length === 0 && allowed.length === 0) return null;

  const about = (point: Problem) => describeProblem(point.issue, issues, resolved, labels, dictionary, lang, { kind: 'dm', name: characterName });
  const change = async (point: Problem, on: boolean) => {
    setBusy(keyOf(point));
    setError(null);
    try {
      await onChange(point, on);
    } catch (err) {
      console.error('[characters] Changing what is allowed on the sheet failed:', err);
      const code = err instanceof AllowanceError ? err.code : null;
      setError(code === 'no-keys' ? formatMessage(t.allowNoKeys, { player: playerName }) : code === 'locked' ? t.allowedUnknown : t.allowFailed);
    } finally {
      setBusy(null);
    }
  };
  const row = (point: Problem, on: boolean) => {
    const { title, headline, text, keepable } = about(point);
    const key = keyOf(point);
    return (
      <li key={key} className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 py-3 first:pt-0 last:pb-0">
        <div className="flex min-w-0 flex-1 basis-60 gap-2">
          <Icon name={on ? 'check-circle' : 'alert-circle'} className={`mt-0.5 shrink-0 ${on ? 'text-success' : 'text-warning'}`} />
          <div className="min-w-0 space-y-0.5">
            <p className="text-sm font-semibold text-fg">{on ? title : headline}</p>
            <p className="text-xs text-fg-secondary">{text}</p>
          </div>
        </div>
        {(on || keepable) && (
          <Button variant="secondary" size="sm" icon={on ? 'close' : 'check'} busy={busy === key} disabled={busy !== null} aria-label={formatMessage(on ? t.disallowLabel : t.allowLabel, { point: title })} onClick={() => void change(point, !on)}>
            {on ? t.disallow : t.allow}
          </Button>
        )}
      </li>
    );
  };

  return (
    <div className="space-y-4">
      {points.length > 0 && unknown && <Alert tone="warning">{unknown === 'damaged' ? t.allowedDamaged : t.allowedUnknown}</Alert>}
      {points.length > 0 && <ul className="divide-y divide-line-subtle">{points.map((point) => row(point, false))}</ul>}
      {points.some((point) => about(point).keepable) && <p className="text-xs text-fg-muted">{formatMessage(t.hint, { player: playerName })}</p>}
      {error && <Alert tone="danger">{error}</Alert>}
      {allowed.length > 0 && (
        <section className="space-y-2 border-t border-line-subtle pt-4">
          <h3 className="text-sm font-semibold text-fg">{t.allowed}</h3>
          <ul className="divide-y divide-line-subtle">{allowed.map((point) => row(point, true))}</ul>
          <p className="text-xs text-fg-muted">{t.allowedText}</p>
        </section>
      )}
    </div>
  );
}
