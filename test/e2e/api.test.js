// Jeder API-Aufruf mit Erfolgs- und Fehlerfällen – nur erfundene Kinodaten aus test/fixtures
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startServer, apiClient } from './helpers.js';

let srv, api;
const data = async () => (await api('GET', '/api/data')).data;

before(async () => {
  srv = await startServer();
  api = apiClient(srv.base);
});
after(() => srv.stop());

test('Erster Start: noch kein Programm, Status und leere Daten', async () => {
  const s = (await api('GET', '/api/status')).data;
  assert.match(s.version, /^\d+\.\d+\.\d+$/);
  assert.equal(s.fetchedAt, null);
  const d = await data();
  assert.deepEqual(d.shows, []);
  assert.deepEqual(d.watch, []);
  assert.equal(d.cinemas.length, 9);
  assert.equal(d.fetchAt, 'off');
  assert.ok(d.sources.every((x) => x.ok === null));
});

test('Programm holen: alle vier Quellen, gleiche Filme zusammengeführt', async () => {
  await srv.fetchProgram();
  const d = await data();
  assert.ok(d.fetchedAt);
  assert.deepEqual(d.sources.map((s) => [s.id, s.ok]), [['pathe', true], ['cinedome', true], ['quinnie', true], ['rex', true]]);
  const neb = d.films.nebelhorn;
  assert.equal(neb.title, 'Nebelhorn');
  assert.deepEqual(Object.keys(neb.links).sort(), ['cinedome', 'pathe', 'quinnie']);
  const nebShows = d.shows.filter((s) => s.film === 'nebelhorn');
  assert.deepEqual([...new Set(nebShows.map((s) => s.cinema))].sort(), ['bubenberg', 'camera', 'cinedome', 'movie', 'pathe']);
  // Haupt-/Untertitel: Pathé (englisch) und Quinnie (deutsch) sind derselbe Film
  assert.deepEqual(new Set(d.shows.filter((s) => s.film === 'the-glass-orchard-second-harvest').map((s) => s.cinema)), new Set(['pathe', 'club']));
  assert.ok(d.shows.some((s) => s.cinema === 'kellerkino' && s.lang.label === 'Dialekt/f'));
  // Kommt erst noch: ohne Vorstellungen, aber mit Kinostart in der Zukunft → bleibt für die Vorschau
  assert.ok(d.films.sternenstaub.release > d.today);
  // Sortiert nach Beginn
  const starts = d.shows.map((s) => s.start);
  assert.deepEqual(starts, [...starts].sort());
});

test('Gleiche Version: Abfrage mit rev liefert nur «same»', async () => {
  const d = await data();
  const same = (await api('GET', `/api/data?rev=${d.rev}&fetching=false&today=${d.today}`)).data;
  assert.equal(same.same, true);
  const other = (await api('GET', `/api/data?rev=${d.rev}&fetching=true&today=${d.today}`)).data;
  assert.equal(other.same, undefined);
});

test('Merkliste: merken, doppelt, entfernen, Fehler', async () => {
  assert.equal((await api('POST', '/api/watch', { id: 'nebelhorn' })).status, 200);
  assert.equal((await api('POST', '/api/watch', { id: 'nebelhorn' })).status, 200);
  let d = await data();
  assert.equal(d.watch.length, 1);
  assert.equal(d.watch[0].title, 'Nebelhorn');
  assert.equal((await api('POST', '/api/watch', { id: 'Böse ID!' })).status, 400);
  assert.equal((await api('POST', '/api/watch', {})).status, 400);
  // Auch Filme, die (noch) nicht im Programm sind, lassen sich merken
  assert.equal((await api('POST', '/api/watch', { id: 'kommt-noch', title: 'Kommt noch' })).status, 200);
  assert.equal((await api('DELETE', '/api/watch/kommt-noch')).status, 200);
  assert.equal((await api('DELETE', '/api/watch/kommt-noch')).status, 404);
  d = await data();
  assert.deepEqual(d.watch.map((w) => w.id), ['nebelhorn']);
  // gespeichert in reel.json, mit Tagessicherung
  const saved = JSON.parse(fs.readFileSync(path.join(srv.dataDir, 'reel.json'), 'utf8'));
  assert.deepEqual(saved.watch.map((w) => w.id), ['nebelhorn']);
  assert.ok(fs.readdirSync(path.join(srv.dataDir, 'backups')).some((f) => /^reel-\d{4}-\d{2}-\d{2}\.json$/.test(f)));
});

