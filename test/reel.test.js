// Schnelle Tests ohne Server: Hilfen, Vereinheitlichen, Zusammenführen, alle Quellen mit erfundenen
// Testdaten (aufgebaut wie die echten Antworten der Kinos) und die Filter/Gruppierung der Oberfläche.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { decode, htmlText, parseDate, toLocal, zurichNow, addDays, int, createGetter, createFixtureGetter } from '../server/util.js';
import { parseLang, makeLang, normAge, normGenres, titleKey, titleKeys, smartCase, slug, mergeAll, originalGerman, safeUrl, CINEMAS } from '../server/normalize.js';
import * as auth from '../server/auth.js';
import * as quinnie from '../server/sources/quinnie.js';
import * as pathe from '../server/sources/pathe.js';
import * as blue from '../server/sources/blue.js';
import * as rex from '../server/sources/rex.js';
import * as searchch from '../server/sources/searchch.js';
import * as outnow from '../server/sources/outnow.js';
import { createFetcher, buildProgram, SOURCES, offFromEnv, effectiveOff } from '../server/fetcher.js';
import { Store, migrate, cleanLists, cleanPrefs } from '../server/store.js';
import * as R from '../public/js/reel.js';

const FIX = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');
const today = zurichNow().date;
const fill = (s) => s.replace(/\{\{D(\d+)\}\}/g, (_, n) => addDays(today, Number(n)));
const fx = (name) => fill(fs.readFileSync(path.join(FIX, name), 'utf8'));
const fxj = (name) => JSON.parse(fx(name));
const get = createFixtureGetter(FIX);

// ---------- Hilfen ----------
test('HTML: Entitäten und Text', () => {
  assert.equal(decode('Tom &amp; Jerry &#8211; &#x41; &uuml; &nbsp;&unbekannt;'), 'Tom & Jerry – A ü  &unbekannt;');
  assert.equal(decode('&#0;'), '&#0;');
  assert.equal(htmlText('<p>Eins<br>zwei</p><div>  drei  </div>'), 'Eins\nzwei\ndrei');
  assert.equal(htmlText('a &lt;i&gt;b&lt;/i&gt;'), 'a b');
  assert.equal(htmlText(null), '');
});

test('Datum und Zeit', () => {
  assert.equal(parseDate('19. November 2026'), '2026-11-19');
  assert.equal(parseDate('1.3.2027'), '2027-03-01');
  assert.equal(parseDate('2026-12-24T00:00:00Z'), '2026-12-24');
  assert.equal(parseDate('irgendwann'), null);
  assert.equal(parseDate('5. Brumaire 2026'), null);
  assert.equal(toLocal('2026-11-30 12:30:00'), '2026-11-30T12:30');
  assert.equal(toLocal('2026-11-30T14:30:00+01:00'), '2026-11-30T14:30');
  assert.equal(toLocal('2026-07-01T10:00:00.000Z'), '2026-07-01T12:00'); // Sommerzeit
  assert.equal(toLocal('Mon Nov 30 2026 13:45:00 GMT+0100'), '2026-11-30T13:45');
  assert.equal(toLocal('quatsch'), null);
  assert.match(zurichNow().stamp, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
  assert.equal(zurichNow(Date.UTC(2026, 11, 31, 23, 30)).date, '2027-01-01');
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(int('108 Minuten'), 108);
  assert.equal(int(''), null);
});

test('Abruf: Kennung, Pause pro Anbieter, Fehler verständlich', async () => {
  const calls = [];
  const fake = async (url, opts) => {
    calls.push({ url, t: Date.now(), ua: opts.headers['User-Agent'] });
    if (url.includes('/403')) return new Response('nein', { status: 403 });
    if (url.includes('/text')) return new Response('<html>');
    if (url.includes('/down')) throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ENOTFOUND' } });
    return new Response('{"ok":1}');
  };
  const g = createGetter({ delayMs: 60, fetchImpl: fake });
  assert.deepEqual(await g('https://a.example/x'), { ok: 1 });
  assert.deepEqual(await g('https://a.example/y'), { ok: 1 });
  assert.equal(await g('https://a.example/text', { as: 'text' }), '<html>');
  assert.ok(calls[1].t - calls[0].t >= 50, 'Pause zwischen zwei Anfragen');
  assert.match(calls[0].ua, /^Reel\//);
  await assert.rejects(g('https://a.example/403'), /Fehler 403 \(Zugriff gesperrt\)/);
  await assert.rejects(g('https://a.example/text'), /keine gültigen Daten/);
  await assert.rejects(g('https://b.example/down'), /nicht erreichbar \(ENOTFOUND\)/);
  // (echtes fetch hält die Verbindung offen; hier hält ein Timer den Test am Leben)
  const slow = createGetter({ delayMs: 0, timeoutMs: 20, fetchImpl: (u, o) => new Promise((_, rej) => { const keep = setTimeout(() => {}, 2000); o.signal.addEventListener('abort', () => { clearTimeout(keep); rej(o.signal.reason); }); }) });
  await assert.rejects(slow('https://c.example/'), /Zeitüberschreitung/);
});

test('Testdaten-Abruf: Platzhalter, unbekannte Adresse, simulierter Fehler', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'reel-fx-'));
  fs.writeFileSync(path.join(dir, 'index.json'), JSON.stringify({ 'GET https://x.example/{{D1}}': 'a.json', 'GET https://x.example/kaputt': '!antwortet mit Fehler 500' }));
  fs.writeFileSync(path.join(dir, 'a.json'), '{"tag":"{{D0}}"}');
  const g = createFixtureGetter(dir);
  assert.deepEqual(await g(`https://x.example/${addDays(today, 1)}`), { tag: today });
  await assert.rejects(g('https://x.example/nichts'), /404/);
  await assert.rejects(g('https://x.example/kaputt'), /Fehler 500/);
  fs.rmSync(dir, { recursive: true, force: true });
});

// ---------- Vereinheitlichen ----------
test('Sprache: alle Schreibweisen der Kinos', () => {
  const l = (s) => parseLang(s).label;
  assert.equal(l('D'), 'D');
  assert.equal(l('Ov/df'), 'OV/d/f');
  assert.equal(l('OV/d/f/e'), 'OV/d/f/e');
  assert.equal(l('3D OV/dfe'), 'OV/d/f/e');
  assert.deepEqual(parseLang('3D E/df').formats, ['3D']);
  assert.equal(l('It/df'), 'I/d/f');
  assert.equal(l('Jap./d'), 'Jap/d');
  assert.equal(l('OV+D/d'), 'OV+D/d');
  assert.equal(l('UK/e'), 'UK/e');
  assert.equal(l('Musik'), 'Musik');
  assert.equal(l('Dialekt'), 'Dialekt');
  assert.equal(l('OV/​d/​e'), 'OV/d/e');
  assert.equal(l(''), '');
  assert.deepEqual(parseLang('IMAX 2D').formats, ['IMAX']);
  assert.equal(parseLang('Dialekt/f').de, true);
  assert.equal(parseLang('F/d').de, false);
  assert.deepEqual(makeLang('E', ['d'], ['3D', '3D']), { label: 'E/d', audio: 'E', subs: ['d'], de: false, formats: ['3D'] });
});

