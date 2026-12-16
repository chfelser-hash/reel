// Datenspeicher (Aufbau wie bei Kässeli, Reisli, Bracket und Flux), zwei JSON-Dateien im Datenordner:
// - reel.json: Konten (mit Merkliste und ausgeblendeten Filmen), Einladungen, Sitzungen – atomar geschrieben, tägliche Sicherung (30 Tage) in data/backups
// - programm.json: zuletzt erfolgreich geholtes Programm pro Quelle – wird jede Nacht neu geholt, darum ohne Sicherung
import fs from 'node:fs';
import path from 'node:path';

const KEEP_DAYS = 30;

const writeAtomic = (file, obj) => {
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(obj));
  fs.renameSync(tmp, file);
};
const readJson = (file, fallback) => {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
};

export const HIDE_REASONS = ['seen', 'skip'];
const str = (v, n) => String(v ?? '').slice(0, n);

/** Merkliste und ausgeblendete Filme aufräumen (für jedes Konto gleich) */
export function cleanLists(d) {
  const out = { watch: [], hidden: [] };
  for (const x of Array.isArray(d?.hidden) ? d.hidden : []) {
    if (x && typeof x.id === 'string' && x.id && HIDE_REASONS.includes(x.reason) && !out.hidden.some((y) => y.id === x.id)) {
      out.hidden.push({ id: x.id.slice(0, 100), title: str(x.title, 200), reason: x.reason, at: Number(x.at) || Date.now() });
    }
  }
  for (const w of Array.isArray(d?.watch) ? d.watch : []) {
    if (w && typeof w.id === 'string' && w.id && !out.watch.some((x) => x.id === w.id)) {
      out.watch.push({ id: w.id.slice(0, 100), title: str(w.title, 200), addedAt: Number(w.addedAt) || Date.now() });
    }
  }
  return out;
}

/** Anzeige-Einstellungen eines Kontos (Kinos, Sprache, Beginn, Format, Genre, Ansicht, Sortierung) */
const LANGS = ['all', 'de', 'ov'];
const FROMS = [0, 17, 19, 21];
const DAYS = [0, 7, 14, 30];
const FORMATS = ['3D', 'IMAX', '4DX'];
export function cleanPrefs(p) {
  if (!p || typeof p !== 'object') return null;
  const f = p.filters && typeof p.filters === 'object' ? p.filters : {};
  return {
    filters: {
      cinemas: (Array.isArray(f.cinemas) ? f.cinemas : []).filter((x) => typeof x === 'string' && /^[a-z0-9-]{1,30}$/.test(x)).slice(0, 30),
      lang: LANGS.includes(f.lang) ? f.lang : 'ov',
      from: FROMS.includes(Number(f.from)) ? Number(f.from) : 0,
      formats: (Array.isArray(f.formats) ? f.formats : []).filter((x) => FORMATS.includes(x)),
      genre: typeof f.genre === 'string' ? f.genre.slice(0, 40) : '',
      days: DAYS.includes(Number(f.days)) ? Number(f.days) : 7,
    },
    view: ['film', 'zeit', 'alle'].includes(p.view) ? p.view : 'film',
    sort: p.sort === 'naechste' ? 'naechste' : 'titel',
    at: Number(p.at) || Date.now(),
  };
}

/**
 * reel.json → Schema 2: Konten (je mit eigener Merkliste und ausgeblendeten Filmen), Einladungen, Sitzungen.
 * Ältere Stände (Schema 1, ohne Konten): Listen bleiben unter «legacy» und gehen beim Einrichten an das erste Konto.
 */
