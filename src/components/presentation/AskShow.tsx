/** Before something is shown that not everyone may see (plan 07b): what happens, whose view of a map with fog it is, and that nothing is released */
import { useState } from 'react';
import Button from '../base/Button';
import ChoiceRows from '../base/ChoiceRows';
import Dialog from '../base/Dialog';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/base';
import '../../i18n/parts/presentation';
import { formatMessage } from '../../lib/ui/format';
import type { MapRow, PaperRow } from './rows';

interface Props {
  row: PaperRow | MapRow;
  lang: Locale;
  busy: boolean;
  /** The version of a map chosen before */
  chosen?: string;
  /** `version`: of a map */
  onShow: (version?: string) => void;
  onClose: () => void;
}

export default function AskShow({ row, lang, busy, chosen, onShow, onClose }: Props) {
  const dictionary = getTranslations(lang);
  const { present: t, map: m } = dictionary.presentation;
  const { paper, map } = row;
  const versions = map?.versions ?? [];
  const [picked, setPicked] = useState(chosen);
  // Its group may see nothing any more since the question came up
  const version = versions.find(({ stageId }) => stageId === picked) ?? versions[0];
  const text = paper ? (paper.sheet.pages === null ? t.askSealed : paper.source === 'quest' ? t.askQuest : t.askDocument) : !row.map.fog ? m.ask : versions.length > 1 ? m.askFog : m.askFogOf;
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
          <Button variant="primary" busy={busy} disabled={map && !version} onClick={() => onShow(version?.stageId)}>
            {t.askShow}
          </Button>
        </>
      }
    >
      <div className="space-y-3 text-sm">
        <p>{formatMessage(text, { title: (paper ?? row.map).title, group: version?.name ?? '' })}</p>
        {map?.fog && versions.length > 1 && <ChoiceRows label={m.whose} value={version?.stageId ?? null} options={versions.map(({ stageId, name }) => ({ value: stageId, label: name }))} onChange={setPicked} />}
        <p className="text-fg-secondary">{paper ? t.askAfter : m.askAfter}</p>
      </div>
    </Dialog>
  );
}