test('Altersfreigabe, Genres', () => {
  assert.equal(normAge('12 (16)'), '12 (16)');
  assert.equal(normAge('6/6'), '6');
  assert.equal(normAge('12/14'), '12 (14)');
  assert.equal(normAge('Ab 16 (18) J.'), '16 (18)');
  assert.equal(normAge('16 (16)'), '16');
  assert.equal(normAge(''), '');
  assert.equal(normAge(undefined), '');
  assert.deepEqual(normGenres(['Comedy', 'Fiction', 'Komödie', 'Science Fiction', 'Dokumentation', '', 'Neo-Noir']), ['Komödie', 'Sci-Fi', 'Dokumentarfilm', 'Neo-noir']);
});

test('Titel: Schlüssel, Teile, Schreibweise', () => {
  assert.equal(titleKey('Die Odyssee (OV)'), 'die odyssee');
  assert.equal(titleKey('Café Müller & Söhne – Vorpremiere'), 'cafe muller und sohne');
  assert.equal(titleKey('Straße'), 'strasse');
  assert.deepEqual(titleKeys('The Hunger Games: Sunrise on the Reaping', '', null), ['the hunger games sunrise on the reaping', 'the hunger games', 'sunrise on the reaping']);
  assert.deepEqual(titleKeys('Dune: Part Three'), ['dune part three'], '«Part Three» allein ist kein Schlüssel');
  assert.deepEqual(titleKeys('Up: Go'), ['up go']); // zu kurze Teile zählen nicht
  assert.deepEqual(titleKeys('De Rägebogefisch'), ['de ragebogefisch', 'de raegebogefisch']);
  assert.ok(titleKeys('DE RAEGEBOGEFISCH').includes('de raegebogefisch'));
  assert.equal(smartCase('DIE TRIBUTE VON PANEM - SUNRISE ON THE REAPING'), 'Die Tribute von Panem - Sunrise on the Reaping');
  assert.equal(smartCase('ROCKY II'), 'Rocky II');
  assert.equal(smartCase("L'ÉTÉ DERNIER"), "L'été Dernier");
  assert.equal(smartCase('Normal geschrieben'), 'Normal geschrieben');
  assert.equal(smartCase('NAZA'), 'Naza');
  assert.equal(smartCase('M'), 'M');
  assert.equal(slug('Die Odyssee!'), 'die-odyssee');
  assert.equal(slug('!!!'), 'film');
});

test('Originalsprache deutsch? (für «keine Synchronfassungen»)', () => {
  assert.equal(originalGerman([{ originalLanguage: 'EN', country: 'Schweiz' }]), false);
  assert.equal(originalGerman([{ originalLanguage: 'DE' }]), true);
  assert.equal(originalGerman([{}, { country: 'Deutschland, 2026' }]), true);
  assert.equal(originalGerman([{ country: 'F/​CH' }]), true);
  assert.equal(originalGerman([{ country: 'UK/US' }]), false);
  assert.equal(originalGerman([{ country: 'Vereinigte Staaten von Amerika' }]), false);
  assert.equal(originalGerman([{ title: 'x' }]), null);
});

test('Zusammenführen: gleiche Titel ja, widersprüchliche Dauer oder Jahr nein', () => {
  const r = mergeAll([
    { source: 'rex', films: [{ ext: 'r1', title: 'KALT', duration: 90 }, { ext: 'r2', title: 'Remake', year: 1980 }], shows: [{ id: 'rex:1', film: 'r1', cinema: 'rex', start: '2030-01-01T20:00' }, { id: 'rex:x', film: 'fehlt', cinema: 'rex', start: '2030-01-01T21:00' }] },
    { source: 'pathe', films: [{ ext: 'p1', title: 'Kalt', duration: 92, poster: 'https://x.example/p.jpg', genres: ['Drama'] }, { ext: 'p2', title: 'Remake', year: 2026 }], shows: [{ id: 'pathe:1', film: 'p1', cinema: 'pathe', start: '2030-01-01T18:00' }] },
    { source: 'quinnie', films: [{ ext: 'q1', title: 'KALT', duration: 140 }], shows: [] },
  ]);
  assert.deepEqual(Object.keys(r.films).sort(), ['kalt', 'kalt-2', 'remake', 'remake-2']);
  // ä = ae: «De Rägebogefisch» (blue) und «DE RAEGEBOGEFISCH» (Quinnie) sind derselbe Film
  const u = mergeAll([
    { source: 'cinedome', films: [{ ext: 'b', title: 'De Rägebogefisch', duration: 69 }], shows: [] },
    { source: 'quinnie', films: [{ ext: 'q', title: 'DE RAEGEBOGEFISCH', duration: 70 }], shows: [] },
  ]);
  assert.deepEqual(Object.values(u.films).map((x) => x.title), ['De Rägebogefisch']);
  // Gleicher ganzer Titel: Dauer darf vor dem Start deutlich abweichen (150 vs. 140) – aber Teil 1/2/3 bleiben getrennt
  const dune = mergeAll([
    { source: 'cinedome', films: [{ ext: 'b3', title: 'Dune: Part Three', duration: 150, year: 2026 }], shows: [] },
    { source: 'quinnie', films: [{ ext: 'q1', title: 'DUNE: PART ONE', duration: 155, year: 2021 }, { ext: 'q2', title: 'DUNE: PART TWO', duration: 166, year: 2023 }, { ext: 'q3', title: 'DUNE: PART THREE', duration: 140, year: 2026 }], shows: [] },
  ]);
  assert.deepEqual(Object.values(dune.films).map((x) => x.title).sort(), ['Dune: Part One', 'Dune: Part Three', 'Dune: Part Two']);
  // Nur gleicher Untertitel: weiterhin streng
  const strict = mergeAll([
    { source: 'pathe', films: [{ ext: 'a', title: 'Sunrise on the Reaping', duration: 140 }], shows: [] },
    { source: 'quinnie', films: [{ ext: 'b', title: 'Panem - Sunrise on the Reaping', duration: 120 }], shows: [] },
  ]);
  assert.equal(Object.keys(strict.films).length, 2);
  assert.equal(r.films.kalt.poster, 'https://x.example/p.jpg');
  assert.deepEqual(Object.keys(r.films.kalt.links), []);
  assert.deepEqual(r.shows.map((s) => [s.film, s.source]), [['kalt', 'pathe'], ['kalt', 'rex']]);
  assert.equal(CINEMAS.length, 9);
});

