/**
 * Writing a document (plan 20261221_plan_next_stage/07, phase 2): the paper
 * as it will look beside its fields, on phones above them. DM roles also
 * hide passages, add pictures, make it a puzzle and keep notes; players
 * write plain papers of their own. Pictures are compressed and encrypted in
 * the browser like those of quests.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import Checkbox from '../base/Checkbox';
import Icon from '../base/Icon';
import { later } from '../base/Later';
import SegmentedControl from '../base/SegmentedControl';
import SelectField from '../base/SelectField';
import TextField from '../base/TextField';
import Toggle from '../base/Toggle';
import MentionField from '../mentions/MentionField';
import { useSecretPassages } from '../mentions/SecretPassages';
import { PaperContext } from '../paper/context';
import { PAPERS } from '../paper/papers';
import { DocumentInk, DocumentPlain, KIND_ICONS, PageTurner } from './DocumentPaper';
import { DocumentPassages, type DocumentNames } from './DocumentPassages';
import type { NamedOption } from './useDocuments';
import type { TranslationDictionary } from '../../i18n/en';
import '../../styles/play.css';
import '../../i18n/parts/codex';
import '../../i18n/parts/documents';
import { MAX_PORTRAIT_BYTES, MAX_PORTRAIT_EDGE, uploadPortrait } from '../../lib/characters/client';
import { isWhole, type OpenDocument } from '../../lib/documents';
import { DOCUMENT_HANDS, DOCUMENT_INKS, DOCUMENT_KINDS, DOCUMENT_LIMITS, DOCUMENT_WEARS, SEAL_COLORS, type DocumentTextPayload } from '../../lib/documents/document';
import { fitDraft, signedByMany, textTooLong, type DocumentDraft } from '../../lib/documents/draft';
import { compressImageToWebP } from '../../lib/images/compressor';
import { formatMessage } from '../../lib/ui/format';
import { audienceLabel } from '../../lib/wiki/audience';

const TemplateDialog = later(() => import('./TemplateDialog'));

interface DocumentEditorProps {
  dictionary: TranslationDictionary;
  campaignId: string;
  isDm: boolean;
  draft: DocumentDraft;
  /** The stored document; null for a new one */
  document: OpenDocument | null;
  templates: readonly OpenDocument[];
  folders: readonly string[];
  parties: NamedOption[];
  characters: NamedOption[];
  names: DocumentNames;
  busy: boolean;
  onSave: (draft: DocumentDraft, give: boolean) => void;
  onCancel: () => void;
}

/** Starts again with the template's draft: the fields keep their own state */
export default function DocumentEditor(props: DocumentEditorProps) {
  const [start, setStart] = useState({ draft: props.draft, round: 0 });
  return <Editor key={start.round} {...props} draft={start.draft} onTemplate={(draft) => setStart({ draft, round: start.round + 1 })} />;
}

/** Larger ones are not shown to readers (`loadPortraitUrl`) */
const PICTURE_PRESET = { maxWidth: MAX_PORTRAIT_EDGE, maxHeight: MAX_PORTRAIT_EDGE, quality: 0.8, targetFormat: 'image/webp' as const };
/** Between the pages while passages are looked up in all of them; a form feed can't be typed */
const PAGE_BREAK = '\f';
type Preview = 'open' | 'sealed' | 'plain';

function Fieldset({ legend, children }: { legend: string; children: ReactNode }) {
  return (
    <fieldset className="realm-surface min-w-0 space-y-4 rounded-xl border border-line-subtle p-4">
      <legend className="px-1 font-serif text-base font-bold text-heading">{legend}</legend>
      {children}
    </fieldset>
  );
}

function Swatches<T extends string>({ label, family, values, value, names, onChange }: { label: string; family: 'ink' | 'wax'; values: readonly T[]; value: T; names: Record<T, string>; onChange: (value: T) => void }) {
  return (
    <div className="space-y-2" role="group" aria-label={label}>
      <p className="text-xs font-medium text-fg-secondary">
        {label}: {names[value]}
      </p>
      <div className="flex flex-wrap gap-3">
        {values.map((entry) => (
          <button key={entry} type="button" className={`realm-swatch realm-swatch--${family}-${entry}`} aria-label={names[entry]} title={names[entry]} aria-pressed={entry === value} onClick={() => onChange(entry)} />
        ))}
      </div>
    </div>
  );
}

