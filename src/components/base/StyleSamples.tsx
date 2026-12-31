/**
 * The interactive building blocks on /dev/styleguide (development only), with
 * fixed German samples. The page shows how a view puts them together.
 */
import { useState } from 'react';
import Alert from './Alert';
import Button from './Button';
import Checkbox from './Checkbox';
import ConfirmBar from './ConfirmBar';
import ConfirmDialog from './ConfirmDialog';
import Dialog from './Dialog';
import EmptyArt from './EmptyArt';
import NumberStepper from './NumberStepper';
import OptionCard from './OptionCard';
import OrnamentRule from './OrnamentRule';
import { LoadingNote, PlaceholderRows } from './Placeholder';
import PictureRow from './PictureRow';
import SearchField from './SearchField';
import SegmentedControl from './SegmentedControl';
import SelectField from './SelectField';
import StepSlider from './StepSlider';
import Tabs, { tabPanelProps } from './Tabs';
import Tag from './Tag';
import TextField from './TextField';
import Toggle from './Toggle';

const S = {
  buttons: 'Knöpfe',
  create: 'Quest anlegen',
  later: 'Später',
  copy: 'Text kopieren',
  remove: 'Löschen',
  busy: 'Speichert',
  tabsLabel: 'Bereiche',
  filterLabel: 'Filter',
  fields: 'Felder',
  title: 'Titel',
  titleValue: 'Der Schmuggler im Hafen',
  text: 'Beschreibung',
  textValue: 'Jemand bringt nachts Kisten an Land. Die Wärterin hat Lichter gesehen.',
  wrong: 'Der Titel fehlt.',
  place: 'Ort',
  search: 'Suchen',
  searchHint: 'Titel, Ziel, Person',
  clear: 'Leeren',
  count: 'Anzahl',
  less: 'Weniger',
  more: 'Mehr',
  choice: 'Auswahl',
  both: 'Beide behalten',
  bothText: 'Dein Text kommt unter den von Ylva',
  mine: 'Meine Fassung nehmen',
  mineText: 'Ylvas Fassung wird ersetzt',
  goals: 'Ziele der Quest',
  goal1: 'Die Wärterin finden',
  goal2: 'Lampenöl besorgen',
  goalHint: 'Gibt es im Laden am Hafen.',
  show: 'Für Spieler sichtbar',
  states: 'Zustände',
  patterns: 'Muster: lädt, leer, Fehler, Rückfrage',
  loading: 'Quests werden geladen',
  emptyTitle: 'Noch keine Quest',
  emptyText: 'Schreib auf, was die Gruppe vorhat. Spieler sehen eine Quest erst, wenn du sie zeigst.',
  first: 'Erste Quest anlegen',
  noneTitle: 'Nichts gefunden',
  noneText: 'Unter „Offen“ passt nichts zu „Drachenhort“.',
  reset: 'Suche und Filter zurücksetzen',
  errorTitle: 'Die Quests sind nicht angekommen',
  errorText: 'Der Server hat nicht geantwortet. Dadurch wurde nichts gelöscht.',
  retry: 'Erneut versuchen',
  reload: 'Seite neu laden',
  report: 'Fehler melden',
  keyTitle: 'Du wartest auf den Schlüssel',
  keyText: 'Er kommt von selbst, sobald ein Mitglied, das ihn hat, die Kampagne öffnet.',
  saved: 'Gespeichert.',
  failed: 'Das Bild ist zu groß. Höchstens 5 MB.',
  open: 'Fenster öffnen',
  ask: 'Rückfrage öffnen',
  dialog: 'Ziel bearbeiten',
  save: 'Speichern',
  cancel: 'Abbrechen',
  close: 'Schließen',
  deleteTitle: 'Quest löschen?',
  deleteText: '„Das erloschene Leuchtfeuer“ verschwindet für alle, samt den vier Zielen und der Notiz.',
  stays: 'Es bleibt',
  staysText: 'Verknüpfte Personen, Orte und Karten',
  final: 'Nicht rückgängig zu machen',
  finalText: 'Lieber abschließen? Dann bleibt sie lesbar.',
  keep: 'Behalten',
  deleteFinal: 'Endgültig löschen',
  rowAsk: 'Ziel „Lampenöl besorgen“ entfernen?',
  long: 'Schaden würfeln (1W8 + 1W6 + 4)',
  kinds: 'Was möchtest du tun?',
  rows: 'Zeilen mit Bild',
  menu: 'Mehr',
  day: 'Donnerstag, 18. Dezember',
  waiting: 'Wartet auf Freigabe',
  current: 'Aktuell',
  draft: 'Entwurf',
  done: 'Erledigt',
  overdue: 'Überfällig',
} as const;