// ---------- Quellen ----------
test('Quinnie: Schlüssel, Programm, Detailseite, Saal', async () => {
  assert.equal(quinnie.parseNonce(fx('quinnie-home.html')), 'ab12cd34ef');
  assert.throws(() => quinnie.parseNonce('<html></html>'), /nicht gefunden/);
  assert.throws(() => quinnie.parseNonce('var tiaktuellesprogramm_cfg = {"nonce":""};'), /leer/);
  assert.throws(() => quinnie.parseProgram({ success: false }), /nicht lesbar/);
  const p = quinnie.parseProgram(fxj('quinnie-program.json'));
  assert.equal(p.length, 2);
  assert.equal(p[0].shows[0].start, `${today}T19:45`);
  assert.deepEqual(p[0].shows[0].versionIDs, [10311]);
  assert.equal(quinnie.parseProgram({ success: true, data: { movies: [{ eventID: 1, name: 'X', shows: [{ showID: 2, date: '2030-01-01', time: '10:00:00' }] }] } })[0].shows[0].start, '2030-01-01T10:00');
  const ev = quinnie.parseEvent(fx('quinnie-event-500001.html'));
  assert.equal(ev.title, 'NEBELHORN');
  assert.deepEqual(ev.genres, ['Drama', 'Thriller']);
  assert.equal(ev.duration, 112);
  assert.equal(ev.year, 2026);
  assert.equal(ev.country, 'Schweiz');
  assert.equal(ev.release, '2026-11-06');
  assert.equal(ev.age, '12 (14)');
  assert.equal(ev.director, 'Anna Beispiel');
  assert.equal(ev.cast, 'Max Muster, Erika Muster');
  assert.equal(ev.synopsis, 'Ein Leuchtturmwärter & seine Tochter warten auf ein Schiff, das nie ankommt.');
  assert.equal(ev.trailer, 'https://www.youtube.com/watch?v=abcdefghijk');
  assert.deepEqual(ev.shows['7000002'], { lang: 'D', venue: 'cineMovie 2' });
  assert.deepEqual(quinnie.venue('cineMovie 3', 100020), { cinema: 'movie', hall: '3' });
  assert.deepEqual(quinnie.venue(undefined, 999), { cinema: null, hall: null });
  const r = await quinnie.load(get);
  // Vorstellung 7000003 fehlt auf der Detailseite → Sprache aus der Nummer, Kino aus der Kino-Nummer
  const s3 = r.shows.find((s) => s.id === 'quinnie:7000003');
  assert.equal(s3.cinema, 'camera');
  assert.equal(s3.lang.label, 'OV/d/f');
  assert.equal(r.shows.find((s) => s.id === 'quinnie:7000004').formats[0], '3D');
});

test('Pathé: Sprachversion, Saal, Film, Vorstellungen', async () => {
  const l = (v, t) => pathe.patheLang(v, t);
  assert.equal(l('de').label, 'D');
  assert.equal(l('de-sub-de').label, 'D/d');
  assert.equal(l('en-sub-de-fr').label, 'E/d/f');
  assert.equal(l('sub-de', ['Anglais']).label, 'E/d');
  assert.equal(l('sub-en', ['Coréen']).label, 'Kor/e');
  assert.equal(l('sub-de', []).label, 'OV/d');
  assert.equal(l('gsw').label, 'Dialekt');
  assert.equal(l('xx').label, 'XX');
  assert.deepEqual(l('de', ['imax', '4dx', '3D', 'ScreenX']).formats, ['IMAX', '4DX', '3D', 'ScreenX']);
  assert.equal(pathe.hallOf('Westside 10'), '10');
  assert.equal(pathe.hallOf('IMAX Westside'), 'IMAX');
  assert.equal(pathe.hallOf('Westside Lounge'), 'Lounge');
  assert.equal(pathe.hallOf(''), null);
  assert.throws(() => pathe.parseShowList({}), /nicht lesbar/);
  assert.equal(pathe.parseFilm('x', {}), null);
  const f = pathe.parseFilm('nebelhorn-90001', fxj('pathe-film-nebelhorn.json'));
  assert.equal(f.age, '12 (14)');
  assert.equal(f.url, 'https://www.pathe.ch/de/films/nebelhorn-90001');
  assert.equal(f.trailer, 'https://example.org/p/nebelhorn.mp4');
  const st = pathe.parseShowtimes('nebelhorn-90001', fxj('pathe-times-nebelhorn.json'));
  assert.equal(st.length, 3);
  assert.deepEqual(st[1].formats, ['IMAX']);
  assert.equal(st[1].hall, 'IMAX');
  assert.equal(st[0].id, 'pathe:VWESS111111');
  assert.deepEqual(pathe.parseShowtimes('x', { a: [{ time: 'nie' }], b: 'kaputt' }), []);
  const r = await pathe.load(get);
  assert.equal(r.films.length, 3);
  assert.equal(r.shows.length, 4);
});

test('blue Cinema: Sprache aus Feldern oder Text, nur Cinedome', async () => {
  assert.equal(blue.blueLang({ language: 'EN', subtitles: 'DE', subtitles2: 'FR' }).label, 'E/d/f');
  assert.equal(blue.blueLang({ language: 'GSW' }).label, 'Dialekt');
  assert.equal(blue.blueLang({ language: 'MIS' }).label, 'OV');
  assert.equal(blue.blueLang({ release: '3D / E/d/f' }).label, 'E/d/f');
  assert.deepEqual(blue.blueLang({ release: '3D / E/d/f' }).formats, ['3D']);
  assert.deepEqual(blue.blueLang({ language: 'DE', printType: 'IMAX 3D', screenFeatures: ['4DX'] }).formats, ['3D', 'IMAX', '4DX']);
  assert.throws(() => blue.parse({}), /nicht lesbar/);
  const r = blue.parse(fxj('blue.json'));
  assert.equal(r.films.length, 2);
  assert.equal(r.shows.length, 3, 'Vorstellung eines anderen Kinos fällt weg');
  assert.equal(r.shows.find((s) => s.id === 'cinedome:aaaa-2').hall, 'IMAX');
  assert.equal(r.films[0].age, '12');
  assert.deepEqual(r.films[0].altTitles, ['Foghorn']);
  await assert.rejects(blue.load(async () => ({ screenings: [], movies: [] })), /keine Vorstellungen/);
});

test('Rex: Säle, Agenda, Film mit Sprache pro Vorstellung', async () => {
  const halls = rex.parseHalls(fxj('rex-halls.json'));
  assert.deepEqual(halls[1], { cinema: 'rex', hall: '1' });
  assert.deepEqual(halls[3], { cinema: 'kellerkino', hall: null });
  assert.throws(() => rex.parseAgenda({ success: false }), /nicht lesbar/);
  const a = rex.parseAgenda(fxj('rex-agenda.json'));
  assert.equal(a.length, 3, 'Dauerbrenner ohne feste Zeit fällt weg');
  assert.equal(a[2].slug, null);
  assert.equal(rex.parseMovie({}), null);
  const m = rex.parseMovie(fxj('rex-movie-stille-wasser.json'));
  assert.equal(m.country, 'F/CH');
  assert.equal(m.age, '12 (14)');
  assert.equal(m.shows[9100001].lang, 'F/d');
  const r = await rex.load(get, { today });
  assert.equal(r.shows.find((s) => s.id === 'rex:9100001').lang.label, 'F/d');
  assert.equal(r.shows.find((s) => s.id === 'rex:9100001').note, 'Politkino!');
  assert.equal(r.shows.find((s) => s.id === 'rex:9100002').cinema, 'kellerkino');
  assert.equal(r.shows.find((s) => s.id === 'rex:9100002').lang.label, 'Dialekt/f');
  assert.equal(r.films.find((f) => f.ext === 'event-veranstaltungen/rex-quiz').title, 'REX QUIZ');
  await assert.rejects(rex.load(async (u) => (u.endsWith('/halls') ? { data: [] } : { success: true, data: [] }), { today }), /leer/);
});

