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
});
after(() => srv.stop());

test('Erster Start: einrichten nur mit dem Code aus dem Protokoll', async () => {
  const anon = apiClient(srv.base);
  const s = (await anon('GET', '/api/status')).data;
  assert.match(s.version, /^\d+\.\d+\.\d+$/);
  assert.equal(s.needsSetup, true);
  assert.equal(s.me, null);
  assert.equal((await anon('GET', '/api/data')).status, 401);
  assert.match(srv.setupCode(), /^[A-Z0-9]{4}-[A-Z0-9]{4}$/);
  assert.equal((await anon('POST', '/api/setup', { code: 'FALSCH00', name: 'Admin', password: 'geheim-123' })).status, 403);
  assert.equal((await anon('POST', '/api/setup', { code: srv.setupCode(), name: 'A', password: 'geheim-123' })).status, 400);
  assert.equal((await anon('POST', '/api/setup', { code: srv.setupCode(), name: 'Admin', password: 'kurz' })).status, 400);
  api = await srv.setupAdmin();
  assert.equal((await anon('POST', '/api/setup', { code: srv.setupCode(), name: 'Zweiter', password: 'geheim-123' })).status, 403);
  const st = (await api('GET', '/api/status')).data;
  assert.equal(st.needsSetup, false);
  assert.deepEqual([st.me.name, st.me.admin], ['Admin', true]);
});

test('Nach dem Einrichten: noch kein Programm, leere Listen', async () => {
  const d = await data();
  assert.deepEqual(d.shows, []);
  assert.deepEqual(d.watch, []);
  assert.equal(d.cinemas.length, 9);
  assert.equal(d.fetchAt, 'off');
  assert.ok(d.sources.every((x) => x.ok === null));
});

