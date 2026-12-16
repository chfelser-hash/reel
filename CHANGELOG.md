# Änderungen

Neueste Version zuoberst. Format: `## Version – Datum`, darunter je eine Zeile pro Änderung.
Die Version steht auch in `package.json` und unter «Einstellungen → Über Reel».

## 1.7.0 – 2026-12-16
- Zeitraum: «Alle» zeigt standardmässig nur Filme der nächsten Woche. Umschalten auf 2 Wochen, 1 Monat oder alles direkt in der Ansicht «Alle» oder im Filterdialog; die Wahl gilt auch für die Tagesleiste von «Filme» und «Zeit» und wird pro Konto gespeichert.
- Vorschau, Merkliste und Filmansicht zeigen weiterhin alle Vorstellungen.

## 1.6.0 – 2026-12-13
- Pathé Westside über OutNow: Mit dem persönlichen OutNow-Zugang kommt das Westside-Programm 14 Tage im Voraus – mit Vorverkäufen wie Avengers: Doomsday, Sälen, Sprachfassungen, IMAX/3D/4DX und Ticketlink pro Vorstellung. Schlüssel als `OUTNOW_TOKEN=…` in die Datei `.env` auf der NAS, dann `sudo docker compose up -d`.
- Reihenfolge Pathé → OutNow → search.ch: Ohne Schlüssel oder wenn OutNow ausgeschaltet ist, springt wie bisher search.ch ein. Es wird immer nur eine Quelle fürs Westside abgefragt.
- Der Schlüssel erscheint nie in Logs, Fehlermeldungen oder der App.

## 1.5.1 – 2026-12-02
- Pathé Westside über search.ch ist jetzt standardmässig eingeschaltet – nach dem Update ist das Westside-Programm ohne weitere Einstellung da. Ausschalten mit `SOURCES_OFF=pathe,searchch` in einer Datei `.env`.

## 1.5.0 – 2026-12-02
- Pathé Westside über search.ch: Solange Pathé automatische Abfragen sperrt, kann Reel das Westside-Programm von search.ch holen – einmal pro Nacht, nur die rund 6 Tagesseiten des Westside mit 2 s Pause, ohne Plakate. Standardmässig aus; einschalten mit der Zeile `SOURCES_OFF=pathe` in einer Datei `.env` im Reel-Ordner, dann `sudo docker compose up -d`. Im Programm steht dann «Pathé-Programm via search.ch», beim Film ein Link zu search.ch; ein Tipp auf eine Zeit öffnet die Pathé-Seite.
- Ist Pathé selbst eingeschaltet, wird search.ch nie abgefragt (keine doppelten Vorstellungen).
- Sprachen Albanisch, Türkisch, Hindi und Portugiesisch werden einheitlich angezeigt («Alb/d», «Türk/d»).

## 1.4.0 – 2026-11-30
- Filter (Kinos, Sprache, Beginn, Format, Genre), Ansicht (Filme/Zeit/Alle) und Sortierung gehören jetzt zum Konto und gelten auf allen Geräten – einmal einstellen, auch auf einem neuen Handy nach dem Anmelden. Die bisherige Einstellung des Geräts wird beim ersten Öffnen ins Konto übernommen.
- Einstellungen: «Programm anzeigen» entfernt – die Ansicht wählst du direkt im Programm (Filme | Zeit | Alle).
- Anmelden/Einrichten: Eingetipptes geht nicht mehr verloren, wenn die Seite im Hintergrund aktualisiert.

## 1.3.1 – 2026-11-30
- Einstellungen → Konten: am Ende der Liste stand «null», wenn keine offenen Einladungslinks da waren.

## 1.3.0 – 2026-11-30
- Konten mit Login: Reel darf jetzt über das Internet erreichbar sein (z.B. reel.felser.cc über den Cloudflare Tunnel). Neue Konten nur per Einladungslink (7 Tage gültig, einmal verwendbar); Passwörter nur als scrypt-Hash; angemeldet bleiben 6 Monate (Cookie nur für den Server lesbar, über https mit «Secure»); Bremse nach 10 Fehlversuchen.
- Einrichten nach dem Update: Reel verlangt einmal einen Einrichtungscode aus dem Protokoll der NAS (`sudo docker logs reel`). Das erste Konto ist Admin und übernimmt die bisherige Merkliste und die ausgeblendeten Filme. Der alte Stand wird vorher als `data/backups/reel-vor-konten.json` gesichert.
- Jedes Konto hat eigene Merkliste und eigene ausgeblendete Filme.
- Nur Admins: Quellen-Status, «Jetzt aktualisieren» (höchstens alle 30 Minuten), Update, Konten und Einladungen (Passwort-Link, Admin geben/entziehen, löschen). Der letzte Admin kann nicht entfernt werden.
- Admin-Passwort vergessen: `sudo docker exec reel node server/reset-admin.js` gibt einen Link zum Zurücksetzen aus (nur direkt auf der NAS möglich).
- Links und Bilder aus den Quellen nur noch über https.