// ---------- Abruf und Programm ----------
test('Abruf: Fehler einer Quelle lässt den alten Stand stehen; Programm ab heute', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'reel-store-'));
  const store = new Store(dir);
  let fail = false;
  const src = [{ id: 'eins', name: 'Eins', load: async () => { if (fail) throw new Error('kaputt'); return { films: [{ ext: 'a', title: 'Alpha' }, { ext: 'z', title: 'Zukunft', release: addDays(today, 30) }, { ext: 'o', title: 'Alt', release: '2020-01-01' }], shows: [{ id: 'x1', film: 'a', cinema: 'rex', start: `${today}T20:00` }, { id: 'x0', film: 'a', cinema: 'rex', start: `${addDays(today, -1)}T20:00` }] }; } }];
  const logs = [];
  const f = createFetcher({ store, get, sources: src, log: (m) => logs.push(m) });
  const run = f.run();
  assert.equal(f.isRunning(), true);
  assert.equal(f.run(), run, 'zweiter Aufruf wartet auf den ersten');
  await run;
  let p = buildProgram(store, src);
  assert.deepEqual(p.shows.map((s) => s.id), ['x1']);
  assert.deepEqual(Object.keys(p.films).sort(), ['alpha', 'zukunft']);
  assert.equal(p.sources[0].ok, true);
  fail = true;
  await f.run();
  p = buildProgram(store, src);
  assert.equal(p.sources[0].ok, false);
  assert.equal(p.sources[0].error, 'kaputt');
  assert.deepEqual(p.shows.map((s) => s.id), ['x1']);
  assert.match(logs.join('\n'), /Eins – Fehler: kaputt/);
  // gespeichert und beim nächsten Start wieder da
  const again = new Store(dir);
  assert.equal(again.program.sources.eins.ok, false);
  assert.equal(again.program.sources.eins.shows.length, 2);
  assert.match(again.snapshot('test'), /^test-/);
  assert.ok(again.listBackups().length >= 1);
  assert.equal(SOURCES.length, 6);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('Ausgeschaltete Quelle (Pathé): nicht geholt, nur als Link, Kinos ausgeblendet', async () => {
  assert.deepEqual([...offFromEnv(undefined)], ['pathe']);
  assert.deepEqual([...offFromEnv('')], []);
  assert.deepEqual([...offFromEnv(' pathe , rex ')], ['pathe', 'rex']);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'reel-off-'));
  const store = new Store(dir);
  const off = offFromEnv('pathe,searchch');
  const calls = [];
  const logged = (g) => async (url, o) => { calls.push(url); return g(url, o); };
  await createFetcher({ store, get: logged(get), off, log: () => {} }).run();
  assert.ok(calls.length > 0);
  assert.ok(!calls.some((u) => u.includes('pathe.ch') || u.includes('search.ch')), 'Pathé wird nicht abgefragt, auch nicht über search.ch');
  const p = buildProgram(store, SOURCES, zurichNow(), off);
  const pa = p.sources.find((s) => s.id === 'pathe');
  assert.equal(pa.off, true);
  assert.match(pa.url, /pathe\.ch/);
  assert.match(pa.reason, /sperrt/);
  assert.equal(pa.elsewhere, true, 'Pathé als Link «Nicht in Reel»');
  assert.equal(p.sources.find((s) => s.id === 'searchch').elsewhere, false, 'der Ersatz erscheint nicht als eigenes Kino');
  assert.ok(!p.cinemas.some((c) => c.id === 'pathe'));
  assert.equal(p.cinemas.length, 8);
  assert.ok(!p.shows.some((s) => s.source === 'pathe'));
  assert.equal(p.sources.find((s) => s.id === 'rex').url, 'https://www.rexbern.ch/programm');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('Daten: Listen aufräumen, alter Stand (ohne Konten) wird übernommen', () => {
  assert.deepEqual(migrate(null), { schema: 2, users: [], invites: [], sessions: [], legacy: null });
  const l = cleanLists({ watch: [{ id: 'a', title: 'A', addedAt: 5 }, { id: 'a' }, { id: '' }, null, { id: 7 }, { id: 'b' }], hidden: [{ id: 'a', reason: 'seen' }, { id: 'a', reason: 'skip' }, { id: 'b', reason: 'egal' }] });
  assert.deepEqual(l.watch.map((w) => w.id), ['a', 'b']);
  assert.deepEqual(l.hidden.map((x) => [x.id, x.reason]), [['a', 'seen']]);
  // Schema 1 → Listen warten unter «legacy» auf das erste Konto
  const m = migrate({ watch: [{ id: 'x' }], hidden: [] });
  assert.deepEqual(m.legacy.watch.map((w) => w.id), ['x']);
  assert.equal(migrate({ watch: [], hidden: [] }).legacy, null);
  // Schema 2: kaputte Konten, abgelaufene Einladungen/Sitzungen fallen weg
  const now = Date.now();
  const d = migrate({
    schema: 2,
    users: [{ id: 'u1', name: 'A', hash: 'h', salt: 's', admin: true, watch: [{ id: 'f' }] }, { id: 'u2', name: 'kaputt' }],
    invites: [{ token: 't1', expires: now + 1e6 }, { token: 't2', expires: now - 1 }, { token: 't3', userId: 'weg', expires: now + 1e6 }],
    sessions: [{ hash: 'x', userId: 'u1', expires: now + 1e6 }, { hash: 'y', userId: 'u1', expires: now - 1 }],
    legacy: { watch: [{ id: 'z' }] },
  });
  assert.deepEqual(d.users.map((u) => [u.id, u.watch.length]), [['u1', 1]]);
  assert.deepEqual(d.invites.map((i) => i.token), ['t1']);
  assert.deepEqual(d.sessions.map((x) => x.hash), ['x']);
  assert.deepEqual(d.legacy.watch.map((w) => w.id), ['z']);
  // Datei aus Version 1.2: alter Stand wird vor dem Umbau gesichert
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'reel-mig-'));
  fs.writeFileSync(path.join(dir, 'reel.json'), JSON.stringify({ schema: 1, watch: [{ id: 'alt' }], hidden: [] }));
  const st = new Store(dir);
  assert.equal(st.data.legacy.watch[0].id, 'alt');
  assert.ok(fs.existsSync(path.join(dir, 'backups', 'reel-vor-konten.json')));
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'reel.json'), 'utf8')).schema, 2);
  st.saveQuiet();
  fs.rmSync(dir, { recursive: true, force: true });
});

