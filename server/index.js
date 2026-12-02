// Reel – Kinoprogramm der Stadt Bern. Server ohne externe Abhängigkeiten (nur Node.js >= 20),
// Aufbau wie Kässeli, Reisli, Bracket und Flux.
// Mit eigenen Konten (nur auf Einladung): darf auch über das Internet erreichbar sein (z.B. Cloudflare Tunnel).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Store, HIDE_REASONS, cleanPrefs } from './store.js';
import { hashPassword, checkPassword, setupCode, sameCode, cleanName, cleanPassword, nameKey, token, sha256, newId, readCookie, sessionCookie, clientIp, createLimiter, COOKIE, SESSION_DAYS, INVITE_DAYS } from './auth.js';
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
// «Jetzt aktualisieren» höchstens so oft (Minuten) – schont die Kinos, damit sie die NAS nicht sperren
const FETCH_COOLDOWN = Number(process.env.FETCH_COOLDOWN_MIN ?? 30) * 60e3;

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

// ---------- Konten und Sitzungen ----------
// Beim allerersten Start (noch kein Konto): Einrichtungscode ins Protokoll – nur wer Zugriff auf die NAS hat, sieht ihn
let SETUP_CODE = store.data.users.length ? null : setupCode();
const limiter = createLimiter({ max: Number(process.env.LOGIN_MAX_FAILS || 10) });
let lastFetchStart = store.program.fetchedAt || 0;

const userOf = (id) => store.data.users.find((u) => u.id === id) || null;
const userByName = (n) => store.data.users.find((u) => nameKey(u.name) === nameKey(n)) || null;
const me = (u) => ({ id: u.id, name: u.name, admin: u.admin });

/** Angemeldetes Konto aus dem Cookie (oder null) */
function sessionUser(req) {
  const t = readCookie(req, COOKIE);
  if (!t) return null;
  const s = store.data.sessions.find((x) => x.hash === sha256(t));
  if (!s || s.expires < Date.now()) return null;
  const u = userOf(s.userId);
  if (u && (!u.lastSeen || Date.now() - u.lastSeen > 3600e3)) { u.lastSeen = Date.now(); store.saveQuiet(); }
  return u;
}

/** Neue Sitzung anlegen und als Cookie setzen */
function login(req, res, user) {
  const t = token();
  store.mutate((d) => {
    d.sessions = d.sessions.filter((x) => x.expires > Date.now());
    d.sessions.push({ hash: sha256(t), userId: user.id, createdAt: Date.now(), expires: Date.now() + SESSION_DAYS * 864e5 });
  });
  return sessionCookie(req, t);
}

function createUser({ name, password, admin = false, lists = null }) {
  if (userByName(name)) throw httpError(409, 'Diesen Namen gibt es schon');
  const { hash, salt } = hashPassword(password);
  const u = { id: newId(), name, hash, salt, admin, createdAt: Date.now(), lastSeen: Date.now(), watch: lists?.watch || [], hidden: lists?.hidden || [] };
  store.data.users.push(u);
  return u;
}

function publicData(user) {
  const p = program();
  return {
    rev: store.rev,
    version: VERSION,
    versionDate: VERSION_DATE,
    serverTime: Date.now(),
    today: zurichNow().date,
    me: me(user),
    fetching: fetcher.isRunning(),
    fetchedAt: p.fetchedAt,
    fetchAt: FETCH_AT,
    cinemas: p.cinemas,
    // Fehler und Zeiten der Quellen nur für Admins; alle sehen, welche Kinos nur als Link dabei sind
    sources: user.admin ? p.sources : p.sources.map(({ id, name, off, url, elsewhere, credit }) => ({ id, name, off: !!off, url, elsewhere: !!elsewhere, credit: credit || null })),
    nextFetchAllowed: user.admin ? lastFetchStart + FETCH_COOLDOWN : null,
    films: p.films,
    shows: p.shows,
    watch: user.watch,
    hidden: user.hidden,
    prefs: user.prefs || null,
  };
}

function startFetch() {
  if (fetcher.isRunning()) return false;
  lastFetchStart = Date.now();
  fetcher.run().catch((e) => console.error('Reel: Abruf fehlgeschlagen', e));
  return true;
}