export function migrate(d) {
  const out = { schema: 2, users: [], invites: [], sessions: [], legacy: null };
  if (!d || typeof d !== 'object') return out;
  if ((d.schema || 1) < 2) {
    const l = cleanLists(d);
    out.legacy = l.watch.length || l.hidden.length ? l : null;
    return out;
  }
  for (const u of Array.isArray(d.users) ? d.users : []) {
    if (!u || typeof u.id !== 'string' || typeof u.hash !== 'string' || typeof u.salt !== 'string' || !u.name) continue;
    out.users.push({
      id: u.id, name: str(u.name, 30), hash: u.hash, salt: u.salt, admin: !!u.admin,
      createdAt: Number(u.createdAt) || Date.now(), lastSeen: Number(u.lastSeen) || null, prefs: cleanPrefs(u.prefs), ...cleanLists(u),
    });
  }
  const ids = new Set(out.users.map((u) => u.id));
  for (const i of Array.isArray(d.invites) ? d.invites : []) {
    if (i && typeof i.token === 'string' && Number(i.expires) > Date.now() && (!i.userId || ids.has(i.userId))) {
      out.invites.push({ token: i.token, userId: i.userId || null, note: str(i.note, 40), createdAt: Number(i.createdAt) || Date.now(), expires: Number(i.expires) });
    }
  }
  for (const s of Array.isArray(d.sessions) ? d.sessions : []) {
    if (s && typeof s.hash === 'string' && ids.has(s.userId) && Number(s.expires) > Date.now()) {
      out.sessions.push({ hash: s.hash, userId: s.userId, createdAt: Number(s.createdAt) || Date.now(), expires: Number(s.expires) });
    }
  }
  if (d.legacy) { const l = cleanLists(d.legacy); out.legacy = l.watch.length || l.hidden.length ? l : null; }
  return out;
}

export class Store {
  constructor(dataDir) {
    this.dir = dataDir;
    this.file = path.join(dataDir, 'reel.json');
    this.programFile = path.join(dataDir, 'programm.json');
    this.backupDir = path.join(dataDir, 'backups');
    fs.mkdirSync(this.backupDir, { recursive: true });
    const raw = readJson(this.file, null);
    this.data = migrate(raw);
    if (raw && (raw.schema || 1) < 2) fs.copyFileSync(this.file, path.join(this.backupDir, 'reel-vor-konten.json')); // alter Stand bleibt erhalten
    if (!raw || (raw.schema || 1) < 2) writeAtomic(this.file, this.data);
    const p = readJson(this.programFile, {});
    this.program = { sources: p.sources && typeof p.sources === 'object' ? p.sources : {}, fetchedAt: p.fetchedAt || null };
    this.rev = Date.now();
  }

  #dailyBackup() {
    const day = new Date().toISOString().slice(0, 10);
    const target = path.join(this.backupDir, `reel-${day}.json`);
    if (!fs.existsSync(target) && fs.existsSync(this.file)) {
      fs.copyFileSync(this.file, target);
      const files = fs.readdirSync(this.backupDir).filter((f) => /^reel-\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort();
      for (const old of files.slice(0, Math.max(0, files.length - KEEP_DAYS))) fs.unlinkSync(path.join(this.backupDir, old));
    }
  }

  /** Daten ändern: fn(data) ändert direkt, danach wird gespeichert */
  mutate(fn) {
    const r = fn(this.data);
    this.#dailyBackup();
    writeAtomic(this.file, this.data);
    this.rev++;
    return r;
  }

  /** Ergebnis einer Quelle speichern (bei Fehler bleiben die alten Daten stehen) */
  /** Speichern ohne Tagessicherung und ohne neue Version (z.B. «zuletzt gesehen») */
  saveQuiet() {
    writeAtomic(this.file, this.data);
  }

  setSource(id, entry) {
    this.program.sources[id] = { ...(this.program.sources[id] || {}), ...entry };
  }

  saveProgram() {
    this.program.fetchedAt = Date.now();
    writeAtomic(this.programFile, this.program);
    this.rev++;
  }

  /** Sicherung von Hand / vor einem Update */
  snapshot(label) {
    const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19);
    const name = `${label.replace(/[^\w.-]/g, '')}-${stamp}.json`;
    fs.copyFileSync(this.file, path.join(this.backupDir, name));
    return name;
  }

  listBackups() {
    return fs.readdirSync(this.backupDir).filter((f) => f.endsWith('.json')).sort().reverse()
      .map((name) => ({ name, size: fs.statSync(path.join(this.backupDir, name)).size }));
  }
}