function Editor(props: DocumentEditorProps & { onTemplate: (draft: DocumentDraft) => void }) {
  const { dictionary, isDm, document, busy, parties, characters, names } = props;
  const t = dictionary.documents;
  const e = t.editor;
  const [draft, setDraft] = useState(props.draft);
  const { outside, inside, secret } = draft;
  const { kind } = outside;
  const [page, setPage] = useState(0);
  const [preview, setPreview] = useState<Preview>('open');
  const [error, setError] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [uploading, setUploading] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  // The button that opened the editor is gone
  useEffect(() => {
    if (window.document.activeElement === window.document.body) heading.current?.focus();
  }, []);

  const setOutside = (change: Partial<DocumentDraft['outside']>) => setDraft((now) => ({ ...now, outside: { ...now.outside, ...change } }));
  const setInside = (change: Partial<DocumentDraft['inside']>) => setDraft((now) => ({ ...now, inside: { ...now.inside, ...change } }));
  const setSecret = (change: Partial<DocumentDraft['secret']>) => setDraft((now) => ({ ...now, secret: { ...now.secret, ...change } }));
  const setPageText = (index: number, text: string) => setDraft((now) => ({ ...now, inside: { ...now.inside, pages: now.inside.pages.map((entry, at) => (at === index ? text : entry)) } }));

  const passages = useSecretPassages({
    dictionary,
    initial: [],
    initialDrafts: props.draft.fragments,
    initialHints: props.draft.inside.veils,
    audiences: { parties, characters },
    labelOf: useMemo(() => (key: string) => audienceLabel(key, names, { dmOnly: dictionary.codex.audience.dmOnly, unknown: dictionary.codex.audience.unknown }), [names, dictionary]),
    text: inside.pages.join(PAGE_BREAK),
    setText: (text) => setInside({ pages: text.split(PAGE_BREAK) }),
  });
  /** What is stored, and what the preview shows */
  const fitted = fitDraft({ ...draft, inside: { ...inside, veils: passages.hints }, fragments: passages.drafts });
  const count = kind === 'picture' ? 1 : inside.pages.length;
  const at = Math.min(page, count - 1);
  // While writing, an empty last page still shows
  const shownText = { ...fitted.inside, title: fitted.inside.title || e.title, pages: inside.pages.slice(0, count) };

  const isTemplate = Boolean(secret.template);
  const broken = Boolean(document?.seal && !isWhole(document.seal));
  const kinds = isDm ? DOCUMENT_KINDS : DOCUMENT_KINDS.filter((entry) => entry !== 'picture');
  const lines = inside.lines ?? [];
  const signatures = inside.signatures ?? [];

  const save = (give: boolean) => {
    if (!fitted.inside.title) return setError(e.titleRequired);
    if (textTooLong(fitted)) return setError(formatMessage(e.tooLong, { max: DOCUMENT_LIMITS.text }));
    setError(null);
    props.onSave(fitted, give);
  };

  const upload = async (picked: File | undefined) => {
    if (!picked) return;
    setUploading(true);
    setError(null);
    try {
      let { blob } = await compressImageToWebP(picked, PICTURE_PRESET);
      if (blob.size > MAX_PORTRAIT_BYTES) ({ blob } = await compressImageToWebP(picked, { ...PICTURE_PRESET, quality: 0.5 }));
      if (blob.size > MAX_PORTRAIT_BYTES) return setError(e.uploadFailed);
      const { path, key } = await uploadPortrait(blob, props.campaignId);
      setInside({ image: { path, key, ink: inside.image?.ink ?? kind !== 'picture' } });
    } catch (err) {
      console.error('[documents] Uploading the picture failed:', err);
      setError(e.uploadFailed);
    } finally {
      setUploading(false);
      if (file.current) file.current.value = '';
    }
  };

  const Paper = PAPERS[preview === 'sealed' ? 'sealed' : kind];
  const title = isTemplate ? e.templateTitle : document ? e.editTitle : e.createTitle;
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="ghost" size="sm" icon="arrow-left" onClick={props.onCancel} disabled={busy}>
          {e.back}
        </Button>
        <h2 ref={heading} tabIndex={-1} className="font-serif text-xl font-bold text-heading">{title}</h2>
        <span className="flex flex-wrap gap-2 sm:ml-auto">
          {isDm && !isTemplate ? (
            <>
              <Button variant="secondary" icon="save" busy={busy} onClick={() => save(false)}>
                {document ? e.save : e.saveDraft}
              </Button>
              <Button variant="primary" icon="hand-coins" disabled={busy} onClick={() => save(true)}>
                {e.saveGive}
              </Button>
            </>
          ) : (
            <Button variant="primary" icon="save" busy={busy} onClick={() => save(false)}>
              {e.save}
            </Button>
          )}
        </span>
      </div>
      {error && <Alert tone="danger">{error}</Alert>}

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_27rem]">
        <section aria-label={e.preview} className="flex min-w-0 flex-col items-center gap-4 rounded-xl border border-line-subtle bg-surface-sunken px-3 py-8 lg:sticky lg:top-4">
          <PaperContext.Provider value={preview === 'sealed' ? null : kind}>
            <div className={`realm-paper realm-paper--still realm-paper--${preview === 'sealed' ? 'sealed' : kind}`}>
              <Paper close={null} wear={preview === 'sealed' ? null : outside.wear} wax={outside.seal}>
                {preview === 'sealed' ? (
                  <h2>{outside.cover || t.kinds[kind]}</h2>
                ) : (
                  <div className="space-y-4">
                    <DocumentPassages passages={passages.drafts} hints={passages.hints} names={names} dictionary={dictionary}>
                      {preview === 'plain' ? <DocumentPlain inside={shownText} dictionary={dictionary} /> : <DocumentInk outside={outside} inside={shownText} page={at} dictionary={dictionary} />}
                    </DocumentPassages>
                    {preview === 'open' && <PageTurner page={at} count={count} onTurn={setPage} dictionary={dictionary} />}
                  </div>
                )}
              </Paper>
            </div>
          </PaperContext.Provider>
          <SegmentedControl label={e.preview} value={preview} onChange={setPreview} options={(['open', 'sealed', 'plain'] as const).map((value) => ({ value, label: e.previews[value] }))} />
        </section>

        <div className="min-w-0 space-y-5">
          <Fieldset legend={e.kind}>
            <div className="grid grid-cols-3 gap-2">
              {kinds.map((entry) => (
                <button key={entry} type="button" className="realm-kind-chip" aria-pressed={entry === kind} onClick={() => setOutside({ kind: entry })}>
                  <Icon name={KIND_ICONS[entry]} />
                  {t.kinds[entry]}
                </button>
              ))}
            </div>
            {!document && !isTemplate && (
              <Button variant="ghost" size="sm" icon="star" onClick={() => setPicking(true)}>
                {e.fromTemplate}
              </Button>
            )}
          </Fieldset>

          <Fieldset legend={e.text}>
            <TextField label={e.title} value={inside.title} onChange={(value) => setInside({ title: value })} maxLength={DOCUMENT_LIMITS.title} required />
            {kind === 'receipt' && <Lines lines={lines} sum={inside.sum ?? ''} dictionary={dictionary} onChange={setInside} />}
            {count > 1 && (
              <div className="flex flex-wrap items-center gap-2" role="group" aria-label={e.text}>
                {inside.pages.map((_text, index) => (
                  <button key={index} type="button" className="realm-filter-chip" aria-pressed={index === at} onClick={() => setPage(index)}>
                    {formatMessage(e.page, { page: index + 1 })}
                  </button>
                ))}
              </div>
            )}
            <MentionField
              key={`${at}:${count}`}
              label={kind === 'picture' ? e.caption : count > 1 ? formatMessage(e.page, { page: at + 1 }) : e.pageText}
              value={inside.pages[at] ?? ''}
              onChange={(text) => setPageText(at, text)}
              maxLength={DOCUMENT_LIMITS.page}
              secrets={isDm ? passages.secrets : undefined}
            />
            {passages.drawer}
            {kind !== 'picture' && (
              <div className="flex flex-wrap gap-2">
                {count < DOCUMENT_LIMITS.pages && (
                  <Button
                    variant="secondary"
                    size="sm"
                    icon="plus"
                    onClick={() => {
                      setInside({ pages: [...inside.pages, ''] });
                      setPage(count);
                    }}
                  >
                    {e.addPage}
                  </Button>
                )}
                {count > 1 && (
                  <Button
                    variant="ghost"
                    size="sm"
                    icon="trash"
                    onClick={() => {
                      setInside({ pages: inside.pages.filter((_text, index) => index !== at) });
                      setPage(Math.max(0, at - 1));
                    }}
                  >
                    {formatMessage(e.removePage, { page: at + 1 })}
                  </Button>
                )}
              </div>
            )}
            {signedByMany(kind) ? (
              <Signatures signatures={signatures} dictionary={dictionary} onChange={(next) => setInside({ signatures: next })} />
            ) : (
              kind !== 'picture' && <TextField label={e.sign} value={inside.sign ?? ''} onChange={(sign) => setInside({ sign })} maxLength={DOCUMENT_LIMITS.sign} />
            )}
            {isDm && kind !== 'receipt' && (
              <div className="space-y-2">
                <p className="text-xs font-medium text-fg-secondary">{e.picture}</p>
                <div className="flex flex-wrap gap-2">
                  <input ref={file} type="file" accept="image/*" className="sr-only" tabIndex={-1} aria-label={e.upload} onChange={(event) => void upload(event.target.files?.[0])} />
                  <Button variant="secondary" size="sm" icon="upload" busy={uploading} onClick={() => file.current?.click()}>
                    {inside.image ? e.replace : e.upload}
                  </Button>
                  {inside.image && (
                    <Button variant="ghost" size="sm" icon="trash" disabled={uploading} onClick={() => setInside({ image: undefined })}>
                      {e.removePicture}
                    </Button>
                  )}
                </div>
                {inside.image && <Toggle label={e.ink} description={e.inkHint} checked={inside.image.ink} onChange={(ink) => inside.image && setInside({ image: { ...inside.image, ink } })} />}
              </div>
            )}
          </Fieldset>

          <Fieldset legend={e.look}>
            <SelectField label={e.hand} value={inside.hand ?? 'own'} onChange={(hand) => setInside({ hand: hand === 'own' ? undefined : hand })} options={(['own', ...DOCUMENT_HANDS] as const).map((value) => ({ value, label: t.hands[value] }))} />
            <div className="space-y-2">
              <p className="text-xs font-medium text-fg-secondary">{e.wear}</p>
              <SegmentedControl label={e.wear} value={outside.wear ?? 'fresh'} onChange={(wear) => setOutside({ wear: wear === 'fresh' ? undefined : wear })} options={(['fresh', ...DOCUMENT_WEARS] as const).map((value) => ({ value, label: t.wears[value] }))} />
            </div>
            <Swatches label={e.inkColor} family="ink" values={['brown', ...DOCUMENT_INKS] as const} value={inside.ink ?? 'brown'} names={t.inks} onChange={(ink) => setInside({ ink: ink === 'brown' ? undefined : ink })} />
            <Swatches label={e.seal} family="wax" values={['none', ...SEAL_COLORS] as const} value={outside.seal ?? 'none'} names={t.seals} onChange={(seal) => setOutside({ seal: seal === 'none' ? undefined : seal })} />
            {broken && <p className="text-2xs text-fg-muted">{e.sealBroken}</p>}
            {outside.seal && <TextField label={e.cover} value={outside.cover} onChange={(cover) => setOutside({ cover })} maxLength={DOCUMENT_LIMITS.cover} hint={e.coverHint} />}
          </Fieldset>

          {isDm && (
            <Fieldset legend={e.reading}>
              <Toggle label={e.puzzle} description={e.puzzleHint} checked={Boolean(inside.puzzle)} onChange={(on) => setInside({ puzzle: on ? { plainFor: [] } : undefined })} />
              {inside.puzzle && !isTemplate && characters.length > 0 && <PlainFor puzzle={inside.puzzle} characters={characters} label={e.plainFor} onChange={(puzzle) => setInside({ puzzle })} />}
            </Fieldset>
          )}

          {isDm && (
            <Fieldset legend={e.dmOnly}>
              <TextField label={e.notes} value={secret.notes} onChange={(notes) => setSecret({ notes })} rows={3} maxLength={DOCUMENT_LIMITS.notes} />
              {!isTemplate && props.folders.length > 0 && <SelectField label={e.folder} value={secret.folder} onChange={(folder) => setSecret({ folder })} options={[{ value: '', label: t.noFolder }, ...props.folders.map((name) => ({ value: name, label: name }))]} />}
            </Fieldset>
          )}
        </div>
      </div>
      {picking && (
        <TemplateDialog
          templates={props.templates}
          dictionary={dictionary}
          onPick={(next) => {
            setPicking(false);
            // The folder was chosen for this paper, not for the template
            props.onTemplate({ ...next, secret: { ...next.secret, folder: secret.folder } });
          }}
          onClose={() => setPicking(false)}
        />
      )}
    </div>
  );
}

