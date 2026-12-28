/**
 * Uploading, cropping and removing the own portrait of a character draft
 * (phase F8), shared by the species step's portrait choice and the details
 * step (plan 20261220, phase 8). The file is compressed and encrypted in the
 * browser before it is uploaded. Removing can be undone while its toast shows.
 * The old file is deleted once the character is stored without it and the
 * toast has left without "Undo", or the page was left (`ReplacedPictures`).
 */
import { useRef, useState } from 'react';
import { CHARACTER_AVATAR_PRESET, compressImageToWebP } from '../../../lib/images/compressor';
import { deletePortrait, uploadPortrait, CharacterApiError } from '../../../lib/characters/client';
import { removedPicture, unstoredPictures, type ReplacedPictures } from '../../../lib/characters/replacedPictures';
import { showUndoToast } from '../../../lib/ui/toast';
import type { CharacterDraft } from './types';

interface Texts {
  portraitFailed: string;
  portraitRemoved: string;
}

const UNSTORED = unstoredPictures((path) => void deletePortrait(path));

export function usePortraitUpload(data: CharacterDraft, update: (patch: Partial<CharacterDraft>) => void, texts: Texts, pictures: ReplacedPictures = UNSTORED) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [cropping, setCropping] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const replace = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    setError(null);
    try {
      const compressed = await compressImageToWebP(file, CHARACTER_AVATAR_PRESET);
      const portrait = await uploadPortrait(compressed.blob);
      setCropping(false);
      const previous = data.portrait;
      update({ portrait });
      if (previous) pictures.replaced(previous.path);
    } catch (err) {
      console.error('[characters] Uploading the portrait failed:', err);
      setError(err instanceof CharacterApiError && err.status !== 500 ? err.message : texts.portraitFailed);
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  /** Drops the own portrait (optionally choosing a painted one instead); undoable while the toast shows */
  const remove = (art?: string) => {
    const previous = data.portrait;
    const previousArt = data.art;
    setCropping(false);
    update({ portrait: null, art });
    if (!previous) return;
    const removed = removedPicture(pictures, previous.path, window);
    showUndoToast(
      texts.portraitRemoved,
      () => {
        if (!removed.undo()) throw new Error('The portrait is deleted already');
        update({ portrait: previous, art: previousArt });
      },
      'success',
      removed.settle,
    );
  };

  return { inputRef, uploading, cropping, setCropping, error, replace, remove, open: () => inputRef.current?.click() };
}
