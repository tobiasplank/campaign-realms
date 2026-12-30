/** Choosing an object or writing a text to place, and changing one that stands (plan 20261224_plan_map_drawing.md, step 6). */
import { useEffect, useId, useState, type ReactNode } from 'react';
import Button from '../../base/Button';
import SearchField from '../../base/SearchField';
import SegmentedControl from '../../base/SegmentedControl';
import TextField from '../../base/TextField';
import Toggle from '../../base/Toggle';
import { getTranslations, type Locale } from '../../../i18n';
import '../../../i18n/parts/mapDrawing';
import { mapIcon } from '../../../lib/icons/maps';
import type { ToolOptions } from '../../../lib/maps/drawing/hand';
import { AREAS, cellMetres, nameSize } from '../../../lib/maps/drawing/measures';
import { isObjectId, naturalSize, objectOf, OBJECTS } from '../../../lib/maps/drawing/objects';
import { DRAWING_LIMITS, type DrawingPart, type LabelPart } from '../../../lib/maps/drawing/parts';
import type { DrawingSettings } from '../../../lib/maps/drawing/settings';
import { fullTurn, sized, type Thing } from '../../../lib/maps/drawing/shapes';
import Slider from './Slider';
import Switches from './Switches';

/** Percent of the real size */
const SIZES = [25, 50, 75, 90, 100, 110, 125, 150, 175, 200, 250, 300, 400];
const TURNS = Array.from({ length: 24 }, (_, index) => index * 15);

const turnText = (lang: Locale) => (turn: number) => new Intl.NumberFormat(lang, { style: 'unit', unit: 'degree', unitDisplay: 'narrow', maximumFractionDigits: 0 }).format(turn);
const sizeText = (lang: Locale) => (size: number) => new Intl.NumberFormat(lang, { style: 'percent', maximumFractionDigits: 0 }).format(size / 100);

interface ObjectPickerProps {
  lang: Locale;
  value: ToolOptions['object'];
  onChange: (change: Partial<ToolOptions['object']>) => void;
  children: ReactNode;
}

export function ObjectPicker({ lang, value, onChange, children }: ObjectPickerProps) {
  const { panel: t, objects: names } = getTranslations(lang).mapDrawing;
  const chosen = objectOf(value.asset);
  const [use, setUse] = useState<'inside' | 'outside'>(chosen?.use ?? 'inside');
  const [query, setQuery] = useState('');
  const id = useId();
  const wanted = query.trim().toLocaleLowerCase(lang);
  // A search looks through everything
  const found = OBJECTS.map((object, index) => ({ ...object, index })).filter((object) => (wanted ? names[object.id].toLocaleLowerCase(lang).includes(wanted) : object.use === use));
  return (
    <>
      <SearchField label={t.search} hideLabel placeholder={t.search} clearLabel={t.searchClear} value={query} onChange={setQuery} />
      {!wanted && (
        <SegmentedControl
          label={t.where}
          options={[
            { value: 'inside', label: t.inside },
            { value: 'outside', label: t.outside },
          ]}
          value={use}
          onChange={setUse}
        />
      )}
      <div>
        <p id={id} className="sr-only">
          {t.objects}
        </p>
        {found.length === 0 ? (
          <p className="text-sm text-fg-secondary">{t.searchNone}</p>
        ) : (
          <div className="realm-draw-objects" role="group" aria-labelledby={id}>
            {found.map((object) => (
              <button key={object.id} type="button" className={object.id === value.asset ? 'realm-draw-swatch realm-chosen' : 'realm-draw-swatch'} aria-pressed={object.id === value.asset} onClick={() => onChange({ asset: object.id })}>
                {/* All of them stand below each other in one picture */}
                <span className="realm-draw-swatch__picture realm-draw-swatch__picture--object" style={{ backgroundPositionY: `${(object.index / (OBJECTS.length - 1)) * 100}%` }} />
                <span>{names[object.id]}</span>
              </button>
            ))}
          </div>
        )}
      </div>
      <Slider label={t.size} steps={SIZES} value={value.size} text={sizeText(lang)} onChange={(size) => onChange({ size })} />
      {!(chosen?.natural && value.vary) && <Slider label={t.turn} steps={TURNS} value={value.turn} text={turnText(lang)} onChange={(turn) => onChange({ turn })} />}
      <Switches>
        {chosen?.natural && <Toggle label={t.vary} checked={value.vary} onChange={(vary) => onChange({ vary })} />}
        {children}
      </Switches>
    </>
  );
}

interface LabelToolProps {
  lang: Locale;
  value: ToolOptions['label'];
  onChange: (change: Partial<ToolOptions['label']>) => void;
  children: ReactNode;
}

