# Reel

Das Kinoprogramm der Stadt Bern auf einen Blick – Geschwister von [Kässeli](https://github.com/chfelser-hash/kaesseli), [Reisli](https://github.com/chfelser-hash/reisli), [Bracket](https://github.com/chfelser-hash/bracket) und [Flux](https://github.com/chfelser-hash/flux).
Läuft im Browser auf Handy und PC, das Programm holt die eigene Synology NAS jede Nacht direkt bei den Kinos.

**Kinos:** Quinnie (cineBubenberg, cineClub, cineMovie, cineCamera, cineABC), Cinedome Muri (blue Cinema), Rex und Kellerkino. **Pathé Westside** sperrt automatische Abfragen von Servern (Fehler 403) – Reel holt das Programm darum über OutNow (persönlicher Zugang, `OUTNOW_TOKEN`) oder, ohne Zugang, über search.ch (siehe `SOURCES_OFF`).

- **Programm** – Tag wählen, dann jeder Film einmal mit allen Zeiten in allen Kinos (oder umgeschaltet: alle Vorstellungen nach Uhrzeit). Ein Tipp auf eine Zeit öffnet die Ticketseite des Kinos. Suche nach Titel, Regie und Darstellern.
- **Filter** – Kinos, Sprache (Deutsch / Originalversion), Beginn (ab 17, 19, 21 Uhr), Format (3D, IMAX, 4DX), Genre. Gehören zum Konto und gelten auf allen Geräten.
- **Film** – Plakat, Inhalt, Regie, Darsteller, Trailer und alle Vorstellungen.
- **Vorschau** – neu im Kino (Start in den letzten 7 Tagen) und demnächst (mit Kinostart und Vorpremieren).
- **Merkliste** – Filme merken und sehen, wann und wo sie laufen. Gemeinsam für alle Geräte.
- **Ausblenden** – «⋯» beim Film: «Gesehen» oder «Interessiert mich nicht». Wieder anzeigen über «Rückgängig», die Filmseite oder «Merkliste → Ausgeblendet».
- **Einstellungen** – Stand jeder Quelle (wann zuletzt geholt, Fehler), «Jetzt aktualisieren», Kinos, Ansicht, Update.

**Konten nur auf Einladung** (seit 1.3): Reel darf über das Internet erreichbar sein, z.B. für Freunde über den Cloudflare Tunnel. Jede Person hat eigene Merkliste und ausgeblendete Filme; Admins verwalten Quellen, Konten und Updates. Keine externen Abhängigkeiten: nur Node.js.

> **Datenschutz:** Im Repo liegt kein persönlicher Wert. Der Ordner `data/` (Merkliste, geholtes Programm) ist per `.gitignore` ausgeschlossen.

---

## Woher die Daten kommen

Reel liest nur, was die Kinos auf ihren eigenen Webseiten veröffentlichen – über dieselben Abfragen, die ihre Seiten im Browser machen. Einmal pro Nacht (Standard 04:30), eine Anfrage nach der anderen mit kurzer Pause, mit ehrlicher Kennung (`Reel/1.0 …`).

| Quelle | Kinos | Abfrage |
|---|---|---|
| quinnie.ch | cineBubenberg, cineClub, cineMovie 1–3, cineCamera, cineABC | Programm als JSON (WordPress, mit Sicherheits-Token der Startseite), pro Film die Detailseite für Saal, Sprache und Angaben |
| pathe.ch | Pathé Westside | JSON: Filme des Kinos, pro Film Angaben und Vorstellungen – **standardmässig aus**, weil Pathé Abfragen von Servern sperrt |
| api.outnow.ch | Pathé Westside (Ersatz) | JSON: ein Feed mit allen Berner Kinos, Reel nimmt nur das Westside – einmal pro Nacht (OutNow erlaubt höchstens alle 3 h), nur mit `OUTNOW_TOKEN` |
| search.ch | Pathé Westside (zweiter Ersatz) | HTML: die Seite des Westside pro Tag (rund 6 Seiten, 2 s Pause dazwischen, keine Bilder) – nur wenn weder Pathé noch OutNow laufen |
| bluecinema.ch | Cinedome Muri | JSON: alle Vorstellungen und Filme in einer Abfrage |
| backbone.rexbern.ch | Rex 1, Rex 2, Kellerkino | JSON: Säle, Agenda der nächsten 14 Tage, pro Film die Angaben (mit Sprache pro Vorstellung) |

- **Ausfall:** Liefert eine Quelle nichts (Seite umgebaut, gesperrt, offline), bleibt ihr letzter Stand stehen und «Einstellungen → Quellen» zeigt den Fehler. Die anderen Quellen laufen unabhängig weiter.
- **Gleiche Filme** aus mehreren Kinos werden zu einem Film zusammengeführt – über den Titel, den Originaltitel oder Haupt-/Untertitel («The Hunger Games: Sunrise on the Reaping» = «Die Tribute von Panem – Sunrise on the Reaping»), sofern Dauer und Jahr nicht widersprechen.
- **Sprache** wird vereinheitlicht: `D`, `Dialekt`, `E/d/f` (Englisch mit deutschen und französischen Untertiteln), `OV/d` usw. Deutsch und Dialekt sind grün markiert.
- **Pathé über OutNow:** OutNow hat Reel im Dezember 2026 einen persönlichen Zugang gegeben (Bedingungen: höchstens alle 3 Stunden abfragen, OutNow als Quelle nennen). Der Schlüssel gehört nicht ins Repo: auf der NAS in die Datei `.env` im Reel-Ordner eine Zeile `OUTNOW_TOKEN=…` eintragen, dann `sudo docker compose up -d`. Reel zeigt dann «Pathé-Programm via OutNow».
- **Pathé über search.ch (zweiter Ersatz):** search.ch erlaubt Herunterladen für den persönlichen, nicht kommerziellen Gebrauch, verbietet aber Zugriffe, die den Dienst belasten, und das Reproduzieren der Inhalte – eine Grauzone. Darum bewusst zurückhaltend: einmal pro Nacht, nur das Westside, ehrliche Kennung, Quellenangabe in Reel, keine Plakate. Ausschalten: im Reel-Ordner auf der NAS eine Datei `.env` mit der Zeile `SOURCES_OFF=pathe,searchch` anlegen und `sudo docker compose up -d` (die Datei bleibt bei Updates erhalten). Sperrt search.ch oder ändert es die Regeln, ausschalten. Läuft Pathé direkt (`pathe` nicht in `SOURCES_OFF`), wird search.ch nicht abgefragt.
- Cineman sperrt automatische Zugriffe und wird nicht abgefragt.

**Quellen von Hand prüfen** (z.B. nach der Installation oder wenn eine Quelle rot ist):
```sh
sudo docker exec reel node server/fetch-once.js
```
Zeigt pro Quelle Filme und Vorstellungen oder den Fehler – ohne etwas zu speichern.

## 1. Lokal starten (Windows)

1. [Node.js](https://nodejs.org) (LTS, ab Version 20) installieren.
2. Repo herunterladen oder klonen.
3. `start.bat` doppelklicken – der Browser öffnet <http://localhost:8086>. Beim ersten Start holt Reel nach 10 Sekunden das Programm (rund eine Minute).

Alternativ im Terminal: `npm start` (Port ändern mit `set PORT=3000`).

## 2. Betrieb auf der Synology DS218+

Gleich wie Flux und Bracket – **Container Manager** (DSM 7.2). Reel nutzt Port **8086** (Kässeli 8080, Reisli 8081, Bracket 8082, Flux 8084).

1. Per SSH auf die NAS und das Repo klonen:
   ```sh
   sudo git clone https://github.com/chfelser-hash/reel.git /volume1/docker/reel
   ```
2. Image bauen und starten – direkt per SSH:
   ```sh
   cd /volume1/docker/reel && sudo docker compose up -d --build
   ```
   Oder im Container Manager → **Projekt** → **Erstellen**
   - Projektname: `reel`
   - Pfad: `/docker/reel`
   - Quelle: «Vorhandene docker-compose.yml verwenden»
   - Erstellen – das Image wird auf der NAS gebaut und gestartet.
3. Im Heimnetz `http://<IP-der-NAS>:8086` öffnen. Reel fragt nach dem **Einrichtungscode** – er steht im Protokoll:
   ```sh
   sudo docker logs reel
   ```
   (Zeile «Einrichtungscode: XXXX-XXXX»). Name und Passwort wählen – dieses erste Konto ist Admin. Reel holt das Programm beim ersten Start von selbst; unter «Einstellungen → Quellen» siehst du, ob Quinnie, Cinedome und Rex grün sind.

Die Merkliste liegt in `/docker/reel/data` und wird von Hyper Backup mitgesichert, wenn der Ordner `docker` im Backup-Job ist. Zeitpunkt des nächtlichen Abrufs: `FETCH_AT` in `docker-compose.yml`.

## 3. Von unterwegs

- **Tailscale / VPN:** `http://<NAS>:8086` – nichts weiter nötig.
- **Cloudflare Tunnel:** Public Hostname anlegen (z.B. `reel.<deine-domain>`, Service HTTP, `<IP-der-NAS>:8086`). Cloudflare Access ist nicht nötig – Reel hat eigene Konten. Optional eine WAF-Regel «Land ≠ Schweiz → blockieren» gegen Bots (dann im Ausland nur über Tailscale).

### Konten

- **Freunde einladen:** «Einstellungen → Konten und Einladungen → Einladungslink erstellen». Der Link gilt 7 Tage und nur einmal; wer ihn öffnet, wählt Namen und Passwort.
- **Passwort vergessen:** Beim Konto «Passwort-Link» erstellen und weitergeben – Merkliste bleibt, alle Geräte werden abgemeldet.
- **Admin-Passwort vergessen** (und kein anderer Admin): auf der NAS
  ```sh
  sudo docker exec reel node server/reset-admin.js
  ```
  gibt einen Link zum Zurücksetzen aus. Geht nur direkt auf der NAS, nicht über das Internet.
- **Sicherheit:** Passwörter nur als scrypt-Hash; Anmeldung per Cookie (nicht für Skripte lesbar, über https nur verschlüsselt, 6 Monate gültig); nach 10 Fehlversuchen 15 Minuten gesperrt (pro Adresse und pro Name); schreibende Aufrufe brauchen einen eigenen Header (Schutz gegen fremde Webseiten); «Jetzt aktualisieren» höchstens alle 30 Minuten; Links und Bilder aus den Quellen nur über https; Inhalte der Kinos werden nie als HTML eingefügt.

**Als App installieren:** Android (Chrome): Menü ⋮ → «App installieren». Windows (Edge/Chrome): Installieren-Symbol in der Adressleiste. Installieren klappt über HTTPS (Cloudflare oder der eigene Proxy).

### Update

**Über die App:** «Einstellungen → Über Reel → Nach Updates suchen». Angeboten werden nur Versionen, die auf GitHub alle Tests bestanden haben. Reel sichert die Merkliste, holt den neuen Stand und startet von selbst neu; auch «zurück zu einer früheren Version» ist dort möglich.

**Von Hand:** `cd /volume1/docker/reel && sudo git pull && sudo docker compose up -d --build`. Nötig nur, wenn sich `Dockerfile` oder `docker-compose.yml` ändern – die Änderungsliste sagt es dann ausdrücklich.

## 4. Sicherung

Nur Konten, Merklisten und ausgeblendete Filme sind eigene Arbeit – das Programm holt Reel jede Nacht neu. Bei der ersten Änderung des Tages wird `data/backups/reel-JJJJ-MM-TT.json` angelegt (30 Tage), zusätzlich vor jedem Update. Die Sicherungen enthalten die Passwort-Hashes – nicht weitergeben.

## Qualität und Versionen

- **Version** in `package.json`, Änderungen in `CHANGELOG.md` (zu sehen unter «Einstellungen → Über Reel»). Fehlerkorrekturen → 1.0.**x**, neue Funktionen → 1.**x**.0, grosse Umbauten → **x**.0.0.
- **Tests:** Jede Quelle mit erfundenen Testdaten, die genau wie die echten Antworten der Kinos aufgebaut sind (`test/fixtures`, Daten immer relativ zu heute); Sprache, Alter, Genres, Titel und Zusammenführen; Filter, Tage und Gruppieren der Oberfläche; jeder API-Aufruf mit Erfolgs- und Fehlerfällen (auch: Quelle fällt aus); Update mit lokalem Git-Repo; Browser-Abläufe für die wichtigsten Wege. Mindest-Testabdeckung auf GitHub: Zeilen 80 %, Zweige 65 %, Funktionen 75 %.
- **Datenschutz-Check** bei jedem Push (`npm run privacy`). Eigene Begriffe als GitHub-Secret `PRIVATE_PATTERNS` (kommagetrennt) hinterlegen – nie im Repo.
- **Freigabe:** Ist alles grün, markiert GitHub die Version als `vX.Y.Z`. Nur solche Versionen bietet «Aktualisieren» in der App an.

## Technisches

| | |
|---|---|
| Server | `server/` – Node.js ohne Abhängigkeiten, REST-API unter `/api`, nächtlicher Abruf im Server (kein Cronjob nötig) |
| Quellen | `server/sources/` – je eine Datei pro Kino-Anbieter; `server/normalize.js` vereinheitlicht und führt zusammen |
| Oberfläche | `public/` – HTML/CSS/JavaScript-Module, PWA; Filter und Gruppieren in `public/js/reel.js` |
| Daten | `data/reel.json` (Konten mit Merkliste und ausgeblendeten Filmen, Einladungen, Sitzungen), `data/programm.json` (letzter Stand pro Quelle), `data/backups/` |
| Konfiguration | `PORT` (8086), `DATA_DIR` (./data), `FETCH_AT` (04:30, `off` = aus), `OUTNOW_TOKEN` (persönlicher OutNow-Schlüssel, nur in `.env`), `SOURCES_OFF` (`pathe` = Pathé über OutNow bzw. search.ch; `pathe,searchch` = Pathé nur als Link; leer = alle Quellen), `FETCH_COOLDOWN_MIN` (30), `LOGIN_MAX_FAILS` (10), `RESTART_ON_UPDATE`, `UPDATE_ENABLED` |
| Tests | `npm test` (schnell: Quellen, Zusammenführen, Filter), `npm run test:e2e` (API, Update, Browser – braucht Playwright), `npm run test:coverage` (alles mit Testabdeckung) |
