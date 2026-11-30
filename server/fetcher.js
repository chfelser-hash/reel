// Programm holen: alle Quellen gleichzeitig (jede für sich eine Anfrage nach der anderen), Ergebnis pro Quelle
// speichern. Fällt eine Quelle aus, bleibt ihr letzter Stand stehen und der Fehler wird angezeigt.
import * as pathe from './sources/pathe.js';
import * as blue from './sources/blue.js';
import * as quinnie from './sources/quinnie.js';
import * as rex from './sources/rex.js';
import { mergeAll, CINEMAS } from './normalize.js';
import { zurichNow } from './util.js';

export const SOURCES = [pathe, blue, quinnie, rex];

/** Ausgeschaltete Quellen aus SOURCES_OFF (kommagetrennt, Standard «pathe»; leer = alle an) */
export const offFromEnv = (v = process.env.SOURCES_OFF) => new Set(String(v ?? 'pathe').split(',').map((x) => x.trim()).filter(Boolean));

export function createFetcher({ store, get, log = console.log, sources = SOURCES, off = new Set() }) {
  let running = null;

  async function runOne(src, today) {
    const lastTry = Date.now();
    try {
      const r = await src.load(get, { today });
      store.setSource(src.id, { ok: true, lastTry, lastSuccess: Date.now(), error: null, films: r.films, shows: r.shows });
      log(`Reel: ${src.name} – ${r.shows.length} Vorstellungen, ${r.films.length} Filme`);
    } catch (e) {
      store.setSource(src.id, { ok: false, lastTry, error: String(e?.message || e) });
      log(`Reel: ${src.name} – Fehler: ${e?.message || e}`);
    }
  }

  /** Alle Quellen holen; läuft schon ein Abruf, wird auf diesen gewartet */
  function run() {
    if (running) return running;
    running = (async () => {
      const today = zurichNow().date;
      await Promise.all(sources.filter((s) => !off.has(s.id)).map((s) => runOne(s, today)));
      store.saveProgram();
    })().finally(() => { running = null; });
    return running;
  }

  return { run, isRunning: () => !!running, sources, off };
}

/** Zusammengeführtes Programm ab heute (vergangene Tage fallen weg) */
export function buildProgram(store, sources = SOURCES, now = zurichNow(), off = new Set()) {
  const results = sources
    .filter((s) => !off.has(s.id))
    .map((s) => ({ source: s.id, ...(store.program.sources[s.id] || {}) }))
    .filter((r) => Array.isArray(r.films) && Array.isArray(r.shows));
  const { films, shows } = mergeAll(results);
  const upcoming = shows.filter((s) => s.start.slice(0, 10) >= now.date);
  const used = new Set(upcoming.map((s) => s.film));
  for (const [id, f] of Object.entries(films)) {
    if (!used.has(id) && !(f.release && f.release >= now.date)) delete films[id];
  }
  const status = sources.map((s) => {
    const e = store.program.sources[s.id] || {};
    if (off.has(s.id)) return { id: s.id, name: s.name, off: true, url: s.url || null, reason: s.offReason || 'Ausgeschaltet (SOURCES_OFF)', ok: null, shows: 0 };
    return {
      id: s.id,
      name: s.name,
      url: s.url || null,
      ok: e.ok ?? null,
      lastTry: e.lastTry || null,
      lastSuccess: e.lastSuccess || null,
      error: e.error || null,
      shows: upcoming.filter((x) => x.source === s.id).length,
    };
  });
  return { films, shows: upcoming, sources: status, cinemas: CINEMAS.filter((c) => !off.has(c.source)), fetchedAt: store.program.fetchedAt };
}
