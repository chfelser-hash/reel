// Programm holen: alle Quellen gleichzeitig (jede für sich eine Anfrage nach der anderen), Ergebnis pro Quelle
// speichern. Fällt eine Quelle aus, bleibt ihr letzter Stand stehen und der Fehler wird angezeigt.
import * as pathe from './sources/pathe.js';
import * as blue from './sources/blue.js';
import * as quinnie from './sources/quinnie.js';
import * as rex from './sources/rex.js';
import * as searchch from './sources/searchch.js';
import * as outnow from './sources/outnow.js';
import { mergeAll, CINEMAS, cinemaOn } from './normalize.js';
import { zurichNow } from './util.js';

// Reihenfolge zählt: ein Ersatz (fallbackFor) steht nach seiner Hauptquelle – Pathé → OutNow → search.ch
export const SOURCES = [pathe, outnow, searchch, blue, quinnie, rex];

/** Ausgeschaltete Quellen aus SOURCES_OFF (kommagetrennt, Standard «pathe» = Pathé über search.ch; leer = alle an) */
export const offFromEnv = (v = process.env.SOURCES_OFF) => new Set(String(v ?? 'pathe').split(',').map((x) => x.trim()).filter(Boolean));

/**
 * Tatsächlich ausgeschaltet: SOURCES_OFF, Quellen ohne Zugang (enabled() falsch, z.B. ohne OUTNOW_TOKEN) und jeder
 * Ersatz (fallbackFor), dessen Hauptquelle läuft – so werden Vorstellungen nie doppelt geholt. Ketten wie
 * Pathé → OutNow → search.ch gehen auf, weil ein Ersatz in SOURCES nach seiner Hauptquelle steht.
 */
export function effectiveOff(sources, off) {
  const out = new Set(off);
  const byId = new Map(sources.map((s) => [s.id, s]));
  for (const s of sources) if (typeof s.enabled === 'function' && !s.enabled()) out.add(s.id);
  const runner = new Map(); // Aufgabe (Quelle) → Quelle, die sie tatsächlich erfüllt
  out.notNeeded = new Map(); // Ersatz aus, weil weiter oben in der Kette eine Quelle läuft → diese
  out.coveredBy = new Map(); // Hauptquelle aus, aber ein Ersatz läuft → dieser
  for (const s of sources) {
    const up = s.fallbackFor && byId.has(s.fallbackFor) ? runner.get(s.fallbackFor) : null;
    if (up) { out.add(s.id); runner.set(s.id, up); out.notNeeded.set(s.id, up); continue; }
    if (out.has(s.id)) continue;
    runner.set(s.id, s.id);
    for (let p = s.fallbackFor; p && byId.has(p); p = byId.get(p).fallbackFor) if (!out.coveredBy.has(p)) out.coveredBy.set(p, s.id);
  }
  return out;
}

export function createFetcher({ store, get, log = console.log, sources = SOURCES, off: given = new Set() }) {
  let running = null;
  const off = effectiveOff(sources, given);

  async function runOne(src, today) {
    const lastTry = Date.now();
    const prev = store.program.sources?.[src.id];
    if (src.minIntervalMin && prev?.ok && prev.lastSuccess && lastTry - prev.lastSuccess < src.minIntervalMin * 60000) {
      log(`Reel: ${src.name} – übersprungen, letzte Abfrage vor weniger als ${src.minIntervalMin / 60} h`);
      return;
    }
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

  // off = SOURCES_OFF wie angegeben; buildProgram rechnet daraus selbst, was tatsächlich aus ist
  return { run, isRunning: () => !!running, sources, off: given };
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
      const name = (id) => sources.find((x) => x.id === id).name;
      const needless = off.notNeeded.get(s.id);
      const covered = off.coveredBy.has(s.id);
      const base = given.has(s.id) && s.enabled ? 'Ausgeschaltet (SOURCES_OFF).' : s.offReason || 'Ausgeschaltet (SOURCES_OFF).';
      const reason = needless ? `Nicht nötig – ${name(needless)} läuft.`
        : covered ? `${base} Ersatz eingeschaltet: ${name(off.coveredBy.get(s.id))}.`
          : base;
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
