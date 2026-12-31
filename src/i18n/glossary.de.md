# Deutsches Glossar

Die deutsche Oberfläche spricht so, wie am Spieltisch gesprochen wird: Rollen
und Spielbegriffe, die Spieler ohnehin auf Englisch sagen, bleiben englisch;
Regelbegriffe folgen der deutschen SRD-Übersetzung. Der Test
`src/i18n/__tests__/glossary.test.ts` hält alte Begriffe aus `de.ts` fern.

## Rollen

| Begriff | Genus, Plural | Statt | Beispiel |
| --- | --- | --- | --- |
| Owner | der Owner, die Owner | Eigentümer, Besitzer | trägt die goldene Krone; ist sonst ein DM: „Nur der Owner kann die Kampagne löschen.“ |
| Co-Owner | der Co-Owner, die Co-Owner | Miteigentümer, Mitbesitzende | trägt die silberne Krone; keine eigene Rolle, keine eigenen Rechte: „Lena ist jetzt Co-Owner.“ |
| DM | der DM, die DMs; Genitiv des DMs | Spielleitung, Spielleiter, SL | „Dein DM gibt die Abschrift frei.“ „Wartet auf den DM.“ |
| DM-Rolle | die DM-Rolle | SL-Rolle, Spielleitungsrolle | nur, wo die Rolle selbst gemeint ist: „Gibst du deine DM-Rolle ab …“. Für die Leute immer „DMs“: „Nur DMs sehen die Notizen.“ |
| Spieler | der Spieler, die Spieler | | bleibt |
| Gast | der Gast, die Gäste | | bleibt |

Zusammensetzungen mit Bindestrich: DM-Schlüssel, DM-Notizen, DM-Teil, DM-Freigabe.

## Spielbegriffe

| Begriff | Genus, Plural | Statt | Beispiel |
| --- | --- | --- | --- |
| Encounter | das Encounter, die Encounters | Begegnung | „Neues Encounter“, „Ein Encounter fasst höchstens 60 Kampfteilnehmende.“, „Zu den Encounters“ |
| Homebrew | das Homebrew, ohne Plural; mehrere: Homebrew-Regeln | Hausregel | „Verfolgung (Homebrew)“, „Homebrew-Regel: Ausrüsten kann ihn nur, wer passt.“ |
| Session | die Session, die Sessions | Sitzung, Spielsitzung | „Session starten“, „Session-Cockpit“, „Session-Bericht“ |
| Inhalte | die Inhalte | Kampagneninhalte, Inhaltsbereich | der Bereich der Kampagne: „Trage die Werte unter „Inhalte“ ein.“; was jemand selbst angelegt hat: eigene Inhalte |
| Wiki | das Wiki | Kodex, Codex | „Bild aus dem Wiki“ |
| Welt | die Welt | Weltregister, Registereintrag | der Bereich der Kampagne: „unter „Welt““ |
| Gruppe | die Gruppe, die Gruppen | Abenteurergruppe, Abenteuergruppe | „Charaktere ohne Gruppe“ |
| Truhe | die Truhe, die Truhen | Gruppenlager, Lager | „Truhe: {name}“, „In die Truhe gelegt“ |
| Rückmeldung | die Rückmeldung | Feedback | „Rückmeldung geben“ |
| HP, XP | | | in Spielbegriffen erlaubt; im Regeltext bleiben Trefferpunkte (TP) und Erfahrungspunkte (EP) |

Zusammensetzungen: Encounter-Optionen, Encounter-Werkzeuge, Session-Ordner,
Session-Planung, Session-Notizen.

„Sitzung“ bleibt nur für die Anmeldung („Deine Sitzung ist abgelaufen“), denn
das ist keine Spielrunde.

## Regelbegriffe (SRD)

Bleiben deutsch, wie in der deutschen SRD-Übersetzung: Zauberplätze,
Rettungswurf, Rüstungsklasse (RK), Trefferpunkte (TP), Vorteil, Nachteil,
Attributswerte, Grad (Zauber), Stufe (Charakter).

## Ton

- Duzen, kurze Sätze, aktiv: „Dein DM gibt frei“ statt „Die Freigabe erfolgt durch …“.
- Keine Amtssprache („Bitte beachten Sie“, „erfolgt“, „seitens“).
- Fehlermeldungen sagen, was passiert ist und was du tun kannst.
- Rechtstexte (`src/legal/de`) bleiben bei den juristischen Begriffen.