function PlainFor({ puzzle, characters, label, onChange }: { puzzle: NonNullable<DocumentTextPayload['puzzle']>; characters: NamedOption[]; label: string; onChange: (puzzle: { plainFor: string[] }) => void }) {
  return (
    <div className="space-y-2" role="group" aria-label={label}>
      <p className="text-xs font-medium text-fg-secondary">{label}</p>
      {characters.map(({ id, name }) => (
        <Checkbox key={id} label={name} checked={puzzle.plainFor.includes(id)} onChange={(on) => onChange({ plainFor: on ? [...puzzle.plainFor, id] : puzzle.plainFor.filter((other) => other !== id) })} />
      ))}
    </div>
  );
}

function Lines({ lines, sum, dictionary, onChange }: { lines: NonNullable<DocumentTextPayload['lines']>; sum: string; dictionary: TranslationDictionary; onChange: (change: Pick<DocumentDraft['inside'], 'lines' | 'sum'>) => void }) {
  const e = dictionary.documents.editor;
  const rows = lines.length > 0 ? lines : [{ text: '', amount: '' }];
  const update = (index: number, change: Partial<(typeof rows)[number]>) => onChange({ lines: rows.map((row, at) => (at === index ? { ...row, ...change } : row)) });
  return (
    <div className="space-y-2" role="group" aria-label={e.lines}>
      {rows.map((row, index) => (
        <div key={index} className="grid grid-cols-[minmax(0,1fr)_7rem_auto] items-end gap-2">
          <TextField label={e.lineText} hideLabel={index > 0} value={row.text} onChange={(text) => update(index, { text })} maxLength={DOCUMENT_LIMITS.line} />
          <TextField label={e.lineAmount} hideLabel={index > 0} value={row.amount} onChange={(amount) => update(index, { amount })} maxLength={DOCUMENT_LIMITS.amount} />
          <Button variant="ghost" icon="trash" aria-label={formatMessage(e.removeLine, { number: index + 1 })} disabled={rows.length === 1} onClick={() => onChange({ lines: rows.filter((_row, at) => at !== index) })} />
        </div>
      ))}
      {rows.length < DOCUMENT_LIMITS.lines && (
        <Button variant="secondary" size="sm" icon="plus" onClick={() => onChange({ lines: [...rows, { text: '', amount: '' }] })}>
          {e.addLine}
        </Button>
      )}
      <TextField label={e.sum} value={sum} onChange={(value) => onChange({ sum: value })} maxLength={DOCUMENT_LIMITS.amount} />
    </div>
  );
}

