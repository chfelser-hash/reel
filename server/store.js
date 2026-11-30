// Datenspeicher (Aufbau wie bei Kässeli, Reisli, Bracket und Flux), zwei JSON-Dateien im Datenordner:
// - reel.json: Merkliste und ausgeblendete Filme – atomar geschrieben, tägliche Sicherung (30 Tage) in data/backups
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

export function migrate(d) {
  const out = { schema: 1, watch: [], hidden: [] };
  for (const x of Array.isArray(d?.hidden) ? d.hidden : []) {
    if (x && typeof x.id === 'string' && x.id && HIDE_REASONS.includes(x.reason) && !out.hidden.some((y) => y.id === x.id)) {
      out.hidden.push({ id: x.id.slice(0, 100), title: String(x.title || '').slice(0, 200), reason: x.reason, at: Number(x.at) || Date.now() });
    }
  }
  for (const w of Array.isArray(d?.watch) ? d.watch : []) {
    if (w && typeof w.id === 'string' && w.id && !out.watch.some((x) => x.id === w.id)) {
      out.watch.push({ id: w.id.slice(0, 100), title: String(w.title || '').slice(0, 200), addedAt: Number(w.addedAt) || Date.now() });
    }
  }
  return out;
}

export class Store {
  constructor(dataDir) {
    this.dir = dataDir;
    this.file = path.join(dataDir, 'reel.json');
    this.programFile = path.join(dataDir, 'programm.json');
    this.backupDir = path.join(dataDir, 'backups');
    fs.mkdirSync(this.backupDir, { recursive: true });
    this.data = migrate(readJson(this.file, {}));
    if (!fs.existsSync(this.file)) writeAtomic(this.file, this.data);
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

  /** Merkliste ändern: fn(data) ändert direkt, danach wird gespeichert */
  mutate(fn) {
    const r = fn(this.data);
    this.#dailyBackup();
    writeAtomic(this.file, this.data);
    this.rev++;
    return r;
  }

  /** Ergebnis einer Quelle speichern (bei Fehler bleiben die alten Daten stehen) */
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
