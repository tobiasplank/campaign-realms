/**
 * Own colors of the theme (redesign, stage 4): ground, buttons and accent,
 * each from eight tones or a tone of one's own, beside previews by night and
 * by day. Nothing changes until "Apply"; every tone stays readable, because
 * the rest is computed from the three (src/lib/themeColors.ts).
 */
import '../../styles/settings-look.css';
import { useEffect, useId, useState, type CSSProperties } from 'react';
import Button from '../base/Button';
import Icon from '../base/Icon';
import SegmentedControl from '../base/SegmentedControl';
import TextField from '../base/TextField';
import ColorPreview from './ColorPreview';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/base';
import '../../i18n/parts/settings';
import { DEFAULT_APPEARANCE, THEME_OPTIONS, type AppearanceSettings } from '../../lib/appearance';
import { ownAdjusted, parseHexColor, type ThemeMode } from '../../lib/themeColors';
import { appearanceStore, currentAppearance } from '../../lib/ui/appearanceStore';
import { chooseByArrow } from '../../lib/ui/choice-group';
import { formatMessage } from '../../lib/ui/format';
import { OWN_PARTS, OWN_SWATCHES, startingColors, type OwnPart } from '../../lib/ui/ownSwatches';
import { queueToast, showToast } from '../../lib/ui/toast';

const APPEARANCE_PATH = '/settings/appearance';
const toned = (color: string) => ({ '--tone': color }) as CSSProperties;

export default function ColorMixer({ lang, appearance }: { lang: Locale; appearance: AppearanceSettings }) {
  const { settings } = getTranslations(lang);
  const t = settings.colors;
  const [own, setOwn] = useState(() => startingColors(appearance));
  const [theme, setTheme] = useState(appearance.theme);
  const [mode, setMode] = useState<ThemeMode>('dark');
  const [open, setOpen] = useState<OwnPart>('ground');
  const [saving, setSaving] = useState(false);
  const [store] = useState(() => appearanceStore(() => showToast(settings.appearance.syncFailed, 'danger')));

  useEffect(() => {
    // This browser may know better than the server what holds
    const current = currentAppearance();
    setOwn(startingColors(current));
    setTheme(current.theme);
    setMode(document.documentElement.dataset.mode === 'light' ? 'light' : 'dark');
  }, []);

  const adjusted = ownAdjusted(own);
  // From own colors the way back is the theme everyone starts with
  const former = theme === 'own' ? DEFAULT_APPEARANCE.theme : theme;
  const formerName = THEME_OPTIONS.find((option) => option.id === former)?.i18nKey;

  const apply = async () => {
    setSaving(true);
    store.apply({ ownBase: own.ground, ownMain: own.main, ownAccent: own.accent, theme: 'own' });
    setTheme('own');
    showToast(t.saved);
    await store.settle();
    setSaving(false);
  };
  const goBack = async () => {
    if (theme === 'own') {
      store.apply({ theme: former });
      if (formerName) queueToast(formatMessage(settings.appearance.themeChanged, { theme: settings.appearance[formerName] }));
      await store.settle();
    }
    window.location.assign(APPEARANCE_PATH);
  };

  return (
    <div className="realm-mixer">
      <div className="space-y-7 max-[50rem]:space-y-4">
        {OWN_PARTS.map((part, index) => (
          <ColorGroup
            key={part}
            lang={lang}
            part={part}
            index={index + 1}
            color={own[part]}
            open={open === part}
            onOpen={() => setOpen(part)}
            onChange={(color) => setOwn((before) => ({ ...before, [part]: color }))}
            hint={part === 'main' && adjusted.main ? t.darker : part === 'accent' && adjusted.accent ? t.lighter : null}
          />
        ))}
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 max-[50rem]:flex-col max-[50rem]:items-stretch max-[50rem]:pt-3">
          <Button variant="primary" size="lg" disabled={saving} onClick={() => void apply()}>
            {t.apply}
          </Button>
          <Button variant="ghost" onClick={() => void goBack()}>
            {formatMessage(t.back, { theme: formerName ? settings.appearance[formerName] : '' })}
          </Button>
        </div>
      </div>
      <div className="realm-mixer__previews">
        <ColorPreview lang={lang} own={own} mode="dark" shownNarrow={mode === 'dark'} />
        <ColorPreview lang={lang} own={own} mode="light" shownNarrow={mode === 'light'} />
        <SegmentedControl
          className="realm-mixer__narrow"
          label={t.preview}
          value={mode}
          onChange={setMode}
          options={[
            { value: 'dark', label: settings.appearance.colorModeDark },
            { value: 'light', label: settings.appearance.colorModeLight },
          ]}
        />
      </div>
    </div>
  );
}