test('Anzeige-Einstellungen im Konto: aufräumen', () => {
  assert.equal(cleanPrefs(null), null);
  const p = cleanPrefs({ filters: { cinemas: ['rex', 'BÖSE<x>', 3], lang: 'xx', from: '19', formats: ['IMAX', 'VHS'], genre: 7 }, view: 'alle', sort: 'naechste', at: 5 });
  assert.deepEqual(p, { filters: { cinemas: ['rex'], lang: 'ov', from: 19, formats: ['IMAX'], genre: '', days: 7 }, view: 'alle', sort: 'naechste', at: 5 });
  assert.deepEqual(cleanPrefs({}).filters, { cinemas: [], lang: 'ov', from: 0, formats: [], genre: '', days: 7 });
  assert.equal(cleanPrefs({ filters: { days: '30' } }).filters.days, 30);
  assert.equal(cleanPrefs({ filters: { days: 0 } }).filters.days, 0, '0 = alles');
  assert.equal(cleanPrefs({ filters: { days: 99 } }).filters.days, 7);
  assert.equal(cleanPrefs({ view: 'x' }).view, 'film');
  assert.equal(migrate({ schema: 2, users: [{ id: 'u', name: 'A', hash: 'h', salt: 's', prefs: { view: 'zeit' } }] }).users[0].prefs.view, 'zeit');
});

