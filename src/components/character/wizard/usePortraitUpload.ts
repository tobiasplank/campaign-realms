/**
 * Uploading, cropping and removing the own portrait of a character draft
 * (phase F8), shared by the species step's portrait choice and the details
 * step (plan 20261220, phase 8). The file is compressed and encrypted in the
 * browser before it is uploaded. Removing can be undone while its toast shows;
 * the stored file is deleted only when the toast leaves without "Undo".
 */
import { useRef, useState } from 'react';
import { CHARACTER_AVATAR_PRESET, compressImageToWebP } from '../../../lib/images/compressor';
import { deletePortrait, uploadPortrait, CharacterApiError } from '../../../lib/characters/client';
import { showUndoToast } from '../../../lib/ui/toast';
import type { CharacterDraft } from './types';

interface Texts {
  portraitFailed: string;
  portraitRemoved: string;
}

export function usePortraitUpload(data: CharacterDraft, update: (patch: Partial<CharacterDraft>) => void, texts: Texts) {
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
      if (previous) void deletePortrait(previous.path);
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
    let undone = false;
    showUndoToast(
      texts.portraitRemoved,
      () => {
        undone = true;
        update({ portrait: previous, art: previousArt });
      },
      'success',
      () => {
        if (!undone) void deletePortrait(previous.path);
      },
    );
  };

  return { inputRef, uploading, cropping, setCropping, error, replace, remove, open: () => inputRef.current?.click() };
}
