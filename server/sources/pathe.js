// Pathé Westside – pathe.ch (JSON-Schnittstelle der Webseite)
// 1. Alle Filme des Kinos  2. pro Film die Angaben und die Vorstellungen im Westside
import { toLocal, int } from '../util.js';
import { makeLang, normAge } from '../normalize.js';

export const id = 'pathe';
export const name = 'Pathé Westside';
export const url = 'https://www.pathe.ch/en/cinemas/cinema-pathe-westside';
// Pathé sperrt automatische Abfragen von Servern (Fehler 403) – darum standardmässig aus (SOURCES_OFF)
export const offReason = 'Pathé sperrt automatische Abfragen – das Programm gibt es direkt auf pathe.ch.';
const BASE = 'https://www.pathe.ch';
const CINEMA = 'cinema-pathe-westside';

const AUDIO = { de: 'D', gsw: 'Dialekt', en: 'E', fr: 'F', it: 'I', es: 'Sp', ja: 'Jap', ko: 'Kor', ru: 'Ru', he: 'Heb', ind: 'Hindi', se: 'Serb', multi: 'OV' };
// Sprach-Kennzeichen in den Tags (Originalsprache bei «sub-de» usw.)
const TAG_AUDIO = { allemand: 'D', anglais: 'E', 'français': 'F', francais: 'F', italien: 'I', espagnol: 'Sp', japonais: 'Jap', 'coréen': 'Kor', coreen: 'Kor', russe: 'Ru', albanais: 'Alb', turc: 'Türk', hindi: 'Hindi', portugais: 'Port', 'hébreu': 'Heb', serbe: 'Serb' };
const SUB = { de: 'd', fr: 'f', en: 'e', it: 'i', serb: 'serb' };

/** Pathé-Version («en-sub-de-fr», «sub-de», «de») und Tags → einheitliche Sprache und Formate */
export function patheLang(version, tags = []) {
  const v = String(version || '').toLowerCase();
  const [a, s] = v.includes('sub-') ? v.split(/-?sub-/) : [v, ''];
  let audio = AUDIO[a] || (a ? a.toUpperCase() : '');
  if (!audio) audio = tags.map((t) => TAG_AUDIO[String(t).toLowerCase()]).find(Boolean) || 'OV';
  const subs = s ? s.split('-').filter(Boolean).map((x) => SUB[x] || x) : [];
  const formats = [];
  for (const t of tags.map((x) => String(x).toLowerCase())) {
    if (t === 'imax') formats.push('IMAX');
    else if (t === '4dx') formats.push('4DX');
    else if (t === '3d') formats.push('3D');
    else if (t === 'screenx') formats.push('ScreenX');
  }
  return makeLang(audio, subs, formats);
}

/** Saal «Westside 9» → «9», «IMAX Westside» → «IMAX» */
export const hallOf = (name) => {
  const s = String(name || '');
  return s.match(/(\d+)\s*$/)?.[1] || (/imax/i.test(s) ? 'IMAX' : s.replace(/westside/i, '').trim() || null);
};

export function parseShowList(json) {
  if (!json?.shows || typeof json.shows !== 'object') throw new Error('pathe.ch: Filmliste nicht lesbar');
  return Object.keys(json.shows);
}

export function parseFilm(slug, j) {
  if (!j?.title) return null;
  const trailer = (j.trailers || []).find((t) => t.isMain) || (j.trailers || [])[0];
  return {
    ext: slug,
    title: j.title,
    originalTitle: j.originalTitle || null,
    genres: j.genres || [],
    duration: int(j.duration),
    age: normAge(j.contentRating?.ref) || null,
    director: j.directors || null,
    cast: j.actors || null,
    synopsis: j.synopsis ? String(j.synopsis).trim() : null,
    poster: j.posterPath?.md || j.posterPath?.lg || null,
    trailer: trailer?.externalId && /^https:/.test(trailer.externalId) ? trailer.externalId : null,
    release: j.releaseAt?.CH_DE || null,
    country: j.nationality || null,
    url: `${BASE}/de/films/${slug}`,
  };
}

export function parseShowtimes(slug, j) {
  const out = [];
  for (const list of Object.values(j || {})) {
    for (const x of Array.isArray(list) ? list : []) {
      const start = toLocal(x.time);
      if (!start) continue;
      const lang = patheLang(x.version, x.tags);
      const formats = [...lang.formats];
      if (/imax/i.test(x.auditoriumName || '') && !formats.includes('IMAX')) formats.push('IMAX');
      out.push({
        id: `pathe:${x.refCmd?.match(/\/([A-Z0-9]+)\/booking/)?.[1] || slug + '-' + start}`,
        film: slug,
        cinema: 'pathe',
        hall: hallOf(x.auditoriumName),
        start,
        lang: { label: lang.label, audio: lang.audio, subs: lang.subs, de: lang.de },
        formats,
        url: x.refCmd || `${BASE}/de/films/${slug}`,
      });
    }
  }
  return out;
}

export async function load(get) {
  const slugs = parseShowList(await get(`${BASE}/api/cinema/${CINEMA}/shows?language=de`));
  if (!slugs.length) throw new Error('pathe.ch: keine Filme im Programm');
  const films = [];
  const shows = [];
  for (const s of slugs) {
    const f = parseFilm(s, await get(`${BASE}/api/show/${s}?language=de`));
    if (!f) continue;
    films.push(f);
    shows.push(...parseShowtimes(s, await get(`${BASE}/api/show/${s}/showtimes/${CINEMA}?language=de`)));
  }
  return { films, shows };
}