test('Anmeldung: Passwort-Hash, Code, Namen, Cookies, Bremse', () => {
  const pw = auth.hashPassword('geheim-123');
  assert.equal(pw.hash.length, 128);
  assert.equal(auth.checkPassword('geheim-123', pw), true);
  assert.equal(auth.checkPassword('geheim-124', pw), false);
  assert.equal(auth.checkPassword('egal', null), false);
  assert.notEqual(auth.hashPassword('geheim-123').hash, pw.hash, 'eigenes Salz pro Passwort');
  assert.match(auth.setupCode(), /^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
  assert.equal(auth.sameCode('ab12-cd34', 'AB12CD34'), true);
  assert.equal(auth.sameCode('AB12CD35', 'AB12CD34'), false);
  assert.equal(auth.sameCode('', ''), false);
  assert.equal(auth.sameCode('x', null), false);
  assert.equal(auth.cleanName('  Anna   Muster '), 'Anna Muster');
  assert.throws(() => auth.cleanName('A'), /2 bis 30/);
  assert.throws(() => auth.cleanName('<b>xx'), /ungültige/);
  assert.throws(() => auth.cleanPassword('kurz'), /mindestens 8/);
  assert.throws(() => auth.cleanPassword('x'.repeat(201)), /zu lang/);
  assert.equal(auth.nameKey(' Anna '), 'anna');
  const req = (headers = {}) => ({ headers, socket: { remoteAddress: '::ffff:10.0.0.5' } });
  assert.equal(auth.readCookie(req({ cookie: 'a=1; reel_session=abc%3D; b=2' }), 'reel_session'), 'abc=');
  assert.equal(auth.readCookie(req(), 'reel_session'), null);
  assert.match(auth.sessionCookie(req({ 'cf-visitor': '{"scheme":"https"}' }), 'x'), /; Secure$/);
  assert.match(auth.sessionCookie(req(), null), /Max-Age=0$/);
  assert.equal(auth.clientIp(req()), '10.0.0.5');
  assert.equal(auth.clientIp(req({ 'cf-connecting-ip': '203.0.113.1' })), '203.0.113.1');
  assert.equal(auth.sha256('a').length, 64);
  assert.match(auth.newId(), /^[0-9a-f]{12}$/);
  const lim = auth.createLimiter({ max: 2, windowMs: 60e3 });
  lim.check('k');
  lim.fail('k'); lim.fail('k');
  assert.throws(() => lim.check('k'), /in 1 Minute nochmals/);
  lim.reset('k');
  lim.check('k');
  const short = auth.createLimiter({ max: 1, windowMs: -1 });
  short.fail('z'); short.fail('z');
  short.check('z'); // abgelaufen → wieder frei
});

test('Links aus den Quellen: nur https', () => {
  assert.equal(safeUrl('https://a.example/x y.jpg'), 'https://a.example/x%20y.jpg');
  assert.equal(safeUrl('http://a.example/'), null);
  assert.equal(safeUrl('javascript:alert(1)'), null);
  assert.equal(safeUrl('https://a.example/"><script>'), null);
  assert.equal(safeUrl(null), null);
  const r = mergeAll([{ source: 'rex', films: [{ ext: 'x', title: 'X', poster: 'data:image/png;base64,AAA', trailer: 'javascript:1', url: 'http://unsicher' }], shows: [{ id: 's', film: 'x', cinema: 'rex', start: '2030-01-01T20:00', url: 'javascript:alert(1)' }] }]);
  assert.equal(r.films.x.poster, undefined);
  assert.equal(r.films.x.trailer, undefined);
  assert.deepEqual(r.films.x.links, {});
  assert.equal(r.shows[0].url, null);
});

// ---------- Oberfläche (reine Funktionen) ----------
const film = (id, extra = {}) => ({ id, title: id[0].toUpperCase() + id.slice(1), genres: [], ...extra });
const show = (id, filmId, start, extra = {}) => ({ id, film: filmId, start, cinema: 'pathe', hall: '1', lang: { label: 'D', audio: 'D', subs: [], de: true }, formats: [], ...extra });
const D = '2030-05-06'; // ein Montag
const data = {
  cinemas: CINEMAS,
  films: { alpha: film('alpha', { genres: ['Drama'], director: 'Anna Beispiel', origDe: true }), beta: film('beta', { genres: ['Komödie'], release: '2030-05-02' }), ceta: film('ceta', { release: '2030-05-20' }), zeta: film('zeta', { release: '2030-05-08' }) },
  shows: [
    show('1', 'beta', `${D}T14:00`),
    show('2', 'alpha', `${D}T18:30`, { cinema: 'rex', lang: { label: 'E/d', audio: 'E', subs: ['d'], de: false } }),
    show('3', 'alpha', `${D}T21:15`, { formats: ['3D'] }),
    show('4', 'beta', `${R.addDays(D, 1)}T20:00`, { cinema: 'kellerkino', lang: { label: '', audio: '', subs: [], de: false } }),
    show('5', 'zeta', `${R.addDays(D, 1)}T19:00`),
  ],
};

test('Oberfläche: Datum und Anzeige', () => {
  assert.equal(R.fmtDay(D, D), 'Heute');
  assert.equal(R.fmtDay(R.addDays(D, 1), D), 'Morgen');
  assert.equal(R.fmtDay(R.addDays(D, 2), D), 'Mi 8.5.');
  assert.equal(R.fmtDateLong(D), 'Montag, 6. Mai');
  assert.equal(R.fmtDateLong('2031-01-02', D), 'Donnerstag, 2. Januar 2031');
  assert.equal(R.fmtRelease('2030-05-09', D), 'ab Do 9.5.');
  assert.equal(R.fmtRelease('2030-05-02', D), 'seit Do 2.5.');
  assert.equal(R.fmtDuration(112), '1 h 52');
  assert.equal(R.fmtDuration(45), '45 min');
  assert.equal(R.fmtDuration(null), '');
  assert.equal(R.fmtAge('12 (14)'), 'ab 12 (14)');
  assert.equal(R.fmtAge('0'), 'ohne Altersgrenze');
  assert.equal(R.fmtAge(''), '');
  assert.equal(R.localStamp(new Date(2030, 4, 6, 9, 5)), '2030-05-06T09:05');
  assert.equal(R.shiftMinutes('2030-05-06T00:05', -10), '2030-05-05T23:55');
  assert.equal(R.placeLabel({ cinema: 'pathe', hall: '9' }, CINEMAS), 'Pathé 9');
  assert.equal(R.placeLabel({ cinema: 'unbekannt' }, CINEMAS), 'unbekannt');
});

test('Oberfläche: Filter', () => {
  assert.deepEqual(R.cleanFilters(null), R.DEFAULT_FILTERS);
  assert.equal(R.DEFAULT_FILTERS.lang, 'ov', 'Standard: keine Synchronfassungen');
  const f = R.cleanFilters({ cinemas: ['rex', 3], lang: 'xx', from: '19', formats: ['3D', 'VHS'], genre: 'Drama', q: 'x'.repeat(100) });
  assert.deepEqual(f.cinemas, ['rex']);
  assert.equal(f.lang, 'ov');
  assert.equal(f.from, 19);
  assert.deepEqual(f.formats, ['3D']);
  assert.equal(f.q.length, 80);
  assert.equal(R.activeFilterCount(f), 5);
  assert.equal(R.activeFilterCount(R.cleanFilters({ lang: 'all' })), 0);
  const F = (patch) => R.cleanFilters({ lang: 'all', ...patch });
  const ids = (fl, now = `${D}T08:00`) => R.showsOfDay(data, fl, D, now).map((s) => s.id);
  assert.deepEqual(ids(F({})), ['1', '2', '3']);
  assert.deepEqual(ids(F({}), `${D}T14:09`), ['1', '2', '3'], 'bis 10 Minuten nach Beginn noch sichtbar');
  assert.deepEqual(ids(F({}), `${D}T14:11`), ['2', '3']);
  assert.deepEqual(ids(F({ lang: 'de' })), ['1', '3']);
  // Originalversion: E/d ja, deutsche Fassung eines deutschsprachigen Films (alpha) ja, Synchronfassung (beta) nein
  assert.deepEqual(ids(F({ lang: 'ov' })), ['2', '3']);
  assert.equal(R.isDubbed(data.shows[0], data.films.beta), true);
  assert.equal(R.isDubbed(data.shows[1], data.films.alpha), false);
  assert.deepEqual(ids(F({ from: 19 })), ['3']);
  assert.deepEqual(ids(F({ formats: ['3D'] })), ['3']);
  assert.deepEqual(ids(F({ cinemas: ['rex'] })), ['2']);
  assert.deepEqual(ids(F({ genre: 'Komödie' })), ['1']);
  assert.deepEqual(ids(F({ q: 'anna beisp' })), ['2', '3']);
  assert.deepEqual(ids(F({ q: '  ' })), ['1', '2', '3']);
  assert.equal(R.matchFilm(undefined, F({})), false);
  // Originalversion: Vorstellungen ohne Sprachangabe zählen nicht
  assert.deepEqual(R.showsOfDay(data, F({ lang: 'ov' }), R.addDays(D, 1), `${D}T08:00`).map((s) => s.id), []);
});

test('Oberfläche: Tage, Gruppieren, Genres, Vorschau, nächste Vorstellungen', () => {
  const f = R.cleanFilters({ lang: 'all' });
  assert.deepEqual(R.daysWithShows(data, f, `${D}T08:00`), [{ date: D, count: 3 }, { date: R.addDays(D, 1), count: 2 }]);
  assert.deepEqual(R.daysWithShows(data, R.cleanFilters({ lang: 'all', cinemas: ['kellerkino'] }), `${D}T08:00`), [{ date: R.addDays(D, 1), count: 1 }]);
  const g = R.groupByFilm(R.showsOfDay(data, f, D, `${D}T08:00`), data);
  assert.deepEqual(g.map((x) => x.film.id), ['alpha', 'beta']);
  assert.deepEqual(g[0].byCinema.map((c) => c.cinema), ['pathe', 'rex'], 'Kinos in fester Reihenfolge');
  assert.deepEqual(R.groupByFilm([show('x', 'fehlt', `${D}T10:00`)], data), []);
  assert.deepEqual(R.genresOf(data), ['Drama', 'Komödie']);
  const p = R.previewLists(data, D);
  assert.deepEqual(p.neu.map((x) => x.id), ['beta']);
  assert.deepEqual(p.bald.map((x) => x.id), ['zeta', 'ceta']);
  assert.equal(p.firstShow.get('zeta'), `${R.addDays(D, 1)}T19:00`);
  assert.deepEqual(R.nextShows(data, 'alpha', `${D}T19:00`).map((s) => s.id), ['3']);
  assert.deepEqual(R.nextShows(data, 'beta', `${D}T08:00`, 1).map((s) => s.id), ['1']);
  assert.equal(R.timeOf(`${D}T21:15`), '21:15');
  // Alle Filme ab jetzt
  const all = R.allFilms(data, f, `${D}T15:00`);
  assert.deepEqual(all.map((x) => x.film.id), ['alpha', 'beta', 'zeta']);
  assert.deepEqual(all[0].cinemas, ['pathe', 'rex']);
  assert.equal(all[1].first, `${R.addDays(D, 1)}T20:00`, 'beta heute schon vorbei');
  assert.equal(all[0].last, `${D}T21:15`);
  assert.deepEqual(R.allFilms(data, f, `${D}T15:00`, 'naechste').map((x) => x.film.id), ['alpha', 'zeta', 'beta']);
  // Ausgeblendete Filme fallen überall weg
  const hid = { ...data, hidden: [{ id: 'alpha', reason: 'seen' }, { id: 'ceta', reason: 'skip' }] };
  assert.deepEqual(R.showsOfDay(hid, f, D, `${D}T08:00`).map((s) => s.id), ['1']);
  assert.deepEqual(R.daysWithShows(hid, f, `${D}T08:00`).map((x) => x.count), [1, 2]);
  assert.deepEqual(R.allFilms(hid, f, `${D}T08:00`).map((x) => x.film.id), ['beta', 'zeta']);
  assert.deepEqual(R.previewLists(hid, D).bald.map((x) => x.id), ['zeta']);
  assert.deepEqual([...R.hiddenIds({})], []);
  assert.deepEqual(R.allFilms(data, R.cleanFilters({}), `${D}T08:00`).map((x) => x.film.id), ['alpha'], 'Standard OV: Synchronfassungen (beta, zeta) fallen weg');
  assert.equal(R.dayOf(`${D}T21:15`), D);
});

test('Zeitraum: Standard 1 Woche, wirkt auf «Alle» und die Tagesleiste', () => {
  assert.equal(R.DEFAULT_FILTERS.days, 7);
  assert.equal(R.cleanFilters({ days: '14' }).days, 14);
  assert.equal(R.cleanFilters({ days: 5 }).days, 7);
  assert.equal(R.rangeEnd(D, 7), R.addDays(D, 7));
  assert.equal(R.rangeEnd(D, 0), null);
  const far = {
    ...data,
    films: { ...data.films, feb: { id: 'feb', title: 'Februar-Film', genres: [] } },
    shows: [...data.shows,
      show('w6', 'feb', `${R.addDays(D, 6)}T20:00`), // letzter Tag der Woche
      show('w7', 'feb', `${R.addDays(D, 7)}T20:00`),
      show('m', 'feb', `${R.addDays(D, 20)}T20:00`),
      show('x', 'feb', `${R.addDays(D, 45)}T20:00`)],
  };
  const F = (days) => R.cleanFilters({ lang: 'all', days });
  const feb = (days) => R.allFilms(far, F(days), `${D}T08:00`).find((x) => x.film.id === 'feb');
  assert.deepEqual(feb(7).shows.map((s) => s.id), ['w6'], 'Woche = heute plus 6 Tage');
  assert.deepEqual(feb(14).shows.map((s) => s.id), ['w6', 'w7']);
  assert.deepEqual(feb(30).shows.map((s) => s.id), ['w6', 'w7', 'm']);
  assert.deepEqual(feb(0).shows.map((s) => s.id), ['w6', 'w7', 'm', 'x'], 'Alles');
  assert.equal(R.allFilms({ ...far, shows: far.shows.filter((s) => s.id === 'm') }, F(7), `${D}T08:00`).length, 0, 'erst später → nicht in der Woche');
  const days = (n) => R.daysWithShows(far, F(n), `${D}T08:00`).map((x) => x.date);
  assert.ok(days(7).every((x) => x < R.addDays(D, 7)));
  assert.ok(days(7).includes(R.addDays(D, 6)));
  assert.ok(days(0).includes(R.addDays(D, 45)));
});

test('search.ch: Tage, Seiten, Säle, Formate, Sprache und Originalsprache', async () => {
  const d0 = fx('searchch-day0.html');
  assert.deepEqual(searchch.parseDays(d0), [today, addDays(today, 1), addDays(today, 2)]);
  assert.equal(searchch.parseSelected(d0), today);
  assert.equal(searchch.parseSelected('<p>nichts</p>'), null);
  assert.throws(() => searchch.parseDays('<p>nichts</p>'), /Tagesauswahl/);
  assert.throws(() => searchch.parseDay('<p>Wartung</p>', today), /nicht lesbar/);
  assert.deepEqual(searchch.parseDay(fx('searchch-empty.html'), today), { films: [], shows: [] });
  const day = searchch.parseDay(d0, today);
  const hexed = day.films.find((f) => f.ext === 'Hexed');
  assert.equal(hexed.title, 'Wie Verhext');
  assert.equal(hexed.originalTitle, 'Hexed');
  assert.deepEqual(hexed.genres, ['Animation', 'Komödie', 'Familie']);
  assert.equal(hexed.age, '6');
  const hs = day.shows.find((s) => s.film === 'Hexed');
  assert.equal(hs.start, `${today}T09:15`, 'einstellige Stunde wird ergänzt');
  assert.equal(hs.hall, '11');
  assert.deepEqual(hs.formats, ['3D', '4DX']);
  assert.equal(hs.cinema, 'pathe');
  assert.match(hs.url, /^https:\/\/www\.pathe\.ch\//);
  const neb = day.shows.filter((s) => s.film === 'Nebelhorn');
  assert.deepEqual(neb.map((s) => [s.start.slice(11), s.hall, s.lang.label, s.formats.join()]), [['13:45', '1', 'E/d/f', 'IMAX'], ['20:30', '1', 'E/d/f', 'IMAX'], ['17:00', '9', 'D', '']]);
  assert.equal(day.films.find((f) => f.ext === 'Nebelhorn').synopsis, 'Ein Leuchtturmwärter und das Signal, das niemand hören will.');
  assert.equal(day.films.find((f) => f.ext === 'Bergdorf').age, null);

  const r = await searchch.load(get, { today });
  assert.equal(r.shows.length, 7);
  assert.deepEqual(r.shows.map((s) => s.start), [...r.shows.map((s) => s.start)].sort());
  const lang = Object.fromEntries(r.films.map((f) => [f.ext, f.originalLanguage]));
  assert.deepEqual(lang, { Nebelhorn: 'en', Hexed: 'und', Bergdorf: null, 'Turkish-Night': 'tr' });
  assert.equal(r.shows.find((s) => s.film === 'Turkish-Night').lang.label, 'Türk/d');
  // Tage vor heute werden nicht geholt, ein leerer Plan ist ein Fehler
  const calls = [];
  await searchch.load(async (u, o) => { calls.push(u); return get(u, o); }, { today: addDays(today, 1) });
  assert.deepEqual(calls.map((u) => u.replace(/.*Westside/, '')), ['', `/${addDays(today, 1)}`, `/${addDays(today, 2)}`]);
  await assert.rejects(searchch.load(async () => '<select name="date"></select>', { today }), /keine Tage/);
  await assert.rejects(searchch.load(async () => fx('searchch-empty.html'), { today }), /keine Vorstellungen/);
});

test('search.ch als Ersatz für Pathé: nur wenn Pathé aus ist, Quellenangabe, keine doppelten Vorstellungen', async () => {
  // Pathé an → Ersatz automatisch aus
  assert.deepEqual([...effectiveOff(SOURCES, new Set())].sort(), ['outnow', 'searchch']);
  assert.deepEqual([...effectiveOff(SOURCES, new Set(['pathe']))].sort(), ['outnow', 'pathe'], 'ohne OUTNOW_TOKEN springt search.ch ein');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'reel-sch-'));
  const store = new Store(dir);
  const calls = [];
  const logged = async (url, o) => { calls.push(url); return get(url, o); };
  const off = offFromEnv('pathe');
  await createFetcher({ store, get: logged, off, log: () => {} }).run();
  assert.ok(calls.some((u) => u.includes('search.ch')));
  assert.ok(!calls.some((u) => u.includes('pathe.ch')));
  const p = buildProgram(store, SOURCES, zurichNow(), off);
  assert.ok(p.cinemas.some((c) => c.id === 'pathe'), 'Pathé Westside wird angezeigt');
  assert.equal(p.cinemas.length, 9);
  const sch = p.sources.find((s) => s.id === 'searchch');
  assert.equal(sch.ok, true);
  assert.equal(sch.credit.label, 'Pathé-Programm via search.ch');
  const pa = p.sources.find((s) => s.id === 'pathe');
  assert.equal(pa.elsewhere, false, 'kein Link «Nicht in Reel», das Programm ist ja da');
  assert.match(pa.reason, /Ersatz eingeschaltet/);
  const shows = p.shows.filter((s) => s.source === 'searchch');
  assert.ok(shows.length > 0);
  // Nebelhorn kommt auch von anderen Quellen: ein Film, Link zu search.ch
  const neb = Object.values(p.films).find((f) => f.links?.searchch?.includes('Nebelhorn'));
  assert.ok(neb);
  assert.equal(neb.origDe, false, 'englische Fassung → keine deutsche Originalversion');
  const hexed = Object.values(p.films).find((f) => f.title === 'Wie Verhext');
  assert.equal(hexed.origDe, false, 'Originaltitel → nicht deutsch');

  // Pathé an: search.ch wird nicht geholt und nicht angezeigt
  const store2 = new Store(fs.mkdtempSync(path.join(os.tmpdir(), 'reel-sch2-')));
  calls.length = 0;
  const f2 = createFetcher({ store: store2, get: logged, off: new Set(), log: () => {} });
  await f2.run();
  assert.ok(!calls.some((u) => u.includes('search.ch')));
  const p2 = buildProgram(store2, SOURCES, zurichNow(), f2.off);
  const s2 = p2.sources.find((s) => s.id === 'searchch');
  assert.equal(s2.off, true);
  assert.match(s2.reason, /Nicht nötig/);
  assert.ok(!p2.shows.some((s) => s.source === 'searchch'));
  fs.rmSync(dir, { recursive: true, force: true });
});

