/** German texts of choosing and cutting a picture (see ../de.ts). */
import type { texts as english } from '../en/imageUpload';

export const texts: typeof english = {
  imageUpload: {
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
    cover: {
      headHint: "Was im Rahmen liegt, zeigt die Übersicht am Computer, in anderen Fenstern mit etwas mehr drumherum. Ziehe den Rahmen oder seine Ecken.",
      phoneHint: "Was im Rahmen liegt, zeigt die Übersicht am Handy. Ohne eigenen Ausschnitt ist es die Mitte des großen.",
      headSample: "So sieht es am Computer aus. Titel und Verlauf verdecken einen Teil.",
      phoneSample: "So sieht es am Handy aus.",
      small: "Der Ausschnitt ist klein, deshalb wirkt das Bild in der Übersicht unscharf. Wähle mehr vom Bild.",
      smallFile: "Der Ausschnitt ist klein, deshalb wirkt das Bild in der Übersicht unscharf. Wähle mehr vom Bild oder lade es größer hoch, am besten 2560 Pixel breit.",
      sampleTitle: "Name der Kampagne",
    },
    uses: { head: "Übersicht", phone: "Handy", card: "Karte", avatar: "Avatar", portrait: "Hochkant-Porträt", note: "Versionsnotiz", party: "Gruppenbild" },
  },
};
