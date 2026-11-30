// Reel – Kinoprogramm der Stadt Bern. Server ohne externe Abhängigkeiten (nur Node.js >= 20),
// Aufbau wie Kässeli, Reisli, Bracket und Flux.
// Bewusst ohne Login: Zugriff nur im Heimnetz, per VPN oder hinter Cloudflare Access.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Store, HIDE_REASONS } from './store.js';
import { createUpdater, parseChangelog } from './update.js';
import { createFetcher, buildProgram, offFromEnv } from './fetcher.js';
import { createGetter, createFixtureGetter, zurichNow } from './util.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC = path.join(ROOT, 'public');
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(ROOT, 'data'));
const PORT = Number(process.env.PORT || 8086);
const HOST = process.env.HOST || '0.0.0.0';
const VERSION = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
let CHANGELOG = [];
try { CHANGELOG = parseChangelog(fs.readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8')); } catch { /* ohne */ }
const VERSION_DATE = CHANGELOG.find((x) => x.version === VERSION)?.date || '';
const updater = createUpdater({ root: process.env.UPDATE_ROOT || ROOT, version: VERSION, enabled: process.env.UPDATE_ENABLED !== 'false' });
const RESTART_ON_UPDATE = process.env.RESTART_ON_UPDATE === 'true';
// Nächtlicher Abruf (Zürcher Zeit). FETCH_AT=off schaltet ihn aus (z.B. für Tests).
const FETCH_AT = process.env.FETCH_AT || '04:30';

const store = new Store(DATA_DIR);
const get = process.env.REEL_FIXTURES ? createFixtureGetter(path.resolve(process.env.REEL_FIXTURES)) : createGetter();
const fetcher = createFetcher({ store, get, off: offFromEnv() });

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

// ---------- Hilfsfunktionen ----------
function httpError(status, message) {
  return Object.assign(new Error(message), { status });
}

function send(res, status, body, headers = {}) {
  const isObj = body !== null && typeof body === 'object' && !Buffer.isBuffer(body);
  res.writeHead(status, {
    'Content-Type': isObj ? 'application/json; charset=utf-8' : 'text/plain; charset=utf-8',
    'Cache-Control': 'no-store',
    ...headers,
  });
  res.end(isObj ? JSON.stringify(body) : body);
}

function readBody(req, limit = 64 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size <= limit) chunks.push(c);
    });
    req.on('end', () => {
      if (size > limit) return reject(httpError(413, 'Zu gross'));
      const buf = Buffer.concat(chunks);
      if (!buf.length) return resolve({});
      try {
        const v = JSON.parse(buf.toString('utf8'));
        resolve(v && typeof v === 'object' ? v : {});
      } catch { reject(httpError(400, 'Ungültiges JSON')); }
    });
    req.on('error', reject);
  });
}

// Zusammengeführtes Programm – nur neu berechnen, wenn sich etwas geändert hat oder ein neuer Tag beginnt
let cache = null;
function program() {
  const now = zurichNow();
  if (!cache || cache.rev !== store.rev || cache.date !== now.date) cache = { rev: store.rev, date: now.date, ...buildProgram(store, fetcher.sources, now, fetcher.off) };
  return cache;
}

function publicData() {
  const p = program();
  return {
    rev: store.rev,
    version: VERSION,
    versionDate: VERSION_DATE,
    serverTime: Date.now(),
    today: zurichNow().date,
    fetching: fetcher.isRunning(),
    fetchedAt: p.fetchedAt,
    fetchAt: FETCH_AT,
    cinemas: p.cinemas,
    sources: p.sources,
    films: p.films,
    shows: p.shows,
    watch: store.data.watch,
    hidden: store.data.hidden,
  };
}

function startFetch() {
  if (fetcher.isRunning()) return false;
  fetcher.run().catch((e) => console.error('Reel: Abruf fehlgeschlagen', e));
  return true;
}