test('Abruf: längere Pause für search.ch', async () => {
  const times = [];
  const g = createGetter({ delayMs: 0, fetchImpl: async () => { times.push(Date.now()); return new Response('x'); } });
  await g('https://search.ch/a', { as: 'text' });
  await g('https://search.ch/b', { as: 'text' });
  assert.ok(times[1] - times[0] >= 1900, 'mindestens 2 s zwischen zwei Seiten');
});

test('OutNow: nur Pathé Westside, fehlende Werte, Schlüssel bleibt geheim', async () => {
  const r = await outnow.load(get, { token: 'test-token' });
  assert.deepEqual(r.shows.map((x) => x.id), ['outnow:s1', 'outnow:s3', 'outnow:s2', 'outnow:s4'], 'nur Westside, ohne kaputte Einträge, nach Zeit');
  assert.ok(r.shows.every((x) => x.cinema === 'pathe'));
  const [s1, s3, s2, s4] = r.shows;
  assert.deepEqual([s1.hall, s1.lang.label, s1.formats, s1.start], ['1', 'E/d/f', ['IMAX'], `${today}T20:15`]);
  assert.match(s1.url, /#screening-s1$/);
  assert.deepEqual([s2.hall, s2.lang.de, s2.formats], [null, true, ['3D', '4DX']], 'Saal 0 ohne Namen = unbekannt');
  assert.deepEqual([s3.hall, s3.lang.label, s3.start, s3.url], [null, '', `${addDays(today, 1)}T09:30`, outnow.url], 'ohne Sprache, Saal und Ticketlink');
  assert.equal(s4.hall, '2');
  const neb = r.films.find((f) => f.ext === 'm1');
  assert.deepEqual([neb.title, neb.originalTitle, neb.year, neb.age, neb.originalLanguage], ['Nebelhorn', 'Foghorn', 2026, '12 (14)', 'en']);
  assert.equal(neb.synopsis, 'Ein Leuchtturmwärter hört ein Signal.');
  assert.equal(r.films.find((f) => f.ext === 'm2').originalLanguage, null);
  assert.equal(r.films.find((f) => f.ext.startsWith('t:')).title, 'Festtagsspass mit Peppa - Das Kinoerlebnis', 'Sonderanlass ohne Film');

  await assert.rejects(outnow.load(get, { token: '' }), /OUTNOW_TOKEN fehlt/);
  // Fehler ohne Schlüssel im Text
  await assert.rejects(outnow.load(async () => { throw new Error('Fehler bei ?token=geheim-123'); }, { token: 'geheim-123' }),
    (e) => !e.message.includes('geheim-123') && /OutNow:/.test(e.message));
  assert.throws(() => outnow.parseSchedule({ foo: 1 }), /unerwartetes Format/);
  assert.throws(() => outnow.parseSchedule({ schedule: [], cinemas: { a: { name: 'Rex' } } }), /nicht im Feed/);
  await assert.rejects(outnow.load(async () => ({ schedule: [], cinemas: { a: { name: 'Pathé Westside' } }, screens: {}, movies: {} }), { token: 't' }), /keine Vorstellungen/);
  assert.equal(outnow.enabled({}), false);
  assert.equal(outnow.enabled({ OUTNOW_TOKEN: ' x ' }), true);
});

test('Ersatzkette Pathé → OutNow → search.ch', async () => {
  const old = process.env.OUTNOW_TOKEN;
  try {
    delete process.env.OUTNOW_TOKEN;
    assert.deepEqual([...effectiveOff(SOURCES, new Set(['pathe']))].sort(), ['outnow', 'pathe']);
    process.env.OUTNOW_TOKEN = 'test-token';
    assert.deepEqual([...effectiveOff(SOURCES, new Set(['pathe']))].sort(), ['pathe', 'searchch']);
    assert.deepEqual([...effectiveOff(SOURCES, new Set())].sort(), ['outnow', 'searchch']);
    assert.deepEqual([...effectiveOff(SOURCES, new Set(['pathe', 'outnow']))].sort(), ['outnow', 'pathe']);

    const store = new Store(fs.mkdtempSync(path.join(os.tmpdir(), 'reel-on-')));
    const calls = [];
    const off = offFromEnv('pathe');
    const f = createFetcher({ store, get: async (u, o) => { calls.push(u); return get(u, o); }, off, log: () => {} });
    await f.run();
    assert.ok(calls.some((u) => u.startsWith('https://api.outnow.ch/')));
    assert.ok(!calls.some((u) => u.includes('search.ch') || u.includes('pathe.ch')), 'kein search.ch, kein Pathé');
    const p = buildProgram(store, SOURCES, zurichNow(), f.off);
    const st = Object.fromEntries(p.sources.map((x) => [x.id, x]));
    assert.equal(st.outnow.ok, true);
    assert.equal(st.outnow.credit.label, 'Pathé-Programm via OutNow');
    assert.match(st.searchch.reason, /Nicht nötig – Pathé Westside \(via OutNow\) läuft/);
    assert.match(st.pathe.reason, /Ersatz eingeschaltet: Pathé Westside \(via OutNow\)/);
    assert.equal(st.pathe.elsewhere, false);
    assert.ok(p.shows.some((x) => x.source === 'outnow' && x.cinema === 'pathe'));
    assert.ok(!JSON.stringify(p).includes('test-token'), 'Schlüssel nie im Programm');
    // Zweiter Abruf innert 3 h: OutNow wird nicht nochmals gefragt, die Daten bleiben
    calls.length = 0;
    await f.run();
    assert.ok(!calls.some((u) => u.includes('outnow')), 'höchstens alle 3 Stunden');
    assert.ok(buildProgram(store, SOURCES, zurichNow(), f.off).shows.some((x) => x.source === 'outnow'));
    // Nebelhorn aus OutNow und von den Kinos: ein Film
    const nebs = Object.values(p.films).filter((x) => x.title === 'Nebelhorn');
    assert.equal(nebs.length, 1);
    assert.ok(nebs[0].links?.outnow);
    assert.equal(nebs[0].origDe, false);

    // Ohne Schlüssel: Grund nennt den fehlenden Zugang, search.ch springt ein
    delete process.env.OUTNOW_TOKEN;
    const p2 = buildProgram(store, SOURCES, zurichNow(), off);
    const o2 = p2.sources.find((x) => x.id === 'outnow');
    assert.match(o2.reason, /OUTNOW_TOKEN fehlt.*Ersatz eingeschaltet: Pathé Westside \(via search\.ch\)/);
    assert.equal(o2.elsewhere, false);
  } finally {
    if (old === undefined) delete process.env.OUTNOW_TOKEN; else process.env.OUTNOW_TOKEN = old;
  }
});
