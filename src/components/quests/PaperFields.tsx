/**
 * Quest editor (DM roles): the paper, its picture and the board it hangs on,
 * with a live preview on a piece of board (plan
 * 20261219_plan_ui_feedback_round, F3.2). Pictures are compressed in the
 * browser and encrypted like portraits; a picture taken from an NPC is
 * copied under a new key, so every reader of the quest can open it.
 */
import { useRef, useState } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import SelectField from '../base/SelectField';
import Toggle from '../base/Toggle';
import QuestPaperView, { type PaperContent, type PaperState } from './QuestPaper';
import { paperLabels } from './QuestBoards';
import { copyPortrait, uploadPortrait } from '../../lib/characters/client';
import type { PortraitFile } from '../../lib/characters/portrait';
import { compressImageToWebP } from '../../lib/images/compressor';
import { fetchNpcs, openNpcSection } from '../../lib/npcs/client';
import { QUEST_ENDINGS, QUEST_PAPERS, type QuestImage, type QuestPaper } from '../../lib/quests/quest';
import type { CampaignKeys } from '../../lib/campaign/keys';
import type { Identity } from '../../lib/crypto/identity';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/quests';

/** Board choice: '-' handed over directly, else a board id (there is no general board) */
export const DIRECT = '-';

export interface PaperValue {
  paper: QuestPaper;
  image: QuestImage | null;
  board: string;
}

const PICTURE_PRESET = { maxWidth: 1024, maxHeight: 768, quality: 0.8, targetFormat: 'image/webp' as const };
const PREVIEW_STATES: PaperState[] = ['open', ...QUEST_ENDINGS, 'sealed'];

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
  preview: Omit<PaperContent, 'paper' | 'state' | 'image'>;
}

export default function PaperFields(props: PaperFieldsProps) {
  const { dictionary, value } = props;
  const b = dictionary.quests.boards;
  const e = b.editor;
  const labels = paperLabels(dictionary.quests);
  const [state, setState] = useState<PaperState>('open');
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

  const content = (paper: QuestPaper, previewState: PaperState): PaperContent => ({ ...props.preview, paper, state: previewState, image: value.image });

  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_20rem]">
      <div className="space-y-4">
        <p className="text-2xs text-fg-muted">{e.paperHint}</p>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5" role="radiogroup" aria-label={e.paper}>
          {QUEST_PAPERS.map((paper) => (
            <button
              key={paper}
              type="button"
              role="radio"
              aria-checked={value.paper === paper}
              onClick={() => set({ paper })}
              className={`overflow-hidden rounded-lg border text-left transition ${value.paper === paper ? 'border-line-gold ring-1 ring-line-gold' : 'border-line-subtle hover:border-line-gold'}`}
            >
              <span className="block" aria-hidden="true">
                <span className="realm-board realm-board--mini block !rounded-none !p-0" style={{ fontSize: '0.36rem' }}>
                  <span className="realm-board__wood flex !min-h-0 items-center justify-center !rounded-none" style={{ height: '27em' }}>
                    <QuestPaperView id={`preview-${paper}`} content={content(paper, 'open')} labels={labels} straight />
                  </span>
                </span>
              </span>
              <span className="block p-2">
                <b className="block font-serif text-sm text-heading">{b.papers[paper]}</b>
                <span className="text-2xs text-fg-muted">{b.paperHints[paper]}</span>
              </span>
            </button>
          ))}
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-2">
            <SelectField
              label={e.board}
              value={value.board}
              onChange={(board) => set({ board })}
              options={[...props.boards.map((board) => ({ value: board.id, label: board.name })), { value: DIRECT, label: e.direct }]}
              hint={value.board === DIRECT ? e.directHint : undefined}
            />
            {props.boards.length === 0 && <p className="text-2xs text-fg-muted">{e.noBoardYet}</p>}
            {props.onNewBoard && (
              <Button type="button" variant="secondary" size="sm" icon="plus" onClick={props.onNewBoard}>
                {e.newBoard}
              </Button>
            )}
          </div>
          <div className="space-y-2">
            <p className="text-xs font-medium text-fg-secondary">{e.image}</p>
            {error && <Alert tone="danger">{error}</Alert>}
            <div className="flex flex-wrap items-center gap-2">
              <input ref={input} type="file" accept="image/*" className="sr-only" tabIndex={-1} onChange={(event) => void upload(event.target.files?.[0])} aria-label={e.upload} />
              <Button type="button" variant="secondary" size="sm" icon="upload" onClick={() => input.current?.click()} busy={busy}>
                {e.upload}
              </Button>
              <Button type="button" variant="ghost" size="sm" icon="user" onClick={() => void loadNpcs()} disabled={busy}>
                {e.fromNpc}
              </Button>
              {value.image && (
                <Button type="button" variant="ghost" size="sm" icon="trash" onClick={() => set({ image: null })} disabled={busy}>
                  {e.removeImage}
                </Button>
              )}
            </div>
            {npcs &&
              (npcs.length === 0 ? (
                <p className="text-2xs text-fg-muted">{e.noNpcs}</p>
              ) : (
                <div className="flex flex-wrap items-end gap-2">
                  <SelectField label={e.pickNpc} value={npc} onChange={setNpc} options={npcs.map((entry) => ({ value: entry.id, label: entry.name }))} />
                  <Button type="button" variant="primary" size="sm" onClick={() => void takeNpc()} busy={busy}>
                    {e.fromNpc}
                  </Button>
                </div>
              ))}
            {!value.image && !npcs && <p className="text-2xs text-fg-muted">{e.imageNone}</p>}
          </div>
        </div>
        {value.image && (
          <Toggle label={e.ink} description={e.inkHint} checked={value.image.ink} onChange={(ink) => value.image && set({ image: { ...value.image, ink } })} />
        )}
      </div>

      <div className="space-y-3">
        <p className="font-serif text-sm font-bold text-heading">{e.preview}</p>
        <div className="realm-board">
          <div className="realm-board__wood flex items-center justify-center py-8" style={{ minHeight: '26em' }}>
            <QuestPaperView id="preview" content={content(value.paper, state)} labels={labels} />
          </div>
        </div>
        <SelectField label={e.previewState} value={state} onChange={setState} options={PREVIEW_STATES.map((entry) => ({ value: entry, label: entry === 'open' || entry === 'sealed' ? b.states[entry] : labels.endings[entry] }))} />
        <p className="text-2xs text-fg-muted">{e.previewHint}</p>
      </div>
    </div>
  );
}