const TABS = [
  { id: 'open', label: 'Offen', count: 3 },
  { id: 'done', label: 'Beendet' },
  { id: 'all', label: 'Alle' },
] as const;
const KINDS = [
  { id: 'attack', label: 'Angriff', icon: 'swords' },
  { id: 'actions', label: 'Aktionen', icon: 'zap' },
  { id: 'checks', label: 'Checks', icon: 'dices' },
] as const;
const ORDER = [
  { name: 'Edda', detail: 'RK 16, konzentriert', at: 17 },
  { name: 'Räuber 1', detail: 'RK 12, verlangsamt', at: 15 },
  { name: 'Bero', detail: 'RK 14', at: 14 },
];
const FILTERS = [
  { value: 'all', label: 'Alle' },
  { value: 'mine', label: 'Meine' },
];
const PLACES = [
  { value: 'harbor', label: 'Hafen' },
  { value: 'tower', label: 'Leuchtturm' },
];

export default function StyleSamples() {
  const [tab, setTab] = useState<(typeof TABS)[number]['id']>('open');
  const [kind, setKind] = useState<(typeof KINDS)[number]['id']>('attack');
  const [filter, setFilter] = useState('all');
  const [title, setTitle] = useState<string>(S.titleValue);
  const [text, setText] = useState<string>(S.textValue);
  const [place, setPlace] = useState('harbor');
  const [query, setQuery] = useState('');
  const [count, setCount] = useState(3);
  const [version, setVersion] = useState('both');
  const [many, setMany] = useState<readonly string[]>([S.goal1]);
  const [found, setFound] = useState(true);
  const [oil, setOil] = useState(false);
  const [size, setSize] = useState(3);
  const [shown, setShown] = useState(true);
  const [dialog, setDialog] = useState<'edit' | 'delete' | null>(null);
  const close = () => setDialog(null);

  return (
    <div className="space-y-12">
      <section className="space-y-4">
        <h2 className="text-3xl font-medium">{S.buttons}</h2>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-4">
          <Button variant="primary" icon="plus">{S.create}</Button>
          <Button>{S.later}</Button>
          <Button icon="copy">{S.copy}</Button>
          <Button variant="danger">{S.remove}</Button>
          <Button variant="primary" size="sm">{S.create}</Button>
          <Button variant="primary" busy>{S.busy}</Button>
          <Button variant="primary" disabled>{S.create}</Button>
        </div>
        <Tabs tabs={TABS} value={tab} onChange={setTab} label={S.tabsLabel} idPrefix="sg" />
        <div {...tabPanelProps('sg', tab, true)}>
          <SegmentedControl options={FILTERS} value={filter} onChange={setFilter} label={S.filterLabel} />
        </div>
        <div className="grid max-w-3xl gap-8 md:grid-cols-3">
          <StepSlider label={S.long} value={size} max={20} onChange={setSize} />
          <StepSlider label={S.long} value={5} min={2} max={8} onChange={() => undefined} />
          <StepSlider label={S.long} value={0} max={8} onChange={() => undefined} />
        </div>
        <div className="grid max-w-3xl gap-8 md:grid-cols-2">
          <div className="space-y-4">
            <Tabs tabs={KINDS} value={kind} onChange={setKind} label={S.kinds} idPrefix="sk" stacked />
            <Button variant="primary" className="w-full">{S.long}</Button>
          </div>
          <ul aria-label={S.rows} className="realm-surface realm-list-rule realm-picture-rows">
            {ORDER.map(({ name, detail, at }) => (
              <PictureRow key={name} lead={at} picture={<img src="/art/empty-characters-320.webp" alt="" className="realm-picture-rows__picture object-cover" />} name={name} detail={detail} current={at === 15} onOpen={() => undefined} end={<Button size="sm">{S.menu}</Button>} />
            ))}
          </ul>
        </div>
        <Button variant="primary" className="w-full">{S.long}</Button>
      </section>

      <section className="space-y-4">
        <h2 className="text-3xl font-medium">{S.fields}</h2>
        <div className="grid gap-5 md:grid-cols-2">
          <TextField label={S.title} value={title} onChange={setTitle} required error={title ? null : S.wrong} />
          <SelectField label={S.place} value={place} options={PLACES} onChange={setPlace} />
          <TextField label={S.text} value={text} onChange={setText} rows={3} maxLength={400} showCounter />
          <div className="space-y-5">
            <SearchField label={S.search} value={query} onChange={setQuery} placeholder={S.searchHint} clearLabel={S.clear} />
            <NumberStepper value={count} min={0} max={9} onChange={setCount} label={S.count} decreaseLabel={S.less} increaseLabel={S.more} />
          </div>
        </div>
        <div role="group" aria-label={S.goals} className="grid gap-3 md:grid-cols-3">
          {[S.goal1, S.goal2, S.both, S.mine].map((goal, index) => (
            <OptionCard key={goal} role="checkbox" title={goal} icon="scroll-text" badge={index % 2 ? S.draft : S.waiting} description={S.goalHint} checked={many.includes(goal)} onSelect={() => setMany(many.includes(goal) ? many.filter((one) => one !== goal) : [...many, goal])} />
          ))}
        </div>
        <div className="grid gap-5 md:grid-cols-2">
          <div role="radiogroup" aria-label={S.choice} className="space-y-3">
            <OptionCard title={S.both} description={S.bothText} checked={version === 'both'} onSelect={() => setVersion('both')} />
            <OptionCard title={S.mine} description={S.mineText} checked={version === 'mine'} onSelect={() => setVersion('mine')} />
          </div>
          <div className="flex flex-col gap-4">
            <Checkbox checked={found} onChange={setFound} label={S.goal1} />
            <Checkbox checked={oil} onChange={setOil} label={S.goal2} description={S.goalHint} />
            <Toggle checked={shown} onChange={setShown} label={S.show} />
          </div>
        </div>
      </section>

      <section className="space-y-4">
        <h2 className="text-3xl font-medium">{S.states}</h2>
        <div className="flex flex-wrap gap-x-6 gap-y-2">
          <Tag variant="warning">{S.waiting}</Tag>
          <Tag variant="primary">{S.current}</Tag>
          <Tag variant="gold">{S.draft}</Tag>
          <Tag variant="success">{S.done}</Tag>
          <Tag variant="danger">{S.overdue}</Tag>
        </div>
        <OrnamentRule label={S.day} />
        <div className="grid gap-4 md:grid-cols-2">
          <Alert tone="warning" title={S.keyTitle} icon="key">{S.keyText}</Alert>
          <Alert tone="warning" title={S.goal2} icon="trash" action={<Button size="sm">{S.later}</Button>} />
          <Alert tone="success">{S.saved}</Alert>
          <Alert tone="danger">{S.failed}</Alert>
        </div>
        <ConfirmBar confirm={{ key: 'oil', text: S.rowAsk, label: S.remove, run: () => Promise.resolve() }} onClose={close} cancel={S.keep} />
      </section>

      <section className="space-y-8">
        <h2 className="text-3xl font-medium">{S.patterns}</h2>
        <div>
          <div className="realm-surface px-4 py-2"><PlaceholderRows count={3} className="h-14" /></div>
          <LoadingNote>{S.loading}</LoadingNote>
        </div>
        <EmptyArt size="stage" art="empty-quests" title={S.emptyTitle} titleAs="h3" action={<Button variant="primary">{S.first}</Button>}>{S.emptyText}</EmptyArt>
        <EmptyArt size="stage" title={S.noneTitle} titleAs="h3" more={<Button icon="rotate-ccw">{S.reset}</Button>}>{S.noneText}</EmptyArt>
        <EmptyArt size="stage" title={S.errorTitle} titleAs="h3" action={<Button variant="primary">{S.retry}</Button>} more={<><Button icon="rotate-ccw">{S.reload}</Button><Button icon="message-square">{S.report}</Button></>}>{S.errorText}</EmptyArt>
        <div className="flex flex-wrap gap-4">
          <Button onClick={() => setDialog('edit')}>{S.open}</Button>
          <Button onClick={() => setDialog('delete')}>{S.ask}</Button>
        </div>
      </section>

      <Dialog open={dialog === 'edit'} title={S.dialog} onClose={close} closeLabel={S.close} footer={<><Button onClick={close}>{S.cancel}</Button><Button variant="primary" onClick={close}>{S.save}</Button></>}>
        <TextField label={S.title} value={title} onChange={setTitle} />
      </Dialog>
      <ConfirmDialog open={dialog === 'delete'} title={S.deleteTitle} points={[{ icon: 'check', title: S.stays, text: S.staysText }, { icon: 'warning', title: S.final, text: S.finalText }]} keepLabel={S.keep} label={S.deleteFinal} closeLabel={S.close} onConfirm={close} onClose={close}>
        {S.deleteText}
      </ConfirmDialog>
    </div>
  );
}
