// Pathé Westside über die OutNow-API (persönlicher Zugang von OutNow, Dezember 2026).
// Bedingungen: im Betrieb höchstens alle 3 Stunden abfragen (Reel: einmal pro Nacht), OutNow als Quelle nennen.
// Der Schlüssel ist persönlich: nur aus der Umgebung (OUTNOW_TOKEN, auf der NAS in .env), nie im Repo.
// Der Feed enthält alle Berner Kinos; Reel nimmt vorerst nur das Westside, die anderen kommen direkt vom Kino.
import { parseLang, normAge } from '../normalize.js';

export const id = 'outnow';
export const name = 'Pathé Westside (via OutNow)';
export const url = 'https://outnow.ch/Kinoprogramm/Bern/PatheWestside/';
export const credit = { label: 'Pathé-Programm via OutNow', url };
// Ersatz für «pathe» (gesperrt); fällt selbst auf search.ch zurück, wenn kein Schlüssel gesetzt ist
export const fallbackFor = 'pathe';
export const enabled = (env = process.env) => !!String(env.OUTNOW_TOKEN || '').trim();
// OutNow erlaubt höchstens alle 3 Stunden eine Abfrage – auch beim Tipp auf «Jetzt aktualisieren»
export const minIntervalMin = 180;
export const offReason = 'Kein Zugang: OUTNOW_TOKEN fehlt (in der Datei .env auf der NAS eintragen).';
const API = 'https://api.outnow.ch/1/cinema/schedule';
const CINEMA = /path[eé]\s*westside/i;
const FORMATS = ['3D', 'IMAX', '4DX'];
// Originalsprache aus der Sprachfassung (ISO-Kürzel der Tonspur)
const ISO = { ENG: 'en', FRA: 'fr', ITA: 'it', SPA: 'es', JPN: 'ja', KOR: 'ko', RUS: 'ru', HEB: 'he', HIN: 'hi', SQI: 'sq', TUR: 'tr', POR: 'pt' };

const text = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null);

/** Feed → {films, shows} für das Pathé Westside. Fehlende Werte (Sprache, Saal, Film) sind erlaubt. */
export function parseSchedule(feed) {
  if (!feed || !Array.isArray(feed.schedule) || typeof feed.cinemas !== 'object') throw new Error('OutNow: unerwartetes Format');
  const cinemaKeys = new Set(Object.entries(feed.cinemas).filter(([, c]) => CINEMA.test(c?.name || '')).map(([k]) => k));
  if (!cinemaKeys.size) throw new Error('OutNow: Pathé Westside nicht im Feed');
  const movies = feed.movies || {};
  const screens = feed.screens || {};
  const films = new Map();
  const shows = [];
  for (const s of feed.schedule) {
    if (!cinemaKeys.has(s?.cinema) || !s.key || !/^\d{4}-\d{2}-\d{2}$/.test(s.date || '') || !/^\d{1,2}:\d{2}$/.test(s.time || '')) continue;
    const m = s.movie && movies[s.movie];
    const shown = text(s.title);
    // Ohne Zuordnung zu einem Film (z.B. Sonderanlässe): eigener Film aus dem angekündigten Titel
    const ext = m ? s.movie : shown ? `t:${shown.toLowerCase()}` : null;
    if (!ext) continue;
    if (!films.has(ext)) {
      const de = m && !Array.isArray(m.feature) ? m.feature?.de : null;
      films.set(ext, {
        ext,
        title: (m && text(m.name_de)) || shown || (m && text(m.name)),
        originalTitle: m ? text(m.name_ori) || text(m.name) : null,
        year: m && Number.isInteger(m.year) ? m.year : null,
        synopsis: text(de?.synopsis) || text(de?.tagline),
        genres: [],
        age: null,
        url: m && /^https:\/\//.test(m.url || '') ? m.url : null,
        isos: new Set(),
      });
    }
    const f = films.get(ext);
    const lang = parseLang(text(s.lang?.short) || text(s.language) || '');
    const audio = String(s.lang?.iso || '').split('/')[0];
    if (audio) f.isos.add(audio);
    f.age ||= normAge(s.age_restriction) || null;
    const sc = s.screen && screens[s.screen];
    const hall = sc ? text(sc.name) || (sc.nr ? String(sc.nr) : null) : null;
    const version = Array.isArray(s.version) ? s.version.map((v) => String(v).toUpperCase()) : [];
    shows.push({
      id: `outnow:${s.key}`,
      film: ext,
      cinema: 'pathe',
      hall,
      start: `${s.date}T${s.time.padStart(5, '0')}`,
      lang: { label: lang.label, audio: lang.audio, subs: lang.subs, de: lang.de },
      formats: [...new Set([...lang.formats, ...FORMATS.filter((fm) => version.includes(fm))])],
      url: /^https:\/\//.test(s.reservation || '') ? s.reservation : url,
    });
  }
  for (const f of films.values()) {
    // Fremdsprachige Fassung → Original nicht deutsch; sonst unbekannt (null), ausser der Originaltitel weicht ab
    const foreign = [...f.isos].find((i) => ISO[i]);
    f.originalLanguage = foreign ? ISO[foreign] : f.isos.has('GSW') ? 'gsw' : (f.originalTitle && f.originalTitle !== f.title ? 'und' : null);
    delete f.isos;
  }
  shows.sort((a, b) => a.start.localeCompare(b.start));
  return { films: [...films.values()], shows };
}

export async function load(get, { token = process.env.OUTNOW_TOKEN } = {}) {
  const t = String(token || '').trim();
  if (!t) throw new Error(offReason);
  let feed;
  try {
    feed = await get(`${API}?token=${encodeURIComponent(t)}`, { as: 'json' });
  } catch (e) {
    // Den Schlüssel nie in Logs oder in der Statusanzeige zeigen
    throw new Error(`OutNow: ${String(e?.message || e).split(t).join('…')}`);
  }
  const r = parseSchedule(feed);
  if (!r.shows.length) throw new Error('OutNow: keine Vorstellungen im Pathé Westside');
  return r;
}