## 1.2.2 – 2026-11-30
- Gleicher Titel in mehreren Kinos wird auch dann zusammengeführt, wenn die angegebene Dauer stark abweicht (vor dem Kinostart oft ungenau, z.B. «Dune: Part Three» 150 vs. 140 Minuten). Teile wie «Part One/Two/Three» bleiben sicher getrennt.

## 1.2.1 – 2026-11-30
- Gleiche Filme mit unterschiedlich geschriebenen Umlauten werden zusammengeführt («De Rägebogefisch» = «De Raegebogefisch») – bisher erschienen sie doppelt.

## 1.2.0 – 2026-11-30
- Filme ausblenden: «⋯» beim Film (oder Knöpfe auf der Filmseite) → «Gesehen» oder «Interessiert mich nicht». Der Film verschwindet aus Programm, «Alle» und Vorschau – für alle Geräte. «Gesehen» nimmt ihn auch von der Merkliste.
- Rückgängig: sofort über «Rückgängig» in der Meldung, auf der Filmseite («Wieder anzeigen») oder jederzeit unter «Merkliste → Ausgeblendet».

## 1.1.0 – 2026-11-30
- Programm: neue Ansicht «Alle» – jeder Film, der in den nächsten Tagen irgendwo angekündigt ist, einmal mit Zeitraum, Kinos, Anzahl Vorstellungen und den nächsten Zeiten. Sortierbar nach Titel oder nächster Vorstellung; Suche und Filter wirken auch hier.
- Filter «Originalversion» ist neu der Standard und blendet nur Synchronfassungen aus: Deutsche und Schweizer Filme auf Deutsch oder Dialekt bleiben drin (erkannt an Originalsprache bzw. Produktionsland). Bisher gespeicherte Filter werden einmalig auf «Originalversion» umgestellt.

## 1.0.2 – 2026-11-30
- Reel läuft neu auf Port **8086** (statt 8085). Betrifft `Dockerfile` und `docker-compose.yml`: auf der NAS einmal von Hand `sudo git pull && sudo docker compose up -d --build`, danach `http://<IP-der-NAS>:8086` (und Cloudflare auf 8086 umstellen).

## 1.0.1 – 2026-11-30
- Pathé Westside sperrt automatische Abfragen von Servern (Fehler 403). Reel fragt Pathé darum nicht mehr ab und zeigt es nicht als Fehler, sondern unter «Einstellungen → Quellen» und unten im Programm als Link zum Pathé-Programm. Pathé verschwindet aus der Kinoauswahl.
- Neue Einstellung `SOURCES_OFF` in `docker-compose.yml` (Standard `pathe`): Quellen ausschalten bzw. mit leerem Wert wieder alle einschalten. `node server/fetch-once.js` prüft weiterhin alle Quellen, auch ausgeschaltete.

## 1.0.0 – 2026-11-30
- Erste Version: Kinoprogramm von Quinnie (cineBubenberg, cineClub, cineMovie, cineCamera, cineABC), Pathé Westside, Cinedome Muri, Rex und Kellerkino – jede Nacht um 04:30 direkt bei den Kinos geholt, gleiche Filme zusammengeführt.
- Programm nach Film gruppiert oder nach Uhrzeit, Tagesleiste, Suche, Filter (Kinos, Sprache, Beginn, Format, Genre); ein Tipp auf die Zeit öffnet die Ticketseite.
- Filmseite mit Inhalt, Angaben, Trailer und allen Vorstellungen; Vorschau (neu im Kino, demnächst); gemeinsame Merkliste.
- Einstellungen: Stand und Fehler jeder Quelle, «Jetzt aktualisieren», Kinos, Ansicht, Update über die App.