interface ColorGroupProps {
  lang: Locale;
  part: OwnPart;
  index: number;
  color: string;
  /** Phones show one group at a time */
  open: boolean;
  onOpen: () => void;
  onChange: (color: string) => void;
  hint: string | null;
}

function ColorGroup({ lang, part, index, color, open, onOpen, onChange, hint }: ColorGroupProps) {
  const t = getTranslations(lang).settings.colors;
  const names: Record<string, string> = { ground: t.grounds, main: t.mains, accent: t.accents }[part];
  const id = useId();
  const isOwn = !OWN_SWATCHES[part].some(([, value]) => value === color);
  const [typed, setTyped] = useState<string | null>(isOwn ? color : null);
  const wrong = typed !== null && typed.trim() !== '' && !parseHexColor(typed);
  const type = (value: string) => {
    setTyped(value);
    const parsed = parseHexColor(value);
    if (parsed) onChange(parsed);
  };
  const pick = (value: string) => {
    if (typed !== null) setTyped(value);
    onChange(value);
  };
  return (
    <section aria-labelledby={id}>
      {!open && (
        <button type="button" className="realm-mixer__title realm-mixer__fold realm-mixer__narrow realm-surface" aria-expanded={false} onClick={onOpen}>
          <span className="realm-mixer__number">{index}</span>
          <span className="min-w-0 flex-1">
            <strong>{t[part]}</strong>
            <small>{t[`${part}Hint`]}</small>
          </span>
          <span className="realm-mixer__stroke" style={toned(color)} />
          <Icon name="chevron-down" />
        </button>
      )}
      <div className={open ? undefined : 'realm-mixer__open-only'}>
        <h3 id={id} className="realm-mixer__title">
          <span className="realm-mixer__number">{index}</span>
          <strong>{t[part]}</strong>
          <small>{t[`${part}Hint`]}</small>
        </h3>
        <div className="realm-mixer__swatches" role="radiogroup" aria-labelledby={id}>
          {OWN_SWATCHES[part].map(([name, value]) => (
            <button key={name} type="button" role="radio" className="realm-mixer__swatch" aria-checked={value === color} aria-label={names[name]} title={names[name]} onClick={() => pick(value)} onKeyDown={chooseByArrow}>
              <span className="realm-mixer__stroke" style={toned(value)} />
            </button>
          ))}
        </div>
        <div className="flex justify-end">
          <Button variant="ghost" size="sm" icon="pencil" aria-expanded={typed !== null} onClick={() => setTyped(typed === null ? color : null)}>
            {formatMessage(t.exactOf, { color })}
          </Button>
        </div>
        {typed !== null && (
          <div className="flex items-start gap-3">
            <TextField className="min-w-0 flex-1" label={formatMessage(t.exactLabel, { part: t[part] })} value={typed} onChange={type} maxLength={7} autoComplete="off" hint={t.exactHint} error={wrong ? t.exactHint : null} />
            <span className="realm-mixer__own" data-chosen={isOwn || undefined}>
              <input type="color" className="realm-mixer__pick" aria-label={t.exactPick} title={t.exactPick} value={color} onChange={(event) => type(event.target.value)} />
            </span>
          </div>
        )}
        {hint && (
          <p className="mt-1 flex items-start gap-2 text-xs text-fg-secondary" role="status">
            <Icon name="info" className="mt-0.5 shrink-0 text-accent" />
            {hint}
          </p>
        )}
      </div>
    </section>
  );
}
