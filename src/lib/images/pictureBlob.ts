/** A decrypted picture as a file of the type it was written in: WebP, or JPEG and PNG from browsers that can't write it (encode.ts) */
export const pictureBlob = (bytes: Uint8Array): Blob =>
  new Blob([bytes.slice().buffer], { type: bytes[0] === 0xff ? 'image/jpeg' : bytes[0] === 0x89 ? 'image/png' : 'image/webp' });