function Signatures({ signatures, dictionary, onChange }: { signatures: NonNullable<DocumentTextPayload['signatures']>; dictionary: TranslationDictionary; onChange: (next: NonNullable<DocumentTextPayload['signatures']>) => void }) {
  const e = dictionary.documents.editor;
  const update = (index: number, change: Partial<(typeof signatures)[number]>) => onChange(signatures.map((entry, at) => (at === index ? { ...entry, ...change } : entry)));
  return (
    <div className="space-y-2" role="group" aria-label={e.signatures}>
      <p className="text-xs font-medium text-fg-secondary">{e.signatures}</p>
      {signatures.map((entry, index) => (
        <div key={index} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-end gap-2">
          <TextField label={e.signRole} hideLabel={index > 0} value={entry.role} onChange={(role) => update(index, { role })} maxLength={DOCUMENT_LIMITS.sign} />
          <TextField label={e.signName} hideLabel={index > 0} value={entry.name} onChange={(name) => update(index, { name })} maxLength={DOCUMENT_LIMITS.sign} />
          <Button variant="ghost" icon="trash" aria-label={formatMessage(e.removeSignature, { number: index + 1 })} onClick={() => onChange(signatures.filter((_entry, at) => at !== index))} />
        </div>
      ))}
      {signatures.length > 0 && <p className="text-2xs text-fg-muted">{e.signNameHint}</p>}
      {signatures.length < DOCUMENT_LIMITS.signatures && (
        <Button variant="secondary" size="sm" icon="plus" onClick={() => onChange([...signatures, { name: '', role: '' }])}>
          {e.addSignature}
        </Button>
      )}
    </div>
  );
}
