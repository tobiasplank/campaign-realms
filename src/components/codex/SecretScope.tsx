/**
 * Who knows of a relation or sees an image (phase P4): everyone who reads
 * the entry, DM roles only, or chosen parties and characters. Images may
 * show a veil to everyone else.
 */
import { useState } from 'react';
import SelectField from '../base/SelectField';
import Toggle from '../base/Toggle';
import type { WikiVeil } from '../../lib/wiki/doc';
import AudiencePicker, { type AudienceOptions } from './AudiencePicker';
import type { CodexLabels } from './shared';

type Scope = 'everyone' | 'gm' | 'chosen';

interface SecretScopeProps {
  label: string;
  /** Audience key, or undefined for everyone who reads the entry */
  audience: string | undefined;
  veil?: WikiVeil;
  onChange: (audience: string | undefined, veil: WikiVeil) => void;
  options: AudienceOptions;
  t: Pick<CodexLabels, 'audience' | 'secrets'>;
  /** Offer a veil for everyone else (images) */
  allowVeil?: boolean;
}

export default function SecretScope({ label, audience, veil = 'hidden', onChange, options, t, allowVeil = false }: SecretScopeProps) {
  const [choosing, setChoosing] = useState(false);
  const scope: Scope = !audience ? 'everyone' : audience === 'gm' && !choosing ? 'gm' : 'chosen';
  const scopes = [
    { value: 'everyone' as const, label: t.secrets.everyone },
    { value: 'gm' as const, label: t.secrets.dmOnly },
    { value: 'chosen' as const, label: t.secrets.chosen },
  ];
  const pick = (next: Scope) => {
    setChoosing(next === 'chosen');
    onChange(next === 'everyone' ? undefined : next === 'gm' ? 'gm' : (audience ?? 'gm'), veil);
  };
  return (
    <div className="space-y-3">
      <SelectField label={label} value={scope} options={scopes} onChange={pick} />
      {scope === 'chosen' && <AudiencePicker value={audience ?? 'gm'} onChange={(key) => onChange(key, veil)} options={options} t={t.audience} />}
      {allowVeil && audience && (
        <Toggle checked={veil === 'veiled'} onChange={(on) => onChange(audience, on ? 'veiled' : 'hidden')} label={t.secrets.veiled} description={veil === 'veiled' ? t.secrets.veiledHint : t.secrets.hiddenHint} />
      )}
    </div>
  );
}
