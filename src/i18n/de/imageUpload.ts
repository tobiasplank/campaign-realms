/** German texts of choosing and cutting a picture (see ../de.ts). */
import type { texts as english } from '../en/imageUpload';

export const texts: typeof english = {
  imageUpload: {
    prompt: "Bild hierher ziehen oder zum Auswählen klicken",
    formats: "PNG, JPEG, WebP, max. {width}x{height}",
    compressing: "Optimiere WebP...",
    optimized: "Optimiertes WebP bereit",
    remove: "Bild entfernen",
    previewAlt: "Bildvorschau",
    invalidImage: "Nur Bilddateien (JPEG, PNG, WebP) werden unterstützt.",
    compressionFailed: "Bildkompression fehlgeschlagen. Bitte versuche eine andere Datei.",
    uploadFailed: "Das Bild konnte nicht hochgeladen werden. Bitte versuche es erneut.",
    adjustCrop: "Zuschnitt anpassen",
    doneCrop: "Fertig",
    cropHint: "Ziehe den Rahmen, um ihn zu verschieben, oder eine Ecke, um ihn zu vergrößern oder zu verkleinern; das Format bleibt gleich. Zoomen geht auch mit den Knöpfen oder dem Mausrad. Das Originalbild bleibt erhalten.",
    cropFrame: "Zuschnittrahmen. Pfeiltasten verschieben ihn, Plus und Minus zoomen.",
    cropUse: "Zuschnitt für",
    zoomIn: "Vergrößern",
    zoomOut: "Verkleinern",
    resetCrop: "Zurücksetzen",
    cropPreview: "Vorschau",
    uses: { banner: "Banner", card: "Karte", avatar: "Avatar", portrait: "Hochkant-Porträt", note: "Versionsnotiz", party: "Gruppenbild" },
  },
};
