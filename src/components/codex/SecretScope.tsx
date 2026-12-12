/**
 * Who knows of a relation or sees an image (phase P4): everyone who reads
 * the entry, DM roles only, or chosen parties and characters. Images may
 * show a veil to everyone else.
 */
import { useState } from 'react';
import SelectField from '../base/SelectField';
import TextField from '../base/TextField';
import Toggle from '../base/Toggle';
import { VEIL_HINT_MAX, type WikiVeil } from '../../lib/wiki/doc';
import AudiencePicker, { type AudienceOptions } from './AudiencePicker';
import type { CodexLabels } from './shared';

type Scope = 'everyone' | 'gm' | 'chosen';

interface SecretScopeProps {
  label: string;
  /** Audience key, or undefined for everyone who reads the entry */
  audience: string | undefined;
  veil?: WikiVeil;
  /** Text on the veil (tip or riddle) */
  hint?: string;
  onChange: (audience: string | undefined, veil: WikiVeil, hint?: string) => void;
  options: AudienceOptions;
  t: Pick<CodexLabels, 'audience' | 'secrets'>;
  /** Offer a veil for everyone else (images) */
  allowVeil?: boolean;
}

export default function SecretScope({ label, audience, veil = 'hidden', hint, onChange, options, t, allowVeil = false }: SecretScopeProps) {
  const [choosing, setChoosing] = useState(false);
  const scope: Scope = !audience ? 'everyone' : audience === 'gm' && !choosing ? 'gm' : 'chosen';
  const scopes = [
    { value: 'everyone' as const, label: t.secrets.everyone },
    { value: 'gm' as const, label: t.secrets.dmOnly },
    { value: 'chosen' as const, label: t.secrets.chosen },
  ];
  const pick = (next: Scope) => {
    setChoosing(next === 'chosen');
    onChange(next === 'everyone' ? undefined : next === 'gm' ? 'gm' : (audience ?? 'gm'), veil, hint);
  };
  return (
    <div className="space-y-3">
      <SelectField label={label} value={scope} options={scopes} onChange={pick} />
      {scope === 'chosen' && <AudiencePicker value={audience ?? 'gm'} onChange={(key) => onChange(key, veil, hint)} options={options} t={t.audience} />}
      {allowVeil && audience && (
        <Toggle checked={veil === 'veiled'} onChange={(on) => onChange(audience, on ? 'veiled' : 'hidden', hint)} label={t.secrets.veiled} description={veil === 'veiled' ? t.secrets.veiledHint : t.secrets.hiddenHint} />
      )}
      {allowVeil && audience && veil === 'veiled' && (
        <TextField label={t.secrets.veilText} value={hint ?? ''} onChange={(text) => onChange(audience, veil, text)} maxLength={VEIL_HINT_MAX} hint={t.secrets.veilTextHint} />
      )}
    </div>
  );
}
