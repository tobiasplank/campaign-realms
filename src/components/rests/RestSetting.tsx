/** How long the group rests: a length, or the time at which it ends (DM roles). */
import { useState } from 'react';
import SegmentedControl from '../base/SegmentedControl';
import { ClockField, DigitField, type DialPart } from '../campaign/workspace/TimeFields';
import type { TranslationDictionary } from '../../i18n/en';
import { DAY_MINUTES } from '../../lib/calendar';
import { minutesUntil } from '../../lib/calendar/time';

interface RestSettingProps {
  /** Minutes since midnight at which it begins */
  from: number;
  minutes: number;
  onChange: (minutes: number) => void;
  t: TranslationDictionary['rests']['setting'];
}

export default function RestSetting({ from, minutes, onChange, t }: RestSettingProps) {
  const [mode, setMode] = useState<'length' | 'until'>('length');
  const [part, setPart] = useState<DialPart>('hour');
  /** The field that is being emptied to type anew */
  const [empty, setEmpty] = useState<'hours' | 'minutes' | null>(null);
  const [hours, rest] = [Math.floor(minutes / 60), minutes % 60];
  const end = (from + minutes) % DAY_MINUTES;
  const type = (field: 'hours' | 'minutes') => (value: number | null) => {
    setEmpty(value === null ? field : null);
    onChange(field === 'hours' ? (value ?? 0) * 60 + rest : hours * 60 + (value ?? 0));
  };
  return (
    <div className="space-y-3">
      <SegmentedControl
        className="w-full [&>*]:flex-1"
        label={t.label}
        options={[
          { value: 'length', label: t.length },
          { value: 'until', label: t.until },
        ]}
        value={mode}
        onChange={setMode}
      />
      {mode === 'length' ? (
        <div className="flex justify-center gap-5">
          <DigitField label={t.hours} value={empty === 'hours' ? null : hours} max={24} onChange={type('hours')} />
          <DigitField label={t.minutes} value={empty === 'minutes' ? null : rest} max={59} onChange={type('minutes')} />
        </div>
      ) : (
        <ClockField hour={Math.floor(end / 60)} minute={end % 60} part={part} onPart={setPart} onChange={(hour, minute) => onChange(minutesUntil(from, hour * 60 + minute))} labels={t} />
      )}
    </div>
  );
}
