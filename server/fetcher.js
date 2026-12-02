// Programm holen: alle Quellen gleichzeitig (jede für sich eine Anfrage nach der anderen), Ergebnis pro Quelle
// speichern. Fällt eine Quelle aus, bleibt ihr letzter Stand stehen und der Fehler wird angezeigt.
import * as pathe from './sources/pathe.js';
import * as blue from './sources/blue.js';
import * as quinnie from './sources/quinnie.js';
import * as rex from './sources/rex.js';
import * as searchch from './sources/searchch.js';
import { mergeAll, CINEMAS, cinemaOn } from './normalize.js';
import { zurichNow } from './util.js';

export const SOURCES = [pathe, searchch, blue, quinnie, rex];

/** Ausgeschaltete Quellen aus SOURCES_OFF (kommagetrennt, Standard «pathe» = Pathé über search.ch; leer = alle an) */
export const offFromEnv = (v = process.env.SOURCES_OFF) => new Set(String(v ?? 'pathe').split(',').map((x) => x.trim()).filter(Boolean));

/**
 * Tatsächlich ausgeschaltet: SOURCES_OFF plus jeder Ersatz (fallbackFor), dessen Hauptquelle eingeschaltet ist –
 * so werden Vorstellungen nie doppelt geholt.
 */
export function effectiveOff(sources, off) {
  const out = new Set(off);
  for (const s of sources) if (s.fallbackFor && !off.has(s.fallbackFor) && sources.some((x) => x.id === s.fallbackFor)) out.add(s.id);
  return out;
}

export function createFetcher({ store, get, log = console.log, sources = SOURCES, off: given = new Set() }) {
  let running = null;
  const off = effectiveOff(sources, given);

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
export function buildProgram(store, sources = SOURCES, now = zurichNow(), given = new Set()) {
  const off = effectiveOff(sources, given);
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
    if (off.has(s.id)) {
      // Ersatz nicht nötig, weil die Hauptquelle läuft / Hauptquelle durch einen Ersatz abgedeckt
      const primaryOn = s.fallbackFor && !off.has(s.fallbackFor);
      const covered = sources.some((x) => x.fallbackFor === s.id && !off.has(x.id));
      const reason = primaryOn ? 'Nicht nötig – das Programm kommt direkt vom Kino.'
        : covered ? `${s.offReason || 'Ausgeschaltet.'} Ersatz eingeschaltet: ${sources.find((x) => x.fallbackFor === s.id && !off.has(x.id)).name}.`
          : s.offReason || 'Ausgeschaltet (SOURCES_OFF)';
      // Als Link «Nicht in Reel» nur Kinos, die wirklich fehlen (kein Ersatz, selbst kein Ersatz)
      return { id: s.id, name: s.name, off: true, url: s.url || null, reason, elsewhere: !s.fallbackFor && !covered, ok: null, shows: 0 };
    }
    return {
      id: s.id,
      name: s.name,
      url: s.url || null,
      ok: e.ok ?? null,
      lastTry: e.lastTry || null,
      lastSuccess: e.lastSuccess || null,
      error: e.error || null,
      shows: upcoming.filter((x) => x.source === s.id).length,
      credit: s.credit || null,
    };
  });
  return { films, shows: upcoming, sources: status, cinemas: CINEMAS.filter((c) => cinemaOn(c, off)), fetchedAt: store.program.fetchedAt };
}