test('Programm holen: alle vier Quellen, gleiche Filme zusammengeführt', async () => {
  await srv.fetchProgram(api);
  const d = await data();
  assert.ok(d.fetchedAt);
  assert.deepEqual(d.sources.map((s) => [s.id, s.ok]), [['pathe', true], ['outnow', null], ['searchch', null], ['cinedome', true], ['quinnie', true], ['rex', true]]);
  // Pathé direkt an → der Ersatz über search.ch ist aus und nicht doppelt da
  assert.equal(d.sources[1].off, true);
  assert.equal(d.sources[2].off, true);
  assert.ok(!d.shows.some((s) => s.source === 'searchch'));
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
  assert.equal(saved.schema, 2);
  assert.deepEqual(saved.users[0].watch.map((w) => w.id), ['nebelhorn']);
  assert.ok(!JSON.stringify(saved).includes('geheim-123'), 'Passwort nie im Klartext');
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
  await srv.fetchProgram(api);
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
  assert.equal((await apiClient(srv.base)('POST', '/api/watch', { id: 'nebelhorn' })).status, 401);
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

test('Einladung, eigene Listen pro Konto, Rechte', async () => {
  const inv = (await api('POST', '/api/invites', { note: 'Anna' })).data;
  assert.match(inv.token, /^[\w-]{20,}$/);
  const anna = apiClient(srv.base);
  assert.deepEqual((await anna('GET', `/api/invite/${inv.token}`)).data.kind, 'new');
  assert.equal((await anna('POST', `/api/invite/${inv.token}`, { name: 'admin', password: 'passwort-1' })).status, 409, 'Name schon vergeben (gross/klein egal)');
  assert.equal((await anna('POST', `/api/invite/${inv.token}`, { name: 'Anna', password: 'passwort-1' })).status, 200);
  assert.equal((await anna('GET', `/api/invite/${inv.token}`)).status, 404, 'nur einmal verwendbar');
  // eigene Merkliste
  await anna('POST', '/api/watch', { id: 'sternenstaub' });
  const ad = (await api('GET', '/api/data')).data;
  const an = (await anna('GET', '/api/data')).data;
  assert.deepEqual(an.watch.map((w) => w.id), ['sternenstaub']);
  assert.ok(!ad.watch.some((w) => w.id === 'sternenstaub'));
  assert.equal(an.me.admin, false);
  assert.equal(an.sources[0].error, undefined, 'Fehler der Quellen nur für Admins');
  assert.equal(an.nextFetchAllowed, null);
  // Anzeige-Einstellungen pro Konto
  assert.equal(an.prefs, null);
  const pr = await anna('PUT', '/api/me/prefs', { filters: { cinemas: ['rex', 'kellerkino'], lang: 'all' }, view: 'alle', sort: 'naechste' });
  assert.equal(pr.status, 200);
  assert.deepEqual((await anna('GET', '/api/data')).data.prefs.filters.cinemas, ['rex', 'kellerkino']);
  assert.equal((await api('GET', '/api/data')).data.prefs, null, 'nur für Anna');
  assert.equal((await apiClient(srv.base)('PUT', '/api/me/prefs', {})).status, 401);
  // keine Admin-Funktionen
  for (const [m, u] of [['POST', '/api/fetch'], ['GET', '/api/users'], ['POST', '/api/invites'], ['GET', '/api/update'], ['POST', '/api/update']]) {
    assert.equal((await anna(m, u, m === 'POST' ? {} : undefined)).status, 403, `${m} ${u}`);
  }
  const users = (await api('GET', '/api/users')).data.users;
  const annaId = users.find((u) => u.name === 'Anna').id;
  assert.equal(users.find((u) => u.name === 'Anna').watch, 1);
  // Admin machen und wieder entziehen; letzter Admin bleibt
  assert.equal((await api('PUT', `/api/users/${annaId}`, { admin: true })).status, 200);
  assert.equal((await anna('GET', '/api/users')).status, 200);
  assert.equal((await api('PUT', `/api/users/${annaId}`, { admin: 'ja' })).status, 400);
  assert.equal((await api('PUT', `/api/users/${annaId}`, { admin: false })).status, 200);
  const adminId = users.find((u) => u.name === 'Admin').id;
  assert.equal((await api('PUT', `/api/users/${adminId}`, { admin: false })).status, 400);
  assert.equal((await api('DELETE', `/api/users/${adminId}`)).status, 400);
  assert.equal((await api('PUT', '/api/users/000000000000', { admin: true })).status, 404);
});

test('Anmelden, Bremse, Passwort ändern, Passwort-Link, Abmelden, Löschen', async () => {
  const users = (await api('GET', '/api/users')).data.users;
  const annaId = users.find((u) => u.name === 'Anna').id;
  const a2 = apiClient(srv.base);
  assert.equal((await a2('POST', '/api/login', { name: 'anna', password: 'falsch-falsch' })).status, 401);
  assert.equal((await a2('POST', '/api/login', { name: 'Niemand', password: 'egal-egal' })).status, 401);
  const ok = await a2('POST', '/api/login', { name: 'ANNA', password: 'passwort-1' });
  assert.equal(ok.status, 200);
  assert.match(ok.headers.get('set-cookie'), /HttpOnly; SameSite=Lax; Max-Age=15552000/);
  assert.doesNotMatch(ok.headers.get('set-cookie'), /Secure/);
  const https = await apiClient(srv.base)('POST', '/api/login', { name: 'Anna', password: 'passwort-1' }, { 'X-Forwarded-Proto': 'https' });
  assert.match(https.headers.get('set-cookie'), /; Secure/);
  // Passwort ändern: andere Geräte abgemeldet, dieses bleibt
  assert.equal((await a2('PUT', '/api/me/password', { old: 'falsch', password: 'passwort-2' })).status, 400);
  assert.equal((await a2('PUT', '/api/me/password', { old: 'passwort-1', password: 'passwort-2' })).status, 200);
  assert.equal((await a2('GET', '/api/data')).status, 200);
  // Passwort-Link vom Admin
  const link = (await api('POST', '/api/invites', { userId: annaId })).data;
  assert.equal((await api('POST', '/api/invites', { userId: 'ffffffffffff' })).status, 404);
  const a3 = apiClient(srv.base);
  const info = (await a3('GET', `/api/invite/${link.token}`)).data;
  assert.deepEqual([info.kind, info.name], ['reset', 'Anna']);
  assert.equal((await a3('POST', `/api/invite/${link.token}`, { password: 'passwort-3' })).status, 200);
  assert.equal((await a2('GET', '/api/data')).status, 401, 'nach neuem Passwort überall abgemeldet');
  assert.deepEqual((await a3('GET', '/api/data')).data.watch.map((w) => w.id), ['sternenstaub'], 'Listen bleiben');
  // offene Links: anlegen, auflisten, löschen
  const extra = (await api('POST', '/api/invites', {})).data;
  assert.ok((await api('GET', '/api/users')).data.invites.some((i) => i.token === extra.token));
  assert.equal((await api('DELETE', `/api/invites/${extra.token}`)).status, 200);
  assert.equal((await api('DELETE', `/api/invites/${extra.token}`)).status, 404);
  assert.equal((await a3('GET', `/api/invite/${extra.token}`)).status, 404);
  // Abmelden
  assert.match((await a3('POST', '/api/logout')).headers.get('set-cookie'), /Max-Age=0/);
  assert.equal((await a3('GET', '/api/data')).status, 401);
  // Bremse: nach 8 Fehlversuchen (im Betrieb 10) gesperrt (auch mit richtigem Passwort)
  const a4 = apiClient(srv.base);
  for (let i = 0; i < 8; i++) await a4('POST', '/api/login', { name: 'Anna', password: 'nein-nein' + i }, { 'CF-Connecting-IP': '203.0.113.9' });
  const locked = await a4('POST', '/api/login', { name: 'Anna', password: 'passwort-3' }, { 'CF-Connecting-IP': '203.0.113.10' });
  assert.equal(locked.status, 429, 'Name gesperrt, auch von anderer Adresse');
  assert.match(locked.data.error, /Zu viele Fehlversuche/);
  // Konto löschen
  assert.equal((await api('DELETE', `/api/users/${annaId}`)).status, 200);
  assert.ok(!(await api('GET', '/api/users')).data.users.some((u) => u.name === 'Anna'));
});

test('Notfall: Admin-Link nur direkt auf dem Server', async () => {
  const anon = apiClient(srv.base);
  assert.equal((await anon('POST', '/api/local/reset-admin', undefined, { 'CF-Connecting-IP': '203.0.113.5' })).status, 403);
  const r = await anon('POST', '/api/local/reset-admin');
  assert.equal(r.status, 200);
  assert.equal(r.data.name, 'Admin');
  assert.match(r.data.path, /^\/#einladung\/[\w-]+$/);
  assert.equal((await anon('GET', '/api/invite/' + r.data.path.split('/').pop())).data.kind, 'reset');
});

test('Update-Prüfung ohne Git-Klon: freundliche Meldung', async () => {
  const r = (await api('GET', '/api/update')).data;
  assert.equal(typeof r.enabled, 'boolean');
  assert.ok(r.current);
});
