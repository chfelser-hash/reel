# Änderungen

Neueste Version zuoberst. Format: `## Version – Datum`, darunter je eine Zeile pro Änderung.
Die Version steht auch in `package.json` und unter «Einstellungen → Über Reel».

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
