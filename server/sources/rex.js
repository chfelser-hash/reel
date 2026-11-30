// Kino Rex (Rex 1, Rex 2) und Kellerkino – rexbern.ch (JSON-Schnittstelle «backbone» der Webseite)
// 1. Säle  2. Agenda der nächsten 14 Tage  3. pro Film die Angaben (mit Sprache pro Vorstellung)
import { htmlText, toLocal, int } from '../util.js';
import { parseLang, normAge } from '../normalize.js';

export const id = 'rex';
export const name = 'Rex und Kellerkino';
export const url = 'https://www.rexbern.ch/programm';
const API = 'https://backbone.rexbern.ch/api';
const WEB = 'https://www.rexbern.ch';

/** Säle → {id: {cinema, hall}} – «Kino Rex 1» → rex/1, «Kellerkino» → kellerkino */
export function parseHalls(json) {
  const out = {};
  for (const h of json?.data || []) {
    const n = `${h.name || ''} ${h.shortName || ''}`;
    out[h.id] = /keller/i.test(n) ? { cinema: 'kellerkino', hall: null } : { cinema: 'rex', hall: String(h.iconChar || n.match(/(\d+)/)?.[1] || '') || null };
  }
  return out;
}

/** Agenda → [{id, slug|null, title, start, hallId, url, kind}] */
export function parseAgenda(json) {
  if (!json?.success || !Array.isArray(json.data)) throw new Error('rexbern.ch: Agenda nicht lesbar');
  const out = [];
  for (const day of json.data) {
    for (const it of day.items || []) {
      const start = toLocal(it.start);
      if (!start || it.isPerpetual) continue;
      const p = it.permalink || [];
      out.push({
        id: it.id,
        slug: p[1] === 'filme' ? p[2] : null,
        path: p.filter((x) => x !== '/').join('/'),
        title: String(it.title || '').trim(),
        byline: String(it.byline || '').trim(),
        start,
        hallId: (it.halls || [])[0],
        url: it.ticketUrl || null,
      });
    }
  }
  return out;
}

export function parseMovie(json) {
  const m = json?.data;
  if (!m?.title) return null;
  const staff = Object.fromEntries((m.staffData || []).map((x) => [x.key, x.value]));
  const langs = {};
  for (const s of m.shows || []) langs[s.id] = { lang: s.language || staff.language || '', age: s.age, duration: s.duration };
  return {
    title: String(m.title).trim(),
    synopsis: htmlText(m.lead || m.leadHtml || '') || null,
    duration: int(staff.duration) || int(m.shows?.[0]?.duration),
    age: normAge(staff.age || m.shows?.[0]?.age) || null,
    year: int(staff.year),
    country: staff.country ? String(staff.country).replace(/​/g, '') : null,
    director: staff.director || null,
    cast: staff.cast || staff.actors || null,
    poster: m.featuredImage?.url || m.image?.src || null,
    trailer: m.trailer?.url || null,
    language: staff.language || '',
    shows: langs,
  };
}

export async function load(get, { today }) {
  const halls = parseHalls(await get(`${API}/halls`));
  const agenda = parseAgenda(await get(`${API}/agenda-by-date/${today}/14`));
  if (!agenda.length) throw new Error('rexbern.ch: Agenda ist leer');
  const films = new Map();
  const shows = [];
  for (const a of agenda) {
    const key = a.slug || `event-${a.path || a.title}`;
    if (!films.has(key)) {
      let mv = null;
      if (a.slug) { try { mv = parseMovie(await get(`${API}/movie/${a.slug}`)); } catch { /* ohne Details */ } }
      films.set(key, {
        ext: key,
        title: mv?.title || a.title,
        synopsis: mv?.synopsis || null,
        duration: mv?.duration || null,
        age: mv?.age || null,
        year: mv?.year || null,
        country: mv?.country || null,
        director: mv?.director || null,
        cast: mv?.cast || null,
        poster: mv?.poster || null,
        trailer: mv?.trailer || null,
        genres: [],
        url: `${WEB}/${a.path || ''}`,
        _mv: mv,
      });
    }
    const f = films.get(key);
    const where = halls[a.hallId] || { cinema: 'rex', hall: null };
    const lang = parseLang(f._mv?.shows[a.id]?.lang ?? f._mv?.language ?? '');
    shows.push({
      id: `rex:${a.id}`,
      film: key,
      cinema: where.cinema,
      hall: where.hall,
      start: a.start,
      lang: { label: lang.label, audio: lang.audio, subs: lang.subs, de: lang.de },
      formats: lang.formats,
      url: a.url || f.url,
      note: a.byline || null,
    });
  }
  return { films: [...films.values()].map(({ _mv, ...f }) => f), shows };
}
