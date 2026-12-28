/**
 * Choice of an audience (phase P4): parties and characters. Nothing chosen
 * means DM roles only. Used for secret passages, entries, relations, images
 * and comments.
 */
import Checkbox from '../base/Checkbox';
import { audienceKey, parseAudience } from '../../lib/wiki/audience';
import { playersUnread } from '../../lib/campaign/playersUnread';
import { formatMessage } from '../../lib/ui/format';
import type { CodexLabels } from './shared';

export interface AudienceOption {
  id: string;
  name: string;
}

export interface AudienceOptions {
  parties: AudienceOption[];
  characters: AudienceOption[];
}

interface AudiencePickerProps {
  /** Audience key ('gm' when nothing is chosen) */
  value: string;
  onChange: (key: string) => void;
  options: AudienceOptions;
  t: CodexLabels['audience'];
  /** Replaces the hint below the choice */
  hint?: string;
}

export default function AudiencePicker({ value, onChange, options, t, hint }: AudiencePickerProps) {
  const current = parseAudience(value);
  const set = (field: 'parties' | 'characters', id: string, on: boolean) => {
    const list = on ? [...current[field], id] : current[field].filter((other) => other !== id);
    onChange(audienceKey({ ...current, [field]: list }));
  };
  /** Chosen, but not among the options: they stay chosen, so the choice says so */
  const others = (field: 'parties' | 'characters') => current[field].filter((id) => !options[field].some((option) => option.id === id)).length;
  const group = (field: 'parties' | 'characters', title: string, empty: string) => (
    <fieldset className="space-y-2">
      <legend className="text-xs font-medium text-fg-secondary">{title}</legend>
      {options[field].length === 0 ? (
        <p className="text-2xs text-fg-muted">{empty}</p>
      ) : (
        <div className="grid gap-2 sm:grid-cols-2">
          {options[field].map((option) => (
            <Checkbox key={option.id} label={option.name} checked={current[field].includes(option.id)} onChange={(on) => set(field, option.id, on)} />
          ))}
        </div>
      )}
      {others(field) > 0 && <p className="text-2xs text-fg-secondary">{formatMessage(t.more, { count: others(field) })}</p>}
    </fieldset>
  );
  return (
    <div className="space-y-3">
      {group('parties', t.parties, t.noParties)}
      {group('characters', t.characters, playersUnread() ?? t.noCharacters)}
      <p className="text-2xs text-fg-muted">{hint ?? (value === 'gm' ? t.dmOnlyHint : t.dmAlwaysHint)}</p>
    </div>
  );
}
