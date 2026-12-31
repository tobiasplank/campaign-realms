/** Before a quest or document is shown that not everyone may read (plan 07b): what happens, and that nothing is released */
import Button from '../base/Button';
import Dialog from '../base/Dialog';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/base';
import '../../i18n/parts/presentation';
import { formatMessage } from '../../lib/ui/format';
import type { PresentPaper } from './loadPapers';

export default function AskShow({ paper, lang, busy, onShow, onClose }: { paper: PresentPaper; lang: Locale; busy: boolean; onShow: () => void; onClose: () => void }) {
  const dictionary = getTranslations(lang);
  const t = dictionary.presentation.present;
  return (
    <Dialog
      open
      size="sm"
      title={t.askTitle}
      closeLabel={dictionary.ui.close}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t.cancel}
          </Button>
          <Button variant="primary" busy={busy} onClick={onShow}>
            {t.askShow}
          </Button>
        </>
      }
    >
      <div className="space-y-3 text-sm">
        <p>{formatMessage(paper.sheet.pages === null ? t.askSealed : paper.source === 'quest' ? t.askQuest : t.askDocument, { title: paper.title })}</p>
        <p className="text-fg-secondary">{t.askAfter}</p>
      </div>
    </Dialog>
  );
}
