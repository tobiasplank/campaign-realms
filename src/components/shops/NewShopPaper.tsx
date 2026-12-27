/**
 * A document written and priced right in the shop editor (plan
 * 20261221_plan_next_stage/07; decision of 2026-12-26), beside it the paper as
 * customers will see it. It is stored like any other document, for the DM
 * roles alone, so it stays under "Documents" when the shop is not saved.
 */
import { useState } from 'react';
import { createPortal } from 'react-dom';
import Alert from '../base/Alert';
import Button from '../base/Button';
import Dialog from '../base/Dialog';
import NumberField from '../base/NumberField';
import SegmentedControl from '../base/SegmentedControl';
import TextField from '../base/TextField';
import { paperName } from '../character/trades/paperName';
import OutsidePaper, { styles } from '../documents/OutsidePaper';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/base';
import '../../i18n/parts/documents';
import '../../i18n/parts/shops';
import type { CampaignKeys } from '../../lib/campaign/keys';
import type { PaperLook } from '../../lib/campaign/paperLook';
import type { Identity } from '../../lib/crypto/identity';
import { saveDocument } from '../../lib/documents';
import { DOCUMENT_KINDS, DOCUMENT_LIMITS, SEAL_COLORS, type DocumentKind, type SealColor } from '../../lib/documents/document';
import { emptyDraft, fitDraft } from '../../lib/documents/draft';
import { SHOP_LIMITS } from '../../lib/shops/shop';
import { formatMessage } from '../../lib/ui/format';
import { showToast } from '../../lib/ui/toast';

export { styles };

interface NewShopPaperProps {
  /** Id of the stored document and its price in copper */
  onCreated: (documentId: string, price: number) => void;
  onClose: () => void;
  campaignId: string;
  keys: CampaignKeys;
  identity: Identity;
  dictionary: TranslationDictionary;
}

export default function NewShopPaper({ onCreated, onClose, campaignId, keys, identity, dictionary }: NewShopPaperProps) {
  const t = dictionary.shops.papers;
  const d = dictionary.documents;
  const [kind, setKind] = useState<DocumentKind>('letter');
  const [title, setTitle] = useState('');
  const [cover, setCover] = useState('');
  const [seal, setSeal] = useState<SealColor | 'none'>('none');
  const [text, setText] = useState('');
  const [price, setPrice] = useState<number | null>(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const look: PaperLook = { kind, cover, ...(seal === 'none' ? {} : { seal, sealed: true }) };

  const submit = async () => {
    const start = emptyDraft(kind);
    const draft = fitDraft({ ...start, outside: { kind, cover, ...(seal === 'none' ? {} : { seal }) }, inside: { ...start.inside, title, pages: [text] } });
    if (!draft.inside.title) return setError(d.editor.titleRequired);
    setBusy(true);
    setError(null);
    try {
      const id = await saveDocument({ campaignId, ...draft, previous: null }, null, { isDm: true, keys, identity });
      showToast(formatMessage(t.dialog.done, { title: draft.inside.title }));
      onCreated(id, Math.round((price ?? 0) * 100));
    } catch (err) {
      console.error('[shops] Creating a document failed:', err instanceof Error ? err.name : 'unknown');
      setError(t.dialog.failed);
      setBusy(false);
    }
  };

  // Outside the form of the shop, which Enter in a field would send
  return createPortal(
    <Dialog
      open
      size="lg"
      title={t.dialog.title}
      onClose={() => !busy && onClose()}
      closeLabel={dictionary.ui.close}
      footer={
        <>
          <Button type="button" variant="ghost" onClick={onClose} disabled={busy}>
            {dictionary.shops.form.cancel}
          </Button>
          <Button type="button" variant="primary" icon="check" busy={busy} onClick={() => void submit()}>
            {t.dialog.submit}
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-[minmax(0,1fr)] gap-5 sm:grid-cols-[minmax(0,1fr)_13rem]">
        <div className="space-y-4">
          {error && <Alert tone="danger">{error}</Alert>}
          <div className="space-y-2" role="group" aria-label={t.dialog.kind}>
            <p className="text-xs font-medium text-fg-secondary">{t.dialog.kind}</p>
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
              {DOCUMENT_KINDS.map((entry) => (
                <button
                  key={entry}
                  type="button"
                  aria-pressed={entry === kind}
                  onClick={() => setKind(entry)}
                  className={`grid justify-items-center gap-1 rounded-md border bg-canvas px-1 py-2 text-2xs ${entry === kind ? 'border-line-strong font-semibold text-accent' : 'border-line-subtle text-fg-secondary hover:bg-surface-hover'}`}
                >
                  <span className="grid h-14 w-16 place-items-center" aria-hidden="true">
                    <OutsidePaper look={{ kind: entry, cover: '' }} />
                  </span>
                  {d.kinds[entry]}
                </button>
              ))}
            </div>
          </div>
          <TextField label={t.dialog.name} value={title} onChange={setTitle} required maxLength={DOCUMENT_LIMITS.title} hint={t.dialog.nameHint} />
          <TextField label={d.editor.cover} value={cover} onChange={setCover} maxLength={DOCUMENT_LIMITS.cover} hint={d.editor.coverHint} />
          <SegmentedControl<SealColor | 'none'> label={t.dialog.seal} value={seal} onChange={setSeal} options={(['none', ...SEAL_COLORS] as const).map((entry) => ({ value: entry, label: d.seals[entry] }))} />
          <TextField label={t.dialog.text} value={text} onChange={setText} rows={5} maxLength={DOCUMENT_LIMITS.page} />
          <p className="text-2xs text-fg-muted">{t.dialog.later}</p>
        </div>
        <aside className="space-y-4">
          <div className="grid justify-items-center gap-2 rounded-md border border-line-subtle bg-surface-sunken p-4 text-center">
            <p className="text-2xs font-semibold uppercase tracking-wider text-fg-muted">{t.dialog.preview}</p>
            <span className="grid h-28 place-items-center" aria-hidden="true">
              <span className="scale-150">
                <OutsidePaper look={look} />
              </span>
            </span>
            <span className="text-sm text-fg">{paperName(look, dictionary)}</span>
            <span className="text-2xs break-words text-fg-muted">{cover.trim() ? formatMessage(d.trade.outside, { text: cover.trim() }) : d.trade.outsideEmpty}</span>
          </div>
          <NumberField label={t.price} value={price} onChange={setPrice} min={0} max={SHOP_LIMITS.price / 100} step={0.01} />
        </aside>
      </div>
    </Dialog>,
    document.body,
  );
}
