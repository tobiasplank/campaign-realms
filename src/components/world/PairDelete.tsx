/**
 * The question before an article or an entry is deleted whose other half would
 * stay (places and organizations, stage 3). DM roles only; without another
 * half the short question in the page is enough.
 */
import { useState } from 'react';
import Button from '../base/Button';
import ChoiceRows from '../base/ChoiceRows';
import Dialog from '../base/Dialog';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/base';
import '../../i18n/parts/worldPairs';
import { formatMessage } from '../../lib/ui/format';

interface PairDeleteProps {
  /** Where the DM chose to delete */
  what: 'article' | 'entry';
  name: string;
  dictionary: TranslationDictionary;
  /** Says itself what went wrong */
  onDelete: (both: boolean) => Promise<void>;
  onClose: () => void;
}

export default function PairDelete({ what, name, dictionary, onDelete, onClose }: PairDeleteProps) {
  const t = dictionary.worldPairs.remove;
  const [choice, setChoice] = useState<'one' | 'both'>('one');
  const [busy, setBusy] = useState(false);
  const remove = async () => {
    setBusy(true);
    await onDelete(choice === 'both');
    onClose();
  };
  const [label, detail, hint] = what === 'article' ? [t.article, t.articleDetail, t.articleHint] : [t.entry, t.entryDetail, t.entryHint];
  return (
    <Dialog
      open
      title={formatMessage(t.title, { name })}
      onClose={onClose}
      closeLabel={dictionary.ui.close}
      size="sm"
      footer={
        <>
          <Button variant="ghost" disabled={busy} onClick={onClose}>
            {t.keep}
          </Button>
          <Button variant="danger" busy={busy} onClick={() => void remove()}>
            {t.confirm}
          </Button>
        </>
      }
    >
      <div className="space-y-4 pb-3">
        <p className="text-sm">{hint}</p>
        <ChoiceRows
          label={t.choice}
          value={choice}
          onChange={setChoice}
          options={[
            { value: 'one', label, detail },
            { value: 'both', label: t.both, detail: t.bothDetail },
          ]}
        />
      </div>
    </Dialog>
  );
}
