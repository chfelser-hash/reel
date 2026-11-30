// Hilfsfunktionen für die End-to-End-Tests: Server mit leerem Datenordner und erfundenen Kinodaten
// (test/fixtures, statt Internet) starten, API-Zugriff.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

/**
 * Startet Reel auf einem freien Port – im selben Prozess, damit die Testabdeckung auch den Server-Code erfasst.
 * Die Testdaten werden in einen eigenen Ordner kopiert, damit ein Test eine Quelle ausfallen lassen kann.
 * Pro Testdatei genau einmal aufrufen.
 */
export async function startServer() {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'reel-e2e-'));
  const fixtures = path.join(dataDir, 'fixtures');
  fs.cpSync(path.join(ROOT, 'test/fixtures'), fixtures, { recursive: true });
  const port = 18000 + Math.floor(Math.random() * 20000);
  Object.assign(process.env, { PORT: String(port), DATA_DIR: path.join(dataDir, 'data'), HOST: '127.0.0.1', REEL_FIXTURES: fixtures, FETCH_AT: 'off', SOURCES_OFF: process.env.TEST_SOURCES_OFF ?? '' });
  const log = [];
  const orig = console.log;
  console.log = (...a) => log.push(a.join(' '));
  const mod = await import(path.join(ROOT, 'server/index.js'));
  const base = `http://localhost:${port}`;
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(base + '/api/status')).ok) break;
    } catch { /* noch nicht bereit */ }
    await new Promise((r) => setTimeout(r, 50));
  }
  return {
    base,
    dataDir: path.join(dataDir, 'data'),
    fixtures,
    mod,
    log: () => log.join('\n'),
    /** Programm holen und warten, bis der Abruf fertig ist */
    async fetchProgram() {
      const r = await fetch(base + '/api/fetch', { method: 'POST', headers: { 'X-Reel': '1' } });
      if (r.status !== 202) throw new Error('Abruf nicht gestartet: ' + r.status);
      for (let i = 0; i < 200 && mod.fetcher.isRunning(); i++) await new Promise((res) => setTimeout(res, 20));
    },
    /** Eine Testdatei-Zuordnung ändern (z.B. Quelle ausfallen lassen) */
    setFixture(key, file) {
      const p = path.join(fixtures, 'index.json');
      const index = JSON.parse(fs.readFileSync(p, 'utf8'));
      index[key] = file;
      fs.writeFileSync(p, JSON.stringify(index));
    },
    async stop() {
      mod.server.closeAllConnections?.();
      await new Promise((r) => mod.server.close(() => r()));
      console.log = orig;
      fs.rmSync(dataDir, { recursive: true, force: true });
    },
  };
}

/** Kleiner API-Client */
export function apiClient(base) {
  return async (method, url, body, headers = {}) => {
    const res = await fetch(base + url, {
      method,
      headers: { 'X-Reel': '1', 'Content-Type': 'application/json', ...headers },
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
    });
    const text = await res.text();
    let data;
    try { data = JSON.parse(text); } catch { data = text; }
    return { status: res.status, data, headers: res.headers };
  };
}
