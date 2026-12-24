/**
 * Opens an encrypted picture (phase P4) for any view that shows one. On its
 * own, so pages with a single picture don't load the gallery and its styles.
 */
import { useEffect, useState } from 'react';
import { loadWikiImageUrl, type WikiImage } from '../../lib/wiki/images';

/** Object URL of a decrypted image: undefined while loading, null when it can't be opened */
export function useWikiImage(image: WikiImage | null): string | null | undefined {
  const [url, setUrl] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    if (!image) return;
    let active = true;
    setUrl(undefined);
    void loadWikiImageUrl(image).then((result) => {
      if (active) setUrl(result);
    });
    return () => {
      active = false;
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- reload only when the stored image changes, not with every new object
  }, [image?.path, image?.key]);
  return url;
}