// ---------- API ----------
async function api(req, res, url) {
  const method = req.method;
  const p = url.pathname;

  // Schutz gegen Cross-Site-Requests: alle schreibenden Aufrufe brauchen diesen Header
  if (method !== 'GET' && req.headers['x-reel'] !== '1') throw httpError(403, 'Fehlender Header');

  if (p === '/api/status' && method === 'GET') return send(res, 200, { version: VERSION, fetching: fetcher.isRunning(), fetchedAt: store.program.fetchedAt });
  if (p === '/api/data' && method === 'GET') {
    const since = Number(url.searchParams.get('rev'));
    const fetching = fetcher.isRunning();
    if (since && since === store.rev && url.searchParams.get('fetching') === String(fetching) && url.searchParams.get('today') === zurichNow().date) {
      return send(res, 200, { rev: store.rev, same: true, serverTime: Date.now() });
    }
    return send(res, 200, publicData());
  }

  // ----- Programm jetzt holen -----
  if (p === '/api/fetch' && method === 'POST') {
    if (!startFetch()) throw httpError(409, 'Das Programm wird gerade geholt');
    return send(res, 202, { started: true });
  }

  // ----- Merkliste -----
  if (p === '/api/watch' && method === 'POST') {
    const b = await readBody(req);
    const id = String(b.id || '').trim();
    if (!/^[a-z0-9-]{1,100}$/.test(id)) throw httpError(400, 'Film ungültig');
    const title = String(b.title || program().films[id]?.title || '').trim().slice(0, 200);
    store.mutate((d) => {
      if (!d.watch.some((w) => w.id === id)) d.watch.push({ id, title, addedAt: Date.now() });
    });
    return send(res, 200, { rev: store.rev });
  }
  const m = p.match(/^\/api\/watch\/([a-z0-9-]{1,100})$/);
  if (m && method === 'DELETE') {
    store.mutate((d) => {
      if (!d.watch.some((w) => w.id === m[1])) throw httpError(404, 'Nicht auf der Merkliste');
      d.watch = d.watch.filter((w) => w.id !== m[1]);
    });
    return send(res, 200, { rev: store.rev });
  }

  // ----- Ausgeblendet (gesehen / interessiert nicht) -----
  if (p === '/api/hidden' && method === 'POST') {
    const b = await readBody(req);
    const id = String(b.id || '').trim();
    if (!/^[a-z0-9-]{1,100}$/.test(id)) throw httpError(400, 'Film ungültig');
    if (!HIDE_REASONS.includes(b.reason)) throw httpError(400, 'Grund ungültig');
    const title = String(b.title || program().films[id]?.title || '').trim().slice(0, 200);
    store.mutate((d) => {
      d.hidden = d.hidden.filter((x) => x.id !== id);
      d.hidden.push({ id, title, reason: b.reason, at: Date.now() });
      // Gesehen → von der Merkliste nehmen
      if (b.reason === 'seen') d.watch = d.watch.filter((w) => w.id !== id);
    });
    return send(res, 200, { rev: store.rev });
  }
  const mh = p.match(/^\/api\/hidden\/([a-z0-9-]{1,100})$/);
  if (mh && method === 'DELETE') {
    store.mutate((d) => {
      if (!d.hidden.some((x) => x.id === mh[1])) throw httpError(404, 'Nicht ausgeblendet');
      d.hidden = d.hidden.filter((x) => x.id !== mh[1]);
    });
    return send(res, 200, { rev: store.rev });
  }

  // ----- Aktualisieren -----
  if (p === '/api/update' && method === 'GET') return send(res, 200, await updater.check());
  if (p === '/api/update' && method === 'POST') {
    const b = await readBody(req);
    const backup = store.snapshot('vor-update-' + String(b.version || '').replace(/[^\d.]/g, ''));
    const r = await updater.apply(b.version);
    send(res, 200, { ...r, backup, restart: RESTART_ON_UPDATE });
    // Docker startet den Container neu (restart: unless-stopped) – mit dem neuen Programmcode
    if (RESTART_ON_UPDATE) setTimeout(() => process.exit(0), 500);
    return;
  }

  throw httpError(404, 'Unbekannter API-Aufruf');
}

// ---------- Statische Dateien ----------
function serveStatic(req, res, url) {
  let rel;
  try { rel = decodeURIComponent(url.pathname); } catch { return send(res, 400, 'Ungültige Adresse'); }
  if (rel === '/' || !path.extname(rel)) rel = '/index.html';
  const file = path.normalize(path.join(PUBLIC, rel));
  if (!file.startsWith(PUBLIC + path.sep)) return send(res, 403, 'Verboten');
  fs.readFile(file, (err, buf) => {
    if (err) return send(res, 404, 'Nicht gefunden');
    const ext = path.extname(file);
    // Service Worker: Cache-Name an die Version koppeln → jede neue Version lädt die Oberfläche frisch
    if (rel === '/sw.js') buf = Buffer.from(buf.toString('utf8').replaceAll('__VERSION__', VERSION));
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(buf);
  });
}

const server = http.createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'same-origin');
  // Filmplakate kommen direkt von den Kinos (https), alles andere nur vom eigenen Server
  res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' data: https:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; manifest-src 'self'; worker-src 'self'");
  const url = new URL(req.url, 'http://localhost');
  try {
    if (url.pathname.startsWith('/api/')) await api(req, res, url);
    else serveStatic(req, res, url);
  } catch (e) {
    const status = e.status || 500;
    if (status === 500) console.error(e);
    if (!res.headersSent) send(res, status, { error: status === 500 ? 'Interner Fehler' : e.message });
  }
});

// ---------- Nächtlicher Abruf ----------
let lastAutoDay = null;
let timer = null;
if (/^\d{2}:\d{2}$/.test(FETCH_AT)) {
  timer = setInterval(() => {
    const now = zurichNow();
    if (now.time === FETCH_AT && lastAutoDay !== now.date) {
      lastAutoDay = now.date;
      startFetch();
    }
  }, 20000);
  timer.unref();
  // Beim Start: noch nie geholt oder älter als 20 Stunden → bald holen
  const age = Date.now() - (store.program.fetchedAt || 0);
  if (age > 20 * 3600e3) setTimeout(startFetch, 10000).unref();
}

server.listen(PORT, HOST, () => {
  console.log(`Reel läuft auf http://localhost:${PORT}  (Daten: ${DATA_DIR}, Abruf täglich ${FETCH_AT})`);
});

// Sauber beenden (Docker stop, Ctrl+C): laufende Anfragen fertig, dann aus
for (const sig of ['SIGTERM', 'SIGINT']) {
  process.on(sig, () => {
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 2000).unref();
  });
}

export { server, fetcher, store };