const filmId = (v) => {
  const id = String(v || '').trim();
  if (!/^[a-z0-9-]{1,100}$/.test(id)) throw httpError(400, 'Film ungültig');
  return id;
};
const isLocal = (req) => ['127.0.0.1', '::1'].includes(String(req.socket.remoteAddress || '').replace(/^::ffff:/, ''))
  && !req.headers['cf-connecting-ip'] && !req.headers['x-forwarded-for'];

function invite(userId, note, by) {
  const t = token(24);
  store.mutate((d) => {
    d.invites = d.invites.filter((i) => i.expires > Date.now() && !(userId && i.userId === userId));
    d.invites.push({ token: t, userId, note: String(note || '').trim().slice(0, 40), createdAt: Date.now(), expires: Date.now() + INVITE_DAYS * 864e5, by });
  });
  return t;
}

// ---------- API ----------
async function api(req, res, url) {
  const method = req.method;
  const p = url.pathname;
  const ip = clientIp(req);

  // Schutz gegen Cross-Site-Requests: alle schreibenden Aufrufe brauchen diesen Header
  if (method !== 'GET' && req.headers['x-reel'] !== '1') throw httpError(403, 'Fehlender Header');

  const user = sessionUser(req);

  // ----- ohne Anmeldung -----
  if (p === '/api/status' && method === 'GET') {
    return send(res, 200, { version: VERSION, needsSetup: !store.data.users.length, me: user ? me(user) : null, hasLegacy: !!store.data.legacy });
  }
  if (p === '/api/setup' && method === 'POST') {
    if (store.data.users.length) throw httpError(403, 'Reel ist bereits eingerichtet');
    limiter.check('ip:' + ip);
    const b = await readBody(req);
    if (!sameCode(b.code, SETUP_CODE)) {
      limiter.fail('ip:' + ip);
      throw httpError(403, 'Einrichtungscode falsch – er steht im Protokoll der NAS (sudo docker logs reel)');
    }
    const name = cleanName(b.name);
    const password = cleanPassword(b.password);
    const u = createUser({ name, password, admin: true, lists: store.data.legacy });
    store.data.legacy = null;
    SETUP_CODE = null;
    const cookie = login(req, res, u);
    console.log(`Reel: eingerichtet – Admin «${name}»`);
    return send(res, 200, { me: me(u) }, { 'Set-Cookie': cookie });
  }
  if (p === '/api/login' && method === 'POST') {
    const b = await readBody(req);
    const key = 'name:' + nameKey(b.name);
    limiter.check('ip:' + ip, key);
    const u = userByName(b.name);
    if (!checkPassword(String(b.password ?? ''), u)) {
      limiter.fail('ip:' + ip, key);
      throw httpError(401, 'Name oder Passwort falsch');
    }
    limiter.reset(key);
    return send(res, 200, { me: me(u) }, { 'Set-Cookie': login(req, res, u) });
  }
  if (p === '/api/logout' && method === 'POST') {
    const t = readCookie(req, COOKIE);
    if (t) store.mutate((d) => { d.sessions = d.sessions.filter((x) => x.hash !== sha256(t)); });
    return send(res, 200, { ok: true }, { 'Set-Cookie': sessionCookie(req, null) });
  }
  let m = p.match(/^\/api\/invite\/([\w-]{16,64})$/);
  if (m) {
    const inv = store.data.invites.find((i) => i.token === m[1] && i.expires > Date.now());
    if (method === 'GET') {
      limiter.check('ip:' + ip);
      if (!inv) { limiter.fail('ip:' + ip); throw httpError(404, 'Dieser Einladungslink ist ungültig oder abgelaufen'); }
      const u = inv.userId ? userOf(inv.userId) : null;
      return send(res, 200, { kind: u ? 'reset' : 'new', name: u?.name || '', expires: inv.expires });
    }
    if (method === 'POST') {
      limiter.check('ip:' + ip);
      if (!inv) { limiter.fail('ip:' + ip); throw httpError(404, 'Dieser Einladungslink ist ungültig oder abgelaufen'); }
      const b = await readBody(req);
      const password = cleanPassword(b.password);
      let u = inv.userId ? userOf(inv.userId) : null;
      if (u) {
        Object.assign(u, hashPassword(password));
        store.data.sessions = store.data.sessions.filter((x) => x.userId !== u.id); // überall abmelden
      } else {
        u = createUser({ name: cleanName(b.name), password });
      }
      store.data.invites = store.data.invites.filter((i) => i.token !== inv.token);
      return send(res, 200, { me: me(u) }, { 'Set-Cookie': login(req, res, u) });
    }
  }
  // Notfall: Admin-Passwort vergessen → nur direkt auf der NAS (docker exec … reset-admin.js)
  if (p === '/api/local/reset-admin' && method === 'POST') {
    if (!isLocal(req)) throw httpError(403, 'Nur direkt auf dem Server möglich');
    const admin = store.data.users.find((u) => u.admin);
    if (!admin) throw httpError(404, 'Noch kein Admin – Reel ist noch nicht eingerichtet');
    return send(res, 200, { name: admin.name, path: '/#einladung/' + invite(admin.id, 'Notfall', 'server') });
  }

  // ----- ab hier nur angemeldet -----
  if (!user) throw httpError(401, 'Bitte anmelden');

  if (p === '/api/data' && method === 'GET') {
    const since = Number(url.searchParams.get('rev'));
    const fetching = fetcher.isRunning();
    if (since && since === store.rev && url.searchParams.get('fetching') === String(fetching) && url.searchParams.get('today') === zurichNow().date) {
      return send(res, 200, { rev: store.rev, same: true, serverTime: Date.now() });
    }
    return send(res, 200, publicData(user));
  }
  if (p === '/api/me/password' && method === 'PUT') {
    const b = await readBody(req);
    limiter.check('ip:' + ip);
    if (!checkPassword(String(b.old ?? ''), user)) { limiter.fail('ip:' + ip); throw httpError(400, 'Bisheriges Passwort falsch'); }
    const password = cleanPassword(b.password);
    const keep = sha256(readCookie(req, COOKIE));
    store.mutate((d) => {
      Object.assign(user, hashPassword(password));
      d.sessions = d.sessions.filter((x) => x.userId !== user.id || x.hash === keep); // andere Geräte abmelden
    });
    return send(res, 200, { ok: true });
  }

  // ----- Anzeige-Einstellungen (pro Konto, auf allen Geräten gleich) -----
  if (p === '/api/me/prefs' && method === 'PUT') {
    const prefs = cleanPrefs({ ...(await readBody(req)), at: Date.now() });
    store.mutate(() => { user.prefs = prefs; });
    return send(res, 200, { prefs });
  }

  // ----- Merkliste (pro Konto) -----
  if (p === '/api/watch' && method === 'POST') {
    const b = await readBody(req);
    const id = filmId(b.id);
    const title = String(b.title || program().films[id]?.title || '').trim().slice(0, 200);
    store.mutate(() => {
      if (!user.watch.some((w) => w.id === id)) user.watch.push({ id, title, addedAt: Date.now() });
    });
    return send(res, 200, { rev: store.rev });
  }
  m = p.match(/^\/api\/watch\/([a-z0-9-]{1,100})$/);
  if (m && method === 'DELETE') {
    store.mutate(() => {
      if (!user.watch.some((w) => w.id === m[1])) throw httpError(404, 'Nicht auf der Merkliste');
      user.watch = user.watch.filter((w) => w.id !== m[1]);
    });
    return send(res, 200, { rev: store.rev });
  }

  // ----- Ausgeblendet (pro Konto: gesehen / interessiert nicht) -----
  if (p === '/api/hidden' && method === 'POST') {
    const b = await readBody(req);
    const id = filmId(b.id);
    if (!HIDE_REASONS.includes(b.reason)) throw httpError(400, 'Grund ungültig');
    const title = String(b.title || program().films[id]?.title || '').trim().slice(0, 200);
    store.mutate(() => {
      user.hidden = user.hidden.filter((x) => x.id !== id);
      user.hidden.push({ id, title, reason: b.reason, at: Date.now() });
      // Gesehen → von der Merkliste nehmen
      if (b.reason === 'seen') user.watch = user.watch.filter((w) => w.id !== id);
    });
    return send(res, 200, { rev: store.rev });
  }
  m = p.match(/^\/api\/hidden\/([a-z0-9-]{1,100})$/);
  if (m && method === 'DELETE') {
    store.mutate(() => {
      if (!user.hidden.some((x) => x.id === m[1])) throw httpError(404, 'Nicht ausgeblendet');
      user.hidden = user.hidden.filter((x) => x.id !== m[1]);
    });
    return send(res, 200, { rev: store.rev });
  }

  // ----- ab hier nur Admins -----
  if (!user.admin) throw httpError(403, 'Nur für Admins');

  // ----- Programm jetzt holen (gebremst) -----
  if (p === '/api/fetch' && method === 'POST') {
    if (fetcher.isRunning()) throw httpError(409, 'Das Programm wird gerade geholt');
    const wait = lastFetchStart + FETCH_COOLDOWN - Date.now();
    if (wait > 0) throw httpError(429, `Das Programm wurde eben erst geholt – wieder möglich in ${Math.ceil(wait / 60e3)} Minuten`);
    startFetch();
    return send(res, 202, { started: true });
  }

  // ----- Konten und Einladungen -----
  if (p === '/api/users' && method === 'GET') {
    return send(res, 200, {
      users: store.data.users.map((u) => ({ id: u.id, name: u.name, admin: u.admin, createdAt: u.createdAt, lastSeen: u.lastSeen, watch: u.watch.length, hidden: u.hidden.length })),
      invites: store.data.invites.filter((i) => i.expires > Date.now()).map((i) => ({ token: i.token, userId: i.userId, name: i.userId ? userOf(i.userId)?.name : null, note: i.note, createdAt: i.createdAt, expires: i.expires })),
    });
  }
  if (p === '/api/invites' && method === 'POST') {
    const b = await readBody(req);
    if (b.userId && !userOf(b.userId)) throw httpError(404, 'Konto nicht gefunden');
    return send(res, 200, { token: invite(b.userId || null, b.note, user.id), days: INVITE_DAYS });
  }
  m = p.match(/^\/api\/invites\/([\w-]{16,64})$/);
  if (m && method === 'DELETE') {
    store.mutate((d) => {
      if (!d.invites.some((i) => i.token === m[1])) throw httpError(404, 'Einladung nicht gefunden');
      d.invites = d.invites.filter((i) => i.token !== m[1]);
    });
    return send(res, 200, { ok: true });
  }
  m = p.match(/^\/api\/users\/(\w{6,20})$/);
  if (m && (method === 'PUT' || method === 'DELETE')) {
    const u = userOf(m[1]);
    if (!u) throw httpError(404, 'Konto nicht gefunden');
    const admins = store.data.users.filter((x) => x.admin).length;
    if (method === 'PUT') {
      const b = await readBody(req);
      if (typeof b.admin !== 'boolean') throw httpError(400, 'admin: true oder false');
      if (!b.admin && u.admin && admins === 1) throw httpError(400, 'Der letzte Admin kann nicht entfernt werden');
      store.mutate(() => { u.admin = b.admin; });
      return send(res, 200, { ok: true });
    }
    if (u.admin && admins === 1) throw httpError(400, 'Der letzte Admin kann nicht gelöscht werden');
    store.mutate((d) => {
      d.users = d.users.filter((x) => x.id !== u.id);
      d.sessions = d.sessions.filter((x) => x.userId !== u.id);
      d.invites = d.invites.filter((x) => x.userId !== u.id);
    });
    return send(res, 200, { ok: true });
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
  if (SETUP_CODE) console.log(`Reel: noch nicht eingerichtet – Einrichtungscode: ${SETUP_CODE}`);
});

// Sauber beenden (Docker stop, Ctrl+C): laufende Anfragen fertig, dann aus
for (const sig of ['SIGTERM', 'SIGINT']) {
  process.on(sig, () => {
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 2000).unref();
  });
}

export { server, fetcher, store };