export function LabelTool({ lang, value, onChange, children }: LabelToolProps) {
  const t = getTranslations(lang).mapDrawing.panel;
  return (
    <>
      <TextField label={t.text} hint={t.textHint} value={value.text} maxLength={DRAWING_LIMITS.text} onChange={(text) => onChange({ text })} />
      <Slider label={t.size} steps={SIZES} value={value.size} text={sizeText(lang)} onChange={(size) => onChange({ size })} />
      <Slider label={t.turn} steps={TURNS} value={value.turn} text={turnText(lang)} onChange={(turn) => onChange({ turn })} />
      <Switches>{children}</Switches>
    </>
  );
}

function TextOf({ lang, part, onChange, onTyping }: Pick<ThingFieldsProps, 'lang' | 'onChange' | 'onTyping'> & { part: LabelPart }) {
  const [text, setText] = useState(part.text);
  useEffect(() => setText(part.text), [part.text]);
  // One step for undo, not one for every letter; without a text it stays as it was
  const typed = text.trim() !== '' && text.trim() !== part.text;
  const store = () => (typed ? onChange({ ...part, text }) : setText(part.text));
  useEffect(() => {
    onTyping(typed);
    return () => onTyping(false);
  }, [typed, onTyping]);
  return (
    <div onBlur={store} onKeyDown={(event) => event.key === 'Enter' && store()} role="presentation">
      <TextField label={getTranslations(lang).mapDrawing.panel.text} value={text} maxLength={DRAWING_LIMITS.text} onChange={setText} />
    </div>
  );
}

interface ThingFieldsProps {
  lang: Locale;
  part: Thing;
  others: readonly DrawingPart[];
  settings: DrawingSettings;
  onChange: (part: DrawingPart) => void;
  /** A text is typed that `onChange` doesn't know yet */
  onTyping: (typing: boolean) => void;
  onHide: (on: boolean) => void;
  onCopy: () => void;
  onRemove: () => void;
  children: ReactNode;
}

export function ThingFields({ lang, part, others, settings, onChange, onTyping, onHide, onCopy, onRemove, children }: ThingFieldsProps) {
  const { panel: t, objects: names } = getTranslations(lang).mapDrawing;
  const object = part.kind === 'object' ? objectOf(part.asset) : null;
  /** What counts as 100 percent, in cells; null for an object only a newer version knows */
  const whole = part.kind === 'label' ? nameSize(settings) : object && naturalSize(object, cellMetres(settings.cell ?? AREAS.house.cell)).width;
  const resize = (cells: number) => (part.kind === 'label' ? { ...part, size: cells } : (sized(part, cells) ?? part));
  const orders = others.flatMap((other) => (other.kind === part.kind && other.id !== part.id ? [other.order] : []));
  const [lowest, highest] = [Math.min(...orders, part.order + 1) - 1, Math.max(...orders, part.order - 1) + 1];
  const place = (order: number) => onChange({ ...part, order: Math.max(-DRAWING_LIMITS.order, Math.min(DRAWING_LIMITS.order, order)) });
  const { locked: _locked, ...open } = part;
  const lock = (
    <Button variant="ghost" icon={part.locked ? 'lock-open' : 'lock'} onClick={() => onChange(part.locked ? open : { ...part, locked: true })}>
      {part.locked ? t.unlock : t.lock}
    </Button>
  );
  const secret = <Toggle label={t.secret} description={t.secretPart} checked={part.secret ?? false} onChange={onHide} />;
  const name = part.kind === 'object' && isObjectId(part.asset) && <p className="font-semibold text-fg">{names[part.asset]}</p>;
  if (part.locked) {
    return (
      <>
        {name}
        {part.kind === 'label' && <p className="font-semibold text-fg">{part.text}</p>}
        <p className="text-sm text-fg-secondary">{t.lockedHint}</p>
        <Switches>{secret}</Switches>
        <div>{lock}</div>
      </>
    );
  }
  return (
    <>
      {part.kind === 'label' ? <TextOf lang={lang} part={part} onChange={onChange} onTyping={onTyping} /> : name}
      {whole && <Slider label={t.size} steps={SIZES} value={((part.kind === 'label' ? part.size : part.width) / whole) * 100} text={sizeText(lang)} onChange={(size) => onChange(resize((whole * size) / 100))} />}
      <Slider label={t.turn} steps={TURNS} value={part.turn} text={turnText(lang)} onChange={(turn) => onChange({ ...part, turn: fullTurn(turn) })} />
      <Switches>
        {children}
        {secret}
      </Switches>
      <div className="flex flex-wrap gap-x-3">
        <Button variant="ghost" icon="copy" onClick={onCopy}>
          {t.copy}
        </Button>
        <Button variant="ghost" icon={mapIcon('bring-to-front')} onClick={() => place(highest)}>
          {t.toFront}
        </Button>
        <Button variant="ghost" icon={mapIcon('send-to-back')} onClick={() => place(lowest)}>
          {t.toBack}
        </Button>
        {lock}
        <Button variant="danger" icon="trash" onClick={onRemove}>
          {t.remove}
        </Button>
      </div>
    </>
  );
}