test('Ausblenden: gesehen / interessiert nicht, wieder anzeigen, Fehler', async () => {
  await api('POST', '/api/watch', { id: 'the-glass-orchard-second-harvest' });
  assert.equal((await api('POST', '/api/hidden', { id: 'the-glass-orchard-second-harvest', reason: 'seen' })).status, 200);
  let d = await data();
  assert.deepEqual(d.hidden.map((x) => [x.id, x.reason, x.title]), [['the-glass-orchard-second-harvest', 'seen', 'The Glass Orchard: Second Harvest']]);
  assert.ok(!d.watch.some((w) => w.id === 'the-glass-orchard-second-harvest'), 'gesehen → von der Merkliste');
  // umstellen auf «interessiert nicht» ersetzt den Eintrag
  assert.equal((await api('POST', '/api/hidden', { id: 'the-glass-orchard-second-harvest', reason: 'skip' })).status, 200);
  d = await data();
  assert.deepEqual(d.hidden.map((x) => x.reason), ['skip']);
  assert.equal((await api('POST', '/api/hidden', { id: 'nebelhorn', reason: 'egal' })).status, 400);
  assert.equal((await api('POST', '/api/hidden', { id: 'Böse!', reason: 'seen' })).status, 400);
  assert.equal((await api('DELETE', '/api/hidden/the-glass-orchard-second-harvest')).status, 200);
  assert.equal((await api('DELETE', '/api/hidden/the-glass-orchard-second-harvest')).status, 404);
  assert.deepEqual((await data()).hidden, []);
});

test('Quelle fällt aus: letzter Stand bleibt, Fehler wird angezeigt', async () => {
  const before = (await data()).shows.filter((s) => s.source === 'pathe').length;
  srv.setFixture('GET https://www.pathe.ch/api/cinema/cinema-pathe-westside/shows?language=de', '!antwortet mit Fehler 403 (Zugriff gesperrt)');
  srv.setFixture('GET https://backbone.rexbern.ch/api/halls', 'quinnie-home.html'); // kaputte Antwort (kein JSON)
  await srv.fetchProgram();
  const d = await data();
  const pathe = d.sources.find((s) => s.id === 'pathe');
  assert.equal(pathe.ok, false);
  assert.match(pathe.error, /403/);
  assert.ok(pathe.lastSuccess < pathe.lastTry || pathe.lastSuccess <= Date.now());
  assert.equal(d.shows.filter((s) => s.source === 'pathe').length, before);
  assert.equal(d.sources.find((s) => s.id === 'rex').ok, false);
  assert.equal(d.sources.find((s) => s.id === 'quinnie').ok, true);
  assert.match(srv.log(), /Pathé Westside – Fehler/);
});

test('Schutz: schreibende Aufrufe brauchen den Header, kaputtes JSON, zu gross, unbekannt', async () => {
  assert.equal((await api('POST', '/api/watch', { id: 'nebelhorn' }, { 'X-Reel': '' })).status, 403);
  assert.equal((await api('POST', '/api/fetch', undefined, { 'X-Reel': '' })).status, 403);
  assert.equal((await api('POST', '/api/watch', '{kaputt')).status, 400);
  assert.equal((await api('POST', '/api/watch', JSON.stringify({ a: 'x'.repeat(70 * 1024) }))).status, 413);
  assert.equal((await api('GET', '/api/nichts')).status, 404);
  assert.equal((await api('PUT', '/api/watch/nebelhorn')).status, 404);
});

test('Statische Dateien: Oberfläche, Service Worker mit Version, Sicherheit', async () => {
  const res = await fetch(srv.base + '/');
  assert.equal(res.status, 200);
  assert.match(await res.text(), /<title>Reel/);
  assert.match(res.headers.get('content-security-policy'), /img-src 'self' data: https:/);
  const sw = await (await fetch(srv.base + '/sw.js')).text();
  assert.match(sw, /reel-shell-\d+\.\d+\.\d+/);
  assert.equal((await fetch(srv.base + '/film/nebelhorn')).status, 200); // ohne Endung → index.html
  assert.equal((await fetch(srv.base + '/nicht-da.js')).status, 404);
  assert.equal((await fetch(srv.base + '/%E0%A4%A.js')).status, 400);
  assert.equal((await fetch(srv.base + '/..%2fpackage.json')).status, 403);
  assert.equal((await fetch(srv.base + '/manifest.webmanifest')).headers.get('content-type'), 'application/manifest+json');
});

test('Update-Prüfung ohne Git-Klon: freundliche Meldung', async () => {
  const r = (await api('GET', '/api/update')).data;
  assert.equal(typeof r.enabled, 'boolean');
  assert.ok(r.current);
});
