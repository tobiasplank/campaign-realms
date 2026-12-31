/**
 * Quest editor (DM roles): the paper, its picture and the board it hangs on,
 * with a live preview on a piece of board that follows the status of the
 * quest, and with a veil what the others get to see (plan
 * 20261219_plan_ui_feedback_round, F3.2). Pictures are compressed in the
 * browser and encrypted like portraits; a picture taken from an NPC is
 * copied under a new key, so every reader of the quest can open it.
 */
import { useRef, useState } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import ChoiceRows from '../base/ChoiceRows';
import SelectField from '../base/SelectField';
import Toggle from '../base/Toggle';
import QuestPaperView, { type PaperContent } from './QuestPaper';
import { paperLabels, veiledPaperContent } from './QuestBoards';
import { copyPortrait, uploadPortrait } from '../../lib/characters/client';
import type { PortraitFile } from '../../lib/characters/portrait';
import { compressImageToWebP } from '../../lib/images/compressor';
import { fetchNpcs, openNpcSection } from '../../lib/npcs/client';
import { QUEST_PAPERS, type QuestImage, type QuestPaper } from '../../lib/quests/quest';
import type { CampaignKeys } from '../../lib/campaign/keys';
import type { Identity } from '../../lib/crypto/identity';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/quests';
import '../../styles/campaign.css';

/** Board choice: '-' handed over directly, else a board id (there is no general board) */
export const DIRECT = '-';

export interface PaperValue {
  paper: QuestPaper;
  image: QuestImage | null;
  board: string;
}

const PICTURE_PRESET = { maxWidth: 1024, maxHeight: 768, quality: 0.8 };

interface PaperFieldsProps {
  dictionary: TranslationDictionary;
  campaignId: string;
  keys: CampaignKeys;
  identity: Identity;
  value: PaperValue;
  onChange: (value: PaperValue) => void;
  boards: { id: string; name: string }[];
  /** Opens the dialog for a new board; the editor picks it once stored */
  onNewBoard?: () => void;
  /** Text of the paper as it stands in the form */
  preview: Omit<PaperContent, 'paper' | 'image'>;
  /** Members outside the audience see a sealed paper with this status */
  veiled: boolean;
}

export default function PaperFields(props: PaperFieldsProps) {
  const { dictionary, value } = props;
  const b = dictionary.quests.boards;
  const e = b.editor;
  const labels = paperLabels(dictionary.quests);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [npcs, setNpcs] = useState<{ id: string; name: string; portrait: PortraitFile }[] | null>(null);
  const [npc, setNpc] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const set = (change: Partial<PaperValue>) => props.onChange({ ...value, ...change });

  const upload = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const compressed = await compressImageToWebP(file, PICTURE_PRESET);
      const stored = await uploadPortrait(compressed.blob, props.campaignId);
      set({ image: { source: 'upload', path: stored.path, key: stored.key, ink: value.image?.ink ?? true } });
    } catch (err) {
      console.error('[quests] Uploading the picture failed:', err);
      setError(e.uploadFailed);
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  };

  const loadNpcs = async () => {
    setBusy(true);
    try {
      const list = await fetchNpcs(props.campaignId);
      const opened = await Promise.all(
        list.records.map(async (record) => {
          const card = await openNpcSection(record, 'card', list, props.keys, props.identity).catch(() => null);
          return card?.ok && card.value.portrait ? { id: record.id, name: card.value.name, portrait: card.value.portrait } : null;
        }),
      );
      const found = opened.filter((entry): entry is NonNullable<typeof entry> => entry !== null).sort((x, y) => x.name.localeCompare(y.name));
      setNpcs(found);
      setNpc(found[0]?.id ?? '');
    } catch (err) {
      console.error('[quests] Loading the NPCs failed:', err);
      setNpcs([]);
    } finally {
      setBusy(false);
    }
  };

  const takeNpc = async () => {
    const chosen = npcs?.find((entry) => entry.id === npc);
    if (!chosen) return;
    setBusy(true);
    setError(null);
    try {
      const copied = await copyPortrait(chosen.portrait, props.campaignId);
      if (!copied) throw new Error('copy failed');
      set({ image: { source: 'upload', path: copied.path, key: copied.key, ink: value.image?.ink ?? true } });
      setNpcs(null);
    } catch (err) {
      console.error('[quests] Copying the NPC portrait failed:', err);
      setError(e.uploadFailed);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid gap-8 lg:grid-cols-2 lg:gap-12">
      <div className="min-w-0 space-y-3">
        <h2 className="realm-section-title">{e.preview}</h2>
        <div className="realm-board realm-board--single">
          <QuestPaperView id="preview" content={{ ...props.preview, paper: value.paper, image: value.image }} labels={labels} />
        </div>
        {props.veiled && (
          <>
            <h3 className="realm-field-label pt-3">{e.previewOthers}</h3>
            <div className="realm-board realm-board--single realm-board--low">
              {/* A button, so the keys and a tap reach the title too */}
              <QuestPaperView
                id="preview-veil"
                content={{ ...veiledPaperContent(value.paper === 'charter' ? value.paper : undefined, dictionary.quests), inside: props.preview.title }}
                labels={labels}
                label={`${b.states.sealed}, ${props.preview.title}`}
                onOpen={() => {}}
              />
            </div>
          </>
        )}
      </div>

      <div className="min-w-0 space-y-6">
        <div className="space-y-2">
          <SelectField label={e.paper} value={value.paper} onChange={(paper) => set({ paper })} options={QUEST_PAPERS.map((paper) => ({ value: paper, label: b.papers[paper] }))} />
        </div>

        <div className="space-y-1">
          <p className="realm-field-label">{e.image}</p>
          {error && <Alert tone="danger">{error}</Alert>}
          <div className="flex flex-wrap items-center gap-x-6">
            <input ref={input} type="file" accept="image/*" className="sr-only" tabIndex={-1} onChange={(event) => void upload(event.target.files?.[0])} aria-label={e.upload} />
            <Button type="button" variant="ghost" icon="upload" onClick={() => input.current?.click()} busy={busy}>
              {e.upload}
            </Button>
            <Button type="button" variant="ghost" icon="user" onClick={() => void loadNpcs()} disabled={busy}>
              {e.fromNpc}
            </Button>
            {value.image && (
              <Button type="button" variant="danger" onClick={() => set({ image: null })} disabled={busy}>
                {e.removeImage}
              </Button>
            )}
          </div>
          {npcs &&
            (npcs.length === 0 ? (
              <p className="text-2xs text-fg-muted">{e.noNpcs}</p>
            ) : (
              <div className="flex flex-wrap items-end gap-x-6 gap-y-2">
                <SelectField label={e.pickNpc} value={npc} onChange={setNpc} options={npcs.map((entry) => ({ value: entry.id, label: entry.name }))} />
                <Button type="button" variant="ghost" onClick={() => void takeNpc()} busy={busy}>
                  {e.takeNpc}
                </Button>
              </div>
            ))}
          {value.image && <Toggle label={e.ink} description={e.inkHint} checked={value.image.ink} onChange={(ink) => value.image && set({ image: { ...value.image, ink } })} className="pt-2" />}
        </div>

        <div className="space-y-1">
          <ChoiceRows
            label={e.board}
            value={value.board}
            onChange={(board) => set({ board })}
            options={[...props.boards.map((board) => ({ value: board.id, label: board.name })), { value: DIRECT, label: e.direct, detail: e.directHint }]}
          />
          {props.onNewBoard && (
            <Button type="button" variant="ghost" icon="plus" onClick={props.onNewBoard}>
              {e.newBoard}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
